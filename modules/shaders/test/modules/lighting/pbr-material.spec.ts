// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {makeShaderBlockLayout, ShaderBlockWriter, UniformStore} from '@luma.gl/core/api';
import {
  GLSLShaderAssembler,
  getShaderModuleUniformBlockFields,
  getShaderModuleUniformLayoutValidationResult,
  getShaderModuleUniforms,
  type PBRMaterialUniforms,
  type PlatformInfo,
  pbrMaterial,
  pbrScene,
  WGSLShaderAssembler
} from '@luma.gl/shaders';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {expect, it} from 'vitest';

const FLOAT32_EPSILON = 1e-6;

const WEBGPU_PLATFORM: PlatformInfo = {
  type: 'webgpu',
  shaderLanguage: 'wgsl',
  shaderLanguageVersion: 300,
  gpu: 'test',
  features: new Set()
};

const DIFFUSE_TRANSMISSION_UNIFORMITY_SHADER = /* wgsl */ `
@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex: u32) -> @builtin(position) vec4f {
  return vec4f(f32(vertexIndex), 0.0, 0.0, 1.0);
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  fragmentInputs.pbr_vPosition = position.xyz;
  fragmentInputs.pbr_vNormal = vec3f(0.0, 0.0, 1.0);
  fragmentInputs.pbr_vUV0 = position.xy * 0.01;
  fragmentInputs.pbr_vUV1 = fragmentInputs.pbr_vUV0;
  return pbr_filterColor(vec4f(1.0));
}
`;

const CORE_UNIFORM_BUFFER_LAYOUT = {
  unlit: {offset: 0, size: 1},
  baseColorMapEnabled: {offset: 1, size: 1},
  baseColorFactor: {offset: 4, size: 4},
  normalMapEnabled: {offset: 8, size: 1},
  normalScale: {offset: 9, size: 1},
  emissiveMapEnabled: {offset: 10, size: 1},
  emissiveFactor: {offset: 12, size: 3},
  metallicRoughnessValues: {offset: 16, size: 2},
  metallicRoughnessMapEnabled: {offset: 18, size: 1},
  occlusionMapEnabled: {offset: 19, size: 1},
  occlusionStrength: {offset: 20, size: 1},
  alphaCutoffEnabled: {offset: 21, size: 1},
  alphaCutoff: {offset: 22, size: 1},
  specularColorFactor: {offset: 24, size: 3},
  specularIntensityFactor: {offset: 27, size: 1},
  specularColorMapEnabled: {offset: 28, size: 1},
  specularIntensityMapEnabled: {offset: 29, size: 1},
  ior: {offset: 30, size: 1},
  transmissionFactor: {offset: 31, size: 1},
  transmissionMapEnabled: {offset: 32, size: 1},
  thicknessFactor: {offset: 33, size: 1},
  attenuationDistance: {offset: 34, size: 1},
  attenuationColor: {offset: 36, size: 3},
  clearcoatFactor: {offset: 39, size: 1},
  clearcoatRoughnessFactor: {offset: 40, size: 1},
  clearcoatMapEnabled: {offset: 41, size: 1},
  clearcoatRoughnessMapEnabled: {offset: 42, size: 1},
  sheenColorFactor: {offset: 44, size: 3},
  sheenRoughnessFactor: {offset: 47, size: 1},
  sheenColorMapEnabled: {offset: 48, size: 1},
  sheenRoughnessMapEnabled: {offset: 49, size: 1},
  iridescenceFactor: {offset: 50, size: 1},
  iridescenceIor: {offset: 51, size: 1},
  iridescenceThicknessRange: {offset: 52, size: 2},
  iridescenceMapEnabled: {offset: 54, size: 1},
  anisotropyStrength: {offset: 55, size: 1},
  anisotropyRotation: {offset: 56, size: 1},
  anisotropyDirection: {offset: 58, size: 2},
  anisotropyMapEnabled: {offset: 60, size: 1},
  emissiveStrength: {offset: 61, size: 1},
  dispersion: {offset: 62, size: 1},
  IBLenabled: {offset: 63, size: 1},
  scaleIBLAmbient: {offset: 64, size: 2},
  scaleDiffBaseMR: {offset: 68, size: 4},
  scaleFGDSpec: {offset: 72, size: 4}
} as const;

