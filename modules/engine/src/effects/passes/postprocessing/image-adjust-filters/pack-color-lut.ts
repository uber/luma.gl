// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Describes the decimal RGB samples before packing them into a GPU texture. */
export type PackColorLutOptions = {
  /** Edge of a cube or number of entries in a 1D shaper. */
  size: number;
  /** A 3D LUT or a 1D shaper. Defaults to a cube. */
  dimension?: 'cube' | 'shaper';
  /** Maximum 2D texture width and height. Pass the target device's limit. */
  maxTextureDimension: number;
};

/** Data and dimensions accepted by `Device.createTexture()`. */
export type PackedColorLut = {
  width: number;
  height: number;
  format: 'rgba32float';
  data: Float32Array;
};

/**
 * Packs decoded RGB lookup values into a numeric 2D texture.
 *
 * Cube values are in red-fastest, green-next, blue-slowest order. Blue slices
 * advance across columns and then down rows. The original single-row layout is
 * used if it fits the device. Supply `lutSize` on the grading effect for tiled
 * cubes. A shaper fills scanlines of RGB triplets. Output values outside the
 * normalized range are retained as floating-point data.
 */
export function packColorLut(
  values: ArrayLike<number>,
  options: PackColorLutOptions
): PackedColorLut {
  const {size, dimension = 'cube', maxTextureDimension} = options;
  const sliceCount = size;
  const sliceWidth = dimension === 'cube' ? size : 1;
  const sliceHeight = dimension === 'cube' ? size : 1;
  const entryCount = sliceWidth * sliceHeight * sliceCount;
  if (!Number.isSafeInteger(size) || size < 2 || values.length !== entryCount * 3) {
    throw new Error('Invalid RGB lookup table size or sample count');
  }
  const columns = Math.min(sliceCount, Math.floor(maxTextureDimension / sliceWidth));
  const width = columns * sliceWidth;
  const height = Math.ceil(sliceCount / columns) * sliceHeight;
  if (!Number.isSafeInteger(maxTextureDimension) || columns < 1 || height > maxTextureDimension) {
    throw new Error('Color lookup table exceeds the device texture limit');
  }

  const data = new Float32Array(width * height * 4);
  for (let slice = 0; slice < sliceCount; slice++) {
    const tileX = (slice % columns) * sliceWidth;
    const tileY = Math.floor(slice / columns) * sliceHeight;
    for (let row = 0; row < sliceHeight; row++) {
      for (let column = 0; column < sliceWidth; column++) {
        const source = ((slice * sliceHeight + row) * sliceWidth + column) * 3;
        const target = ((tileY + row) * width + tileX + column) * 4;
        data[target] = values[source];
        data[target + 1] = values[source + 1];
        data[target + 2] = values[source + 2];
        data[target + 3] = 1;
      }
    }
  }
  return {width, height, format: 'rgba32float', data};
}
