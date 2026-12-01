// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUGraph} from './gpu-graph';
import {gpuScalarLiteral} from './gpu-semantic-state-operation';
import {gpuScalarArithmetic, gpuScalarCompare} from './gpu-semantic-scalar-operation';
import {gpuDotProduct, gpuMultiplyAdd} from './gpu-semantic-vector-operation';
import {GPUGraphCSRMatrix, gpuSparseMatVec} from './gpu-semantic-spmv';
import type {GPUSpMVRowStatistics} from './gpu-spmv-strategy';

/** Builds a complete backend-independent convergence-controlled conjugate-gradient program. */
export function createGPUConjugateGradientGraph(props: {
  id?: string;
  size: number;
  nonZeros: number;
  maxIterations: number;
  toleranceSquared: number;
  statistics?: GPUSpMVRowStatistics;
}) {
  const id = props.id ?? 'gpu-conjugate-gradient';
  if (!Number.isSafeInteger(props.size) || props.size < 1)
    throw new Error(`${id} size must be positive`);
  if (!Number.isSafeInteger(props.nonZeros) || props.nonZeros < 0)
    throw new Error(`${id} nonZeros must be non-negative`);
  if (!Number.isSafeInteger(props.maxIterations) || props.maxIterations < 1)
    throw new Error(`${id} maxIterations must be positive`);
  if (!Number.isFinite(props.toleranceSquared) || !(props.toleranceSquared > 0))
    throw new Error(`${id} toleranceSquared must be positive`);
  const n = props.size,
    program = new GPUGraph({id});
  const rowOffsets = program.compiler.vector(`${id}-row-offsets`, 'uint32', n + 1, {
      external: true
    }),
    columnIndices = program.compiler.vector(`${id}-column-indices`, 'uint32', props.nonZeros, {
      external: true
    }),
    values = program.compiler.vector(`${id}-values`, 'float32', props.nonZeros, {external: true}),
    rhs = program.compiler.vector(`${id}-rhs`, 'float32', n, {external: true}),
    solution = program.compiler.vector(`${id}-x`, 'float32', n, {external: true});
  const matrix = new GPUGraphCSRMatrix({
    id: `${id}-matrix`,
    rows: n,
    columns: n,
    rowOffsets,
    columnIndices,
    values,
    statistics: props.statistics
  });
  const ax = program.compiler.vector(`${id}-ax`, 'float32', n),
    residual = program.compiler.vector(`${id}-r`, 'float32', n),
    search = program.compiler.vector(`${id}-p`, 'float32', n),
    q = program.compiler.vector(`${id}-q`, 'float32', n);
  const rr = program.compiler.scalar(`${id}-rr`, 'float32'),
    pq = program.compiler.scalar(`${id}-pq`, 'float32'),
    alpha = program.compiler.scalar(`${id}-alpha`, 'float32'),
    newRR = program.compiler.scalar(`${id}-new-rr`, 'float32'),
    beta = program.compiler.scalar(`${id}-beta`, 'float32'),
    negAlpha = program.compiler.scalar(`${id}-neg-alpha`, 'float32'),
    minusOne = program.compiler.scalar(`${id}-minus-one`, 'float32'),
    tolerance = program.compiler.scalar(`${id}-tolerance-squared`, 'float32'),
    active = program.compiler.scalar(`${id}-active`, 'uint32'),
    zero = program.compiler.scalar(`${id}-zero`, 'float32'),
    breakdown = program.compiler.scalar(`${id}-breakdown`, 'uint32');
  program
    .add(gpuScalarLiteral, {output: minusOne, value: -1})
    .add(gpuScalarLiteral, {output: tolerance, value: props.toleranceSquared})
    .add(gpuScalarLiteral, {output: zero, value: 0})
    .add(gpuScalarLiteral, {output: breakdown, value: 0})
    .add(gpuSparseMatVec, {id: `${id}-initial-spmv`, matrix, vector: solution, output: ax})
    .add(gpuMultiplyAdd, {
      id: `${id}-initial-residual`,
      input: ax,
      scale: minusOne,
      addend: rhs,
      output: residual
    })
    .add(gpuMultiplyAdd, {
      id: `${id}-initial-search`,
      input: ax,
      scale: minusOne,
      addend: rhs,
      output: search
    })
    .add(gpuDotProduct, {id: `${id}-rr0`, left: residual, right: residual, output: rr})
    .add(gpuScalarCompare, {
      id: `${id}-initial-active`,
      operation: 'greater-than',
      left: rr,
      right: tolerance,
      output: active
    });
  const body = program
    .createScope({id: `${id}-iteration`})
    .add(gpuSparseMatVec, {id: `${id}-spmv`, matrix, vector: search, output: q})
    .add(gpuDotProduct, {id: `${id}-pq`, left: search, right: q, output: pq})
    .add(gpuScalarCompare, {
      id: `${id}-breakdown`,
      operation: 'less-than-or-equal',
      left: pq,
      right: zero,
      output: breakdown
    })
    .add(gpuScalarCompare, {
      id: `${id}-curvature-active`,
      operation: 'greater-than',
      left: pq,
      right: zero,
      output: active
    })
    .add(gpuScalarArithmetic, {
      id: `${id}-alpha`,
      operation: 'divide',
      left: rr,
      right: pq,
      output: alpha
    })
    .add(gpuMultiplyAdd, {
      id: `${id}-x-update`,
      input: search,
      scale: alpha,
      addend: solution,
      output: solution
    })
    .add(gpuScalarArithmetic, {
      id: `${id}-neg-alpha`,
      operation: 'multiply',
      left: alpha,
      right: minusOne,
      output: negAlpha
    })
    .add(gpuMultiplyAdd, {
      id: `${id}-r-update`,
      input: q,
      scale: negAlpha,
      addend: residual,
      output: residual
    })
    .add(gpuDotProduct, {
      id: `${id}-new-rr`,
      left: residual,
      right: residual,
      output: newRR
    })
    .add(gpuScalarArithmetic, {
      id: `${id}-beta`,
      operation: 'divide',
      left: newRR,
      right: rr,
      output: beta
    })
    .add(gpuMultiplyAdd, {
      id: `${id}-p-update`,
      input: search,
      scale: beta,
      addend: residual,
      output: search
    })
    .add(gpuScalarArithmetic, {
      id: `${id}-rr-copy`,
      operation: 'copy',
      left: newRR,
      output: rr
    })
    .add(gpuScalarCompare, {
      id: `${id}-active`,
      operation: 'greater-than',
      left: rr,
      right: tolerance,
      output: active
    });
  program.loop(
    {
      id: `${id}-loop`,
      predicate: {
        id: `${id}-continue`,
        source: 'gpu',
        value: active,
        expression: 'residualSquared > toleranceSquared'
      },
      maximumIterations: props.maxIterations,
      minimumIterations: 0
    },
    body
  );
  return {
    program,
    matrix,
    rowOffsets,
    columnIndices,
    values,
    rhs,
    solution,
    residualSquared: rr,
    breakdown
  };
}
