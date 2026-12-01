// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type DeviceFeatures, Parameters, log} from '../../../api/index';
import {hasStencilFaceState, resolveStencilFace} from '../../../api/adapter/types/stencil-state';

function addDepthStencil(descriptor: GPURenderPipelineDescriptor): GPUDepthStencilState {
  descriptor.depthStencil = descriptor.depthStencil || {
    // required, set something
    format: 'depth24plus',
    stencilFront: {},
    stencilBack: {},
    // TODO can this cause trouble? Should we set to WebGPU defaults? Are there defaults?
    depthWriteEnabled: false,
    depthCompare: 'less-equal'
  };
  return descriptor.depthStencil;
}

/**
 * Supports for luma.gl's flat parameter space
 * Populates the corresponding sub-objects in a GPURenderPipelineDescriptor
 */
export const PARAMETER_TABLE: Partial<Record<keyof Parameters, Function>> = {
  // RASTERIZATION PARAMETERS

  cullMode: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    descriptor.primitive = descriptor.primitive || {};
    descriptor.primitive.cullMode = value;
  },

  frontFace: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    descriptor.primitive = descriptor.primitive || {};
    descriptor.primitive.frontFace = value;
  },

  // DEPTH

  depthWriteEnabled: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    if (value) {
      const depthStencil = addDepthStencil(descriptor);
      depthStencil.depthWriteEnabled = value;
    }
  },

  depthCompare: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    const depthStencil = addDepthStencil(descriptor);
    depthStencil.depthCompare = value;
  },

  depthFormat: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    const depthStencil = addDepthStencil(descriptor);
    depthStencil.format = value;
  },

  clearDepth: notSupported,

  depthBias: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    const depthStencil = addDepthStencil(descriptor);
    depthStencil.depthBias = value;
  },

  depthBiasSlopeScale: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    const depthStencil = addDepthStencil(descriptor);
    depthStencil.depthBiasSlopeScale = value;
  },

  depthBiasClamp: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    const depthStencil = addDepthStencil(descriptor);
    depthStencil.depthBiasClamp = value;
  },

  // STENCIL

  stencilReadMask: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    const depthStencil = addDepthStencil(descriptor);
    depthStencil.stencilReadMask = value;
  },

  stencilWriteMask: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    const depthStencil = addDepthStencil(descriptor);
    depthStencil.stencilWriteMask = value;
  },

  // MULTISAMPLE

  sampleCount: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    descriptor.multisample = descriptor.multisample || {};
    descriptor.multisample.count = value;
  },

  sampleMask: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    descriptor.multisample = descriptor.multisample || {};
    descriptor.multisample.mask = value;
  },

  sampleAlphaToCoverageEnabled: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    descriptor.multisample = descriptor.multisample || {};
    descriptor.multisample.alphaToCoverageEnabled = value;
  },

  // COLOR

  colorMask: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    const target = getColorState(descriptor, 0);
    target.writeMask = value;
  },

  blend: (_: keyof Parameters, value: any, descriptor: GPURenderPipelineDescriptor) => {
    if (value) {
      addBlendState(descriptor, 0);
    }
  },

  blendColorOperation: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    const blend = addBlendState(descriptor, 0);
    blend.color = blend.color || {};
    blend.color.operation = value;
  },

  blendColorSrcFactor: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    const blend = addBlendState(descriptor, 0);
    blend.color = blend.color || {};
    blend.color.srcFactor = value;
  },

  blendColorDstFactor: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    const blend = addBlendState(descriptor, 0);
    blend.color.dstFactor = value;
  },

  blendAlphaOperation: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    const blend = addBlendState(descriptor, 0);
    blend.alpha = blend.alpha || {};
    blend.alpha.operation = value;
  },

  blendAlphaSrcFactor: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    const blend = addBlendState(descriptor, 0);
    blend.alpha = blend.alpha || {};
    blend.alpha.srcFactor = value;
  },

  blendAlphaDstFactor: (
    _: keyof Parameters,
    value: any,
    descriptor: GPURenderPipelineDescriptor
  ) => {
    const blend = addBlendState(descriptor, 0);
    blend.alpha = blend.alpha || {};
    blend.alpha.dstFactor = value;
  },

  unclippedDepth: (
    _: keyof Parameters,
    value: boolean,
    descriptor: GPURenderPipelineDescriptor,
    features?: Pick<DeviceFeatures, 'has'>
  ) => {
    descriptor.primitive = {
      ...descriptor.primitive,
      unclippedDepth: value && Boolean(features?.has('depth-clip-control'))
    };
  },
  provokingVertex: notSupported,
  polygonMode: notSupported,
  polygonOffsetLine: notSupported,
  clipDistance0: notSupported,
  clipDistance1: notSupported,
  clipDistance2: notSupported,
  clipDistance3: notSupported,
  clipDistance4: notSupported,
  clipDistance5: notSupported,
  clipDistance6: notSupported,
  clipDistance7: notSupported
};

