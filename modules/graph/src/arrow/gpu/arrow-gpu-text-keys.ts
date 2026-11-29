// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {compareUTF8} from '@math.gl/core/utf8';
import {
  DataType,
  Dictionary,
  RecordBatch,
  Schema,
  Struct,
  Table,
  Uint32,
  Utf8,
  makeData,
  vectorFromArray,
  type Vector
} from 'apache-arrow';
import {
  GPU_SQL_EMPTY_TEXT_CODEBOOK,
  GPU_SQL_TEXT_KEY
} from '../../gpu-sql/gpu-sql-text-key-metadata';

/** One Arrow column participating in a SQL text equality domain. */
export type ArrowGPUTextKey = Readonly<{
  /** Name of an input table in the supplied catalog. */
  table: string;
  /** Exact field name in that Arrow table. */
  column: string;
}>;

/** Converted field type and the shared UTF-8 labels it indexes. */
type EncodedTextField = {
  /** Output Arrow encoding shared by all fields in one group. */
  type: Dictionary<Utf8, Uint32>;
  /** Ordered UTF-8 labels indexed by encoded GPU values. */
  labels: Vector<Utf8>;
  /** Logical label to lexical index lookup used during upload preparation. */
  codes: ReadonlyMap<string, number>;
};

/**
 * Creates immutable catalog views with UTF-8 text columns encoded as lexical Uint32 keys.
 *
 * Each group gets one codebook. Give corresponding JOIN keys, or corresponding UNION ALL
 * columns that need text ordering, the same group. Unrelated text columns can use singleton
 * groups. Plain Utf8 and differently encoded Utf8 dictionaries can share a group.
 *
 * The conversion preserves row order, batch boundaries, metadata, and validity. Other fields
 * borrow the original Arrow buffers. The returned catalog can be uploaded with
 * makeGPUAnalyticsTableFromArrowTable and queried with GPUSQLContext.
 */
export function encodeArrowGPUTextKeys(
  tables: Readonly<Record<string, Table>>,
  groups: readonly (readonly ArrowGPUTextKey[])[]
): Readonly<Record<string, Table>> {
  /** Replacements are indexed by table and original field name. */
  const replacements = new Map<string, Map<string, EncodedTextField>>();
  /** UTF-8 byte comparison matches math.gl Arrow SQL collation. */
  const encoder = new TextEncoder();

  /** Avoid colliding with explicit dictionary IDs on unrelated Arrow fields. */
  const dictionaryIds = new Set(
    Object.values(tables).flatMap(table => Array.from(table.schema.dictionaries.keys()))
  );
  /** Next available shared dictionary ID for a normalized group. */
  let dictionaryId = 0;
  for (const group of groups) {
    if (!group.length) throw new Error('GPU SQL text key groups must contain a column');
    /** Unique non-null labels observed in the group. */
    const values = new Set<string>();
    /** Validate the group before building its shared codebook. */
    const columns = group.map(({table, column}) => {
      /** An exact catalog registration avoids inherited property names. */
      const source = Object.hasOwn(tables, table) ? tables[table] : undefined;
      /** Require an unambiguous text field. */
      const fields = source?.schema.fields.filter(field => field.name === column);
      if (fields?.length !== 1)
        throw new Error('Unknown or ambiguous GPU SQL text column: ' + column);
      /** Allow plain Utf8 and any Arrow dictionary over Utf8. */
      const {type} = fields[0];
      if (
        !DataType.isUtf8(type) &&
        !(DataType.isDictionary(type) && DataType.isUtf8(type.dictionary))
      ) {
        throw new Error('GPU SQL text keys require Arrow Utf8 columns');
      }
      /** Read logical values instead of reusing local dictionary IDs. */
      const vector = source?.getChild(column);
      if (vector) {
        for (const label of vector) {
          if (label !== null) values.add(label);
        }
      }
      return {table, column};
    });

    /** Encode each distinct label only once for lexical ordering. */
    const encoded = Array.from(values, label => ({label, bytes: encoder.encode(label)}));
    encoded.sort(({bytes: left}, {bytes: right}) =>
      compareUTF8(left, 0, left.length, right, 0, right.length)
    );
    /** Arrow labels and index map are shared by the complete key domain. */
    const labels = vectorFromArray(
      encoded.map(({label}) => label),
      new Utf8()
    );
    /** Phase two reuses stable, identical codes across all source chunks. */
    const codes = new Map(encoded.map(({label}, index) => [label, index]));
    /** A shared Arrow dictionary identity also keeps compound schemas compatible. */
    while (dictionaryIds.has(dictionaryId)) dictionaryId++;
    const type = new Dictionary(new Utf8(), new Uint32(), dictionaryId++, true);
    for (const {table, column} of columns) {
      if (!replacements.has(table)) replacements.set(table, new Map());
      /** One output dictionary per affected Arrow field. */
      const fields = replacements.get(table)!;
      if (fields.has(column))
        throw new Error('GPU SQL text key belongs to multiple groups: ' + column);
      fields.set(column, {type, labels, codes});
    }
  }

  return Object.freeze(
    Object.fromEntries(
      Object.entries(tables).map(([name, source]) => {
        /** Preserve entire unrelated tables without wrapping them. */
        const changed = replacements.get(name);
        return [name, changed ? encodeArrowGPUTextTable(source, changed) : source];
      })
    )
  );
}

