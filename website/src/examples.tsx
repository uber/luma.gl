//

import React, {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';
import {
  DeviceTabs,
  ExampleHeader,
  ExampleLoadingIndicator,
  ExamplePage,
  getCanvasContainer,
  InfoBox,
  LumaExample,
  ReactExample,
  type ExampleDisplayProps,
  type LumaExampleProps,
  useStore
} from './react-luma';
import type {Device} from '@luma.gl/core/api';
import type {AnimationProps} from '@luma.gl/engine/api';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import type {GLTFScenegraphs} from '@luma.gl/engine/gltf';
import {getGLTFModelOptions, selectGLTFModelOption, type GLTFModelSource} from './components/gltf-model-options';

import {makeHtmlCustomPanel} from '../../examples/example-panels';
import type {RigidBodyScene} from '../../examples/experimental/gpu-rigid-body-world/scenes';
import type {GPUSortExampleHandle} from '../../examples/experimental/gpu-sort/src/app';
import type {GPUDataAnalysisExampleHandle} from '../../examples/experimental/gpu-data-analysis/src/app';
import type {GPGPUShowcaseHandle} from '../../examples/v10/gpgpu/src/app';
import type {ExternalWebGLContextHandle} from '../../examples/integrations/external-context/app';
import type {GaussianSplatSourceCatalogEntry} from '../../examples/showcase/gaussian-splats/local-loaders';
import {getErrorMessage, logError} from './react-luma/utils/error-utils';
import {startExclusiveExample} from './react-luma/utils/example-lifecycle';

const exampleConfig = {};

const loadAnimationApp = () => import('../../examples/api/animation/app');
const loadBlendingApp = () => import('../../examples/api/blending/app');
const loadBakedCornellBoxApp = () => import('../../examples/api/baked-cornell-box/app');
const loadLightmapBakingApp = () => import('../../examples/api/lightmap-baking/app');
const loadPBRShadowsApp = () => import('../../examples/api/pbr-shadows/app');
const loadPrefilteredEnvironmentApp = () => import('../../examples/api/prefiltered-environment/app');
const loadCubemapApp = () => import('../../examples/api/cubemap/app');
const loadArrowDggsPolygonsApp = () => import('../../examples/arrow/arrow-dggs-polygons/app');
const loadArrowColumnRendererApp = () => import('../../examples/arrow/arrow-columns/app');
const loadArrowMeshGeometryApp = () => import('../../examples/arrow/arrow-mesh-geometry/app');
const loadArrowGeoArrowApp = () => import('../../examples/arrow/arrow-geoarrow/app');
const loadArrowLinesApp = () => import('../../examples/arrow/arrow-lines/app');
const loadArrowFloat64PrecisionApp = () => import('../../examples/arrow/arrow-float64-precision/app');
const loadArrowPointRendererApp = () => import('../../examples/arrow/arrow-points/app');
const loadArrowFilteringApp = () => import('../../examples/arrow/arrow-filtering/app');
const loadArrowPolygonRendererApp = () => import('../../examples/arrow/arrow-polygons/app');
const loadBloomApp = () => import('../../examples/experimental/bloom/app');
const loadHTMLUIPrismApp = () => import('../../examples/experimental/html-ui-prism/app');
const loadGPUFrustumCullingApp = () => import('../../examples/experimental/gpu-frustum-culling/app');
const loadGPUParquetConstellationApp = () =>
  import('../../examples/experimental/gpu-parquet-constellation/app');
const loadSceneEffectsApp = () => import('../../examples/experimental/scene-effect-attachments/app');
const loadGPUSceneGraphApp = () => import('../../examples/experimental/gpu-scene-graph/app');
const loadGPUTraceSceneApp = () => import('../../examples/experimental/gpu-trace-scene/app');
const loadGPUTraceViewerApp = () => import('../../examples/experimental/gpu-trace-viewer/app');
const loadGPUGraphExplorerApp = () => import('../../examples/experimental/gpu-graph-explorer/app');
const loadGPUVolumeLabApp = () => import('../../examples/experimental/gpu-volume-lab/app');
const loadGPT2App = () => import('../../examples/experimental/gpt-2/app');
const loadVideoTextureApp = () => import('../../examples/api/video-texture/app');
const loadWebXRKaleidoscopeApp = () => import('../../examples/experimental/webxr-kaleidoscope/app');
const loadArrowParticlesApp = () => import('../../examples/arrow/arrow-particles/app');
const loadMultiCanvasApp = () => import('../../examples/api/multi-canvas/app');
const loadTexture3DApp = () => import('../../examples/api/texture-3d/app');
const loadTextureSamplingApp = () => import('../../examples/api/texture-sampling/app');
const loadTextureTesterApp = () => import('../../examples/api/texture-tester/app');
const loadHelloReactApp = () => import('../../examples/integrations/hello-react/app');
const loadDOFApp = () => import('../../examples/showcase/dof/app');
const loadAdvancedEffectsApp = () => import('../../examples/experimental/advanced-effects/app');
const loadDeferredRenderingApp = () => import('../../examples/experimental/deferred-rendering/app');
const loadFluidFoundryApp = () => import('../../examples/experimental/fluid-foundry/app');
const loadSpectralCausticsApp = () => import('../../examples/experimental/spectral-caustics/app');
const loadVolumetricFireForgeApp = () => import('../../examples/experimental/volumetric-fire-forge/app');
const loadVirtualGeometryCanyonApp = () => import('../../examples/experimental/virtual-geometry-canyon/app');
const loadShadowMapApp = () => import('../../examples/experimental/shadow-map/app');
const loadABufferApp = () => import('../../examples/experimental/a-buffer/app');
const loadGLTFApp = () => import('../../examples/gltf/asset-studio/app');
const loadGaussianSplatsApp = () => import('../../examples/showcase/gaussian-splats/app');
/** Loads the captured-scene default for the standalone website showcase. */
const loadGaussianSplatsShowcaseApp = async () => ({
  default: (await loadGaussianSplatsApp()).GaussianSplatsShowcase
});

const loadArrowTemporalStarfieldApp = () => import('../../examples/arrow/arrow-temporal-starfield/app');
const loadArrowTimeColumnsApp = () => import('../../examples/arrow/arrow-time-columns/app');
const loadArrowText2DApp = () => import('../../examples/arrow/arrow-text-2d/app');
const loadInstancingApp = () => import('../../examples/showcase/instancing/app');
const loadLightstormMegacityApp = () => import('../../examples/showcase/lightstorm-megacity/app');
const loadLLMNetworkApp = () => import('../../examples/showcase/llm-network/app');
const loadVectorFieldLabApp = () => import('../../examples/showcase/vector-field-lab/app');
const loadSpectralWaveLabApp = () => import('../../examples/showcase/spectral-wave-lab/app');
const loadQuantumStateStudioApp = () => import('../../examples/showcase/quantum-state-studio/app');
const loadTempestOceanApp = () => import('../../examples/showcase/tempest-ocean/app');
const loadRenderBundlesApp = () => import('../../examples/api/render-bundles/app');
const loadTextSpaceCrawlApp = () => import('../../examples/experimental/text-space-crawl/app');
const loadPersistenceApp = () => import('../../examples/showcase/persistence/app');
const loadPostprocessingApp = () => import('../../examples/showcase/postprocessing/app');
const loadAntialiasingApp = () => import('../../examples/experimental/antialiasing/app');
const loadGlobeApp = () => import('../../examples/showcase/globe/app');
const loadPacketSprayingApp = () => import('../../examples/showcase/packet-spraying/app');
const loadHelloTriangleGeometryApp = () => import('../../examples/tutorials/hello-triangle-geometry/app');
const loadHelloTriangleApp = () => import('../../examples/tutorials/hello-triangle/app');
const loadHelloCubeApp = () => import('../../examples/tutorials/hello-cube/app');
const loadTwoCubesApp = () => import('../../examples/tutorials/hello-two-cubes/app');
const loadInstancedCubesApp = () => import('../../examples/tutorials/hello-instanced-cubes/app');
const loadHelloInstancingApp = () => import('../../examples/tutorials/hello-instancing/app');
const loadGLTFFeatureApp = () => import('../../examples/gltf/features/app');
import {GLTF_FEATURE_PRESETS, type GLTFFeature} from '../../examples/gltf/features/presets';
import type {GLTFAudioFeature} from '../../examples/gltf/audio/presets';
const loadGLTFAudioApp = () => import('../../examples/gltf/audio/app');
const loadHelloGLTFApp = () => import('../../examples/tutorials/hello-gltf/app');
const loadLightingApp = () => import('../../examples/tutorials/lighting/app');
const loadShaderInjectionApp = () => import('../../examples/tutorials/shader-injection/app');
const loadShaderPluginsApp = () => import('../../examples/tutorials/shader-plugins/app');
const loadShaderModulesApp = () => import('../../examples/tutorials/shader-modules/app');
const loadSlangParticlesApp = () => import('../../examples/tutorials/slang-particles/app');
const loadSlangShadersApp = () => import('../../examples/tutorials/slang-shaders/app');
const loadTransformFeedbackApp = () => import('../../examples/tutorials/transform-feedback/app');
const loadTransformApp = () => import('../../examples/tutorials/transform/app');

const loadBillionPointSpatialAtlasExample = () =>
  import('../../examples/showcase/billion-point-spatial-atlas/app');
const loadMillionRowCrossfilterExample = () =>
  import('../../examples/showcase/million-row-crossfilter/app');
const loadRasterLabExample = () => import('../../examples/showcase/raster-lab/app');
const loadGPUSpatialTaxiExample = () => import('../../examples/deck/gpu-spatial-taxi/app');
const loadGPUGraphExplorerDeckExample = () => import('../../examples/deck/gpu-graph-explorer/app');
const loadFP64Example = () => import('../../examples/experimental/fp64/app');
const loadGPUSortExample = () => import('../../examples/experimental/gpu-sort/src/app');
const loadGPUDataAnalysisExample = () =>
  import('../../examples/experimental/gpu-data-analysis/src/app');
const loadGPGPUShowcaseExample = () => import('../../examples/v10/gpgpu/src/app');
const loadExternalContextExample = () =>
  import('../../examples/integrations/external-context/app');
const loadArrowPathLayerDeckExample = () => import('../../examples/deck/arrow-path-layer/app');
const loadArrowPolygonLayerDeckExample = () =>
  import('../../examples/deck/arrow-polygon-layer/app');
const loadArrowTextLayerDeckExample = () => import('../../examples/deck/arrow-text-layer/app');
const loadGPUCulledTraceDeckExample = () => import('../../examples/deck/gpu-culled-trace/app');

const subscribeToInactiveApplication = (_listener: () => void): (() => void) => () => {};

type WebsiteExampleProps = React.PropsWithChildren<
  ExampleDisplayProps & {
    panel?: boolean;
    showHeader?: boolean;
    showStats?: boolean;
    templateInfoPlacement?: 'header' | 'page';
  }
>;

type DeferredExampleModuleState<Module> = {
  module: Module | null;
  errorMessage: string | null;
};

function useDeferredExampleModule<Module>(
  loadModule: () => Promise<Module>,
  enabled = true
): DeferredExampleModuleState<Module> {
  const [moduleState, setModuleState] = useState<DeferredExampleModuleState<Module>>({
    module: null,
    errorMessage: null
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let isCancelled = false;
    const loadingTimeout = window.setTimeout(() => {
      void loadModule()
        .then(module => {
          if (!isCancelled) {
            setModuleState({module, errorMessage: null});
          }
        })
        .catch(error => {
          if (!isCancelled) {
            setModuleState({module: null, errorMessage: getErrorMessage(error)});
          }
        });
    }, 0);

    return () => {
      isCancelled = true;
      window.clearTimeout(loadingTimeout);
    };
  }, [enabled, loadModule]);

  return moduleState;
}

function DeferredGPUExampleStatus({
  title,
  description,
  errorMessage,
  embedded,
  embeddedHeight,
  style
}: {
  title: string;
  description: string;
  errorMessage?: string | null;
} & WebsiteExampleProps): React.JSX.Element {
  return (
    <ExamplePage
      embedded={embedded}
      embeddedHeight={embeddedHeight}
      runtimeState={errorMessage ? 'failed' : 'loading'}
      style={{
        background:
          'radial-gradient(ellipse at 22% 16%, rgba(56, 189, 248, 0.16), transparent 42%), #07101d',
        ...style
      }}
    >
      <div
        aria-live="polite"
        role={errorMessage ? 'alert' : 'status'}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'grid',
          alignContent: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: 32,
          color: '#f1f5f9',
          textAlign: 'center'
        }}
      >
        <span
          style={{
            color: '#7dd3fc',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.12em',
            textTransform: 'uppercase'
          }}
        >
          {errorMessage ? 'Unable to load GPU experience' : 'Preparing GPU experience'}
        </span>
        <strong style={{fontSize: 22, lineHeight: 1.2}}>{title}</strong>
        <span style={{maxWidth: 420, color: '#b6c5d7', fontSize: 14, lineHeight: 1.6}}>
          {errorMessage || description}
        </span>
      </div>
    </ExamplePage>
  );
}

