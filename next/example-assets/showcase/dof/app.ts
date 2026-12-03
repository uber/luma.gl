// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/*
  Based on: https://github.com/tsherif/picogl.js/blob/master/examples/dof.html
  Original algorithm: http://www.nutty.ca/?page_id=352&link=depth_of_field
*/

import {makeGPUTableFromArrowTable, makeArrowMatrix4x4Vector} from '@luma.gl/graph/arrow';
import type {
  NumberArray,
  ShaderLayout,
  TextureFormatColor,
  TextureFormatDepthStencil
} from '@luma.gl/core/api';
import {Framebuffer, Texture} from '@luma.gl/core/api';
import {DynamicTexture} from '@luma.gl/core/dynamic';
import type {AnimationProps} from '@luma.gl/engine/api';
import {
  AnimationLoopTemplate,
  CubeGeometry,
  loadImageBitmap,
  EffectRenderer
} from '@luma.gl/engine/api';
import {MaterialFactory} from '@luma.gl/engine/materials';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import {depthOfField} from '@luma.gl/engine/effects';
import {type ShaderModule} from '@luma.gl/shaders/api';
import {pbrMaterial, type LightingProps} from '@luma.gl/shaders/modules';
import {GPUTable, type GPUInputSchema} from '@luma.gl/graph/gpu-data';
import {GPUTableModel} from '@luma.gl/engine/tables';
import {Matrix4, radians} from '@math.gl/core/matrix';
import * as arrow from 'apache-arrow';
import {
  ColumnPanel,
  type Panel,
  type SettingsChangeDescriptor,
  type SettingsSchema
} from '@deck.gl-community/panels';
import {
  ExamplePanelManager,
  ExampleSettingsPanelManager,
  getChangedSetting,
  makeExamplePanelHostHtml,
  makeHtmlCustomPanel
} from '../../example-panels';

import {DOF_DESCRIPTION_HTML} from './app-ui';

const {SCENE_WGSL, SCENE_VERTEX_SHADER, SCENE_FRAGMENT_SHADER} = getShaderSources();

const NUM_ROWS = 5;
const CUBES_PER_ROW = 20;
const NUM_CUBES = NUM_ROWS * CUBES_PER_ROW;
const CAMERA: [number, number, number] = [3, 1.5, 3];
const lighting: LightingProps = {
  useByteColors: false,
  lights: [
    {type: 'ambient', color: [1, 1, 1], intensity: 0.25},
    {type: 'directional', color: [1, 1, 1], direction: [-1, -1, -0.35], intensity: 2}
  ]
};
const NEAR = 0.1;
const FAR = 30;
const INSTANCE_MODEL_MATRIX_COMPONENT_COUNT = 16;
const VIS_LOGO_TEXTURE_URL = 'vis-logo.png';

type AppUniforms = {
  projectionMatrix: NumberArray;
  viewMatrix: NumberArray;
};

type DofUniforms = {
  depthRange: [number, number];
  focusDistance: number;
  blurCoefficient: number;
  pixelsPerMillimeter: number;
};

const appShaderModule: ShaderModule<AppUniforms> = {
  name: 'app',
  uniformTypes: {
    projectionMatrix: 'mat4x4<f32>',
    viewMatrix: 'mat4x4<f32>'
  }
};

const SCENE_ATTRIBUTE_SHADER_LAYOUT = {
  attributes: [
    {name: 'positions', location: 0, type: 'vec3<f32>'},
    {name: 'normals', location: 1, type: 'vec3<f32>'},
    {name: 'texCoords', location: 2, type: 'vec2<f32>'},
    {name: 'instanceModelMatrixCol0', location: 3, type: 'vec4<f32>', stepMode: 'instance'},
    {name: 'instanceModelMatrixCol1', location: 4, type: 'vec4<f32>', stepMode: 'instance'},
    {name: 'instanceModelMatrixCol2', location: 5, type: 'vec4<f32>', stepMode: 'instance'},
    {name: 'instanceModelMatrixCol3', location: 6, type: 'vec4<f32>', stepMode: 'instance'}
  ],
  bindings: []
} satisfies ShaderLayout;

