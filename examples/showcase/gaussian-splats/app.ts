// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {PanelSelect, type PanelSelectOption} from '@deck.gl-community/panels';
import {makeGPUSplatDataFromArrowStream} from '@luma.gl/engine/arrow';
import type {Device} from '@luma.gl/core/api';
import {AnimationLoopTemplate, OrbitControls, type AnimationProps} from '@luma.gl/engine/api';
import {
  GPUPagedSplatRenderer,
  GPUSplatGraphRenderer,
  makeGPUSplatData,
  SplatRenderer,
  type GPUSplatData,
  type SplatHierarchyView,
  type SplatRendererProps,
  type SplatSortMode,
  type SplatSphericalHarmonicsDegree
} from '@luma.gl/engine/splats';
import {Matrix4} from '@math.gl/core/matrix';
import {h, render} from 'preact';
import {
  ExamplePanelManager,
  makeExamplePanelHostHtml,
  makeExampleTabbedPanel,
  makeHtmlCustomPanel
} from '../../example-panels';
import {GPUGraphDiagnostics} from '../../gpu-graph-diagnostics';
import {
  GAUSSIAN_SPLAT_BATCH_COUNT,
  GAUSSIAN_SPLATS_PER_BATCH,
  makeGaussianSplatSource
} from './gaussian-splat-scene';
import {
  GAUSSIAN_SPLAT_SOURCE_CATALOG,
  getLocalGaussianSplatLoadersConfiguration,
  loadLocalGaussianSplatArrowSources,
  openLocalGaussianSplatRADPageSource,
  type GaussianSplatSourceCatalogEntry,
  type LocalGaussianSplatLoadProgress,
  type LocalGaussianSplatLoadersConfiguration
} from './local-loaders';
import {GaussianSplatRADSceneController} from './rad-scene';
import {makeGaussianSplatRenderProfile, type GaussianSplatRenderProfile} from './render-profile';
import {getExampleRuntimeEnvironment} from '../../example-support';
import {
  createGaussianSplatRADWorkerDecoder,
  type GaussianSplatRADWorkerDecoder
} from './rad-worker-decoder';
import {makeGaussianSplatInfoHtml} from './app-ui';
import {GaussianSplatGlassPane} from './glass-pane';
export {makeGaussianSplatInfoHtml} from './app-ui';

export const title = 'Gaussian Splats';
export const description =
  'Progressively streamed Gaussian splats with a WebGPU command graph and a WebGL2 fallback.';

const BATCH_INTERVAL_MILLISECONDS = 750;
const CLEAR_COLOR: [number, number, number, number] = [0.012, 0.016, 0.042, 1];
const COIT_CLEAR_COLOR: [number, number, number, number] = [202 / 255, 254 / 255, 254 / 255, 1];
const INITIAL_CAMERA_DISTANCE = 7.8;
const INITIAL_CAMERA_YAW = (25 * Math.PI) / 180;
const INITIAL_CAMERA_PITCH = 0.3;
const REAL_SCENE_CAMERA_PITCH = (56 * Math.PI) / 180;
const DEFAULT_CAMERA_FIELD_OF_VIEW = (50 * Math.PI) / 180;
const SPARK_RAD_CAMERA_FIELD_OF_VIEW = (75 * Math.PI) / 180;
const SPARK_RAD_GAUSSIAN_SUPPORT_RADIUS = Math.sqrt(8);
const SPARK_RAD_KERNEL_SIZE = Math.sqrt(0.3);
const SPARK_RAD_LEVEL_OF_DETAIL_SCALE = 1.5;
const RAD_CAMERA_SETTLE_DELAY_MILLISECONDS = 220;
const MAXIMUM_CAMERA_BOUND_SAMPLES = 8192;
const SPLAT_SORT_OPTIONS: readonly PanelSelectOption[] = [
  {value: 'global', label: 'Global depth sort'},
  {value: 'tile', label: 'Per-tile depth sort'},
  {value: 'none', label: 'Source order'}
];
const SPLAT_EXECUTION_OPTIONS: readonly PanelSelectOption[] = [
  {value: 'graph', label: 'WebGPU command graph'},
  {value: 'cpu', label: 'CPU depth ordering'}
];

const SPLAT_HARMONICS_DEGREES = [0, 1, 2, 3, 4] as const;
const SPLAT_HARMONICS_OPTIONS: readonly PanelSelectOption[] = SPLAT_HARMONICS_DEGREES.map(
  degree => ({
    value: String(degree),
    label: degree === 0 ? 'Degree 0 (base color)' : `Degree ${degree}`
  })
);

/** Execution path resolved from the current backend and optional comparison override. */
export type GaussianSplatExecutionMode = 'graph' | 'cpu';

/** User-visible quality state while RAD refinement advances in bounded CPU slices. */
type GaussianSplatRADQualityMode = 'interactive' | 'settling' | 'settled';

type GaussianSplatCameraState = {
  yaw: number;
  pitch: number;
  roll: number;
  distance: number;
  target: readonly [number, number, number];
  viewportWidth: number;
  viewportHeight: number;
};

type GaussianSplatCameraFrame = {
  up: [number, number, number];
  forward: [number, number, number];
  right: [number, number, number];
};

/** Uses GPU graph execution only on WebGPU unless the explicit CPU comparison is requested. */
export function getGaussianSplatExecutionMode(
  deviceType: Device['type'],
  locationSearch = ''
): GaussianSplatExecutionMode {
  return deviceType === 'webgpu' && new URLSearchParams(locationSearch).get('renderer') !== 'cpu'
    ? 'graph'
    : 'cpu';
}

export default class GaussianSplatsAnimationLoopTemplate extends AnimationLoopTemplate {
  static info = makeExamplePanelHostHtml();
  static props = {useDevicePixels: true};

  readonly device: Device;
  renderer: SplatRenderer | GPUSplatGraphRenderer | GPUPagedSplatRenderer;
  readonly batches: GPUSplatData[];

  private readonly executionMode: GaussianSplatExecutionMode;
  /** Records graph and trace data for the shared InfoBox panels. */
  private readonly diagnostics?: GPUGraphDiagnostics;
  /** Owns the Settings, GPU Graph, and GPU Trace tabs. */
  private panels?: ExamplePanelManager;
  private readonly renderProfile: GaussianSplatRenderProfile;
  private graphFallbackReason: string | undefined;
  private readonly localLoadersConfiguration: LocalGaussianSplatLoadersConfiguration | undefined;
  private readonly cameraFieldOfView: number;
  private readonly clearColor: [number, number, number, number];
  private canvas: HTMLCanvasElement | null = null;
  private controlDisposers: Array<() => void> = [];
  private sourceBatchIndex = 1;
  private frameIndex = 0;
  private startTimeMilliseconds: number | null = null;
  private cameraTarget: [number, number, number] = [0, 0, 0];
  private gltfWorldMatrix: Matrix4 | undefined;
  private readonly cameraFrame: GaussianSplatCameraFrame;
  private cameraSceneRadius = INITIAL_CAMERA_DISTANCE / 2;
  private cameraHomeDistance = INITIAL_CAMERA_DISTANCE;
  private cameraHomeYaw = INITIAL_CAMERA_YAW;
  private cameraHomePitch = INITIAL_CAMERA_PITCH;
  private hasManualCameraInteraction = false;
  private needsRedraw = true;
  private previousCameraState: GaussianSplatCameraState | undefined;
  private readonly renderedBatchRevisions: number[] = [];
  private expectedSplatCount = GAUSSIAN_SPLAT_BATCH_COUNT * GAUSSIAN_SPLATS_PER_BATCH;
  private expectedBatchCount = GAUSSIAN_SPLAT_BATCH_COUNT;
  private loadedSplatCount = 0;
  private autoOrbit = true;
  /** Owns the optional depth-interval rendering path. */
  private glassPane?: GaussianSplatGlassPane;
  /** Whether the selected scene can use the WebGPU glass renderer. */
  private readonly supportsGlassPane: boolean;
  private orbitControls: OrbitControls | null = null;
  private loadAbortController: AbortController | null = null;
  private radSceneController: GaussianSplatRADSceneController | null = null;
  private radWorkerDecoder: GaussianSplatRADWorkerDecoder | undefined;
  private radCameraSettleTimeout: ReturnType<typeof setTimeout> | undefined;
  private isRADCameraInteracting = false;
  private radQualityMode: GaussianSplatRADQualityMode = 'settled';
  private hierarchyView: SplatHierarchyView | undefined;
  private loadingProgress: LocalGaussianSplatLoadProgress | undefined;
  private loadingError: string | undefined;
  private isLoading = false;
  private isFinalized = false;

