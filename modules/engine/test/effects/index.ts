// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// Post-processing Modules (Shader passes)
// Blur Filters
import './passes/image-blur-filters/bloom.spec';
import './passes/screen-space/dof.spec';
import './passes/image-blur-filters/gaussianblur.spec';
import './passes/image-blur-filters/tiltshift.spec';
import './passes/image-blur-filters/triangleblur.spec';
import './passes/image-blur-filters/zoomblur.spec';

import './passes/image-adjust-filters/brightnesscontrast.spec';
import './passes/image-adjust-filters/denoise.spec';
import './passes/image-adjust-filters/huesaturation.spec';
import './passes/image-adjust-filters/noise.spec';
import './passes/image-adjust-filters/persistence.spec';
import './passes/image-adjust-filters/sepia.spec';
import './passes/image-adjust-filters/vibrance.spec';
import './passes/image-adjust-filters/vignette.spec';

import './passes/image-fun-filters/colorhalftone.spec';
import './passes/image-fun-filters/dotscreen.spec';
import './passes/image-fun-filters/edgework.spec';
import './passes/image-fun-filters/hexagonalpixelate.spec';
import './passes/image-fun-filters/ink.spec';

import './passes/image-warp-filters/bulgepinch.spec';
import './passes/image-warp-filters/swirl.spec';
import './passes/image-warp-filters/warp.spec';
import './passes/postprocessing-wgsl.spec';
import './passes/camera-finishing.spec';
import './passes/advanced-effects.spec';
