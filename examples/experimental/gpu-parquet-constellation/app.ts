// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {ParquetSource} from '@loaders.gl/tables/parquet/bundled';
import {Buffer, type Device, type Framebuffer} from '@luma.gl/core/api';
import {AnimationLoopTemplate, Model} from '@luma.gl/engine/api';
import {
  GPUCommandGraph,
  type CompiledGPUCommandGraph,
  type GPUGraphBufferHandle,
  type GPUGraphDataView
} from '@luma.gl/graph/gpu-graph';
import {
  addGPUParquetEncodedPageBatchToGraph,
  createGPUParquetEncodedPageBatchInputBuffer,
  planGPUParquetEncodedPageBatch,
  type GPUParquetDecodedPage
} from '@luma.gl/graph/gpu-parse';
import type {AnimationProps} from '@luma.gl/engine/api';
import {
  PARQUET_CONSTELLATION_COLUMNS,
  type ParquetConstellationColumn
} from './parquet-constellation-data';
import {PARQUET_CONSTELLATION_SHADER} from './parquet-constellation-shader';

export const title = 'GPU Parquet Constellation';
export const description =
  'Switch a multi-page Parquet galaxy between main-thread CPU decoding and graph-native GPU decoding.';

const ROW_COUNT = 600_000;
const PAGE_SIZE = 65_536;
const WARMED_DECODE_SAMPLE_COUNT = 3;
const UINT32_BYTE_LENGTH = Uint32Array.BYTES_PER_ELEMENT;
const UNIFORM_BYTE_LENGTH = 8 * Float32Array.BYTES_PER_ELEMENT;
const PARQUET_FIXTURES = {
  uncompressed: new URL('./data/constellation.parquet', import.meta.url),
  snappy: new URL('./data/constellation-snappy.parquet', import.meta.url),
  'lz4-raw': new URL('./data/constellation-lz4-raw.parquet', import.meta.url)
} as const;
const INFO_HTML = `<div data-parquet-panel style="display:grid;gap:12px;min-width:min(360px,80vw)">
  <div><strong>GPU Parquet Constellation</strong><p style="margin:6px 0 0;line-height:1.45">A real Parquet row group becomes an animated galaxy. Four FLOAT columns use <code>BYTE_STREAM_SPLIT</code>; one UINT32 column uses <code>DELTA_BINARY_PACKED</code>.</p></div>
  <div style="display:grid;gap:9px">
    <div><strong>${formatCount(ROW_COUNT)}</strong> rows · multi-page row group</div>
    <label>Compression <select data-compression><option value="uncompressed" selected>Uncompressed</option><option value="snappy">Snappy</option><option value="lz4-raw">LZ4 raw</option></select></label>
    <div data-parquet-compression><strong>Compression:</strong> reading page metadata…</div>
    <label>Decoder <select data-decode-mode><option value="gpu" selected>GPU command graph</option><option value="cpu">CPU on main thread</option></select></label>
    <button type="button" data-run-selected>Decode and display</button>
    <button type="button" data-compare>Compare CPU → GPU</button>
    <small>The old scene keeps animating during a switch. Cold timings expose startup cost; warmed GPU timing follows an unmeasured submission and reports a median.</small>
  </div>
  <div><strong>Measurements</strong><div data-parquet-status style="margin-top:7px">Waiting for WebGPU…</div><div data-parquet-measurements style="margin-top:10px"></div></div>
</div>`;

type DecodeMode = 'cpu' | 'gpu';
type CompressionMode = keyof typeof PARQUET_FIXTURES;

type RenderParameters = {
  framebuffer: Framebuffer;
};

type PreparedScene = {
  buffers: Record<ParquetConstellationColumn, Buffer>;
  compiled: CompiledGPUCommandGraph<RenderParameters>;
  gpuDecoder?: {
    compiled: CompiledGPUCommandGraph<undefined>;
    inputBuffer: Buffer;
    lzCopyDetails: LZCopyDetails;
    batchedPageCount: number;
  };
  uploadByteLength: number;
  decodeGraphNodeCount: number;
  graphCompileMilliseconds: number;
  decodeExecutionMilliseconds: number;
};

type DecodeMeasurement = {
  elapsedMilliseconds: number;
  longestFrameMilliseconds: number;
  uploadByteLength: number;
  graphNodeCount: number;
  graphCompileMilliseconds: number;
  decodeExecutionMilliseconds: number;
  reusedGraphExecutionMilliseconds?: number;
  lzCopyDetails?: LZCopyDetails;
  batchedPageCount: number;
  outputValidation?: OutputValidation;
};

type OutputValidation = Readonly<{
  byteLength: number;
  milliseconds: number;
}>;

type LZCopyDetails = {
  directCopyCount: number;
  recursiveCopyCount: number;
  directCopyByteLength: number;
  recursiveCopyByteLength: number;
};

type CompressionDetails = {
  summary: string;
  compressedByteLength: number;
  uncompressedByteLength: number;
};

export default class GPUParquetConstellationAnimationLoopTemplate extends AnimationLoopTemplate {
  static info = INFO_HTML;
  static props = {createFramebuffer: true, debug: true};

  readonly device: Device;
  readonly model: Model;
  readonly uniformBuffer: Buffer;

