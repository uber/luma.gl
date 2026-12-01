// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ConfigurableEffectDefinition} from '../../../../api/passes/effect-renderer';
import {
  bloomLensArtifactsPass,
  type BloomLensEffectsOptions
} from '../image-blur-filters/bloom-lens-effects';
import {OPTICAL_TARGET, opticalComposite, opticalHighlights} from './optical-textures';

/**
 * Options for standalone lens artifacts. Reuses the existing bloom lens
 * controls for ghost reflections, halos, diffraction rays, and dispersion.
 */
export type LensFlareProps = Omit<BloomLensEffectsOptions, 'dirtIntensity'>;

/** Standalone defaults make ghosts and a soft halo visible without starbursts. */
const LENS_FLARE_DEFAULTS = {
  ...bloomLensArtifactsPass.defaultUniforms,
  ghostIntensity: 0.4,
  haloIntensity: 0.2
} as const;

/**
 * Adds the existing bloom lens artifacts without the bloom pyramid or an
 * implicit brightness threshold. Bind a caller-owned RGB highlight image as
 * `highlightTexture`. The effect uses the same ghost, halo and diffraction
 * implementation as bloom and preserves the source alpha when compositing.
 */
export const lensFlareEffect = {
  name: 'lensFlare',
  resources: {highlights: OPTICAL_TARGET, lens: OPTICAL_TARGET},
  optionDefaults: LENS_FLARE_DEFAULTS,
  optionUniforms: {
    bloomLens: {
      starburstIntensity: {option: 'starburstIntensity'},
      starburstSpikes: {option: 'starburstSpikes'},
      starburstLength: {option: 'starburstLength'},
      starburstRotation: {option: 'starburstRotation'},
      ghostIntensity: {option: 'ghostIntensity'},
      ghostCount: {option: 'ghostCount'},
      ghostSpacing: {option: 'ghostSpacing'},
      haloIntensity: {option: 'haloIntensity'},
      haloRadius: {option: 'haloRadius'},
      chromaticAberration: {option: 'chromaticAberration'}
    }
  },
  passes: [
    {kind: 'sample', module: opticalHighlights, output: 'highlights'},
    {
      kind: 'sample',
      module: bloomLensArtifactsPass,
      inputs: {sourceTexture: 'highlights', glowTexture: 'highlights'},
      output: 'lens'
    },
    {
      kind: 'filter',
      module: opticalComposite,
      inputs: {sourceTexture: 'previous', opticalContribution: 'lens'},
      output: 'previous'
    }
  ]
} as const satisfies ConfigurableEffectDefinition<LensFlareProps, 'highlights' | 'lens'>;
