// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {SamplerProps, TextureFormat} from '@luma.gl/shaders/types';
import type {ShaderModule, ShaderModuleUniformValue} from '@luma.gl/shaders';

export type EffectResource = {
  /** Width and height scale relative to the renderer output size. */
  scale?: [number, number];
  /** Render target format. Defaults to the device preferred color format. */
  format?: TextureFormat;
  /** Optional sampling behavior when later passes read this target. */
  sampler?: SamplerProps;
  /** Reuse an earlier transient target with an identical size, format, and sampler. */
  aliasFor?: string;
  /** Allow WebGPU compute shaders to write this target as a storage texture. */
  storage?: boolean;
  /** Resource lifetime. History targets retain their last successfully rendered value. */
  lifetime?: 'transient' | 'history';
  /** Initial value used after construction, resize, or an explicit history reset. */
  initialize?: 'original' | {clearColor: [number, number, number, number]};
};

export type EffectInputSource<TargetNameT extends string = string> =
  | 'original'
  | 'previous'
  | TargetNameT;

/**
 * A FullscreenEffectModule is a ShaderModule that can be run "standalone" (e.g. post processing effects)
 * It adds additional information on how to run the module.
 * A FullscreenEffectModule can require one or more sub passes.
 */
export type FullscreenEffectModule<
  PropsT extends Record<string, any> = Record<string, any>,
  UniformsT extends Record<string, ShaderModuleUniformValue> = NonNullable<
    ShaderModule<PropsT>['uniforms']
  >,
  BindingsT extends Record<string, unknown> = NonNullable<ShaderModule<PropsT>['bindings']>,
  RenderTargetNameT extends string = never
> = ShaderModule<PropsT, UniformsT, BindingsT> & {
  /** A shader pass can run multiple sub passes */
  passes?: FullscreenEffectDraw<UniformsT, Extract<keyof BindingsT, string>, RenderTargetNameT>[];
  // TODO better name
  // subPasses?: FullscreenEffectDraw[];
};

/** Information on how to run a specific sub pass */
export type FullscreenEffectDraw<
  UniformsT extends Record<string, ShaderModuleUniformValue> = Record<
    string,
    ShaderModuleUniformValue
  >,
  BindingNameT extends string = string,
  RenderTargetNameT extends string = string
> = {
  /**
   * Action indicates whether this pass:
   * - filters the color in each pixel (provides a `<pass.name>_filterColor()` shader function)
   * - performs its own sampling (provides a `<pass.name>_sampleColor()` shader function)
   */
  action?: 'filter' | 'sample';
  sampler?: boolean;
  filter?: boolean;
  uniforms?: UniformsT;
  /** Mapping from shader binding name to the logical texture source. */
  inputs?: Partial<Record<BindingNameT | 'sourceTexture', EffectInputSource<RenderTargetNameT>>>;
  /** Output target for this sub pass. Defaults to the shared "previous" chain. */
  output?: 'previous' | RenderTargetNameT;
};
