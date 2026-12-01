// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  Texture,
  type CommandEncoder,
  type Device,
  type Framebuffer,
  type RenderPass,
  type RenderPassProps
} from '@luma.gl/core/api';
import {
  AnimationLoopTemplate,
  CubeGeometry,
  EffectRenderer,
  Model,
  encodeSceneCapturePass,
  type AnimationProps,
  type SceneCapturePassDefinition
} from '@luma.gl/engine/api';
import {GroupNode, ModelNode} from '@luma.gl/engine/scenegraph';
import {
  gpuEffects,
  bloomEffect,
  createEffectRenderOperation,
  fxaaEffect,
  hdrBloom,
  outputDitheringEffect,
  sepiaEffect,
  ssaoEffect,
  toneMappingEffect,
  type BloomEffectOptions,
  type GraphEffectsProps,
  type SSAOEffectOptions,
  type SceneEffectAttachments
} from '@luma.gl/engine/effects';
import {GPUCommandGraph, type GPUGraphTextureView} from '@luma.gl/graph/gpu-graph';
import {GPUSimpleGraph} from '@luma.gl/graph/gpu-simple-graph';
import {pbrMaterial, PBR_TONE_MAP_MODE, type LightingProps} from '@luma.gl/shaders/modules';
import {Matrix4} from '@math.gl/core/matrix';
import type {NumberArray3} from '@math.gl/core/types';
import {
  SCENE_EFFECTS_FRAGMENT_GLSL,
  SCENE_EFFECTS_VERTEX_GLSL,
  SCENE_EFFECTS_WGSL,
  sceneEffectsUniforms,
  displayEncodingEffect
} from './scene-effects-shaders';

/** Camera and animation state for a single capture. */
type SceneFrame = {time: number; aspect: number};
type SceneEffects = GraphEffectsProps<
  SceneFrame,
  readonly [SSAOEffectOptions, BloomEffectOptions, ...unknown[]]
>;

/** A compiled scene capture and color stack for the current canvas size. */
type ScenePipeline = {
  /** Records or runs the scene and effect passes. */
  draw(frame: SceneFrame): void;
  /** Releases pipeline-owned graph allocations and output textures. */
  destroy(): void;
};

/** Hardware-depth projection bounds used by the scene and SSAO. */
const NEAR = 0.15;
const FAR = 25;

/** WebGPU depth conversion from the math.gl projection convention. */
const CLIP_TO_WEBGPU = new Matrix4([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 1]);

/** Camera looking down over the scene's floor and two rotating boxes. */
const CAMERA: NumberArray3 = [4, 3.2, 5];

/** PBR scene lights used in either backend. */
const LIGHTS = {
  useByteColors: false,
  lights: [
    {type: 'ambient', color: [0.65, 0.8, 1], intensity: 0.32},
    {type: 'directional', color: [1, 0.86, 0.68], direction: [-0.4, -1, -0.3], intensity: 2.8}
  ]
} satisfies LightingProps;

/** HDR capture options and default attachment clear. */
const CLEAR = [0.025, 0.035, 0.065, 1] as const;

/** Demonstrates the same scene attachment vocabulary on WebGPU and WebGL. */
export default class SceneEffectsExample extends AnimationLoopTemplate {
  /** Visible description within the shared example container. */
  static info =
    'WebGPU captures HDR color, normals, and depth in the graph. WebGL captures the same scene and runs a portable fragment stack.';

  /** Shared scene and effect device. */
  readonly device: Device;
  /** Mesh groups are shared by the WebGPU and WebGL capture paths. */
  private readonly scene: GroupNode;
  /** Meshes prepared before the capture render pass starts. */
  private readonly meshes: readonly ModelNode[];
  /** Presents the final display-encoded color to the canvas. */
  private readonly presenter: EffectRenderer;
  /** Override with a borrowed framebuffer when hosting the example offscreen. */
  protected presentationTarget: Framebuffer | null = null;
  /** Owns captures and transient resources at the current canvas size. */
  private pipeline: ScenePipeline | undefined;
  /** Canvas dimensions used to construct the active pipeline. */
  private outputSize = [0, 0] as [number, number];

  /** Builds the shared scene geometry and the canvas presentation path. */
  constructor({device}: AnimationProps) {
    super();
    this.device = device;
    this.meshes = [
      this.createMesh('ground'),
      this.createMesh('copper-box'),
      this.createMesh('blue-box')
    ];
    this.scene = new GroupNode({children: [...this.meshes]});
    this.presenter = new EffectRenderer(device, {effects: []});
  }

  /** Rebuilds compiled views only on resize and executes the current frame. */
  override onRender({time, width, height, aspect}: AnimationProps): void {
    if (width === 0 || height === 0) return;
    if (!this.pipeline || this.outputSize[0] !== width || this.outputSize[1] !== height) {
      this.pipeline?.destroy();
      this.outputSize = [width, height];
      this.presenter.resize([width, height]);
      this.pipeline =
        this.device.type === 'webgpu'
          ? this.createCommandPipeline(width, height)
          : this.createPortablePipeline(width, height);
    }
    this.pipeline.draw({time: time / 1000, aspect});
  }