  private scene: PreparedScene | null = null;
  private parquetBytes: ArrayBuffer | null = null;
  private selectedCompression: CompressionMode = 'uncompressed';
  private selectedMode: DecodeMode = 'gpu';
  private fetchMilliseconds = 0;
  private preparationVersion = 0;
  private preparationAbortController: AbortController | null = null;
  private preparationActive = false;
  private preparationStartedAt = 0;
  private longestPreparationFrameMilliseconds = 0;
  private previousFrameTime = 0;
  private measurements: Partial<Record<DecodeMode, DecodeMeasurement>> = {};
  private compressionDetails: CompressionDetails | null = null;
  private compressionElement: HTMLElement | null = null;
  private decoderModeElement: HTMLSelectElement | null = null;
  private statusElement: HTMLElement | null = null;
  private measurementsElement: HTMLElement | null = null;
  private panelElement: HTMLElement | null = null;
  private controls: HTMLSelectElement[] = [];
  private actionButtons: HTMLButtonElement[] = [];
  private cleanupControls: (() => void) | null = null;

  constructor({device}: AnimationProps) {
    super();
    if (device.type !== 'webgpu') {
      throw new Error('GPU Parquet Constellation requires WebGPU');
    }
    this.device = device;
    this.uniformBuffer = device.createBuffer({
      id: 'gpu-parquet-constellation-uniforms',
      byteLength: UNIFORM_BYTE_LENGTH,
      usage: Buffer.UNIFORM | Buffer.COPY_DST
    });
    this.model = new Model(device, {
      id: 'gpu-parquet-constellation-stars',
      source: PARQUET_CONSTELLATION_SHADER,
      topology: 'triangle-list',
      vertexCount: 6,
      isInstanced: true,
      instanceCount: ROW_COUNT,
      colorAttachmentFormats: [device.preferredColorFormat],
      shaderLayout: {
        attributes: [],
        bindings: [
          {name: 'positionX', type: 'read-only-storage', group: 0, location: 0},
          {name: 'positionY', type: 'read-only-storage', group: 0, location: 1},
          {name: 'radii', type: 'read-only-storage', group: 0, location: 2},
          {name: 'temperatures', type: 'read-only-storage', group: 0, location: 3},
          {name: 'sequences', type: 'read-only-storage', group: 0, location: 4},
          {name: 'uniforms', type: 'uniform', group: 0, location: 5}
        ]
      },
      parameters: {
        blend: true,
        blendColorOperation: 'add',
        blendColorSrcFactor: 'one',
        blendColorDstFactor: 'one',
        blendAlphaOperation: 'add',
        blendAlphaSrcFactor: 'one',
        blendAlphaDstFactor: 'one'
      }
    });
  }

  override async onInitialize(): Promise<void> {
    this.cleanupControls = this.bindControls(document);
    void this.loadDataset();
  }

  override onRender({device, time, aspect}: AnimationProps): void {
    const currentTime = performance.now();
    if (this.preparationActive && this.previousFrameTime > 0) {
      this.longestPreparationFrameMilliseconds = Math.max(
        this.longestPreparationFrameMilliseconds,
        currentTime - this.previousFrameTime
      );
    }
    this.previousFrameTime = currentTime;
    this.uniformBuffer.write(
      new Float32Array([time / 1000, aspect, 2.15, 1.8, this.getHorizontalOffset(), 0, 0, 0])
    );

    const scene = this.scene;
    if (!scene) {
      const renderPass = device.beginRenderPass({clearColor: [0.004, 0.006, 0.018, 1]});
      renderPass.end();
      return;
    }
    const framebuffer = device
      .getDefaultCanvasContext()
      .getCurrentFramebuffer({depthStencilFormat: false});
    scene.compiled.encode(device.commandEncoder, {parameters: {framebuffer}});
  }

  override onFinalize(): void {
    this.preparationAbortController?.abort();
    this.preparationAbortController = null;
    this.preparationVersion++;
    this.destroyScene();
    this.cleanupControls?.();
    this.cleanupControls = null;
    this.model.destroy();
    this.uniformBuffer.destroy();
  }

  private async loadDataset(
    compression: CompressionMode = this.selectedCompression
  ): Promise<void> {
    const abortController = this.startPreparation();
    const preparationVersion = ++this.preparationVersion;
    this.selectedCompression = compression;
    this.setControlsDisabled(true);
    this.compressionDetails = null;
    this.updateCompressionDetails();
    this.setStatus(
      `Fetching the ${getCompressionLabel(compression)} Parquet fixture with ${formatCount(ROW_COUNT)} rows…`
    );
    await nextAnimationFrame();
    const fetchStartedAt = performance.now();
    try {
      const response = await fetch(PARQUET_FIXTURES[compression], {signal: abortController.signal});
      if (!response.ok) throw new Error(`Could not fetch Parquet fixture (${response.status})`);
      const parquetBytes = await response.arrayBuffer();
      if (preparationVersion !== this.preparationVersion) return;
      this.parquetBytes = parquetBytes;
      this.fetchMilliseconds = performance.now() - fetchStartedAt;
      this.measurements = {};
      await this.prepareComparison(preparationVersion, abortController.signal);
    } catch (error) {
      if (preparationVersion === this.preparationVersion) {
        this.setStatus(getErrorMessage(error), true);
      }
    } finally {
      this.finishPreparation(abortController);
      if (preparationVersion === this.preparationVersion) {
        this.setControlsDisabled(false);
      }
    }
  }

