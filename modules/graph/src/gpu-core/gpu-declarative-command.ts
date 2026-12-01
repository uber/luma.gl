// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  assert,
  Buffer,
  type Binding,
  type BindingDeclaration,
  type Device,
  type Sampler
} from '@luma.gl/core';
import {Kernel} from '../execution/compute/kernel';
import {
  setGPUComputeDispatchWorkgroups,
  type GPUComputeDispatchWorkgroups
} from './gpu-command-dispatch-metadata';
import {
  GPUGraphDataView,
  type GPUGraphBufferHandle,
  type GPUGraphBufferUse,
  type GPUGraphResourceUse,
  type GPUGraphTextureView
} from './gpu-command-graph-types';
import type {GPUCommandGraphCopyNode, GPUCommandGraphComputeNode} from './gpu-command-node';
import {encodeTextureCopy} from './gpu-texture-copy';
import {getViewBinding} from './graph-data-view-utils';

/** Copy equally sized rows between two fixed-width graph views. */
export type GPUGraphCopyRowsNode<Parameters = void> = Pick<
  GPUCommandGraphCopyNode<Parameters>,
  'type' | 'id' | 'description' | 'condition' | 'dependsOn' | 'publication' | 'requiresFrame'
> & {
  readonly command: {
    readonly op: 'copyRows';
    readonly source: GPUGraphDataView;
    readonly destination: GPUGraphDataView;
  };
};