type DeckExampleHandle = {
  finalize: () => void;
};
type CreateDeckExample = (
  parent: HTMLDivElement,
  options: {device: Device}
) =>
  | DeckExampleHandle
  | Promise<DeckExampleHandle>;

const createDeferredArrowPathLayerDeck: CreateDeckExample = (parent, options) =>
  loadArrowPathLayerDeckExample().then(({createArrowPathLayerDeck}) =>
    createArrowPathLayerDeck(parent, options)
  );
const createDeferredArrowPolygonLayerDeck: CreateDeckExample = (parent, options) =>
  loadArrowPolygonLayerDeckExample().then(({createArrowPolygonLayerDeck}) =>
    createArrowPolygonLayerDeck(parent, options)
  );
const createDeferredArrowTextLayerDeck: CreateDeckExample = (parent, options) =>
  loadArrowTextLayerDeckExample().then(({createArrowTextLayerDeck}) =>
    createArrowTextLayerDeck(parent, options)
  );
const createDeferredGPUCulledTraceDeck: CreateDeckExample = (parent, options) =>
  loadGPUCulledTraceDeckExample().then(({createGPUCulledTraceDeck}) =>
    createGPUCulledTraceDeck(parent, options)
  );

type DeckArrowLayerPanelProps = {
  id: string;
  title: string;
  devices?: Array<'webgpu' | 'webgl2'>;
};

async function makeDeckArrowLayerInfoPanel({id, title}: DeckArrowLayerPanelProps) {
  const {makeArrowExamplePanelHostHtml} = await import('../../examples/arrow/arrow-example-panels');
  return makeHtmlCustomPanel({
    id: `${id}-info`,
    title,
    html: makeArrowExamplePanelHostHtml()
  });
}

function DeckArrowLayerPanel({id, title, devices = ['webgpu', 'webgl2']}: DeckArrowLayerPanelProps) {
  const [panel, setPanel] = useState<Awaited<ReturnType<typeof makeDeckArrowLayerInfoPanel>>>();

  useEffect(() => {
    let isCancelled = false;
    void makeDeckArrowLayerInfoPanel({id, title})
      .then(nextPanel => {
        if (!isCancelled) {
          setPanel(nextPanel);
        }
      })
      .catch(error => {
        if (!isCancelled) {
          logError(`Failed to load ${id} Arrow inspection panel`, error);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [id, title]);

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        left: 0,
        zIndex: 20,
        padding: '12px 20px',
        pointerEvents: 'none'
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 12
        }}
      >
        <InfoBox
          id={id}
          title={title}
          sourcePath={`examples/deck/${id}/app.ts`}
          style={{pointerEvents: 'auto'}}
          panel={panel}
        />
        <DeviceTabs
          devices={devices}
          style={{flexShrink: 0, marginLeft: 'auto', pointerEvents: 'auto'}}
        />
      </div>
    </div>
  );
}

function DeckArrowLayerCanvas({
  createDeck,
  panel
}: {
  createDeck: CreateDeckExample;
  panel: DeckArrowLayerPanelProps;
}): React.ReactNode {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const device = useStore(state => state.device);
  const [runtimeState, setRuntimeState] = useState<'loading' | 'running' | 'failed'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !device) {
      return;
    }
    setRuntimeState('loading');
    setErrorMessage(null);

    const deviceCanvas = device.getDefaultCanvasContext().canvas;
    if (!(deviceCanvas instanceof HTMLCanvasElement)) {
      throw new Error('Website Deck examples require the shared device canvas to be an HTMLCanvasElement');
    }
    let isFinalized = false;
    let deck: DeckExampleHandle | null = null;
    const stopExclusiveExample = startExclusiveExample({
      start: async () => {
        Object.assign(deviceCanvas.style, {
          display: 'block',
          position: 'absolute',
          inset: '0',
          width: '100%',
          height: '100%'
        });
        container.replaceChildren(deviceCanvas);
        void device.lost.then(loss => {
          if (!isFinalized && loss.reason !== 'destroyed') {
            setErrorMessage(loss.message || 'The graphics device was lost while this example ran.');
            setRuntimeState('failed');
          }
        });
        deck = await createDeck(container, {device});
        if (!isFinalized) {
          setRuntimeState('running');
        }
      },
      stop: () => {
        isFinalized = true;
        deck?.finalize();
        deck = null;
        container.replaceChildren();
        getCanvasContainer().appendChild(deviceCanvas);
      },
      onError: error => {
        if (!isFinalized) {
          setErrorMessage(getErrorMessage(error));
          setRuntimeState('failed');
          logError(`Failed to initialize ${panel.id} Deck example`, error);
        }
      }
    });

    return () => {
      isFinalized = true;
      container.replaceChildren();
      stopExclusiveExample();
    };
  }, [createDeck, device, panel.id]);

  return (
    <div data-luma-example-state={runtimeState} style={{position: 'absolute', inset: 0}}>
      <div ref={containerRef} style={{position: 'absolute', inset: 0, overflow: 'hidden'}} />
      <DeckArrowLayerPanel {...panel} />
      {runtimeState === 'loading' ? <ExampleLoadingIndicator /> : null}
      {errorMessage ? (
        <div role="alert" style={{position: 'absolute', inset: 20, zIndex: 30}}>
          {errorMessage}
        </div>
      ) : null}
    </div>
  );
}

type DeckArrowLayerExampleProps = {
  embedded?: boolean;
};

const DECK_ARROW_LAYER_EMBEDDED_STYLE: React.CSSProperties = {
  boxSizing: 'border-box',
  height: '640px',
  minHeight: '640px',
  margin: '1rem 0 2rem',
  border: '1px solid var(--ifm-color-emphasis-300)',
  borderRadius: '8px',
  overflow: 'hidden'
};

export const DeckArrowPathLayerExample: React.FC<DeckArrowLayerExampleProps> = ({
  embedded = false
}) => (
  <ReactExample
    component={DeckArrowLayerCanvas}
    componentProps={{
      createDeck: createDeferredArrowPathLayerDeck,
      panel: {
        id: 'arrow-path-layer',
        title: 'Arrow Path Layer'
      }
    }}
    showStats={false}
    style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
  />
);

export const DeckArrowPolygonLayerExample: React.FC<DeckArrowLayerExampleProps> = ({
  embedded = false
}) => (
  <ReactExample
    component={DeckArrowLayerCanvas}
    componentProps={{
      createDeck: createDeferredArrowPolygonLayerDeck,
      panel: {
        id: 'arrow-polygon-layer',
        title: 'Arrow Polygon Layer'
      }
    }}
    showStats={false}
    style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
  />
);

export const DeckArrowTextLayerExample: React.FC<DeckArrowLayerExampleProps> = ({
  embedded = false
}) => (
  <ReactExample
    component={DeckArrowLayerCanvas}
    componentProps={{
      createDeck: createDeferredArrowTextLayerDeck,
      panel: {
        id: 'arrow-text-layer',
        title: 'Arrow Text Layer'
      }
    }}
    showStats={false}
    style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
  />
);

export const DeckGPUCulledTraceExample: React.FC<DeckArrowLayerExampleProps> = ({
  embedded = false
}) => (
  <ReactExample
    component={DeckArrowLayerCanvas}
    componentProps={{
      createDeck: createDeferredGPUCulledTraceDeck,
      panel: {
        id: 'gpu-culled-trace',
        title: 'GPU-Culled Trace with Arrow Text',
        devices: ['webgpu']
      }
    }}
    showStats={false}
    style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
  />
);

export const DeckGPUSpatialTaxiExample: React.FC<DeckArrowLayerExampleProps> = ({
  embedded = false
}) => {
  const {module, errorMessage} = useDeferredExampleModule(loadGPUSpatialTaxiExample);

  if (!module) {
    return (
      <DeferredGPUExampleStatus
        title="GPU Project + GPU Spatial Taxi Explorer"
        description="Loading the projection, spatial-query, and interactive map tools."
        errorMessage={errorMessage}
        embedded={embedded}
        style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
      />
    );
  }

  return (
    <ReactExample
      component={DeckArrowLayerCanvas}
      componentProps={{
        createDeck: module.createGPUSpatialTaxiDeck,
        panel: {
          id: 'gpu-spatial-taxi',
          title: 'GPU Project + GPU Spatial Taxi Explorer',
          devices: ['webgpu']
        }
      }}
      showStats={false}
      style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
    />
  );
};

/** Loads the optional deck.gl graph integration only when its WebGPU example is opened. */
export const DeckGPUGraphExplorerExample: React.FC<DeckArrowLayerExampleProps> = ({
  embedded = false
}) => {
  const {module, errorMessage} = useDeferredExampleModule(loadGPUGraphExplorerDeckExample);

  if (!module) {
    return (
      <DeferredGPUExampleStatus
        title="GPU Graph + deck.gl Network Explorer"
        description="Loading GPU graph analytics, progressive layout, and direct deck.gl layers."
        errorMessage={errorMessage}
        embedded={embedded}
        style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
      />
    );
  }

  return (
    <ReactExample
      component={DeckArrowLayerCanvas}
      componentProps={{
        createDeck: module.createGPUGraphExplorerDeck,
        panel: {
          id: 'gpu-graph-explorer',
          title: 'GPU Graph + deck.gl Network Explorer',
          devices: ['webgpu']
        }
      }}
      showStats={false}
      style={embedded ? DECK_ARROW_LAYER_EMBEDDED_STYLE : undefined}
    />
  );
};

type DeckArrowLayerExampleId = 'path' | 'polygon' | 'text';

const DECK_ARROW_LAYER_DOC_EXAMPLES: Array<{
  id: DeckArrowLayerExampleId;
  label: string;
  Example: React.FC<DeckArrowLayerExampleProps>;
}> = [
  {id: 'path', label: 'Paths', Example: DeckArrowPathLayerExample},
  {id: 'polygon', label: 'Polygons', Example: DeckArrowPolygonLayerExample},
  {id: 'text', label: 'Text', Example: DeckArrowTextLayerExample}
];

