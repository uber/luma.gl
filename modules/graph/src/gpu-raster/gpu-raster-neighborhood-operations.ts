// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import type {GPUGraphCommandProducer} from '../gpu-core/gpu-operation';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {
  GPURasterBoxBlur,
  GPURasterGaussianBlur,
  validateSmoothingRadius,
  type GPURasterGaussianBlurProps
} from './gpu-raster-convolution';
import {
  GPURasterGradient,
  GPURasterGradientMagnitude,
  type GPURasterGradientProps
} from './gpu-raster-edges';
import {
  bindRasterOperation,
  resolveBand,
  resolvePackedView,
  type GPURasterBandBinding
} from './gpu-raster-pixel-operations';
import type {GPURasterNeighborhoodProps} from './gpu-raster-neighborhood';

type RasterNeighborhoodBindings = Pick<
  GPURasterNeighborhoodProps,
  'id' | 'width' | 'height' | 'input' | 'output' | 'outputValidity' | 'borderMode' | 'borderValue'
>;

type NamedNeighborhood<Options> = Options &
  Omit<RasterNeighborhoodBindings, 'input' | 'output' | 'outputValidity'> & {
    input: GPURasterBandBinding;
    output: string;
    outputValidity: string;
  };

type NeighborhoodContribution<Options> = Options &
  Omit<RasterNeighborhoodBindings, 'id' | 'output' | 'outputValidity'> &
  Partial<GPURasterNeighborhoodResult> & {id: string};

type RasterSmoothingOptions = Pick<GPURasterGaussianBlurProps, 'radius' | 'noDataPolicy'> &
  ({operator: 'box'; sigma?: never} | {operator: 'gaussian'; sigma?: number});

type RasterGradientOptions = Pick<GPURasterGradientProps, 'operator' | 'scale'> & {
  /** Signed derivative along one raster axis, or the magnitude across both axes. */
  direction: GPURasterGradientProps['direction'] | 'magnitude';
};

/** Separable box or Gaussian smoothing over a named tile and validity mask. */
export type GPURasterSmoothProps = NamedNeighborhood<RasterSmoothingOptions>;

/** Smooth a concrete tile, borrowing destinations when supplied. */
export type GPURasterSmoothContributionProps = NeighborhoodContribution<RasterSmoothingOptions>;

/** Sobel or Scharr derivatives over a named tile and validity mask. */
export type GPURasterGradientOperationProps = NamedNeighborhood<RasterGradientOptions>;

/** Compute a gradient on a concrete tile, borrowing destinations when supplied. */
export type GPURasterGradientContributionProps = NeighborhoodContribution<RasterGradientOptions>;

/** Dense tile samples and a separate observation flag for each pixel. */
export type GPURasterNeighborhoodResult = {
  readonly output: GPUGraphDataView<'float32'>;
  readonly outputValidity: GPUGraphDataView<'uint32'>;
};

/** Smooth a tile with a normalized separable kernel and graph-owned scratch. */
export const gpuRasterSmooth = {
  type: 'raster-smooth',
  /** Source pixels needed on each edge of the tile before smoothing. */
  getRequiredHalo({radius}: Pick<RasterSmoothingOptions, 'radius'>): number {
    validateSmoothingRadius(radius, 'raster-smooth');
    return radius;
  },
  [gpuGraphOperationConfiguration](props: GPURasterSmoothProps) {
    return bindNeighborhood<RasterSmoothingOptions>('raster-smooth', props, bindSmoothingCommands);
  },
  commands: bindSmoothingCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterSmoothContributionProps
  ): GPUCommandGraphContribution<GPURasterNeighborhoodResult> {
    return contributeNeighborhood<Parameters, RasterSmoothingOptions>(
      graph,
      props,
      bindSmoothingCommands
    );
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterSmoothContributionProps> & {
    getRequiredHalo(props: Pick<RasterSmoothingOptions, 'radius'>): number;
    commands: typeof bindSmoothingCommands;
  };

/** Compute a signed gradient or magnitude with strict nodata propagation. */
export const gpuRasterGradient = {
  type: 'raster-gradient',
  /** All supported gradient operators use a 3 by 3 stencil. */
  requiredHalo: 1,
  [gpuGraphOperationConfiguration](props: GPURasterGradientOperationProps) {
    return bindNeighborhood<RasterGradientOptions>('raster-gradient', props, bindGradientCommands);
  },
  commands: bindGradientCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterGradientContributionProps
  ): GPUCommandGraphContribution<GPURasterNeighborhoodResult> {
    return contributeNeighborhood<Parameters, RasterGradientOptions>(
      graph,
      props,
      bindGradientCommands
    );
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterGradientContributionProps> & {
    requiredHalo: number;
    commands: typeof bindGradientCommands;
  };

function bindSmoothingCommands(
  props: RasterNeighborhoodBindings & RasterSmoothingOptions
): GPUGraphCommandProducer {
  return props.operator === 'gaussian'
    ? new GPURasterGaussianBlur(props)
    : new GPURasterBoxBlur(props);
}

function bindGradientCommands({
  direction,
  ...props
}: RasterNeighborhoodBindings & RasterGradientOptions): GPUGraphCommandProducer {
  return direction === 'magnitude'
    ? new GPURasterGradientMagnitude(props)
    : new GPURasterGradient({...props, direction});
}

function bindNeighborhood<Options>(
  type: string,
  props: NamedNeighborhood<Options>,
  bindCommands: (props: RasterNeighborhoodBindings & Options) => GPUGraphCommandProducer
) {
  const options = {...props};
  const {input, output, outputValidity} = options;
  const id = options.id ?? output + '-' + type;
  const length = options.width * options.height;
  const band = {...input};
  // A float sample and its uint32 observation flag require separate output names.
  assert(output !== outputValidity);
  return bindRasterOperation(
    id,
    [band],
    {},
    {[output]: {format: 'float32', length}, [outputValidity]: {format: 'uint32', length}},
    context =>
      bindCommands({
        ...options,
        id,
        input: resolveBand(context, band),
        output: resolvePackedView<'float32'>(context, output),
        outputValidity: resolvePackedView<'uint32'>(context, outputValidity)
      })
  );
}

function contributeNeighborhood<Parameters, Options>(
  graph: GPUCommandGraph<Parameters>,
  props: NeighborhoodContribution<Options>,
  bindCommands: (props: RasterNeighborhoodBindings & Options) => GPUGraphCommandProducer
): GPUCommandGraphContribution<GPURasterNeighborhoodResult> {
  const length = props.width * props.height;
  const output =
    props.output ?? createTransientView(graph, props.id + '-values', 'float32', length);
  const outputValidity =
    props.outputValidity ?? createTransientView(graph, props.id + '-validity', 'uint32', length);
  graph.add(bindCommands({...props, output, outputValidity}));
  return {result: {output, outputValidity}, destroy() {}};
}
