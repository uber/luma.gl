// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// utils
import './api/utils/deep-equal.spec';
import './api/utils/split-uniforms-and-bindings.spec';
import './api/utils/buffer-layout-order.spec';

// model etc
import './api/model/model.spec';
import './api/model/model-indirect.spec';
import './api/animation-loop/animation-loop.spec';
import './api/modules/picking/picking-manager.spec';
import './api/modules/picking/picking-modules.node.spec';

import './api/dynamic-texture/dynamic-texture.spec';
import './api/dynamic-texture/mip-levels.spec';
import './api/dynamic-texture/texture-data.spec';

import './api/geometry/geometries.spec';
import './api/geometry/geometry.spec';
import './api/geometry/geometry-utils.spec';

import './api/geometry/gpu-geometry.spec';

import './api/animation/timeline.spec';
import './api/animation/key-frames.spec';
import './api/animation/animator.spec';
import './api/animation/animation-mixer.spec';
import './api/animation/morph-targets.spec';

// Camera controls
import './api/controls/orbit-controls.spec';

// Scenegraph
import './scenegraph/group-node.spec';
import './scenegraph/scenegraph-node.spec';
import './scenegraph/model-node.spec';

// debug
import './api/debug/get-debug-table-from-shader-layout.spec';

// Experimental
import './api/shader-inputs.spec';
import './api/shader-inputs-types.spec';
import './api/compute/swap.spec';
import './api/compute/buffer-transform.spec';
import './api/compute/texture-transform.spec';
import './api/compute/computation.spec';
import './api/passes/fullscreen-effect-executor.spec';
import './api/models/clip-space.spec';
import './api/models/background-texture-model.spec';
import './api/models/light-models.spec';