  private async selectMode(mode: DecodeMode): Promise<void> {
    if (!this.parquetBytes || this.preparationActive) return;
    const abortController = this.startPreparation();
    this.selectedMode = mode;
    const preparationVersion = ++this.preparationVersion;
    this.setControlsDisabled(true);
    try {
      if (mode === 'gpu' && this.scene?.gpuDecoder) {
        await this.rerunGPUDecode(preparationVersion, abortController.signal);
      } else {
        await this.prepareMode(mode, preparationVersion, abortController.signal);
      }
    } catch (error) {
      if (preparationVersion === this.preparationVersion) {
        this.setStatus(getErrorMessage(error), true);
      }
    } finally {
      this.finishPreparation(abortController);
      if (preparationVersion === this.preparationVersion) {
        this.setControlsDisabled(false);
      }
    }
  }

  private async compareModes(): Promise<void> {
    if (!this.parquetBytes || this.preparationActive) return;
    const abortController = this.startPreparation();
    const preparationVersion = ++this.preparationVersion;
    this.setControlsDisabled(true);
    try {
      await this.prepareComparison(preparationVersion, abortController.signal);
    } catch (error) {
      if (preparationVersion === this.preparationVersion) {
        this.setStatus(getErrorMessage(error), true);
      }
    } finally {
      this.finishPreparation(abortController);
      if (preparationVersion === this.preparationVersion) {
        this.setControlsDisabled(false);
      }
    }
  }

  private async prepareComparison(preparationVersion: number, signal: AbortSignal): Promise<void> {
    await this.prepareMode('cpu', preparationVersion, signal);
    await waitForMilliseconds(250);
    signal.throwIfAborted();
    if (preparationVersion !== this.preparationVersion) return;
    this.selectedMode = 'gpu';
    if (this.decoderModeElement) this.decoderModeElement.value = 'gpu';
    await this.prepareMode('gpu', preparationVersion, signal);
    await this.rerunGPUDecode(preparationVersion, signal);
  }

  private async prepareMode(
    mode: DecodeMode,
    preparationVersion: number,
    signal: AbortSignal
  ): Promise<void> {
    const parquetBytes = this.parquetBytes;
    if (!parquetBytes) return;
    this.preparationActive = true;
    this.preparationStartedAt = performance.now();
    this.longestPreparationFrameMilliseconds = 0;
    this.setStatus(
      mode === 'gpu'
        ? 'Reading encoded pages, planning GPU decoders, and submitting the decode graph…'
        : 'Decoding Parquet values and constructing Arrow arrays on the main thread…'
    );
    await nextAnimationFrame();

    let nextScene: PreparedScene | null = null;
    try {
      nextScene =
        mode === 'gpu'
          ? await this.prepareGPUScene(parquetBytes, signal)
          : await this.prepareCPUScene(parquetBytes, signal);
      await nextAnimationFrame();
      signal.throwIfAborted();
      if (preparationVersion !== this.preparationVersion) {
        destroyPreparedScene(nextScene);
        nextScene = null;
        return;
      }
      const elapsedMilliseconds = performance.now() - this.preparationStartedAt;
      const measurement: DecodeMeasurement = {
        elapsedMilliseconds,
        longestFrameMilliseconds: this.longestPreparationFrameMilliseconds,
        uploadByteLength: nextScene.uploadByteLength,
        graphNodeCount: nextScene.decodeGraphNodeCount,
        graphCompileMilliseconds: nextScene.graphCompileMilliseconds,
        decodeExecutionMilliseconds: nextScene.decodeExecutionMilliseconds,
        lzCopyDetails: nextScene.gpuDecoder?.lzCopyDetails,
        batchedPageCount: nextScene.gpuDecoder?.batchedPageCount ?? 0
      };
      this.measurements[mode] = measurement;
      if (mode === 'gpu' && this.scene && !this.scene.gpuDecoder) {
        this.setStatus('Checking every CPU and GPU output byte before displaying the GPU scene…');
        measurement.outputValidation = await comparePreparedSceneOutputs(this.scene, nextScene);
        signal.throwIfAborted();
        if (preparationVersion !== this.preparationVersion) {
          destroyPreparedScene(nextScene);
          nextScene = null;
          return;
        }
      }
      this.destroyScene();
      this.scene = nextScene;
      nextScene = null;
      this.selectedMode = mode;
      this.setStatus(
        `${mode === 'gpu' ? 'GPU' : 'CPU'} decoded ${formatCount(ROW_COUNT)} rows${measurement.outputValidation ? ' with an exact CPU/GPU output match' : ''}; the same buffers now drive the animated render.`
      );
      this.updateMeasurements();
    } finally {
      if (nextScene) destroyPreparedScene(nextScene);
      this.preparationActive = false;
    }
  }