const TEXTURE_TRANSFORM_SLOT_NAMES = [
  'baseColor',
  'metallicRoughness',
  'normal',
  'occlusion',
  'emissive',
  'specularColor',
  'specularIntensity',
  'transmission',
  'thickness',
  'clearcoat',
  'clearcoatRoughness',
  'clearcoatNormal',
  'sheenColor',
  'sheenRoughness',
  'iridescence',
  'iridescenceThickness',
  'anisotropy'
] as const;

const TEXTURE_TRANSFORM_UNIFORM_BUFFER_LAYOUT = Object.fromEntries(
  TEXTURE_TRANSFORM_SLOT_NAMES.flatMap((slotName, slotIndex) => {
    const offset = 76 + slotIndex * 16;
    return [
      [`${slotName}UVSet`, {offset, size: 1}],
      [`${slotName}UVTransform`, {offset: offset + 4, size: 12}]
    ];
  })
);

const NEXT_GENERATION_MATERIAL_UNIFORM_BUFFER_LAYOUT = {
  bumpFactor: {offset: 348, size: 1},
  bumpMapEnabled: {offset: 349, size: 1},
  diffuseTransmissionFactor: {offset: 350, size: 1},
  diffuseTransmissionMapEnabled: {offset: 351, size: 1},
  diffuseTransmissionColorFactor: {offset: 352, size: 3},
  diffuseTransmissionColorMapEnabled: {offset: 355, size: 1},
  multiscatterColorFactor: {offset: 356, size: 3},
  multiscatterColorMapEnabled: {offset: 359, size: 1},
  scatterAnisotropy: {offset: 360, size: 1},
  bumpUVSet: {offset: 361, size: 1},
  bumpUVTransform: {offset: 364, size: 12},
  diffuseTransmissionUVSet: {offset: 376, size: 1},
  diffuseTransmissionUVTransform: {offset: 380, size: 12},
  diffuseTransmissionColorUVSet: {offset: 392, size: 1},
  diffuseTransmissionColorUVTransform: {offset: 396, size: 12},
  multiscatterColorUVSet: {offset: 408, size: 1},
  multiscatterColorUVTransform: {offset: 412, size: 12}
} as const;

const EXPECTED_UNIFORM_BUFFER_LAYOUT = {
  ...CORE_UNIFORM_BUFFER_LAYOUT,
  ...TEXTURE_TRANSFORM_UNIFORM_BUFFER_LAYOUT,
  ...NEXT_GENERATION_MATERIAL_UNIFORM_BUFFER_LAYOUT,
  lightmapMapEnabled: {offset: 424, size: 1},
  lightmapIntensity: {offset: 425, size: 1},
  lightmapUVSet: {offset: 426, size: 1},
  lightmapUVTransform: {offset: 428, size: 12},
  scatterStrengthFactor: {offset: 440, size: 1}
};

const EXPECTED_UNIFORM_NAMES = Object.keys(EXPECTED_UNIFORM_BUFFER_LAYOUT);

const fullPBRUniforms: Required<PBRMaterialUniforms> = {
  ...pbrMaterial.defaultUniforms,
  unlit: true,
  baseColorMapEnabled: true,
  baseColorFactor: [0.2, 0.4, 0.6, 0.8],
  normalMapEnabled: true,
  normalScale: 0.35,
  emissiveMapEnabled: true,
  emissiveFactor: [0.1, 0.15, 0.2],
  metallicRoughnessValues: [0.7, 0.25],
  metallicRoughnessMapEnabled: true,
  occlusionMapEnabled: true,
  occlusionStrength: 0.65,
  alphaCutoffEnabled: true,
  alphaCutoff: 0.33,
  specularColorFactor: [0.9, 0.8, 0.7],
  specularIntensityFactor: 0.55,
  specularColorMapEnabled: true,
  specularIntensityMapEnabled: true,
  ior: 1.33,
  transmissionFactor: 0.42,
  transmissionMapEnabled: true,
  thicknessFactor: 0.11,
  attenuationDistance: 12.5,
  attenuationColor: [0.95, 0.85, 0.75],
  clearcoatFactor: 0.88,
  clearcoatRoughnessFactor: 0.12,
  clearcoatMapEnabled: true,
  clearcoatRoughnessMapEnabled: true,
  sheenColorFactor: [0.3, 0.25, 0.2],
  sheenRoughnessFactor: 0.44,
  sheenColorMapEnabled: true,
  sheenRoughnessMapEnabled: true,
  iridescenceFactor: 0.66,
  iridescenceIor: 1.18,
  iridescenceThicknessRange: [140, 380],
  iridescenceMapEnabled: true,
  anisotropyStrength: 0.5,
  anisotropyRotation: 1.25,
  anisotropyDirection: [0.6, -0.8],
  anisotropyMapEnabled: true,
  emissiveStrength: 4.2,
  dispersion: 0.65,
  IBLenabled: true,
  scaleIBLAmbient: [1.25, 0.75],
  scaleDiffBaseMR: [1, 0.5, 0.25, 0.125],
  scaleFGDSpec: [0.9, 0.6, 0.3, 0.1]
};

