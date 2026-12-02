// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {createGPUComputeCommandNode} from '../gpu-core/gpu-command-node';
import {setGPUComputeDispatchWorkgroups} from '../gpu-core/gpu-command-dispatch-metadata';
import {assert, Buffer, type Binding} from '@luma.gl/core/api';
import {Kernel} from '../execution/compute/kernel';
import {dggs} from '@luma.gl/shaders';
import {GPUCommandGraph, type GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {
  createTransientView,
  getViewBinding,
  getViewElementOffset,
  validatePackedUint32View,
  validatePackedView
} from '../gpu-core/graph-data-view-utils';
import {
  getBoundedDispatchLayout,
  getBoundedInvocationIndexSource
} from '../gpu-core/gpu-dispatch-utils';

const DGGS_CELL_PROJECTION_WORKGROUP_SIZE = 256;

export type DGGSCellProjectionKind = 'lnglat' | 'unit-vector';
export type DGGSCellWordOrder = 'little-endian' | 'high-low';
export type DGGSCellProjectionOutputFormat = 'float32x2' | 'float32x3';

/** DGGS index families implemented by the shared cell projection kernel. */
export type DGGSCellFamily = 'h3' | 'a5';

/** Properties for the family-neutral split-uint64 DGGS projection primitive. */
export type GPUDGGSCellProjectionProps = {
  id?: string;
  family: 'h3' | 'a5';
  cells: GPUGraphDataView<'uint32x2'>;
  output: GPUGraphDataView<DGGSCellProjectionOutputFormat>;
  validity?: GPUGraphDataView<'uint32'>;
  projection?: DGGSCellProjectionKind;
  wordOrder?: DGGSCellWordOrder;
};

type NormalizedDGGSCellProjectionProps = Required<
  Pick<GPUDGGSCellProjectionProps, 'id' | 'family' | 'projection' | 'wordOrder'>
> &
  Pick<GPUDGGSCellProjectionProps, 'cells' | 'output' | 'validity'>;

/** Projects packed DGGS cell indexes using one command-graph view per column. */
export class GPUDGGSCellProjection {
  readonly id: string;
  readonly family: DGGSCellFamily;
  readonly cells: GPUGraphDataView<'uint32x2'>;
  readonly output: GPUGraphDataView<DGGSCellProjectionOutputFormat>;
  readonly validity?: GPUGraphDataView<'uint32'>;
  readonly projection: DGGSCellProjectionKind;
  readonly wordOrder: DGGSCellWordOrder;

  /** @deprecated Use `graph.add(gpuDGGSCellProjection, props)`. */
  constructor(props: GPUDGGSCellProjectionProps) {
    this.id = props.id ?? `gpu-${props.family}-cell-projection`;
    this.family = props.family;
    this.cells = props.cells;
    this.output = props.output;
    this.validity = props.validity;
    this.projection = props.projection ?? 'lnglat';
    this.wordOrder = props.wordOrder ?? 'little-endian';
    validateDGGSCellProjection(this);
  }

  /** Adds one source-aligned projection pass without submitting or reading data back. */
  addToGraph<Parameters>(graph: GPUCommandGraph<Parameters>): void {
    addDGGSCellProjectionToGraph(graph, this);
  }
}

/** Named split-uint64 cells, projected centers, and optional validity. */
export type GPUDGGSCellProjectionOperationProps = Omit<
  GPUDGGSCellProjectionProps,
  'cells' | 'output' | 'validity'
> & {
  cells: string;
  output: string;
  validity?: string;
};

/** Project concrete cell views with optional caller-owned output buffers. */
export type GPUDGGSCellProjectionContributionProps = Omit<
  GPUDGGSCellProjectionProps,
  'id' | 'output' | 'validity'
> & {
  id: string;
  output?: GPUGraphDataView<DGGSCellProjectionOutputFormat>;
  /** Pass true to allocate validity flags or supply a destination view. */
  validity?: true | GPUGraphDataView<'uint32'>;
};

/** One projected center per cell and optional flags distinguishing invalid cells from zeros. */
export type GPUDGGSCellProjectionResult<
  Format extends DGGSCellProjectionOutputFormat = DGGSCellProjectionOutputFormat
> = {
  readonly output: GPUGraphDataView<Format>;
  readonly validity?: GPUGraphDataView<'uint32'>;
};

/** Project H3 or A5 cell centers into geographic coordinates or unit vectors. */
export const gpuDGGSCellProjection = {
  type: 'dggs-cell-projection',
  [gpuGraphOperationConfiguration]({
    cells,
    output,
    validity,
    ...options
  }: GPUDGGSCellProjectionOperationProps) {
    const id = options.id ?? output + '-cell-projection';
    const format = getCenterFormat(options.projection);
    const outputs = validity === undefined ? [output] : [output, validity];
    // Input cells, projected centers, and validity need separate storage.
    assert(new Set([cells, ...outputs]).size === outputs.length + 1);
    return gpuCommand[gpuGraphOperationConfiguration]({
      id,
      ports: {cells, output, ...(validity === undefined ? {} : {validity})},
      contract: {
        values: [
          {value: cells, access: 'read'},
          ...outputs.map(value => ({value, access: 'write' as const, shape: {like: cells}}))
        ],
        outputs: ({getValue}) => {
          const source = getValue(cells);
          // Cell IDs are a pair of packed uint32 words per row.
          assert(source.type === 'vector' && source.format === 'uint32x2');
          return {
            [output]: {type: 'vector', format},
            ...(validity === undefined
              ? {}
              : {[validity]: {type: 'vector', format: 'uint32' as const}})
          };
        }
      },
      createNodes: ({graph, resolveVector}) => {
        const source = resolveVector<'uint32x2'>('cells');
        const centers = resolveVector<DGGSCellProjectionOutputFormat>('output');
        const flags = validity === undefined ? undefined : resolveVector<'uint32'>('validity');
        for (const [index, chunk] of source.data.entries()) {
          new GPUDGGSCellProjection({
            ...options,
            id: `${id}-${index}`,
            cells: chunk,
            output: centers.data[index],
            validity: flags?.data[index]
          }).addToGraph(graph);
        }
        return [];
      }
    });
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUDGGSCellProjectionContributionProps
  ): GPUCommandGraphContribution<GPUDGGSCellProjectionResult> {
    const format = getCenterFormat(props.projection);
    const output =
      props.output ??
      createTransientView(
        graph,
        props.id + '-centers',
        format,
        props.cells.length,
        Buffer.STORAGE | Buffer.VERTEX
      );
    const validity =
      props.validity === true
        ? createTransientView(graph, props.id + '-validity', 'uint32', props.cells.length)
        : props.validity;
    new GPUDGGSCellProjection({...props, output, validity}).addToGraph(graph);
    return {result: {output, validity}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUDGGSCellProjectionContributionProps>;

function getCenterFormat(
  projection: DGGSCellProjectionKind = 'lnglat'
): DGGSCellProjectionOutputFormat {
  return projection === 'lnglat' ? 'float32x2' : 'float32x3';
}

function validateDGGSCellProjection(props: NormalizedDGGSCellProjectionProps): void {
  validatePackedView(props.cells, ['uint32x2'], `${props.id} cells`);
  validatePackedView(props.output, ['float32x2', 'float32x3'], `${props.id} output`);
  if (props.validity) {
    validatePackedUint32View(props.validity, `${props.id} validity`);
  }
  const expectedFormat = getCenterFormat(props.projection);
  if (props.output.format !== expectedFormat) {
    throw new Error(`${props.id} ${props.projection} output must use ${expectedFormat}`);
  }
  if (
    props.output.length !== props.cells.length ||
    (props.validity && props.validity.length !== props.cells.length)
  ) {
    throw new Error(`${props.id} cells, output, and validity must have matching lengths`);
  }
  if (
    props.output.buffer === props.cells.buffer ||
    props.validity?.buffer === props.cells.buffer ||
    props.validity?.buffer === props.output.buffer
  ) {
    throw new Error(`${props.id} cells, output, and validity must use separate buffers`);
  }
}

function addDGGSCellProjectionToGraph<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  props: NormalizedDGGSCellProjectionProps
): void {
  for (const view of [props.cells, props.output, props.validity]) {
    if (view && view.buffer.graph !== graph) {
      throw new Error(`${props.id} views must belong to the target graph`);
    }
  }
  if (props.cells.length === 0) {
    return;
  }

  const dispatchLayout = getBoundedDispatchLayout(
    props.id,
    props.cells.length,
    DGGS_CELL_PROJECTION_WORKGROUP_SIZE,
    graph.device.limits.maxComputeWorkgroupsPerDimension
  );
  const source = getDGGSCellProjectionShaderSource(props, dispatchLayout);
  const views = {
    cells: props.cells,
    projectedValues: props.output,
    ...(props.validity ? {validity: props.validity} : {})
  };
  const node = createGPUComputeCommandNode<Parameters>({
    id: props.id,
    workload: {
      operation: `${props.family.toUpperCase()}CellProjection`,
      commandCount: 1,
      maximumWorkgroupCount: dispatchLayout.x * dispatchLayout.y * dispatchLayout.z,
      maximumInvocationCount:
        dispatchLayout.x *
        dispatchLayout.y *
        dispatchLayout.z *
        DGGS_CELL_PROJECTION_WORKGROUP_SIZE,
      readByteLength: props.cells.length * 2 * Uint32Array.BYTES_PER_ELEMENT,
      writeByteLength:
        props.output.length * props.output.rowByteLength +
        (props.validity?.length ?? 0) * Uint32Array.BYTES_PER_ELEMENT
    },
    resources: [
      {buffer: props.cells, usage: 'storage-read'},
      {buffer: props.output, usage: 'storage-write'},
      ...(props.validity ? [{buffer: props.validity, usage: 'storage-write'} as const] : [])
    ],
    compile: ({device}) => {
      const kernel = new Kernel(device, {
        id: props.id,
        source,
        shaderLayout: {
          bindings: Object.keys(views).map((name, location) => ({
            name,
            type: name === 'cells' ? ('read-only-storage' as const) : ('storage' as const),
            group: 0,
            location
          }))
        }
      });
      return {
        encode: ({computePass, getBuffer}) => {
          const bindings: Record<string, Binding> = {};
          for (const [name, view] of Object.entries(views)) {
            bindings[name] = getViewBinding(view, getBuffer);
          }
          const kernelBindings = bindings;
          kernel.dispatch(computePass, {
            bindings: kernelBindings,
            x: dispatchLayout.x,
            y: dispatchLayout.y,
            z: dispatchLayout.z
          });
        },
        destroy: () => kernel.destroy()
      };
    }
  });
  graph.add(
    setGPUComputeDispatchWorkgroups(node, [dispatchLayout.x, dispatchLayout.y, dispatchLayout.z])
  );
}

function getDGGSCellProjectionShaderSource(
  props: NormalizedDGGSCellProjectionProps,
  dispatchLayout: {x: number; y: number; z: number}
): string {
  const componentCount = props.projection === 'lnglat' ? 2 : 3;
  const projectionFunction = `dggs_${props.family}_get_center_${
    props.projection === 'lnglat' ? 'lnglat' : 'unit_vector'
  }`;
  const validityExpression =
    props.family === 'h3'
      ? 'dggs_h3_is_valid_cell_id(cell)'
      : 'dggs_a5_deserialize(cell).valid != 0u && !dggs_u64_is_zero(cell)';
  const canonicalCell =
    props.wordOrder === 'little-endian' ? 'dggs_u64_from_little_endian_words(words)' : 'words';
  const validityBinding = props.validity
    ? '@group(0) @binding(2) var<storage, read_write> validity: array<u32>;'
    : '';
  const validityWrite = props.validity
    ? `validity[${getViewElementOffset(props.validity)}u + index] = select(0u, 1u, isValid);`
    : '';

  return /* wgsl */ `${dggs.source}
const CELL_COUNT: u32 = ${props.cells.length}u;
const CELLS_OFFSET: u32 = ${getViewElementOffset(props.cells)}u;
const OUTPUT_OFFSET: u32 = ${getViewElementOffset(props.output)}u;

@group(0) @binding(0) var<storage, read> cells: array<u32>;
@group(0) @binding(1) var<storage, read_write> projectedValues: array<f32>;
${validityBinding}

@compute @workgroup_size(${DGGS_CELL_PROJECTION_WORKGROUP_SIZE})
fn main(
  @builtin(workgroup_id) workgroupId: vec3u,
  @builtin(local_invocation_index) localInvocationIndex: u32
) {
  ${getBoundedInvocationIndexSource(dispatchLayout, DGGS_CELL_PROJECTION_WORKGROUP_SIZE)}
  if (index >= CELL_COUNT) {
    return;
  }
  let wordOffset = CELLS_OFFSET + index * 2u;
  let words = vec2u(cells[wordOffset], cells[wordOffset + 1u]);
  let cell = ${canonicalCell};
  let isValid = ${validityExpression};
  let projected = select(${props.projection === 'lnglat' ? 'vec2f(0.0)' : 'vec3f(0.0)'}, ${projectionFunction}(cell), isValid);
  let outputOffset = OUTPUT_OFFSET + index * ${componentCount}u;
  ${Array.from(
    {length: componentCount},
    (_, componentIndex) =>
      `projectedValues[outputOffset + ${componentIndex}u] = projected[${componentIndex}u];`
  ).join('\n  ')}
  ${validityWrite}
}`;
}
