// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {composite, GPUGraph} from './gpu-graph';
import {gpuLoop} from './gpu-control-flow-operation';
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
  program.add([
    gpuScalarLiteral.bind({output: minusOne, value: -1}),
    gpuScalarLiteral.bind({output: tolerance, value: props.toleranceSquared}),
    gpuScalarLiteral.bind({output: zero, value: 0}),
    gpuScalarLiteral.bind({output: breakdown, value: 0}),
    gpuSparseMatVec.bind({id: `${id}-initial-spmv`, matrix, vector: solution, output: ax}),
    gpuMultiplyAdd.bind({
      id: `${id}-initial-residual`,
      input: ax,
      scale: minusOne,
      addend: rhs,
      output: residual
    }),
    gpuMultiplyAdd.bind({
      id: `${id}-initial-search`,
      input: ax,
      scale: minusOne,
      addend: rhs,
      output: search
    }),
    gpuDotProduct.bind({id: `${id}-rr0`, left: residual, right: residual, output: rr}),
    gpuScalarCompare.bind({
      id: `${id}-initial-active`,
      operation: 'greater-than',
      left: rr,
      right: tolerance,
      output: active
    })
  ]);
  const body = composite.bind(
    [
      gpuSparseMatVec.bind({id: `${id}-spmv`, matrix, vector: search, output: q}),
      gpuDotProduct.bind({id: `${id}-pq`, left: search, right: q, output: pq}),
      gpuScalarCompare.bind({
        id: `${id}-breakdown`,
        operation: 'less-than-or-equal',
        left: pq,
        right: zero,
        output: breakdown
      }),
      gpuScalarCompare.bind({
        id: `${id}-curvature-active`,
        operation: 'greater-than',
        left: pq,
        right: zero,
        output: active
      }),
      gpuScalarArithmetic.bind({
        id: `${id}-alpha`,
        operation: 'divide',
        left: rr,
        right: pq,
        output: alpha
      }),
      gpuMultiplyAdd.bind({
        id: `${id}-x-update`,
        input: search,
        scale: alpha,
        addend: solution,
        output: solution
      }),
      gpuScalarArithmetic.bind({
        id: `${id}-neg-alpha`,
        operation: 'multiply',
        left: alpha,
        right: minusOne,
        output: negAlpha
      }),
      gpuMultiplyAdd.bind({
        id: `${id}-r-update`,
        input: q,
        scale: negAlpha,
        addend: residual,
        output: residual
      }),
      gpuDotProduct.bind({
        id: `${id}-new-rr`,
        left: residual,
        right: residual,
        output: newRR
      }),
      gpuScalarArithmetic.bind({
        id: `${id}-beta`,
        operation: 'divide',
        left: newRR,
        right: rr,
        output: beta
      }),
      gpuMultiplyAdd.bind({
        id: `${id}-p-update`,
        input: search,
        scale: beta,
        addend: residual,
        output: search
      }),
      gpuScalarArithmetic.bind({
        id: `${id}-rr-copy`,
        operation: 'copy',
        left: newRR,
        output: rr
      }),
      gpuScalarCompare.bind({
        id: `${id}-active`,
        operation: 'greater-than',
        left: rr,
        right: tolerance,
        output: active
      })
    ],
    {id: `${id}-iteration`}
  );
  program.add(gpuLoop, {
    id: `${id}-loop`,
    body,
    predicate: {
      id: `${id}-continue`,
      source: 'gpu',
      value: active,
      expression: 'residualSquared > toleranceSquared'
    },
    maximumIterations: props.maxIterations,
    minimumIterations: 0
  });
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