/** Embeds one live Arrow renderer example at a time in the luma.gl Arrow documentation. */
export const ArrowRenderingDocsExample: React.FC = () => {
  const [activeExampleId, setActiveExampleId] = useState<DeckArrowLayerExampleId>('path');
  const activeExample = DECK_ARROW_LAYER_DOC_EXAMPLES.find(
    example => example.id === activeExampleId
  )!;
  const ActiveExample = activeExample.Example;

  return (
    <section aria-label="Arrow rendering examples">
      <div className="docs-page-tabs" role="tablist" aria-label="Arrow renderers">
        {DECK_ARROW_LAYER_DOC_EXAMPLES.map(example => (
          <button
            key={example.id}
            className={
              example.id === activeExampleId
                ? 'docs-page-tabs__tab docs-page-tabs__tab--active'
                : 'docs-page-tabs__tab'
            }
            type="button"
            role="tab"
            aria-selected={example.id === activeExampleId}
            onClick={() => setActiveExampleId(example.id)}
          >
            {example.label}
          </button>
        ))}
      </div>
      <ActiveExample embedded />
    </section>
  );
};

const GPGPU_EXAMPLE_STYLE = `
  .gpgpu-showcase {
    box-sizing: border-box;
    min-height: 100%;
    padding: 22px;
    background: #f7f8fb;
    color: #16202f;
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }

  .gpgpu-showcase * {
    box-sizing: border-box;
  }

  .gpgpu-showcase h1 {
    margin: 0;
    font-size: 24px;
    line-height: 1.2;
    font-weight: 720;
  }

  .gpgpu-showcase .subtitle {
    max-width: 860px;
    margin: 8px 0 18px;
    color: #5b6678;
    font-size: 14px;
    line-height: 1.45;
  }

  .gpgpu-showcase .metadata-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(140px, 1fr));
    gap: 10px;
    margin-bottom: 16px;
  }

  .gpgpu-showcase .metric {
    border: 1px solid #d9dee8;
    border-radius: 8px;
    background: #fff;
    padding: 10px 12px;
  }

  .gpgpu-showcase .metric span,
  .gpgpu-showcase .header-cell small,
  .gpgpu-showcase .expression-note,
  .gpgpu-showcase .status {
    color: #697386;
    font-size: 12px;
  }

  .gpgpu-showcase .metric strong {
    display: block;
    margin-top: 3px;
    font-size: 16px;
    font-variant-numeric: tabular-nums;
  }

  .gpgpu-showcase .expression-panel {
    display: grid;
    gap: 8px;
    margin-bottom: 16px;
  }

  .gpgpu-showcase .expression-panel label {
    font-size: 13px;
    font-weight: 680;
  }

  .gpgpu-showcase .expression-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 108px auto;
    gap: 8px;
  }

  .gpgpu-showcase .expression-row input,
  .gpgpu-showcase .expression-row select,
  .gpgpu-showcase .expression-row button {
    border: 1px solid #cfd6e2;
    border-radius: 8px;
    background: #fff;
    color: inherit;
    font: 14px/1.4 ui-monospace, "SFMono-Regular", Consolas, monospace;
    padding: 9px 10px;
  }

  .gpgpu-showcase .expression-row input,
  .gpgpu-showcase .expression-row select {
    min-width: 0;
    width: 100%;
  }

  .gpgpu-showcase .expression-row button {
    min-width: 76px;
    background: #eef2f7;
    color: #7b8494;
  }

  .gpgpu-showcase .table-panel {
    min-width: 0;
    border: 1px solid #d9dee8;
    border-radius: 8px;
    overflow: hidden;
    background: #fff;
  }

  .gpgpu-showcase .table-row-grid {
    display: grid;
    grid-template-columns: var(
      --table-grid-template,
      112px minmax(300px, 1.2fr) minmax(120px, 0.45fr) minmax(320px, 1.25fr)
    );
  }

  .gpgpu-showcase .table-header-clip {
    border-bottom: 1px solid #d9dee8;
    background: #f2f5f9;
    overflow: hidden;
  }

  .gpgpu-showcase .table-header {
    will-change: transform;
  }

  .gpgpu-showcase .header-cell,
  .gpgpu-showcase .table-cell {
    min-width: 0;
    border-right: 1px solid #e4e8f0;
    padding: 8px 10px;
  }

  .gpgpu-showcase .header-cell:last-child,
  .gpgpu-showcase .table-cell:last-child {
    border-right: 0;
  }

  .gpgpu-showcase .header-cell span {
    display: block;
    font-size: 13px;
    font-weight: 720;
  }

  .gpgpu-showcase .header-cell small {
    display: block;
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .gpgpu-showcase .table-scroll {
    height: calc(100vh - 380px);
    min-height: 360px;
    overflow: auto;
    position: relative;
    contain: strict;
  }

  .gpgpu-showcase .row-layer {
    position: relative;
  }

  .gpgpu-showcase .data-row {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 34px;
  }

  .gpgpu-showcase .data-row .table-cell {
    height: 34px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-bottom: 1px solid #edf0f5;
    font: 12px/33px ui-monospace, "SFMono-Regular", Consolas, monospace;
    font-variant-numeric: tabular-nums;
  }

  .gpgpu-showcase .row-index {
    color: #596579;
    background: #fbfcfe;
  }

  .gpgpu-showcase .status {
    border-top: 1px solid #d9dee8;
    padding: 8px 10px;
    min-height: 30px;
  }

  @media (max-width: 760px) {
    .gpgpu-showcase {
      padding: 14px;
    }

    .gpgpu-showcase .metadata-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .gpgpu-showcase .table-row-grid {
      grid-template-columns: var(--table-grid-template, 96px 260px 120px 280px);
    }
  }
`;

// Showcase Examples

export const ANARIPlaygroundExample: React.FC<{embedded?: boolean}> = ({embedded}) => {
  const source = useBaseUrl('/standalone-examples/scene/playground.html');

  return (
    <ExamplePage embedded={embedded} embeddedHeight={420} style={{background: '#070913'}}>
      <iframe
        title="ANARI Scene Lab"
        src={source}
        allow="clipboard-write"
        style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}}
      />
    </ExamplePage>
  );
};

/** Embeds the Three.js integration example in documentation. */
export const ThreeIntegrationDocsExample: React.FC<{integration?: 'graph' | 'engine' | 'core' | 'deck'}> = ({integration = 'core'}) => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [runtimeState, setRuntimeState] = useState<'loading' | 'running' | 'failed'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if (event.data?.type === 'luma-example-ready') setRuntimeState('running');
      if (event.data?.type === 'luma-example-error') {
        setErrorMessage(String(event.data.message));
        setRuntimeState('failed');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);
  const path = integration === 'graph' ? 'gpu-graph-galaxy.html' : 'embed.html';
  const source = useBaseUrl('/standalone-examples/three/' + path);
  const query = '&integration=' + integration;
  return (
    <ExamplePage embedded embeddedHeight={360} runtimeState={runtimeState}>
      <iframe
        ref={frameRef}
        title={`Three.js ${integration} integration example`}
        onLoad={event => {
          const frameDocument = event.currentTarget.contentDocument;
          frameDocument?.addEventListener('wheel', wheelEvent => {
            if (wheelEvent.ctrlKey || wheelEvent.metaKey) return;
            wheelEvent.preventDefault();
            wheelEvent.stopImmediatePropagation();
            const scale = wheelEvent.deltaMode === 1 ? 16 : wheelEvent.deltaMode === 2 ? window.innerHeight : 1;
            window.scrollBy({left: wheelEvent.deltaX * scale, top: wheelEvent.deltaY * scale, behavior: 'instant'});
          }, {capture: true, passive: false});
        }}
        src={`${source}?embedded=1${query}`}
        allow="fullscreen"
        style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}}
      />
      {runtimeState === 'failed' ? <div role="alert" style={{position: 'absolute', inset: 20, color: 'white'}}>{errorMessage}</div> : null}
    </ExamplePage>
  );
};

export const GLTFExample: React.FC<WebsiteExampleProps & {
  extension?: 'KHR_materials_clearcoat' | 'KHR_materials_sheen' | 'KHR_materials_iridescence' | 'KHR_materials_anisotropy';
}> = ({extension, ...props}) => {
  const loadTemplate = useMemo(() => async () => {
    const {default: AssetStudioApp} = await loadGLTFApp();
    return {default: class ConfiguredAssetStudioApp extends AssetStudioApp {
      constructor(animationProps: AnimationProps) { super(animationProps, extension); }
    }};
  }, [extension]);
  const referenceDevice = getGLTFReferenceDeviceSelection();
  const materialTitles = {
    KHR_materials_clearcoat: 'glTF Clearcoat', KHR_materials_sheen: 'glTF Sheen',
    KHR_materials_iridescence: 'glTF Iridescence', KHR_materials_anisotropy: 'glTF Anisotropy'
  };

  return (
    <LumaExample
      id="asset-studio"
      title={extension ? materialTitles[extension] : 'glTF Asset Studio'}
      subtitle={extension ? `${extension} · published glTF assets` : 'Physical materials · animated characters · standards-native glTF'}
      directory="gltf"
      loadTemplate={loadTemplate}
      infoBoxAppearance="cinematic"
      config={exampleConfig}
      canvasContextProfile="high-dynamic-range"
      devices={referenceDevice ? [referenceDevice] : undefined}
      {...props}
    />
  );
};

/** Focused viewer: pass an explicit asset URL or a curated subset of Khronos sample names. */
export const GLTFModelExample: React.FC<
  WebsiteExampleProps & GLTFModelSource & {
    title?: string;
    animate?: boolean;
    materialVariant?: string;
    showVariants?: boolean;
    showEnvironmentLighting?: boolean;
    lighting?: import('@luma.gl/shaders/modules').LightingProps;
  }
