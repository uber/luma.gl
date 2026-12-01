// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '@luma.gl/core/api';
import {GPUCommandGraph} from '../../gpu-core/gpu-command-graph';
import {takeArrowTableRows} from '@math.gl/core/arrow';
import type {parseSQLSelectStatement} from '@math.gl/sql/parser';
import {Field, RecordBatch, Schema, Struct, Table, makeData, vectorFromArray} from 'apache-arrow';
import {GPUDataFrame} from '../../gpu-dataframe/gpu-data-frame';
import {bindGPUSQLJoin, visitGPUSQLColumns} from '../../gpu-sql/gpu-sql-general-join';
import {
  containsGPUSQLAggregate,
  GPUSQLContext,
  planGPUSQLExpandedSelect,
  readGPUSQLColumn,
  type GPUSQLColumnReference,
  type GPUSQLGraphContributionCapability,
  type GPUSQLQueryOptions
} from '../../gpu-sql/gpu-sql';
import {makeGPUAnalyticsTableFromArrowTable} from './arrow-gpu-analytics-adapters';
import {
  makeArrowTableFromGPUAnalyticsTable,
  type ArrowTableFromGPUAnalyticsTableProps
} from './arrow-gpu-analytics-readback';
import {
  joinArrowTablesWithGPU,
  sortArrowTableWithGPU,
  type ArrowGPUExternalJoinOptions,
  type ArrowGPUExternalSortKey,
  type ArrowGPUExternalSortOptions
} from './arrow-gpu-external';

/** Resource limits and spill storage for a host-backed GPU SQL catalog. */
export type ArrowGPUSQLSpillOptions = Readonly<{
  /** Maximum input rows in a GPU projection or filter submission. */
  batchRows: number;
  /** Bounds and spill storage for partitioned equality joins. */
  join: Omit<ArrowGPUExternalJoinOptions, 'keys' | 'type' | 'signal'>;
  /** Bounds and spill storage for external ordering. */
  order: Omit<ArrowGPUExternalSortOptions, 'keys' | 'offset' | 'limit' | 'signal'>;
}>;

/** Execution stages selected by a spill-backed SQL plan. */
export type ArrowGPUSQLSpillPlan = Readonly<{
  /** The host execution boundary that requires streaming this query. */
  graphContribution: Extract<GPUSQLGraphContributionCapability, {executeWith: 'execute'}>;
  /** Planned process in execution order. */
  explain(): readonly ('external-join' | 'gpu-select' | 'external-sort' | 'page')[];
  /** Streams bounded Arrow result chunks and cleans up spill storage on cancellation. */
  execute(options?: {signal?: AbortSignal}): AsyncGenerator<Table>;
}>;

/** An Arrow input plus the names visible to the shared SQL binder. */
type Relation = {table: Table; columnNames: readonly string[]};
/** Shared parser statement used by the resident and spill-backed routes. */
type SelectStatement = ReturnType<typeof parseSQLSelectStatement>;
/** Shared join binding specialized to host-backed relations. */
type JoinBinding = ReturnType<typeof bindGPUSQLJoin<Relation>>;

/**
 * Creates a GPU SQL catalog over host-resident Arrow tables. The ordinary SQL binder runs
 * projection and WHERE in bounded GPU batches. Joins and global sorts use external operators
 * with caller-supplied spill storage. Ordered output holds projected Arrow batches on the host.
 */
