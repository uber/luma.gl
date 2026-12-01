// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../../utils/graph-dispose';
import {type Binding, type ComputePass, Device} from '@luma.gl/core/api';
import {Kernel, type KernelProps} from '../../execution/compute/kernel';
import {DynamicBuffer} from '@luma.gl/core/dynamic';
import {
  isFixedSizeListGPUVectorFormat,
  type GPUData,
  type GPUVector
} from '@luma.gl/graph/gpu-data';
import {assertStorageBufferOffsetAligned} from './gpu-storage-offset-alignment';

/** Metadata supplied to one GPU table computation batch dispatch. */
export type GPUTableComputationBatch = {
  /** Zero-based batch index. */
  batchIndex: number;
  /** Shared logical row count for the current batched vector slice. */
  numRows: number;
};

/** Props for creating a WebGPU computation backed by GPU table vectors. */
export type GPUTableComputationProps = Omit<KernelProps, 'source'> & {source?: string} & {
  /** Ordinary non-table bindings forwarded to {@link Kernel}. */
  bindings?: Record<string, Binding>;
  /** GPU vectors converted to storage-buffer bindings by name. */
  inputVectors?: Record<string, GPUVector>;
};

/**
 * A WebGPU computation that accepts {@link GPUVector} storage bindings.
 *
 * Direct vectors bind once during construction. Aggregate multi-buffer vectors
 * can be dispatched batch-by-batch with {@link dispatchBatches}.
 */
export class GPUTableComputation {
  readonly kernel: Kernel;
  readonly bindings: Record<string, Binding>;

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  destroy(): void {
    this.kernel.destroy();
  }

  setBindings(bindings: Record<string, Binding>): void {
    Object.assign(this.bindings, bindings);
  }

  dispatch(computePass: ComputePass, x: number, y?: number, z?: number): void {
    this.kernel.dispatch(computePass, {bindings: this.bindings, x, y, z});
  }

  /** GPU vectors supplied when the computation was created. */
  readonly inputVectors: Record<string, GPUVector>;
  private readonly baseBindings: Record<string, Binding>;
  private readonly batchState: GPUTableComputationBatchState;

  constructor(device: Device, props: GPUTableComputationProps) {
    const {inputVectors = {}, bindings = {}, ...computationProps} = props;
    assertNoDuplicateBindingNames(inputVectors, bindings);

    const batchState = getGPUTableComputationBatchState(inputVectors);
    // Reject unaligned views before any work can be recorded.
    assertInputVectorOffsetsAligned(device, inputVectors, batchState);
    const baseBindings = {
      ...getDirectVectorBindings(inputVectors),
      ...bindings
    };

    this.kernel = new Kernel(device, {source: '', ...computationProps});
    this.bindings = {...baseBindings};

    this.inputVectors = {...inputVectors};
    this.baseBindings = baseBindings;
    this.batchState = batchState;
  }

  /**
   * Dispatches once per vector batch, rebinding storage ranges before each dispatch.
   *
   * Batches that bind an empty input chunk are skipped, because WebGPU rejects zero-size
   * storage bindings. Their output chunks are left in place, so batch boundaries are preserved.
   */
  dispatchBatches(
    computePass: ComputePass,
    getWorkgroupCount: number | ((batch: GPUTableComputationBatch) => number),
    y?: number,
    z?: number
  ): void {
    for (let batchIndex = 0; batchIndex < this.batchState.batchCount; batchIndex++) {
      if (this.batchState.emptyBatches[batchIndex]) {
        continue;
      }
      const batch = {
        batchIndex,
        numRows: this.batchState.batchRowCounts[batchIndex]
      } satisfies GPUTableComputationBatch;
      this.setBindings({
        ...this.baseBindings,
        ...getBatchVectorBindings(this.inputVectors, batchIndex)
      });

      const workgroupCount =
        typeof getWorkgroupCount === 'function' ? getWorkgroupCount(batch) : getWorkgroupCount;
      this.dispatch(computePass, workgroupCount, y, z);
    }

    this.setBindings(this.baseBindings);
  }
}

type GPUTableComputationBatchState = {
  batchCount: number;
  batchRowCounts: number[];
  /** Whether each batch binds at least one zero-row input chunk. */
  emptyBatches: boolean[];
};

