// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import type {TypedArrayConstructor} from '@math.gl/core/types';
import {dataTypeDecoder} from '@luma.gl/core/api';

const ARRAY_TEST_CASES: {typedArray: TypedArrayConstructor}[] = [
  {typedArray: Uint8Array},
  {typedArray: Int8Array},
  {typedArray: Uint16Array},
  {typedArray: Int16Array},
  {typedArray: Uint32Array},
  {typedArray: Int32Array},
  {typedArray: Float32Array}
];

it('shadertypes#getDataType', () => {
  for (const {typedArray} of ARRAY_TEST_CASES) {
    const dataType = dataTypeDecoder.getDataType(typedArray);
    const result = dataTypeDecoder.getTypedArrayConstructor(dataType);
    expect(
      typedArray,
      `TypedArray '${typedArray.name}, () => ${dataType} => ${result.name}`
    ).toEqual(result);
  }
  void 0;
});