  constructor({
    device,
    width,
    height,
    defaultScene
  }: AnimationProps & {defaultScene?: GaussianSplatSourceCatalogEntry['id']}) {
    super();
    this.device = device;
    this.renderProfile = makeGaussianSplatRenderProfile(
      getExampleRuntimeEnvironment(window, navigator)
    );
    this.executionMode = getGaussianSplatExecutionMode(
      device.type,
      typeof window === 'undefined' ? '' : window.location.search
    );
    const isCompatibilityDevice = device.info.featureLevel === 'compatibility';
    if (isCompatibilityDevice) {
      const limits = device.limits;
      let supportsRenderer: boolean;

      switch (this.executionMode) {
        case 'graph':
          supportsRenderer =
            limits.maxStorageBuffersInVertexStage >= 2 &&
            limits.maxStorageBuffersPerShaderStage >= 8 &&
            limits.maxComputeInvocationsPerWorkgroup >= 256 &&
            limits.maxComputeWorkgroupSizeX >= 256;
          break;

        case 'cpu':
          supportsRenderer = limits.maxStorageBuffersInVertexStage >= 8;
          break;
      }

      if (!supportsRenderer) {
        throw new Error(
          'The WebGPU device limits are insufficient for the Gaussian splat renderer.'
        );
      }
    }
    this.diagnostics = this.executionMode === 'graph' ? new GPUGraphDiagnostics() : undefined;
    this.localLoadersConfiguration = getLocalGaussianSplatLoadersConfiguration(
      defaultScene,
      this.renderProfile.maxResidentSplatCount
    );
    this.supportsGlassPane =
      device.type === 'webgpu' &&
      !isCompatibilityDevice &&
      (!this.localLoadersConfiguration || this.localLoadersConfiguration.sceneId === 'cat');
    const isRADScene = this.localLoadersConfiguration?.sourceFormat === 'RAD';
    this.clearColor =
      this.localLoadersConfiguration?.sceneId === 'coit' ? COIT_CLEAR_COLOR : CLEAR_COLOR;
    this.cameraFieldOfView = isRADScene
      ? SPARK_RAD_CAMERA_FIELD_OF_VIEW
      : DEFAULT_CAMERA_FIELD_OF_VIEW;
    this.cameraFrame = makeGaussianSplatCameraFrame(
      this.localLoadersConfiguration?.up ?? [0, 1, 0]
    );
    if (
      this.localLoadersConfiguration?.upAxis === 'y' &&
      this.localLoadersConfiguration.sceneId !== 'cat'
    ) {
      this.cameraHomePitch = REAL_SCENE_CAMERA_PITCH;
    }
    if (this.localLoadersConfiguration?.sceneId === 'cat') {
      this.cameraHomeYaw = 0;
      this.cameraHomePitch = 0.1;
    }
    if (this.localLoadersConfiguration?.camera) {
      const {position, target} = this.localLoadersConfiguration.camera;
      this.cameraTarget = [...target];
      const cameraOffset: [number, number, number] = [
        position[0] - target[0],
        position[1] - target[1],
        position[2] - target[2]
      ];
      this.cameraHomeDistance = Math.hypot(...cameraOffset);
      this.cameraHomeYaw = Math.atan2(
        dotGaussianSplatVectors(cameraOffset, this.cameraFrame.right),
        dotGaussianSplatVectors(cameraOffset, this.cameraFrame.forward)
      );
      this.cameraHomePitch = Math.asin(
        clamp(
          dotGaussianSplatVectors(cameraOffset, this.cameraFrame.up) / this.cameraHomeDistance,
          -1,
          1
        )
      );
    }
    const firstBatch = this.localLoadersConfiguration
      ? undefined
      : makeGPUSplatData(device, makeGaussianSplatSource(0));
    this.batches = firstBatch ? [firstBatch] : [];
    this.loadedSplatCount = firstBatch?.length ?? 0;
    if (this.localLoadersConfiguration) {
      this.expectedSplatCount = this.localLoadersConfiguration.expectedSplatCount ?? 0;
      this.expectedBatchCount = this.localLoadersConfiguration.expectedBatchCount ?? 0;
      this.autoOrbit = false;
      this.isLoading = true;
    }
    const rendererProps: SplatRendererProps = {
      data: firstBatch,
      viewportSize: [Math.max(width, 1), Math.max(height, 1)],
      sortMode: 'global',
      radiusScale: isRADScene ? 1 : 1.35,
      alphaScale: isRADScene ? 1 : 0.9,
      alphaCutoff: isRADScene ? 0.5 / 255 : 1 / 255,
      gaussianSupportRadius: isRADScene ? SPARK_RAD_GAUSSIAN_SUPPORT_RADIUS : 3,
      kernel2DSize: isRADScene ? SPARK_RAD_KERNEL_SIZE : 0.35,
      maxScreenSpaceSplatSize: isRADScene ? 512 : 1024,
      ...(isRADScene ? {toneMapping: 'none'} : {})
    };
    this.renderer =
      this.executionMode === 'graph'
        ? this.localLoadersConfiguration?.sourceFormat === 'RAD'
          ? new GPUPagedSplatRenderer(device, {
              ...rendererProps,
              clearColor: this.clearColor,
              lodOpacity: true
            })
          : new GPUSplatGraphRenderer(device, {
              ...rendererProps,
              clearColor: this.clearColor,
              expectedSplatCount:
                this.localLoadersConfiguration?.maxResidentSplatCount ??
                this.localLoadersConfiguration?.expectedSplatCount,
              expectedBatchCount: this.localLoadersConfiguration?.expectedBatchCount
            })
        : new SplatRenderer(device, rendererProps);
  }

  override async onInitialize({canvas}: AnimationProps): Promise<void> {
    if (typeof HTMLCanvasElement === 'undefined' || !(canvas instanceof HTMLCanvasElement)) {
      return;
    }

    this.canvas = canvas;
    this.orbitControls = new OrbitControls(canvas, {
      target: this.cameraTarget,
      yaw: this.cameraHomeYaw,
      pitch: this.cameraHomePitch,
      distance: this.cameraHomeDistance,
      minDistance: this.localLoadersConfiguration?.camera
        ? Math.min(2.1, this.cameraHomeDistance * 0.25)
        : 2.1,
      maxDistance: Math.max(15, this.cameraHomeDistance * 3),
      minPitch: -1.32,
      maxPitch: 1.32,
      rotateSpeed: -0.006,
      pitchSpeed: -0.005,
      enableRotate: true,
      autoRotate: this.autoOrbit,
      autoRotateSpeed: 0.12,
      onInteractionStart: this.handleCameraInteraction
    });
    canvas.setAttribute('aria-label', 'Interactive 3D Gaussian splat observatory');
    canvas.addEventListener('dblclick', this.handleDoubleClick);

    const glassSetting = new URLSearchParams(window.location.search).get('glass');
    if (
      this.supportsGlassPane &&
      (glassSetting === '1' ||
        (glassSetting === null && this.localLoadersConfiguration?.sceneId === 'cat'))
    ) {
      this.glassPane = new GaussianSplatGlassPane(this.device);
    }
    this.panels = new ExamplePanelManager({
      panel: makeExampleTabbedPanel({
        id: 'gaussian-splat-panels',
        panels: [
          makeHtmlCustomPanel({
            id: 'gaussian-splat-settings',
            title: 'Settings',
            html: makeGaussianSplatInfoHtml(),
            onRender: panel => {
              this.installPanelControls(panel);
              this.updatePanel();
              return () => this.removePanelControls();
            }
          }),
          ...(this.diagnostics
            ? [this.diagnostics.inspectorPanel.panel, this.diagnostics.tracePanel.panel]
            : [])
        ]
      })
    });
    this.panels.mount();

    if (this.localLoadersConfiguration) {
      void this.loadLocalSplatData(this.localLoadersConfiguration).catch(error => {
        if (this.isFinalized || isAbortError(error)) {
          return;
        }
        this.isLoading = false;
        this.loadingError =
          error instanceof Error ? error.message : 'Unable to load the Gaussian splat scene.';
        this.updatePanel();
      });
    }
  }

