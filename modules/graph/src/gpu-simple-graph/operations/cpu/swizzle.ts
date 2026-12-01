// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {TypedArray} from '@luma.gl/core/api';
import {OperationHandler} from '../../operation/operation';
import {GPUDataEvaluator} from '../../operation/gpu-data-evaluator';
import {runCPUTransform} from './common';

export const swizzle: OperationHandler<{x: GPUDataEvaluator; columns: number[]}> = ({
  inputs,
  output,
  target
}) => {
  const {columns} = inputs;
  return runCPUTransform({
    func: (out: TypedArray, x: TypedArray) => {
      for (let index = 0; index < columns.length; index++) {
        out[index] = x[columns[index]];
      }
    },
    inputs: {x: inputs.x},
    output,
    outputBuffer: target
  });
};