/** Normalize row copies before scheduling so resource hazards and execution use the same views. */
function lowerCopyRows<Parameters>({
  command: {source, destination},
  ...node
}: GPUGraphCopyRowsNode<Parameters>): GPUCommandGraphCopyNode<Parameters> {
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
export type GPUGraphCopyTextureNode<Parameters = void> = Omit<
  GPUGraphCopyRowsNode<Parameters>,
  'command'
> & {
  readonly command: {
    readonly op: 'copyTexture';
    readonly source: GPUGraphTextureView;
    readonly destination: GPUGraphTextureView;
  };
};

/** Normalize copy declarations before compiler scopes apply conditions and resource tracking. */
export function lowerCopyCommand<Parameters>(
  node: GPUGraphCopyTextureNode<Parameters> | GPUGraphCopyRowsNode<Parameters>
): GPUCommandGraphCopyNode<Parameters> {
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
export type GPUGraphDispatchBufferBinding = {
  readonly name: string;
  readonly buffer: GPUGraphBufferHandle | GPUGraphDataView;
  readonly usage: 'storage-read' | 'storage-write' | 'storage-read-write';
};

type DispatchBinding = (
  | GPUGraphDispatchBufferBinding
  | {
      readonly name: string;
      readonly sampler: Sampler;
      readonly samplerType?: 'filtering' | 'non-filtering' | 'comparison';
    }
  | {
      readonly name: string;
      readonly buffer: GPUGraphBufferHandle;
      readonly usage: 'uniform';
    }
  | {
      readonly name: string;
      /** Read-only contents captured when the command enters the graph. */
      readonly data: Uint32Array | Int32Array | Float32Array;
      readonly usage: 'storage-read' | 'uniform';
    }
  | {
      readonly name: string;
      readonly texture: GPUGraphTextureView;
      readonly usage: 'sampled';
      readonly sampleType: NonNullable<
        Extract<BindingDeclaration, {type: 'texture'}>['sampleType']
      >;
    }
  | {
      readonly name: string;
      readonly texture: GPUGraphTextureView;
      readonly usage: 'storage-read' | 'storage-write' | 'storage-read-write';
    }
) & {readonly location?: number};

function getDispatchBindingLayout(binding: DispatchBinding, index: number): BindingDeclaration {
  const slot = {name: binding.name, group: 0, location: binding.location ?? index};
  if ('sampler' in binding) return {...slot, type: 'sampler', samplerType: binding.samplerType};
  if (binding.usage === 'uniform') return {...slot, type: 'uniform'};
  if (!('texture' in binding)) {
    return {...slot, type: binding.usage === 'storage-read' ? 'read-only-storage' : 'storage'};
  }
  const {texture} = binding;
  if (binding.usage === 'sampled') {
    return {
      ...slot,
      type: 'texture',
      viewDimension: texture.dimension,
      sampleType: binding.sampleType,
      multisampled: texture.texture.samples > 1
    };
  }
  const access = {
    'storage-read': 'read-only',
    'storage-write': 'write-only',
    'storage-read-write': 'read-write'
  } as const;
  return {
    ...slot,
    type: 'storage',
    viewDimension: texture.dimension,
    format: texture.format,
    access: access[binding.usage]
  };
}

/** A single WGSL dispatch with direct geometry or a GPU-written indirect record. */
export type GPUGraphDispatchNode<Parameters = void> = Pick<
  GPUCommandGraphComputeNode<Parameters>,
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
  readonly command: {
    readonly source: string;
    readonly entryPoint?: string;
    readonly bindings: readonly DispatchBinding[];
  } & (
    | {readonly op: 'dispatch'; readonly workgroups: GPUComputeDispatchWorkgroups}
    | {
        readonly op: 'dispatchIndirect';
        readonly buffer: GPUGraphBufferHandle;
        readonly byteOffset?: number;
      }
  );
};

/** Materialize one kernel per compiled node and resolve borrowed bindings on each encoding. */
export function lowerDispatchCommand<Parameters>({
  command,
  ...node
}: GPUGraphDispatchNode<Parameters>): GPUCommandGraphComputeNode<Parameters> {
  const {source} = command;
  const bindings = command.bindings.map(binding =>
    'data' in binding ? {...binding, data: binding.data.slice()} : {...binding}
  );
  const resources = bindings.flatMap<GPUGraphResourceUse>(binding => {
    if ('buffer' in binding) return [{buffer: binding.buffer, usage: binding.usage}];
    if ('texture' in binding) return [{texture: binding.texture, usage: binding.usage}];
    return [];
  });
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
  const kernelProps = {
    id: node.id,
    source,
    entryPoint: command.entryPoint,
    shaderLayout: {bindings: bindings.map(getDispatchBindingLayout)}
  };

  function createExecutable(
    device: Device,
    kernel: Kernel
  ): ReturnType<GPUCommandGraphComputeNode<Parameters>['compile']> {
    const ownedBuffers: Buffer[] = [];
    const destroy = () => {
      kernel.destroy();
      for (const buffer of ownedBuffers) buffer.destroy();
    };
    try {
      const compiledBindings = bindings.map(binding => {
        if (!('data' in binding)) return binding;
        const buffer = device.createBuffer({
          id: `${node.id}-${binding.name}`,
          data: binding.data,
          usage: binding.usage === 'uniform' ? Buffer.UNIFORM : Buffer.STORAGE
        });
        ownedBuffers.push(buffer);
        return {name: binding.name, constant: buffer};
      });
      return {
        encode: ({computePass, getBuffer, getTextureView}) => {
          const resolveBinding = (binding: (typeof compiledBindings)[number]): Binding => {
            if ('texture' in binding) return getTextureView(binding.texture);
            if ('sampler' in binding) return binding.sampler;
            if ('constant' in binding) return binding.constant;
            return binding.buffer instanceof GPUGraphDataView
              ? getViewBinding(binding.buffer, getBuffer)
              : getBuffer(binding.buffer);
          };
          const resolved: Record<string, Binding> = Object.fromEntries(
            compiledBindings.map(binding => [binding.name, resolveBinding(binding)])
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

  const dispatch: GPUCommandGraphComputeNode<Parameters> = {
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
    compile: ({device}) => createExecutable(device, new Kernel(device, kernelProps)),
    compileAsync: async ({device}) =>
      createExecutable(device, await Kernel.createAsync(device, kernelProps))
  };
  return workgroups ? setGPUComputeDispatchWorkgroups(dispatch, workgroups) : dispatch;
}

/** Associates a generated kernel's ordered buffer slots with its graph access declarations. @internal */
export function getDispatchBufferBindings(
  views: Readonly<Record<string, GPUGraphDataView>>,
  resources: readonly GPUGraphBufferUse[]
): GPUGraphDispatchBufferBinding[] {
  const usageByView = new Map(resources.map(({buffer, usage}) => [buffer, usage]));
  return Object.entries(views).map(([name, buffer]) => {
    const usage = usageByView.get(buffer);
    // Generated storage bindings must have one matching buffer access.
    assert(usage === 'storage-read' || usage === 'storage-write' || usage === 'storage-read-write');
    return {name, buffer, usage};
  });
}