  override onRender({device, width, height, time}: AnimationProps): void {
    this.startTimeMilliseconds ??= time;
    const elapsedTimeMilliseconds = Math.max(time - this.startTimeMilliseconds, 0);
    const requestedBatchCount = Math.min(
      GAUSSIAN_SPLAT_BATCH_COUNT,
      Math.floor(elapsedTimeMilliseconds / BATCH_INTERVAL_MILLISECONDS) + 1
    );

    if (!this.localLoadersConfiguration) {
      while (this.sourceBatchIndex < requestedBatchCount) {
        const nextBatch = makeGPUSplatData(device, makeGaussianSplatSource(this.sourceBatchIndex));
        this.batches.push(nextBatch);
        this.appendRendererBatch(nextBatch);
        this.requestRedraw();
        this.loadedSplatCount += nextBatch.length;
        this.sourceBatchIndex++;
        this.updatePanel();
      }
    }

    this.orbitControls?.update(time);
    const cameraYaw = this.orbitControls?.yaw ?? this.cameraHomeYaw;
    const cameraPitch =
      (this.orbitControls?.pitch ?? this.cameraHomePitch) +
      (this.autoOrbit ? Math.sin(elapsedTimeMilliseconds * 0.00022) * 0.11 : 0);
    const cameraRoll = this.orbitControls?.roll ?? 0;
    const cameraDistance = this.orbitControls?.distance ?? this.cameraHomeDistance;
    const cameraState: GaussianSplatCameraState = {
      yaw: cameraYaw,
      pitch: cameraPitch,
      roll: cameraRoll,
      distance: cameraDistance,
      target: this.cameraTarget,
      viewportWidth: Math.max(width, 1),
      viewportHeight: Math.max(height, 1)
    };
    if (!hasSameCameraState(cameraState, this.previousCameraState)) {
      this.updateRendererCamera(cameraState);
      this.previousCameraState = {...cameraState, target: [...cameraState.target]};
      this.requestRedraw();
    }
    this.advanceSettledRADTraversal();

    const hasUpdatedBatches = this.batches.some(
      (batch, batchIndex) => batch.revision !== this.renderedBatchRevisions[batchIndex]
    );
    if (!this.needsRedraw && !this.autoOrbit && !this.glassPane && !hasUpdatedBatches) {
      return;
    }

    const activeRenderer = this.renderer;
    if (this.glassPane) {
      this.glassPane.draw(
        this.batches,
        activeRenderer.props,
        elapsedTimeMilliseconds,
        this.clearColor,
        {
          center: this.cameraTarget,
          scale: this.localLoadersConfiguration ? this.cameraSceneRadius / 3.5 : 1,
          zUp: this.localLoadersConfiguration?.upAxis === 'z'
        }
      );
    } else if (
      activeRenderer instanceof GPUSplatGraphRenderer ||
      activeRenderer instanceof GPUPagedSplatRenderer
    ) {
      try {
        const encoding = activeRenderer.encode(device.commandEncoder);
        if (!encoding) {
          this.needsRedraw = false;
          return;
        }
        const compiledGraph = activeRenderer.compiledGraph;
        if (compiledGraph) this.diagnostics?.record(compiledGraph, encoding);
      } catch (error) {
        if (activeRenderer instanceof GPUSplatGraphRenderer) {
          this.activateCpuRendererFallback(error);
        } else {
          this.loadingError =
            error instanceof Error ? error.message : 'The segmented RAD renderer is unavailable.';
          this.needsRedraw = false;
          this.updatePanel();
          return;
        }
      }
    }
    if (!this.glassPane && this.renderer instanceof SplatRenderer) {
      this.renderer.predraw(device.commandEncoder);
      const renderPass = device.beginRenderPass({clearColor: this.clearColor, clearDepth: 1});
      this.renderer.draw(renderPass);
      renderPass.end();
    }
    this.needsRedraw = false;
    this.renderedBatchRevisions.length = this.batches.length;
    for (let batchIndex = 0; batchIndex < this.batches.length; batchIndex++) {
      this.renderedBatchRevisions[batchIndex] = this.batches[batchIndex].revision;
    }

    this.frameIndex++;
    if (this.frameIndex % 20 === 0) {
      this.updatePanel();
    }
  }

  override onFinalize(): void {
    this.isFinalized = true;
    if (this.radCameraSettleTimeout !== undefined) {
      clearTimeout(this.radCameraSettleTimeout);
      this.radCameraSettleTimeout = undefined;
    }
    this.loadAbortController?.abort();
    this.loadAbortController = null;
    if (this.canvas) {
      this.canvas.removeEventListener('dblclick', this.handleDoubleClick);
      this.orbitControls?.destroy();
      this.orbitControls = null;
      this.canvas = null;
    }

    this.panels?.finalize();
    this.diagnostics?.clear();

    // Rendering resources borrow the caller-owned source batches.
    this.glassPane?.destroy();
    this.renderer.destroy();
    this.radSceneController?.destroy();
    this.radSceneController = null;
    for (const batch of this.batches) {
      if (!batch.destroyed) {
        batch.destroy();
      }
    }
  }

  /** Loads a single glTF Gaussian instance into the existing showcase renderer. */
  private async loadGLTFSplatData(
    configuration: LocalGaussianSplatLoadersConfiguration
  ): Promise<void> {
    const signal = this.loadAbortController!.signal;
    const [{load}, {GLTFLoader}, {SPZLoader}, gltfModule, arrowModule] = await Promise.all([
      import('@loaders.gl/core'),
      import('@loaders.gl/scene/gltf'),
      import('@loaders.gl/splats/spz/bundled'),
      import('@luma.gl/engine/gltf'),
      import('@luma.gl/engine/arrow')
    ]);
    const loaded = await load(configuration.sourceUrl, [GLTFLoader, SPZLoader], {
      signal,
      splats: {shape: 'arrow', targetCoordinateSystem: 'LUF'}
    });
    signal.throwIfAborted();
    const gltf = gltfModule.postProcessGLTF(
      loaded as unknown as import('@luma.gl/engine/gltf').GLTFWithBuffers
    );
    if (
      gltf.meshes.length !== 1 ||
      gltf.meshes[0].primitives.length !== 1 ||
      !gltf.meshes[0].primitives[0].extensions?.KHR_gaussian_splatting
    ) {
      throw new Error(
        'The glTF showcase currently supports one Gaussian primitive without meshes.'
      );
    }
    const scenegraphs = gltfModule.createScenegraphsFromGLTF(this.device, gltf, {
      excludeGaussianSplatPrimitives: true
    });
    let groups: Awaited<ReturnType<typeof arrowModule.makeGPUSplatDataFromGLTFScene>> = [];
    try {
      groups = await arrowModule.makeGPUSplatDataFromGLTFScene(this.device, gltf, {signal});
      const instances = arrowModule.getGLTFSplatSceneInstances(scenegraphs, groups);
      if (instances.length !== 1) {
        throw new Error('The glTF showcase currently requires one visible splat instance.');
      }
      const worldMatrix = new Matrix4(instances[0].worldMatrix);
      if (Math.abs(worldMatrix.determinant()) < 1e-12) {
        throw new Error('The glTF showcase requires an invertible node transform.');
      }
      signal.throwIfAborted();
      this.gltfWorldMatrix = worldMatrix;
      this.previousCameraState = undefined;
      const batches = groups[0]?.batches ?? [];
      if (!batches.length) throw new Error('The glTF scene does not contain any Gaussian splats.');
      for (const batch of batches) this.appendRendererBatch(batch);
      this.batches.push(...batches);
      this.loadedSplatCount = batches.reduce((count, batch) => count + batch.length, 0);
      groups = [];
      this.expectedSplatCount = this.loadedSplatCount;
      this.expectedBatchCount = this.batches.length;
      if (!this.hasManualCameraInteraction) this.fitCameraToBatches();
      this.isLoading = false;
      this.requestRedraw();
      this.updatePanel();
    } finally {
      try {
        if (groups.length && !(this.renderer instanceof GPUPagedSplatRenderer)) {
          this.renderer.setProps({data: []});
          this.gltfWorldMatrix = undefined;
          this.previousCameraState = undefined;
        }
      } finally {
        for (const group of groups) for (const batch of group.batches) batch.destroy();
        scenegraphs.destroy();
      }
    }
  }

