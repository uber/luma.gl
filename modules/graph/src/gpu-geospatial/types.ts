// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuSpatial.

import type {GPUGraphDataView, GPUGraphVectorView} from '../gpu-core/gpu-command-graph';

/** Packed two-dimensional f32 positions, either local XY or longitude/latitude values. */
export type GPUFloat32Positions = GPUGraphDataView<'float32x2'> | GPUGraphVectorView<'float32x2'>;

/**
 * Packed raw binary64 XY positions in browser `Float64Array` word order.
 *
 * Each `uint32x4` row stores `[xLowWord, xHighWord, yLowWord, yHighWord]`, matching the
 * `Uint32Array` view of an interleaved browser `Float64Array` on little-endian WebGPU platforms.
 */
export type GPUFloat64Positions = GPUGraphDataView<'uint32x4'> | GPUGraphVectorView<'uint32x4'>;

/** Absolute `[xHigh, xLow, yHigh, yLow]` double-single positions. */
export type GPUDoubleSinglePositions =
  | GPUGraphDataView<'float32x4'>
  | GPUGraphVectorView<'float32x4'>;

/** Packed local or raw binary64 two-dimensional positions. */
export type GPUGeospatialPositions = GPUFloat32Positions | GPUFloat64Positions;

/** One f32 scalar result per row, preserving source chunk topology. */
export type GPUScalarRows = GPUGraphDataView<'float32'> | GPUGraphVectorView<'float32'>;

/** One `[high, low]` double-single scalar per row, preserving source chunk topology. */
export type GPUPreciseScalarRows = GPUGraphDataView<'float32x2'> | GPUGraphVectorView<'float32x2'>;