const SCENE_STORAGE_SHADER_LAYOUT = {
  attributes: [
    {name: 'positions', location: 0, type: 'vec3<f32>'},
    {name: 'normals', location: 1, type: 'vec3<f32>'},
    {name: 'texCoords', location: 2, type: 'vec2<f32>'}
  ],
  bindings: [{name: 'instanceModelMatrix', type: 'read-only-storage', group: 0, location: 3}]
} satisfies ShaderLayout;

const SCENE_GPU_INPUT_SCHEMA = [
  {
    columnName: 'instanceModelMatrix',
    attributeNames: [
      'instanceModelMatrixCol0',
      'instanceModelMatrixCol1',
      'instanceModelMatrixCol2',
      'instanceModelMatrixCol3'
    ],
    storageBindingName: 'instanceModelMatrix',
    kind: 'matrices',
    required: true,
    formats: ['float32x4']
  }
] as const satisfies GPUInputSchema;

// Pass 1 renders cubes into an offscreen color + depth framebuffer. The color target stores
// shaded surface color while the depth attachment remains the visibility buffer used by the GPU
// during rasterization.

type CubeTransform = {
  matrix: Matrix4;
  rotate: [number, number, number];
  scale: [number, number, number];
  translate: [number, number, number];
};

function createColorTexture(
  device: AnimationProps['device'],
  id: string,
  format: TextureFormatColor,
  width: number,
  height: number
) {
  return device.createTexture({
    id,
    format,
    width,
    height,
    usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST,
    sampler: {
      minFilter: 'linear',
      magFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    }
  });
}

function createDepthTexture(
  device: AnimationProps['device'],
  id: string,
  format: TextureFormatDepthStencil,
  width: number,
  height: number
) {
  // The post-process pass samples the depth attachment directly, so this must be a texture-backed
  // depth buffer rather than a transient renderbuffer-style attachment.
  return device.createTexture({
    id,
    format,
    width,
    height,
    usage: Texture.SAMPLE | Texture.RENDER | Texture.COPY_DST,
    sampler: {
      minFilter: 'nearest',
      magFilter: 'nearest',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge'
    }
  });
}

export default class AppAnimationLoopTemplate extends AnimationLoopTemplate {
  static info = makeExamplePanelHostHtml();

  focalLength = 2;
  focusDistance = 3;
  fStop = 2.8;
  readonly settingsPanel: ExampleSettingsPanelManager;
  readonly panels: ExamplePanelManager;

  sceneNode: ModelNode;
  sceneModel: GPUTableModel;
  sceneTable: GPUTable;
  cubeTexture: DynamicTexture;
  shaderPassRenderer: EffectRenderer;

  instanceModelMatrices = new Float32Array(NUM_CUBES * INSTANCE_MODEL_MATRIX_COMPONENT_COUNT);
  cubeTransforms: CubeTransform[] = [];

  sceneFramebuffer: Framebuffer;