  private async loadLocalSplatData(
    configuration: LocalGaussianSplatLoadersConfiguration
  ): Promise<void> {
    this.loadAbortController = new AbortController();
    if (configuration.sourceFormat === 'GLB') {
      await this.loadGLTFSplatData(configuration);
      return;
    }
    if (configuration.sourceFormat === 'RAD' && this.renderer instanceof GPUPagedSplatRenderer) {
      if (await this.loadAdaptiveRADScene(configuration)) {
        return;
      }
    }

    const source = loadLocalGaussianSplatArrowSources(configuration, {
      signal: this.loadAbortController.signal,
      onProgress: progress => {
        if (this.isFinalized) {
          return;
        }
        this.loadingProgress = progress;
        this.expectedSplatCount = progress.expectedSplatCount ?? this.expectedSplatCount;
        this.expectedBatchCount = progress.expectedBatchCount ?? this.expectedBatchCount;
        this.updatePanel();
      }
    });

    for await (const batch of makeGPUSplatDataFromArrowStream(this.device, source)) {
      if (this.isFinalized || this.loadAbortController.signal.aborted) {
        batch.destroy();
        break;
      }

      this.batches.push(batch);
      this.loadedSplatCount += batch.length;
      this.appendRendererBatch(batch);
      if (configuration.sceneId === 'cat') {
        // One compact scan supplies two objects at visibly different depths.
        const positions = new Float32Array(batch.source.positions);
        for (let index = 0; index < positions.length; index += 3) {
          positions[index] += 1.45;
          positions[index + 1] += 0.65;
        }
        const secondFigurine = makeGPUSplatData(this.device, {
          ...batch.source,
          positions,
          sourceBatchIndex: this.batches.length,
          rowIndexBase: this.loadedSplatCount
        });
        this.batches.push(secondFigurine);
        this.loadedSplatCount += secondFigurine.length;
        this.appendRendererBatch(secondFigurine);
      }
      this.expectedSplatCount = Math.max(this.expectedSplatCount, this.loadedSplatCount);
      this.requestRedraw();
      if (
        (this.batches.length === 1 || configuration.sceneId === 'cat') &&
        !this.hasManualCameraInteraction
      ) {
        this.fitCameraToBatches();
      }
      this.updatePanel();
      if (
        this.executionMode !== 'graph' ||
        !this.expectedSplatCount ||
        this.loadedSplatCount < this.expectedSplatCount
      ) {
        await waitForNextAnimationFrame();
      }
    }

    if (this.isFinalized || this.loadAbortController.signal.aborted) {
      return;
    }
    if (this.batches.length === 0) {
      throw new Error('The local Gaussian splat source does not contain any records.');
    }

    if (this.batches.length > 1 && !this.hasManualCameraInteraction) {
      this.fitCameraToBatches();
    }
    this.isLoading = false;
    this.expectedBatchCount =
      configuration.sceneId === 'cat'
        ? this.batches.length
        : (configuration.expectedBatchCount ?? this.batches.length);
    this.expectedSplatCount = Math.max(
      configuration.expectedSplatCount ?? 0,
      this.loadedSplatCount
    );
    this.updatePanel();
  }

  /** Keeps Spark's authored RAD hierarchy out-of-core and driven by the live camera frontier. */
  private async loadAdaptiveRADScene(
    configuration: LocalGaussianSplatLoadersConfiguration
  ): Promise<boolean> {
    const loadAbortController = this.loadAbortController;
    if (!loadAbortController || !(this.renderer instanceof GPUPagedSplatRenderer)) {
      return false;
    }

    const workerDecoder = createGaussianSplatRADWorkerDecoder(configuration, {
      maxWorkers: this.renderProfile.maxDecodeWorkers
    });
    this.radWorkerDecoder = workerDecoder;
    const pageSource = await openLocalGaussianSplatRADPageSource(configuration, {
      signal: loadAbortController.signal,
      maxConcurrentLoads: this.renderProfile.maxConcurrentPageLoads,
      ...(workerDecoder
        ? {
            decodePage: context => workerDecoder.decodePage(context),
            onDestroy: () => workerDecoder.destroy()
          }
        : {}),
      onProgress: progress => {
        if (!this.isFinalized) {
          this.loadingProgress = progress;
          this.expectedSplatCount = progress.expectedSplatCount ?? this.expectedSplatCount;
          this.expectedBatchCount = progress.expectedBatchCount ?? this.expectedBatchCount;
          this.updatePanel();
        }
      }
    }).catch(error => {
      workerDecoder?.destroy();
      if (this.radWorkerDecoder === workerDecoder) {
        this.radWorkerDecoder = undefined;
      }
      throw error;
    });
    if (this.isFinalized || loadAbortController.signal.aborted) {
      pageSource.destroy();
      return true;
    }
    if (!pageSource.metadata.lodTree) {
      pageSource.destroy();
      this.radWorkerDecoder = undefined;
      return false;
    }

    const lodOpacity = pageSource.metadata.splatEncoding?.lodOpacity === true;
    this.renderer.setProps({lodOpacity});
    this.expectedSplatCount = pageSource.metadata.count;
    this.expectedBatchCount = pageSource.metadata.chunks.length;
    this.radSceneController = new GaussianSplatRADSceneController({
      device: this.device,
      source: pageSource,
      maxResidentSplatCount:
        configuration.maxResidentSplatCount ?? Math.max(pageSource.metadata.count, 1),
      lodOpacity,
      lodSplatScale: SPARK_RAD_LEVEL_OF_DETAIL_SCALE,
      lodRenderScale: SPARK_RAD_LEVEL_OF_DETAIL_SCALE,
      coneFov0: 70,
      refinementHysteresis: 0.15,
      maxTraversalRows: this.renderProfile.maxTraversalRows,
      onFrontierChange: (frontier, stats) => {
        if (this.isFinalized || !(this.renderer instanceof GPUPagedSplatRenderer)) {
          return;
        }
        this.renderer.setFrontier(frontier);
        this.batches.splice(0, this.batches.length, ...frontier.map(entry => entry.data));
        this.loadedSplatCount = stats.activeRowCount;
        this.requestRedraw();
        this.updatePanel();
      },
      onPageLoad: (page, stats) => {
        if (this.isFinalized) {
          return;
        }
        if (stats.pageCount === 1 && !this.hasManualCameraInteraction) {
          this.batches.splice(0, this.batches.length, page.data);
          this.loadedSplatCount = page.data.length;
          this.fitCameraToBatches();
          const frontierBatches = this.radSceneController?.hierarchy.frontierBatches;
          if (stats.activePageCount > 0 && frontierBatches) {
            this.batches.splice(0, this.batches.length, ...frontierBatches);
            this.loadedSplatCount = stats.activeRowCount;
          }
        }
        this.requestRedraw();
        this.updatePanel();
      },
      onError: error => {
        if (!this.isFinalized && !isAbortError(error)) {
          this.loadingError = error instanceof Error ? error.message : 'RAD page loading failed.';
          this.updatePanel();
        }
      }
    });

    await this.radSceneController.start(this.hierarchyView);
    if (this.isFinalized || loadAbortController.signal.aborted) {
      return true;
    }
    this.isLoading = false;
    this.requestRedraw();
    this.updatePanel();
    return true;
  }