/** Rebuilds only changed Arrow fields and preserves the source record batch partition. */
function encodeArrowGPUTextTable(
  source: Table,
  replacements: ReadonlyMap<string, EncodedTextField>
): Table {
  /** The field marker records lexical code order for GPU SQL. */
  const fields = source.schema.fields.map(field => {
    /** Unrelated fields preserve their original type and metadata. */
    const replacement = replacements.get(field.name);
    if (!replacement) return field;
    /** Preserve all user metadata on the replaced field. */
    const metadata = new Map(field.metadata);
    metadata.set(GPU_SQL_TEXT_KEY, 'utf8');
    if (!source.batches.length) {
      metadata.set(GPU_SQL_EMPTY_TEXT_CODEBOOK, JSON.stringify(Array.from(replacement.labels)));
    }
    return field.clone({type: replacement.type, metadata});
  });
  /** Preserve the original table schema metadata and metadata version. */
  const schema = new Schema(
    fields,
    source.schema.metadata,
    undefined,
    source.schema.metadataVersion
  );
  return new Table(
    schema,
    source.batches.map(batch => {
      /** Untouched children borrow the existing storage and original offsets. */
      const children = batch.data.children.map((child, index) => {
        /** Column encoding is constant across all record batches. */
        const replacement = replacements.get(fields[index].name);
        if (!replacement) return child;
        /** Sliced input is read in batch-local row order. */
        const vector = batch.getChildAt(index)!;
        /** Packed GPU-ready dictionary codes. */
        const data = new Uint32Array(vector.length);
        /** Arrow validity is rebased with the new code buffer. */
        const nullBitmap = new Uint8Array(Math.ceil(vector.length / 8));
        /** Count nulls while populating the bitmap plane. */
        let nullCount = 0;
        for (let row = 0; row < vector.length; row++) {
          /** Logical text value for the row, independent of its source encoding. */
          const label = vector.get(row);
          if (label === null) {
            nullCount++;
          } else {
            data[row] = replacement.codes.get(label)!;
            nullBitmap[row >>> 3] |= 1 << (row & 7);
          }
        }
        return makeData({
          type: replacement.type,
          length: vector.length,
          data,
          nullBitmap,
          nullCount,
          dictionary: replacement.labels
        });
      });
      return new RecordBatch(
        schema,
        makeData({type: new Struct(fields), length: batch.numRows, children})
      );
    })
  );
}
