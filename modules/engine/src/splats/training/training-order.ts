// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Select each training camera once per epoch, optionally with a reproducible permutation. */
export function* trainingViews(ids: readonly string[], seed?: number): Generator<string> {
  const order = Array.from(ids);
  let state = seed ?? 0;
  for (;;) {
    if (seed !== undefined) {
      for (let index = order.length - 1; index > 0; index--) {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        const selected = Math.floor((state / 4294967296) * (index + 1));
        [order[index], order[selected]] = [order[selected], order[index]];
      }
    }
    yield* order;
  }
}
