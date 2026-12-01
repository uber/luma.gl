// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {
  gpuCommand,
  type GPUCommandContext,
  type GPUCommandProps
} from '../gpu-core/gpu-command-operation';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {type GPUCommandGraph, type GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {GPUVolumeThreshold, type GPUVolumeThresholdProps} from './gpu-volume-threshold';
import {
  GPUVolumeClosing,
  GPUVolumeDilation,
  GPUVolumeErosion,
  GPUVolumeOpening,
  type GPUVolumeBinaryMorphologyProps,
  type GPUVolumeDilationProps,
  type GPUVolumeGrayscaleMorphologyProps,
  type GPUVolumeMorphologyBaseProps,
  type GPUVolumeMorphologyMode
} from './gpu-volume-morphology';
import {
  GPUVolumeConnectedComponents,
  type GPUVolumeConnectedComponentsProps
} from './gpu-volume-connected-components';
import {
  GPUVolumeRegionMeasurements,
  type GPUVolumeRegionMeasurementOutputs,
  type GPUVolumeRegionMeasurementsProps
} from './gpu-volume-region-measurements';
import type {GPUVolumeBufferChannel, GPUVolumeScalarFormat} from './types';
import {validateVolumeDimensions} from './volume-utils';

/** Named packed x-fastest voxel samples and optional observation flags. */
export type GPUVolumeChannelBinding = Omit<
  GPUVolumeBufferChannel,
  'id' | 'format' | 'values' | 'validity'
> & {
  values: string;
  validity?: string;
};

/** Classify volume samples using a literal or named packed float32 threshold. */
export type GPUVolumeThresholdOperationProps = Omit<
  GPUVolumeThresholdProps,
  'input' | 'output' | 'outputValidity' | 'threshold'
> & {
  input: GPUVolumeChannelBinding;
  threshold: number | readonly [number, number] | string;
  output: string;
  outputValidity?: string;
};

/** Classify concrete volume views and optionally provide a destination for each output. */
export type GPUVolumeThresholdContributionProps = Omit<
  GPUVolumeThresholdProps,
  'id' | 'output' | 'outputValidity'
> & {
  id: string;
  output?: GPUGraphDataView<'uint32'>;
  /** Pass true to allocate a validity view, or supply a borrowed view. */
  outputValidity?: GPUGraphDataView<'uint32'> | true;
};

/** Borrowed threshold mask and optional validity from a command graph contribution. */
export type GPUVolumeThresholdResult = {
  readonly output: GPUGraphDataView<'uint32'>;
  readonly outputValidity?: GPUGraphDataView<'uint32'>;
};

/** Produce a classification mask and optionally preserve observation validity. */
export const gpuVolumeThreshold = {
  type: 'volume-threshold',
  [gpuGraphOperationConfiguration]({
    input,
    output,
    outputValidity,
    threshold,
    ...options
  }: GPUVolumeThresholdOperationProps) {
    const id = options.id ?? output + '-volume-threshold';
    const voxelCount = validateVolumeDimensions(options, id);
    const channel = {...input};
    const cutoff = typeof threshold === 'object' ? ([...threshold] as const) : threshold;
    return bindVolumeOperation(
      id,
      [
        [channel.values, 'scalar'],
        [channel.validity, 'uint32'],
        [typeof cutoff === 'string' ? cutoff : undefined, 'float32']
      ],
      [
        [output, 'uint32', voxelCount],
        [outputValidity, 'uint32', voxelCount]
      ],
      context =>
        bindVolumeThresholdCommands({
          ...options,
          id,
          input: resolveChannel(context, channel),
          threshold: typeof cutoff === 'string' ? resolveView<'float32'>(context, cutoff) : cutoff,
          output: resolveView<'uint32'>(context, output),
          outputValidity:
            outputValidity === undefined
              ? undefined
              : resolveView<'uint32'>(context, outputValidity)
        })
    );
  },
  commands: bindVolumeThresholdCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUVolumeThresholdContributionProps
  ): GPUCommandGraphContribution<GPUVolumeThresholdResult> {
    const length = validateVolumeDimensions(props, props.id);
    const output = props.output ?? createTransientView(graph, props.id + '-mask', 'uint32', length);
    const outputValidity =
      props.outputValidity === true
        ? createTransientView(graph, props.id + '-validity', 'uint32', length)
        : props.outputValidity;
    graph.add(bindVolumeThresholdCommands({...props, output, outputValidity}));
    return {result: {output, outputValidity}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUVolumeThresholdContributionProps> & {
    commands: typeof bindVolumeThresholdCommands;
  };

/** Bind caller-owned threshold destinations for nested command producers. */
function bindVolumeThresholdCommands(
  props: GPUVolumeThresholdProps
): Pick<GPUVolumeThreshold, 'getCommandNodes'> {
  return new GPUVolumeThreshold(props);
}

/** Dilation, erosion, opening or closing over one dense volume. */
export type GPUVolumeMorphologyOperationProps = Omit<
  GPUVolumeMorphologyBaseProps,
  'outputValidity'
> & {
  input: GPUVolumeChannelBinding;
  output: string;
  outputValidity: string;
  operation: 'dilate' | 'erode' | 'open' | 'close';
  /** Defaults to grayscale. Binary morphology consumes and produces uint32 masks. */
  mode?: GPUVolumeMorphologyMode;
};

/** Concrete morphology inputs, with optional borrowed value and validity destinations. */
export type GPUVolumeMorphologyContributionProps = {
  id: string;
  operation: GPUVolumeMorphologyOperationProps['operation'];
  outputValidity?: GPUGraphDataView<'uint32'>;
} & (
  | (Omit<GPUVolumeBinaryMorphologyProps, 'id' | 'output' | 'outputValidity'> & {
      output?: GPUGraphDataView<'uint32'>;
    })
  | (Omit<GPUVolumeGrayscaleMorphologyProps, 'id' | 'output' | 'outputValidity'> & {
      output?: GPUGraphDataView<'float32'>;
    })
);

/** Binary or grayscale morphology values and their observation flags. */
export type GPUVolumeMorphologyResult<Format extends 'uint32' | 'float32' = 'uint32' | 'float32'> =
  {
    readonly output: GPUGraphDataView<Format>;
    readonly outputValidity: GPUGraphDataView<'uint32'>;
  };

const MORPHOLOGY = {
  dilate: GPUVolumeDilation,
  erode: GPUVolumeErosion,
  open: GPUVolumeOpening,
  close: GPUVolumeClosing
};

/** Apply binary or grayscale morphology and publish separate observation flags. */
export const gpuVolumeMorphology = {
  type: 'volume-morphology',
  [gpuGraphOperationConfiguration]({
    input,
    output,
    outputValidity,
    operation,
    mode = 'grayscale',
    ...options
  }: GPUVolumeMorphologyOperationProps) {
    const id = options.id ?? output + '-volume-morphology';
    const voxelCount = validateVolumeDimensions(options, id);
    const channel = {...input};
    return bindVolumeOperation(
      id,
      [
        [channel.values, mode === 'binary' ? 'uint32' : 'scalar'],
        [channel.validity, 'uint32']
      ],
      [
        [output, mode === 'binary' ? 'uint32' : 'float32', voxelCount],
        [outputValidity, 'uint32', voxelCount]
      ],
      context => {
        const shared = {
          ...options,
          id,
          outputValidity: resolveView<'uint32'>(context, outputValidity)
        };
        const props: GPUVolumeDilationProps =
          mode === 'binary'
            ? {
                ...shared,
                mode,
                input: resolveChannel<'uint32'>(context, channel),
                output: resolveView<'uint32'>(context, output)
              }
            : {
                ...shared,
                mode,
                input: resolveChannel(context, channel),
                output: resolveView<'float32'>(context, output)
              };
        return bindVolumeMorphologyCommands({...props, operation});
      }
    );
  },
  commands: bindVolumeMorphologyCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {operation, ...props}: GPUVolumeMorphologyContributionProps
  ): GPUCommandGraphContribution<GPUVolumeMorphologyResult> {
    const length = validateVolumeDimensions(props, props.id);
    const outputValidity =
      props.outputValidity ?? createTransientView(graph, props.id + '-validity', 'uint32', length);
    const concrete: GPUVolumeDilationProps =
      props.mode === 'binary'
        ? {
            ...props,
            output:
              props.output ?? createTransientView(graph, props.id + '-mask', 'uint32', length),
            outputValidity
          }
        : {
            ...props,
            output:
              props.output ?? createTransientView(graph, props.id + '-values', 'float32', length),
            outputValidity
          };
    graph.add(bindVolumeMorphologyCommands({...concrete, operation}));
    return {result: {output: concrete.output, outputValidity}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUVolumeMorphologyContributionProps> & {
    commands: typeof bindVolumeMorphologyCommands;
  };

/** Bind an explicit morphology destination for use inside a nested command producer. */
function bindVolumeMorphologyCommands({
  operation,
  ...props
}: GPUVolumeDilationProps & {
  operation: GPUVolumeMorphologyOperationProps['operation'];
}): Pick<GPUVolumeDilation, 'getCommandNodes'> {
  const Morphology = MORPHOLOGY[operation];
  return new Morphology(props);
}

/** Name the foreground mask, sparse labels, and GPU convergence results. */
export type GPUVolumeConnectedComponentsOperationProps = Omit<
  GPUVolumeConnectedComponentsProps,
  'input' | 'output' | 'outputValidity' | 'converged' | 'iterationCount'
> & {
  input: GPUVolumeChannelBinding;
  output: string;
  outputValidity: string;
  converged: string;
  iterationCount?: string;
};

/** Concrete foreground channel, with optional borrowed segmentation destinations. */
export type GPUVolumeConnectedComponentsContributionProps = Omit<
  GPUVolumeConnectedComponentsProps,
  'id' | 'output' | 'outputValidity' | 'converged' | 'iterationCount'
> & {
  id: string;
  output?: GPUGraphDataView<'uint32'>;
  outputValidity?: GPUGraphDataView<'uint32'>;
  converged?: GPUGraphDataView<'uint32'>;
  /** Pass true to allocate an iteration counter, or supply a borrowed view. */
  iterationCount?: GPUGraphDataView<'uint32'> | true;
};

/** Sparse labels, observation validity, and stabilization diagnostics. */
export type GPUVolumeConnectedComponentsResult = {
  readonly output: GPUGraphDataView<'uint32'>;
  readonly outputValidity: GPUGraphDataView<'uint32'>;
  readonly converged: GPUGraphDataView<'uint32'>;
  readonly iterationCount?: GPUGraphDataView<'uint32'>;
};

/** Label connected voxels with sparse one-based roots and fail-closed validity. */
export const gpuVolumeConnectedComponents = {
  type: 'volume-connected-components',
  [gpuGraphOperationConfiguration]({
    input,
    output,
    outputValidity,
    converged,
    iterationCount,
    ...options
  }: GPUVolumeConnectedComponentsOperationProps) {
    const id = options.id ?? output + '-volume-connected-components';
    const voxelCount = validateVolumeDimensions(options, id);
    const channel = {...input};
    return bindVolumeOperation(
      id,
      [
        [channel.values, 'uint32'],
        [channel.validity, 'uint32']
      ],
      [
        [output, 'uint32', voxelCount],
        [outputValidity, 'uint32', voxelCount],
        [converged, 'uint32', 1],
        [iterationCount, 'uint32', 1]
      ],
      context => {
        new GPUVolumeConnectedComponents({
          ...options,
          id,
          input: resolveChannel<'uint32'>(context, channel),
          output: resolveView<'uint32'>(context, output),
          outputValidity: resolveView<'uint32'>(context, outputValidity),
          converged: resolveView<'uint32'>(context, converged),
          iterationCount:
            iterationCount === undefined
              ? undefined
              : resolveView<'uint32'>(context, iterationCount)
        }).addToGraph(context.graph);
        return [];
      }
    );
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUVolumeConnectedComponentsContributionProps
  ): GPUCommandGraphContribution<GPUVolumeConnectedComponentsResult> {
    const length = validateVolumeDimensions(props, props.id);
    const output =
      props.output ?? createTransientView(graph, props.id + '-labels', 'uint32', length);
    const outputValidity =
      props.outputValidity ?? createTransientView(graph, props.id + '-validity', 'uint32', length);
    const converged =
      props.converged ?? createTransientView(graph, props.id + '-converged', 'uint32', 1);
    const iterationCount =
      props.iterationCount === true
        ? createTransientView(graph, props.id + '-iteration-count', 'uint32', 1)
        : props.iterationCount;
    new GPUVolumeConnectedComponents({
      ...props,
      output,
      outputValidity,
      converged,
      iterationCount
    }).addToGraph(graph);
    return {result: {output, outputValidity, converged, iterationCount}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUVolumeConnectedComponentsContributionProps>;

/** Measure populations and index-space bounds for named one-based labels. */
export type GPUVolumeRegionMeasurementsOperationProps = Omit<
  GPUVolumeRegionMeasurementsProps,
  'labels' | 'labelValidity' | 'output' | 'overflow'
> & {
  labels: string;
  labelValidity?: string;
  /** Defaults to the voxel count so sparse connected-component roots fit. */
  capacity?: number;
  output: {voxelCounts: string; minimumCoordinates: string; maximumCoordinates: string};
  overflow: string;
};

/** Concrete labels with optional borrowed destinations for measurements and overflow. */
export type GPUVolumeRegionMeasurementsContributionProps = Omit<
  GPUVolumeRegionMeasurementsProps,
  'id' | 'output' | 'overflow'
> & {
  id: string;
  /** Defaults to the supplied output length or the voxel count. */
  capacity?: number;
  output?: GPUVolumeRegionMeasurementOutputs;
  overflow?: GPUGraphDataView<'uint32'>;
};

/** Counts and bounds indexed by sparse label, plus the overflow flag. */
export type GPUVolumeRegionMeasurementsResult = {
  readonly output: Readonly<GPUVolumeRegionMeasurementOutputs>;
  readonly overflow: GPUGraphDataView<'uint32'>;
};

/** Produce populations, bounds, and capacity overflow without reading labels back. */
export const gpuVolumeRegionMeasurements = {
  type: 'volume-region-measurements',
  [gpuGraphOperationConfiguration]({
    labels,
    labelValidity,
    capacity,
    output,
    overflow,
    ...options
  }: GPUVolumeRegionMeasurementsOperationProps) {
    const {voxelCounts, minimumCoordinates, maximumCoordinates} = output;
    const id = options.id ?? voxelCounts + '-volume-region-measurements';
    const length = capacity ?? validateVolumeDimensions(options, id);
    return bindVolumeOperation(
      id,
      [
        [labels, 'uint32'],
        [labelValidity, 'uint32']
      ],
      [
        [voxelCounts, 'uint32', length],
        [minimumCoordinates, 'uint32x3', length],
        [maximumCoordinates, 'uint32x3', length],
        [overflow, 'uint32', 1]
      ],
      context => {
        new GPUVolumeRegionMeasurements({
          ...options,
          id,
          labels: resolveView<'uint32'>(context, labels),
          labelValidity:
            labelValidity === undefined ? undefined : resolveView<'uint32'>(context, labelValidity),
          output: {
            voxelCounts: resolveView<'uint32'>(context, voxelCounts),
            minimumCoordinates: resolveView<'uint32x3'>(context, minimumCoordinates),
            maximumCoordinates: resolveView<'uint32x3'>(context, maximumCoordinates)
          },
          overflow: resolveView<'uint32'>(context, overflow)
        }).addToGraph(context.graph);
        return [];
      }
    );
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {capacity, ...props}: GPUVolumeRegionMeasurementsContributionProps
  ): GPUCommandGraphContribution<GPUVolumeRegionMeasurementsResult> {
    const length =
      capacity ?? props.output?.voxelCounts.length ?? validateVolumeDimensions(props, props.id);
    // A borrowed destination determines the capacity; any explicit capacity must match.
    assert(!props.output || props.output.voxelCounts.length === length);
    const output = props.output ?? {
      voxelCounts: createTransientView(graph, props.id + '-counts', 'uint32', length),
      minimumCoordinates: createTransientView(graph, props.id + '-minimum', 'uint32x3', length),
      maximumCoordinates: createTransientView(graph, props.id + '-maximum', 'uint32x3', length)
    };
    const overflow =
      props.overflow ?? createTransientView(graph, props.id + '-overflow', 'uint32', 1);
    new GPUVolumeRegionMeasurements({...props, output, overflow}).addToGraph(graph);
    return {result: {output, overflow}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUVolumeRegionMeasurementsContributionProps>;

type VolumeVectorFormat = GPUVolumeScalarFormat | 'uint32x3';

function bindVolumeOperation(
  id: string,
  inputs: readonly (readonly [
    name: string | undefined,
    format: GPUVolumeScalarFormat | 'scalar'
  ])[],
  outputs: readonly (readonly [
    name: string | undefined,
    format: VolumeVectorFormat,
    length: number
  ])[],
  createNodes: GPUCommandProps['createNodes']
) {
  const reads = inputs.flatMap(([name, format]) =>
    name === undefined ? [] : [[name, format] as const]
  );
  const writes = outputs.flatMap(([name, format, length]) =>
    name === undefined ? [] : [[name, format, length] as const]
  );
  const inputNames = new Set(reads.map(([name]) => name));
  const outputNames = new Set(writes.map(([name]) => name));
  // The volume kernels write disjoint outputs and do not mutate their inputs.
  assert(
    outputNames.size === writes.length && [...outputNames].every(name => !inputNames.has(name))
  );
  return gpuCommand[gpuGraphOperationConfiguration]({
    id,
    ports: Object.fromEntries([...inputNames, ...outputNames].map(name => [name, name])),
    contract: {
      values: [
        ...[...inputNames].map(value => ({value, access: 'read' as const})),
        ...writes.map(([name, , length]) => ({
          value: name,
          access: 'write' as const,
          shape: {length}
        }))
      ],
      outputs: ({getValue}) => {
        for (const [name, format] of reads) {
          const descriptor = getValue(name);
          // The existing kernels load only packed 32-bit scalar samples.
          assert(
            descriptor.type === 'vector' &&
              (format === 'scalar'
                ? descriptor.format === 'float32' ||
                  descriptor.format === 'uint32' ||
                  descriptor.format === 'sint32'
                : descriptor.format === format)
          );
        }
        return Object.fromEntries(
          writes.map(([name, format, length]) => [name, {type: 'vector', format, length}])
        );
      }
    },
    createNodes
  });
}

function resolveView<Format extends VolumeVectorFormat>(context: GPUCommandContext, name: string) {
  const vector = context.resolveVector<Format>(name);
  // Each dense grid and each measurement destination uses one packed storage view.
  assert(vector.data.length === 1);
  return vector.data[0];
}

function resolveChannel<Format extends GPUVolumeScalarFormat = GPUVolumeScalarFormat>(
  context: GPUCommandContext,
  {values, validity, ...calibration}: GPUVolumeChannelBinding
): GPUVolumeBufferChannel<Format> {
  const view = resolveView<Format>(context, values);
  // The format is read from the same view; TypeScript cannot distribute a generic object over it.
  return {
    ...calibration,
    id: values,
    format: view.format,
    values: view,
    validity: validity === undefined ? undefined : resolveView<'uint32'>(context, validity)
  } as GPUVolumeBufferChannel<Format>;
}