export function makeArrowGPUSQLSpillContext(
  device: Device,
  tables: Readonly<Record<string, Table>>,
  limits: ArrowGPUSQLSpillOptions
): {query(sql: string, options?: GPUSQLQueryOptions): ArrowGPUSQLSpillPlan} {
  /** Capture the execution bounds before returning replayable plans. */
  const {batchRows} = limits;
  /** The join operator owns its per-tile and spill limits. */
  const joinLimits = {...limits.join};
  /** The sort operator owns its run and merge limits. */
  const orderLimits = {...limits.order};
  if (!Number.isSafeInteger(batchRows) || batchRows < 1)
    throw new Error('Spill-backed GPU SQL requires a positive batchRows limit');
  /** Canonical registrations are shared by the join and single-input paths. */
  const catalog: Record<string, Relation> = Object.create(null);
  for (const [name, table] of Object.entries(tables)) {
    /** SQL table names are case-insensitive. */
    const canonical = name.toLowerCase();
    if (catalog[canonical]) throw new Error('Duplicate spill-backed GPU SQL table: ' + name);
    catalog[canonical] = {table, columnNames: table.schema.names.map(String)};
  }

  return GPUSQLContext.withExecution<ArrowGPUSQLSpillPlan>((sql, {inputs, ...tail}, options) => {
    /** Each chunk must see the same parameter defaults. */
    const queryOptions = {...options, parameters: {...options.parameters}};
    if (inputs.length !== 1) throw new Error('Spill-backed GPU SQL requires one SELECT');
    /** All terminal clauses apply globally, after batch-local filtering and projection. */
    const statement: SelectStatement = {...inputs[0], ...tail};
    if (
      statement.from.inputTable ||
      statement.groupBy ||
      statement.having ||
      statement.select?.some(item => containsGPUSQLAggregate(item.expression))
    )
      throw new Error('Spill-backed GPU SQL supports row-returning SELECT queries');
    /** Resolve the left input before creating any GPU resources. */
    const source = catalog[statement.from.name.toLowerCase()];
    if (!source) throw new Error('Unknown spill-backed GPU SQL table: ' + statement.from.name);
    /** Default star projects the left relation, matching resident joins. */
    const select =
      statement.select ??
      source.columnNames.map(name => ({
        expression: {
          type: 'MemberExpression' as const,
          computed: false,
          object: {type: 'Identifier' as const, name: statement.from.alias ?? statement.from.name},
          property: {type: 'Identifier' as const, name}
        },
        alias: name
      }));
    /** The spill sort consumes explicit fields, including hidden computed ordering keys. */
    const visible = select.map(({expression, alias}) => alias ?? readGPUSQLColumn(expression).name);
    /** Reserve names across the catalog and all public projection aliases. */
    const reserved = new Set([
      ...visible,
      ...Object.values(catalog).flatMap(relation => relation.columnNames)
    ]);
    /** Batch-local projection also emits any expressions needed only for ordering. */
    const working = [...select];
    /** Resolve aliases and ordinals once against the public projection. */
    const keys: ArrowGPUExternalSortKey[] = (statement.orderBy ?? []).map(
      ({expression, direction, nulls}) => {
        /** Select the projected result name or assign a private field to a source expression. */
        let column: string;
        if (expression.type === 'Literal' && typeof expression.value === 'number') {
          if (
            !Number.isInteger(expression.value) ||
            expression.value < 1 ||
            expression.value > visible.length
          )
            throw new Error('Spill-backed GPU SQL ORDER BY position is outside SELECT');
          column = visible[expression.value - 1];
        } else if (
          expression.type === 'Identifier' &&
          !('gpuSQLParameter' in expression) &&
          visible.includes(expression.name)
        ) {
          column = expression.name;
        } else {
          column = '__gpu_spill_order';
          while (reserved.has(column)) column += '_';
          reserved.add(column);
          working.push({expression, alias: column});
        }
        return {column, direction: direction === 'desc' ? 'descending' : 'ascending', nulls};
      }
    );
    /** Keep ORDER BY and pagination out of each row-local batch plan. */
    const local: SelectStatement = {
      ...statement,
      select: working,
      orderBy: undefined,
      limit: undefined,
      offset: undefined
    };
    /** The same composite ON and qualification rules apply on both execution backends. */
    const join = local.joins.length ? bindGPUSQLJoin(local, catalog) : undefined;
    /** Validate source references and skip unused Arrow payloads before upload. */
    const resolveSource = (reference: GPUSQLColumnReference) => {
      if (
        reference.qualifier &&
        reference.qualifier.toLowerCase() !==
          (statement.from.alias ?? statement.from.name).toLowerCase()
      )
        throw new Error('Unknown spill-backed GPU SQL qualifier: ' + reference.qualifier);
      if (!source.columnNames.includes(reference.name))
        throw new Error('Unknown spill-backed GPU SQL column: ' + reference.name);
      return reference.name;
    };
    /** The resident projection planner needs only referenced source fields. */
    const required = new Set<string>();
    if (!join) {
      for (const expression of [
        ...working.map(item => item.expression),
        ...(local.where ? [local.where] : [])
      ]) {
        visitGPUSQLColumns(expression, reference => required.add(resolveSource(reference)));
      }
    }
    /** Default to consuming all rows unless SQL provides an explicit bound. */
    const offset = statement.offset ?? 0;
    /** An omitted LIMIT consumes every remaining row. */
    const limit = statement.limit ?? Infinity;
    if (offset > 0x7fffffff || (statement.limit ?? 0) > 0x7fffffff)
      throw new Error('Spill-backed GPU SQL pagination must fit signed 32-bit row identities');

    /** Applies existing GPU expression and text-key lowering to one bounded host batch. */
    async function project(table: Table): Promise<Table> {
      /** Only this batch is uploaded. */
      const frame = new GPUDataFrame({
        ...makeGPUAnalyticsTableFromArrowTable(device, table, join ? {} : {columns: [...required]}),
        ownership: 'owned'
      });
      try {
        /** Joined payloads are already gathered, while ordinary sources retain their original names. */
        const resolve = join?.resolve ?? resolveSource;
        /** Compile ordinary SQL expression and WHERE passes against the bounded source. */
        const compiled = planGPUSQLExpandedSelect(
          sql,
          {...local, select: join?.projected ?? working},
          // Arrow discovers the packed schema at runtime, as required by the SQL binder.
          frame as unknown as GPUDataFrame,
          undefined,
          resolve,
          queryOptions,
          join?.hasSourceColumn ?? (name => source.columnNames.includes(name))
        ).compile(new GPUCommandGraph(device));
        try {
          /** Match the ordinary GPU query submission and selection readback contract. */
          const encoder = device.createCommandEncoder();
          compiled.encode(encoder);
          device.submit(encoder.finish());
          return await makeArrowTableFromGPUAnalyticsTable({
            table: compiled.table,
            validity: compiled.validity,
            rowIndices: compiled.rowIndices,
            selectedCounts: compiled.selectedCounts,
            // These dictionaries originate in the Arrow analytics adapter, which validates UTF-8 labels.
            dictionaries:
              compiled.dictionaries as ArrowTableFromGPUAnalyticsTableProps['dictionaries']
          });
        } finally {
          compiled.destroy();
        }
      } finally {
        frame.destroy();
      }
    }

    /** Routes matching and ordering through the existing external operators. */
    async function* execute({signal}: {signal?: AbortSignal} = {}): AsyncGenerator<Table> {
      signal?.throwIfAborted();
      if (!limit) return;
      /** Joined chunks already respect pair bounds. Additional slicing bounds projection. */
      const inputs = join ? gatherJoinedBatches(device, join, joinLimits, signal) : [source.table];
      /** Ordered plans retain projected batches on the host until the external merge. */
      const ordered: Table[] = [];
      /** Rows left to skip across all filtered chunks. */
      let skipped = offset;
      /** Rows left to publish across all filtered chunks. */
      let remaining = limit;
      for await (const table of inputs) {
        for (let start = 0; start < table.numRows; start += batchRows) {
          signal?.throwIfAborted();
          /** Apply WHERE before changing global page counters or building sort runs. */
          const batch = await project(table.slice(start, start + batchRows));
          signal?.throwIfAborted();
          if (!batch.numRows) continue;
          if (keys.length) {
            ordered.push(batch);
          } else {
            /** Consume the global page across batch and partition boundaries. */
            const first = Math.min(skipped, batch.numRows);
            skipped -= first;
            const count = Math.min(remaining, batch.numRows - first);
            if (count) yield batch.slice(first, first + count);
            remaining -= count;
            if (!remaining) return;
          }
        }
      }
      if (ordered.length) {
        /** Reuse projected Arrow buffers without copying their payloads into a single batch. */
        const table = new Table(
          ordered[0].schema,
          ordered.flatMap(batch => batch.batches)
        );
        for await (const batch of sortArrowTableWithGPU(device, table, {
          ...orderLimits,
          keys,
          offset,
          limit: Number.isFinite(limit) ? limit : table.numRows,
          signal
        }))
          yield batch.select(visible);
      }
    }
    // Prefer the specialized host boundary when a query plans an external operator.
    const stage = join ? 'external-join' : keys.length ? 'external-sort' : 'gpu-select';
    return Object.freeze({
      graphContribution: Object.freeze({supported: false, executeWith: 'execute', stage} as const),
      explain: () => [
        ...(join ? ['external-join' as const] : []),
        'gpu-select' as const,
        ...(keys.length ? ['external-sort' as const] : []),
        ...(offset || Number.isFinite(limit) ? ['page' as const] : [])
      ],
      execute
    });
  });
}