> = ({modelUrl: sourceModelUrl, models, title = 'glTF model', animate = false, materialVariant, showVariants, showEnvironmentLighting = false, lighting, ...props}) => {
  const [environmentLighting, setEnvironmentLighting] = useState(true);
  const lightingRef = useRef(lighting);
  useEffect(() => {
    lightingRef.current = lighting;
  }, [lighting]);
  const embedded = props.embedded;
  const modelOptions = useMemo(() => getGLTFModelOptions(models, sourceModelUrl), [models, sourceModelUrl]);
  const [selectedModelUrl, setSelectedModelUrl] = useState('');
  const selectedModel = selectGLTFModelOption(modelOptions, selectedModelUrl);
  const modelUrl = selectedModel?.url || '';
  const [loadedModel, setLoadedModel] = useState<{
    modelUrl: string;
    scenegraphs: GLTFScenegraphs;
  } | null>(null);
  const [selectedVariant, setSelectedVariant] = useState(materialVariant || '');
  const scenegraphs = loadedModel?.modelUrl === modelUrl ? loadedModel.scenegraphs : null;

  useEffect(() => {
    if (!scenegraphs) {
      return;
    }
    if (materialVariant) {
      scenegraphs.variants.selectVariant(materialVariant);
    } else {
      scenegraphs.variants.resetVariant();
    }
    setSelectedVariant(materialVariant || '');
  }, [materialVariant, scenegraphs]);

  useEffect(() => {
    if (!showEnvironmentLighting || !scenegraphs) return;
    const materials = new Set(scenegraphs.materials);
    for (const scene of scenegraphs.scenes) {
      scene.traverse(node => {
        if (node instanceof ModelNode && node.model.material) materials.add(node.model.material);
      });
    }
    for (const material of materials) {
      material.setProps({pbrMaterial: {IBLenabled: environmentLighting}});
    }
  }, [scenegraphs, showEnvironmentLighting, environmentLighting, selectedVariant, materialVariant]);

  const loadModelTemplate = useMemo(
    () => async () => {
      const {default: GLTFViewer} = await loadHelloGLTFApp();
      const Spinner = embedded ? (await import('@luma.gl/engine/models')).Spinner3DModel : undefined;
      return {
        default: class extends GLTFViewer {
          constructor(animationProps: AnimationProps) {
            super(animationProps, {
              modelUrl,
              animate,
              comparisonView: embedded,
              studioLighting: showEnvironmentLighting,
              get lighting() {
                return lightingRef.current;
              },
              createLoadingModel: Spinner ? device => new Spinner(device) : undefined,
              loaderOptions: {gltf: {
                // The material shader applies authored transforms on the original UV set.
                excludeExtensions: ['KHR_texture_transform'],
                ...(embedded && window.matchMedia('(pointer: coarse)').matches
                  ? {streamGLB: true, maxTextureDimension: 1024} : {})
              }},
              onLoad: loadedScenegraphs => setLoadedModel({modelUrl, scenegraphs: loadedScenegraphs}),
              onUnload: unloadedScenegraphs =>
                setLoadedModel(current =>
                  current?.scenegraphs === unloadedScenegraphs ? null : current
                )
            });
          }
        }
      };
    },
    [modelUrl, animate, embedded, showEnvironmentLighting]
  );

  if (!selectedModel) {
    return null;
  }

  return (
    <>
      {showEnvironmentLighting && (
        <label className="margin-bottom--sm">
          <input type="checkbox" checked={environmentLighting} onChange={event => setEnvironmentLighting(event.target.checked)} />{' '}
          Environment lighting
        </label>
      )}
      {modelOptions.length > 1 ? (
        <div className="margin-bottom--sm">
          <label>
            Sample model{' '}
            <select value={modelUrl} onChange={event => setSelectedModelUrl(event.target.value)}>
              {modelOptions.map(model => (
                <option key={model.url} value={model.url}>{model.name}</option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      {showVariants && scenegraphs && scenegraphs.variants.names.length > 0 ? (
        <div className="margin-bottom--sm">
          <label>
            Material variant{' '}
            <select
              value={selectedVariant}
              onChange={event => {
                const variantName = event.target.value;
                if (variantName) {
                  scenegraphs.variants.selectVariant(variantName);
                } else {
                  scenegraphs.variants.resetVariant();
                }
                setSelectedVariant(variantName);
              }}
            >
              <option value="">Original</option>
              {scenegraphs.variants.names.map(variantName => (
                <option key={variantName} value={variantName}>
                  {variantName}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      <LumaExample
        key={modelUrl}
        id="hello-gltf"
        title={title}
        directory="tutorials"
        loadTemplate={loadModelTemplate}
        config={exampleConfig}
        canvasContextProfile="high-dynamic-range"
        {...props}
      >
        {props.children}
        <GLTFSampleViewerLink modelUrl={modelUrl} />
      </LumaExample>
    </>
  );
};

function getGLTFReferenceDeviceSelection(): NonNullable<LumaExampleProps['devices']>[number] | null {
  if (
    typeof window === 'undefined' ||
    new URLSearchParams(window.location.search).get('gltf-reference') !== '1'
  ) {
    return null;
  }

  const deviceType = window.localStorage.getItem('luma-device-type');
  switch (deviceType) {
    case 'webgpu-core':
    case 'webgpu-core-max':
    case 'webgpu-compatibility':
      return deviceType;
    case 'webgl':
      return 'webgl2';
    default:
      return null;
  }
}

export const GaussianSplatsExample: React.FC<WebsiteExampleProps> = props => {
  if (typeof window !== 'undefined') {
    delete window.__lumaGaussianSplatsLoaderBundleUrl;
  }

  return (
    <LumaExample
      id="gaussian-splats"
      title="Gaussian Splats"
      subtitle="Moving glass and Gaussian splat compositing"
      directory="showcase"
      devices={['webgpu', 'webgl2']}
      compatibilityFeatureLevel="compatibility-max"
      loadTemplate={loadGaussianSplatsShowcaseApp}
      config={exampleConfig}
      canvasContextProfile="high-dynamic-range"
      showStats
      {...props}
    />
  );
};

export const GaussianSplatViewerExample: React.FC<
  WebsiteExampleProps & {defaultScene?: GaussianSplatSourceCatalogEntry['id']}
> = ({defaultScene, ...props}) => {
  const loaderBundleUrl = useBaseUrl('/standalone-examples/gaussian-splats/loaders-gl.mjs');
  const loadAnimationTemplate = useMemo(
    () => async () => {
      const {default: GaussianSplatsApp} = await loadGaussianSplatsApp();
      const makeAnimationTemplate = () => {
        if (!defaultScene) {
          return GaussianSplatsApp;
        }

        return class GaussianSplatSceneAnimationTemplate extends GaussianSplatsApp {
          constructor(animationProps: AnimationProps) {
            super({...animationProps, defaultScene});
          }
        };
      };
      return {default: makeAnimationTemplate()};
    },
    [defaultScene]
  );

  if (typeof window !== 'undefined') {
    window.__lumaGaussianSplatsLoaderBundleUrl = loaderBundleUrl;
  }

  return (
    <LumaExample
      id="gaussian-splat-viewer"
      title="Gaussian Splat Viewer"
      subtitle="Captured scenes and camera-driven, worker-decoded RAD landscapes"
      directory="showcase"
      sourcePath="examples/showcase/gaussian-splats/app.ts"
      devices={['webgpu', 'webgl2']}
      compatibilityFeatureLevel="compatibility-max"
      loadTemplate={loadAnimationTemplate}
      config={exampleConfig}
      canvasContextProfile="high-dynamic-range"
      showStats
      {...props}
    />
  );
};

export const InstancingExample: React.FC = props => (
  <LumaExample
    id="instancing"
    directory="showcase"
    loadTemplate={loadInstancingApp}
    config={exampleConfig}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const LightstormMegacityExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="lightstorm-megacity"
    title="Lightstorm Megacity"
    subtitle="GPU-driven city at data scale"
    directory="showcase"
    devices={['webgpu']}
    loadTemplate={loadLightstormMegacityApp}
    config={exampleConfig}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const VectorFieldLabExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="vector-field-lab"
    title="Vector Field Lab"
    subtitle="Orbit linked 3D gradient, divergence, curl, and Laplacian volumes"
    directory="showcase"
    devices={['webgpu']}
    loadTemplate={loadVectorFieldLabApp}
    config={exampleConfig}
    {...props}
  />
);

export const SpectralWaveLabExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="spectral-wave-lab"
    title="Spectral Dynamics Lab"
    subtitle="One GPU wave state in synchronized physical and Fourier views"
    directory="showcase"
    devices={['webgpu']}
    loadTemplate={loadSpectralWaveLabApp}
    config={exampleConfig}
    {...props}
  />
);

export const LLMNetworkExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="llm-network"
    title="Inside a Transformer"
    subtitle="Follow tokens through attention, hidden layers, and next-token prediction"
    directory="showcase"
    devices={['webgpu']}
    loadTemplate={loadLLMNetworkApp}
    config={exampleConfig}
    {...props}
  />
);

export const QuantumStateStudioExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="quantum-state-studio"
    title="Quantum State Studio"
    subtitle="GPU-resident state vectors · linked probability, phase, Bloch, and correlation views"
    directory="showcase"
    devices={['webgpu']}
    loadTemplate={loadQuantumStateStudioApp}
    config={exampleConfig}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const BillionPointSpatialAtlasExample: React.FC<WebsiteExampleProps> = props => {
  const {module, errorMessage} = useDeferredExampleModule(loadBillionPointSpatialAtlasExample);

  if (!module) {
    return (
      <DeferredGPUExampleStatus
        {...props}
        title="Billion-Point Spatial Atlas"
        description="Loading the GPU-native spatial index and interactive atlas."
        errorMessage={errorMessage}
      />
    );
  }

  return (
    <LumaExample
      id="billion-point-spatial-atlas"
      title="Billion-Point Spatial Atlas"
      subtitle="Indexed geospatial queries and indirect rendering at data scale"
      directory="showcase"
      devices={['webgpu']}
      template={module.default}
      config={exampleConfig}
      canvasContextProfile="high-dynamic-range"
      {...props}
    />
  );
};

export const MillionRowCrossfilterExample: React.FC<WebsiteExampleProps> = props => {
  const {module, errorMessage} = useDeferredExampleModule(loadMillionRowCrossfilterExample);

  if (!module) {
    return (
      <DeferredGPUExampleStatus
        {...props}
        title="GPUCrossfilter: Million-Row Crossfilter Explorer"
        description="Loading the million-row linked dashboard and GPU filtering pipeline."
        errorMessage={errorMessage}
      />
    );
  }

  return (
    <LumaExample
      id="million-row-crossfilter"
      title="Million-Row Crossfilter Explorer"
      subtitle="One million points · one GPU-resident linked dashboard"
      directory="showcase"
      devices={['webgpu']}
      template={module.default}
      config={exampleConfig}
      {...props}
    />
  );
};

export const RasterLabExample: React.FC<WebsiteExampleProps> = props => {
  const {module, errorMessage} = useDeferredExampleModule(loadRasterLabExample);

  if (!module) {
    return (
      <DeferredGPUExampleStatus
        {...props}
        title="GPURaster: Satellite Raster Lab"
        description="Loading synthetic satellite bands and the GPU-native raster-analysis graph."
        errorMessage={errorMessage}
      />
    );
  }

  return (
    <LumaExample
      id="raster-lab"
      title="Satellite Raster Lab"
      subtitle="GPU-resident reflectance · masked NDVI · valid-pixel histograms"
      directory="showcase"
      devices={['webgpu']}
      template={module.default}
      config={exampleConfig}
      {...props}
    />
  );
};

export const TempestOceanExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="tempest-ocean"
    title="Tempest Ocean: Spectral Stormfront"
    subtitle="GPUFFT2D displacement · HDR whitecaps"
    directory="showcase"
    devices={['webgpu']}
    loadTemplate={loadTempestOceanApp}
    config={exampleConfig}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const ArrowText2DExample: React.FC = props => (
  <LumaExample
    id="arrow-text-2d"
    title="Text"
    directory="arrow"
    loadTemplate={loadArrowText2DApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowTimeColumnsExample: React.FC = props => (
  <LumaExample
    id="arrow-time-columns"
    title="Time"
    directory="arrow"
    loadTemplate={loadArrowTimeColumnsApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowTemporalStarfieldExample: React.FC = props => (
  <LumaExample
    id="arrow-temporal-starfield"
    title="Durations"
    directory="arrow"
    loadTemplate={loadArrowTemporalStarfieldApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowLinesExample: React.FC = props => (
  <LumaExample
    id="arrow-lines"
    title="Lines"
    directory="arrow"
    loadTemplate={loadArrowLinesApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowFloat64PrecisionExample: React.FC = props => (
  <LumaExample
    id="arrow-float64-precision"
    title="Float64 Origin Rebasing"
    directory="arrow"
    loadTemplate={loadArrowFloat64PrecisionApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowGeoArrowExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="arrow-geoarrow"
    title="GeoArrow"
    directory="arrow"
    loadTemplate={loadArrowGeoArrowApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowPointRendererExample: React.FC = props => (
  <LumaExample
    id="arrow-points"
    title="Points"
    directory="arrow"
    loadTemplate={loadArrowPointRendererApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowFilteringExample: React.FC = props => (
  <LumaExample
    id="arrow-filtering"
    title="ShaderPlugin Filtering"
    directory="arrow"
    loadTemplate={loadArrowFilteringApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowColumnRendererExample: React.FC = props => (
  <LumaExample
    id="arrow-columns"
    title="DGGS + time"
    directory="arrow"
    loadTemplate={loadArrowColumnRendererApp}
    config={exampleConfig}
    devices={['webgpu']}
    showStats
    {...props}
  />
);

export const ArrowPolygonRendererExample: React.FC = props => (
  <LumaExample
    id="arrow-polygons"
    title="Polygons"
    directory="arrow"
    loadTemplate={loadArrowPolygonRendererApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const ArrowDggsPolygonsExample: React.FC = props => (
  <LumaExample
    id="arrow-dggs-polygons"
    title="Global Grids"
    directory="arrow"
    loadTemplate={loadArrowDggsPolygonsApp}
    config={exampleConfig}
    devices={['webgpu']}
    showStats
    {...props}
  />
);

export const GPGPUExample: React.FC<{useSimpleGraph?: boolean}> = ({useSimpleGraph = false}) => {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const deviceType = useStore(store => store.deviceType);
  const device = useStore(store => store.device);

  useEffect(() => {
    if ((!deviceType?.startsWith('webgpu-') && !(useSimpleGraph && deviceType === 'webgl')) || !device) {
      return;
    }

    let handle: GPGPUShowcaseHandle | null = null;
    setErrorMessage(null);
    setIsRunning(false);
    let isCancelled = false;
    const stopExclusiveExample = startExclusiveExample({
      start: async () => {
        const {initializeGPGPUShowcase} = await loadGPGPUShowcaseExample();
        if (!isCancelled) {
          handle = initializeGPGPUShowcase({device, useSimpleGraph});
          setIsRunning(true);
        }
      },
      stop: () => {
        isCancelled = true;
        setIsRunning(false);
        handle?.destroy();
        handle = null;
      },
      onError: error => {
        if (!isCancelled) {
          setErrorMessage(getErrorMessage(error));
          logError('Failed to initialize GPGPU example', error);
        }
      }
    });

    return () => {
      isCancelled = true;
      stopExclusiveExample();
    };
  }, [deviceType, device, useSimpleGraph]);

  return (
    <ExamplePage
      runtimeState={errorMessage ? 'failed' : isRunning ? 'running' : 'loading'}
      style={{background: '#f7f8fb', overflow: 'hidden'}}
    >
      <style>{GPGPU_EXAMPLE_STYLE}</style>
      <main id="app" className="gpgpu-showcase">
        <DeviceTabs devices={useSimpleGraph ? ['webgpu', 'webgl2'] : ['webgpu']} style={{marginBottom: 16}} />
        <h1>{useSimpleGraph ? '@luma.gl/graph SimpleGraph showcase' : '@luma.gl/graph/gpu-simple-graph evaluator showcase'}</h1>
        <p className="subtitle">
          {useSimpleGraph
            ? 'Arrow-backed inputs and expression outputs are composed as SimpleGraph operations and evaluated on WebGPU or WebGL2.'
            : 'Arrow-backed source columns are extracted as typed-array views and wrapped in GPUDataEvaluator inputs.'}
        </p>

        <div className="metadata-grid">
          <div className="metric">
            <span>Rows</span>
            <strong id="metadata-rows">-</strong>
          </div>
          <div className="metric">
            <span>Columns</span>
            <strong id="metadata-columns">-</strong>
          </div>
          <div className="metric">
            <span>Metric Values</span>
            <strong id="metadata-metric-values">-</strong>
          </div>
          <div className="metric">
            <span>Arrow Batches</span>
            <strong id="metadata-arrow-batches">-</strong>
          </div>
        </div>

        <form id="expression-form" className="expression-panel">
          <label htmlFor="expression-input">Expression</label>
          <div className="expression-row">
            <input
              id="expression-input"
              type="text"
              defaultValue="fround(coordinates)"
              spellCheck={false}
            />
            <select id="expression-preset" aria-label="Expression examples" defaultValue="">
              <option value="">Examples</option>
              <option value="fround(coordinates)">Float32 coordinates</option>
              <option value="fround(coordinates) * 2">Scale coordinates</option>
              <option value="length(fround(coordinates))">Coordinate length</option>
              <option value="sampleMetrics.values * 2">Scale sample metrics</option>
            </select>
            <button id="expression-run" type="submit" disabled>
              Run
            </button>
          </div>
          <div id="expression-message" className="expression-note">
            Run an expression to append its evaluated output as the last table column.
          </div>
          {errorMessage ? (
            <div className="expression-note" role="alert">
              {errorMessage}
            </div>
          ) : null}
        </form>

        <section className="table-panel">
          <div className="table-header-clip">
            <div id="table-header" className="table-header table-row-grid" />
          </div>
          <div id="table-scroll" className="table-scroll">
            <div id="table-row-layer" className="row-layer" />
          </div>
          <div id="table-status" className="status">
            Generating Arrow table...
          </div>
        </section>
      </main>
    </ExamplePage>
  );
};

export const GPUSimpleGraphExample: React.FC = () => <GPGPUExample useSimpleGraph />;

/** Docusaurus wrapper for the graph-native paired GPU sort example. */
export const GPUSortExample: React.FC<WebsiteExampleProps> = ({embeddedHeight, ...props}) => {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    let isCancelled = false;
    let handle: GPUSortExampleHandle | null = null;
    const stopExclusiveExample = startExclusiveExample({
      start: async () => {
        const {initializeGPUSortExample} = await loadGPUSortExample();
        if (!isCancelled) {
          handle = initializeGPUSortExample();
          setIsRunning(true);
        }
      },
      stop: () => {
        isCancelled = true;
        setIsRunning(false);
        handle?.destroy();
        handle = null;
      },
      onError: error => {
        if (!isCancelled) {
          setErrorMessage(getErrorMessage(error));
          logError('Failed to initialize GPU sort example', error);
        }
      }
    });

    return () => {
      isCancelled = true;
      stopExclusiveExample();
    };
  }, []);

  return (
    <ExamplePage
      {...props}
      embeddedHeight={embeddedHeight ?? (props.embedded ? 720 : undefined)}
      runtimeState={errorMessage ? 'failed' : isRunning ? 'running' : 'loading'}
      style={{background: '#f7f8fb', overflow: 'auto', ...props.style}}
    >
      <main id="gpu-sort-app" />
      {errorMessage ? (
        <p role="alert" style={{padding: 22}}>
          {errorMessage}
        </p>
      ) : null}
    </ExamplePage>
  );
};

/** Docusaurus wrapper for the graph-native data-analysis example. */
export const GPUDataAnalysisExample: React.FC<WebsiteExampleProps> = ({
  embeddedHeight,
  ...props
}) => {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    let isCancelled = false;
    let handle: GPUDataAnalysisExampleHandle | null = null;
    const stopExclusiveExample = startExclusiveExample({
      start: async () => {
        const {initializeGPUDataAnalysisExample} = await loadGPUDataAnalysisExample();
        if (!isCancelled) {
          handle = initializeGPUDataAnalysisExample();
          setIsRunning(true);
        }
      },
      stop: () => {
        isCancelled = true;
        setIsRunning(false);
        handle?.destroy();
        handle = null;
      },
      onError: error => {
        if (!isCancelled) {
          setErrorMessage(getErrorMessage(error));
          logError('Failed to initialize GPU data-analysis example', error);
        }
      }
    });
    return () => {
      isCancelled = true;
      stopExclusiveExample();
    };
  }, []);

  return (
    <ExamplePage
      {...props}
      embeddedHeight={embeddedHeight ?? (props.embedded ? 720 : undefined)}
      runtimeState={errorMessage ? 'failed' : isRunning ? 'running' : 'loading'}
      style={{background: '#f6f8fb', overflow: 'auto', ...props.style}}
    >
      <main id="gpu-data-analysis-app" />
      {errorMessage ? (
        <p role="alert" style={{padding: 22}}>
          {errorMessage}
        </p>
      ) : null}
    </ExamplePage>
  );
};

export const GPT2Example: React.FC = props => (
  <LumaExample
    id="gpt-2"
    title="GPT-2 Transformer"
    directory="experimental"
    devices={['webgpu']}
    showHeader={false}
    showStats={false}
    templateInfoPlacement="page"
    loadTemplate={loadGPT2App}
    config={exampleConfig}
    {...props}
  />
);

export const TextSpaceCrawlExample: React.FC = props => (
  <LumaExample
    id="text-space-crawl"
    title="Text Space Crawl"
    directory="experimental"
    loadTemplate={loadTextSpaceCrawlApp}
    config={exampleConfig}
    {...props}
  />
);

export const PersistenceExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="persistence"
    directory="showcase"
    loadTemplate={loadPersistenceApp}
    config={exampleConfig}
    {...props}
  />
);

export const PostprocessingExample: React.FC<WebsiteExampleProps & {effect?: string}> = ({
  effect,
  ...props
}) => {
  const loadTemplate = useMemo(
    () => async () => {
      const {default: PostprocessingApp} = await loadPostprocessingApp();
      if (!effect) {
        return {default: PostprocessingApp};
      }

      return {
        default: class FocusedPostprocessingApp extends PostprocessingApp {
          static override initialEffectName = effect;
        }
      };
    },
    [effect]
  );

  return (
    <LumaExample
      id="postprocessing"
      title="Effects: Image Processing"
      directory="showcase"
      loadTemplate={loadTemplate}
      config={exampleConfig}
      {...props}
    />
  );
};

export const AntialiasingExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="antialiasing"
    title="Antialiasing Techniques"
    directory="experimental"
    loadTemplate={loadAntialiasingApp}
    config={exampleConfig}
    {...props}
  />
);

export const GlobeExample: React.FC = props => (
  <LumaExample
    id="globe"
    title="Globe"
    directory="showcase"
    loadTemplate={loadGlobeApp}
    config={exampleConfig}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const PacketSprayingExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="packet-spraying"
    title="Effects: Glass"
    subtitle="Network Packet Spraying"
    directory="showcase"
    loadTemplate={loadPacketSprayingApp}
    config={exampleConfig}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const DOFExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="dof"
    title="Depth of Field"
    directory="showcase"
    loadTemplate={loadDOFApp}
    config={exampleConfig}
    {...props}
  />
);

export const AdvancedEffectsExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="advanced-effects"
    title="Advanced Effects: Visualization City"
    directory="experimental"
    loadTemplate={loadAdvancedEffectsApp}
    config={exampleConfig}
    devices={['webgpu-core-max']}
    requiredDeviceLimits={{maxColorAttachmentBytesPerSample: 44}}
    {...props}
  />
);

export const DeferredRenderingExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="deferred-rendering"
    title="Deferred Rendering: Illumination Lab"
    directory="experimental"
    loadTemplate={loadDeferredRenderingApp}
    config={exampleConfig}
    devices={['webgpu-core-max', 'webgpu-core']}
    requiredDeviceLimits={{
      maxColorAttachments: 5,
      maxColorAttachmentBytesPerSample: 32
    }}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const FluidFoundryExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="fluid-foundry"
    title="Fluid Foundry: Liquid Metal Press"
    subtitle="GPU-resident MLS-MPM fluid"
    directory="experimental"
    loadTemplate={loadFluidFoundryApp}
    config={exampleConfig}
    devices={['webgpu']}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const SpectralCausticsExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="spectral-caustics"
    title="Spectral Caustics: Prism Cathedral"
    directory="experimental"
    loadTemplate={loadSpectralCausticsApp}
    config={exampleConfig}
    devices={['webgpu']}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const VolumetricFireForgeExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="volumetric-fire-forge"
    title="Volumetric Fire Forge"
    subtitle="Reactive HDR fire on the GPU"
    directory="experimental"
    loadTemplate={loadVolumetricFireForgeApp}
    config={exampleConfig}
    devices={['webgpu']}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const GPUVolumeLabExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="gpu-volume-lab"
    title="GPU Volume Algorithms Volume Lab"
    subtitle="GPU-resident tri-planar volume segmentation"
    directory="experimental"
    loadTemplate={loadGPUVolumeLabApp}
    config={exampleConfig}
    devices={['webgpu']}
    {...props}
  />
);

export const VirtualGeometryCanyonExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="virtual-geometry-canyon"
    title="Virtual Geometry Canyon"
    subtitle="GPU-driven hierarchical terrain LOD"
    directory="experimental"
    loadTemplate={loadVirtualGeometryCanyonApp}
    config={exampleConfig}
    devices={['webgpu']}
    {...props}
  />
);

export const ShadowMapExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="shadow-map"
    title="Effects: Shadow Map Quality"
    directory="experimental"
    loadTemplate={loadShadowMapApp}
    config={exampleConfig}
    devices={['webgpu']}
    {...props}
  />
);

export const OITExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="a-buffer"
    title="Order-independent Transparency"
    directory="experimental"
    loadTemplate={loadABufferApp}
    config={exampleConfig}
    devices={['webgpu', 'webgl2']}
    {...props}
  />
);

export const BloomExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="bloom"
    title="Bloom"
    directory="experimental"
    loadTemplate={loadBloomApp}
    config={exampleConfig}
    canvasContextProfile="high-dynamic-range"
    {...props}
  />
);

export const VideoTextureExample: React.FC<WebsiteExampleProps> = props => {
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'pending' | 'live' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCameraBlocked, setIsCameraBlocked] = useState(false);
  const handleUseCamera = async () => {
    const app = (await loadVideoTextureApp()).default.current;
    if (!app) {
      setCameraStatus('error');
      setCameraError('Example is still starting');
      return;
    }

    setCameraStatus('pending');
    setCameraError(null);
    setIsCameraBlocked(false);
    try {
      await app.useCamera();
      setCameraStatus('live');
    } catch (error) {
      setCameraStatus('error');
      setCameraError(getCameraErrorMessage(error));
      setIsCameraBlocked(isCameraPermissionBlocked(error));
    }
  };

  return (
    <LumaExample
      id="video-texture"
      title="Video Texture"
      directory="api"
      loadTemplate={loadVideoTextureApp}
      config={exampleConfig}
      headerControls={
        <div style={{display: 'flex', alignItems: 'center', gap: 10, marginTop: 12}}>
          <button
            type="button"
            onClick={() => void handleUseCamera()}
            disabled={cameraStatus === 'pending' || cameraStatus === 'live' || isCameraBlocked}
            style={{
              border: '1px solid #0f766e',
              borderRadius: 999,
              background: cameraStatus === 'live' ? '#ccfbf1' : '#fff',
              color: '#0f172a',
              cursor:
                cameraStatus === 'pending' || cameraStatus === 'live' || isCameraBlocked
                  ? 'default'
                  : 'pointer',
              font: '600 14px system-ui, sans-serif',
              padding: '8px 12px'
            }}
          >
            {cameraStatus === 'pending'
              ? 'Starting camera'
              : cameraStatus === 'live'
                ? 'Camera live'
                : isCameraBlocked
                  ? 'Camera blocked'
                : cameraStatus === 'error'
                  ? 'Retry camera'
                  : 'Use camera'}
          </button>
          {cameraStatus === 'pending' ? <span>Waiting for first frame</span> : null}
          {cameraError ? <span>{cameraError}</span> : null}
        </div>
      }
      {...props}
    />
  );
};

export const WebXRKaleidoscopeExample: React.FC = props => {
  type XRStatus = 'idle' | 'pending' | 'live' | 'error';
  type XRMode = 'immersive-ar' | 'immersive-vr';

  const {module: webXRModule} = useDeferredExampleModule(loadWebXRKaleidoscopeApp);
  const webXRApplication = webXRModule?.default;
  const selectedDevice = useStore(store => store.device);
  const activeApplication = useSyncExternalStore(
    webXRApplication?.subscribeToCurrent || subscribeToInactiveApplication,
    () => webXRApplication?.current || null,
    () => null
  );
  const [xrStatus, setXRStatus] = useState<XRStatus>('idle');
  const [xrMode, setXRMode] = useState<XRMode | null>(null);
  const [xrError, setXRError] = useState<string | null>(null);
  const effectiveDevice = activeApplication?.device;
  const usesWebGPU =
    selectedDevice?.type === 'webgpu' || (!selectedDevice && effectiveDevice?.type === 'webgpu');
  const hasWebGPUBinding = typeof window !== 'undefined' && 'XRGPUBinding' in window;
  const hasNativeWebGPUXR =
    usesWebGPU &&
    selectedDevice?.type === effectiveDevice?.type &&
    effectiveDevice?.props.xrCompatible === true &&
    hasWebGPUBinding;
  const backendDescription = usesWebGPU
    ? hasNativeWebGPUXR
      ? 'WebGPU · native stereo projection layers when supported'
      : 'WebGPU desktop preview · choose WebGL2 for immersive fallback'
    : 'WebGL2 · immersive stereo and optional AR camera access';

  const handleXRSession = async (sessionMode: XRMode) => {
    const app = webXRApplication?.current;
    if (!app) {
      setXRStatus('error');
      setXRError('Example is still starting');
      return;
    }

    setXRStatus('pending');
    setXRMode(sessionMode);
    setXRError(null);
    try {
      if (xrStatus === 'live' && xrMode === sessionMode) {
        await app.exitXR();
        setXRStatus('idle');
        setXRMode(null);
      } else {
        if (xrStatus === 'live') {
          await app.exitXR();
        }
        await app.enterXR(sessionMode);
        setXRStatus('live');
        setXRMode(sessionMode);
      }
    } catch (error) {
      setXRStatus('error');
      setXRMode(null);
      setXRError(getErrorMessage(error));
    }
  };
  const getXRButtonText = (sessionMode: XRMode) => {
    const label = sessionMode === 'immersive-vr' ? 'VR' : 'AR';
    if (xrStatus === 'pending' && xrMode === sessionMode) {
      return `Starting ${label}`;
    }
    if (xrStatus === 'live' && xrMode === sessionMode) {
      return `Exit ${label}`;
    }
    if (xrStatus === 'error' && xrMode === sessionMode) {
      return `Retry ${label}`;
    }
    return `Enter ${label}`;
  };
  const getXRButtonStyle = (sessionMode: XRMode): React.CSSProperties => ({
    border: '1px solid rgba(103, 232, 249, 0.4)',
    borderRadius: 999,
    background:
      xrStatus === 'live' && xrMode === sessionMode
        ? 'rgba(34, 211, 238, 0.24)'
        : 'rgba(15, 23, 42, 0.84)',
    color: '#ecfeff',
    cursor: xrStatus === 'pending' ? 'default' : 'pointer',
    font: '600 13px system-ui, sans-serif',
    letterSpacing: '0.01em',
    padding: '9px 15px'
  });

  return (
    <LumaExample
      id="webxr-kaleidoscope"
      title="WebXR: Immersive Prism Portal"
      subtitle="Native GPU stereo with a portable WebGL2 fallback"
      directory="experimental"
      devices={['webgpu', 'webgl2']}
      xrCompatible
      loadTemplate={loadWebXRKaleidoscopeApp}
      config={exampleConfig}
      headerControls={
        <div
          style={{
            background: 'linear-gradient(135deg, rgba(8, 15, 32, 0.96), rgba(15, 23, 42, 0.9))',
            border: '1px solid rgba(103, 232, 249, 0.18)',
            borderRadius: 16,
            color: '#cbd5e1',
            display: 'grid',
            gap: 11,
            marginTop: 14,
            maxWidth: 560,
            padding: '13px 15px'
          }}
        >
          <div
            style={{
              color: '#a5f3fc',
              font: '600 11px system-ui, sans-serif',
              letterSpacing: '0.1em',
              textTransform: 'uppercase'
            }}
          >
            {backendDescription}
          </div>
          <div
            style={{
              alignItems: 'center',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 9
            }}
          >
            <button
              type="button"
              onClick={() => void handleXRSession('immersive-vr')}
              disabled={xrStatus === 'pending'}
              style={getXRButtonStyle('immersive-vr')}
            >
              {getXRButtonText('immersive-vr')}
            </button>
            <button
              type="button"
              onClick={() => void handleXRSession('immersive-ar')}
              disabled={xrStatus === 'pending'}
              style={getXRButtonStyle('immersive-ar')}
            >
              {getXRButtonText('immersive-ar')}
            </button>
            <span aria-live="polite" style={{fontSize: 12, lineHeight: 1.5}}>
              {xrStatus === 'pending'
                ? `Requesting ${xrMode === 'immersive-ar' ? 'AR' : 'VR'} session`
                : xrStatus === 'live'
                  ? `${xrMode === 'immersive-ar' ? 'AR' : 'VR'} session active`
                  : 'Drag to explore · headset optional'}
            </span>
          </div>
          {xrError ? (
            <span role="alert" style={{color: '#fda4af', fontSize: 12, lineHeight: 1.5}}>
              {xrError}
            </span>
          ) : null}
        </div>
      }
      {...props}
    />
  );
};

function isCameraPermissionBlocked(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotAllowedError';
}

function getCameraErrorMessage(error: unknown): string {
  return isCameraPermissionBlocked(error)
    ? 'Allow camera access in browser or system settings'
    : getErrorMessage(error);
}

export const HTMLUIPrismExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="html-ui-prism"
    title="HTML-in-Canvas Prism"
    directory="experimental"
    loadTemplate={loadHTMLUIPrismApp}
    config={exampleConfig}
    {...props}
  />
);

export const GPUTraceViewerExample: React.FC = props => (
  <LumaExample
    id="gpu-trace-viewer"
    title="GPU Hierarchical Trace Viewer"
    directory="experimental"
    devices={['webgpu-core-max']}
    loadTemplate={loadGPUTraceViewerApp}
    config={exampleConfig}
    {...props}
  />
);

export const GPUGraphExplorerExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="gpu-graph-explorer"
    title="GPU Graph Interactive Graph Explorer"
    subtitle="GPU-native topology, analytics, selection, and progressive force layout"
    directory="experimental"
    devices={['webgpu']}
    loadTemplate={loadGPUGraphExplorerApp}
    config={exampleConfig}
    {...props}
  />
);

export const GPUTraceSceneExample: React.FC = props => (
  <LumaExample
    id="gpu-trace-scene"
    title="GPU Scene Trace Explorer"
    directory="experimental"
    devices={['webgpu-core-max']}
    loadTemplate={loadGPUTraceSceneApp}
    config={exampleConfig}
    {...props}
  />
);

export const GPUSceneGraphExample: React.FC = props => (
  <LumaExample
    id="gpu-scene-graph"
    title="GPU Scene Graph Explorer"
    directory="experimental"
    devices={['webgpu-core-max']}
    loadTemplate={loadGPUSceneGraphApp}
    config={exampleConfig}
    {...props}
  />
);

export const SceneEffectsExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="scene-effect-attachments"
    title="Scene attachments and effects"
    stackBlitz={false}
    directory="experimental"
    devices={['webgpu', 'webgl2']}
    loadTemplate={loadSceneEffectsApp}
    config={exampleConfig}
    {...props}
  />
);

export const GPUFrustumCullingExample: React.FC = props => (
  <LumaExample
    id="gpu-frustum-culling"
    title="GPU Frustum Culling"
    directory="experimental"
    devices={['webgpu']}
    loadTemplate={loadGPUFrustumCullingApp}
    config={exampleConfig}
    {...props}
  />
);

export const GPUParquetConstellationExample: React.FC = props => (
  <LumaExample
    id="gpu-parquet-constellation"
    title="GPU Parquet Constellation"
    directory="experimental"
    devices={['webgpu-core-max']}
    loadTemplate={loadGPUParquetConstellationApp}
    config={exampleConfig}
    {...props}
  />
);

export const ArrowMeshGeometryExample: React.FC = props => (
  <LumaExample
    id="arrow-mesh-geometry"
    title="Matrices"
    directory="arrow"
    loadTemplate={loadArrowMeshGeometryApp}
    config={exampleConfig}
    {...props}
  />
);

export const ArrowParticlesExample: React.FC = props => (
  <LumaExample
    id="arrow-particles"
    title="Particles"
    directory="arrow"
    loadTemplate={loadArrowParticlesApp}
    config={exampleConfig}
    {...props}
  />
);

// API Examples

export const AnimationExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="animation"
    directory="api"
    loadTemplate={loadAnimationApp}
    config={exampleConfig}
    showStats
    {...props}
  />
);

export const BlendingExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="blending"
    title="Blending"
    directory="api"
    loadTemplate={loadBlendingApp}
    config={exampleConfig}
    devices={['webgpu', 'webgl2']}
    {...props}
  />
);

export const CubemapExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="cubemap"
    title="Texture Cube"
    directory="api"
    loadTemplate={loadCubemapApp}
    config={exampleConfig}
    {...props}
  />
);

export const MultiCanvasExample: React.FC<WebsiteExampleProps> = props => {
  const {module: multiCanvasModule, errorMessage} = useDeferredExampleModule(loadMultiCanvasApp);
  const MultiCanvasApp = multiCanvasModule?.default;
  const deviceType = useStore(store => store.deviceType);
  const presentationDevice = useStore(store => store.presentationDevice);
  const presentationDeviceError = useStore(store => store.presentationDeviceError);
  const exampleDisplayProps: ExampleDisplayProps = {
    className: props.className,
    embedded: props.embedded,
    embeddedHeight: props.embeddedHeight,
    style: props.style
  };

  if (presentationDeviceError || errorMessage) {
    return (
      <ExamplePage
        {...exampleDisplayProps}
        runtimeState={presentationDeviceError ? 'unsupported' : 'failed'}
      >
        <div role="alert">{presentationDeviceError || errorMessage}</div>
      </ExamplePage>
    );
  }

  return deviceType && presentationDevice && MultiCanvasApp ? (
    <ReactExample
      component={MultiCanvasApp}
      componentProps={{deviceType: getExampleDeviceType(presentationDevice), presentationDevice}}
      showStats={props.showStats}
      {...exampleDisplayProps}
    />
  ) : (
    <ExamplePage {...exampleDisplayProps} runtimeState="loading">
      <div role="status">Initializing device...</div>
    </ExamplePage>
  );
};

export const FP64Example: React.FC<WebsiteExampleProps> = props => {
  const instanceId = React.useId();
  const headerControlsHostId = `${instanceId}-playback`;
  const settingsHostId = `${instanceId}-fp64-settings-host`;
  const benchmarkHostId = `${instanceId}-benchmark`;
  const {module, errorMessage} = useDeferredExampleModule(loadFP64Example);
  const presentationDevice = useStore(store => store.presentationDevice);
  const presentationDeviceError = useStore(store => store.presentationDeviceError);
  const Renderer = module?.default;
  const error = errorMessage || presentationDeviceError;
  return (
    <ExamplePage
      {...props}
      runtimeState={error ? 'failed' : Renderer && presentationDevice ? 'running' : 'loading'}
      style={{overflow: 'auto', ...props.style}}
    >
      <ExampleHeader
        id="fp64"
        title="Mandelbrot"
        directory="experimental"
        infoBoxAppearance="cinematic"
        headerControlsHostId={headerControlsHostId}
        infoBoxExtraTabs={[
          {id: 'settings', label: 'Settings', hostId: settingsHostId},
          {id: 'benchmark', label: 'Benchmark', hostId: benchmarkHostId}
        ]}
        devices={['webgl2', 'webgpu']}
        style={{position: 'relative', padding: '0 0 12px'}}
      >
        <div>
          <div style={{marginBottom: 12}}>
            Two fragment shaders following the same Mandelbrot zoom path. The left canvas uses float32
            arithmetic, while the right canvas uses the <code>fp64arithmetic</code> shader module from{' '}
            <code>@luma.gl/shaders/modules</code>.
          </div>
          <div style={{marginBottom: 12}}>
            On Apple WebGPU/Metal, automatic arithmetic selection uses an integer-controlled
            double-single implementation. That reliable path is too expensive for an iterative
            per-pixel Mandelbrot shader, so the live FP64 pane defaults to a hybrid path on every
            WebGPU backend: integer operations reconstruct the critical high-part residuals while
            native <code>f32</code> accumulates lower-order terms. The benchmark still exercises the fully
            reliable path, and its automatic mode uses classic floating-point error transforms on
            non-Apple GPUs.
          </div>
          <div style={{marginBottom: 12}}>
            The opt-in WebGPU benchmark in the Benchmark tab compares automatic selection, classic,
            hybrid, fully integer-controlled, and native float32 arithmetic for add, multiply, divide,
            and square-root compute workloads. It reports timing and numerical error together; the
            results are diagnostic and do not impose performance thresholds.
          </div>
        </div>
      </ExampleHeader>

      {error ? (
        <div role="alert">{error}</div>
      ) : Renderer && presentationDevice ? (
        <Renderer
          presentationDevice={presentationDevice}
          settingsHostId={settingsHostId}
          benchmarkHostId={benchmarkHostId}
          headerControlsHostId={headerControlsHostId}
        />
      ) : (
        <p role="status">Loading Mandelbrot…</p>
      )}
    </ExamplePage>
  );
};

export const Texture3DExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="texture-3d"
    directory="api-3d"
    sourceDirectory="api"
    loadTemplate={loadTexture3DApp}
    config={exampleConfig}
    {...props}
  />
);

export const TextureSamplingExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="texture-sampling"
    title="Texture Sampling"
    directory="api"
    loadTemplate={loadTextureSamplingApp}
    config={exampleConfig}
    devices={['webgpu', 'webgl2']}
    {...props}
  />
);

export const TextureTesterExample: React.FC<WebsiteExampleProps> = ({
  embeddedHeight,
  ...props
}) => {
  const {module: textureTesterModule, errorMessage} = useDeferredExampleModule(loadTextureTesterApp);
  const TextureTesterApp = textureTesterModule?.default;
  const deviceType = useStore(store => store.deviceType);
  const presentationDevice = useStore(store => store.presentationDevice);
  const presentationDeviceError = useStore(store => store.presentationDeviceError);

  return (
    <ExamplePage
      {...props}
      className={
        props.className ||
        (props.embedded ? 'docs-embedded-example docs-embedded-example--content' : undefined)
      }
      embeddedHeight={embeddedHeight ?? (props.embedded ? 'auto' : undefined)}
      runtimeState={
        presentationDeviceError ? 'unsupported' : errorMessage ? 'failed' : TextureTesterApp ? 'running' : 'loading'
      }
      style={{
        width: '100%',
        height: props.embedded ? 'auto' : '100%',
        overflowX: 'hidden',
        overflowY: props.embedded ? 'visible' : 'auto',
        ...props.style
      }}
    >
      {props.embedded ? (
        <div className="texture-tester-embedded-header">
          <div>
            <strong>Compressed texture support on this device</strong>
            <div>Hover a preview for upload, format, and memory details.</div>
          </div>
          <DeviceTabs
            devices={['webgpu', 'webgl2']}
            style={{maxWidth: '100%', overflowX: 'auto'}}
          />
        </div>
      ) : null}
      {presentationDeviceError || errorMessage ? (
        <div role="alert">{presentationDeviceError || errorMessage}</div>
      ) : deviceType && presentationDevice && TextureTesterApp ? (
        <TextureTesterApp
          compact={props.embedded}
          deviceType={getExampleDeviceType(presentationDevice)}
          presentationDevice={presentationDevice}
        />
      ) : (
        <div>Initializing device...</div>
      )}
    </ExamplePage>
  );
};

export const RenderBundlesExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="render-bundles"
    title="Render Bundles"
    directory="api"
    loadTemplate={loadRenderBundlesApp}
    config={exampleConfig}
    devices={['webgpu']}
    showStats
    {...props}
  />
);

export const PrefilteredEnvironmentExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="prefiltered-environment"
    title="Prefiltered Environment"
    directory="api"
    loadTemplate={loadPrefilteredEnvironmentApp}
    config={exampleConfig}
    devices={['webgl2', 'webgpu']}
    {...props}
  />
);

export const PBRShadowsExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample id="pbr-shadows" title="PBR Shadows" directory="api" loadTemplate={loadPBRShadowsApp} config={exampleConfig} devices={['webgl2','webgpu']} {...props} />
);

// Integration Examples

export const ExternalContextExample: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    let isCancelled = false;
    let exampleHandle: ExternalWebGLContextHandle | null = null;

    const stopExclusiveExample = startExclusiveExample({
      start: async () => {
        const {default: initializeExternalWebGLContext} = await loadExternalContextExample();
        const instance = await initializeExternalWebGLContext({container});
        if (isCancelled) {
          instance.destroy();
          return;
        }
        exampleHandle = instance;
        setIsRunning(true);
      },
      stop: () => {
        isCancelled = true;
        setIsRunning(false);
        exampleHandle?.destroy();
        exampleHandle = null;
      },
      onError: caughtError => {
        if (!isCancelled) {
          logError('External WebGL context example failed', caughtError);
          setError(getErrorMessage(caughtError));
        }
      }
    });

    return () => {
      isCancelled = true;
      stopExclusiveExample();
    };
  }, []);

  return (
    <ExamplePage
      runtimeState={error ? 'failed' : isRunning ? 'running' : 'loading'}
      style={{minHeight: '640px'}}
    >
      <div
        className="integration-example-page"
        style={{position: 'relative', width: '100%', minHeight: '640px'}}
      >
        <div ref={containerRef} style={{position: 'absolute', inset: 0}} />
      </div>
      {error ? (
        <p role="alert" style={{color: '#b00020', marginTop: 12}}>
          {error}
        </p>
      ) : null}
    </ExamplePage>
  );
};

