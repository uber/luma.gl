// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer, type Device} from '@luma.gl/core/api';
import {
  GPUCommandGraph,
  GPUGraphVectorView,
  type CompiledGPUCommandGraph,
  type GPUCommandGraphStats,
  type GPUGraphDataView
} from '@luma.gl/graph/gpu-graph';
import {gpuCrossfilter, type GPUCrossfilterResult} from '@luma.gl/graph/gpu-crossfilter';
import {GPUData} from '@luma.gl/graph/gpu-data';
import type {GPUDataFrame} from '@luma.gl/graph/gpu-dataframe';
import {
  CROSS_FILTER_CATEGORY_NAMES,
  CROSS_FILTER_DOMAINS,
  DEFAULT_CROSSFILTER_ROW_COUNT,
  makeCrossfilterDataset,
  type CrossfilterDataset,
  type CrossfilterDatasetOptions
} from './crossfilter-data';
import {
  addCrossfilterDataFrameCategoryCount,
  createCrossfilterDataFrame,
  type CrossfilterDataFrameSchema
} from './crossfilter-dataframe';
import {CrossfilterRenderer, type CrossfilterRenderOptions} from './crossfilter-renderer';
export {
  CROSS_FILTER_CATEGORY_NAMES,
  CROSS_FILTER_DOMAINS,
  CROSS_FILTER_MAP_DOMAIN,
  DEFAULT_CROSSFILTER_ROW_COUNT,
  makeCrossfilterDataset
} from './crossfilter-data';
export type {CrossfilterDataset, CrossfilterDatasetOptions} from './crossfilter-data';
export type {CrossfilterRenderOptions, CrossfilterViewport} from './crossfilter-renderer';
export type CrossfilterRangeDimension = keyof typeof CROSS_FILTER_DOMAINS;
export type CrossfilterHistogramSummary = {
  bins: Uint32Array;
  baselineBins: Uint32Array;
  domain: readonly [number, number];
};
export type CrossfilterSummary = {
  rowCount: number;
  selectedCount: number;
  histograms: Record<CrossfilterRangeDimension, CrossfilterHistogramSummary>;
  categoryCounts: Uint32Array;
  encodeTimeMilliseconds: number;
  readbackTimeMilliseconds: number;
  compileTimeMilliseconds: number;
  nodeCount: number;
  executionCount: number;
  residentByteLength: number;
};
export type CrossfilterEngineOptions = CrossfilterDatasetOptions & {
  dataset?: CrossfilterDataset;
  valueBinCount?: number;
  riskBinCount?: number;
  hourBinCount?: number;
};
type ScalarColumn<Format extends 'float32' | 'uint32'> = {
  buffer: Buffer;
  data: GPUData<Format>;
  view: GPUGraphDataView<Format>;
};
type OutputColumn = {buffer: Buffer; view: GPUGraphDataView<'uint32'>};
type HistogramOutputs = {selected: OutputColumn; baseline: OutputColumn};
type SummaryOutputs = {
  histograms: Record<CrossfilterRangeDimension, HistogramOutputs>;
  categories: OutputColumn;
  selectedCount: OutputColumn;
};
export type CrossfilterBounds = readonly [number, number, number, number];
/** GPU-resident linked-view dashboard backed by one shared analytical dataframe. */
export class CrossfilterEngine {
  readonly device: Device;
  readonly rowCount: number;
  readonly graph: GPUCommandGraph;
  readonly filter: GPUCrossfilterResult['controller'];
  readonly dataFrame: GPUDataFrame<CrossfilterDataFrameSchema>;
  readonly residentByteLength: number;
  readonly nodeCount: number;
  readonly compileTimeMilliseconds: number;
  private readonly compiledGraph: CompiledGPUCommandGraph;
  private readonly renderer: CrossfilterRenderer;
  private readonly summaryOutputs: SummaryOutputs;
  private readonly packedSummaryBuffer: Buffer;
  private readonly ownedSourceData: Array<{destroy(): void}> = [];
  private readonly ownedOutputBuffers: Buffer[] = [];
  private pendingUpdate: Promise<CrossfilterSummary> | null = null;
  private executionCount = 0;
  private destroyed = false;
  constructor(device: Device, options: CrossfilterEngineOptions = {}) {
    if (device.type !== 'webgpu') throw new Error('Crossfilter showcase requires a WebGPU device');
    this.device = device;
    const dataset =
      options.dataset ??
      makeCrossfilterDataset({
        rowCount: options.rowCount ?? DEFAULT_CROSSFILTER_ROW_COUNT,
        seed: options.seed
      });
    this.rowCount = dataset.rowCount;
    this.graph = new GPUCommandGraph(device, {id: 'million-row-crossfilter-graph'});
    let initializedGraph: CompiledGPUCommandGraph | undefined;
    let initializedRenderer: CrossfilterRenderer | undefined;
    let initializedDataFrame: GPUDataFrame<CrossfilterDataFrameSchema> | undefined;
    try {
      const longitude = this.createSourceColumn('longitude', dataset.longitude, 'float32'),
        latitude = this.createSourceColumn('latitude', dataset.latitude, 'float32'),
        value = this.createSourceColumn('value', dataset.value, 'float32'),
        risk = this.createSourceColumn('risk', dataset.risk, 'float32'),
        hour = this.createSourceColumn('hour', dataset.hour, 'float32'),
        category = this.createSourceColumn('category', dataset.category, 'uint32');
      initializedDataFrame = createCrossfilterDataFrame({
        longitude: longitude.data,
        latitude: latitude.data,
        value: value.data,
        risk: risk.data,
        hour: hour.data,
        category: category.data
      });
      const histogramOutputs: Record<CrossfilterRangeDimension, HistogramOutputs> = {
        value: this.createHistogramOutputs('value', options.valueBinCount ?? 48),
        risk: this.createHistogramOutputs('risk', options.riskBinCount ?? 40),
        hour: this.createHistogramOutputs('hour', options.hourBinCount ?? 24)
      };
      const categories = this.createOutputColumn(
          'category-counts',
          CROSS_FILTER_CATEGORY_NAMES.length,
          true
        ),
        selectedCount = this.createOutputColumn('selected-count', 1, true),
        selectionMask = this.createOutputColumn('global-selection-mask', this.rowCount, false),
        visibleIndices = this.createOutputColumn('visible-indices', this.rowCount, false);
      this.summaryOutputs = {histograms: histogramOutputs, categories, selectedCount};
      const packedSummaryByteLength = getSummaryOutputColumns(this.summaryOutputs).reduce(
        (n, o) => n + o.buffer.byteLength,
        0
      );
      this.packedSummaryBuffer = device.createBuffer({
        id: 'crossfilter-packed-summary-readback',
        byteLength: packedSummaryByteLength,
        usage: Buffer.MAP_READ | Buffer.COPY_DST
      });
      this.ownedOutputBuffers.push(this.packedSummaryBuffer);
      this.graph.add(gpuCrossfilter, {
        id: 'million-row-crossfilter',
        dimensions: [
          {id: 'map', kind: 'bounds', x: longitude.view, y: latitude.view},
          {id: 'scatter', kind: 'bounds', x: value.view, y: risk.view},
          {id: 'value', kind: 'range', input: value.view},
          {id: 'risk', kind: 'range', input: risk.view},
          {id: 'hour', kind: 'range', input: hour.view},
          {id: 'category', kind: 'range', input: category.view}
        ],
        views: [
          {
            id: 'value-baseline',
            kind: 'histogram',
            dimension: 'value',
            input: value.view,
            domain: CROSS_FILTER_DOMAINS.value,
            output: histogramOutputs.value.baseline.view
          },
          {
            id: 'value-selected',
            kind: 'histogram',
            dimension: 'value',
            includeOwnSelection: true,
            input: value.view,
            domain: CROSS_FILTER_DOMAINS.value,
            output: histogramOutputs.value.selected.view
          },
          {
            id: 'risk-baseline',
            kind: 'histogram',
            dimension: 'risk',
            input: risk.view,
            domain: CROSS_FILTER_DOMAINS.risk,
            output: histogramOutputs.risk.baseline.view
          },
          {
            id: 'risk-selected',
            kind: 'histogram',
            dimension: 'risk',
            includeOwnSelection: true,
            input: risk.view,
            domain: CROSS_FILTER_DOMAINS.risk,
            output: histogramOutputs.risk.selected.view
          },
          {
            id: 'hour-baseline',
            kind: 'histogram',
            dimension: 'hour',
            input: hour.view,
            domain: CROSS_FILTER_DOMAINS.hour,
            output: histogramOutputs.hour.baseline.view
          },
          {
            id: 'hour-selected',
            kind: 'histogram',
            dimension: 'hour',
            includeOwnSelection: true,
            input: hour.view,
            domain: CROSS_FILTER_DOMAINS.hour,
            output: histogramOutputs.hour.selected.view
          },
          {
            id: 'category-dataframe-counts',
            kind: 'mask',
            dimension: 'category',
            includeOwnSelection: false
          },
          {
            id: 'visible-transactions',
            kind: 'visibility',
            output: visibleIndices.view,
            count: selectedCount.view
          }
        ],
        outputMask: selectionMask.view
      });
      const result = this.graph.getContribution<GPUCrossfilterResult>('million-row-crossfilter');
      const categoryAggregationMask = result.getViewMask('category-dataframe-counts');
      // The showcase declares packed source columns and a view that always publishes a mask.
      assert(categoryAggregationMask && !(categoryAggregationMask instanceof GPUGraphVectorView));
      addCrossfilterDataFrameCategoryCount(
        this.graph,
        initializedDataFrame,
        categoryAggregationMask,
        categories.view
      );
      const compilationStart = nowMilliseconds();
      initializedGraph = this.graph.compile();
      this.compileTimeMilliseconds = nowMilliseconds() - compilationStart;
      this.nodeCount = initializedGraph.stats.nodeOrder.length;
      this.residentByteLength =
        initializedGraph.stats.importedBufferBytes +
        initializedGraph.stats.physicalTransientBytes +
        this.packedSummaryBuffer.byteLength;
      initializedRenderer = new CrossfilterRenderer(device, {
        rowCount: this.rowCount,
        longitude: longitude.buffer,
        latitude: latitude.buffer,
        value: value.buffer,
        risk: risk.buffer,
        category: category.buffer,
        selectionMask: selectionMask.buffer
      });
      this.dataFrame = initializedDataFrame;
      this.filter = result.controller;
      this.compiledGraph = initializedGraph;
      this.renderer = initializedRenderer;
    } catch (error) {
      initializedRenderer?.destroy();
      initializedGraph?.destroy();
      this.graph.destroy();
      initializedDataFrame?.destroy();
      this.releaseOwnedBuffers();
      throw error;
    }
  }
  get graphStats(): GPUCommandGraphStats {
    return this.compiledGraph.stats;
  }
  setMapBounds(b: CrossfilterBounds | null): this {
    this.assertAvailable();
    b ? this.filter.setBounds('map', b) : this.filter.clear('map');
    return this;
  }
  setScatterBounds(b: CrossfilterBounds | null): this {
    this.assertAvailable();
    b ? this.filter.setBounds('scatter', b) : this.filter.clear('scatter');
    return this;
  }
  setRange(d: CrossfilterRangeDimension, r: readonly [number, number] | null): this {
    this.assertAvailable();
    r ? this.filter.setRange(d, r) : this.filter.clear(d);
    return this;
  }
  setCategory(c: number | null): this {
    this.assertAvailable();
    if (c === null) {
      this.filter.clear('category');
      return this;
    }
    if (!Number.isInteger(c) || c < 0 || c >= CROSS_FILTER_CATEGORY_NAMES.length)
      throw new Error('Crossfilter category is outside the available dense group range');
    this.filter.setRange('category', [c, c]);
    return this;
  }
  clearAll(): this {
    this.assertAvailable();
    this.filter.clearAll();
    return this;
  }
  update(): Promise<CrossfilterSummary> {
    this.assertAvailable();
    if (this.pendingUpdate) return this.pendingUpdate;
    const p = this.executeUpdate();
    this.pendingUpdate = p;
    const clear = () => {
      if (this.pendingUpdate === p) this.pendingUpdate = null;
    };
    void p.then(clear, clear);
    return p;
  }
  render(o: CrossfilterRenderOptions): void {
    this.assertAvailable();
    this.renderer.render(o);
  }
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.renderer.destroy();
    this.compiledGraph.destroy();
    this.dataFrame.destroy();
    this.releaseOwnedBuffers();
  }
  private async executeUpdate(): Promise<CrossfilterSummary> {
    const e = this.device.createCommandEncoder({id: `crossfilter-update-${this.executionCount}`}),
      encoding = this.compiledGraph.encode(e, {parameters: undefined}),
      columns = getSummaryOutputColumns(this.summaryOutputs);
    let offset = 0;
    for (const o of columns) {
      e.copyBufferToBuffer({
        sourceBuffer: o.buffer,
        destinationBuffer: this.packedSummaryBuffer,
        destinationOffset: offset,
        size: o.buffer.byteLength
      });
      offset += o.buffer.byteLength;
    }
    this.device.submit(e.finish());
    this.executionCount++;
    const start = nowMilliseconds(),
      bytes = await this.packedSummaryBuffer.readAsync();
    offset = 0;
    const v = columns.map(o => {
        const x = new Uint32Array(bytes.buffer, bytes.byteOffset + offset, o.view.length);
        offset += o.buffer.byteLength;
        return x;
      }),
      [vs, vb, rs, rb, hs, hb, categoryCounts, selectedCount] = v;
    return {
      rowCount: this.rowCount,
      selectedCount: selectedCount[0],
      histograms: {
        value: {bins: vs, baselineBins: vb, domain: CROSS_FILTER_DOMAINS.value},
        risk: {bins: rs, baselineBins: rb, domain: CROSS_FILTER_DOMAINS.risk},
        hour: {bins: hs, baselineBins: hb, domain: CROSS_FILTER_DOMAINS.hour}
      },
      categoryCounts,
      encodeTimeMilliseconds: encoding.stats.cpuEncodeTimeMilliseconds,
      readbackTimeMilliseconds: nowMilliseconds() - start,
      compileTimeMilliseconds: this.compileTimeMilliseconds,
      nodeCount: this.nodeCount,
      executionCount: this.executionCount,
      residentByteLength: this.residentByteLength
    };
  }
  private createSourceColumn<Format extends 'float32' | 'uint32'>(
    name: string,
    values: Float32Array | Uint32Array,
    format: Format
  ): ScalarColumn<Format> {
    const buffer = this.device.createBuffer({
        id: `crossfilter-source-${name}`,
        data: values,
        usage: Buffer.STORAGE | Buffer.COPY_DST
      }),
      data = new GPUData<Format>({buffer, format, length: values.length, ownsBuffer: true});
    this.ownedSourceData.push(data);
    return {buffer, data, view: this.graph.importGPUData(`crossfilter-source-${name}`, data)};
  }
  private createHistogramOutputs(d: CrossfilterRangeDimension, n: number) {
    if (!Number.isSafeInteger(n) || n <= 0)
      throw new Error('Crossfilter histogram requires a positive, integral bin count');
    return {
      selected: this.createOutputColumn(`${d}-selected-bins`, n, true),
      baseline: this.createOutputColumn(`${d}-baseline-bins`, n, true)
    };
  }
  private createOutputColumn(name: string, length: number, readable: boolean): OutputColumn {
    const buffer = this.device.createBuffer({
      id: `crossfilter-output-${name}`,
      byteLength: length * 4,
      usage: Buffer.STORAGE | Buffer.COPY_DST | (readable ? Buffer.COPY_SRC : 0)
    });
    this.ownedOutputBuffers.push(buffer);
    const handle = this.graph.importBuffer(
      {id: `crossfilter-output-${name}`, byteLength: buffer.byteLength, usage: buffer.usage},
      buffer
    );
    return {buffer, view: this.graph.createDataView(handle, {format: 'uint32', length})};
  }
  private releaseOwnedBuffers(): void {
    for (const b of this.ownedOutputBuffers.splice(0)) b.destroy();
    for (const d of this.ownedSourceData.splice(0)) d.destroy();
  }
  private assertAvailable(): void {
    if (this.destroyed) throw new Error('Crossfilter showcase engine has been destroyed');
  }
}
function getSummaryOutputColumns(o: SummaryOutputs): readonly OutputColumn[] {
  return [
    o.histograms.value.selected,
    o.histograms.value.baseline,
    o.histograms.risk.selected,
    o.histograms.risk.baseline,
    o.histograms.hour.selected,
    o.histograms.hour.baseline,
    o.categories,
    o.selectedCount
  ];
}
function nowMilliseconds(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}