  private async prepareCPUScene(
    parquetBytes: ArrayBuffer,
    signal: AbortSignal
  ): Promise<PreparedScene> {
    const decodeStartedAt = performance.now();
    const source = new ParquetSource(new Blob([parquetBytes]), {
      core: {worker: false}
    });
    try {
      for await (const batch of source.read({
        columns: PARQUET_CONSTELLATION_COLUMNS,
        signal
      })) {
        const decodeExecutionMilliseconds = performance.now() - decodeStartedAt;
        if (batch.length !== ROW_COUNT) {
          throw new Error(`CPU decoder returned ${batch.length} of ${ROW_COUNT} rows`);
        }
        const buffers = {
          positionX: this.createColumnBuffer(
            'cpu-position-x',
            getFloat32Column(batch.data, 'positionX')
          ),
          positionY: this.createColumnBuffer(
            'cpu-position-y',
            getFloat32Column(batch.data, 'positionY')
          ),
          radius: this.createColumnBuffer('cpu-radius', getFloat32Column(batch.data, 'radius')),
          temperature: this.createColumnBuffer(
            'cpu-temperature',
            getFloat32Column(batch.data, 'temperature')
          ),
          sequence: this.createColumnBuffer('cpu-sequence', getUint32Column(batch.data, 'sequence'))
        };
        try {
          return this.createPreparedScene(
            buffers,
            PARQUET_CONSTELLATION_COLUMNS.length * ROW_COUNT * UINT32_BYTE_LENGTH,
            0,
            0,
            decodeExecutionMilliseconds
          );
        } catch (error) {
          for (const buffer of Object.values(buffers)) buffer.destroy();
          throw error;
        }
      }
    } finally {
      await source.close();
    }
    throw new Error('CPU decoder returned no Parquet row group');
  }

  private async prepareGPUScene(
    parquetBytes: ArrayBuffer,
    signal: AbortSignal
  ): Promise<PreparedScene> {
    const source = new ParquetSource(new Blob([parquetBytes]), {});
    try {
      for await (const batch of source.readPages({
        columns: PARQUET_CONSTELLATION_COLUMNS,
        preserveCompression: ['SNAPPY', 'LZ4_RAW'],
        signal
      })) {
        this.compressionDetails = getCompressionDetails(batch.columns);
        this.updateCompressionDetails();
        const plan = planGPUParquetEncodedPageBatch(batch);
        const lzCopyDetails = getLZCopyDetails(plan.pages);
        if (plan.cpuFallbackPageCount > 0) {
          throw new Error(`${plan.cpuFallbackPageCount} Parquet pages require CPU fallback`);
        }
        const buffers = Object.fromEntries(
          PARQUET_CONSTELLATION_COLUMNS.map(column => [
            column,
            this.device.createBuffer({
              id: `gpu-${column}`,
              byteLength: ROW_COUNT * UINT32_BYTE_LENGTH,
              usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC
            })
          ])
        ) as Record<ParquetConstellationColumn, Buffer>;
        let inputBuffer: Buffer | null = null;
        let compiledDecode: CompiledGPUCommandGraph<undefined> | null = null;
        try {
          const decodeGraph = new GPUCommandGraph<undefined>(this.device, {
            id: 'gpu-parquet-constellation-decode'
          });
          inputBuffer = createGPUParquetEncodedPageBatchInputBuffer(this.device, plan);
          const decoded = addGPUParquetEncodedPageBatchToGraph(decodeGraph, plan, inputBuffer);
          const destinationHandles = Object.fromEntries(
            PARQUET_CONSTELLATION_COLUMNS.map(column => [
              column,
              decodeGraph.importBuffer(
                {
                  id: `gpu-${column}-decoded`,
                  byteLength: buffers[column].byteLength,
                  usage: buffers[column].usage
                },
                buffers[column]
              )
            ])
          ) as Record<ParquetConstellationColumn, GPUGraphBufferHandle>;
          this.addDecodedPageCopies(decodeGraph, batch.columns, decoded.pages, destinationHandles);
          const graphCompileStartedAt = performance.now();
          compiledDecode = await decodeGraph.compileAsync();
          const graphCompileMilliseconds = performance.now() - graphCompileStartedAt;
          const decodeGraphNodeCount = compiledDecode.stats.nodeOrder.length;
          const decodeExecutionMilliseconds = await this.executeGPUDecode(compiledDecode, signal);
          return this.createPreparedScene(
            buffers,
            plan.uploadData.byteLength,
            decodeGraphNodeCount,
            graphCompileMilliseconds,
            decodeExecutionMilliseconds,
            {
              compiled: compiledDecode,
              inputBuffer,
              lzCopyDetails,
              batchedPageCount: plan.lzByteStreamSplitBatch?.pageIndices.length ?? 0
            }
          );
        } catch (error) {
          compiledDecode?.destroy();
          inputBuffer?.destroy();
          for (const buffer of Object.values(buffers)) buffer.destroy();
          throw error;
        }
      }
    } finally {
      await source.close();
    }
    throw new Error('GPU page reader returned no Parquet row group');
  }

