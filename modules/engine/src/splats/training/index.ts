// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export {trainSplatScene, type SplatTrainingPhoto} from './train-splat-scene';

export {addPerspectiveSplatTiles} from './differentiable-splat-projection';

export {
  addDifferentiableSplatTiles,
  binDifferentiableSplatTiles
} from './differentiable-splat-tiles';

export type {SplatAdaptationOptions} from './splat-topology';
