// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  bevelEffect,
  bloom,
  brightnessContrast,
  bulgePinch,
  colorHalftone,
  curvesEffect,
  denoise,
  displacementMapEffect,
  dotScreen,
  dropShadowEffect,
  edgeWork,
  fxaa,
  gaussianBlur,
  hexagonalPixelate,
  highPassEffect,
  hueSaturation,
  ink,
  lensFlareEffect,
  levelsEffect,
  liftGammaGainEffect,
  lightShaftsEffect,
  magnify,
  localContrastEffect,
  sharpenEffect,
  noise,
  posterizeEffect,
  selectiveGlowEffect,
  sepia,
  shadowsHighlightsEffect,
  smaaEffect,
  swirl,
  thresholdEffect,
  tiltShift,
  toneMapping,
  triangleBlur,
  vibrance,
  vignette,
  zoomBlur
} from '@luma.gl/engine/effects';
import type {EffectDefinition} from '@luma.gl/engine';
import type {ShaderModule} from '@luma.gl/shaders/assembler';

export type EffectCategory =
  | 'Color & Tone'
  | 'Blur & Glow'
  | 'Stylize'
  | 'Warp & Lens'
  | 'Finish & Detail'
  | 'Layer Styles';

export type EffectDetails = {
  label: string;
  description: string;
  category: EffectCategory;
};

/** Reuses the production sharpening variant as a focused gallery entry. */
const unsharpMaskPreview = {
  name: 'unsharpMask',
  optionDefaults: {...sharpenEffect.optionDefaults, mode: 'unsharp-mask'},
  optionUniforms: sharpenEffect.optionUniforms,
  ...sharpenEffect.variants.values['unsharp-mask']
} as const satisfies EffectDefinition;

export const EFFECT_CATEGORY_ORDER: readonly EffectCategory[] = [
  'Color & Tone',
  'Blur & Glow',
  'Stylize',
  'Warp & Lens',
  'Finish & Detail',
  'Layer Styles'
];

/** Full definitions whose render passes extend beyond the gallery's shader metadata. */
export const EFFECT_DEFINITIONS: Record<string, EffectDefinition> = {
  curves: curvesEffect,
  liftGammaGain: liftGammaGainEffect,
  shadowsHighlights: shadowsHighlightsEffect,
  lensFlare: lensFlareEffect,
  lightShafts: lightShaftsEffect,
  selectiveGlow: selectiveGlowEffect,
  smaa: smaaEffect,
  levels: levelsEffect,
  bevel: bevelEffect,
  displacementMap: displacementMapEffect,
  dropShadow: dropShadowEffect,
  highPass: highPassEffect,
  localContrast: localContrastEffect,
  unsharpMask: unsharpMaskPreview,
  posterize: posterizeEffect,
  threshold: thresholdEffect
};

/** Shader uniform modules for gallery radius controls owned by an internal pass. */
export const EFFECT_RADIUS_MODULES: Readonly<Record<string, string>> = {
  dropShadow: dropShadowEffect.passes[0].module.name,
  highPass: highPassEffect.passes[0].module.name,
  localContrast: localContrastEffect.passes[0].module.name,
  unsharpMask: unsharpMaskPreview.passes[0].module.name
};

/** Adds the detail radius control alongside the composite module's controls. */
function makeDetailControls(module: ShaderModule, radius: number): ShaderModule {
  return {
    ...module,
    propTypes: {...module.propTypes, radius: {value: radius, min: 0, max: 32}}
  };
}