  constructor({device, width, height}: AnimationProps) {
    super();
    const useStorageModelMatrix =
      device.type === 'webgpu' && getDeviceLimit(device, 'maxStorageBuffersInVertexStage') > 0;
    const sceneShaderLayout = useStorageModelMatrix
      ? SCENE_STORAGE_SHADER_LAYOUT
      : SCENE_ATTRIBUTE_SHADER_LAYOUT;
    const offscreenColorFormat = getOffscreenColorFormat(device);
    // WebGPU uses a deeper depth format here because the blur radius is derived from depth
    // deltas, and low precision shows up as visible banding in far-field blur.
    const depthTextureFormat: TextureFormatDepthStencil =
      device.type === 'webgpu' ? 'depth24plus' : 'depth16unorm';

    this.cubeTexture = new DynamicTexture(device, {
      usage: Texture.SAMPLE | Texture.COPY_DST,
      data: loadImageBitmap(VIS_LOGO_TEXTURE_URL, {imageOrientation: 'flipY'}),
      mipmaps: true,
      sampler: device.createSampler({
        minFilter: 'linear',
        magFilter: 'linear',
        mipmapFilter: 'linear'
      })
    });

    this.sceneTable = makeGPUTableFromArrowTable(
      device,
      makeDofInstanceTable(this.instanceModelMatrices),
      {
        shaderLayout: sceneShaderLayout,
        arrowPaths: {
          instanceModelMatrixCol0: 'instanceModelMatrix',
          instanceModelMatrixCol1: 'instanceModelMatrix',
          instanceModelMatrixCol2: 'instanceModelMatrix',
          instanceModelMatrixCol3: 'instanceModelMatrix'
        }
      }
    );

    const factory = new MaterialFactory(device, {modules: [pbrMaterial]});
    const material = factory.createMaterial();
    material.setProps({pbrMaterial: {metallicRoughnessValues: [0, 0.45]}});
    this.sceneModel = new GPUTableModel(device, {
      id: 'dof-scene',
      modules: [appShaderModule, pbrMaterial],
      material,
      defines: {HAS_NORMALS: true, USE_LIGHTS: true},
      shaderLayout: sceneShaderLayout,
      gpuInputSchema: SCENE_GPU_INPUT_SCHEMA,
      table: this.sceneTable,
      tableCount: 'instance',
      ...(device.info.shadingLanguage === 'wgsl'
        ? {
            source: SCENE_WGSL,
            colorAttachmentFormats: [offscreenColorFormat],
            depthStencilAttachmentFormat: depthTextureFormat
          }
        : {
            vs: SCENE_VERTEX_SHADER,
            fs: SCENE_FRAGMENT_SHADER
          }),
      geometry: new CubeGeometry({indices: true}),
      bindings: {
        cubeTexture: this.cubeTexture
      },
      parameters: {
        depthWriteEnabled: true,
        depthCompare: 'less-equal',
        cullMode: 'back'
      }
    });

    this.sceneModel.shaderInputs.setProps({lighting, pbrProjection: {camera: CAMERA}});
    this.sceneNode = new ModelNode({model: this.sceneModel, managedResources: [material]});

    this.sceneFramebuffer = device.createFramebuffer({
      width,
      height,
      colorAttachments: [
        createColorTexture(device, 'dof-scene-color', offscreenColorFormat, width, height)
      ],
      depthStencilAttachment: createDepthTexture(
        device,
        'dof-scene-depth',
        depthTextureFormat,
        width,
        height
      )
    });

    this.shaderPassRenderer = new EffectRenderer(device, {
      effects: [depthOfField]
    });
    this.settingsPanel = new ExampleSettingsPanelManager({
      id: 'dof-settings',
      schema: makeDofSettingsSchema(),
      settings: this.getSettingsState(),
      onSettingsChange: this.handleSettingsChange
    });
    this.panels = new ExamplePanelManager({panel: this.makePanel()});
    this.panels.mount();

    this.initializeCubeTransforms();
    this.writeInstanceMatrices();
  }

  onFinalize(): void {
    this.settingsPanel.finalize();
    this.panels.finalize();
    this.sceneNode.destroy();
    this.sceneTable.destroy();
    this.cubeTexture.destroy();
    this.shaderPassRenderer.destroy();
    this.sceneFramebuffer.destroy();
  }

