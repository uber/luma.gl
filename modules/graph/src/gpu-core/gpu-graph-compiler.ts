// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {lowerGPUUpload, lowerGPUCopy, lowerGPUTextureCopy} from './gpu-transfer-lowering';
import {GPUUploadOperation, GPUCopyOperation} from './gpu-transfer-operation';
import {GPUCommandOperation} from './gpu-command-operation';
import {GPUCompactionOperation} from './gpu-compaction-operation';
import {GPUGraphGroupAggregation, GPUGraphReduction} from './gpu-semantic-aggregation-operation';
import {GPUGroupAggregation} from './gpu-group-aggregation';
import {GPUReduction} from './gpu-reduction';
import {GPUCompaction} from './gpu-compaction';

import type {TextureFormat} from '@luma.gl/core';
import {getTextureBindingInfo, getBoundTextureViewProps} from './gpu-texture-plan';
import type {
  GraphBufferHandle,
  GraphTextureHandle,
  GraphImportedTexture
} from './gpu-command-graph';
import {GPUGraphTextureView, type GPUGraphTexture} from './gpu-graph-value';

import {assert, Buffer, TextureView, type Device} from '@luma.gl/core';
import {getGPUVectorFormatInfo, type GPUVectorInput} from '@luma.gl/graph/gpu-data';
import type {GPUGraphVectorFormat} from './gpu-graph-value';
import {type GPUCommandGraph, GraphVectorView} from './gpu-command-graph';
import {
  addGPUCommandNodes,
  type GPUCommandNode,
  type GPUCommandNodeProducer
} from './gpu-command-node';
import {GPUCommandLoweringGraph} from './gpu-command-graph-lowering-scope';
import {createTransientView} from './graph-data-view-utils';
import {GPUScalarDispatchGate} from './gpu-scalar-dispatch-gate';
import {createGPUScalar, type GPUScalar} from './gpu-scalar';
import {GPUScalarCompute} from './gpu-scalar-operation';
import {GPUScalarLiteral} from './gpu-scalar-literal';
import {GPUVectorScalarMADD} from './gpu-elementwise-scalar';
import {GPUDotProductScalar} from './gpu-dot-product-scalar';
import {GPUAdaptiveSpMV} from './gpu-adaptive-spmv';
import {GPUPredicateConjunction} from './gpu-predicate-conjunction';
import {GPUGraphScalarOperation} from './gpu-semantic-scalar-operation';
import {GPUGraphScalarLiteral} from './gpu-semantic-state-operation';
import {GPUGraphVectorMADD, GPUGraphDotProduct} from './gpu-semantic-vector-operation';
import {GPUGraphSpMV} from './gpu-semantic-spmv';
import {
  setGPUComputeDispatchWorkgroups,
  getGPUComputeDispatchWorkgroups
} from './gpu-command-dispatch-metadata';
import {
  GPUCompositeOperation,
  isGPUCommandNodeProducer,
  isGPUOperation,
  type GPUGraphOperation,
  type GPUOperation,
  type GPUOperationTree
} from './gpu-operation';
import {
  GPUConditionalOperation,
  GPULoopOperation,
  type GPUOperationPredicate
} from './gpu-control-flow-operation';
import {
  type GPUOperationLowering,
  type GPUOperationLoweringDecision,
  type GPUGraphBackendCapabilities
} from './gpu-graph-lowering';
import {
  compiledOperationContracts,
  GPUOperationContracts,
  resolveGPUGraphDeclarations
} from './gpu-graph-declarations';
import {validateResolvedGraph, type GPUGraphValidationReport} from './gpu-graph-validation';
import type {GPUGraphScalar, GPUGraphVector} from './gpu-graph-value';
import type {GPUGraph} from './gpu-graph';
/** Identifies storage shared only by the invocation's private texture planner. @internal */
export const invocationTextureAllocations = Symbol();

