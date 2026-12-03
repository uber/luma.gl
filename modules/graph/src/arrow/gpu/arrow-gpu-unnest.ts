// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {compareUTF8} from '@math.gl/core/utf8';
import {GPUData} from '@luma.gl/graph/gpu-data';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../../gpu-core/gpu-command-node';
import {type GPUCommandGraph} from '../../gpu-core/gpu-command-graph';
import {
  DataType,
  Precision,
  makeVector,
  type Data,
  type Float32,
  type Int32,
  type Uint32,
  type Vector
} from 'apache-arrow';
import {
  addGPUDataFrameUnnestToGraph,
  compileGPUDataFrameUnnest,
  type CompiledGPUDataFrameUnnest,
  type GPUDataFrameUnnestContribution,
  type GPUDataFrameUnnestOptions,
  type GPUUnnestBatch,
  type GPUUnnestChild,
  type GPUUnnestField
} from '../../gpu-dataframe/gpu-unnest';
import type {GPUAnalyticsScalarFormat} from '../../gpu-dataframe/gpu-analytics-compiler-utils';
import type {GPUDataFrameQueryParameters} from '../../gpu-dataframe/gpu-query-compiler';
import {GPU_SQL_TEXT_KEY} from '../../gpu-sql/gpu-sql-text-key-metadata';
import type {GPUAnalyticsDictionary} from './arrow-gpu-analytics-adapters';
import {getArrowDataBufferSource} from './arrow-gpu-data';

/**
 * Uploads an Arrow List, FixedSizeList, or Map and compiles bounded CROSS or LEFT expansion.
 * Supported scalar children are widened or assigned lexical UTF-8 codes before GPU expansion.
 */
export function compileGPUUnnestFromArrow(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  collection: Vector,
  options: GPUDataFrameUnnestOptions
): CompiledGPUDataFrameUnnest & {dictionaries: Record<string, GPUAnalyticsDictionary>} {
  return compileArrowUnnestProjection(
    graph,
    collection,
    options,
    getArrowUnnestFields(collection.type),
    true
  );
}

/** Inputs for bounded expansion of one Arrow collection in an enclosing graph. */
export type ArrowGPUUnnestProps = GPUDataFrameUnnestOptions & {
  id: string;
  /** Arrow List, FixedSizeList, or Map to upload and expand. */
  collection: Vector;
};

/** Borrowed expansion result and lexical dictionaries from its Arrow inputs. */
export type ArrowGPUUnnestContribution = GPUDataFrameUnnestContribution & {
  readonly dictionaries: Readonly<Record<string, GPUAnalyticsDictionary>>;
};

/** Uploads and expands an Arrow collection in the command graph that consumes it. */
export const gpuUnnestFromArrow = {
  [gpuCommandGraphContribution](
    graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
    {id, collection, ...options}: ArrowGPUUnnestProps
  ): GPUCommandGraphContribution<ArrowGPUUnnestContribution> {
    const {fields, batches, dictionaries} = prepareArrowUnnestProjection(
      graph,
      id,
      collection,
      getArrowUnnestFields(collection.type)
    );
    const {result, destroy} = addGPUDataFrameUnnestToGraph(graph, id, fields, batches, options);
    return {result: {...result, dictionaries}, destroy};
  }
} as const satisfies GPUCommandGraphContributor<GPUDataFrameQueryParameters, ArrowGPUUnnestProps>;

/** Binds a result field to either a flattened child or a parent-aligned Arrow vector. @internal */
export type ArrowUnnestField = GPUUnnestField &
  Readonly<{
    /** Flattened child index when the SQL field originates in the collection. */
    childIndex?: number;
    /** Arrow scalar type used to choose an exact upload conversion. */
    arrowType?: DataType;
    /** Additional labels used by join partners in the same equality domain. */
    textLabels?: Vector;
    /** Batch-aligned vector when the value originates in the parent table. */
    parent?: Vector;
  }>;

/** Validates the collection and describes its scalar children in Arrow schema order. @internal */
export function getArrowUnnestFields(type: DataType): readonly ArrowUnnestField[] {
  if (DataType.isMap(type)) {
    return type.children[0].type.children.map((field, childIndex) => ({
      name: childIndex === 0 ? 'key' : 'value',
      format: getUnnestFormat(field.type),
      arrowType: field.type,
      childIndex
    }));
  }
  if (DataType.isFixedSizeList(type) || DataType.isList(type)) {
    return [
      {
        name: 'value',
        format: getUnnestFormat(type.children[0].type),
        arrowType: type.children[0].type,
        childIndex: 0
      }
    ];
  }
  throw new Error('Arrow GPU UNNEST requires List, FixedSizeList, or Map');
}

