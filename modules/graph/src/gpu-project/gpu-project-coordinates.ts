// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuProj.

import {assert} from '@luma.gl/core';
import {GPUCommandOperation} from '../gpu-core/gpu-command-operation';
import type {GPUGraphOperation} from '../gpu-core/gpu-operation-definition';
import {CPUProjectionOperation, type CPUProjectionOperationProps} from './cpu-projection-operation';
import {GPUProjectionProgram} from './gpu-projection-program';
import type {CompiledProjection, ProjectionInputFormat} from './projection-program';

/** Logical coordinate ports and an explicit choice of prepared GPU program or CPU provider. */
export type GPUProjectCoordinatesProps =
  | {
      input: string;
      output: string;
      program: CompiledProjection;
      /** Optional uint32 mask. Zero marks an invalid input row. */
      inputValidity?: string;
      /** Optional produced uint32 mask. Zero marks an invalid projected row. */
      validity?: string;
    }
  | CPUProjectionOperationProps;

function bindProjectCoordinates(props: CPUProjectionOperationProps): CPUProjectionOperation;
function bindProjectCoordinates(
  props: GPUProjectCoordinatesProps
): GPUCommandOperation | CPUProjectionOperation;
function bindProjectCoordinates(
  props: GPUProjectCoordinatesProps
): GPUCommandOperation | CPUProjectionOperation {
  if (!('program' in props)) return new CPUProjectionOperation(props);
  const {input, output, program, inputValidity, validity} = props;
  const id = output + '-project-coordinates';
  const format = program.precision === 'double-single' ? 'float32x4' : 'float32x2';
  const inputs = inputValidity === undefined ? [input] : [input, inputValidity];
  const outputs = validity === undefined ? [output] : [output, validity];
  // Projection writes distinct rows and masks without mutating its inputs.
  assert(new Set([...inputs, ...outputs]).size === inputs.length + outputs.length);
  return new GPUCommandOperation({
    id,
    ports: {
      input,
      output,
      ...(inputValidity === undefined ? {} : {inputValidity}),
      ...(validity === undefined ? {} : {validity})
    },
    contract: {
      values: [
        ...inputs.map(value => ({value, access: 'read' as const})),
        ...outputs.map(value => ({value, access: 'write' as const, shape: {like: input}}))
      ],
      outputs: ({getValue}) => {
        const source = getValue(input);
        assert(source.type === 'vector' && source.format === program.inputFormat);
        if (inputValidity !== undefined) {
          const mask = getValue(inputValidity);
          assert(mask.type === 'vector' && mask.format === 'uint32');
        }
        return {
          [output]: {type: 'vector', format},
          ...(validity === undefined
            ? {}
            : {[validity]: {type: 'vector', format: 'uint32' as const}})
        };
      }
    },
    createNodes: ({graph, resolveVector}) => {
      const projection = new GPUProjectionProgram({
        id,
        projection: program,
        positions: resolveVector<ProjectionInputFormat>('input'),
        output: resolveVector<typeof format>('output'),
        inputValidity:
          inputValidity === undefined ? undefined : resolveVector<'uint32'>('inputValidity'),
        validity: validity === undefined ? undefined : resolveVector<'uint32'>('validity')
      });
      projection.addImmutableToGraph(graph);
      return [];
    }
  });
}

/** Project named coordinates, preserving input row and chunk boundaries. */
export const gpuProjectCoordinates = {
  type: 'project-coordinates',
  bind: bindProjectCoordinates
} as const satisfies GPUGraphOperation;
