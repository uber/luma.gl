// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuProj.

import {assert, Buffer} from '@luma.gl/core/api';
import {isGraphVectorView, type GPURowView} from '../gpu-geospatial/geospatial-utils';
import {getGPUVectorFormatInfo} from '../gpu-data/gpu-vector-format';
import {
  GPUGraphVectorView,
  type GPUCommandGraph,
  type GPUGraphDataView
} from '../gpu-core/gpu-command-graph';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {gpuCommand, type GPUCommandOperation} from '../gpu-core/gpu-command-operation';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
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

type ProjectedFormat = 'float32x2' | 'float32x4';

/** Project concrete GPU coordinate views with one compiled shader layout. */
export type GPUProjectCoordinatesContributionProps = {
  id: string;
  /** Determines the compiled layout and supplies default parameters. */
  program: CompiledProjection;
  /** Encoding parameter name for an optional compatible CompiledProjection. */
  programParameter?: string;
  input: GPURowView<ProjectionInputFormat>;
  /** Supply a destination with matching row and chunk topology, or use graph scratch. */
  output?: GPURowView<ProjectedFormat>;
  /** Optional source-aligned flags. Zero skips projection of that row. */
  inputValidity?: GPURowView<'uint32'>;
  /** Pass true to allocate output flags or supply a destination with matching topology. */
  validity?: true | GPURowView<'uint32'>;
  /** Pair nonempty chunks on devices with at least nine compute storage bindings. */
  groupChunks?: boolean;
};

/** Same row and chunk topology as the input, with format selected by the program's precision. */
export type GPUProjectCoordinatesResult<
  Format extends ProjectedFormat = ProjectedFormat,
  View extends 'data' | 'vector' = 'data' | 'vector'
> = {
  readonly output: View extends 'data' ? GPUGraphDataView<Format> : GPUGraphVectorView<Format>;
  readonly validity?: View extends 'data'
    ? GPUGraphDataView<'uint32'>
    : GPUGraphVectorView<'uint32'>;
};

function getProjectedFormat(program: CompiledProjection): ProjectedFormat {
  return program.precision === 'double-single' ? 'float32x4' : 'float32x2';
}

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
  const format = getProjectedFormat(program);
  const inputs = inputValidity === undefined ? [input] : [input, inputValidity];
  const outputs = validity === undefined ? [output] : [output, validity];
  // Projection writes distinct rows and masks without mutating its inputs.
  assert(new Set([...inputs, ...outputs]).size === inputs.length + outputs.length);
  return gpuCommand[gpuGraphOperationConfiguration]({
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
      projection.addWithEncodedParameters(graph);
      return [];
    }
  });
}

/** Project named coordinates or concrete views, preserving input row and chunk boundaries. */
export const gpuProjectCoordinates = {
  type: 'project-coordinates',
  [gpuGraphOperationConfiguration]: bindProjectCoordinates,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {
      id,
      program,
      programParameter,
      input,
      output,
      inputValidity,
      validity,
      groupChunks
    }: GPUProjectCoordinatesContributionProps
  ): GPUCommandGraphContribution<GPUProjectCoordinatesResult> {
    const projected =
      output ??
      allocateProjectionRows(
        graph,
        id + '-positions',
        input,
        getProjectedFormat(program),
        Buffer.STORAGE | Buffer.VERTEX | Buffer.COPY_SRC
      );
    const projectedValidity =
      validity === true
        ? allocateProjectionRows(
            graph,
            id + '-validity',
            input,
            'uint32',
            Buffer.STORAGE | Buffer.COPY_SRC
          )
        : validity;
    new GPUProjectionProgram({
      id,
      projection: program,
      positions: input,
      output: projected,
      inputValidity,
      validity: projectedValidity,
      groupChunks
    }).addWithEncodedParameters(graph, programParameter);
    return {result: {output: projected, validity: projectedValidity}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUProjectCoordinatesContributionProps>;

function allocateProjectionRows<Parameters, Format extends ProjectedFormat | 'uint32'>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  input: GPURowView<ProjectionInputFormat>,
  format: Format,
  usage: number
): GPURowView<Format> {
  if (!isGraphVectorView(input)) return createTransientView(graph, id, format, input.length, usage);
  const {components, byteLength} = getGPUVectorFormatInfo(format);
  return new GPUGraphVectorView({
    id,
    name: id,
    format,
    length: input.length,
    valueLength: input.length * components,
    stride: components,
    byteStride: byteLength,
    rowByteLength: byteLength,
    data: input.data.map((chunk, index) =>
      createTransientView(graph, id + '-' + index, format, chunk.length, usage)
    )
  });
}