  private addDecodedPageCopies(
    graph: GPUCommandGraph<undefined>,
    sourceColumns: readonly {path: readonly string[]}[],
    pages: readonly (GPUParquetDecodedPage | {mode: 'cpu-fallback'})[],
    destinations: Record<ParquetConstellationColumn, GPUGraphBufferHandle>
  ): void {
    const destinationByteOffsets = new Map<ParquetConstellationColumn, number>();
    for (const page of pages) {
      if (page.mode !== 'gpu') continue;
      const columnName = sourceColumns[page.plan.columnIndex]?.path[0];
      if (!isParquetConstellationColumn(columnName)) {
        throw new Error(`Unexpected Parquet column ${columnName ?? '<missing>'}`);
      }
      if (page.values.layout !== 'packed-bytes' && page.values.layout !== 'uint32') {
        throw new Error(`${columnName} did not decode to a fixed-width GPU buffer`);
      }
      const sourceView = page.values.values;
      const destinationByteOffset = destinationByteOffsets.get(columnName) ?? 0;
      this.addPageCopy(
        graph,
        sourceView,
        destinations[columnName],
        destinationByteOffset,
        page.values.byteLength,
        `${columnName}-${page.plan.pageOrdinal}`
      );
      destinationByteOffsets.set(columnName, destinationByteOffset + page.values.byteLength);
    }
    for (const columnName of PARQUET_CONSTELLATION_COLUMNS) {
      const copiedByteLength = destinationByteOffsets.get(columnName) ?? 0;
      const expectedByteLength = ROW_COUNT * UINT32_BYTE_LENGTH;
      if (copiedByteLength !== expectedByteLength) {
        throw new Error(
          `${columnName} decoded ${copiedByteLength} of ${expectedByteLength} expected bytes`
        );
      }
    }
  }

