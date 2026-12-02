// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import {
  gpuCommand,
  type GPUCommandContext,
  type GPUCommandProps
} from '../gpu-core/gpu-command-operation';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import type {GPUGraphOperationContractContext} from '../gpu-core/gpu-operation-contract';
import type {GPUGraphValueDescriptor} from '../gpu-core/gpu-graph-value';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {GPURasterBandMath, type GPURasterBandMathProps} from './gpu-raster-band-math';
import {GPURasterHistogram, type GPURasterHistogramProps} from './gpu-raster-histogram';
import {
  GPURasterOtsuThreshold,
  type GPURasterOtsuThresholdProps,
  GPURasterThreshold,
  type GPURasterThresholdProps
} from './gpu-raster-threshold';
import type {GPURasterBufferBand, GPURasterScalarFormat} from './types';

/** Named packed raster samples and optional validity, with raw nodata and calibration. */
export type GPURasterBandBinding = {
  values: string;
  validity?: string;
  noDataValue?: number;
  scale?: number;
  offset?: number;
};

/** Pointwise band math over named rasters. Each band and output has width × height rows. */
export type GPURasterBandMathOperationProps = Omit<
  GPURasterBandMathProps,
  'left' | 'right' | 'output' | 'outputValidity'
> & {
  left: GPURasterBandBinding;
  right: GPURasterBandBinding;
  output: string;
  outputValidity: string;
};

/** Concrete band math with optional caller-owned destinations for values and validity. */
export type GPURasterBandMathContributionProps = Omit<
  GPURasterBandMathProps,
  'id' | 'output' | 'outputValidity'
> & {
  id: string;
  output?: GPUGraphDataView<'float32'>;
  outputValidity?: GPUGraphDataView<'uint32'>;
};

/** Calibrated values and observation flags in raster row order. */
export type GPURasterBandMathResult = {
  readonly output: GPUGraphDataView<'float32'>;
  readonly outputValidity: GPUGraphDataView<'uint32'>;
};

