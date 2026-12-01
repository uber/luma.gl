// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {OperationHandler} from '../../operation/operation';
import {GPUDataEvaluator} from '../../operation/gpu-data-evaluator';
import {runCPUTransform} from './common';
import type {TypedArray} from '@luma.gl/core/api';

export const interleave: OperationHandler<GPUDataEvaluator[]> = ({inputs, output, target}) => {
  return runCPUTransform({
    func: (out: TypedArray, ...args: TypedArray[]) => {
      let index = 0;
      for (const arr of args) {
        out.set(arr, index);
        index += arr.length;
      }
    },
    inputs,
    output,
    outputBuffer: target
  });
};