  private addPageCopy(
    graph: GPUCommandGraph<undefined>,
    source: GPUGraphDataView<'uint32'>,
    destination: GPUGraphBufferHandle,
    destinationByteOffset: number,
    byteLength: number,
    id: string
  ): void {
    graph.addCopyPass({
      id: `copy-${id}`,
      resources: [
        {buffer: source, usage: 'copy-source'},
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) =>
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(source),
            sourceOffset: source.byteOffset,
            destinationBuffer: getBuffer(destination),
            destinationOffset: destinationByteOffset,
            size: byteLength
          })
      })
    });
  }

  private createColumnBuffer(id: string, data: Float32Array | Uint32Array): Buffer {
    return this.device.createBuffer({
      id,
      data,
      usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC
    });
  }

  private createPreparedScene(
    buffers: Record<ParquetConstellationColumn, Buffer>,
    uploadByteLength: number,
    decodeGraphNodeCount: number,
    graphCompileMilliseconds: number,
    decodeExecutionMilliseconds: number,
    gpuDecoder?: PreparedScene['gpuDecoder']
  ): PreparedScene {
    const compiled = this.createRenderGraph(buffers);
    return {
      buffers,
      compiled,
      gpuDecoder,
      uploadByteLength,
      decodeGraphNodeCount,
      graphCompileMilliseconds,
      decodeExecutionMilliseconds
    };
  }

  private async rerunGPUDecode(preparationVersion: number, signal: AbortSignal): Promise<void> {
    const gpuDecoder = this.scene?.gpuDecoder;
    const measurement = this.measurements.gpu;
    if (!gpuDecoder || !measurement) return;
    this.preparationActive = true;
    this.preparationStartedAt = performance.now();
    this.longestPreparationFrameMilliseconds = 0;
    this.setStatus('Warming the compiled GPU graph before repeated timing…');
    await nextAnimationFrame();
    try {
      await this.executeGPUDecode(gpuDecoder.compiled, signal);
      await nextAnimationFrame();
      await nextAnimationFrame();
      const samples: number[] = [];
      for (let sampleIndex = 0; sampleIndex < WARMED_DECODE_SAMPLE_COUNT; sampleIndex++) {
        samples.push(await this.executeGPUDecode(gpuDecoder.compiled, signal));
        await nextAnimationFrame();
      }
      await nextAnimationFrame();
      signal.throwIfAborted();
      if (preparationVersion !== this.preparationVersion) return;
      const executionMilliseconds = getMedian(samples);
      measurement.reusedGraphExecutionMilliseconds = executionMilliseconds;
      this.setStatus(
        `GPU warmed once, then reused its compiled ${measurement.graphNodeCount}-node graph in a ${executionMilliseconds.toFixed(1)} ms median of ${WARMED_DECODE_SAMPLE_COUNT}.`
      );
      this.updateMeasurements();
    } finally {
      this.preparationActive = false;
    }
  }

  private async executeGPUDecode(
    compiled: CompiledGPUCommandGraph<undefined>,
    signal: AbortSignal
  ): Promise<number> {
    signal.throwIfAborted();
    const decodeStartedAt = performance.now();
    const commandEncoder = this.device.createCommandEncoder({
      id: 'gpu-parquet-constellation-decode'
    });
    compiled.encode(commandEncoder, {parameters: undefined});
    this.device.submit(commandEncoder.finish());
    await waitForSubmittedWork(this.device);
    signal.throwIfAborted();
    return performance.now() - decodeStartedAt;
  }

  private startPreparation(): AbortController {
    this.preparationAbortController?.abort();
    const abortController = new AbortController();
    this.preparationAbortController = abortController;
    return abortController;
  }

  private finishPreparation(abortController: AbortController): void {
    if (this.preparationAbortController === abortController) {
      this.preparationAbortController = null;
    }
  }

  private createRenderGraph(
    buffers: Record<ParquetConstellationColumn, Buffer>
  ): CompiledGPUCommandGraph<RenderParameters> {
    const graph = new GPUCommandGraph<RenderParameters>(this.device, {
      id: 'gpu-parquet-constellation-render'
    });
    const imports = Object.fromEntries(
      PARQUET_CONSTELLATION_COLUMNS.map(column => [
        column,
        graph.importBuffer(
          {
            id: `render-${column}`,
            byteLength: buffers[column].byteLength,
            usage: buffers[column].usage
          },
          buffers[column]
        )
      ])
    ) as Record<ParquetConstellationColumn, GPUGraphBufferHandle>;
    const uniforms = graph.importBuffer(
      {
        id: 'constellation-uniforms',
        byteLength: this.uniformBuffer.byteLength,
        usage: this.uniformBuffer.usage
      },
      this.uniformBuffer
    );
    graph.addRenderPass({
      id: 'render-parquet-constellation',
      resources: [
        ...PARQUET_CONSTELLATION_COLUMNS.map(column => ({
          buffer: imports[column],
          usage: 'storage-read' as const
        })),
        {buffer: uniforms, usage: 'uniform'}
      ],
      compile: () => ({
        getRenderPassProps: ({parameters}) => ({
          framebuffer: parameters.framebuffer,
          clearColor: [0.004, 0.006, 0.018, 1]
        }),
        encode: ({renderPass, getBuffer}) => {
          renderPass.setPipeline(this.model.pipeline);
          renderPass.setVertexArray(this.model.vertexArray);
          renderPass.setBindings({
            positionX: getBuffer(imports.positionX),
            positionY: getBuffer(imports.positionY),
            radii: getBuffer(imports.radius),
            temperatures: getBuffer(imports.temperature),
            sequences: getBuffer(imports.sequence),
            uniforms: getBuffer(uniforms)
          });
          renderPass.draw({vertexCount: 6, instanceCount: ROW_COUNT});
        }
      })
    });
    return graph.compile();
  }

  private destroyScene(): void {
    if (!this.scene) return;
    destroyPreparedScene(this.scene);
    this.scene = null;
  }

  private bindControls(root: ParentNode): () => void {
    const compressionSelect = root.querySelector<HTMLSelectElement>('[data-compression]');
    const modeSelect = root.querySelector<HTMLSelectElement>('[data-decode-mode]');
    const runButton = root.querySelector<HTMLButtonElement>('[data-run-selected]');
    const compareButton = root.querySelector<HTMLButtonElement>('[data-compare]');
    this.statusElement = root.querySelector('[data-parquet-status]');
    this.measurementsElement = root.querySelector('[data-parquet-measurements]');
    this.compressionElement = root.querySelector('[data-parquet-compression]');
    this.decoderModeElement = modeSelect;
    this.panelElement = root.querySelector('[data-parquet-panel]');
    if (!compressionSelect || !modeSelect || !runButton || !compareButton) return () => {};
    this.controls = [compressionSelect, modeSelect];
    this.actionButtons = [runButton, compareButton];
    const onMode = (): void => {
      this.selectedMode = modeSelect.value as DecodeMode;
    };
    const onCompression = (): void =>
      void this.loadDataset(compressionSelect.value as CompressionMode);
    const onRun = (): void => void this.selectMode(modeSelect.value as DecodeMode);
    const onCompare = (): void => void this.compareModes();
    compressionSelect.addEventListener('change', onCompression);
    modeSelect.addEventListener('change', onMode);
    runButton.addEventListener('click', onRun);
    compareButton.addEventListener('click', onCompare);
    this.setControlsDisabled(this.preparationActive || !this.parquetBytes);
    this.updateMeasurements();
    return () => {
      compressionSelect.removeEventListener('change', onCompression);
      modeSelect.removeEventListener('change', onMode);
      runButton.removeEventListener('click', onRun);
      compareButton.removeEventListener('click', onCompare);
      this.controls = [];
      this.actionButtons = [];
      this.statusElement = null;
      this.measurementsElement = null;
      this.compressionElement = null;
      this.decoderModeElement = null;
      this.panelElement = null;
    };
  }

  private getHorizontalOffset(): number {
    const canvas = this.device.getDefaultCanvasContext().canvas;
    const panel = this.panelElement;
    if (!(canvas instanceof HTMLCanvasElement) || !panel) return 0;
    const canvasBounds = canvas.getBoundingClientRect();
    const panelBounds = panel.getBoundingClientRect();
    const overlapsVertically =
      panelBounds.bottom > canvasBounds.top && panelBounds.top < canvasBounds.bottom;
    if (
      !overlapsVertically ||
      canvasBounds.width <= canvasBounds.height ||
      panelBounds.right <= canvasBounds.left
    ) {
      return 0;
    }
    const coveredWidth = Math.min(panelBounds.right, canvasBounds.right) - canvasBounds.left;
    const coveredFraction = coveredWidth / canvasBounds.width;
    return coveredFraction < 0.6 ? Math.max(0, coveredFraction) : 0;
  }

  private setControlsDisabled(disabled: boolean): void {
    for (const control of this.controls) control.disabled = disabled;
    for (const button of this.actionButtons) button.disabled = disabled;
  }

  private setStatus(message: string, error = false): void {
    if (!this.statusElement) return;
    this.statusElement.textContent = message;
    this.statusElement.style.color = error ? '#fb7185' : '';
  }

  private updateCompressionDetails(): void {
    const element = this.compressionElement;
    const details = this.compressionDetails;
    if (!element) return;
    if (!details) {
      element.innerHTML = `<strong>Compression:</strong> loading ${getCompressionLabel(this.selectedCompression)} metadata…`;
      return;
    }
    const ratio =
      details.compressedByteLength > 0
        ? details.uncompressedByteLength / details.compressedByteLength
        : 1;
    element.innerHTML = `<strong>Compression:</strong> ${details.summary}<br><small>${formatBytes(details.compressedByteLength)} page payload → ${formatBytes(details.uncompressedByteLength)} decoded · ${ratio.toFixed(2)}×</small>`;
  }

  private updateMeasurements(): void {
    const element = this.measurementsElement;
    if (!element) return;
    const cpuMeasurement = this.measurements.cpu;
    const gpuMeasurement = this.measurements.gpu;
    const formatMetric = (
      measurement: DecodeMeasurement | undefined,
      format: (value: DecodeMeasurement) => string
    ): string => (measurement ? format(measurement) : '—');
    element.innerHTML = `<div style="margin-bottom:9px">
      ${formatBytes(this.parquetBytes?.byteLength ?? 0)} fixture · ${this.fetchMilliseconds.toFixed(1)} ms fetch · ${formatCount(PAGE_SIZE)}-row write batches
    </div>
    <table style="width:100%;border-collapse:collapse;text-align:right;font-size:12px;line-height:1.25">
      <thead><tr><th style="text-align:left"></th><th>GPU path</th><th>CPU path</th></tr></thead>
      <tbody>
        <tr><th style="padding:2px 0;text-align:left">Parquet → render-ready</th><td style="font-weight:700">${formatMetric(gpuMeasurement, value => `${value.elapsedMilliseconds.toFixed(1)} ms`)}</td><td style="font-weight:700">${formatMetric(cpuMeasurement, value => `${value.elapsedMilliseconds.toFixed(1)} ms`)}</td></tr>
        <tr><th style="text-align:left;font-weight:normal">Graph + pipeline preparation</th><td>${formatMetric(gpuMeasurement, value => `${value.graphCompileMilliseconds.toFixed(1)} ms`)}</td><td>n/a</td></tr>
        <tr><th style="text-align:left;font-weight:normal">Decode stage (first run)</th><td>${formatMetric(gpuMeasurement, value => `${value.decodeExecutionMilliseconds.toFixed(1)} ms`)}</td><td>${formatMetric(cpuMeasurement, value => `${value.decodeExecutionMilliseconds.toFixed(1)} ms`)}</td></tr>
        <tr><th style="text-align:left;font-weight:normal">GPU decode (warmed median, ${WARMED_DECODE_SAMPLE_COUNT} runs)</th><td>${formatMetric(gpuMeasurement, value => (value.reusedGraphExecutionMilliseconds === undefined ? '—' : `${value.reusedGraphExecutionMilliseconds.toFixed(1)} ms`))}</td><td>n/a</td></tr>
        <tr><th style="text-align:left;font-weight:normal">Main-thread longest frame</th><td>${formatMetric(gpuMeasurement, value => `${value.longestFrameMilliseconds.toFixed(1)} ms`)}</td><td>${formatMetric(cpuMeasurement, value => `${value.longestFrameMilliseconds.toFixed(1)} ms`)}</td></tr>
        <tr><th style="text-align:left;font-weight:normal">Bytes uploaded to GPU</th><td>${formatMetric(gpuMeasurement, value => formatBytes(value.uploadByteLength))}</td><td>${formatMetric(cpuMeasurement, value => formatBytes(value.uploadByteLength))}</td></tr>
        <tr><th style="text-align:left;font-weight:normal">GPU command graph nodes</th><td>${formatMetric(gpuMeasurement, value => String(value.graphNodeCount))}</td><td>n/a</td></tr>
        <tr><th style="text-align:left;font-weight:normal">Batched compressed pages</th><td>${formatMetric(gpuMeasurement, value => formatCount(value.batchedPageCount))}</td><td>n/a</td></tr>
        <tr><th style="text-align:left;font-weight:normal">CPU/GPU decoded output</th><td>${formatMetric(gpuMeasurement, value => (value.outputValidation ? `Exact match · ${formatBytes(value.outputValidation.byteLength)}` : 'not compared'))}</td><td>reference</td></tr>
        <tr><th style="text-align:left;font-weight:normal">LZ copies: direct / recursive</th><td>${formatMetric(gpuMeasurement, value => (value.lzCopyDetails ? `${formatCount(value.lzCopyDetails.directCopyCount)} / ${formatCount(value.lzCopyDetails.recursiveCopyCount)}` : 'n/a'))}</td><td>n/a</td></tr>
      </tbody>
    </table>
    <div style="margin-top:7px;font-size:11px;line-height:1.35;color:#94a3b8">Headline excludes fetch and exact-output validation, and ends with decoded columns resident in renderable GPU buffers. The GPU decode stage is graph execution; the CPU stage is loader decode plus Arrow construction.</div>
    <div style="margin-top:10px;font:11px/1.5 ui-monospace,monospace">4 × BYTE_STREAM_SPLIT FLOAT<br>1 × DELTA_BINARY_PACKED UINT32<br>DataPageV2 · ${this.compressionDetails?.summary ?? 'compression pending'} · dictionary off</div>`;
  }
}

