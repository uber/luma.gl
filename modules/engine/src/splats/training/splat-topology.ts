// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Bounded topology updates after optimization steps, before the next training view. */
export type SplatAdaptationOptions = {
  /** Number of initial landmarks to sample. maxSplats bounds the final population. */
  initialSplats: number;
  /** Number of optimization steps between topology decisions. */
  interval: number;
  /** Remove Gaussians below this opacity. At least the most opaque one survives. */
  pruneOpacity: number;
  /** Minimum magnitude of the position-gradient first moment for splitting. */
  splitGradient: number;
};

/** Compact surviving rows and their optimizer history, then split the strongest eligible survivors. */
export function adaptSplatTopology(
  parameters: Float32Array,
  moments: Float32Array,
  activeCount: number,
  options: SplatAdaptationOptions
) {
  const stride = 14;
  const capacity = parameters.length / stride;
  const indices = Array.from({length: activeCount}, (_, index) => index);
  let survivors = indices.filter(index => parameters[index * stride + 10] >= options.pruneOpacity);
  if (!survivors.length)
    survivors = [
      indices.reduce((best, index) =>
        parameters[index * stride + 10] > parameters[best * stride + 10] ? index : best
      )
    ];
  const gradients = survivors
    .filter(index => parameters[index * stride + 10] >= options.pruneOpacity)
    .map(index => ({
      index,
      gradient: Math.hypot(...[0, 1, 2].map(axis => moments[2 * (index * stride + axis)]))
    }));
  const split = new Set(
    gradients
      .filter(item => item.gradient >= options.splitGradient)
      .sort((first, second) => second.gradient - first.gradient || first.index - second.index)
      .slice(0, capacity - survivors.length)
      .map(item => item.index)
  );
  const pruned = activeCount - survivors.length;
  if (!pruned && !split.size) return {activeCount, pruned, split: 0};
  const sourceSlots = survivors.slice();
  const nextParameters = new Float32Array(parameters.length);
  const nextMoments = new Float32Array(moments.length);
  let nextChild = survivors.length;
  for (const [slot, index] of survivors.entries()) {
    const source = index * stride,
      target = slot * stride;
    nextParameters.set(parameters.subarray(source, source + stride), target);
    nextMoments.set(moments.subarray(source * 2, (source + stride) * 2), target * 2);
    if (!split.has(index)) continue;
    sourceSlots.push(index);
    const child = nextChild++ * stride;
    nextParameters.set(nextParameters.subarray(target, target + stride), child);
    nextMoments.set(nextMoments.subarray(target * 2, (target + stride) * 2), child * 2);
    const scales = parameters.subarray(source + 3, source + 6);
    const axis = scales.indexOf(Math.max(...scales));
    const quaternion = parameters.subarray(source + 6, source + 10);
    const norm = Math.hypot(...quaternion);
    const [real, x, y, z] = norm ? Array.from(quaternion, value => value / norm) : [1, 0, 0, 0];
    const directions = [
      [1 - 2 * (y * y + z * z), 2 * (x * y + real * z), 2 * (x * z - real * y)],
      [2 * (x * y - real * z), 1 - 2 * (x * x + z * z), 2 * (y * z + real * x)],
      [2 * (x * z + real * y), 2 * (y * z - real * x), 1 - 2 * (x * x + y * y)]
    ];
    for (let component = 0; component < 3; component++) {
      const offset = 0.5 * scales[axis] * directions[axis][component];
      nextParameters[target + component] -= offset;
      nextParameters[child + component] += offset;
    }
    nextParameters[target + 3 + axis] = nextParameters[child + 3 + axis] =
      scales[axis] * Math.sqrt(0.75);
    nextParameters[target + 10] = nextParameters[child + 10] =
      1 - Math.sqrt(1 - parameters[source + 10]);
  }
  for (let index = nextChild; index < capacity; index++)
    nextParameters.set(nextParameters.subarray(0, stride), index * stride);
  parameters.set(nextParameters);
  moments.set(nextMoments);
  return {activeCount: nextChild, pruned, split: split.size, sourceSlots};
}