  /** Retains the source batch unchanged across portable, graph, and segmented GPU pipelines. */
  private appendRendererBatch(batch: GPUSplatData): void {
    if (this.renderer instanceof GPUPagedSplatRenderer) {
      this.renderer.setFrontier([
        ...this.renderer.pages,
        {id: `source:${batch.sourceBatchIndex}:${batch.rowIndexBase}`, data: batch}
      ]);
      return;
    }
    this.renderer.appendData(batch);
  }

  /** Keeps a captured scene usable when the selected WebGPU adapter cannot compile its graph. */
  private activateCpuRendererFallback(error: unknown): void {
    if (!(this.renderer instanceof GPUSplatGraphRenderer)) {
      return;
    }
    const previousRenderer = this.renderer;
    this.renderer = new SplatRenderer(this.device, {
      ...previousRenderer.props,
      data: this.batches
    });
    previousRenderer.destroy();
    this.diagnostics?.clear();
    this.graphFallbackReason =
      error instanceof Error ? error.message : 'The selected adapter cannot run the GPU graph.';
    this.updatePanel();
  }

  private updateRendererCamera(cameraState: GaussianSplatCameraState): void {
    const cosinePitch = Math.cos(cameraState.pitch);
    const sinePitch = Math.sin(cameraState.pitch);
    const cosineYaw = Math.cos(cameraState.yaw);
    const sineYaw = Math.sin(cameraState.yaw);
    const horizontalDistance = cosinePitch * cameraState.distance;
    const forwardDistance = cosineYaw * horizontalDistance;
    const rightDistance = sineYaw * horizontalDistance;
    const upwardDistance = sinePitch * cameraState.distance;
    const cameraPosition: [number, number, number] = [
      cameraState.target[0] +
        this.cameraFrame.forward[0] * forwardDistance +
        this.cameraFrame.right[0] * rightDistance +
        this.cameraFrame.up[0] * upwardDistance,
      cameraState.target[1] +
        this.cameraFrame.forward[1] * forwardDistance +
        this.cameraFrame.right[1] * rightDistance +
        this.cameraFrame.up[1] * upwardDistance,
      cameraState.target[2] +
        this.cameraFrame.forward[2] * forwardDistance +
        this.cameraFrame.right[2] * rightDistance +
        this.cameraFrame.up[2] * upwardDistance
    ];
    const cameraRight: [number, number, number] = [
      this.cameraFrame.right[0] * cosineYaw - this.cameraFrame.forward[0] * sineYaw,
      this.cameraFrame.right[1] * cosineYaw - this.cameraFrame.forward[1] * sineYaw,
      this.cameraFrame.right[2] * cosineYaw - this.cameraFrame.forward[2] * sineYaw
    ];
    const cameraUp: [number, number, number] = [
      this.cameraFrame.up[0] * cosinePitch -
        (this.cameraFrame.forward[0] * cosineYaw + this.cameraFrame.right[0] * sineYaw) * sinePitch,
      this.cameraFrame.up[1] * cosinePitch -
        (this.cameraFrame.forward[1] * cosineYaw + this.cameraFrame.right[1] * sineYaw) * sinePitch,
      this.cameraFrame.up[2] * cosinePitch -
        (this.cameraFrame.forward[2] * cosineYaw + this.cameraFrame.right[2] * sineYaw) * sinePitch
    ];
    const cosineRoll = Math.cos(cameraState.roll);
    const sineRoll = Math.sin(cameraState.roll);
    const rolledCameraUp: [number, number, number] = [
      cameraUp[0] * cosineRoll + cameraRight[0] * sineRoll,
      cameraUp[1] * cosineRoll + cameraRight[1] * sineRoll,
      cameraUp[2] * cosineRoll + cameraRight[2] * sineRoll
    ];
    const near = this.localLoadersConfiguration
      ? Math.max(Math.min(cameraState.distance * 0.02, this.cameraSceneRadius * 0.05), 0.001)
      : 0.1;
    const far = this.localLoadersConfiguration
      ? Math.max(cameraState.distance + this.cameraSceneRadius * 12, near * 100)
      : 80;
    const projectionMatrix = new Matrix4().perspective({
      fovy: this.cameraFieldOfView,
      aspect: cameraState.viewportWidth / cameraState.viewportHeight,
      near,
      far
    });
    const viewMatrix = new Matrix4().lookAt({
      eye: cameraPosition,
      center: cameraState.target,
      up: rolledCameraUp
    });
    const modelViewProjectionMatrix = new Matrix4(projectionMatrix).multiplyRight(viewMatrix);
    let rendererCameraPosition = cameraPosition;
    if (this.gltfWorldMatrix) {
      modelViewProjectionMatrix.multiplyRight(this.gltfWorldMatrix);
      const localCamera = new Matrix4(this.gltfWorldMatrix)
        .invert()
        .transformAsPoint(cameraPosition);
      rendererCameraPosition = [localCamera[0], localCamera[1], localCamera[2]];
    }
    const cameraProps: Pick<SplatRendererProps, 'modelViewProjectionMatrix' | 'viewportSize'> = {
      modelViewProjectionMatrix,
      viewportSize: [cameraState.viewportWidth, cameraState.viewportHeight]
    };
    this.renderer.setProps({...cameraProps, cameraPosition: rendererCameraPosition});
    this.hierarchyView = {
      cameraPosition,
      modelViewProjectionMatrix,
      viewportSize: [cameraState.viewportWidth, cameraState.viewportHeight],
      verticalFieldOfView: this.cameraFieldOfView
    };
    if (this.radSceneController) {
      this.updateRADCameraView(this.hierarchyView);
    }
  }

  /** Keeps camera motion responsive, then restores the detailed authored frontier after settling. */
  private updateRADCameraView(view: SplatHierarchyView): void {
    const sceneController = this.radSceneController;
    if (!sceneController || this.isFinalized) {
      return;
    }

    this.isRADCameraInteracting = true;
    this.radQualityMode = 'interactive';
    sceneController.update(view);
    this.scheduleRADCameraSettlement(sceneController);
  }

  /** Starts bounded settled refinement only after camera input has stopped changing. */
  private scheduleRADCameraSettlement(sceneController: GaussianSplatRADSceneController): void {
    if (this.radCameraSettleTimeout !== undefined) {
      clearTimeout(this.radCameraSettleTimeout);
    }
    this.radCameraSettleTimeout = setTimeout(() => {
      this.radCameraSettleTimeout = undefined;
      if (this.isFinalized || this.radSceneController !== sceneController) {
        return;
      }
      this.isRADCameraInteracting = false;
      this.radQualityMode = 'settling';
      this.requestRedraw();
      this.updatePanel();
    }, RAD_CAMERA_SETTLE_DELAY_MILLISECONDS);
  }

  /** Spends at most one honest RAD traversal slice per settled render tick. */
  private advanceSettledRADTraversal(): void {
    const sceneController = this.radSceneController;
    if (
      !sceneController ||
      this.isFinalized ||
      this.isRADCameraInteracting ||
      this.radQualityMode !== 'settling'
    ) {
      return;
    }
    if (sceneController.hasPendingTraversal) {
      sceneController.continueTraversal(this.renderProfile.maxTraversalRows);
      this.requestRedraw();
    }
    if (!sceneController.hasPendingTraversal && sceneController.pendingPageCount === 0) {
      this.radQualityMode = 'settled';
      this.updatePanel();
    }
  }

