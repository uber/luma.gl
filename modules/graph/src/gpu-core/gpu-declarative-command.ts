// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer, type Binding} from '@luma.gl/core';
import {Kernel} from '../execution/compute/kernel';
import {
  setGPUComputeDispatchWorkgroups,
  type GPUComputeDispatchWorkgroups
} from './gpu-command-dispatch-metadata';
import {
  GraphDataView,
  type GraphBufferHandle,
  type GraphBufferUse,
  type GraphTextureView
} from './gpu-command-graph-types';
import type {GPUCopyCommandNode, GPUComputeCommandNode} from './gpu-command-node';
import {encodeTextureCopy} from './gpu-texture-copy';
import {getViewBinding} from './graph-data-view-utils';

/** Copy equally sized rows between two fixed-width graph views. */
export type GPUCopyRowsNode<Parameters = void> = Pick<
  GPUCopyCommandNode<Parameters>,
  'type' | 'id' | 'description' | 'condition' | 'dependsOn' | 'publication' | 'requiresFrame'
> & {
  readonly command: {
    readonly op: 'copyRows';
    readonly source: GraphDataView;
    readonly destination: GraphDataView;
  };
};

/** Normalize row copies before scheduling so resource hazards and execution use the same views. */
function lowerCopyRows<Parameters>({
  command: {source, destination},
  ...node
}: GPUCopyRowsNode<Parameters>): GPUCopyCommandNode<Parameters> {
  const {length, rowByteLength} = source;
  // Both views must describe the same number and format of fixed-width rows.
  assert(
    source.format === destination.format &&
      length === destination.length &&
      rowByteLength === destination.rowByteLength
  );
  const packed = source.byteStride === rowByteLength && destination.byteStride === rowByteLength;
  const byteLength = length * rowByteLength;
  const commandCount = byteLength === 0 ? 0 : packed ? 1 : length;
  const size = packed ? byteLength : rowByteLength;
  if (commandCount) {
    // WebGPU buffer copies require distinct buffers and four-byte-aligned sizes and offsets.
    assert(
      source.buffer !== destination.buffer &&
        size % 4 === 0 &&
        source.byteOffset % 4 === 0 &&
        destination.byteOffset % 4 === 0
    );
    assert(commandCount === 1 || (source.byteStride % 4 === 0 && destination.byteStride % 4 === 0));
  }
  return {
    ...node,
    resources: [
      {buffer: source, usage: 'copy-source'},
      {buffer: destination, usage: 'copy-destination'}
    ],
    workload: {
      operation: 'copyRows',
      commandCount,
      readByteLength: byteLength,
      writeByteLength: byteLength
    },
    compile: () => ({
      encode: ({commandEncoder, getBuffer}) => {
        if (!commandCount) return;
        const sourceBuffer = getBuffer(source);
        const destinationBuffer = getBuffer(destination);
        for (let index = 0; index < commandCount; index++) {
          commandEncoder.copyBufferToBuffer({
            sourceBuffer,
            sourceOffset: source.byteOffset + index * source.byteStride,
            destinationBuffer,
            destinationOffset: destination.byteOffset + index * destination.byteStride,
            size
          });
        }
      }
    })
  };
}

/** Copy the selected mip and layer ranges of compatible texture views. */
export type GPUCopyTextureNode<Parameters = void> = Omit<GPUCopyRowsNode<Parameters>, 'command'> & {
  readonly command: {
    readonly op: 'copyTexture';
    readonly source: GraphTextureView;
    readonly destination: GraphTextureView;
  };
};

/** Normalize copy declarations before compiler scopes apply conditions and resource tracking. */
export function lowerCopyCommand<Parameters>(
  node: GPUCopyTextureNode<Parameters> | GPUCopyRowsNode<Parameters>
): GPUCopyCommandNode<Parameters> {
  const {command, ...pass} = node;
  if (command.op === 'copyRows') return lowerCopyRows({...pass, command});
  const {source, destination} = command;
  return {
    ...pass,
    resources: [
      {texture: source, usage: 'copy-source'},
      {texture: destination, usage: 'copy-destination'}
    ],
    workload: {operation: 'copyTexture', commandCount: source.mipLevelCount},
    compile: () => ({
      encode: ({commandEncoder, getTextureView}) =>
        encodeTextureCopy(commandEncoder, getTextureView(source), getTextureView(destination))
    })
  };
}