export const EFFECT_SHADER_PASSES: Record<string, ShaderModule> = {
  brightnessContrast,
  hueSaturation,
  curves: curvesEffect.passes[0].module,
  liftGammaGain: liftGammaGainEffect.passes[0].module,
  shadowsHighlights: shadowsHighlightsEffect.passes[3].module,
  levels: levelsEffect.passes[0].module,
  sepia,
  toneMapping,
  vibrance,
  bloom,
  gaussianBlur,
  tiltShift,
  triangleBlur,
  zoomBlur,
  colorHalftone,
  posterize: posterizeEffect.passes[0].module,
  threshold: thresholdEffect.passes[0].module,
  dotScreen,
  edgeWork,
  hexagonalPixelate,
  ink,
  bulgePinch,
  displacementMap: displacementMapEffect.passes[0].module,
  magnify,
  swirl,
  denoise,
  fxaa,
  smaa: smaaEffect.passes[0].module,
  bevel: bevelEffect.passes[0].module,
  dropShadow: {
    ...dropShadowEffect.passes[2].module,
    propTypes: {
      ...dropShadowEffect.passes[2].module.propTypes,
      radius: {value: dropShadowEffect.optionDefaults.radius, min: 0, softMax: 48}
    }
  },
  selectiveGlow: {name: selectiveGlowEffect.name},
  lensFlare: {
    ...lensFlareEffect.passes[1].module,
    propTypes: {
      ghostIntensity: {value: lensFlareEffect.optionDefaults.ghostIntensity, min: 0, softMax: 2},
      haloIntensity: {value: lensFlareEffect.optionDefaults.haloIntensity, min: 0, softMax: 2},
      starburstIntensity: {
        value: lensFlareEffect.optionDefaults.starburstIntensity,
        min: 0,
        softMax: 2
      }
    }
  },
  lightShafts: lightShaftsEffect.passes[0].module,
  highPass: makeDetailControls(
    highPassEffect.passes[2].module,
    highPassEffect.optionDefaults.radius
  ),
  localContrast: makeDetailControls(
    localContrastEffect.passes[2].module,
    localContrastEffect.optionDefaults.radius
  ),
  unsharpMask: makeDetailControls(
    unsharpMaskPreview.passes[2].module,
    unsharpMaskPreview.optionDefaults.radius
  ),
  noise,
  vignette
};