/** Produce calibrated values and their mask with the existing buffer-backed raster kernel. */
export const gpuRasterBandMath = {
  type: 'raster-band-math',
  [gpuGraphOperationConfiguration]({
    left,
    right,
    output,
    outputValidity,
    ...props
  }: GPURasterBandMathOperationProps) {
    const id = props.id ?? output + '-raster-band-math';
    // Both products must have distinct names before constructing the output map.
    assert(output !== outputValidity);
    const leftBand = {...left};
    const rightBand = {...right};
    const length = props.width * props.height;
    return bindRasterOperation(
      id,
      [leftBand, rightBand],
      {},
      {[output]: {format: 'float32', length}, [outputValidity]: {format: 'uint32', length}},
      context =>
        bindBandMathCommands({
          ...props,
          id,
          left: resolveBand(context, leftBand),
          right: resolveBand(context, rightBand),
          output: resolvePackedView<'float32'>(context, output),
          outputValidity: resolvePackedView<'uint32'>(context, outputValidity)
        })
    );
  },
  commands: bindBandMathCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterBandMathContributionProps
  ): GPUCommandGraphContribution<GPURasterBandMathResult> {
    const length = props.width * props.height;
    const output =
      props.output ?? createTransientView(graph, props.id + '-values', 'float32', length);
    const outputValidity =
      props.outputValidity ?? createTransientView(graph, props.id + '-validity', 'uint32', length);
    graph.add(bindBandMathCommands({...props, output, outputValidity}));
    return {result: {output, outputValidity}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterBandMathContributionProps> & {
    commands: typeof bindBandMathCommands;
  };

/** Bind band math with explicit destinations for nested command producers. */
function bindBandMathCommands(
  props: GPURasterBandMathProps
): Pick<GPURasterBandMath, 'getCommandNodes'> {
  return new GPURasterBandMath(props);
}

/** Classify a named raster band against a literal or a named packed float32 threshold vector. */
export type GPURasterThresholdOperationProps = Omit<
  GPURasterThresholdProps,
  'input' | 'output' | 'outputValidity' | 'threshold'
> & {
  input: GPURasterBandBinding;
  output: string;
  outputValidity?: string;
  threshold: number | readonly [number, number] | string;
};

/** Concrete raster classification with optional caller-owned destinations. */
export type GPURasterThresholdContributionProps = Omit<
  GPURasterThresholdProps,
  'id' | 'output' | 'outputValidity'
> & {
  id: string;
  output?: GPUGraphDataView<'uint32'>;
  /** Request graph-owned observation flags or supply a destination for them. */
  outputValidity?: true | GPUGraphDataView<'uint32'>;
};

/** Classified pixels and optional observation flags. */
export type GPURasterThresholdResult = {
  readonly output: GPUGraphDataView<'uint32'>;
  readonly outputValidity?: GPUGraphDataView<'uint32'>;
};

/** Produce a mask while applying the source band’s validity, nodata and calibration rules. */
export const gpuRasterThreshold = {
  type: 'raster-threshold',
  [gpuGraphOperationConfiguration]({
    input,
    output,
    outputValidity,
    threshold,
    ...props
  }: GPURasterThresholdOperationProps) {
    const id = props.id ?? output + '-raster-threshold';
    const inputBand = {...input};
    const length = props.width * props.height;
    // Classification and observation flags are separate outputs.
    assert(outputValidity !== output);
    return bindRasterOperation(
      id,
      [inputBand],
      typeof threshold === 'string' ? {[threshold]: 'float32'} : {},
      {
        [output]: {format: 'uint32', length},
        ...(outputValidity === undefined ? {} : {[outputValidity]: {format: 'uint32', length}})
      },
      context =>
        bindThresholdCommands({
          ...props,
          id,
          input: resolveBand(context, inputBand),
          output: resolvePackedView<'uint32'>(context, output),
          outputValidity:
            outputValidity === undefined
              ? undefined
              : resolvePackedView<'uint32'>(context, outputValidity),
          threshold:
            typeof threshold === 'string'
              ? resolvePackedView<'float32'>(context, threshold)
              : threshold
        })
    );
  },
  commands: bindThresholdCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterThresholdContributionProps
  ): GPUCommandGraphContribution<GPURasterThresholdResult> {
    const length = props.width * props.height;
    const output = props.output ?? createTransientView(graph, props.id + '-mask', 'uint32', length);
    const outputValidity =
      props.outputValidity === true
        ? createTransientView(graph, props.id + '-observed', 'uint32', length)
        : props.outputValidity;
    graph.add(bindThresholdCommands({...props, output, outputValidity}));
    return {result: {output, outputValidity}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterThresholdContributionProps> & {
    commands: typeof bindThresholdCommands;
  };

/** Bind raster classification with explicit destinations for nested command producers. */
function bindThresholdCommands(
  props: GPURasterThresholdProps
): Pick<GPURasterThreshold, 'getCommandNodes'> {
  return new GPURasterThreshold(props);
}

/** Count valid raw raster samples into a named vector of uint32 bins. */
export type GPURasterHistogramOperationProps = {
  id?: string;
  input: GPURasterBandBinding;
  bins: number;
  output: string;
} & (
  | {
      /** Compute the sample range from valid samples. This is the default. */
      domain?: 'valid-auto';
      /** Optional name for the two-row domain in the source sample format. */
      domainOutput?: string;
    }
  | {
      /** Fixed bounds or a named two-row vector in the source sample format. */
      domain: readonly [number, number] | string;
      domainOutput?: never;
    }
);

/** Concrete histogram with a bin count to allocate or an existing output view. */
export type GPURasterHistogramContributionProps<
  Format extends GPURasterScalarFormat = GPURasterScalarFormat
> = Omit<GPURasterHistogramProps<Format>, 'id' | 'output' | 'domainOutput'> & {
  id: string;
  /** Publish the automatic domain in its native sample format. */
  domainOutput?: true | GPUGraphDataView<Format>;
} & ({bins: number; output?: never} | {output: GPUGraphDataView<'uint32'>; bins?: never});

/** Bin counts and the optional automatic sample domain. */
export type GPURasterHistogramResult<Format extends GPURasterScalarFormat = GPURasterScalarFormat> =
  {
    readonly output: GPUGraphDataView<'uint32'>;
    readonly domainOutput?: GPUGraphDataView<Format>;
  };

/** Produce histogram bins and optionally publish their validity-aware sample domain. */
export const gpuRasterHistogram = {
  type: 'raster-histogram',
  [gpuGraphOperationConfiguration]({
    id: operationId,
    input,
    bins,
    output,
    domain = 'valid-auto',
    domainOutput
  }: GPURasterHistogramOperationProps) {
    // Histogram sizes are expressed as a positive count of bins.
    assert(Number.isInteger(bins) && bins > 0);
    const id = operationId ?? output + '-raster-histogram';
    const inputBand = {...input};
    const sourceFormat = ({getValue}: GPUGraphOperationContractContext) =>
      getRasterVectorFormat(getValue(inputBand.values));
    const domainName = typeof domain === 'string' && domain !== 'valid-auto' ? domain : undefined;
    const domainValue = typeof domain === 'string' ? 'valid-auto' : ([...domain] as const);
    // Only the automatically computed domain can be published as a second output.
    assert(domainOutput === undefined || (domain === 'valid-auto' && domainOutput !== output));
    return bindRasterOperation(
      id,
      [inputBand],
      domainName === undefined ? {} : {[domainName]: sourceFormat},
      {
        [output]: {format: 'uint32', length: bins},
        ...(domainOutput === undefined ? {} : {[domainOutput]: {format: sourceFormat, length: 2}})
      },
      context => {
        new GPURasterHistogram({
          id,
          input: resolveBand(context, inputBand),
          output: resolvePackedView<'uint32'>(context, output),
          domain: domainName === undefined ? domainValue : resolvePackedView(context, domainName),
          domainOutput:
            domainOutput === undefined ? undefined : resolvePackedView(context, domainOutput)
        }).addToGraph(context.graph);
        return [];
      }
    );
  },
  [gpuCommandGraphContribution]<Parameters, Format extends GPURasterScalarFormat>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterHistogramContributionProps<Format>
  ): GPUCommandGraphContribution<GPURasterHistogramResult<Format>> {
    const {id, input} = props;
    const output =
      props.output === undefined
        ? createTransientView(graph, id + '-bins', 'uint32', props.bins)
        : props.output;
    // Each branch of the raster band union carries its own sample format.
    const domainOutput =
      props.domainOutput === true
        ? createTransientView(graph, id + '-domain', input.format as Format, 2)
        : props.domainOutput;
    new GPURasterHistogram({...props, output, domainOutput}).addToGraph(graph);
    return {result: {output, domainOutput}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterHistogramContributionProps>;

/** Select a float32 threshold from named uint32 bins and the sample domain used to build them. */
export type GPURasterOtsuThresholdOperationProps = {
  id?: string;
  histogram: string;
  /** Fixed bounds or a named two-row float32 vector. */
  domain: readonly [number, number] | string;
  output: string;
};

/** Concrete histogram and sample bounds with an optional threshold destination. */
export type GPURasterOtsuThresholdContributionProps = Omit<
  GPURasterOtsuThresholdProps,
  'id' | 'output'
> & {
  id: string;
  output?: GPUGraphDataView<'float32'>;
};

/** A one-row float32 threshold. */
export type GPURasterOtsuThresholdResult = {
  readonly output: GPUGraphDataView<'float32'>;
};

/** Produce a one-row threshold for downstream raster classification. */
export const gpuRasterOtsuThreshold = {
  type: 'raster-otsu-threshold',
  [gpuGraphOperationConfiguration]({
    id: operationId,
    histogram,
    domain,
    output
  }: GPURasterOtsuThresholdOperationProps) {
    const id = operationId ?? output + '-raster-otsu-threshold';
    const domainBinding = typeof domain === 'string' ? domain : ([...domain] as const);
    // Counts and sample bounds have different formats.
    assert(histogram !== domainBinding);
    return bindRasterOperation(
      id,
      [],
      {
        [histogram]: 'uint32',
        ...(typeof domainBinding === 'string' ? {[domainBinding]: 'float32'} : {})
      },
      {[output]: {format: 'float32', length: 1}},
      context => {
        new GPURasterOtsuThreshold({
          id,
          histogram: resolvePackedView<'uint32'>(context, histogram),
          domain:
            typeof domainBinding === 'string'
              ? resolvePackedView<'float32'>(context, domainBinding)
              : domainBinding,
          output: resolvePackedView<'float32'>(context, output)
        }).addToGraph(context.graph);
        return [];
      }
    );
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterOtsuThresholdContributionProps
  ): GPUCommandGraphContribution<GPURasterOtsuThresholdResult> {
    const output =
      props.output ?? createTransientView(graph, props.id + '-threshold', 'float32', 1);
    new GPURasterOtsuThreshold({...props, output}).addToGraph(graph);
    return {result: {output}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterOtsuThresholdContributionProps>;

type RasterPortFormat =
  | GPURasterScalarFormat
  | ((context: GPUGraphOperationContractContext) => GPURasterScalarFormat);

/** @internal */
export function bindRasterOperation(
  id: string,
  bands: readonly GPURasterBandBinding[],
  inputFormats: Readonly<Record<string, RasterPortFormat>>,
  outputs: Readonly<Record<string, {format: RasterPortFormat; length: number}>>,
  createNodes: GPUCommandProps['createNodes']
) {
  const bandValues = bands.map(band => band.values);
  const masks = bands.flatMap(band => (band.validity === undefined ? [] : [band.validity]));
  const inputs = new Set([...bandValues, ...masks, ...Object.keys(inputFormats)]);
  const outputNames = Object.keys(outputs);
  // Outputs must produce new values.
  assert(outputNames.every(name => !inputs.has(name)));
  return gpuCommand[gpuGraphOperationConfiguration]({
    id,
    ports: Object.fromEntries([...inputs, ...outputNames].map(name => [name, name])),
    contract: {
      values: [
        ...Array.from(inputs, value => ({value, access: 'read' as const})),
        ...Object.entries(outputs).map(([value, {length}]) => ({
          value,
          access: 'write' as const,
          shape: {length}
        }))
      ],
      outputs: context => {
        for (const name of bandValues) getRasterVectorFormat(context.getValue(name));
        for (const name of masks)
          assert(getRasterVectorFormat(context.getValue(name)) === 'uint32');
        for (const [name, format] of Object.entries(inputFormats)) {
          assert(getRasterVectorFormat(context.getValue(name)) === resolveFormat(format, context));
        }
        return Object.fromEntries(
          Object.entries(outputs).map(([name, {format, length}]) => [
            name,
            {type: 'vector', format: resolveFormat(format, context), length}
          ])
        );
      }
    },
    createNodes
  });
}

function resolveFormat(format: RasterPortFormat, context: GPUGraphOperationContractContext) {
  return typeof format === 'function' ? format(context) : format;
}

function getRasterVectorFormat(value: GPUGraphValueDescriptor): GPURasterScalarFormat {
  // Raster kernels operate on packed scalar vectors.
  assert(
    value.type === 'vector' &&
      (value.format === 'float32' || value.format === 'uint32' || value.format === 'sint32')
  );
  return value.format;
}

/** @internal */
export function resolvePackedView<Format extends GPURasterScalarFormat>(
  context: GPUCommandContext,
  name: string
) {
  const vector = context.resolveVector<Format>(name);
  // The raster kernels index one packed tile. Partitioned inputs require explicit tile dispatch.
  assert(vector.data.length === 1);
  return vector.data[0];
}

/** @internal */
export function resolveBand<Format extends GPURasterScalarFormat = GPURasterScalarFormat>(
  context: GPUCommandContext,
  {values, validity, ...metadata}: GPURasterBandBinding
): GPURasterBufferBand<Format> {
  const view = resolvePackedView<Format>(context, values);
  // The view supplies the exact scalar format used by the same buffer.
  return {
    ...metadata,
    id: values,
    format: view.format,
    storage: {kind: 'buffer', values: view},
    validity: validity === undefined ? undefined : resolvePackedView<'uint32'>(context, validity)
  } as GPURasterBufferBand<Format>;
}
