// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {
  GPURasterConnectedComponents,
  type GPURasterConnectedComponentsProps
} from './gpu-raster-connected-components';
import {
  GPURasterCrossTileComponents,
  type GPURasterCrossTile,
  type GPURasterCrossTileComponentsProps
} from './gpu-raster-cross-tile-components';
import {
  GPURasterDenseComponents,
  type GPURasterDenseComponentsProps
} from './gpu-raster-dense-components';
import {
  GPURasterRegionMeasurements,
  type GPURasterRegionMeasurementOutputs,
  type GPURasterRegionMeasurementsProps
} from './gpu-raster-region-measurements';
import {
  bindRasterOperation,
  resolveBand,
  resolvePackedView,
  type GPURasterBandBinding
} from './gpu-raster-pixel-operations';

/** Named packed raster inputs and sparse labels. */
export type GPURasterConnectedComponentsOperationProps = Omit<
  GPURasterConnectedComponentsProps,
  'input' | 'output' | 'outputValidity' | 'converged' | 'iterationCount'
> & {
  input: GPURasterBandBinding;
  output: string;
  outputValidity: string;
  converged: string;
  iterationCount?: string;
};

/** Concrete raster inputs with optional borrowed destinations for sparse labels. */
export type GPURasterConnectedComponentsContributionProps = Omit<
  GPURasterConnectedComponentsProps,
  'id' | 'output' | 'outputValidity' | 'converged' | 'iterationCount'
> & {
  id: string;
  output?: GPUGraphDataView<'uint32'>;
  outputValidity?: GPUGraphDataView<'uint32'>;
  converged?: GPUGraphDataView<'uint32'>;
  iterationCount?: true | GPUGraphDataView<'uint32'>;
};

/** Borrowed sparse labels and segmentation diagnostics. */
export type GPURasterConnectedComponentsResult = {
  readonly output: GPUGraphDataView<'uint32'>;
  readonly outputValidity: GPUGraphDataView<'uint32'>;
  readonly converged: GPUGraphDataView<'uint32'>;
  readonly iterationCount?: GPUGraphDataView<'uint32'>;
};

