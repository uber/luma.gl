// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraphOperation} from './gpu-operation-definition';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationInstance, GPUGraphOperationMetadata} from './gpu-operation';
import type {GPUGraphVector} from './gpu-graph-value';
import type {GPUSpMVRowStatistics, GPUSpMVStrategyId} from './gpu-spmv-strategy';

/** Backend-independent CSR sparse matrix resource assembled from logical program vectors. */
export class GPUGraphCSRMatrix {
  /** Logical identifier for the compressed sparse-row matrix. */
  readonly id: string;
  /** Number of matrix rows and results produced by a matrix-vector multiply. */
  readonly rows: number;
  /** Number of matrix columns and required elements in the input vector. */
  readonly columns: number;
  /** CSR row starts followed by the terminal offset. Requires `rows + 1` entries. */
  readonly rowOffsets: GPUGraphVector<'uint32'>;
  /** Zero-based column index for each nonzero value, in matching order. */
  readonly columnIndices: GPUGraphVector<'uint32'>;
  /** Nonzero float32 values in the same order as the column indices. */
  readonly values: GPUGraphVector<'float32'>;
  /** Optional row distribution statistics supplied to backend strategy selection. */
  readonly statistics?: GPUSpMVRowStatistics;
  /** Validates and captures the logical dimensions and aligned CSR vectors for a sparse matrix. */
  constructor(props: {
    /** Logical identifier for this compressed sparse-row matrix. */
    id: string;
    /** Number of rows represented by the CSR structure. */
    rows: number;
    /** Number of columns addressed by the nonzero entries. */
    columns: number;
    /** Row starts plus the final offset. Requires `rows + 1` entries. */
    rowOffsets: GPUGraphVector<'uint32'>;
    /** Column IDs aligned one-to-one with `values`. */
    columnIndices: GPUGraphVector<'uint32'>;
    /** Nonzero float32 entries aligned with `columnIndices`. */
    values: GPUGraphVector<'float32'>;
    /** Optional row statistics used to pick a backend strategy. */
    statistics?: GPUSpMVRowStatistics;
  }) {
    this.id = props.id;
    this.rows = props.rows;
    this.columns = props.columns;
    this.rowOffsets = props.rowOffsets;
    this.columnIndices = props.columnIndices;
    this.values = props.values;
    this.statistics = props.statistics;
    if (props.rowOffsets.length !== props.rows + 1)
      throw new Error(`${props.id} rowOffsets length must equal rows + 1`);
    if (props.columnIndices.length !== props.values.length)
      throw new Error(`${props.id} CSR index/value lengths must match`);
  }
}

/** Matrix, input, and destination for {@link gpuSparseMatVec}. */
export type GPUSparseMatVecProps = {
  id?: string;
  matrix: GPUGraphCSRMatrix;
  vector: GPUGraphVector<'float32'>;
  output: GPUGraphVector<'float32'>;
  /** Optional benchmark/debug hint, not portable semantics. */
  strategy?: GPUSpMVStrategyId;
};

/** Semantic `output = matrix * vector`. Strategy selection belongs to the backend compiler. */
export class GPUGraphSpMV implements GPUGraphOperationInstance {
  /** Logical reads of CSR arrays and input vector and the write of one result per matrix row. */
  get contract(): GPUGraphOperationContract {
    const {matrix, vector, output} = this.props;
    return {
      values: [
        ...[matrix.rowOffsets, matrix.columnIndices, matrix.values, vector].map(value => ({
          value,
          access: 'read' as const
        })),
        {value: output, access: 'write', shape: {length: matrix.rows}}
      ]
    };
  }
  /** Discriminator used to select the sparse matrix-vector lowering. */
  readonly type = 'spmv';
  /** ID of this sparse matrix-vector operation occurrence. */
  readonly id: string;
  /** Diagnostic workload describing rows, columns, and known nonzero count. */
  readonly metadata: GPUGraphOperationMetadata;
  /** @deprecated Use `graph.add(gpuSparseMatVec, props)` or `gpuSparseMatVec.bind(props)`. */
  constructor(
    /** Configured matrix, input vector, output vector, and strategy hint for this occurrence. */
    readonly props: GPUSparseMatVecProps
  ) {
    this.id = props.id ?? 'gpu-spmv';
    if (props.vector.length !== props.matrix.columns)
      throw new Error(`${this.id} vector length must equal matrix columns`);
    if (props.output.length !== props.matrix.rows)
      throw new Error(`${this.id} output length must equal matrix rows`);
    this.metadata = Object.freeze({
      workload: Object.freeze({
        rows: props.matrix.rows,
        columns: props.matrix.columns,
        ...(props.matrix.values.length === undefined ? {} : {nonZeros: props.matrix.values.length})
      })
    });
  }
}

/** Describe sparse matrix-vector multiplication over a CSR matrix. */
export const gpuSparseMatVec = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'spmv',
  /** Creates a semantic CSR matrix-vector product for the specified input and output vectors. */
  bind(props: GPUSparseMatVecProps): GPUGraphSpMV {
    return new GPUGraphSpMV(props);
  }
} as const satisfies GPUGraphOperation;