  private fitCameraToBatches(): void {
    if (this.loadedSplatCount === 0) {
      return;
    }

    const sampleStride = Math.max(
      1,
      Math.ceil(this.loadedSplatCount / MAXIMUM_CAMERA_BOUND_SAMPLES)
    );
    const sampledCoordinates: [number[], number[], number[]] = [[], [], []];
    for (const batch of this.batches) {
      const positions = batch.source.positions;
      for (
        let positionIndex = 0;
        positionIndex < positions.length;
        positionIndex += sampleStride * 3
      ) {
        const position = [
          positions[positionIndex],
          positions[positionIndex + 1],
          positions[positionIndex + 2]
        ];
        const worldPosition = this.gltfWorldMatrix
          ? this.gltfWorldMatrix.transformAsPoint(position)
          : position;
        const [positionX, positionY, positionZ] = worldPosition;
        if (
          Number.isFinite(positionX) &&
          Number.isFinite(positionY) &&
          Number.isFinite(positionZ)
        ) {
          sampledCoordinates[0].push(positionX);
          sampledCoordinates[1].push(positionY);
          sampledCoordinates[2].push(positionZ);
        }
      }
    }

    if (sampledCoordinates[0].length === 0) {
      return;
    }

    const center: [number, number, number] = [0, 0, 0];
    const extents: [number, number, number] = [0, 0, 0];
    const cameraBoundPercentile =
      this.localLoadersConfiguration &&
      this.localLoadersConfiguration.sceneId !== 'custom' &&
      this.localLoadersConfiguration.sceneId !== 'cat' &&
      !this.localLoadersConfiguration.camera
        ? 0.1
        : 0.02;
    for (let axisIndex = 0; axisIndex < 3; axisIndex++) {
      const coordinates = sampledCoordinates[axisIndex];
      coordinates.sort((left, right) => left - right);
      const lowerIndex = Math.floor((coordinates.length - 1) * cameraBoundPercentile);
      const upperIndex = Math.ceil((coordinates.length - 1) * (1 - cameraBoundPercentile));
      const minimum = coordinates[lowerIndex];
      const maximum = coordinates[upperIndex];
      center[axisIndex] = coordinates[Math.floor((coordinates.length - 1) / 2)];
      extents[axisIndex] = Math.max(maximum - minimum, 0);
    }

    this.cameraTarget = this.localLoadersConfiguration?.camera
      ? [...this.localLoadersConfiguration.camera.target]
      : center;
    this.cameraSceneRadius = Math.max(Math.hypot(...extents) / 2, 0.05);
    const fittedDistance = this.localLoadersConfiguration?.camera
      ? Math.hypot(
          ...this.localLoadersConfiguration.camera.position.map(
            (coordinate, axisIndex) => coordinate - this.cameraTarget[axisIndex]
          )
        )
      : Math.max(
          (this.cameraSceneRadius * 1.25) / Math.tan(this.cameraFieldOfView / 2),
          this.cameraSceneRadius * 1.5
        );
    this.cameraHomeDistance = fittedDistance;
    const minimumCameraDistance = Math.max(this.cameraSceneRadius * 0.02, 0.025);
    this.orbitControls?.setProps({
      target: this.cameraTarget,
      roll: 0,
      distance: fittedDistance,
      minDistance: this.localLoadersConfiguration?.camera
        ? Math.min(minimumCameraDistance, fittedDistance * 0.5)
        : minimumCameraDistance,
      maxDistance: Math.max(this.cameraSceneRadius * 12, fittedDistance * 3)
    });
    this.requestRedraw();
  }

  private installPanelControls(panel: HTMLElement): void {
    const descriptionElement = panel.querySelector<HTMLElement>(
      '[data-gaussian-splats-description]'
    );
    const sceneControl = panel.querySelector<HTMLElement>('[data-gaussian-splats-scene-control]');
    const sceneElement = panel.querySelector<HTMLElement>('[data-gaussian-splats-scene]');
    const executionControl = panel.querySelector<HTMLElement>(
      '[data-gaussian-splats-execution-control]'
    );
    const executionElement = panel.querySelector<HTMLElement>('[data-gaussian-splats-execution]');
    const sortElement = panel.querySelector<HTMLElement>('[data-gaussian-splats-sort]');
    const radiusElement = panel.querySelector<HTMLInputElement>('[data-gaussian-splats-radius]');
    const opacityElement = panel.querySelector<HTMLInputElement>('[data-gaussian-splats-opacity]');
    const orbitElement = panel.querySelector<HTMLInputElement>('[data-gaussian-splats-orbit]');
    if (this.localLoadersConfiguration && descriptionElement) {
      descriptionElement.textContent =
        this.localLoadersConfiguration.sceneId === 'cat'
          ? 'The moving pane tints splats behind it. Drag to orbit or scroll to zoom.'
          : this.localLoadersConfiguration.sceneId === 'coit'
            ? 'Explore Coit Tower and San Francisco with camera-prioritized Gaussian pages. Drag to orbit; pinch to zoom and twist to roll.'
            : this.localLoadersConfiguration.loaderMode === 'local'
              ? 'Complete Gaussian splat scenes streamed through the local loaders.gl 5 checkout. Drag to orbit; pinch to zoom and twist to roll.'
              : 'Complete Gaussian splat scenes streamed through loaders.gl 5. Drag to orbit; pinch to zoom and twist to roll.';
    }

    if (this.device.type === 'webgpu' && executionControl && executionElement) {
      executionControl.hidden = false;
      executionControl.style.display = 'grid';
      render(
        h(PanelSelect, {
          ariaLabel: 'Execution pipeline',
          value: this.executionMode,
          options: SPLAT_EXECUTION_OPTIONS,
          onChange: value => {
            const nextUrl = new URL(window.location.href);
            if (value === 'cpu') {
              nextUrl.searchParams.set('renderer', 'cpu');
            } else {
              nextUrl.searchParams.delete('renderer');
            }
            window.location.assign(nextUrl.toString());
          }
        }),
        executionElement
      );
      this.controlDisposers.push(() => render(null, executionElement));
    }

    const hasBundledLoaders = Boolean(window.__lumaGaussianSplatsLoaderBundleUrl);
    const hasLocalLoaders = Boolean(window.__lumaGaussianSplatsLocalLoadersRoot);
    if (sceneControl && sceneElement) {
      sceneControl.hidden = false;
      sceneControl.style.display = 'grid';
      const shouldUseLocalLoaders =
        this.localLoadersConfiguration?.loaderMode === 'local' ||
        (!hasBundledLoaders && hasLocalLoaders);
      const sceneOptions: PanelSelectOption[] = [
        {value: 'synthetic', label: 'Synthetic chromatic showcase'},
        ...GAUSSIAN_SPLAT_SOURCE_CATALOG.filter(
          source =>
            source.sourceUrl.endsWith('.spz') ||
            source.id === 'gltf-fixture' ||
            ((hasBundledLoaders || hasLocalLoaders) &&
              (shouldUseLocalLoaders || source.id !== 'fixture'))
        ).map(source => ({
          value: source.id,
          label: source.label
        }))
      ];
      if (
        this.localLoadersConfiguration &&
        !GAUSSIAN_SPLAT_SOURCE_CATALOG.some(
          source => source.id === this.localLoadersConfiguration?.sceneId
        )
      ) {
        sceneOptions.unshift({
          value: this.localLoadersConfiguration.sceneId,
          label: this.localLoadersConfiguration.sourceLabel
        });
      }
      render(
        h(PanelSelect, {
          ariaLabel: 'Gaussian splat scene',
          value: this.localLoadersConfiguration?.sceneId || 'synthetic',
          options: sceneOptions,
          onChange: value => {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.delete('mode');
            if (value === 'synthetic') {
              nextUrl.searchParams.set('loaders', 'synthetic');
              nextUrl.searchParams.delete('scene');
            } else {
              if (shouldUseLocalLoaders) {
                nextUrl.searchParams.set('loaders', 'local');
              } else {
                nextUrl.searchParams.delete('loaders');
              }
              nextUrl.searchParams.set('scene', String(value));
            }
            nextUrl.searchParams.delete('source');
            window.location.assign(nextUrl.toString());
          }
        }),
        sceneElement
      );
      this.controlDisposers.push(() => render(null, sceneElement));
    }

    const harmonicsControl = panel.querySelector<HTMLElement>(
      '[data-gaussian-splats-harmonics-control]'
    );
    const harmonicsElement = panel.querySelector<HTMLElement>('[data-gaussian-splats-harmonics]');
    if (
      this.localLoadersConfiguration?.sceneId === 'sparkling-water' &&
      harmonicsControl &&
      harmonicsElement
    ) {
      harmonicsControl.hidden = false;
      harmonicsControl.style.display = 'grid';
      const renderHarmonicsControl = (degree: SplatSphericalHarmonicsDegree): void => {
        render(
          h(PanelSelect, {
            ariaLabel: 'Spherical harmonics degree',
            value: String(degree),
            options: SPLAT_HARMONICS_OPTIONS,
            onChange: value => {
              const nextDegree = SPLAT_HARMONICS_DEGREES.find(
                degree => String(degree) === String(value)
              );
              if (nextDegree !== undefined) {
                this.renderer.setProps({sphericalHarmonicsDegree: nextDegree});
                this.requestRedraw();
                renderHarmonicsControl(nextDegree);
              }
            }
          }),
          harmonicsElement
        );
      };
      renderHarmonicsControl(this.renderer.props.sphericalHarmonicsDegree);
      this.controlDisposers.push(() => render(null, harmonicsElement));
    }

    if (sortElement) {
      const renderSortControl = (sortMode: SplatSortMode): void => {
        render(
          h(PanelSelect, {
            ariaLabel: 'Transparency ordering',
            value: sortMode,
            options:
              this.executionMode === 'graph'
                ? SPLAT_SORT_OPTIONS.filter(option => option.value === 'global')
                : SPLAT_SORT_OPTIONS,
            onChange: value => {
              const nextSortMode = getSplatSortMode(String(value));
              this.renderer.setProps({sortMode: nextSortMode});
              this.requestRedraw();
              renderSortControl(nextSortMode);
            }
          }),
          sortElement
        );
      };
      renderSortControl(this.renderer.props.sortMode);
      this.controlDisposers.push(() => render(null, sortElement));
    }

    if (radiusElement) {
      radiusElement.value = String(this.renderer.props.radiusScale);
      const radiusValue = panel.querySelector<HTMLElement>('[data-gaussian-splats-radius-value]');
      if (radiusValue) {
        radiusValue.textContent = `${this.renderer.props.radiusScale.toFixed(2)}×`;
      }
      this.listen(radiusElement, 'input', () => {
        const radiusScale = Number(radiusElement.value);
        this.renderer.setProps({radiusScale});
        this.requestRedraw();
        const radiusValue = panel.querySelector<HTMLElement>('[data-gaussian-splats-radius-value]');
        if (radiusValue) {
          radiusValue.textContent = `${radiusScale.toFixed(2)}×`;
        }
      });
    }

    if (opacityElement) {
      opacityElement.value = String(this.renderer.props.alphaScale);
      const opacityValue = panel.querySelector<HTMLElement>('[data-gaussian-splats-opacity-value]');
      if (opacityValue) {
        opacityValue.textContent = `${Math.round(this.renderer.props.alphaScale * 100)}%`;
      }
      this.listen(opacityElement, 'input', () => {
        const alphaScale = Number(opacityElement.value);
        this.renderer.setProps({alphaScale});
        this.requestRedraw();
        const opacityValue = panel.querySelector<HTMLElement>(
          '[data-gaussian-splats-opacity-value]'
        );
        if (opacityValue) {
          opacityValue.textContent = `${Math.round(alphaScale * 100)}%`;
        }
      });
    }

    const glassElement = panel.querySelector<HTMLInputElement>('[data-gaussian-splats-glass]');
    if (glassElement && this.supportsGlassPane) {
      const glassControl = glassElement.closest('label');
      if (glassControl) glassControl.hidden = false;
      glassElement.checked = Boolean(this.glassPane);
      this.listen(glassElement, 'change', () => {
        this.glassPane?.destroy();
        this.glassPane = glassElement.checked ? new GaussianSplatGlassPane(this.device) : undefined;
        this.requestRedraw();
        this.updatePanel();
      });
    }

    if (orbitElement) {
      orbitElement.checked = this.autoOrbit;
      this.listen(orbitElement, 'change', () => {
        this.autoOrbit = orbitElement.checked;
        this.orbitControls?.setAutoRotate(this.autoOrbit);
        this.requestRedraw();
      });
    }
  }