/** Gathers only the Arrow payloads referenced by the shared join binder. */
async function* gatherJoinedBatches(
  device: Device,
  join: JoinBinding,
  limits: ArrowGPUSQLSpillOptions['join'],
  signal?: AbortSignal
): AsyncGenerator<Table> {
  /** Source views retain the original row numbers while dropping unused payload columns. */
  const left = join.left.table.select([
    ...new Set(join.fields.filter(field => field.side === 'left').map(field => field.column))
  ]);
  /** Borrow only the referenced right payload columns. */
  const right = join.right.table.select([
    ...new Set(join.fields.filter(field => field.side === 'right').map(field => field.column))
  ]);
  for await (const pairs of joinArrowTablesWithGPU(device, join.left.table, join.right.table, {
    ...limits,
    keys: join.keys,
    type: join.type,
    signal
  })) {
    /** Arrow take preserves payload types and represents negative right identities as null. */
    const leftRows = left.numCols ? takeArrowTableRows(left, pairs.left) : undefined;
    /** A schema-only right side has no source rows to gather. */
    const rightRows =
      right.numCols && right.numRows ? takeArrowTableRows(right, pairs.right) : undefined;
    /** Preserve schema metadata for normalized text keys, including null-extended fields. */
    const fields = join.fields.map(({source, name, column, side}) => {
      /** The source field carries its Arrow type and metadata. */
      const field = source.table.schema.fields.find(candidate => candidate.name === column)!;
      return new Field(
        name,
        field.type,
        field.nullable || (side === 'right' && join.type === 'left'),
        field.metadata
      );
    });
    /** Taking a payload may return several Arrow batches, which can be aligned by Table. */
    const columns = Object.fromEntries(
      join.fields.map(({column, side, name}, index) => [
        name,
        (side === 'left' ? leftRows : rightRows)?.getChild(column) ??
          vectorFromArray(Array(pairs.left.length).fill(null), fields[index].type)
      ])
    );
    /** Literal-only queries still need one row per published pair. */
    const schema = new Schema(fields);
    yield fields.length
      ? new Table(schema, columns)
      : new Table(schema, [
          new RecordBatch(
            schema,
            makeData({type: new Struct([]), length: pairs.left.length, children: []})
          )
        ]);
  }
}