/** Uploads only bound scalar inputs for the bounded expansion stage. @internal */
export function compileArrowUnnestProjection(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  collection: Vector,
  options: GPUDataFrameUnnestOptions,
  fields: readonly ArrowUnnestField[],
  includeIdentityColumns = false
): CompiledGPUDataFrameUnnest & {dictionaries: Record<string, GPUAnalyticsDictionary>} {
  const prepared = prepareArrowUnnestProjection(graph, 'arrow-unnest', collection, fields);
  return Object.assign(
    compileGPUDataFrameUnnest(
      graph,
      prepared.fields,
      prepared.batches,
      options,
      includeIdentityColumns
    ),
    {dictionaries: prepared.dictionaries}
  );
}

function prepareArrowUnnestProjection(
  graph: GPUCommandGraph<GPUDataFrameQueryParameters>,
  id: string,
  collection: Vector,
  fields: readonly ArrowUnnestField[]
) {
  /** Maps emit fields from their entry struct. */
  const isMap = DataType.isMap(collection.type);
  /** Fixed-size lists derive offsets from their declared width. */
  const width = DataType.isFixedSizeList(collection.type) ? collection.type.listSize : undefined;
  /** Resolve sliced inputs once so text labels and GPU values see the same row range. */
  const prepared = collection.data.map((data, batchIndex) => {
    /** Child offsets rebased to the beginning of this slice. */
    const offsets = getUnnestOffsets(data, width);
    /** Number of child entries referenced by this batch. */
    const length = offsets[offsets.length - 1];
    /** Variable lists retain an absolute offset into their original child storage. */
    const first = width === undefined ? (data.valueOffsets?.[0] ?? 0) : 0;
    /** Logical child slice covered by the parent collection. */
    const entries = data.children[0]?.slice(first, length);
    if (!entries || entries.length !== length)
      throw new Error('Arrow GPU UNNEST collection offsets exceed its child data');
    /** Maps expose the two children of the sliced entry struct. */
    const children = isMap ? entries.children : [entries];
    /** The explicit sidecar preserves null map entries. */
    const entryMask = isMap ? makeUnnestValidity(entries) : undefined;
    return {
      offsets,
      validity: makeUnnestValidity(data),
      inputs: fields.map(field => {
        if (
          field.source === 'ordinality' ||
          field.source === 'selection' ||
          field.source === 'parent-index'
        )
          return undefined;
        /** Parent payloads use row-aligned chunks and child payloads use entry-aligned chunks. */
        const parent = field.source === 'parent';
        /** Match the logical source rows for this expansion field. */
        const child = parent ? field.parent?.data[batchIndex] : children[field.childIndex!];
        if (!child || child.length !== (parent ? data.length : length))
          throw new Error('Arrow GPU UNNEST input batch length mismatch');
        return {child, entryMask: parent ? undefined : entryMask};
      })
    };
  });
  /** Stable lexical dictionaries let downstream SQL compare and order text codes. */
  const dictionaries: Record<string, GPUAnalyticsDictionary> = Object.create(null);
  /** Map each text field's logical values to the same words in every batch. */
  const codes = fields.map((field, index) => {
    if (!field.arrowType || !isUnnestTextType(field.arrowType)) return undefined;
    /** Nulls remain represented by validity, independently of dictionary code zero. */
    const labels = new Set<string>();
    if (field.textLabels) {
      for (const value of field.textLabels) if (typeof value === 'string') labels.add(value);
    }
    for (const {inputs} of prepared) {
      /** Read only the flattened or parent-aligned values selected for upload. */
      const input = inputs[index];
      if (!input) continue;
      for (const value of makeVector(input.child)) if (typeof value === 'string') labels.add(value);
    }
    /** The UTF-8 byte ordering is shared with Arrow SQL. */
    const encoder = new TextEncoder();
    /** Encode each distinct value once before sorting. */
    const entries = Array.from(labels, value => ({value, bytes: encoder.encode(value)}));
    entries.sort(({bytes: left}, {bytes: right}) =>
      compareUTF8(left, 0, left.length, right, 0, right.length)
    );
    /** Labels are exposed to Arrow readback and GPU SQL binding. */
    const values = entries.map(entry => entry.value);
    dictionaries[field.name] = {values, ordered: true};
    return new Map(values.map((value, code) => [value, code]));
  });
  /** Every GPU buffer is released if preparation fails before transferring ownership. */
  const uploaded: GPUData<GPUAnalyticsScalarFormat>[] = [];
  /** Collection batches prepared in their original Arrow order. */
  let batches: GPUUnnestBatch[];
  try {
    batches = prepared.map(({offsets, validity, inputs}, batchIndex) => ({
      offsets,
      validity,
      children: inputs.map((input, fieldIndex): GPUUnnestChild | undefined => {
        if (!input) return undefined;
        /** Selected scalar field and its aligned source chunk. */
        const {child, entryMask} = input;
        /** Output storage is always packed in 32-bit words. */
        const field = fields[fieldIndex];
        /** Logical value count before expansion. */
        const valueCount = child.length;
        /** The dummy word keeps zero-length GPU storage bindings valid. */
        const values = valueCount
          ? makeUnnestWords(child, field.format, codes[fieldIndex])
          : new Uint32Array(1);
        /** Owned GPU storage for one flattened child field. */
        const buffer = graph.device.createBuffer({
          id: `${id}-${batchIndex}-input-${fieldIndex}`,
          usage: Buffer.STORAGE,
          data: values
        });
        /** GPU wrapper that transfers ownership of the uploaded child buffer. */
        let gpuData: GPUData<GPUAnalyticsScalarFormat>;
        try {
          gpuData = new GPUData({
            buffer,
            format: field.format,
            length: valueCount,
            ownsBuffer: true
          });
        } catch (error) {
          buffer.destroy();
          throw error;
        }
        uploaded.push(gpuData);
        /** Optional child mask aligned with the uploaded values. */
        const validity = makeUnnestValidity(child);
        if (validity && entryMask) {
          for (let row = 0; row < valueCount; row++) validity[row] &= entryMask[row];
        }
        return {data: gpuData, validity: validity ?? entryMask};
      })
    }));
  } catch (error) {
    for (const data of uploaded) data.destroy();
    throw error;
  }
  return {
    fields: fields.map((field, index) =>
      codes[index] ? {...field, metadata: new Map([[GPU_SQL_TEXT_KEY, 'utf8']])} : field
    ),
    batches,
    dictionaries
  };
}