export const ReactStrictModeExample: React.FC = () => {
  const {module: reactExampleModule, errorMessage} = useDeferredExampleModule(loadHelloReactApp);
  const HelloReactApp = reactExampleModule?.default;
  const [showCube, setShowCube] = useState(true);
  const [mountCount, setMountCount] = useState(0);

  const toggleCube = () => {
    setShowCube(previousValue => {
      if (!previousValue) {
        setMountCount(previousCount => previousCount + 1);
      }
      return !previousValue;
    });
  };

  return (
    <ExamplePage
      runtimeState={errorMessage ? 'failed' : HelloReactApp ? 'running' : 'loading'}
      style={{minHeight: '640px'}}
    >
      <ExampleHeader
        title="React Strict Mode"
        sourcePath="examples/integrations/hello-react"
        devices={['webgl2']}
      >
        <div style={{display: 'grid', gap: 12}}>
          <div>
            Verify luma.gl device and animation-loop cleanup under React <code>StrictMode</code>{' '}
            remounting.
          </div>
          <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap'}}>
            <button
              type="button"
              onClick={toggleCube}
              style={{
                padding: '8px 14px',
                fontSize: 14,
                backgroundColor: showCube ? '#dc3545' : '#28a745',
                color: 'white',
                border: 'none',
                borderRadius: 6,
                cursor: 'pointer',
                fontWeight: 600
              }}
            >
              {showCube ? 'Unmount Cube' : 'Mount Cube'}
            </button>
            <span>
              Mount count: <strong>{mountCount}</strong>
            </span>
          </div>
        </div>
      </ExampleHeader>
      <div className="integration-example-page" style={{width: '100%', minHeight: '640px'}}>
        {errorMessage ? (
          <div role="alert">{errorMessage}</div>
        ) : HelloReactApp ? (
          <React.StrictMode>
            <HelloReactApp
              showControls={false}
              showCube={showCube}
              mountCount={mountCount}
              onToggleCube={toggleCube}
            />
          </React.StrictMode>
        ) : (
          <div>Loading React example...</div>
        )}
      </div>
    </ExamplePage>
  );
};