function getCompressionLabel(compression: CompressionMode): string {
  switch (compression) {
    case 'uncompressed':
      return 'uncompressed';
    case 'snappy':
      return 'Snappy';
    case 'lz4-raw':
      return 'LZ4 raw';
  }
}

function getCompressionDetails(
  columns: readonly {
    compression: string;
    dictionary?: {compressedByteLength: number; uncompressedByteLength: number};
    pages: readonly {compressedByteLength: number; uncompressedByteLength: number}[];
  }[]
): CompressionDetails {
  const codecCounts = new Map<string, number>();
  let compressedByteLength = 0;
  let uncompressedByteLength = 0;
  for (const column of columns) {
    codecCounts.set(column.compression, (codecCounts.get(column.compression) ?? 0) + 1);
    const pages = column.dictionary ? [column.dictionary, ...column.pages] : column.pages;
    for (const page of pages) {
      compressedByteLength += page.compressedByteLength;
      uncompressedByteLength += page.uncompressedByteLength;
    }
  }
  const summary = Array.from(codecCounts, ([codec, count]) => `${count} × ${codec}`).join(' · ');
  return {summary, compressedByteLength, uncompressedByteLength};
}

function getLZCopyDetails(
  pages: readonly {
    mode: string;
    compression?: {
      directCopyCount: number;
      recursiveCopyCount: number;
      directCopyByteLength: number;
      recursiveCopyByteLength: number;
    };
  }[]
): LZCopyDetails {
  const details: LZCopyDetails = {
    directCopyCount: 0,
    recursiveCopyCount: 0,
    directCopyByteLength: 0,
    recursiveCopyByteLength: 0
  };
  for (const page of pages) {
    if (page.mode !== 'gpu' || !page.compression) continue;
    details.directCopyCount += page.compression.directCopyCount;
    details.recursiveCopyCount += page.compression.recursiveCopyCount;
    details.directCopyByteLength += page.compression.directCopyByteLength;
    details.recursiveCopyByteLength += page.compression.recursiveCopyByteLength;
  }
  return details;
}

