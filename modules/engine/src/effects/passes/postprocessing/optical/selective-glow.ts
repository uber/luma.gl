// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';
import {gaussianBlur} from '../image-blur-filters/gaussianblur';
import {OPTICAL_TARGET, opticalComposite, opticalHighlights} from './optical-textures';

/** Options for blurring and adding a caller-selected highlight field. */
export type SelectiveGlowProps = {
  /** Gaussian radius in half-resolution texels. Defaults to twelve. */
  radius?: number;
  /** Additive gain on the blurred RGB. Defaults to one. */
  intensity?: number;
};

/**
 * Adds glow only from a caller-provided RGB emission or selection texture.
 * Bind that texture as `highlightTexture`, with zero RGB outside the selected
 * regions. The input alpha is ignored. The effect blurs at half resolution
 * using the existing Gaussian shader, then composites over the color chain.
 * Use before tone mapping with linear HDR color and a floating-point target.
 */
export const selectiveGlowEffect = {
  name: 'selectiveGlow',
  resources: {
    highlights: OPTICAL_TARGET,
    horizontal: OPTICAL_TARGET,
    glow: OPTICAL_TARGET
  },
  optionDefaults: {radius: 12, intensity: 1},
  optionUniforms: {
    gaussianBlur: {radius: {option: 'radius'}},
    opticalComposite: {intensity: {option: 'intensity'}}
  },
  passes: [
    {kind: 'sample', module: opticalHighlights, output: 'highlights'},
    {
      kind: 'sample',
      module: gaussianBlur,
      inputs: {sourceTexture: 'highlights'},
      uniforms: {delta: [1, 0]},
      output: 'horizontal'
    },
    {
      kind: 'sample',
      module: gaussianBlur,
      inputs: {sourceTexture: 'horizontal'},
      uniforms: {delta: [0, 1]},
      output: 'glow'
    },
    {
      kind: 'filter',
      module: opticalComposite,
      inputs: {sourceTexture: 'previous', opticalContribution: 'glow'},
      output: 'previous'
    }
  ]
} as const satisfies ConfigurableEffectDefinition<
  SelectiveGlowProps,
  'highlights' | 'horizontal' | 'glow'
>;