  onRender({device, width, height, aspect}: AnimationProps): void {
    // Keep offscreen targets matched to the presentation size so blur radius stays stable in
    // texel space as the canvas resizes.
    this.sceneFramebuffer.resize({width, height});
    this.shaderPassRenderer.resize([width, height]);

    this.updateCubeTransforms();
    this.writeInstanceMatrices();

    const projectionMatrix = new Matrix4().perspective({
      fovy: radians(75),
      aspect,
      near: NEAR,
      far: FAR
    });
    const viewMatrix = new Matrix4().lookAt({eye: CAMERA, center: [0, 0, 0], up: [0, 1, 0]});

    this.sceneModel.shaderInputs.setProps({
      app: {
        projectionMatrix,
        viewMatrix
      }
    });

    // Geometry pass: rasterize cubes into offscreen color + depth attachments. This is where the
    // GPU resolves visibility and writes the authoritative scene depth buffer that later drives
    // the circle-of-confusion estimate in the post-processing passes.
    const sceneRenderPass = device.beginRenderPass({
      framebuffer: this.sceneFramebuffer,
      clearColor: [0, 0, 0, 1],
      clearDepth: 1
    });
    this.sceneNode.draw(sceneRenderPass);
    sceneRenderPass.end();

    const magnification =
      this.focalLength / Math.max(0.1, Math.abs(this.focusDistance - this.focalLength));
    const blurCoefficient = (this.focalLength * magnification) / this.fStop;
    const pixelsPerMillimeter = Math.sqrt(width * width + height * height) / 35;
    const depthTexture = this.sceneFramebuffer.depthStencilAttachment?.texture;
    if (!depthTexture) {
      return;
    }

    this.shaderPassRenderer.renderToScreen({
      sourceTexture: this.sceneFramebuffer.colorAttachments[0].texture,
      bindings: {depthTexture},
      uniforms: {
        dof: {
          depthRange: [NEAR, FAR],
          focusDistance: this.focusDistance,
          blurCoefficient,
          pixelsPerMillimeter
        } satisfies DofUniforms
      }
    });
  }

  initializeCubeTransforms(): void {
    let cubeIndex = 0;

    for (let rowIndex = 0; rowIndex < NUM_ROWS; rowIndex++) {
      const rowOffset = rowIndex - Math.floor(NUM_ROWS / 2);

      for (let columnIndex = 0; columnIndex < CUBES_PER_ROW; columnIndex++) {
        const translate: [number, number, number] = [
          -columnIndex + 2 - rowOffset,
          0,
          -columnIndex + 2 + rowOffset
        ];
        const rotate: [number, number, number] = [
          -Math.random() * Math.PI,
          Math.random() * Math.PI * 0.25,
          Math.random() * Math.PI
        ];
        const scale: [number, number, number] = [0.4, 0.4, 0.4];

        this.cubeTransforms[cubeIndex++] = {
          translate,
          rotate,
          scale,
          matrix: new Matrix4().translate(translate).rotateXYZ(rotate).scale(scale)
        };
      }
    }
  }

  updateCubeTransforms(): void {
    let cubeIndex = 0;

    for (const cubeTransform of this.cubeTransforms) {
      cubeTransform.rotate[0] += 0.01;
      cubeTransform.rotate[1] += 0.02;
      cubeTransform.matrix
        .identity()
        .translate(cubeTransform.translate)
        .rotateXYZ(cubeTransform.rotate)
        .scale(cubeTransform.scale);

      const matrixOffset = cubeIndex * INSTANCE_MODEL_MATRIX_COMPONENT_COUNT;
      for (
        let matrixComponent = 0;
        matrixComponent < INSTANCE_MODEL_MATRIX_COMPONENT_COUNT;
        matrixComponent++
      ) {
        this.instanceModelMatrices[matrixOffset + matrixComponent] =
          cubeTransform.matrix[matrixComponent];
      }
      cubeIndex++;
    }
  }

  writeInstanceMatrices(): void {
    this.sceneTable.gpuVectors['instanceModelMatrix']?.data[0]?.buffer.write(
      this.instanceModelMatrices
    );
  }

  private makePanel(): Panel {
    return new ColumnPanel({
      id: 'dof-controls',
      title: 'Controls',
      panels: [
        makeHtmlCustomPanel({
          id: 'dof-description',
          title: '',
          html: DOF_DESCRIPTION_HTML
        }),
        this.settingsPanel.makePanel()
      ]
    });
  }

