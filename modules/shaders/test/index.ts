// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// SHADER MODULE API

import './api/shader-module/shader-module.spec';
import './api/shader-module/shader-module-dependencies.spec';
import './api/shader-module/project-layout-regression.spec';

// utils
import './glsl/get-shader-info.spec';
import './glsl/shader-utils.spec';
import './api/utils/uniform-types.spec';

// shader transpilation
import './api/preprocessor/preprocessor.spec';
import './api/shader-transpiler/transpile-shader.spec';

// shader generation
import './api/shader-generator/generate-shader.spec';

// SHADER ASSEMBLY

import './api/shader-assembly/inject-shader.spec';
import './api/shader-assembly/assemble-shaders.spec';
import './api/shader-assembler.spec';

// SHADER MODULE LIBRARY

// Data utilities
import './modules/math/fp16-utils.spec';
import './modules/math/fp64-arithmetic-compute.spec';
import './modules/math/fp64-arithmetic-transform.spec';
import './modules/math/fp64-utils.spec';
import './modules/geospatial/dggs.spec';
import './modules/volume/volume-raymarch.spec';

// General modules tests
import './modules/modules.spec';

// Math modules
import './modules/utils/random.spec';

// Lighting
import './modules/color/float-colors.spec';
import './modules/lighting/lights.spec';
import './modules/lighting/dirlight.spec';
import './modules/lighting/phong-material.spec';
import './modules/lighting/gouraud-material.spec';
import './modules/lighting/water-material.spec';
import './modules/lighting/pbr-material.spec';

// Engine
import './modules/engine/picking.spec';
import './modules/engine/skin.spec';
