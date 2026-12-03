// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderModuleUniformValue} from '@luma.gl/shaders';
import type {
  FullscreenEffectModule,
  EffectInputSource,
  EffectResource
} from './fullscreen-effect-module';

/** One ordered step in a {@link FullscreenEffectPlan}. */
export type FullscreenEffectStep<TargetNameT extends string = string> = {
  shaderPass: FullscreenEffectModule<any, any, any, any>;
  inputs?: Record<string, EffectInputSource<TargetNameT>>;
  output?: 'previous' | TargetNameT;
  uniforms?: Record<string, ShaderModuleUniformValue>;
};

/** Optional WebGPU compute stage that replaces equivalent fragment-only fallback passes. */
export type FullscreenEffectComputeStage<TargetNameT extends string = string> = {
  /** Stable identifier used for compute resources and command labels. */
  name: string;
  /** Complete WGSL compute entry point with explicit binding locations. */
  source: string;
  /** Existing fragment module that owns the scalar runtime uniforms. */
  uniformModule: string;
  /** Explicit WGSL uniform-buffer binding name used by the compute entry point. */
  uniformBinding: string;
  /** Scalar uniform packing order used by the compute shader. */
  uniformNames: readonly string[];
  /** Composite-pass scalar defaults layered below per-frame runtime overrides. */
  uniforms: Record<string, number>;
  /** Logical source image consumed by the fused compute dispatch. */
  input: EffectInputSource<TargetNameT>;
  /** Mapping from compute storage-texture names to owned render targets. */
  outputs: Record<string, TargetNameT>;
  /** Fragment pass names removed when the WebGPU optimization is supported. */
  replacedPasses: readonly string[];
  /** Compute workgroup width and height in highest-resolution output texels. */
  workgroupSize: readonly [number, number];
};

/**
 * Composition format accepted by FullscreenEffectExecutor. Use EffectDefinition from
 * @luma.gl/engine to author new fullscreen effect chains.
 */
export type FullscreenEffectPlan<TargetNameT extends string = string> = {
  name: string;
  renderTargets?: Record<TargetNameT, EffectResource>;
  /** Selects an implementation for the initial stage before running shared steps. */
  initialPasses?: {
    compute?: Omit<FullscreenEffectComputeStage<TargetNameT>, 'replacedPasses'>;
    fragment: FullscreenEffectStep<TargetNameT>[];
  };
  steps: FullscreenEffectStep<TargetNameT>[];
  /** Optional fused WebGPU dispatch; existing fragment steps remain the portable fallback. */
  compute?: FullscreenEffectComputeStage<TargetNameT>;
};