  private getSettingsState(): DofSettingsState {
    return {
      focusDistance: this.focusDistance,
      fStop: this.fStop,
      focalLength: this.focalLength
    };
  }

  private readonly handleSettingsChange = (
    _settings: Record<string, unknown>,
    changedSettings?: SettingsChangeDescriptor[]
  ): void => {
    const focusDistance = getChangedSetting(changedSettings, 'focusDistance')?.nextValue;
    if (typeof focusDistance === 'number') {
      this.focusDistance = focusDistance;
    }
    const fStop = getChangedSetting(changedSettings, 'fStop')?.nextValue;
    if (typeof fStop === 'number') {
      this.fStop = fStop;
    }
    const focalLength = getChangedSetting(changedSettings, 'focalLength')?.nextValue;
    if (typeof focalLength === 'number') {
      this.focalLength = focalLength;
    }
  };
}

type DofSettingsState = {
  focusDistance: number;
  fStop: number;
  focalLength: number;
};

function makeDofSettingsSchema(): SettingsSchema {
  return {
    title: 'Settings',
    sections: [
      {
        id: 'lens',
        name: 'Lens',
        initiallyCollapsed: false,
        settings: [
          {
            name: 'focusDistance',
            label: 'Focus Distance',
            type: 'number',
            persist: 'none',
            min: 0.1,
            max: 10,
            step: 0.1
          },
          {
            name: 'fStop',
            label: 'Lens Aperture',
            type: 'number',
            persist: 'none',
            min: 0.1,
            max: 10,
            step: 0.1
          },
          {
            name: 'focalLength',
            label: 'Focal Length',
            type: 'number',
            persist: 'none',
            min: 0.1,
            max: 10,
            step: 0.1
          }
        ]
      }
    ]
  };
}

function getOffscreenColorFormat(device: AnimationProps['device']): TextureFormatColor {
  return device.type === 'webgpu' ? device.preferredColorFormat : 'rgba8unorm';
}

function getDeviceLimit(device: AnimationProps['device'], limitName: string): number {
  return (device.limits as unknown as Record<string, number | undefined>)[limitName] || 0;
}

function makeDofInstanceTable(instanceModelMatrices: Float32Array): arrow.Table {
  return new arrow.Table({
    instanceModelMatrix: makeArrowMatrix4x4Vector(instanceModelMatrices, {
      order: 'column-major',
      layout: 'wgsl-storage'
    })
  });
}