  /** Detaches listeners when the Settings panel unmounts. */
  private removePanelControls(): void {
    for (const dispose of this.controlDisposers) dispose();
    this.controlDisposers = [];
  }

  private listen(target: EventTarget, eventName: string, listener: EventListener): void {
    target.addEventListener(eventName, listener);
    this.controlDisposers.push(() => target.removeEventListener(eventName, listener));
  }

  private updatePanel(): void {
    if (typeof document === 'undefined' || this.isFinalized) {
      return;
    }

    for (const countElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-count]'
    )) {
      const expectedSplatCount = this.expectedSplatCount
        ? this.expectedSplatCount.toLocaleString()
        : this.isLoading
          ? '…'
          : this.loadedSplatCount.toLocaleString();
      countElement.textContent = `${this.loadedSplatCount.toLocaleString()} / ${expectedSplatCount}`;
    }
    for (const batchesElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-batches]'
    )) {
      const expectedBatchCount = this.expectedBatchCount
        ? Math.max(this.expectedBatchCount, this.batches.length).toLocaleString()
        : this.isLoading
          ? '…'
          : this.batches.length.toLocaleString();
      batchesElement.textContent = `${this.batches.length.toLocaleString()} / ${expectedBatchCount}`;
    }
    for (const backendElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-backend]'
    )) {
      backendElement.textContent = this.device.type === 'webgpu' ? 'WebGPU' : 'WebGL2';
    }
    for (const pipelineElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-pipeline]'
    )) {
      if (this.glassPane) {
        pipelineElement.textContent = 'Depth-interval compositing';
        continue;
      }
      pipelineElement.textContent = this.graphFallbackReason
        ? 'CPU fallback · graph unavailable'
        : this.renderer instanceof GPUPagedSplatRenderer
          ? this.renderer.compiledGraph
            ? `Segmented GPU · ${this.renderer.stats.segmentCount.toLocaleString()} segment${
                this.renderer.stats.segmentCount === 1 ? '' : 's'
              }`
            : 'Preparing segmented GPU graph…'
          : this.renderer instanceof GPUSplatGraphRenderer
            ? this.renderer.compiledGraph
              ? 'GPU command graph'
              : 'Compiling GPU graph…'
            : this.device.type === 'webgpu'
              ? 'CPU depth ordering'
              : 'WebGL2 fallback';
    }
    for (const pipelineErrorElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-pipeline-error]'
    )) {
      pipelineErrorElement.hidden = !this.graphFallbackReason;
      pipelineErrorElement.textContent = this.graphFallbackReason
        ? `GPU graph unavailable: ${this.graphFallbackReason}`
        : '';
    }
    for (const sourceElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-source]'
    )) {
      sourceElement.textContent = this.localLoadersConfiguration
        ? `${
            this.loadingProgress?.fallbackActive
              ? this.loadingProgress.sourceLabel
              : this.localLoadersConfiguration.sourceLabel
          } · ${this.localLoadersConfiguration.sourceFormat}`
        : 'Synthetic';
    }

    for (const progressElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-progress]'
    )) {
      progressElement.hidden = !this.localLoadersConfiguration;
      progressElement.style.display = this.localLoadersConfiguration ? 'grid' : 'none';
      const statusElement = progressElement.querySelector<HTMLElement>(
        '[data-gaussian-splats-progress-status]'
      );
      const detailElement = progressElement.querySelector<HTMLElement>(
        '[data-gaussian-splats-progress-detail]'
      );
      const progressBar = progressElement.querySelector<HTMLProgressElement>(
        '[data-gaussian-splats-progress-bar]'
      );
      const completionElement = progressElement.querySelector<HTMLElement>(
        '[data-gaussian-splats-progress-complete]'
      );
      const progress = this.loadingProgress;
      if (statusElement) {
        statusElement.textContent = this.loadingError
          ? 'Unable to load scene'
          : !this.isLoading
            ? this.radSceneController
              ? this.radWorkerDecoder?.mode === 'worker'
                ? 'Worker-decoded RAD paging'
                : 'RAD paging · main-thread fallback'
              : this.loadedSplatCount < this.expectedSplatCount
                ? 'Resident page window ready'
                : 'Scene loaded'
            : progress?.fallbackActive
              ? 'Loading GitHub scene fallback…'
              : progress?.phase === 'loaded'
                ? 'Preparing Gaussian splat batches…'
                : 'Downloading Gaussian splat scene…';
      }
      if (detailElement) {
        const detailParts: string[] = [];
        if (progress?.loadedBytes) {
          detailParts.push(
            progress.totalBytes
              ? `${formatByteCount(progress.loadedBytes)} / ${formatByteCount(progress.totalBytes)}`
              : formatByteCount(progress.loadedBytes)
          );
        }
        if (progress && progress.sourceCount > 1) {
          detailParts.push(
            `file ${Math.min(progress.sourceIndex + 1, progress.sourceCount)} / ${progress.sourceCount}`
          );
        }
        if (this.loadedSplatCount > 0) {
          detailParts.push(
            this.radSceneController
              ? `${this.loadedSplatCount.toLocaleString()} active rows · ${
                  this.radSceneController.hierarchy.residencyManager.stats.residentChunkCount
                } resident pages`
              : `${this.loadedSplatCount.toLocaleString()} splats ready`
          );
        }
        if (this.radSceneController && this.radWorkerDecoder?.mode === 'worker') {
          const {workerCount, completedDecodeCount} = this.radWorkerDecoder;
          detailParts.push(
            `${workerCount} background worker${workerCount === 1 ? '' : 's'} · ${completedDecodeCount.toLocaleString()} decoded page${completedDecodeCount === 1 ? '' : 's'}`
          );
        }
        detailElement.textContent = detailParts.join(' · ');
      }
      if (progressBar) {
        if (!this.isLoading && !this.loadingError) {
          progressBar.value = 1;
        } else if (progress?.totalBytes) {
          progressBar.value = clamp(progress.loadedBytes / progress.totalBytes, 0, 1);
        } else if (this.expectedSplatCount && this.loadedSplatCount) {
          progressBar.value = clamp(this.loadedSplatCount / this.expectedSplatCount, 0, 1);
        } else {
          progressBar.removeAttribute('value');
        }
      }
      if (completionElement) {
        completionElement.hidden = this.isLoading || Boolean(this.loadingError);
      }
    }

    const radDiagnostics = this.radSceneController?.diagnostics;
    for (const diagnosticsElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-rad-diagnostics]'
    )) {
      diagnosticsElement.hidden = !radDiagnostics;
      if (!radDiagnostics) {
        diagnosticsElement.textContent = '';
        continue;
      }
      const qualityLabel =
        this.radQualityMode === 'interactive'
          ? 'Interactive preview'
          : this.radQualityMode === 'settling'
            ? 'Refining detail'
            : 'Settled detail';
      const traversedRowCount = radDiagnostics.visibleRowCount + radDiagnostics.culledRowCount;
      const pendingPageCount = Math.max(
        radDiagnostics.requestedPageCount,
        radDiagnostics.pendingPageCount
      );
      diagnosticsElement.textContent = [
        qualityLabel,
        `${radDiagnostics.activeRowCount.toLocaleString()} active / ${radDiagnostics.maximumActiveRows.toLocaleString()} row budget`,
        `${traversedRowCount.toLocaleString()} rows visited`,
        `${radDiagnostics.residentSplatCount.toLocaleString()} resident rows in ${radDiagnostics.residentPageCount.toLocaleString()} pages`,
        pendingPageCount > 0 ? `${pendingPageCount.toLocaleString()} pages pending` : 'pages ready',
        `${radDiagnostics.fallbackRowCount.toLocaleString()} fallback rows`,
        `${radDiagnostics.lastTraversalDurationMilliseconds.toFixed(1)} ms last slice`
      ].join(' · ');
    }

    for (const errorElement of document.querySelectorAll<HTMLElement>(
      '[data-gaussian-splats-load-error]'
    )) {
      errorElement.hidden = !this.loadingError;
      errorElement.textContent = this.loadingError ?? '';
    }
  }

  private requestRedraw(): void {
    this.needsRedraw = true;
  }

  private readonly handleCameraInteraction = (): void => {
    this.hasManualCameraInteraction = true;
    this.requestRedraw();
  };

  private readonly handleDoubleClick = (): void => {
    this.orbitControls?.setProps({
      yaw: this.cameraHomeYaw,
      pitch: this.cameraHomePitch,
      roll: 0,
      distance: this.cameraHomeDistance
    });
  };
}