/** Tests the Arrow text types mapped to shared UTF-8 codebooks. @internal */
export function isUnnestTextType(type: DataType): boolean {
  return DataType.isUtf8(type) || (DataType.isDictionary(type) && DataType.isUtf8(type.dictionary));
}

/** Identifies Arrow scalars that widen exactly or use a UTF-8 dictionary. @internal */
export function isArrowUnnestScalar(type: DataType): boolean {
  return (
    (DataType.isInt(type) && type.bitWidth <= 32) ||
    (DataType.isFloat(type) && type.precision !== Precision.DOUBLE) ||
    isUnnestTextType(type)
  );
}

/** Maps supported Arrow scalars to packed GPU output formats. */
export function getUnnestFormat(type: DataType): GPUAnalyticsScalarFormat {
  if (DataType.isInt(type) && type.bitWidth <= 32) return type.isSigned ? 'sint32' : 'uint32';
  if (DataType.isFloat(type) && type.precision !== Precision.DOUBLE) return 'float32';
  if (isUnnestTextType(type)) return 'uint32';
  throw new Error('Arrow GPU UNNEST requires a supported packed numeric or UTF-8 scalar field');
}

/** Reads original 32-bit words or widens narrow values exactly before upload. */
function makeUnnestWords(
  child: Data,
  format: GPUAnalyticsScalarFormat,
  codes?: ReadonlyMap<string, number>
): Float32Array | Int32Array | Uint32Array {
  if (codes) return Uint32Array.from(makeVector(child), value => codes.get(value) ?? 0);
  if (
    (DataType.isInt(child.type) && child.type.bitWidth === 32) ||
    (DataType.isFloat(child.type) && child.type.precision === Precision.SINGLE)
  )
    return getArrowDataBufferSource(child as Data<Float32 | Int32 | Uint32>);
  /** Arrow converts Float16 bits and sliced integer values to their logical values. */
  const values = makeVector(child);
  if (format === 'sint32') return Int32Array.from(values, Number);
  if (format === 'uint32') return Uint32Array.from(values, Number);
  return Float32Array.from(values, Number);
}

/** Normalizes a sliced Arrow list's offsets without expanding parent rows on the CPU. */
function getUnnestOffsets(data: Data, width: number | undefined): Uint32Array {
  /** Child offsets rebased to the beginning of this slice. */
  const offsets = new Uint32Array(data.length + 1);
  if (width !== undefined) {
    if (data.length * width > 0xffffffff)
      throw new Error('Arrow GPU UNNEST offsets must fit uint32');
    for (let row = 1; row <= data.length; row++) offsets[row] = row * width;
    return offsets;
  }
  /** Chunk-local Arrow offsets, which may start above zero after slicing. */
  const original = data.valueOffsets;
  if (!data.length) return offsets;
  if (!original || original.length < offsets.length || original[0] < 0) {
    throw new Error('Arrow GPU UNNEST requires valid collection offsets');
  }
  for (let row = 1; row <= data.length; row++) {
    if (original[row] < original[row - 1])
      throw new Error('Arrow GPU UNNEST requires monotone offsets');
    offsets[row] = original[row] - original[0];
  }
  return offsets;
}

/** Expands only validity metadata, preserving Arrow's sliced logical row order. */
function makeUnnestValidity(data: Data): Uint32Array | undefined {
  if (!data.nullCount) return undefined;
  return Uint32Array.from({length: data.length}, (_, index) => Number(data.getValid(index)));
}