function almostEqual(actualValue: number, expectedValue: number): boolean {
  return Math.abs(actualValue - expectedValue) <= FLOAT32_EPSILON;
}

it('shaders#pbrMaterial compiles texture-dependent diffuse-transmission IBL on WebGPU', async () => {
  const diffuseTransmissionSource =
    pbrMaterial.source?.match(/fn calculateDiffuseTransmissionIBL\([\s\S]*?\n}\n#endif/)?.[0] || '';

  expect(Boolean(diffuseTransmissionSource), 'diffuse-transmission IBL helper is present').toBe(
    true
  );
  expect(
    (diffuseTransmissionSource.match(/\btextureSampleLevel\(/g) || []).length,
    'scene and legacy environment paths use derivative-free cubemap sampling'
  ).toBe(2);
  expect(
    Boolean(/\btextureSample\(/.test(diffuseTransmissionSource)),
    'data-dependent transmission branches do not require uniform implicit derivatives'
  ).toBe(false);

  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  for (const useSceneEnvironment of [false, true]) {
    const shaderSource = new WGSLShaderAssembler().assembleWGSLShader({
      platformInfo: WEBGPU_PLATFORM,
      source: DIFFUSE_TRANSMISSION_UNIFORMITY_SHADER,
      modules: useSceneEnvironment ? [pbrScene, pbrMaterial] : [pbrMaterial],
      defines: {
        HAS_NORMALS: true,
        HAS_UV: true,
        HAS_TRANSMISSIONMAP: true,
        USE_IBL: true,
        USE_MATERIAL_EXTENSIONS: true,
        USE_SCENE_ENVIRONMENT: useSceneEnvironment
      }
    }).source;
    const environmentName = useSceneEnvironment ? 'scene' : 'legacy';
    const shader = device.createShader({
      id: `pbr-diffuse-transmission-${environmentName}-uniformity`,
      source: shaderSource
    });

    try {
      const compilationErrors = (await shader.getCompilationInfo())
        .filter(message => message.type === 'error')
        .map(message => message.message);

      expect(
        compilationErrors.length,
        `${environmentName} IBL compiles with a texture-dependent transmission factor${
          compilationErrors.length ? `: ${compilationErrors.join('; ')}` : ''
        }`
      ).toBe(0);
    } finally {
      shader.destroy();
    }
  }

  void 0;
});

it('shaders#pbrMaterial exposes typed defaults and uniform names', () => {
  const pbrMaterialUniformTypecheck: Required<PBRMaterialUniforms> = pbrMaterial.defaultUniforms;
  expect(Boolean(pbrMaterialUniformTypecheck), 'pbrMaterial default uniforms are typed').toBe(true);

  // @ts-expect-error Fix typing
  const uniforms = getShaderModuleUniforms(pbrMaterial, {}, {});
  expect(Boolean(uniforms), 'default PBR material uniforms resolve').toBe(true);
  expect(Object.keys(pbrMaterial.uniformTypes), 'uniform type field order is stable').toEqual(
    EXPECTED_UNIFORM_NAMES
  );

  void 0;
});

it('shaders#pbrMaterial widens base and clearcoat specular lobes', () => {
  const shaderSources = [
    {
      language: 'GLSL',
      source: pbrMaterial.fs,
      derivativeFunctionX: 'dFdx',
      derivativeFunctionY: 'dFdy'
    },
    {
      language: 'WGSL',
      source: pbrMaterial.source,
      derivativeFunctionX: 'dpdx',
      derivativeFunctionY: 'dpdy'
    }
  ] as const;

  for (const {language, source, derivativeFunctionX, derivativeFunctionY} of shaderSources) {
    expect(
      Boolean(source.includes('normalDerivativeX = ' + derivativeFunctionX + '(normal)')),
      language + ' derives the specular footprint from the shaded normal'
    ).toBe(true);
    expect(
      Boolean(source.includes('normalDerivativeY = ' + derivativeFunctionY + '(normal)')),
      language + ' derives the second axis of the specular footprint'
    ).toBe(true);
    expect(
      Boolean(source.includes('kernelRoughnessSquared = min(2.0 * normalVariance, 1.0)')),
      language + ' bounds the normal-variance roughness contribution'
    ).toBe(true);
    expect(
      Boolean(
        source.includes('perceptualRoughness = widenSpecularRoughness(perceptualRoughness, n)')
      ),
      language + ' widens the base specular lobe'
    ).toBe(true);
    expect(
      Boolean(
        source.includes(
          'clearcoatRoughness = widenSpecularRoughness(clearcoatRoughness, clearcoatNormal)'
        )
      ),
      language + ' widens the clearcoat specular lobe'
    ).toBe(true);
  }

  void 0;
});

it('shaders#pbrMaterial shader uniform blocks match uniformTypes order', () => {
  const fragmentValidationResult = getShaderModuleUniformLayoutValidationResult(
    pbrMaterial,
    'fragment'
  );
  const wgslValidationResult = getShaderModuleUniformLayoutValidationResult(pbrMaterial, 'wgsl');

  expect(Boolean(fragmentValidationResult?.matches), 'fragment validation result matches').toBe(
    true
  );
  expect(Boolean(wgslValidationResult?.matches), 'WGSL validation result matches').toBe(true);
  expect(
    getShaderModuleUniformBlockFields(pbrMaterial, 'fragment'),
    'GLSL uniform block order matches uniformTypes'
  ).toEqual(EXPECTED_UNIFORM_NAMES);
  expect(
    getShaderModuleUniformBlockFields(pbrMaterial, 'wgsl'),
    'WGSL uniform struct order matches uniformTypes'
  ).toEqual(EXPECTED_UNIFORM_NAMES);

  void 0;
});

it('shaders#pbrMaterial uniform buffer layout matches expected std140 packing', () => {
  const shaderBlockLayout = makeShaderBlockLayout(pbrMaterial.uniformTypes);

  expect(shaderBlockLayout.byteLength, 'uniform buffer layout reports the exact packed size').toBe(
    1776
  );
  expect(
    Object.keys(shaderBlockLayout.fields),
    'uniform buffer layout key order matches uniform definitions'
  ).toEqual(EXPECTED_UNIFORM_NAMES);

  for (const [uniformName, expectedLayout] of Object.entries(EXPECTED_UNIFORM_BUFFER_LAYOUT)) {
    const actualLayout = shaderBlockLayout.fields[uniformName];
    expect(Boolean(actualLayout), `${uniformName} is present in the layout`).toBe(true);
    expect(actualLayout?.offset, `${uniformName} offset`).toBe(expectedLayout.offset);
    expect(actualLayout?.size, `${uniformName} size`).toBe(expectedLayout.size);
  }

  void 0;
});

it('shaders#pbrMaterial uniform store reports minimum allocation size separately', () => {
  const uniformStore = new UniformStore<{material: PBRMaterialUniforms}>({type: 'webgl'} as any, {
    material: {
      uniformTypes: pbrMaterial.uniformTypes,
      defaultUniforms: pbrMaterial.defaultUniforms
    }
  });

  expect(
    uniformStore.getUniformBufferByteLength('material'),
    'uniform store keeps the minimum allocation size'
  ).toBe(1776);
  expect(
    uniformStore.getUniformBufferData('material').byteLength,
    'uniform store serializes only the packed block data'
  ).toBe(1776);

  void 0;
});

it('shaders#pbrMaterial serializes a full PBR sample into the expected buffer slots', () => {
  const shaderBlockLayout = makeShaderBlockLayout(pbrMaterial.uniformTypes);
  const shaderBlockWriter = new ShaderBlockWriter(shaderBlockLayout);
  const uniformBufferData = shaderBlockWriter.getData(fullPBRUniforms);
  const float32View = new Float32Array(uniformBufferData.buffer);
  const int32View = new Int32Array(uniformBufferData.buffer);

  const expectedIntegerValues = {
    unlit: 1,
    baseColorMapEnabled: 1,
    normalMapEnabled: 1,
    emissiveMapEnabled: 1,
    metallicRoughnessMapEnabled: 1,
    occlusionMapEnabled: 1,
    alphaCutoffEnabled: 1,
    specularColorMapEnabled: 1,
    specularIntensityMapEnabled: 1,
    transmissionMapEnabled: 1,
    clearcoatMapEnabled: 1,
    clearcoatRoughnessMapEnabled: 1,
    sheenColorMapEnabled: 1,
    sheenRoughnessMapEnabled: 1,
    iridescenceMapEnabled: 1,
    anisotropyMapEnabled: 1,
    IBLenabled: 1
  } as const;

  for (const [uniformName, expectedValue] of Object.entries(expectedIntegerValues)) {
    const uniformOffset = shaderBlockLayout.fields[uniformName].offset;
    expect(int32View[uniformOffset], `${uniformName} encoded as i32`).toBe(expectedValue);
  }

  const expectedScalarValues = {
    normalScale: 0.35,
    occlusionStrength: 0.65,
    alphaCutoff: 0.33,
    specularIntensityFactor: 0.55,
    ior: 1.33,
    transmissionFactor: 0.42,
    thicknessFactor: 0.11,
    attenuationDistance: 12.5,
    clearcoatFactor: 0.88,
    clearcoatRoughnessFactor: 0.12,
    sheenRoughnessFactor: 0.44,
    iridescenceFactor: 0.66,
    iridescenceIor: 1.18,
    anisotropyStrength: 0.5,
    anisotropyRotation: 1.25,
    emissiveStrength: 4.2,
    dispersion: 0.65
  } as const;

  for (const [uniformName, expectedValue] of Object.entries(expectedScalarValues)) {
    const uniformOffset = shaderBlockLayout.fields[uniformName].offset;
    expect(
      Boolean(almostEqual(float32View[uniformOffset], expectedValue)),
      `${uniformName} encoded as f32`
    ).toBe(true);
  }

  const expectedVectorValues = {
    baseColorFactor: [0.2, 0.4, 0.6, 0.8],
    emissiveFactor: [0.1, 0.15, 0.2],
    metallicRoughnessValues: [0.7, 0.25],
    specularColorFactor: [0.9, 0.8, 0.7],
    attenuationColor: [0.95, 0.85, 0.75],
    sheenColorFactor: [0.3, 0.25, 0.2],
    iridescenceThicknessRange: [140, 380],
    anisotropyDirection: [0.6, -0.8],
    scaleIBLAmbient: [1.25, 0.75],
    scaleDiffBaseMR: [1, 0.5, 0.25, 0.125],
    scaleFGDSpec: [0.9, 0.6, 0.3, 0.1]
  } as const;

  for (const [uniformName, expectedValues] of Object.entries(expectedVectorValues)) {
    const uniformOffset = shaderBlockLayout.fields[uniformName].offset;

    for (let valueIndex = 0; valueIndex < expectedValues.length; valueIndex++) {
      expect(
        Boolean(almostEqual(float32View[uniformOffset + valueIndex], expectedValues[valueIndex])),
        `${uniformName}[${valueIndex}] encoded as f32`
      ).toBe(true);
    }
  }

  const expectedPaddingSlots = {
    baseColorFactor: [],
    emissiveFactor: [15],
    specularColorFactor: [],
    attenuationColor: [],
    sheenColorFactor: [],
    anisotropyRotation: [57],
    IBLenabled: []
  } as const;

  for (const [uniformName, paddingSlots] of Object.entries(expectedPaddingSlots)) {
    for (const paddingSlot of paddingSlots) {
      expect(float32View[paddingSlot], `${uniformName} padding remains zeroed`).toBe(0);
    }
  }

  void 0;
});

it('shaders#pbrMaterial uniform store preserves prior and default values across partial updates', () => {
  const shaderBlockLayout = makeShaderBlockLayout(pbrMaterial.uniformTypes);
  const uniformStore = new UniformStore<{material: PBRMaterialUniforms}>({type: 'webgl'} as any, {
    material: {
      uniformTypes: pbrMaterial.uniformTypes,
      defaultUniforms: pbrMaterial.defaultUniforms
    }
  });

  uniformStore.setUniforms({
    material: {
      baseColorFactor: [0.25, 0.5, 0.75, 1],
      clearcoatFactor: 0.8,
      emissiveStrength: 2.5
    }
  });

  uniformStore.setUniforms({
    material: {
      metallicRoughnessValues: [0.4, 0.6],
      IBLenabled: true,
      scaleIBLAmbient: [0.5, 1.5]
    }
  });

  const uniformBufferData = uniformStore.getUniformBufferData('material');
  const float32View = new Float32Array(uniformBufferData.buffer);
  const int32View = new Int32Array(uniformBufferData.buffer);

  const baseColorFactorOffset = shaderBlockLayout.fields.baseColorFactor.offset;
  const metallicRoughnessValuesOffset = shaderBlockLayout.fields.metallicRoughnessValues.offset;
  const clearcoatFactorOffset = shaderBlockLayout.fields.clearcoatFactor.offset;
  const emissiveStrengthOffset = shaderBlockLayout.fields.emissiveStrength.offset;
  const iorOffset = shaderBlockLayout.fields.ior.offset;
  const IBLenabledOffset = shaderBlockLayout.fields.IBLenabled.offset;
  const scaleIBLAmbientOffset = shaderBlockLayout.fields.scaleIBLAmbient.offset;
  const scaleDiffBaseMROffset = shaderBlockLayout.fields.scaleDiffBaseMR.offset;

  expect(
    Boolean(almostEqual(float32View[baseColorFactorOffset], 0.25)),
    'baseColorFactor update kept'
  ).toBe(true);
  expect(
    Boolean(almostEqual(float32View[baseColorFactorOffset + 2], 0.75)),
    'baseColorFactor vector update kept'
  ).toBe(true);
  expect(
    Boolean(almostEqual(float32View[metallicRoughnessValuesOffset], 0.4)),
    'metallicRoughnessValues first component updated'
  ).toBe(true);
  expect(
    Boolean(almostEqual(float32View[metallicRoughnessValuesOffset + 1], 0.6)),
    'metallicRoughnessValues second component updated'
  ).toBe(true);
  expect(
    Boolean(almostEqual(float32View[clearcoatFactorOffset], 0.8)),
    'clearcoatFactor kept'
  ).toBe(true);
  expect(
    Boolean(almostEqual(float32View[emissiveStrengthOffset], 2.5)),
    'emissiveStrength kept'
  ).toBe(true);
  expect(
    Boolean(almostEqual(float32View[iorOffset], pbrMaterial.defaultUniforms.ior)),
    'default ior preserved'
  ).toBe(true);
  expect(int32View[IBLenabledOffset], 'IBL enabled flag updated').toBe(1);
  expect(
    Boolean(almostEqual(float32View[scaleIBLAmbientOffset], 0.5)),
    'scaleIBLAmbient x updated'
  ).toBe(true);
  expect(
    Boolean(almostEqual(float32View[scaleIBLAmbientOffset + 1], 1.5)),
    'scaleIBLAmbient y updated'
  ).toBe(true);
  expect(
    float32View[scaleDiffBaseMROffset],
    'default debug uniforms remain untouched when not updated'
  ).toBe(0);

  void 0;
});

it('shaders#pbrMaterial compiles lightmap irradiance for core and layered WebGPU materials', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  for (const useMaterialExtensions of [false, true]) {
    const source = new WGSLShaderAssembler().assembleWGSLShader({
      platformInfo: WEBGPU_PLATFORM,
      source: DIFFUSE_TRANSMISSION_UNIFORMITY_SHADER,
      modules: [pbrMaterial],
      defines: {
        HAS_NORMALS: true,
        HAS_UV: true,
        HAS_UV_1: true,
        HAS_LIGHTMAP: true,
        HAS_OCCLUSIONMAP: true,
        USE_MATERIAL_EXTENSIONS: useMaterialExtensions
      }
    }).source;
    const shader = device.createShader({id: 'pbr-lightmap', source});
    try {
      const errors = (await shader.getCompilationInfo()).filter(
        message => message.type === 'error'
      );
      expect(errors.map(message => message.message)).toEqual([]);
    } finally {
      shader.destroy();
    }
  }
});

it('shaders#pbrMaterial declares scene uniforms before GLSL consumers regardless of module order', () => {
  for (const modules of [[pbrMaterial], [pbrMaterial, pbrScene], [pbrScene, pbrMaterial]]) {
    const assembled = new GLSLShaderAssembler().assembleGLSLShaderPair({
      platformInfo: {...WEBGPU_PLATFORM, type: 'webgl', shaderLanguage: 'glsl'},
      modules,
      defines: {USE_SCENE_ENVIRONMENT: true, USE_SCENE_COLOR_MANAGEMENT: true, USE_IBL: true},
      vs: '#version 300 es\nvoid main() { gl_Position = vec4(0.0); }',
      fs: '#version 300 es\nprecision highp float;\nout vec4 color;\nvoid main() { color = vec4(1.0); }'
    });
    const declarationOffset = assembled.fs.indexOf('} pbrScene;');
    const consumerOffset = assembled.fs.indexOf('pbrScene.environmentMipCount');
    expect(declarationOffset).toBeGreaterThanOrEqual(0);
    expect(consumerOffset).toBeGreaterThan(declarationOffset);
    expect(assembled.fs.match(/} pbrScene;/g)).toHaveLength(1);
  }
});