/** Starts the full showcase with the captured figurine pair. */
export class GaussianSplatsShowcase extends GaussianSplatsAnimationLoopTemplate {
  /** Selects the capture when no scene was supplied in the URL. */
  constructor(props: AnimationProps) {
    super({...props, defaultScene: 'cat'});
  }
}

function makeGaussianSplatCameraFrame(
  sourceUp: readonly [number, number, number]
): GaussianSplatCameraFrame {
  const upLength = Math.hypot(...sourceUp);
  const up: [number, number, number] =
    upLength > Number.EPSILON
      ? [sourceUp[0] / upLength, sourceUp[1] / upLength, sourceUp[2] / upLength]
      : [0, 1, 0];
  const reference: [number, number, number] = Math.abs(up[2]) < 0.95 ? [0, 0, 1] : [0, -1, 0];
  const alignment = dotGaussianSplatVectors(reference, up);
  const horizontal: [number, number, number] = [
    reference[0] - up[0] * alignment,
    reference[1] - up[1] * alignment,
    reference[2] - up[2] * alignment
  ];
  const horizontalLength = Math.hypot(...horizontal);
  const forward: [number, number, number] = [
    horizontal[0] / horizontalLength,
    horizontal[1] / horizontalLength,
    horizontal[2] / horizontalLength
  ];
  const right: [number, number, number] = [
    up[1] * forward[2] - up[2] * forward[1],
    up[2] * forward[0] - up[0] * forward[2],
    up[0] * forward[1] - up[1] * forward[0]
  ];
  return {up, forward, right};
}

function dotGaussianSplatVectors(
  firstVector: readonly [number, number, number],
  secondVector: readonly [number, number, number]
): number {
  return (
    firstVector[0] * secondVector[0] +
    firstVector[1] * secondVector[1] +
    firstVector[2] * secondVector[2]
  );
}

function hasSameCameraState(
  cameraState: GaussianSplatCameraState,
  previousCameraState: GaussianSplatCameraState | undefined
): boolean {
  return Boolean(
    previousCameraState &&
      cameraState.yaw === previousCameraState.yaw &&
      cameraState.pitch === previousCameraState.pitch &&
      cameraState.roll === previousCameraState.roll &&
      cameraState.distance === previousCameraState.distance &&
      cameraState.viewportWidth === previousCameraState.viewportWidth &&
      cameraState.viewportHeight === previousCameraState.viewportHeight &&
      cameraState.target.every(
        (coordinate, axisIndex) => coordinate === previousCameraState.target[axisIndex]
      )
  );
}

function formatByteCount(byteCount: number): string {
  if (byteCount < 1000) {
    return `${byteCount.toLocaleString()} B`;
  }
  if (byteCount < 1_000_000) {
    return `${(byteCount / 1000).toFixed(1)} KB`;
  }
  if (byteCount < 1_000_000_000) {
    return `${(byteCount / 1_000_000).toFixed(1)} MB`;
  }
  return `${(byteCount / 1_000_000_000).toFixed(1)} GB`;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function waitForNextAnimationFrame(): Promise<void> {
  return new Promise(resolve => {
    requestAnimationFrame(() => resolve());
  });
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function getSplatSortMode(value: string): SplatSortMode {
  switch (value) {
    case 'none':
    case 'tile':
      return value;
    default:
      return 'global';
  }
}
