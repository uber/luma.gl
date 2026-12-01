// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../utils/graph-dispose';
import {assert, Buffer, type Device} from '@luma.gl/core/api';
import {
  GPUCommandGraph,
  type CompiledGPUCommandGraph,
  type GPUGraphDataView
} from './gpu-command-graph';
import type {GPUCommandGraphNode} from './gpu-command-node';
import {createGPUScalar} from './gpu-scalar';
import {gateGPUCommandNodes} from './gpu-scalar-dispatch-gate';

export type GPUIterationBatchProps<Parameters = void> = {
  id?: string;
  /** Borrowed uint32 word: nonzero continues, zero means converged. Requires COPY_SRC | COPY_DST. */
  active: Buffer;
  iterationsPerBatch: number;
  /** Build one round. Write active=0 at convergence. State buffers must persist between batches. */
  createIteration(context: {
    graph: GPUCommandGraph<Parameters>;
    active: GPUGraphDataView<'uint32'>;
    /** Position within this reusable batch, independent of the total iteration budget. */
    index: number;
  }): readonly GPUCommandGraphNode<Parameters>[];
};

export type GPUIterationBatchResult = {
  converged: boolean;
  budgetExhausted: boolean;
  batchCount: number;
  /** Upper bound on rounds executed; GPU gating skips remaining rounds after convergence. */
  scheduledIterations: number;
  /** Maximum node count of any batch graph used by this run. */
  compiledNodeCount: number;
};

/** Reuses a bounded GPU-gated graph, reading its continuation word once per submission. */
export class GPUIterationBatch<Parameters = void> {
  private compiled?: CompiledGPUCommandGraph<Parameters>;
  private running = false;
  private destroyed = false;
  readonly props: Readonly<GPUIterationBatchProps<Parameters>>;

  /** Configures bounded GPU iteration batches and the active flag checked between submissions. */
  constructor(
    readonly device: Device,
    props: GPUIterationBatchProps<Parameters>
  ) {
    assert(Number.isSafeInteger(props.iterationsPerBatch) && props.iterationsPerBatch > 0);
    assert(props.active.device === device && props.active.byteLength >= 4);
    assert(
      (props.active.usage & (Buffer.COPY_SRC | Buffer.COPY_DST)) ===
        (Buffer.COPY_SRC | Buffer.COPY_DST)
    );
    this.props = Object.freeze({...props});
  }

  /**
   * Submits iteration batches until the active flag clears or the supplied iteration budget is
   * exhausted.
   */
  async run(options: {
    maximumIterations: number;
    parameters: Parameters;
  }): Promise<GPUIterationBatchResult> {
    assert(!this.running && !this.destroyed);
    assert(Number.isSafeInteger(options.maximumIterations) && options.maximumIterations > 0);
    this.running = true;
    let tail: CompiledGPUCommandGraph<Parameters> | undefined;
    let scheduledIterations = 0;
    let batchCount = 0;
    let compiledNodeCount = 0;
    try {
      while (scheduledIterations < options.maximumIterations) {
        const count = Math.min(
          this.props.iterationsPerBatch,
          options.maximumIterations - scheduledIterations
        );
        if (count === this.props.iterationsPerBatch && !this.compiled)
          this.compiled = this.compile(count);
        if (count !== this.props.iterationsPerBatch && !tail) tail = this.compile(count);
        const compiled = count === this.props.iterationsPerBatch ? this.compiled! : tail!;
        compiledNodeCount = Math.max(compiledNodeCount, compiled.stats.nodeOrder.length);
        const encoder = this.device.createCommandEncoder();
        compiled.encode(encoder, {parameters: options.parameters});
        this.device.submit(encoder.finish());
        scheduledIterations += count;
        batchCount++;
        const bytes = await this.props.active.readAsync(0, 4);
        const active = new Uint32Array(bytes.buffer, bytes.byteOffset, 1)[0];
        if (!active)
          return {
            converged: true,
            budgetExhausted: false,
            batchCount,
            scheduledIterations,
            compiledNodeCount
          };
      }
      return {
        converged: false,
        budgetExhausted: true,
        batchCount,
        scheduledIterations,
        compiledNodeCount
      };
    } finally {
      tail?.destroy();
      this.running = false;
    }
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Releases the cached full-size batch graph after the current run has finished. */
  destroy(): void {
    assert(!this.running);
    if (this.destroyed) return;
    this.compiled?.destroy();
    this.destroyed = true;
  }

  private compile(count: number): CompiledGPUCommandGraph<Parameters> {
    const graph = new GPUCommandGraph<Parameters>(this.device, {
      id: this.props.id ?? 'gpu-iteration-batch'
    });
    const active = createGPUScalar(graph, 'iteration-active', 'uint32');
    const external = graph.importBuffer(
      {
        id: 'continuation',
        byteLength: this.props.active.byteLength,
        usage: this.props.active.usage
      },
      this.props.active
    );
    // The scalar arena must finish declarations before its physical view is resolved.
    const rounds = Array.from({length: count}, (_, index) =>
      this.props.createIteration({graph, active: active.view, index})
    );
    graph.addCopyPass({
      id: 'load-continuation',
      resources: [
        {buffer: external, usage: 'copy-source'},
        {buffer: active.view, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) =>
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(external),
            destinationBuffer: getBuffer(active.view),
            destinationOffset: active.byteOffset,
            size: 4
          })
      })
    });
    let previousNode = 'load-continuation';
    for (const nodes of rounds) {
      for (const node of gateGPUCommandNodes(graph, nodes, active)) {
        graph.add({...node, dependsOn: [...(node.dependsOn ?? []), previousNode]});
        previousNode = node.id;
      }
    }
    graph.addCopyPass({
      id: 'store-continuation',
      dependsOn: [previousNode],
      resources: [
        {buffer: active.view, usage: 'copy-source'},
        {buffer: external, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) =>
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(active.view),
            sourceOffset: active.byteOffset,
            destinationBuffer: getBuffer(external),
            size: 4
          })
      })
    });
    return graph.compile();
  }
}