function notSupported(
  key: keyof Parameters,
  value: any,
  descriptor: GPURenderPipelineDescriptor
): void {
  log.warn(`${key} parameter not supported in WebGPU`)();
}

const DEFAULT_PIPELINE_DESCRIPTOR: GPURenderPipelineDescriptor = {
  // depthStencil: {
  //   stencilFront: {},
  //   stencilBack: {},
  //   // depthWriteEnabled: true,
  //   // depthCompare: 'less',
  //   // format: 'depth24plus-stencil8',
  // },

  primitive: {
    cullMode: 'back',
    topology: 'triangle-list'
  },

  vertex: {
    module: undefined!,
    entryPoint: 'main'
  },

  fragment: {
    module: undefined!,
    entryPoint: 'main',
    targets: [
      // { format: props.color0Format || 'bgra8unorm' }
    ]
  },

  layout: 'auto'
};

export function applyParametersToRenderPipelineDescriptor(
  pipelineDescriptor: GPURenderPipelineDescriptor,
  parameters: Parameters = {},
  features?: Pick<DeviceFeatures, 'has'>
): void {
  // Apply defaults
  Object.assign(pipelineDescriptor, {...DEFAULT_PIPELINE_DESCRIPTOR, ...pipelineDescriptor});
  setParameters(pipelineDescriptor, parameters, features);
  if (hasStencilFaceState(parameters)) {
    const depthStencil = addDepthStencil(pipelineDescriptor);
    depthStencil.stencilFront = resolveStencilFace(parameters, parameters.stencilFront);
    depthStencil.stencilBack = resolveStencilFace(parameters, parameters.stencilBack);
  }
  // Factor setters create blend state; explicit disabling must win regardless of key order.
  if (parameters.blend === false) {
    for (const target of pipelineDescriptor.fragment?.targets || []) {
      if (target) delete target.blend;
    }
  }
}

// Apply any supplied parameters
function setParameters(
  pipelineDescriptor: GPURenderPipelineDescriptor,
  parameters: Parameters,
  features?: Pick<DeviceFeatures, 'has'>
): void {
  const [colorTarget] = pipelineDescriptor.fragment?.targets ?? [];
  for (const [key, value] of Object.entries(parameters)) {
    // Depth-only pipelines may reuse parameters from models that normally render to color.
    if (!colorTarget && (key === 'colorMask' || key.startsWith('blend'))) {
      continue;
    }
    if (value === undefined) {
      continue;
    }
    if (key.startsWith('stencil') && key !== 'stencilReadMask' && key !== 'stencilWriteMask') {
      continue;
    }
    const setterFunction = PARAMETER_TABLE[key as keyof Parameters];
    if (setterFunction) {
      setterFunction(key, value, pipelineDescriptor, features);
    } else {
      log.error(`Illegal parameter ${key} in WebGPU`)();
    }
  }
}

/** Returns the configured color target. Callers skip color parameters when it is absent. */
function getColorState(
  descriptor: GPURenderPipelineDescriptor,
  attachment: number
): GPUColorTargetState {
  return (descriptor.fragment?.targets as GPUColorTargetState[])[attachment];
}

function addBlendState(descriptor: GPURenderPipelineDescriptor, attachment: number): GPUBlendState {
  const target = getColorState(descriptor, attachment);
  target.blend = target.blend || {color: {}, alpha: {}};
  return target.blend;
}