/** Produce sparse labels for downstream raster operations. */
export const gpuRasterConnectedComponents = {
  type: 'raster-connected-components',
  [gpuGraphOperationConfiguration]({
    input,
    output,
    outputValidity,
    converged,
    iterationCount,
    ...props
  }: GPURasterConnectedComponentsOperationProps) {
    const id = props.id ?? output + '-raster-connected-components';
    const length = props.width * props.height;
    const inputBand = {...input};
    assertDistinctOutputNames([output, outputValidity, converged, iterationCount]);
    return bindRasterOperation(
      id,
      [inputBand],
      {[inputBand.values]: 'uint32'},
      {
        [output]: {format: 'uint32', length},
        [outputValidity]: {format: 'uint32', length},
        [converged]: {format: 'uint32', length: 1},
        ...(iterationCount === undefined ? {} : {[iterationCount]: {format: 'uint32', length: 1}})
      },
      context => {
        new GPURasterConnectedComponents({
          ...props,
          id,
          input: resolveBand<'uint32'>(context, inputBand),
          output: resolvePackedView<'uint32'>(context, output),
          outputValidity: resolvePackedView<'uint32'>(context, outputValidity),
          converged: resolvePackedView<'uint32'>(context, converged),
          iterationCount:
            iterationCount === undefined
              ? undefined
              : resolvePackedView<'uint32'>(context, iterationCount)
        }).addToGraph(context.graph);
        return [];
      }
    );
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterConnectedComponentsContributionProps
  ): GPUCommandGraphContribution<GPURasterConnectedComponentsResult> {
    const length = props.width * props.height;
    const output =
      props.output ?? createTransientView(graph, props.id + '-output', 'uint32', length);
    const outputValidity =
      props.outputValidity ??
      createTransientView(graph, props.id + '-outputValidity', 'uint32', length);
    const converged =
      props.converged ?? createTransientView(graph, props.id + '-converged', 'uint32', 1);
    const iterationCount =
      props.iterationCount === true
        ? createTransientView(graph, props.id + '-iterationCount', 'uint32', 1)
        : props.iterationCount;
    const result = {output, outputValidity, converged, iterationCount};
    new GPURasterConnectedComponents({...props, ...result}).addToGraph(graph);
    return {result, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterConnectedComponentsContributionProps>;

/** Named packed raster inputs and dense labels. */
export type GPURasterDenseComponentsOperationProps = Omit<
  GPURasterDenseComponentsProps,
  | 'input'
  | 'inputValidity'
  | 'converged'
  | 'output'
  | 'outputValidity'
  | 'componentCount'
  | 'overflow'
  | 'requiredComponentCount'
> & {
  input: string;
  inputValidity: string;
  converged: string;
  output: string;
  outputValidity: string;
  componentCount: string;
  overflow: string;
  requiredComponentCount?: string;
};

/** Concrete raster inputs with optional borrowed destinations for dense labels. */
export type GPURasterDenseComponentsContributionProps = Omit<
  GPURasterDenseComponentsProps,
  'id' | 'output' | 'outputValidity' | 'componentCount' | 'overflow' | 'requiredComponentCount'
> & {
  id: string;
  output?: GPUGraphDataView<'uint32'>;
  outputValidity?: GPUGraphDataView<'uint32'>;
  componentCount?: GPUGraphDataView<'uint32'>;
  overflow?: GPUGraphDataView<'uint32'>;
  requiredComponentCount?: true | GPUGraphDataView<'uint32'>;
};

/** Borrowed dense labels and segmentation diagnostics. */
export type GPURasterDenseComponentsResult = {
  readonly output: GPUGraphDataView<'uint32'>;
  readonly outputValidity: GPUGraphDataView<'uint32'>;
  readonly componentCount: GPUGraphDataView<'uint32'>;
  readonly overflow: GPUGraphDataView<'uint32'>;
  readonly requiredComponentCount?: GPUGraphDataView<'uint32'>;
};

/** Produce dense labels for downstream raster operations. */
export const gpuRasterDenseComponents = {
  type: 'raster-dense-components',
  [gpuGraphOperationConfiguration]({
    input,
    inputValidity,
    converged,
    output,
    outputValidity,
    componentCount,
    overflow,
    requiredComponentCount,
    ...props
  }: GPURasterDenseComponentsOperationProps) {
    const id = props.id ?? output + '-raster-dense-components';
    const length = props.width * props.height;
    assertDistinctOutputNames([
      output,
      outputValidity,
      componentCount,
      overflow,
      requiredComponentCount
    ]);
    return bindRasterOperation(
      id,
      [],
      {[input]: 'uint32', [inputValidity]: 'uint32', [converged]: 'uint32'},
      {
        [output]: {format: 'uint32', length},
        [outputValidity]: {format: 'uint32', length},
        [componentCount]: {format: 'uint32', length: 1},
        [overflow]: {format: 'uint32', length: 1},
        ...(requiredComponentCount === undefined
          ? {}
          : {[requiredComponentCount]: {format: 'uint32', length: 1}})
      },
      context => {
        new GPURasterDenseComponents({
          ...props,
          id,
          input: resolvePackedView<'uint32'>(context, input),
          inputValidity: resolvePackedView<'uint32'>(context, inputValidity),
          converged: resolvePackedView<'uint32'>(context, converged),
          output: resolvePackedView<'uint32'>(context, output),
          outputValidity: resolvePackedView<'uint32'>(context, outputValidity),
          componentCount: resolvePackedView<'uint32'>(context, componentCount),
          overflow: resolvePackedView<'uint32'>(context, overflow),
          requiredComponentCount:
            requiredComponentCount === undefined
              ? undefined
              : resolvePackedView<'uint32'>(context, requiredComponentCount)
        }).addToGraph(context.graph);
        return [];
      }
    );
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterDenseComponentsContributionProps
  ): GPUCommandGraphContribution<GPURasterDenseComponentsResult> {
    const length = props.width * props.height;
    const output =
      props.output ?? createTransientView(graph, props.id + '-output', 'uint32', length);
    const outputValidity =
      props.outputValidity ??
      createTransientView(graph, props.id + '-outputValidity', 'uint32', length);
    const componentCount =
      props.componentCount ?? createTransientView(graph, props.id + '-componentCount', 'uint32', 1);
    const overflow =
      props.overflow ?? createTransientView(graph, props.id + '-overflow', 'uint32', 1);
    const requiredComponentCount =
      props.requiredComponentCount === true
        ? createTransientView(graph, props.id + '-requiredComponentCount', 'uint32', 1)
        : props.requiredComponentCount;
    const result = {output, outputValidity, componentCount, overflow, requiredComponentCount};
    new GPURasterDenseComponents({...props, ...result}).addToGraph(graph);
    return {result, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterDenseComponentsContributionProps>;

const REGION_COLUMN_FORMATS = {
  pixelCounts: 'uint32',
  intensityCounts: 'uint32',
  intensitySums: 'float32',
  intensityMinimums: 'float32',
  intensityMaximums: 'float32',
  intensityMeans: 'float32',
  columnSums: 'float32',
  rowSums: 'float32',
  centroidColumns: 'float32',
  centroidRows: 'float32',
  areas: 'float32'
} as const satisfies {
  [Column in keyof GPURasterRegionMeasurementOutputs]: GPURasterRegionMeasurementOutputs[Column]['format'];
};

type RasterRegionColumn = keyof typeof REGION_COLUMN_FORMATS;
const RASTER_REGION_COLUMNS = Object.keys(REGION_COLUMN_FORMATS) as RasterRegionColumn[];

/** A labeled tile core and its mergeable measurements, with optional global label destinations. */
export type GPURasterCrossTileInput = Omit<GPURasterCrossTile, 'outputLabels' | 'outputValidity'> &
  Partial<Pick<GPURasterCrossTile, 'outputLabels' | 'outputValidity'>>;

/** Reconcile labeled cores and supply merged columns or their allocation capacity. */
export type GPURasterCrossTileComponentsContributionProps = Omit<
  GPURasterCrossTileComponentsProps,
  | 'id'
  | 'tiles'
  | 'output'
  | 'capacity'
  | 'componentCount'
  | 'requiredComponentCount'
  | 'converged'
  | 'overflow'
> & {
  id: string;
  tiles: readonly GPURasterCrossTileInput[];
  componentCount?: GPUGraphDataView<'uint32'>;
  /** Supply a destination or request a graph-owned scalar for the unclamped region count. */
  requiredComponentCount?: true | GPUGraphDataView<'uint32'>;
  converged?: GPUGraphDataView<'uint32'>;
  overflow?: GPUGraphDataView<'uint32'>;
} & (
    | {output: GPURasterRegionMeasurementOutputs; capacity?: number}
    | {output?: undefined; capacity: number}
  );

/** Merged measurements, status, and GPU label views in the supplied tile order. */
export type GPURasterCrossTileComponentsResult = Readonly<
  Pick<
    GPURasterCrossTileComponentsProps,
    'output' | 'componentCount' | 'requiredComponentCount' | 'converged' | 'overflow'
  >
> & {
  readonly tiles: readonly Readonly<
    Pick<GPURasterCrossTile, 'pixelBounds' | 'outputLabels' | 'outputValidity'>
  >[];
};

/** Reconcile seam-connected regions without downloading labels or measurement columns. */
export const gpuRasterCrossTileComponents = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterCrossTileComponentsContributionProps
  ): GPUCommandGraphContribution<GPURasterCrossTileComponentsResult> {
    const {id} = props;
    const tiles = props.tiles.map((tile, index) => {
      const prefix = id + '-tile-' + index;
      return {
        ...tile,
        outputLabels:
          tile.outputLabels ??
          createTransientView(graph, prefix + '-labels', 'uint32', tile.labels.length),
        outputValidity:
          tile.outputValidity ??
          createTransientView(graph, prefix + '-validity', 'uint32', tile.labels.length)
      };
    });
    const output = props.output ?? createRasterRegionOutputs(graph, id, props.capacity);
    const componentCount =
      props.componentCount ?? createTransientView(graph, id + '-componentCount', 'uint32', 1);
    const requiredComponentCount =
      props.requiredComponentCount === true
        ? createTransientView(graph, id + '-requiredComponentCount', 'uint32', 1)
        : props.requiredComponentCount;
    const converged = props.converged ?? createTransientView(graph, id + '-converged', 'uint32', 1);
    const overflow = props.overflow ?? createTransientView(graph, id + '-overflow', 'uint32', 1);
    const result = {
      output,
      componentCount,
      requiredComponentCount,
      converged,
      overflow,
      tiles: tiles.map(({pixelBounds, outputLabels, outputValidity}) => ({
        pixelBounds,
        outputLabels,
        outputValidity
      }))
    };
    new GPURasterCrossTileComponents({...props, ...result, tiles}).addToGraph(graph);
    return {result, destroy() {}};
  }
} as const satisfies GPUCommandGraphContributor<
  void,
  GPURasterCrossTileComponentsContributionProps
>;

/** Named dense labels, diagnostic scalars, float32 intensities, and fixed-capacity output columns. */
export type GPURasterRegionMeasurementsOperationProps = Omit<
  GPURasterRegionMeasurementsProps,
  | 'labels'
  | 'labelValidity'
  | 'converged'
  | 'componentCount'
  | 'overflow'
  | 'intensity'
  | 'output'
  | 'capacity'
> & {
  labels: string;
  labelValidity: string;
  converged: string;
  componentCount: string;
  overflow: string;
  intensity: GPURasterBandBinding;
  capacity: number;
  output: {[Column in RasterRegionColumn]: string};
};

/** Supply output views or an allocation capacity for all measurement columns. */
export type GPURasterRegionMeasurementsContributionProps = Omit<
  GPURasterRegionMeasurementsProps,
  'id' | 'output' | 'capacity'
> & {
  id: string;
} & (
    | {output: GPURasterRegionMeasurementOutputs; capacity?: number}
    | {output?: undefined; capacity: number}
  );

/** Region measurement columns in dense label order. */
export type GPURasterRegionMeasurementsResult = Readonly<GPURasterRegionMeasurementOutputs>;

/** Compute calibrated intensity, geometric, and mergeable columns for dense regions. */
export const gpuRasterRegionMeasurements = {
  type: 'raster-region-measurements',
  [gpuGraphOperationConfiguration]({
    labels,
    labelValidity,
    converged,
    componentCount,
    overflow,
    intensity,
    output,
    ...props
  }: GPURasterRegionMeasurementsOperationProps) {
    const id = props.id ?? output.pixelCounts + '-raster-region-measurements';
    const band = {...intensity};
    const names = {...output};
    assertDistinctOutputNames(RASTER_REGION_COLUMNS.map(column => names[column]));
    return bindRasterOperation(
      id,
      [band],
      {
        [labels]: 'uint32',
        [labelValidity]: 'uint32',
        [converged]: 'uint32',
        [componentCount]: 'uint32',
        [overflow]: 'uint32',
        [band.values]: 'float32'
      },
      Object.fromEntries(
        RASTER_REGION_COLUMNS.map(column => [
          names[column],
          {format: REGION_COLUMN_FORMATS[column], length: props.capacity}
        ])
      ),
      context => {
        new GPURasterRegionMeasurements({
          ...props,
          id,
          labels: resolvePackedView<'uint32'>(context, labels),
          labelValidity: resolvePackedView<'uint32'>(context, labelValidity),
          converged: resolvePackedView<'uint32'>(context, converged),
          componentCount: resolvePackedView<'uint32'>(context, componentCount),
          overflow: resolvePackedView<'uint32'>(context, overflow),
          intensity: resolveBand<'float32'>(context, band),
          output: mapRasterRegionColumns(column => resolvePackedView(context, names[column]))
        }).addToGraph(context.graph);
        return [];
      }
    );
  },
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPURasterRegionMeasurementsContributionProps
  ): GPUCommandGraphContribution<GPURasterRegionMeasurementsResult> {
    const {output: suppliedOutput, capacity} = props;
    const output = suppliedOutput ?? createRasterRegionOutputs(graph, props.id, capacity);
    new GPURasterRegionMeasurements({...props, output}).addToGraph(graph);
    return {result: output, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPURasterRegionMeasurementsContributionProps>;

function createRasterRegionOutputs<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  capacity: number
): GPURasterRegionMeasurementOutputs {
  return mapRasterRegionColumns(column =>
    createTransientView(graph, id + '-' + column, REGION_COLUMN_FORMATS[column], capacity)
  );
}

function mapRasterRegionColumns(
  create: (column: RasterRegionColumn) => GPUGraphDataView<'uint32' | 'float32'>
): GPURasterRegionMeasurementOutputs {
  // The shared format map determines the view format for each column.
  return Object.fromEntries(
    RASTER_REGION_COLUMNS.map(column => [column, create(column)])
  ) as GPURasterRegionMeasurementOutputs;
}

function assertDistinctOutputNames(names: readonly (string | undefined)[]): void {
  const outputs = names.filter(name => name !== undefined);
  // Each kernel writes to separate storage.
  assert(outputs.length === new Set(outputs).size);
}