export const EFFECT_DETAILS: Record<string, EffectDetails> = {
  curves: {
    label: 'Curves',
    description: 'Remaps each color channel through a sampled response curve.',
    category: 'Color & Tone'
  },
  liftGammaGain: {
    label: 'Lift, Gamma, Gain',
    description: 'Adjusts shadows, midtones, and overall RGB independently.',
    category: 'Color & Tone'
  },
  shadowsHighlights: {
    label: 'Shadows and Highlights',
    description: 'Recovers dark or bright regions using local luminance.',
    category: 'Color & Tone'
  },
  bevel: {
    label: 'Bevel',
    description: 'Highlights and shades the edge of an alpha layer.',
    category: 'Layer Styles'
  },
  dropShadow: {
    label: 'Drop Shadow',
    description: 'Places a blurred shadow behind an alpha layer.',
    category: 'Layer Styles'
  },
  threshold: {
    label: 'Threshold',
    description: 'Turns the image into black and white at a chosen brightness cutoff.',
    category: 'Stylize'
  },
  posterize: {
    label: 'Posterize',
    description: 'Reduces the range of colors to visible bands.',
    category: 'Stylize'
  },
  displacementMap: {
    label: 'Displacement Map',
    description: 'Warps the image using horizontal and vertical offsets from a texture.',
    category: 'Warp & Lens'
  },
  selectiveGlow: {
    label: 'Selective Glow',
    description: 'Blurs and adds a selected RGB highlight field.',
    category: 'Blur & Glow'
  },
  lensFlare: {
    label: 'Lens Flare',
    description: 'Adds lens ghosts, halos, and diffraction rays from highlights.',
    category: 'Warp & Lens'
  },
  lightShafts: {
    label: 'Light Shafts',
    description: 'Streaks visible light away from a projected source.',
    category: 'Blur & Glow'
  },
  highPass: {
    label: 'High Pass',
    description: 'Displays detail around a neutral gray background.',
    category: 'Finish & Detail'
  },
  localContrast: {
    label: 'Local Contrast',
    description: 'Increases contrast relative to the neighboring luminance.',
    category: 'Finish & Detail'
  },
  unsharpMask: {
    label: 'Unsharp Mask',
    description: 'Sharpens detail by subtracting an adjustable Gaussian blur.',
    category: 'Finish & Detail'
  },
  smaa: {
    label: 'SMAA',
    description: 'Smooths jagged edges using a single frame.',
    category: 'Finish & Detail'
  },
  brightnessContrast: {
    label: 'Brightness + Contrast',
    description: 'Shapes the image range before the final presentation.',
    category: 'Color & Tone'
  },
  hueSaturation: {
    label: 'Hue + Saturation',
    description: 'Rotates the palette and controls chroma intensity.',
    category: 'Color & Tone'
  },
  levels: {
    label: 'Levels',
    description: 'Adjusts input and output ranges and midtone gamma by RGB channel.',
    category: 'Color & Tone'
  },
  sepia: {
    label: 'Sepia',
    description: 'Warms the image with a controllable vintage photographic tint.',
    category: 'Color & Tone'
  },
  toneMapping: {
    label: 'Tone Mapping',
    description: 'Maps scene brightness through a filmic curve with exposure control.',
    category: 'Color & Tone'
  },
  vibrance: {
    label: 'Vibrance',
    description: 'Raises quieter colors while protecting already saturated hues.',
    category: 'Color & Tone'
  },
  bloom: {
    label: 'Bloom',
    description: 'Spreads selected highlights into a soft luminous halo.',
    category: 'Blur & Glow'
  },
  gaussianBlur: {
    label: 'Gaussian Blur',
    description: 'Softens the image with a smooth, separable Gaussian blur.',
    category: 'Blur & Glow'
  },
  tiltShift: {
    label: 'Tilt Shift',
    description: 'Keeps a chosen focal band sharp while blurring its surroundings.',
    category: 'Blur & Glow'
  },
  triangleBlur: {
    label: 'Triangle Blur',
    description: 'Blends neighboring pixels with a lightweight triangular falloff.',
    category: 'Blur & Glow'
  },
  zoomBlur: {
    label: 'Zoom Blur',
    description: 'Pulls samples toward a focal point for a kinetic rush.',
    category: 'Blur & Glow'
  },
  colorHalftone: {
    label: 'Color Halftone',
    description: 'Separates color channels into a rotating print-screen pattern.',
    category: 'Stylize'
  },
  dotScreen: {
    label: 'Dot Screen',
    description: 'Transforms luminance into a rotating monochrome print pattern.',
    category: 'Stylize'
  },
  edgeWork: {
    label: 'Edge Work',
    description: 'Isolates fine image contours into a high-contrast line drawing.',
    category: 'Stylize'
  },
  hexagonalPixelate: {
    label: 'Hexagonal Pixelate',
    description: 'Rebuilds the scene as a mosaic of adjustable hexagonal cells.',
    category: 'Stylize'
  },
  ink: {
    label: 'Ink',
    description: 'Extracts local contrast into a graphic hand-inked treatment.',
    category: 'Stylize'
  },
  bulgePinch: {
    label: 'Bulge + Pinch',
    description: 'Pushes pixels outward or pulls them inward around a lens center.',
    category: 'Warp & Lens'
  },
  magnify: {
    label: 'Magnify',
    description: 'Places an adjustable circular magnifying lens over the image.',
    category: 'Warp & Lens'
  },
  swirl: {
    label: 'Swirl',
    description: 'Warps pixels around a configurable lens center.',
    category: 'Warp & Lens'
  },
  denoise: {
    label: 'Denoise',
    description: 'Smooths unwanted grain while preserving local image structure.',
    category: 'Finish & Detail'
  },
  fxaa: {
    label: 'FXAA',
    description: 'Smooths jagged high-contrast edges with fast approximate antialiasing.',
    category: 'Finish & Detail'
  },
  noise: {
    label: 'Noise',
    description: 'Adds adjustable monochrome grain for a tactile film finish.',
    category: 'Finish & Detail'
  },
  vignette: {
    label: 'Vignette',
    description: 'Guides attention with a soft radial falloff.',
    category: 'Finish & Detail'
  }
};
