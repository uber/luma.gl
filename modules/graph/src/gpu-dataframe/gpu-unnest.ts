// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuDF.

import {graphDispose} from '../utils/graph-dispose';
import {Buffer, type CommandEncoder} from '@luma.gl/core';
import {GPUData, type GPUVector} from '@luma.gl/graph/gpu-data';
import {GPUScan} from '../gpu-core/gpu-scan';
import {createTransientView, getViewElementOffset} from '../gpu-core/graph-data-view-utils';
import {
  type CompiledGPUCommandGraph,
  type GPUCommandGraph,
  type GraphDataView
} from '../gpu-core/gpu-command-graph';
import {type GPUCommandGraphContribution} from '../gpu-core/gpu-command-node';
import {type GPUTable, type GPUField} from '@luma.gl/graph/gpu-tables';
import {
  getGPUDataFrameCountWord,
  type GPUDataFrameBoundedRowCounts,
  addGPUAnalyticsWordPass,
  createGPUAnalyticsOutputVector,
  createGPUAnalyticsResultTable,
  validateGPUAnalyticsOutputLength,
  type GPUAnalyticsScalarFormat
} from './gpu-analytics-compiler-utils';
import type {GPUDataFrameQueryParameters} from './gpu-query-compiler';

/** Bounds expansion and selects whether empty inputs retain a parent row. */
export type GPUDataFrameUnnestOptions = Readonly<{
  /** Global number of result rows that may be published. */
  capacity: number;
  /** Cross expansion drops null or empty parents, while left expansion emits one null row. */
  type?: 'cross' | 'left';
}>;

/** Describes a projected value and how it is indexed during expansion. @internal */
export type GPUUnnestField = Readonly<{
  /** Result field name after projection binding. */
  name: string;
  /** Packed scalar type of the resulting buffer. */
  format: GPUAnalyticsScalarFormat;
  /** Input domain. Omit to read a flattened child value. */
  source?: 'parent' | 'parent-index' | 'ordinality' | 'selection';
  /** Adapter metadata for the published field. */
  metadata?: ReadonlyMap<string, string>;
}>;

/** One scalar input field uploaded from a parent or collection child. @internal */
export type GPUUnnestChild = Readonly<{
  /** Flattened packed GPU values for this source batch. */
  data: GPUData<GPUAnalyticsScalarFormat>;
  /** Optional child validity parallel to the flattened values. */
  validity?: Uint32Array;
}>;

/** One source batch of parent offsets and independently typed child fields. @internal */
export type GPUUnnestBatch = Readonly<{
  /** Normalized, monotone child offsets starting at zero. */
  offsets: Uint32Array;
  /** Parent validity when the input contains null lists. */
  validity?: Uint32Array;
  /** One flattened array for each scalar child output. */
  children: readonly (GPUUnnestChild | undefined)[];
}>;

/** Bounded GPU result of expanding a collection in parent and child order. */
export class CompiledGPUDataFrameUnnest {
  /** Capacity-backed table with parentIndex, ordinality, and scalar child columns. */
  readonly table: GPUTable;
  /** Null masks for ordinality and scalar child columns. */
  readonly validity: Readonly<Record<string, GPUVector<'uint32'>>>;
  /** Dense published row indices for Arrow readback. */
  readonly rowIndices: GPUVector<'uint32'>;
  /** Number of published rows. */
  readonly selectedCounts: GPUVector<'uint32'>;
  /** Two uint32 words containing required row count and overflow (0 or 1). */
  readonly counts: GPUVector<'uint32'>;
  /** Contains all expansion passes. */
  private readonly graph: CompiledGPUCommandGraph<GPUDataFrameQueryParameters>;
  /** Owns the input and output resources adopted at compilation. */
  private readonly resources: readonly {destroy(): void}[];
  /** Makes resource release idempotent. */
  private destroyed = false;

  /** @internal */
  constructor(
    graph: CompiledGPUCommandGraph<GPUDataFrameQueryParameters>,
    resources: readonly {destroy(): void}[],
    table: GPUTable,
    validity: Readonly<Record<string, GPUVector<'uint32'>>>,
    rowIndices: GPUVector<'uint32'>,
    selectedCounts: GPUVector<'uint32'>,
    counts: GPUVector<'uint32'>
  ) {
    this.graph = graph;
    this.resources = resources;
    this.table = table;
    this.validity = validity;
    this.rowIndices = rowIndices;
    this.selectedCounts = selectedCounts;
    this.counts = counts;
  }