function getFloat32Column(
  table: {getChild: (name: string) => {toArray: () => unknown} | null},
  columnName: string
): Float32Array {
  const values = table.getChild(columnName)?.toArray();
  if (!(values instanceof Float32Array)) {
    throw new Error(`${columnName} did not decode to Float32Array`);
  }
  return values;
}

function getUint32Column(
  table: {getChild: (name: string) => {toArray: () => unknown} | null},
  columnName: string
): Uint32Array {
  const values = table.getChild(columnName)?.toArray();
  if (!(values instanceof Uint32Array)) {
    throw new Error(`${columnName} did not decode to Uint32Array`);
  }
  return values;
}

function isParquetConstellationColumn(
  value: string | undefined
): value is ParquetConstellationColumn {
  return PARQUET_CONSTELLATION_COLUMNS.includes(value as ParquetConstellationColumn);
}

async function comparePreparedSceneOutputs(
  cpuScene: PreparedScene,
  gpuScene: PreparedScene
): Promise<OutputValidation> {
  const startedAt = performance.now();
  let byteLength = 0;
  for (const columnName of PARQUET_CONSTELLATION_COLUMNS) {
    const [cpuBytes, gpuBytes] = await Promise.all([
      cpuScene.buffers[columnName].readAsync(),
      gpuScene.buffers[columnName].readAsync()
    ]);
    if (cpuBytes.byteLength !== gpuBytes.byteLength) {
      throw new Error(
        `${columnName} CPU/GPU byte lengths differ: ${cpuBytes.byteLength} !== ${gpuBytes.byteLength}`
      );
    }
    for (let byteIndex = 0; byteIndex < cpuBytes.byteLength; byteIndex++) {
      if (cpuBytes[byteIndex] !== gpuBytes[byteIndex]) {
        throw new Error(
          `${columnName} CPU/GPU output differs at byte ${byteIndex}: ${cpuBytes[byteIndex]} !== ${gpuBytes[byteIndex]}`
        );
      }
    }
    byteLength += cpuBytes.byteLength;
  }
  return Object.freeze({byteLength, milliseconds: performance.now() - startedAt});
}

function destroyPreparedScene(scene: PreparedScene): void {
  scene.compiled.destroy();
  scene.gpuDecoder?.compiled.destroy();
  scene.gpuDecoder?.inputBuffer.destroy();
  for (const buffer of Object.values(scene.buffers)) buffer.destroy();
}

async function waitForSubmittedWork(device: Device): Promise<void> {
  const queue = (device.handle as {queue?: {onSubmittedWorkDone?: () => Promise<void>}} | undefined)
    ?.queue;
  if (!queue?.onSubmittedWorkDone) {
    throw new Error('WebGPU queue completion is unavailable');
  }
  await queue.onSubmittedWorkDone();
}

function nextAnimationFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

function waitForMilliseconds(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function getMedian(values: readonly number[]): number {
  const sortedValues = [...values].sort((left, right) => left - right);
  return sortedValues[Math.floor(sortedValues.length / 2)];
}

function formatCount(value: number): string {
  return value.toLocaleString();
}

function formatBytes(byteLength: number): string {
  if (byteLength < 1024) return `${byteLength} B`;
  if (byteLength < 1024 * 1024) return `${(byteLength / 1024).toFixed(1)} KiB`;
  return `${(byteLength / 1024 / 1024).toFixed(2)} MiB`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