// Tutorial Examples

export const HelloTriangleExample: React.FC = props => (
  <LumaExample
    id="hello-triangle"
    directory="tutorials"
    loadTemplate={loadHelloTriangleApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

function getExampleDeviceType(device: {type: string}): 'webgl' | 'webgpu' {
  return device.type === 'webgpu' ? 'webgpu' : 'webgl';
}

export const HelloTriangleGeometryExample: React.FC = props => (
  <LumaExample
    id="hello-triangle-geometry"
    directory="tutorials"
    loadTemplate={loadHelloTriangleGeometryApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const HelloCubeExample: React.FC = props => (
  <LumaExample
    id="hello-cube"
    directory="tutorials"
    loadTemplate={loadHelloCubeApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const InstancedCubesExample: React.FC = props => (
  <LumaExample
    id="instanced-cubes"
    directory="tutorials"
    loadTemplate={loadInstancedCubesApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const TwoCubesExample: React.FC = props => (
  <LumaExample
    id="two-cubes"
    directory="tutorials"
    loadTemplate={loadTwoCubesApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const LightingExample: React.FC = props => (
  <LumaExample
    id="lighting"
    directory="tutorials"
    loadTemplate={loadLightingApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const HelloGLTFExample: React.FC = props => (
  <LumaExample
    id="hello-gltf"
    directory="tutorials"
    loadTemplate={loadHelloGLTFApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const HelloInstancingExample: React.FC = props => (
  <LumaExample
    id="hello-instancing"
    directory="tutorials"
    loadTemplate={loadHelloInstancingApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const ShaderInjectionExample: React.FC = props => (
  <LumaExample
    id="shader-injection"
    directory="tutorials"
    loadTemplate={loadShaderInjectionApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const ShaderPluginsExample: React.FC = props => (
  <LumaExample
    id="shader-plugins"
    directory="tutorials"
    loadTemplate={loadShaderPluginsApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const ShaderModulesExample: React.FC = props => (
  <LumaExample
    id="shader-modules"
    directory="tutorials"
    loadTemplate={loadShaderModulesApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    {...props}
  />
);

export const SlangParticlesExample: React.FC = props => (
  <LumaExample id="slang-particles" directory="tutorials" loadTemplate={loadSlangParticlesApp} config={exampleConfig} showStats={false} devices={['webgpu']} {...props} />
);

export const SlangShadersExample: React.FC = props => (
  <LumaExample
    id="slang-shaders"
    infoBoxExtraTabs={[{id: 'settings', label: 'Settings'}, {id: 'shaders', label: 'Shaders'}]}
    directory="tutorials"
    loadTemplate={loadSlangShadersApp}
    config={exampleConfig}
    showStats={false}
    {...props}
  />
);

export const TransformFeedbackExample: React.FC = props => (
  <LumaExample
    id="transform-feedback"
    directory="tutorials"
    loadTemplate={loadTransformFeedbackApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    devices={['webgl2']}
    {...props}
  />
);

export const TransformExample: React.FC = props => (
  <LumaExample
    id="transform"
    directory="tutorials"
    loadTemplate={loadTransformApp}
    config={exampleConfig}
    showStats={false}
    stackBlitz
    devices={['webgl2']}
    {...props}
  />
);

const loadGPUTimeSeriesApp = () => import('../../examples/experimental/gpu-timeseries/app');

export const GPUTimeSeriesExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="gpu-timeseries"
    title="Signal Room"
    subtitle="Find a service incident hidden in 29 hours of telemetry"
    directory="experimental"
    devices={['webgpu']}
    loadTemplate={loadGPUTimeSeriesApp}
    config={exampleConfig}
    {...props}
  />
);

export const GPUGeometryExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="gpu-geometry"
    title="GPU Geometry Surface Lab"
    directory="experimental"
    devices={['webgpu']}
    loadTemplate={() => import('../../examples/experimental/gpu-geometry/app')}
    config={exampleConfig}
    {...props}
  />
);

export const GPUPointCloudExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="gpu-pointcloud"
    title="GPU Point Cloud Cleanup Lab"
    directory="experimental"
    devices={['webgpu']}
    loadTemplate={() => import('../../examples/experimental/gpu-pointcloud/app')}
    config={exampleConfig}
    {...props}
  />
);

export const GPUPointCloudOctreeExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="gpu-pointcloud-octree"
    title="Additive Octree · Point Cloud Tiles"
    directory="experimental"
    devices={['webgpu']}
    loadTemplate={() => import('../../examples/experimental/gpu-pointcloud-octree/app')}
    config={exampleConfig}
    {...props}
  />
);

const loadGLTFPhysicsApp = () => import('../../examples/gltf/physics/app');

export const GLTFPhysicsExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="physics"
    title="glTF Physics Extensions"
    subtitle="Published glTF assets · GPU rigid bodies · draft extensions"
    directory="gltf"
    loadTemplate={loadGLTFPhysicsApp}
    config={exampleConfig}
    devices={['webgpu']}
    {...props}
  />
);

function GLTFSampleViewerLink({modelUrl}: {modelUrl: string}): React.ReactNode {
  if (!modelUrl.startsWith('https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/')) {
    return null;
  }
  const viewer = new URL('https://github.khronos.org/glTF-Sample-Viewer-Release/');
  viewer.searchParams.set('model', modelUrl);
  return (
    <p><a href={viewer.href} target="_blank" rel="noopener noreferrer">Open in Khronos glTF Sample Viewer</a></p>
  );
}

export const GLTFFeatureExample: React.FC<WebsiteExampleProps & {feature: GLTFFeature}> = ({feature, ...props}) => {
  const loadTemplate = useMemo(() => async () => {
    const {default: FeatureApp} = await loadGLTFFeatureApp();
    return {default: class ConfiguredFeatureApp extends FeatureApp {
      static info = FeatureApp.getInfo(feature);
      constructor(animationProps: AnimationProps) { super(animationProps, feature); }
    }};
  }, [feature]);
  return <LumaExample id={`gltf-${feature}`} directory="showcase" sourcePath="examples/gltf/features/app.ts" infoBoxAppearance="cinematic" loadTemplate={loadTemplate} config={exampleConfig} showStats={false} {...props}>
    {props.children}
    <GLTFSampleViewerLink modelUrl={GLTF_FEATURE_PRESETS[feature].modelUrl} />
  </LumaExample>;
};

export const GLTFAudioExample: React.FC<WebsiteExampleProps & {feature?: GLTFAudioFeature}> = ({feature = 'emitter', ...props}) => {
  const loadTemplate = useMemo(() => async () => {
    const {default: AudioApp} = await loadGLTFAudioApp();
    return {default: class ConfiguredAudioApp extends AudioApp {
      static info = feature === 'environment' ? AudioApp.environmentInfo : feature === 'graph' ? AudioApp.graphInfo : AudioApp.info;
      constructor(animationProps: AnimationProps) { super(animationProps, feature); }
    }};
  }, [feature]);
  return <LumaExample id={feature === 'environment' ? 'gltf-audio-environment' : feature === 'graph' ? 'gltf-audio-graph' : 'gltf-audio'} directory="showcase" infoBoxAppearance="cinematic" sourcePath="examples/gltf/audio/app.ts" loadTemplate={loadTemplate} config={exampleConfig} showStats={false} {...props} />;
};

export const GPURigidBodyWorldExample: React.FC<{scene?: RigidBodyScene; title?: string}> = ({scene, title = 'Rigid Body Lab'}) => {
  const baseSource = useBaseUrl('/standalone-examples/gpu-rigid-body-world/index.html');
  const source = scene ? `${baseSource}?scene=${encodeURIComponent(scene)}` : baseSource;
  return <ExamplePage style={{background: '#050b18', minHeight: '720px'}}>
    <iframe title={title} src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const OffroadBuggyExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/offroad-buggy/index.html');
  return <ExamplePage style={{background: '#101820', minHeight: '720px'}}>
    <iframe title="Off-road Buggy" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const PhysicsStressExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/physics-stress/index.html');
  return <ExamplePage style={{background: '#101820', minHeight: '720px'}}>
    <iframe title="Physics Stress Lab" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const AuthoredSceneStressExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample id="authored-scene-stress" title="Authored Scene Stress Lab" directory="gltf"
    loadTemplate={() => import('../../examples/gltf/authored-scene-stress/app')}
    config={exampleConfig} devices={['webgpu']} {...props} />
);

/** A composed glTF 2.1 scene with independent GPU ragdoll puppets. */
export const MarionetteTheaterExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample id="marionette-theater" title="Marionette Theater" directory="gltf"
    sourcePath="examples/gltf/authored-scene-stress/ragdoll-app.ts"
    infoBoxAppearance="cinematic"
    loadTemplate={() => import('../../examples/gltf/authored-scene-stress/ragdoll-app')}
    config={exampleConfig} devices={['webgpu']} {...props} />
);

export const VectorObservatoryExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/vector-observatory/index.html');
  return <ExamplePage style={{background: '#050c14', minHeight: '820px'}}>
    <iframe title="Vector Observatory" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const PhysicsBatchExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/physics-batch/index.html');
  return <ExamplePage style={{background: '#101820', minHeight: '720px'}}>
    <iframe title="Physics Batch Lab" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const WreckingBallExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/gpu-rigid-body-world/wrecking-ball.html');
  return <ExamplePage style={{background: '#101820', minHeight: '720px'}}>
    <iframe title="Wrecking Ball" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const GPUSphereWorldExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/gpu-sphere-world/index.html');
  return <ExamplePage style={{background: '#101820', minHeight: '720px'}}>
    <iframe title="Sphere World" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const GPUSphereScaleExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/gpu-sphere-scale/index.html');
  return <ExamplePage style={{background: '#101820', minHeight: '720px'}}>
    <iframe title="Large Sphere World" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const GPUPoolExample: React.FC = () => {
  const source = useBaseUrl('/standalone-examples/gpu-pool/index.html');
  return <ExamplePage style={{background: '#101820', minHeight: '720px'}}>
    <iframe title="GPU Pool Practice" src={source} style={{border: 0, height: '100%', inset: 0, position: 'absolute', width: '100%'}} />
  </ExamplePage>;
};

export const LightmapBakingExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="lightmap-baking"
    title="Lightmap Baking"
    directory="api"
    loadTemplate={loadLightmapBakingApp}
    config={exampleConfig}
    devices={['webgl2', 'webgpu']}
    {...props}
  />
);

export const BakedCornellBoxExample: React.FC<WebsiteExampleProps> = props => (
  <LumaExample
    id="baked-cornell-box"
    title="Baked Cornell Box"
    directory="api"
    loadTemplate={loadBakedCornellBoxApp}
    config={exampleConfig}
    devices={['webgpu']}
    {...props}
  />
);
