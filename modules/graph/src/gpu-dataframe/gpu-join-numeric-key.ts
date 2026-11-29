// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

/** Converts a representable integral Float32 key without rounding a numeric join peer. */
export function makeGPUFloatJoinKeySource(target: 'sint32' | 'uint32'): string {
  /** Use exclusive upper bounds to avoid rounding the integer maximum to the next float. */
  const range =
    target === 'sint32'
      ? 'value >= -2147483648.0 && value < 2147483648.0'
      : 'value >= 0.0 && value < 4294967296.0';
  return `
    let value = bitcast<f32>(rawKey);
    let fits = (rawKey & 0x7fffffffu) < 0x7f800000u && value == trunc(value) && ${range};
    let key = ${target === 'sint32' ? 'bitcast<u32>(i32(value))' : 'u32(value)'};
  `;
}