  /** Encodes the expansion into the caller's encoder. */
  encode(encoder: CommandEncoder) {
    if (this.destroyed) throw new Error('Compiled GPUDataFrame unnest has been destroyed');
    return this.graph.encode(encoder, {parameters: {}});
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Releases the graph, output table, and adopted inputs. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.graph.destroy();
    this.table.destroy();
    for (const resource of this.resources) resource.destroy();
  }
}

/** Capacity-backed GPU expansion borrowed by the enclosing command graph. */
export type GPUDataFrameUnnestContribution = {
  readonly table: GPUTable;
  /** Dense result IDs. Only the prefix specified by selectedCount is initialized. */
  readonly rowIndices: GraphDataView<'uint32'>;
  /** Number of published rows after applying the capacity limit. */
  readonly selectedCount: GraphDataView<'uint32'>;
  /** Two words containing the required row count and overflow flag. */
  readonly counts: GraphDataView<'uint32'>;
  /** Publication count and diagnostic words borrowed from the expansion. */
  readonly rowCounts: GPUDataFrameBoundedRowCounts;
  /** Resolve one result column and its optional validity mask in the enclosing graph. */
  getColumn(name: string): {
    values: GraphDataView<GPUAnalyticsScalarFormat>;
    validity?: GraphDataView<'uint32'>;
  };
};

/** Adds standalone Arrow expansion to an enclosing command graph. @internal */
export function addGPUDataFrameUnnestToGraph(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  fields: readonly GPUUnnestField[],
  batches: readonly GPUUnnestBatch[],
  options: GPUDataFrameUnnestOptions
): GPUCommandGraphContribution<GPUDataFrameUnnestContribution> {
  const prepared = prepareGPUDataFrameUnnest(graph, id, fields, batches, options, true);
  const {table, validity, vectors, rowIndices, selected, counts} = prepared;
  return {
    result: {
      table,
      rowIndices: rowIndices.view,
      selectedCount: selected.view,
      counts: counts.view,
      rowCounts: {
        capacity: options.capacity,
        published: selected.view,
        requiredLow: getGPUDataFrameCountWord(graph, counts.view, 0),
        overflow: getGPUDataFrameCountWord(graph, counts.view, 1)
      },
      getColumn(name) {
        const vector = vectors.get(name);
        if (!vector) throw new Error(`Unknown GPU unnest column "${name}"`);
        const columnId = `${id}-result-${name}`;
        const mask = Object.hasOwn(validity, name) ? validity[name] : undefined;
        return {
          values: graph.importGPUVector(columnId, vector).data[0],
          validity: mask && graph.importGPUVector(`${columnId}-validity`, mask).data[0]
        };
      }
    },
    destroy: () => destroyPreparedGPUDataFrameUnnest(table, prepared.resources)
  };
}

/** Counts expansion and publishes at most capacity rows without reading back GPU buffers. @internal */
export function compileGPUDataFrameUnnest(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  fields: readonly GPUUnnestField[],
  batches: readonly GPUUnnestBatch[],
  options: GPUDataFrameUnnestOptions,
  includeIdentityColumns = true
): CompiledGPUDataFrameUnnest {
  const {table, resources, validity, rowIndices, selected, counts} = prepareGPUDataFrameUnnest(
    graph,
    'unnest',
    fields,
    batches,
    options,
    includeIdentityColumns
  );
  try {
    return new CompiledGPUDataFrameUnnest(
      graph.compile(),
      resources,
      table,
      validity,
      rowIndices.vector,
      selected.vector,
      counts.vector
    );
  } catch (error) {
    destroyPreparedGPUDataFrameUnnest(table, resources);
    throw error;
  }
}