/** One storage binding in group zero. Array order supplies its shader binding location. */
type DispatchBinding = {
  readonly name: string;
} & (
  | {
      readonly buffer: GraphBufferHandle | GraphDataView;
      readonly usage: 'storage-read' | 'storage-write' | 'storage-read-write';
    }
  | {
      /** Read-only contents captured when the command enters the graph. */
      readonly data: Uint32Array | Int32Array | Float32Array;
      readonly usage: 'storage-read';
    }
);

/** A single WGSL dispatch with direct geometry or a GPU-written indirect record. */
export type GPUDispatchNode<Parameters = void> = Pick<
  GPUComputeCommandNode<Parameters>,
  | 'type'
  | 'id'
  | 'description'
  | 'dependsOn'
  | 'workload'
  | 'condition'
  | 'publication'
  | 'requiresFrame'
  | 'kernel'
> & {
  readonly command: {readonly source: string; readonly bindings: readonly DispatchBinding[]} & (
    | {readonly op: 'dispatch'; readonly workgroups: GPUComputeDispatchWorkgroups}
    | {
        readonly op: 'dispatchIndirect';
        readonly buffer: GraphBufferHandle;
        readonly byteOffset?: number;
      }
  );
};

/** Materialize one kernel per compiled node and resolve borrowed bindings on each encoding. */
export function lowerDispatchCommand<Parameters>({
  command,
  ...node
}: GPUDispatchNode<Parameters>): GPUComputeCommandNode<Parameters> {
  const {source} = command;
  const bindings = command.bindings.map(binding =>
    'data' in binding ? {...binding, data: binding.data.slice()} : {...binding}
  );
  const resources: GraphBufferUse[] = bindings.flatMap(binding =>
    'buffer' in binding ? [{buffer: binding.buffer, usage: binding.usage}] : []
  );
  const workgroups = command.op === 'dispatch' ? ([...command.workgroups] as const) : undefined;
  const indirect =
    command.op === 'dispatchIndirect'
      ? {buffer: command.buffer, offset: command.byteOffset ?? 0}
      : undefined;
  if (indirect) {
    // One indirect dispatch reads three consecutive uint32 workgroup counts.
    assert(
      Number.isSafeInteger(indirect.offset) &&
        indirect.offset >= 0 &&
        indirect.offset % 4 === 0 &&
        indirect.offset + 12 <= indirect.buffer.byteLength
    );
    assert(node.condition?.source !== 'gpu');
    resources.push({buffer: indirect.buffer, usage: 'indirect'});
  }
  const dispatch: GPUComputeCommandNode<Parameters> = {
    ...node,
    resources,
    workload: {
      ...node.workload,
      commandCount: 1,
      // A caller-supplied indirect condition can substitute its own dispatch geometry.
      ...(workgroups && node.condition?.source !== 'gpu'
        ? {maximumWorkgroupCount: workgroups[0] * workgroups[1] * workgroups[2]}
        : {})
    },
    compile: ({device}) => {
      const kernel = new Kernel(device, {
        id: node.id,
        source,
        shaderLayout: {
          bindings: bindings.map(({name, usage}, location) => ({
            name,
            group: 0,
            location,
            type: usage === 'storage-read' ? 'read-only-storage' : 'storage'
          }))
        }
      });
      const ownedBuffers: Buffer[] = [];
      const destroy = () => {
        kernel.destroy();
        for (const buffer of ownedBuffers) buffer.destroy();
      };
      try {
        const compiledBindings = bindings.map(binding => {
          if ('buffer' in binding) return binding;
          const buffer = device.createBuffer({
            id: `${node.id}-${binding.name}`,
            data: binding.data,
            usage: Buffer.STORAGE
          });
          ownedBuffers.push(buffer);
          return {name: binding.name, constant: buffer};
        });
        return {
          encode: ({computePass, getBuffer}) => {
            const resolved: Record<string, Binding> = Object.fromEntries(
              compiledBindings.map(binding => [
                binding.name,
                'constant' in binding
                  ? binding.constant
                  : binding.buffer instanceof GraphDataView
                    ? getViewBinding(binding.buffer, getBuffer)
                    : getBuffer(binding.buffer)
              ])
            );
            if (workgroups) {
              const [x, y, z] = workgroups;
              kernel.dispatch(computePass, {bindings: resolved, x, y, z});
            } else if (indirect) {
              kernel.dispatchIndirect(computePass, {
                bindings: resolved,
                indirectBuffer: getBuffer(indirect.buffer),
                indirectOffset: indirect.offset
              });
            }
          },
          destroy
        };
      } catch (error) {
        destroy();
        throw error;
      }
    }
  };
  return workgroups ? setGPUComputeDispatchWorkgroups(dispatch, workgroups) : dispatch;
}