/** Check device-known operation requirements before allocating reusable kernels. @internal */
export function validateWebGPUOperations<Parameters>(
  operations: readonly GPUGraphOperation[],
  compiler: GPUGraphCompiler<Parameters>,
  contracts: GPUOperationContracts
): void {
  for (const operation of operations) {
    if (operation instanceof GPUCompositeOperation && operation.type === 'composite') {
      validateWebGPUOperations(operation.operations, compiler, contracts);
      continue;
    }
    if (isGPUOperation(operation)) {
      resolveWebGPULowerer(operation, compiler, contracts);
      if (operation instanceof GPUConditionalOperation || operation instanceof GPULoopOperation)
        validateWebGPUOperations(operation.operations, compiler, contracts);
    }
  }
}

/**
 * Check required device features and find the lowering for a semantic operation.
 * Concrete command-node producers can return undefined and emit their own nodes.
 */
function resolveWebGPULowerer<Parameters>(
  operation: GPUOperation,
  compiler: GPUGraphCompiler<Parameters>,
  contracts: GPUOperationContracts
) {
  for (const feature of contracts.get(operation)?.requiredFeatures ?? [])
    if (!compiler.device.features.has(feature))
      throw new Error(`${operation.id} requires ${feature}`);
  const lowerer = compiler.lowerings.find(lowering => lowering.type === operation.type)?.lower;
  if (!lowerer && !('getNodes' in operation) && !isGPUCommandNodeProducer(operation))
    throw new Error(`GPUGraph operation "${operation.id}" has no WebGPU lowering`);
  return lowerer;
}

