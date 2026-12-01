// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {GPUSort} from '../gpu-core/gpu-sort';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {type GPUCommandGraph, type GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {addGPUAnalyticsWordPass} from './gpu-analytics-compiler-utils';
import type {GPUDataFrameQueryParameters} from './gpu-query-compiler';

/** Prepared right-side tuples and provenance before staging the index. @internal */
export type GPUJoinPairBatch = {
  /** Validity word followed by packed key components. */
  keys: GPUGraphDataView<'uint32'>;
  /** Number of tuples in this batch. */
  length: number;
  /** Original source row ID of its first tuple. */
  first: number;
  /** First packed tuple in the borrowed source view. */
  offset?: number;
};

/** Stable sorted hash keys address the original staged tuple order. @internal */
export type GPUJoinPairIndex = {
  /** Packed right tuples with an additional original row ID word. */
  tuples: GPUGraphDataView<'uint32'>;
  /** Stable candidate hash ordering. */
  hashes: GPUGraphDataView<'uint32'>;
  /** Tuple ordinals in the same order as hashes. */
  ordinals: GPUGraphDataView<'uint32'>;
  /** Number of right candidates in the index. */
  length: number;
};

/** Stages the right tuples and sorts their hashes once for all left batches. @internal */
export function buildGPUJoinPairIndex(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  batches: readonly GPUJoinPairBatch[],
  keyCount: number,
  id: string
): GPUJoinPairIndex {
  /** Number of right tuples across original batches. */
  const length = batches.reduce((sum, batch) => sum + batch.length, 0);
  /** Layout appends the original row ID after the validity and component words. */
  const stride = keyCount + 1;
  /** Source order is preserved by the ordinal associated with each hash. */
  const tuples = createTransientView(graph, id + '-tuples', 'uint32', length * (stride + 1));
  /** Unsorted hash values for the right tuple stream. */
  const rawHashes = createTransientView(graph, id + '-raw-hashes', 'uint32', length);
  /** Original staged ordinal paired with each unsorted hash. */
  const rawOrdinals = createTransientView(graph, id + '-raw-ordinals', 'uint32', length);
  /** Right index keys and ordinals are distinct sorted outputs. */
  const hashes = createTransientView(graph, id + '-hashes', 'uint32', length);
  /** Stable permutation used to address right tuples during probes. */
  const ordinals = createTransientView(graph, id + '-ordinals', 'uint32', length);
  /** Dense staged offset independent of original source row-ID offsets. */
  let offset = 0;

  for (const [batchIndex, batch] of batches.entries()) {
    addGPUAnalyticsWordPass(
      graph,
      id + '-stage-' + batchIndex,
      batch.length,
      {
        sourceKeys: {view: batch.keys, access: 'read'},
        tuples: {view: tuples, access: 'write'},
        hashes: {view: rawHashes, access: 'write'},
        ordinals: {view: rawOrdinals, access: 'write'}
      },
      `
let row = (${batch.offset ?? 0}u + index) * ${stride}u;
let ordinal = ${offset}u + index;
let destination = ordinal * ${stride + 1}u;
for (var word = 0u; word < ${stride}u; word++) {
  tuples[destination + word] = sourceKeys[row + word];
}
tuples[destination + ${stride}u] = ${batch.first}u + index;
${makeGPUJoinPairHashSource('sourceKeys', 'row', keyCount)}
hashes[ordinal] = hash;
ordinals[ordinal] = ordinal;
`
    );
    offset += batch.length;
  }

  graph.add(
    new GPUSort({
      id: id + '-sort',
      keys: rawHashes,
      values: rawOrdinals,
      outputKeys: hashes,
      outputValues: ordinals,
      algorithm: 'radix'
    })
  );
  return {tuples, hashes, ordinals, length};
}

/** Emits the same 32-bit tuple hash for candidate construction and probing. @internal */
function makeGPUJoinPairHashSource(buffer: string, row: string, keyCount: number): string {
  return `
var hash = 2166136261u;
for (var component = 1u; component <= ${keyCount}u; component++) {
  hash = (hash ^ ${buffer}[${row} + component]) * 16777619u;
  hash ^= hash >> 16u;
}
`;
}

/** Finds the candidate interval once per left row using binary bounds. @internal */
export function makeGPUJoinPairProbeSource(keyCount: number, length: number): string {
  return `
${makeGPUJoinPairHashSource('leftKeys', 'leftRow', keyCount)}
var lower = 0u;
var upper = ${length}u;
while (lower < upper) {
  let middle = lower + (upper - lower) / 2u;
  if (candidateHashes[middle] < hash) { lower = middle + 1u; }
  else { upper = middle; }
}
let candidateStart = lower;
upper = ${length}u;
while (lower < upper) {
  let middle = lower + (upper - lower) / 2u;
  if (candidateHashes[middle] <= hash) { lower = middle + 1u; }
  else { upper = middle; }
}
let candidateEnd = lower;
`;
}