  /** Releases all example-owned resources. */
  override onFinalize(): void {
    this.pipeline?.destroy();
    this.presenter.destroy();
    this.scene.destroy();
  }

  /** Creates one PBR mesh used by either capture path. */
  private createMesh(id: string): ModelNode {
    const webgpu = this.device.type === 'webgpu';
    const model = new Model(this.device, {
      id,
      geometry: new CubeGeometry({indices: true}),
      modules: [sceneEffectsUniforms, pbrMaterial],
      defines: {HAS_NORMALS: true, USE_LIGHTS: true},
      ...(webgpu
        ? {source: SCENE_EFFECTS_WGSL}
        : {vs: SCENE_EFFECTS_VERTEX_GLSL, fs: SCENE_EFFECTS_FRAGMENT_GLSL}),
      colorAttachmentFormats: [webgpu ? 'rgba16float' : 'rgba8unorm', 'rgba8unorm'],
      depthStencilAttachmentFormat: webgpu ? 'depth32float' : 'depth24plus',
      parameters: {depthWriteEnabled: true, depthCompare: 'less-equal', cullMode: 'back'}
    });
    model.shaderInputs.setProps({
      lighting: LIGHTS,
      pbrProjection: {camera: CAMERA},
      ...(webgpu ? {pbrScene: {toneMapMode: PBR_TONE_MAP_MODE.NONE, outputEncoding: 0}} : {}),
      pbrMaterial: {metallicRoughnessValues: [0.14, 0.4]}
    });
    return new ModelNode({model});
  }

  /** Returns the same named draw definition for a framebuffer or graph render pass. */
  private getCapture(): SceneCapturePassDefinition<SceneFrame, 'scene'> {
    return {
      name: 'capture-color-normals-depth',
      target: 'scene',
      prepare: (commandEncoder, frame) => this.prepareScene(commandEncoder, frame),
      draw: renderPass => this.drawScene(renderPass)
    };
  }

  /** Updates camera/mesh uniforms before the render pass opens. */
  private prepareScene(commandEncoder: CommandEncoder, frame: SceneFrame): void {
    const view = new Matrix4().lookAt({eye: CAMERA, center: [0, 0.5, 0], up: [0, 1, 0]});
    const projection = new Matrix4().perspective({
      fovy: Math.PI / 3,
      aspect: frame.aspect,
      near: NEAR,
      far: FAR
    });
    if (this.device.type === 'webgpu') projection.multiplyLeft(CLIP_TO_WEBGPU);
    const models = [
      new Matrix4().translate([0, -0.2, 0]).scale([3, 0.15, 2]),
      new Matrix4()
        .translate([-0.95, 0.65, 0])
        .rotateY(frame.time * 0.45)
        .scale(0.6),
      new Matrix4()
        .translate([0.85, 0.45, 0.05])
        .rotateY(-frame.time * 0.55)
        .scale(0.45)
    ];
    const colors = [
      [0.11, 0.17, 0.25],
      [0.95, 0.29, 0.12],
      [0.08, 0.45, 0.92]
    ];
    for (const [index, mesh] of this.meshes.entries()) {
      mesh.setMatrix(models[index]);
      mesh.model.shaderInputs.setProps({
        sceneEffects: {model: mesh.matrix, projection, view, albedo: colors[index]}
      });
      mesh.model.predraw(commandEncoder);
    }
  }

  /** Draws the current scenegraph into the active pass. */
  private drawScene(renderPass: RenderPass): void {
    for (const mesh of this.meshes) mesh.draw(renderPass);
  }