function getGPUTableComputationBatchState(
  inputVectors: Record<string, GPUVector>
): GPUTableComputationBatchState {
  const batchedVectorEntries = Object.entries(inputVectors).filter(([, vector]) =>
    requiresBatchBinding(vector)
  );
  const hasEmptyDirectVector = Object.values(inputVectors).some(
    vector => !requiresBatchBinding(vector) && vector.length === 0
  );
  if (batchedVectorEntries.length === 0) {
    const firstVector = Object.values(inputVectors)[0];
    return {
      batchCount: 1,
      batchRowCounts: [firstVector?.length ?? 0],
      emptyBatches: [hasEmptyDirectVector]
    };
  }

  const [referenceName, referenceVector] = batchedVectorEntries[0];
  const batchCount = referenceVector.data.length;
  const batchRowCounts = referenceVector.data.map(data => data.length);

  for (const [name, vector] of batchedVectorEntries.slice(1)) {
    if (vector.data.length !== batchCount) {
      throw new Error(
        `GPUTableComputation vector "${name}" batch count does not match "${referenceName}"`
      );
    }
    vector.data.forEach((data, batchIndex) => {
      if (data.length !== batchRowCounts[batchIndex]) {
        throw new Error(
          `GPUTableComputation vector "${name}" batch ${batchIndex} rows do not match "${referenceName}"`
        );
      }
    });
  }

  return {
    batchCount,
    batchRowCounts,
    emptyBatches: batchRowCounts.map(rowCount => hasEmptyDirectVector || rowCount === 0)
  };
}

function requiresBatchBinding(vector: GPUVector): boolean {
  return vector.data.length !== 1;
}

/**
 * Checks that every chunk bound as storage starts at an aligned byte offset.
 * Chunks of skipped batches count as zero rows, because `dispatchBatches` never binds them.
 */
function assertInputVectorOffsetsAligned(
  device: Device,
  inputVectors: Record<string, GPUVector>,
  batchState: GPUTableComputationBatchState
): void {
  for (const vector of Object.values(inputVectors)) {
    const batched = requiresBatchBinding(vector);
    vector.data.forEach((data, batchIndex) => {
      const numRows = batched && batchState.emptyBatches[batchIndex] ? 0 : data.length;
      assertStorageBufferOffsetAligned(device, data.byteOffset, numRows);
    });
  }
}

function getDirectVectorBindings(inputVectors: Record<string, GPUVector>): Record<string, Binding> {
  const bindings: Record<string, Binding> = {};
  for (const [name, vector] of Object.entries(inputVectors)) {
    if (!requiresBatchBinding(vector)) {
      bindings[name] = getDirectVectorBinding(vector);
    }
  }
  return bindings;
}

function getDirectVectorBinding(vector: GPUVector): Binding {
  return getGPUDataBinding(getSingleGPUVectorData(vector));
}

function getBatchVectorBindings(
  inputVectors: Record<string, GPUVector>,
  batchIndex: number
): Record<string, Binding> {
  const bindings: Record<string, Binding> = {};
  for (const [name, vector] of Object.entries(inputVectors)) {
    if (!requiresBatchBinding(vector)) {
      continue;
    }
    const data = vector.data[batchIndex];
    if (!data) {
      throw new Error(`GPUTableComputation vector "${name}" is missing batch ${batchIndex}`);
    }
    bindings[name] = getGPUDataBinding(data);
  }
  return bindings;
}

function getGPUDataBinding(data: GPUData): Binding {
  const fixedSizeListByteLength =
    data.format && isFixedSizeListGPUVectorFormat(data.format)
      ? data.length === 0
        ? 0
        : (data.length - 1) * data.byteStride + data.rowByteLength
      : undefined;
  return {
    buffer: getGPUDataBuffer(data),
    offset: data.byteOffset,
    size:
      fixedSizeListByteLength === undefined
        ? (data.valueByteLength ?? data.length * data.byteStride)
        : Math.max(data.valueByteLength ?? 0, fixedSizeListByteLength)
  };
}

function getGPUDataBuffer(data: GPUData) {
  return data.buffer instanceof DynamicBuffer ? data.buffer.buffer : data.buffer;
}

function getSingleGPUVectorData(vector: GPUVector): GPUData {
  const [data, ...remainingData] = vector.data;
  if (!data || remainingData.length > 0) {
    throw new Error(
      `GPUTableComputation vector "${vector.name}" requires exactly one GPUData chunk`
    );
  }
  return data;
}

function assertNoDuplicateBindingNames(
  inputVectors: Record<string, GPUVector>,
  bindings: Record<string, Binding>
): void {
  for (const name of Object.keys(inputVectors)) {
    if (name in bindings) {
      throw new Error(`GPUTableComputation binding "${name}" duplicates an explicit binding`);
    }
  }
}