function prepareGPUDataFrameUnnest(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  fields: readonly GPUUnnestField[],
  batches: readonly GPUUnnestBatch[],
  options: GPUDataFrameUnnestOptions,
  includeIdentityColumns: boolean
) {
  /** The compiler adopts each flattened input buffer even when compilation fails. */
  const resources: {destroy(): void}[] = batches.flatMap(batch =>
    batch.children.flatMap(child => (child ? [child.data] : []))
  );
  /** Capacity-backed table assembled after all output buffers are allocated. */
  let table: GPUTable | undefined;
  try {
    const {capacity, type = 'cross'} = options;
    if (!Number.isSafeInteger(capacity) || capacity < 0 || capacity > 0xffffffff)
      throw new Error('GPU unnest capacity must fit uint32');
    if (type !== 'cross' && type !== 'left') throw new Error('GPU unnest requires CROSS or LEFT');
    validateGPUAnalyticsOutputLength(graph, Math.max(2, capacity));
    /** Conservative upper bound used to keep scans within uint32. */
    let maximumRows = 0;
    /** Running parent row count checked against the output identity format. */
    let parents = 0;
    for (const batch of batches) {
      const {offsets, validity, children} = batch;
      /** Number of parent rows in this source batch. */
      const length = offsets.length - 1;
      /** Number of flattened child values referenced by the final offset. */
      const elements = offsets[length];
      if (
        length < 0 ||
        offsets[0] !== 0 ||
        (validity && validity.length !== length) ||
        children.length !== fields.length ||
        children.some((input, index) => {
          /** Field descriptor defining which data shape to validate. */
          const field = fields[index];
          if (
            field.source === 'ordinality' ||
            field.source === 'selection' ||
            field.source === 'parent-index'
          )
            return input !== undefined;
          /** Match either the parent batch or the flattened child range. */
          const expectedLength = field.source === 'parent' ? length : elements;
          return (
            !input ||
            input.data.format !== field.format ||
            input.data.length !== expectedLength ||
            (input.validity && input.validity.length !== expectedLength)
          );
        }) ||
        offsets.some((offset, index) => index > 0 && offset < offsets[index - 1])
      )
        throw new Error('GPU unnest requires normalized offsets and aligned children and validity');
      parents += length;
      maximumRows += elements + (type === 'left' ? length : 0);
      if (parents > 0xffffffff || maximumRows > 0xffffffff)
        throw new Error('GPU unnest input and expansion counts must fit uint32');
      validateGPUAnalyticsOutputLength(graph, Math.max(offsets.length, elements));
    }
    /** Allocates and imports a named output or diagnostic vector. */
    const allocate = <Format extends GPUAnalyticsScalarFormat>(
      name: string,
      format: Format,
      length = capacity
    ) => {
      /** Owned storage for an output field. */
      const vector = createGPUAnalyticsOutputVector(graph.device, `${id}-${name}`, format, length);
      resources.push(vector);
      return {vector, view: graph.importGPUVector(`${id}-${name}`, vector).data[0]};
    };
    /** Standalone expansion exposes diagnostic identities that SQL never consumes. */
    const identity = includeIdentityColumns
      ? {
          parentIndex: allocate('parent-index', 'uint32'),
          ordinal: allocate('ordinality', 'uint32'),
          ordinalValidity: allocate('ordinality-validity', 'uint32')
        }
      : undefined;
    /** Dense result IDs are only needed for standalone Arrow selection readback. */
    const rowIndices = allocate('row-indices', 'uint32', identity ? capacity : 0);
    /** Actual number of published rows after applying the global cap. */
    const selected = allocate('selected-count', 'uint32', 1);
    /** Required cardinality and capacity overflow flag. */
    const counts = allocate('counts', 'uint32', 2);
    /** Result buffers and validity masks for each input child field. */
    const children = fields.map((field, index) => ({
      output: allocate('child-' + index, field.format),
      validity: allocate('child-validity-' + index, 'uint32')
    }));

    addGPUAnalyticsWordPass(
      graph,
      `${id}-reset`,
      1,
      {
        counts: {view: counts.view, access: 'write'},
        selected: {view: selected.view, access: 'write'}
      },
      'counts[0] = 0u; counts[1] = 0u; selected[0] = 0u;'
    );

    /** Source parent ID at the start of this collection batch. */
    let firstParent = 0;
    for (const [batchIndex, batch] of batches.entries()) {
      /** Number of parent rows in this source batch. */
      const length = batch.offsets.length - 1;
      if (!length) continue;
      /** Pass prefix for the current source batch. */
      const batchId = `${id}-batch-${batchIndex}`;
      /** Original child offsets normalized to this batch. */
      const offsets = importWords(graph, batchId + '-offsets', batch.offsets, resources);
      /** Optional null mask for the outer collections. */
      const mask =
        batch.validity && importWords(graph, batchId + '-parents', batch.validity, resources);
      /** Expanded contribution of each input row. */
      const lengths = createTransientView(graph, batchId + '-lengths', 'uint32', length);
      /** Exclusive prefix of contributions within this batch. */
      const starts = createTransientView(graph, batchId + '-starts', 'uint32', length);
      /** Global offset reserved for this batch. */
      const base = createTransientView(graph, batchId + '-base', 'uint32', 1);
      /** WGSL condition for a non-null collection. */
      const hasParent = mask ? 'parentValidity[index] != 0u' : 'true';
      /** Adds the optional outer validity buffer to each relevant pass. */
      const parentMask: Record<string, {view: GraphDataView<'uint32'>; access: 'read'}> = mask
        ? {parentValidity: {view: mask, access: 'read' as const}}
        : {};
      addGPUAnalyticsWordPass(
        graph,
        batchId + '-count',
        length,
        {
          offsets: {view: offsets, access: 'read'},
          lengths: {view: lengths, access: 'write'},
          ...parentMask
        },
        `
let count = select(0u, offsets[index + 1u] - offsets[index], ${hasParent});
lengths[index] = ${type === 'left' ? 'max(1u, count)' : 'count'};
`
      );
      graph.add(new GPUScan({id: batchId + '-scan', input: lengths, output: starts}));
      addGPUAnalyticsWordPass(
        graph,
        batchId + '-totals',
        1,
        {
          lengths: {view: lengths, access: 'read'},
          starts: {view: starts, access: 'read'},
          base: {view: base, access: 'write'},
          counts: {view: counts.view, access: 'read-write'},
          selected: {view: selected.view, access: 'write'}
        },
        `
base[0] = counts[0];
counts[0] += starts[${length - 1}u] + lengths[${length - 1}u];
counts[1] = select(0u, 1u, counts[0] > ${capacity}u);
selected[0] = min(counts[0], ${capacity}u);
`
      );
      if (capacity) {
        /** Reused WGSL traverses only the prefix that fits in the published capacity. */
        const initialize = `
let count = select(0u, offsets[index + 1u] - offsets[index], ${hasParent});
let start = base[0] + starts[index];
let length = ${type === 'left' ? 'max(1u, count)' : 'count'};
if (start >= ${capacity}u) { return; }
let limit = min(length, ${capacity}u - start);
`;
        /** Read bindings shared by all expansion passes. */
        const common = {
          offsets: {view: offsets, access: 'read'},
          starts: {view: starts, access: 'read'},
          base: {view: base, access: 'read'},
          ...parentMask
        } as const;
        if (identity) {
          addGPUAnalyticsWordPass(
            graph,
            batchId + '-emit-identities',
            length,
            {
              ...common,
              parents: {view: identity.parentIndex.view, access: 'write'},
              ordinals: {view: identity.ordinal.view, access: 'write'},
              validOrdinals: {view: identity.ordinalValidity.view, access: 'write'},
              outputRows: {view: rowIndices.view, access: 'write'}
            },
            `${initialize}
for (var element = 0u; element < limit; element++) {
  let destination = start + element;
  parents[destination] = ${firstParent}u + index;
  ordinals[destination] = select(0u, element + 1u, count != 0u);
  validOrdinals[destination] = select(0u, 1u, count != 0u);
  outputRows[destination] = destination;
}
`
          );
        }
        for (const [childIndex, child] of batch.children.entries()) {
          /** Indexing rule for the current projection. */
          const {source} = fields[childIndex];
          if (source === 'selection') continue;
          /** GPU-resident values for the current scalar input, when sourced from Arrow. */
          const input = child && graph.importGPUData(batchId + '-child-' + childIndex, child.data);
          /** Optional child null mask or published result sidecars. */
          const validity =
            child?.validity &&
            importWords(graph, batchId + '-child-mask-' + childIndex, child.validity, resources);
          addGPUAnalyticsWordPass(
            graph,
            batchId + '-emit-child-' + childIndex,
            length,
            {
              ...common,
              ...(input ? {input: {view: input, access: 'read' as const}} : {}),
              ...(validity ? {validity: {view: validity, access: 'read' as const}} : {}),
              output: {view: children[childIndex].output.view, access: 'write'},
              outputValidity: {view: children[childIndex].validity.view, access: 'write'}
            },
            `${initialize}
for (var element = 0u; element < limit; element++) {
  let destination = start + element;
  let hasValue = ${source === 'parent' || source === 'parent-index' ? 'true' : 'count != 0u'};
  var value = 0u;
  var valid = 0u;
  if (hasValue) {
    let sourceIndex = ${source === 'parent' ? 'index' : 'offsets[index] + element'};
    value = ${input ? `input[${getViewElementOffset(input)}u + sourceIndex]` : source === 'parent-index' ? `${firstParent}u + index` : 'element + 1u'};
    valid = ${validity ? 'validity[sourceIndex]' : '1u'};
  }
  output[destination] = value;
  outputValidity[destination] = valid;
}
`
          );
        }
      }
      firstParent += length;
    }

    /** Marks only the published prefix as live for downstream SQL, including on replay. */
    const selectionIndex = fields.findIndex(field => field.source === 'selection');
    if (capacity && selectionIndex >= 0) {
      addGPUAnalyticsWordPass(
        graph,
        `${id}-published-mask`,
        capacity,
        {
          selected: {view: selected.view, access: 'read'},
          output: {view: children[selectionIndex].output.view, access: 'write'}
        },
        'output[index] = select(0u, 1u, index < selected[0]);'
      );
    }
    /** Output fields in parent, ordinality, and child order. */
    const schema: GPUField[] = [
      ...(identity
        ? ([
            {name: 'parentIndex', format: 'uint32', nullable: false, metadata: new Map()},
            {name: 'ordinality', format: 'uint32', nullable: true, metadata: new Map()}
          ] as const)
        : []),
      ...fields.map(({name, format, source, metadata}) => ({
        name,
        format,
        nullable: source !== 'selection',
        metadata: new Map(metadata)
      }))
    ];
    /** Physical output vectors associated with schema names. */
    const vectors = new Map<string, GPUVector<GPUAnalyticsScalarFormat>>([
      ...(identity
        ? ([
            ['parentIndex', identity.parentIndex.vector],
            ['ordinality', identity.ordinal.vector]
          ] as const)
        : []),
      ...fields.map((field, index) => [field.name, children[index].output.vector] as const)
    ]);
    /** Optional child null mask or published result sidecars. */
    const validity = Object.freeze(
      Object.fromEntries([
        ...(identity ? [['ordinality', identity.ordinalValidity.vector]] : []),
        ...fields.flatMap((field, index) =>
          field.source === 'selection' ? [] : [[field.name, children[index].validity.vector]]
        )
      ])
    );
    table = createGPUAnalyticsResultTable({schema: {metadata: new Map()}}, schema, vectors);
    return {resources, table, validity, vectors, rowIndices, selected, counts};
  } catch (error) {
    destroyPreparedGPUDataFrameUnnest(table, resources);
    throw error;
  }
}

function destroyPreparedGPUDataFrameUnnest(
  table: GPUTable | undefined,
  resources: readonly {destroy(): void}[]
): void {
  table?.destroy();
  for (const resource of resources) resource.destroy();
}

/** Uploads one packed offset or validity array and retains it until graph destruction. */
function importWords(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  words: Uint32Array,
  resources: {destroy(): void}[]
): GraphDataView<'uint32'> {
  /** Owned GPU storage for offsets or validity. */
  const buffer = graph.device.createBuffer({
    id,
    usage: Buffer.STORAGE,
    data: words.length ? words : new Uint32Array(1)
  });
  /** Typed view of the uploaded packed word array. */
  const data = new GPUData({buffer, format: 'uint32', length: words.length, ownsBuffer: true});
  resources.push(data);
  return graph.importGPUData(id, data);
}