  /** Captures HDR scene attachments and chains effects inside a WebGPU graph. */
  private createCommandPipeline(width: number, height: number): ScenePipeline {
    const device = this.device;
    const graph = new GPUCommandGraph<SceneFrame>(device);
    const renderWidth = Math.max(1, Math.round(width * 0.75));
    const renderHeight = Math.max(1, Math.round(height * 0.75));
    const extent = {
      width: renderWidth,
      height: renderHeight,
      usage: Texture.RENDER | Texture.SAMPLE
    };
    const color = graph.createTextureView(
      graph.createTransientTexture({
        ...extent,
        id: 'scene-color-linear-hdr',
        format: 'rgba16float'
      })
    );
    const normalTexture = graph.createTextureView(
      graph.createTransientTexture({
        ...extent,
        id: 'scene-view-normal-roughness',
        format: 'rgba8unorm'
      })
    );
    const depthTexture = graph.createTextureView(
      graph.createTransientTexture({
        ...extent,
        id: 'scene-hardware-depth',
        format: 'depth32float'
      })
    );
    const output = device.createTexture({
      id: 'scene-display-color',
      width,
      height,
      format: 'rgba16float',
      usage: Texture.RENDER | Texture.SAMPLE
    });
    const destination = graph.createTextureView(
      graph.importTexture(
        {
          id: 'scene-display-color',
          width,
          height,
          format: 'rgba16float',
          usage: Texture.RENDER | Texture.SAMPLE
        },
        output
      )
    );
    const capture = this.getCapture();
    graph.addRenderPass({
      id: capture.name,
      attachments: {
        colorAttachments: [color, normalTexture],
        depthStencilAttachment: depthTexture
      },
      compile: () => ({
        getRenderPassProps: () => ({
          clearColors: [new Float32Array(CLEAR), Float32Array.of(0.5, 0.5, 1, 1)],
          clearDepth: 1
        }),
        prepare: ({commandEncoder, parameters}) => capture.prepare?.(commandEncoder, parameters),
        encode: ({renderPass, parameters}) => {
          capture.draw(renderPass, parameters);
        }
      })
    });
    const attachments = {
      color,
      normalTexture,
      depthTexture
    } satisfies SceneEffectAttachments<GPUGraphTextureView>;
    const {color: input, ...bindings} = attachments;
    graph.add<SceneEffects>(gpuEffects, {
      id: 'finish-hdr-scene',
      input,
      output: destination,
      bindings,
      effects: [
        {
          effect: ssaoEffect,
          options: {normalSource: 'normal-texture', resolutionScale: 0.5},
          uniforms: {ssaoEvaluate: {nearPlane: NEAR, farPlane: FAR}}
        },
        {effect: hdrBloom, options: {quality: 'low', colorFormat: 'rgba16float', intensity: 0.2}},
        {effect: toneMappingEffect, uniforms: {toneMapping: {exposure: 1.15}}},
        displayEncodingEffect,
        {effect: sepiaEffect, uniforms: {sepia: {amount: 0.08}}},
        fxaaEffect,
        outputDitheringEffect
      ]
    });
    const compiled = graph.compile();
    return {
      draw: frame => {
        const encoder = device.createCommandEncoder();
        try {
          compiled.encode(encoder, {parameters: frame});
          this.presenter.render({
            sourceTexture: output,
            target: this.presentationTarget,
            commandEncoder: encoder
          });
          device.submit(encoder.finish());
        } finally {
          encoder.destroy();
        }
      },
      destroy: () => {
        compiled.destroy();
        output.destroy();
      }
    };
  }

  /** Captures borrowed textures and runs fragment effects through SimpleGraph. */
  private createPortablePipeline(width: number, height: number): ScenePipeline {
    const device = this.device;
    const props = {width, height, usage: Texture.RENDER | Texture.SAMPLE};
    const color = device.createTexture({...props, id: 'scene-color', format: 'rgba8unorm'});
    const normalTexture = device.createTexture({
      ...props,
      id: 'scene-normal',
      format: 'rgba8unorm'
    });
    const depthTexture = device.createTexture({...props, id: 'scene-depth', format: 'depth24plus'});
    const output = device.createTexture({
      ...props,
      id: 'scene-display-color',
      format: 'rgba8unorm'
    });
    const framebuffer = device.createFramebuffer({
      width,
      height,
      colorAttachments: [color, normalTexture],
      depthStencilAttachment: depthTexture
    });
    const attachments = {
      color,
      normalTexture,
      depthTexture
    } satisfies SceneEffectAttachments<Texture>;
    const {color: input, ...bindings} = attachments;
    const graph = new GPUSimpleGraph(device);
    graph.addRenderOperation(
      createEffectRenderOperation({
        id: 'finish-portable-scene',
        input,
        output,
        bindings,
        effects: [
          {effect: bloomEffect, uniforms: {bloom: {intensity: 0.2}}},
          {effect: sepiaEffect, uniforms: {sepia: {amount: 0.08}}},
          fxaaEffect,
          outputDitheringEffect
        ]
      })
    );
    const compiled = graph.compile();
    const capture = this.getCapture();
    const pass: Omit<RenderPassProps, 'framebuffer' | 'id'> = {
      clearColors: [new Float32Array(CLEAR), new Float32Array([0.5, 0.5, 1, 1])],
      clearDepth: 1
    };
    return {
      draw: frame => {
        const encoder = device.createCommandEncoder();
        try {
          encodeSceneCapturePass(
            {...capture, pass},
            {commandEncoder: encoder, framebuffers: {scene: framebuffer}, frame}
          );
          device.submit(encoder.finish());
        } finally {
          encoder.destroy();
        }
        compiled.runSync();
        this.presenter.render({sourceTexture: output, target: this.presentationTarget});
      },
      destroy: () => {
        compiled.destroy();
        framebuffer.destroy();
        for (const texture of [color, normalTexture, depthTexture, output]) texture.destroy();
      }
    };
  }
}