function getShaderSources() {
  const SCENE_WGSL = /* wgsl */ `\
  struct AppUniforms {
    projectionMatrix: mat4x4<f32>,
    viewMatrix: mat4x4<f32>,
  };

  @group(0) @binding(auto) var<uniform> app: AppUniforms;
  @group(0) @binding(auto) var cubeTexture: texture_2d<f32>;
  @group(0) @binding(auto) var cubeTextureSampler: sampler;
  #if LUMA_SUPPORTS_VERTEX_STORAGE_BUFFERS
  @group(0) @binding(auto) var<storage, read> instanceModelMatrix: array<mat4x4<f32>>;
  #endif

  struct VertexInputs {
    @builtin(instance_index) instanceIndex: u32,
    @location(0) positions: vec3<f32>,
    @location(1) normals: vec3<f32>,
    @location(2) texCoords: vec2<f32>,
  #if !LUMA_SUPPORTS_VERTEX_STORAGE_BUFFERS
    @location(3) instanceModelMatrixCol0: vec4<f32>,
    @location(4) instanceModelMatrixCol1: vec4<f32>,
    @location(5) instanceModelMatrixCol2: vec4<f32>,
    @location(6) instanceModelMatrixCol3: vec4<f32>,
  #endif
  };

  struct VertexOutputs {
    @builtin(position) position: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) tint: vec3<f32>,
    @location(3) worldPosition: vec3<f32>,
  };

  @vertex
  fn vertexMain(inputs: VertexInputs) -> VertexOutputs {
  #if LUMA_SUPPORTS_VERTEX_STORAGE_BUFFERS
    let modelMatrix = instanceModelMatrix[inputs.instanceIndex];
  #else
    let modelMatrix = mat4x4<f32>(
      inputs.instanceModelMatrixCol0,
      inputs.instanceModelMatrixCol1,
      inputs.instanceModelMatrixCol2,
      inputs.instanceModelMatrixCol3
    );
  #endif

    let worldPosition = modelMatrix * vec4<f32>(inputs.positions, 1.0);
    let worldNormal = normalize((modelMatrix * vec4<f32>(inputs.normals, 0.0)).xyz);
    let depthTint = clamp((-modelMatrix[3].z) / 20.0, 0.0, 1.0);

    var outputs: VertexOutputs;
    outputs.position = app.projectionMatrix * app.viewMatrix * worldPosition;
    outputs.normal = worldNormal;
    outputs.worldPosition = worldPosition.xyz;
    outputs.uv = inputs.texCoords;
    outputs.tint = mix(vec3<f32>(0.18, 0.55, 0.95), vec3<f32>(1.0, 0.56, 0.18), depthTint);
    return outputs;
  }

  @fragment
  fn fragmentMain(inputs: VertexOutputs) -> @location(0) vec4<f32> {
    let textureColor = textureSample(cubeTexture, cubeTextureSampler, inputs.uv).rgb;
    let baseColor = mix(inputs.tint * 0.55, textureColor, 0.75);
    fragmentInputs.pbr_vPosition = inputs.worldPosition;
    fragmentInputs.pbr_vNormal = inputs.normal;
    fragmentInputs.pbr_vUV0 = inputs.uv;
    fragmentInputs.pbr_vUV1 = vec2f(0.0);
    return pbr_filterColor(vec4f(baseColor, 1.0));
  }
  `;

  const SCENE_VERTEX_SHADER = /* glsl */ `\
  #version 300 es

  in vec3 positions;
  in vec3 normals;
  in vec2 texCoords;
  in vec4 instanceModelMatrixCol0;
  in vec4 instanceModelMatrixCol1;
  in vec4 instanceModelMatrixCol2;
  in vec4 instanceModelMatrixCol3;

  uniform appUniforms {
    mat4 projectionMatrix;
    mat4 viewMatrix;
  } app;

  uniform sampler2D cubeTexture;

  out vec2 vUv;
  out vec3 vTint;

  void main(void) {
    mat4 modelMatrix = mat4(
      instanceModelMatrixCol0,
      instanceModelMatrixCol1,
      instanceModelMatrixCol2,
      instanceModelMatrixCol3
    );

    vec4 worldPosition = modelMatrix * vec4(positions, 1.0);
    gl_Position = app.projectionMatrix * app.viewMatrix * worldPosition;

    vec3 worldNormal = normalize(mat3(modelMatrix) * normals);
    float depthTint = clamp((-modelMatrix[3].z) / 20.0, 0.0, 1.0);

    pbr_vPosition = worldPosition.xyz;
    pbr_vNormal = worldNormal;
    pbr_vUV0 = texCoords;
    pbr_vUV1 = vec2(0.0);
    vUv = texCoords;
    vTint = mix(vec3(0.18, 0.55, 0.95), vec3(1.0, 0.56, 0.18), depthTint);
  }
  `;

  const SCENE_FRAGMENT_SHADER = /* glsl */ `\
  #version 300 es
  precision highp float;

  uniform sampler2D cubeTexture;

  in vec2 vUv;
  in vec3 vTint;

  out vec4 fragColor;

  void main(void) {
    vec3 textureColor = texture(cubeTexture, vec2(vUv.x, 1.0 - vUv.y)).rgb;
    vec3 baseColor = mix(vTint * 0.55, textureColor, 0.75);
    fragColor = pbr_filterColor(vec4(baseColor, 1.0));
  }
  `;

  return {
    SCENE_WGSL,
    SCENE_VERTEX_SHADER,
    SCENE_FRAGMENT_SHADER
  } as const;
}