export type GPUGraphBindings = {
  /** @internal */
  [invocationTextureAllocations]?: ReadonlyMap<string, string>;
  /** @internal */
  [compiledOperationContracts]?: GPUOperationContracts;
  scalars?: Readonly<Record<string, number>>;
  vectors?: Readonly<Record<string, GPUVectorInput>>;
  textures?: Readonly<Record<string, GraphImportedTexture | TextureView>>;
};
export type GPUGraphLoweredNode = {
  nodeId: string;
  nodeType: 'compute' | 'render' | 'copy';
  operationPath: readonly string[];
};
export type GPUGraphLoweringReport = {
  operations: readonly GPUOperationTree[];
  nodes: readonly GPUGraphLoweredNode[];
  decisions: readonly GPUOperationLoweringDecision[];
};
export type GPUGraphCompilation<Parameters = void> = {
  program: GPUGraph;
  graph: GPUCommandGraph<Parameters>;
  scalars: ReadonlyMap<string, GPUScalar>;
  vectors: ReadonlyMap<string, GraphVectorView>;
  textures: ReadonlyMap<string, GraphTextureHandle>;
  validation: GPUGraphValidationReport;
  lowering: GPUGraphLoweringReport;
};
type LoweringState = {
  contracts: GPUOperationContracts;
  path: string[];
  nodes: GPUGraphLoweredNode[];
  decisions: GPUOperationLoweringDecision[];
  predicates: GPUOperationPredicate[];
  scalars: Map<string, GPUScalar>;
  vectors: Map<string, GraphVectorView>;
  textures: Map<string, GraphTextureHandle>;
  textureValues: readonly GPUGraphTexture[];
  textureViews: ReadonlyMap<string, TextureView>;
  predicateConjunctions: Map<string, GPUScalar<'uint32'>>;
  commandNodeIds: Set<string>;
  transientResultNames: ReadonlySet<string>;
  retainedBuffers: readonly GraphBufferHandle[];
};
export class GPUGraphCompiler<Parameters = void> {
  readonly device: Device;
  readonly capabilities: GPUGraphBackendCapabilities;
  readonly lowerings: readonly GPUOperationLowering<Parameters>[];
  private compactionIndex = 0;
  private aggregationIndex = 0;
  constructor(device: Device, lowerings: readonly GPUOperationLowering<Parameters>[] = []) {
    this.device = device;
    this.capabilities = Object.freeze({
      backend: 'webgpu',
      gpuConditionals: true,
      nativeLoops: false,
      childGraphs: false
    });
    const combined = [...this.createCoreLowerings(), ...lowerings];
    const types = new Set<string>();
    for (const lowering of combined) {
      if (!lowering.type || types.has(lowering.type))
        throw new Error(`Duplicate or empty lowering type: ${lowering.type}`);
      types.add(lowering.type);
    }
    this.lowerings = Object.freeze(
      combined.map(lowering =>
        Object.freeze({type: lowering.type, lower: lowering.lower.bind(lowering)})
      )
    );
  }
  compile(program: GPUGraph, bindings: GPUGraphBindings = {}): GPUGraphCompilation<Parameters> {
    this.compactionIndex = 0;
    this.aggregationIndex = 0;
    // Bound external partitions must be available when resolving shape-inheriting results.
    program = program.clone();
    for (const vector of program.vectors) {
      const binding = bindings.vectors?.[vector.id];
      if (!vector.external || !binding || vector.chunkLengths) continue;
      const data = 'data' in binding ? binding.data : 'buffer' in binding ? [binding] : binding;
      program.constrainResult(vector, {
        type: 'vector',
        format: vector.format,
        chunkLengths: data.map(chunk => chunk.length)
      });
    }
    const contracts = bindings[compiledOperationContracts] ?? new GPUOperationContracts();
    program = resolveGPUGraphDeclarations(program, contracts);
    const transferUsages = new Map<string, number>();
    const addTransferUsage = (name: string, usage: number): void => {
      transferUsages.set(name, (transferUsages.get(name) ?? 0) | usage);
    };
    const collectTransferUsages = (operation: GPUGraphOperation): void => {
      if (operation instanceof GPUCompositeOperation)
        operation.operations.forEach(collectTransferUsages);
      else if (operation instanceof GPUUploadOperation)
        addTransferUsage(operation.output, Buffer.COPY_DST);
      else if (operation instanceof GPUCopyOperation) {
        addTransferUsage(operation.input, Buffer.COPY_SRC);
        addTransferUsage(operation.output, Buffer.COPY_DST);
      }
    };
    program.operations.forEach(collectTransferUsages);
    const validation = validateResolvedGraph(program, bindings, contracts);
    if (!validation.valid)
      throw new Error(
        `GPUGraph "${program.id}" validation failed: ${validation.issues
          .filter(i => i.level === 'error')
          .map(i => i.message)
          .join('; ')}`
      );
    const graph = new GPUCommandLoweringGraph<Parameters>(this.device, {
      id: `${program.id}-commands`
    });
    const scalars = new Map<string, GPUScalar>();
    for (const scalar of program.scalars)
      scalars.set(scalar.id, createGPUScalar(graph, scalar.id, scalar.format));
    for (const [name, value] of Object.entries(bindings.scalars ?? {})) {
      const scalar = scalars.get(name);
      if (!scalar) throw new Error(`Undeclared scalar binding ${name}`);
      const view = scalar.view;
      graph.addCopyPass({
        id: `${name}-binding`,
        resources: [{buffer: view, usage: 'copy-destination'}],
        compile: ({device}) => {
          const data =
            scalar.format === 'float32'
              ? new Float32Array([value])
              : scalar.format === 'uint32'
                ? new Uint32Array([value])
                : new Int32Array([value]);
          const buffer = device.createBuffer({data, usage: Buffer.COPY_SRC});
          return {
            encode: ({commandEncoder, getBuffer}) =>
              commandEncoder.copyBufferToBuffer({
                sourceBuffer: buffer,
                destinationBuffer: getBuffer(view),
                destinationOffset: view.byteOffset,
                size: 4
              }),
            destroy: () => buffer.destroy()
          };
        }
      });
    }
    const vectors = new Map<string, GraphVectorView>();
    for (const vector of program.vectors) {
      if (vector.length === undefined)
        throw new Error(
          `${vector.id}: bind dynamic dimensions through program.compile(device).run(bindings)`
        );
      let resolved: GraphVectorView;
      if (vector.external) {
        const binding = bindings.vectors![vector.id];
        const source =
          'data' in binding
            ? binding
            : {
                format: vector.format,
                length: vector.length,
                data: 'buffer' in binding ? [binding] : binding
              };
        resolved = graph.importGPUVector(vector.id, source);
        if (resolved.format !== vector.format || resolved.length !== vector.length) {
          throw new Error(`${vector.id} binding format and length must match its logical vector`);
        }
        if (
          vector.chunkLengths &&
          (vector.chunkLengths.length !== resolved.data.length ||
            vector.chunkLengths.some((length, index) => length !== resolved.data[index].length))
        ) {
          throw new Error(`${vector.id} binding must preserve its declared chunk topology`);
        }
      } else {
        const chunkLengths =
          vector.chunkLengths ??
          getTransientChunkLengths(
            vector.length,
            this.device,
            getGPUVectorFormatInfo(vector.format).byteLength
          );
        const data = chunkLengths.map((length, index) =>
          createTransientView(
            graph,
            chunkLengths.length === 1 ? vector.id : `${vector.id}-chunk-${index}`,
            vector.format,
            length,
            vector.role === 'value'
              ? Buffer.STORAGE | Buffer.VERTEX | Buffer.COPY_SRC | Buffer.COPY_DST
              : Buffer.STORAGE | (transferUsages.get(vector.id) ?? 0)
          )
        );
        const formatInfo = getGPUVectorFormatInfo(vector.format);
        resolved = new GraphVectorView({
          id: vector.id,
          name: vector.id,
          format: vector.format,
          length: vector.length,
          valueLength: vector.length,
          stride: formatInfo.components,
          byteStride: formatInfo.byteLength,
          rowByteLength: formatInfo.byteLength,
          data
        });
      }
      vectors.set(vector.id, resolved);
    }
    const textures = new Map<string, GraphTextureHandle>();
    const allocations = new Map<string, GraphTextureHandle>();
    const textureViews = new Map<string, TextureView>();
    for (const texture of program.textures) {
      // Reusable declarations must have execution-resolved dimensions before low-level lowering.
      assert(texture.width !== undefined && texture.height !== undefined);
      let binding = bindings.textures?.[texture.id];
      let descriptor = {...texture, width: texture.width, height: texture.height};
      if (binding instanceof TextureView) {
        const info = getTextureBindingInfo(binding);
        assert(
          info.format === texture.format &&
            info.width === texture.width &&
            info.height === texture.height
        );
        textureViews.set(texture.id, binding);
        binding = info.texture;
        descriptor = {
          ...descriptor,
          dimension: binding.dimension,
          width: binding.width,
          height: binding.height,
          depth: binding.depth,
          mipLevels: binding.mipLevels,
          samples: binding.samples
        };
      }
      const allocation = bindings[invocationTextureAllocations]?.get(texture.id);
      const existing = allocation === undefined ? undefined : allocations.get(allocation);
      const handle =
        existing ??
        (texture.external
          ? graph.importTexture(descriptor, binding)
          : graph.createTransientTexture(descriptor));
      if (allocation !== undefined) allocations.set(allocation, handle);
      textures.set(texture.id, handle);
    }
    const state: LoweringState = {
      contracts,
      path: [],
      nodes: [],
      decisions: [],
      predicates: [],
      scalars,
      vectors,
      textures,
      textureValues: program.textures,
      textureViews,
      predicateConjunctions: new Map(),
      commandNodeIds: new Set(),
      transientResultNames: new Set(
        program.vectors
          .filter(vector => vector.role === 'value' && !vector.external)
          .map(vector => vector.id)
      ),
      retainedBuffers: []
    };
    for (const operation of program.operations) this.lower(graph, operation, state);
    return Object.freeze({
      program,
      graph,
      scalars,
      vectors,
      textures,
      validation,
      lowering: Object.freeze({
        operations: program.operationTree,
        nodes: Object.freeze(
          state.nodes.map(node =>
            Object.freeze({...node, operationPath: Object.freeze([...node.operationPath])})
          )
        ),
        decisions: Object.freeze(state.decisions.map(decision => Object.freeze({...decision})))
      })
    });
  }
  protected createCoreLowerings(): GPUOperationLowering<Parameters>[] {
    return [
      {type: 'vector-upload', lower: lowerGPUUpload},
      {type: 'vector-copy', lower: lowerGPUCopy},
      {
        type: 'group-aggregation',
        lower: (operation: GPUGraphGroupAggregation, context) => {
          const {props} = operation;
          const id = `${operation.id}-${this.aggregationIndex++}`;
          const keys = context.resolveVector<'uint32'>(props.keys);
          const mask = props.mask ? context.resolveVector<'uint32'>(props.mask) : undefined;
          if (props.operation === 'count') {
            context.graph.add(
              new GPUGroupAggregation({
                id,
                keys,
                mask,
                operation: 'count',
                output: getAggregationOutput(context.resolveVector<'uint32'>(props.output))
              })
            );
          } else {
            context.graph.add(
              new GPUGroupAggregation({
                id,
                keys,
                mask,
                operation: props.operation,
                values: context.resolveVector<'float32'>(props.values),
                output: getAggregationOutput(context.resolveVector<'float32'>(props.output))
              })
            );
          }
        }
      },
      {
        type: 'reduction',
        lower: (operation: GPUGraphReduction, context) => {
          const {props} = operation;
          context.graph.add(
            new GPUReduction({
              id: `${operation.id}-${this.aggregationIndex++}`,
              input: context.resolveVector<'uint32' | 'sint32' | 'float32'>(props.input),
              mask: props.mask ? context.resolveVector<'uint32'>(props.mask) : undefined,
              operation: props.operation,
              output: getAggregationOutput(
                context.resolveVector<'uint32' | 'sint32' | 'float32'>(props.output)
              )
            })
          );
        }
      },
      {
        type: 'command-operation',
        lower: (operation: GPUCommandOperation<Parameters>, context) => operation.lower(context)
      },
      {
        type: 'compaction',
        lower: (operation: GPUCompactionOperation, context) => {
          const {input, flags, output, count} = operation.props;
          context.graph.add(
            new GPUCompaction({
              // Unrolled iterations need distinct scratch resources as well as distinct nodes.
              id: `${operation.id}-${this.compactionIndex++}`,
              input: context.resolveVector<'uint32'>(input),
              flags: context.resolveVector<'uint32'>(flags),
              output: context.resolveVector<'uint32'>(output),
              count: context.resolveScalar<'uint32'>(count).view
            })
          );
        }
      },
      {
        type: 'scalar-literal',
        lower: (operation: GPUGraphScalarLiteral, context) => {
          const e = new GPUScalarLiteral({
            id: operation.id,
            output: context.resolveScalar(operation.props.output),
            value: operation.props.value
          });
          this.emitProducer(context.graph, e, [[1, 1, 1]]);
          context.recordDecision({
            operationId: operation.id,
            operationType: operation.type,
            lowering: 'webgpu-scalar-literal',
            reason: 'host-known literal lowers to one compute command node'
          });
        }
      },
      {
        type: 'scalar-operation',
        lower: (operation: GPUGraphScalarOperation, context) => {
          const e = new GPUScalarCompute({
            id: operation.id,
            operation: operation.operation,
            left: context.resolveScalar(operation.left),
            right: operation.right ? context.resolveScalar(operation.right) : undefined,
            output: context.resolveScalar(operation.output)
          });
          this.emitProducer(context.graph, e, [[1, 1, 1]]);
          context.recordDecision({
            operationId: operation.id,
            operationType: operation.type,
            lowering: 'webgpu-scalar-kernel',
            reason: 'scalar operation lowers to one compute command node'
          });
        }
      },
      {
        type: 'vector-madd',
        lower: (operation: GPUGraphVectorMADD, context) => {
          const p = operation.props,
            e = new GPUVectorScalarMADD({
              id: operation.id,
              input: context.resolveVector(p.input),
              scale: context.resolveScalar(p.scale),
              addend: context.resolveVector(p.addend),
              output: context.resolveVector(p.output)
            });
          this.emitProducer(context.graph, e);
          context.recordDecision({
            operationId: operation.id,
            operationType: operation.type,
            lowering: 'webgpu-vector-madd',
            reason: 'dense float32 MADD lowers through explicit command nodes'
          });
        }
      },
      {
        type: 'dot-product',
        lower: (operation: GPUGraphDotProduct, context) => {
          const p = operation.props,
            e = new GPUDotProductScalar({
              id: operation.id,
              left: context.resolveVector(p.left),
              right: context.resolveVector(p.right),
              output: context.resolveScalar(p.output)
            });
          this.emitProducer(context.graph, e);
          context.recordDecision({
            operationId: operation.id,
            operationType: operation.type,
            lowering: 'webgpu-hierarchical-dot',
            reason: 'chunk dot products use bounded hierarchical reductions into the scalar arena'
          });
        }
      },
      {
        type: 'spmv',
        lower: (operation: GPUGraphSpMV, context) => {
          const p = operation.props,
            m = p.matrix,
            e = new GPUAdaptiveSpMV({
              id: operation.id,
              rowOffsets: context.resolveVector(m.rowOffsets),
              columnIndices: context.resolveVector(m.columnIndices),
              values: context.resolveVector(m.values),
              vector: context.resolveVector(p.vector),
              output: context.resolveVector(p.output),
              columns: m.columns,
              statistics: m.statistics,
              strategy: p.strategy
            });
          const d = e.getStrategy(context.graph);
          this.emitProducer(context.graph, e);
          context.recordDecision({
            operationId: operation.id,
            operationType: operation.type,
            lowering: `webgpu-spmv:${d.id}`,
            reason: d.reason
          });
        }
      },
      {
        type: 'conditional',
        lower: (operation: GPUConditionalOperation, context) => {
          context.recordDecision({
            operationId: operation.id,
            operationType: operation.type,
            lowering: 'gpu-indirect-gate',
            reason: 'WebGPU realizes runtime predicates with zero/nonzero indirect dispatch'
          });
          for (const child of operation.operations)
            context.lowerConditional(operation.predicate, child);
        }
      },
      {
        type: 'loop',
        lower: (operation: GPULoopOperation, context) => {
          if (!operation.predicate || operation.lowering === 'unroll') {
            context.recordDecision({
              operationId: operation.id,
              operationType: operation.type,
              lowering: 'bounded-unroll',
              reason: operation.predicate
                ? 'explicit unroll preference'
                : 'loop has no runtime predicate'
            });
            for (let i = 0; i < operation.maximumIterations; i++)
              for (const child of operation.operations) context.lower(child);
            return;
          }
          context.recordDecision({
            operationId: operation.id,
            operationType: operation.type,
            lowering: 'gpu-gated-bounded-sequence',
            reason: 'WebGPU has indirect dispatch but no native graph loop'
          });
          for (let i = 0; i < operation.maximumIterations; i++) {
            const gated = i >= operation.minimumIterations;
            for (const child of operation.operations)
              gated ? context.lowerConditional(operation.predicate, child) : context.lower(child);
          }
        }
      }
    ];
  }
  protected lower(
    graph: GPUCommandLoweringGraph<Parameters>,
    operation: GPUGraphOperation,
    state: LoweringState
  ): void {
    const id =
      'id' in operation && typeof operation.id === 'string'
        ? operation.id
        : (operation.constructor?.name ?? 'command-node-producer');
    state.path.push(id);
    const previousRetainedBuffers = state.retainedBuffers;
    const retainedBuffers = [...previousRetainedBuffers];
    if (isGPUOperation(operation)) {
      for (const use of state.contracts.get(operation)?.values ?? []) {
        const name = typeof use.value === 'string' ? use.value : use.value.id;
        if (state.transientResultNames.has(name))
          for (const chunk of state.vectors.get(name)!.data) retainedBuffers.push(chunk.buffer);
      }
    }
    state.retainedBuffers = retainedBuffers;
    try {
      if (operation instanceof GPUCompositeOperation && operation.type === 'composite') {
        state.decisions.push({
          operationId: operation.id,
          operationType: operation.type,
          lowering: 'flatten',
          reason: 'WebGPU has no executable child-graph primitive'
        });
        for (const child of operation.operations) this.lower(graph, child, state);
        return;
      }
      if (isGPUOperation(operation)) {
        const lowerer = resolveWebGPULowerer(operation, this, state.contracts);
        if (lowerer) {
          const invoke = () =>
            (operation instanceof GPUCopyOperation &&
              state.textureValues.some(value => value.id === operation.input)
              ? (lowerGPUTextureCopy as typeof lowerer)
              : lowerer)(operation, {
              graph,
              capabilities: this.capabilities,
              lower: child => this.lower(graph, child, state),
              lowerConditional: (predicate, child) => {
                state.predicates.push(predicate);
                try {
                  this.lower(graph, child, state);
                } finally {
                  state.predicates.pop();
                }
              },
              resolveScalar: s => this.resolveScalar(s, state),
              resolveVector: v => this.resolveVector(v, state),
              resolveTexture: texture => this.resolveTexture(texture, state),
              resolveTextureView: value => {
                const texture = value instanceof GPUGraphTextureView ? value.texture : value;
                const props = value instanceof GPUGraphTextureView ? value.props : {};
                const binding = state.textureViews.get(
                  typeof texture === 'string' ? texture : texture.id
                );
                return graph.createTextureView(
                  this.resolveTexture(texture, state),
                  binding ? getBoundTextureViewProps(binding, props) : props
                );
              },
              recordDecision: d => state.decisions.push(d)
            });
          if (operation instanceof GPUConditionalOperation || operation instanceof GPULoopOperation)
            invoke();
          else this.withNodeDecoration(graph, state, invoke);
          return;
        }
      }
      if ('getNodes' in operation || isGPUCommandNodeProducer(operation)) {
        state.decisions.push({
          operationId: id,
          operationType: 'command-node-producer',
          lowering: 'explicit-command-nodes',
          reason: 'execution primitive constructs explicit command nodes'
        });
        this.withNodeDecoration(graph, state, () => graph.add(operation));
        return;
      }
      throw new Error(`GPUGraph operation "${id}" has no WebGPU lowering`);
    } finally {
      state.retainedBuffers = previousRetainedBuffers;
      state.path.pop();
    }
  }
  private emitProducer(
    graph: GPUCommandGraph<Parameters>,
    producer: GPUCommandNodeProducer<Parameters>,
    dispatches?: [number, number, number][]
  ): void {
    const nodes = producer.getCommandNodes(graph);
    if (!dispatches) {
      addGPUCommandNodes(graph, nodes);
      return;
    }
    if (nodes.length !== dispatches.length)
      throw new Error(
        `lowering produced ${nodes.length} command nodes but declared ${dispatches.length} dispatches`
      );
    const decorated = nodes.map((node, index) => this.attachDispatch(node, dispatches[index]));
    addGPUCommandNodes(graph, decorated);
  }
  private attachDispatch(
    node: GPUCommandNode<Parameters>,
    dispatch: [number, number, number]
  ): GPUCommandNode<Parameters> {
    if (node.type !== 'compute')
      throw new Error(
        `dispatch geometry can only be attached to compute command nodes; got ${node.type} node "${node.id}"`
      );
    return setGPUComputeDispatchWorkgroups(node, dispatch) as GPUCommandNode<Parameters>;
  }
  private withNodeDecoration<Result>(
    graph: GPUCommandLoweringGraph<Parameters>,
    state: LoweringState,
    callback: () => Result
  ): Result {
    return graph.withComputeLowering(
      node => this.decorateComputeNode(graph, node, state),
      () =>
        graph.withOtherLowering(node => {
          if (state.predicates.length)
            throw new Error(`GPU predicates do not support ${node.type} node "${node.id}"`);
          const decorated = this.makeCommandNodeIdUnique(node, state);
          state.nodes.push({
            nodeId: decorated.id,
            nodeType: decorated.type,
            operationPath: [...state.path]
          });
          return {...decorated, retainedBuffers: state.retainedBuffers};
        }, callback)
    );
  }
  private decorateComputeNode(
    graph: GPUCommandLoweringGraph<Parameters>,
    node: any,
    state: LoweringState
  ): any {
    node = {
      ...this.makeCommandNodeIdUnique(node, state),
      retainedBuffers: state.retainedBuffers
    };
    if (state.path.length)
      state.nodes.push({nodeId: node.id, nodeType: 'compute', operationPath: [...state.path]});
    if (!state.predicates.length) return node;
    if (node.condition) throw new Error(`compute node "${node.id}" already has condition`);
    const workgroups = getGPUComputeDispatchWorkgroups(node);
    if (!workgroups)
      throw new Error(
        `compute node "${node.id}" under runtime predicate must declare exact dispatch geometry`
      );
    let active: GPUScalar<'uint32'>;
    if (state.predicates.length === 1) {
      active = state.scalars.get(state.predicates[0].value.id) as GPUScalar<'uint32'>;
    } else {
      const key = state.predicates.map(p => p.value.id).join('&&');
      let conjunction = state.predicateConjunctions.get(key);
      if (!conjunction) {
        conjunction = createGPUScalar(
          graph,
          `predicate-and-${state.predicateConjunctions.size}`,
          'uint32'
        );
        state.predicateConjunctions.set(key, conjunction);
      }
      const inputs = state.predicates.map(
        p => state.scalars.get(p.value.id) as GPUScalar<'uint32'>
      );
      const conjunctionNodes = new GPUPredicateConjunction({
        id: `${node.id}-predicate-and`,
        inputs,
        output: conjunction!
      })
        .getCommandNodes(graph)
        .map(n => this.attachDispatch(n, [1, 1, 1]));
      graph.withoutComputeLowering(() => addGPUCommandNodes(graph, conjunctionNodes));
      active = conjunction;
    }
    if (!active) throw new Error(`runtime predicate for "${node.id}" could not be resolved`);
    const gate = new GPUScalarDispatchGate(graph, {id: `${node.id}-predicate`, active, workgroups});
    const gateNodes = gate
      .getUpdateCommandNodes(graph, `${node.id}-predicate-update`)
      .map(n => this.attachDispatch(n, [1, 1, 1]));
    graph.withoutComputeLowering(() => addGPUCommandNodes(graph, gateNodes));
    return {...node, condition: gate.condition};
  }
  private makeCommandNodeIdUnique(
    node: GPUCommandNode<Parameters>,
    state: LoweringState
  ): GPUCommandNode<Parameters> {
    if (!state.commandNodeIds.has(node.id)) {
      state.commandNodeIds.add(node.id);
      return node;
    }
    let iteration = 1;
    let id = `${node.id}-iteration-${iteration}`;
    while (state.commandNodeIds.has(id)) {
      iteration++;
      id = `${node.id}-iteration-${iteration}`;
    }
    state.commandNodeIds.add(id);
    return {...node, id};
  }
  private resolveTexture<Format extends TextureFormat>(
    texture: GPUGraphTexture<Format> | string,
    state: LoweringState
  ): GraphTextureHandle<Format> {
    const name = typeof texture === 'string' ? texture : texture.id;
    if (
      typeof texture === 'string'
        ? !state.textures.has(name)
        : !state.textureValues.includes(texture)
    )
      throw new Error(`Undeclared program texture "${name}"`);
    // The map erases formats; identity validation above preserves the declared texture's format.
    return state.textures.get(name)! as GraphTextureHandle<Format>;
  }

