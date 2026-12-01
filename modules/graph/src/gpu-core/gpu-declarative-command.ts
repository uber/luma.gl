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
} from '@luma.gl/core/api';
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

type CopyNodeMetadata<Parameters> = Pick<
  GPUCommandGraphCopyNode<Parameters>,
  'id' | 'description' | 'condition' | 'dependsOn' | 'publication' | 'requiresFrame'
>;

/** Copy equally sized rows between two fixed-width graph views. */
export type GPUGraphCopyRowsNode<Parameters = void> = CopyNodeMetadata<Parameters> & {
  /** Selects a row copy recorded on the command encoder. */
  readonly command: 'copyRows';
  /** View to read. The backing buffer requires `Buffer.COPY_SRC` usage. */
  readonly source: GPUGraphDataView;
  /**
   * View to write. It must match the source format and row count and use a distinct `COPY_DST`
   * buffer.
   */
  readonly destination: GPUGraphDataView;
};

/** Normalize row copies before scheduling so resource hazards and execution use the same views. */
function lowerCopyRows<Parameters>({
  command: _command,
  source,
  destination,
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
    type: 'copy',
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
export type GPUGraphCopyTextureNode<Parameters = void> = CopyNodeMetadata<Parameters> & {
  /** Selects a texture copy recorded on the command encoder. */
  readonly command: 'copyTexture';
  /** Texture subresources to read from a copy-source texture. */
  readonly source: GPUGraphTextureView;
  /**
   * Texture subresources to write to a copy-destination texture with compatible format,
   * aspect, and extent.
   */
  readonly destination: GPUGraphTextureView;
};

/** Upload fixed-size bytes derived from the current encoding parameters. */
export type GPUGraphWriteBufferNode<Parameters = void> = CopyNodeMetadata<Parameters> & {
  /** Selects an encoder-ordered upload of CPU values for this run. */
  readonly command: 'writeBuffer';
  /** Graph buffer to update. It must have `Buffer.COPY_DST` usage. */
  readonly destination: GPUGraphBufferHandle;
  /**
   * Starting byte in the destination. Defaults to zero and must be a non-negative multiple of
   * four.
   */
  readonly byteOffset?: number;
  /**
   * Positive upload size in bytes. It must be a multiple of four and fit the destination
   * range.
   */
  readonly byteLength: number;
  /**
   * Packs the current run parameters when this upload is encoded. Return a view with exactly
   * `byteLength` bytes. The graph records the copy before any dependent commands.
   */
  readonly getData: (parameters: Parameters) => ArrayBufferView;
};

/** Normalize copy declarations before compiler scopes apply conditions and resource tracking. */
export function lowerCopyCommand<Parameters>(
  node:
    | GPUGraphCopyTextureNode<Parameters>
    | GPUGraphCopyRowsNode<Parameters>
    | GPUGraphWriteBufferNode<Parameters>
): GPUCommandGraphCopyNode<Parameters> {
  if (node.command === 'copyRows') return lowerCopyRows(node);
  if (node.command === 'writeBuffer') {
    const {command: _command, destination, byteOffset = 0, byteLength, getData, ...pass} = node;
    // Encoder uploads copy a fixed range with four-byte alignment.
    assert(
      Number.isSafeInteger(byteOffset) &&
        byteOffset >= 0 &&
        byteOffset % 4 === 0 &&
        Number.isSafeInteger(byteLength) &&
        byteLength > 0 &&
        byteLength % 4 === 0 &&
        byteOffset + byteLength <= destination.byteLength
    );
    return {
      ...pass,
      type: 'copy',
      resources: [{buffer: destination, usage: 'copy-destination'}],
      workload: {operation: 'writeBuffer', commandCount: 1, writeByteLength: byteLength},
      compile: ({device}) => ({
        encode: ({commandEncoder, getBuffer, parameters}) => {
          const data = getData(parameters);
          // The returned bytes must fit the upload described when the graph was built.
          assert(data.byteLength === byteLength);
          device.writeBufferViaCommandEncoder(
            commandEncoder,
            getBuffer(destination),
            data,
            byteOffset
          );
        }
      })
    };
  }
  const {command: _command, source, destination, ...pass} = node;
  return {
    ...pass,
    type: 'copy',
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

type DispatchBindingSlot = {
  /** WGSL variable name used to associate a resource with its shader declaration. */
  readonly name: string;
  /** WGSL bind group. Defaults to zero. */
  readonly group?: number;
  /** WGSL binding number. Defaults to the binding's index within its group. */
  readonly location?: number;
};

/** A storage buffer binding and its graph access mode. */
export type GPUGraphDispatchBufferBinding = DispatchBindingSlot & {
  /** Whole graph buffer or an aligned range described by a data view. */
  readonly buffer: GPUGraphBufferHandle | GPUGraphDataView;
  /** Storage access declared to the scheduler. Match the shader's read or write behavior. */
  readonly usage: 'storage-read' | 'storage-write' | 'storage-read-write';
};

type DispatchBinding = DispatchBindingSlot &
  (
    | GPUGraphDispatchBufferBinding
    | {
        /** Device sampler borrowed by the command. The caller retains ownership. */
        readonly sampler: Sampler;
        /**
         * Sampler layout type. Defaults to filtering; specify comparison or non-filtering when the
         * shader requires it.
         */
        readonly samplerType?: 'filtering' | 'non-filtering' | 'comparison';
      }
    | {
        /** Whole graph buffer with `Buffer.UNIFORM` usage. */
        readonly buffer: GPUGraphBufferHandle;
        /** Uniform access to a graph buffer. */
        readonly usage: 'uniform';
      }
    | {
        /**
         * Fixed bytes packed to the WGSL layout and snapshotted when the command is added.
         * Each compilation owns the GPU buffer that contains these bytes.
         */
        readonly data: Uint32Array | Int32Array | Float32Array;
        /** Read-only storage or uniform access for the uploaded bytes. */
        readonly usage: 'storage-read' | 'uniform';
      }
    | {
        /** Graph texture view selecting the mip and layer range used by the shader. */
        readonly texture: GPUGraphTextureView;
        /** Sampled access to a read-only texture view. */
        readonly usage: 'sampled';
        /**
         * Sample type accepted by the WGSL texture binding, such as `unfilterable-float` for an
         * `r32float` texture.
         */
        readonly sampleType: NonNullable<
          Extract<BindingDeclaration, {type: 'texture'}>['sampleType']
        >;
      }
    | {
        /** Graph texture view selecting the mip and layer range used by the shader. */
        readonly texture: GPUGraphTextureView;
        /** Storage access matching the WGSL declaration and device capabilities. */
        readonly usage: 'storage-read' | 'storage-write' | 'storage-read-write';
      }
  );

/** Converts a dispatch resource and its slot into the matching shader binding declaration. */
function getDispatchBindingLayout(binding: DispatchBinding, index: number): BindingDeclaration {
  const slot = {name: binding.name, group: binding.group ?? 0, location: binding.location ?? index};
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
  | 'id'
  | 'description'
  | 'dependsOn'
  | 'workload'
  | 'condition'
  | 'publication'
  | 'requiresFrame'
  | 'kernel'
> & {
  /** WGSL module defining the compute entry point and its resource declarations. */
  readonly source: string;
  /** Compute entry point in the WGSL source. Defaults to `main`. */
  readonly entryPoint?: string;
  /**
   * Shader resources and their access modes. Each group assigns default binding locations in
   * array order.
   */
  readonly bindings: readonly DispatchBinding[];
} & (
    | {
        /** Selects a direct dispatch using the fixed workgroup tuple. */
        readonly command: 'dispatch';
        /** Fixed workgroup counts along X, Y, and Z, in that order. Direct dispatch uses all three. */
        readonly workgroups: GPUComputeDispatchWorkgroups;
        /** Only present in the other form of this descriptor. */
        readonly buffer?: never;
        /** Only present in the other form of this descriptor. */
        readonly byteOffset?: never;
      }
    | {
        /** Selects an indirect dispatch using workgroup counts from the specified GPU buffer. */
        readonly command: 'dispatchIndirect';
        /**
         * Graph buffer with `Buffer.INDIRECT` usage containing three consecutive uint32 workgroup
         * counts.
         */
        readonly buffer: GPUGraphBufferHandle;
        /** Start of the aligned 12-byte indirect record in the buffer. Defaults to zero. */
        readonly byteOffset?: number;
        /** Only present in the other form of this descriptor. */
        readonly workgroups?: never;
      }
  );

/** Materialize one kernel per compiled node and resolve borrowed bindings on each encoding. */
export function lowerDispatchCommand<Parameters>({
  command,
  source,
  entryPoint,
  bindings: bindingDescriptors,
  workgroups: declaredWorkgroups,
  buffer,
  byteOffset,
  ...node
}: GPUGraphDispatchNode<Parameters>): GPUCommandGraphComputeNode<Parameters> {
  const bindings = bindingDescriptors.map(binding =>
    'data' in binding ? {...binding, data: binding.data.slice()} : {...binding}
  );
  const resources = bindings.flatMap<GPUGraphResourceUse>(binding => {
    if ('buffer' in binding) return [{buffer: binding.buffer, usage: binding.usage}];
    if ('texture' in binding) return [{texture: binding.texture, usage: binding.usage}];
    return [];
  });
  const workgroups = command === 'dispatch' ? ([...declaredWorkgroups] as const) : undefined;
  const indirect = command === 'dispatchIndirect' ? {buffer, offset: byteOffset ?? 0} : undefined;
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
  const bindingCountsByGroup = new Map<number, number>();
  const bindingLayout = bindings.map(binding => {
    const group = binding.group ?? 0;
    const index = bindingCountsByGroup.get(group) ?? 0;
    bindingCountsByGroup.set(group, index + 1);
    return getDispatchBindingLayout(binding, index);
  });
  const kernelProps = {
    id: node.id,
    source,
    entryPoint,
    shaderLayout: {bindings: bindingLayout}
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
    type: 'compute',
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