  private resolveScalar<T extends 'float32' | 'uint32' | 'sint32'>(
    scalar: GPUGraphScalar<T> | string,
    state: LoweringState
  ): GPUScalar<T> {
    const name = typeof scalar === 'string' ? scalar : scalar.id;
    const resolved = state.scalars.get(name);
    if (!resolved || (typeof scalar !== 'string' && resolved.format !== scalar.format))
      throw new Error(`GPUGraph scalar "${name}" is not part of compilation`);
    return resolved as GPUScalar<T>;
  }
  private resolveVector<T extends GPUGraphVectorFormat>(
    vector: GPUGraphVector<T> | string,
    state: LoweringState
  ): GraphVectorView<T> {
    const name = typeof vector === 'string' ? vector : vector.id;
    const resolved = state.vectors.get(name);
    if (
      !resolved ||
      (typeof vector !== 'string' &&
        (resolved.format !== vector.format ||
          (vector.length !== undefined && resolved.length !== vector.length)))
    )
      throw new Error(`GPUGraph vector "${name}" is not part of compilation`);
    return resolved as GraphVectorView<T>;
  }
}

function getTransientChunkLengths(
  length: number,
  device: Device,
  rowByteLength: number
): readonly number[] {
  const maximumLength = Math.floor(device.limits.maxStorageBufferBindingSize / rowByteLength);
  if (maximumLength < 1 || length <= maximumLength) return [length];
  const lengths: number[] = [];
  for (let offset = 0; offset < length; offset += maximumLength) {
    lengths.push(Math.min(maximumLength, length - offset));
  }
  return lengths;
}

// These reduction kernels write one packed destination, never just the first of several chunks.
function getAggregationOutput<Format extends 'uint32' | 'sint32' | 'float32'>(
  output: GraphVectorView<Format>
) {
  assert(output.data.length === 1);
  return output.data[0];
}
