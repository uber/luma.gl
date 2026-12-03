// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import bakedCornellBoxSupport from './api/baked-cornell-box/mobile-support';

import lightmapBakingSupport from './api/lightmap-baking/mobile-support';
import pbrShadowsSupport from './api/pbr-shadows/mobile-support';
import prefilteredEnvironmentSupport from './api/prefiltered-environment/mobile-support';
import gltfBillboardSupport from './gltf/features/mobile-support';
import gltfAudioSupport from './gltf/audio/mobile-support';
import gltfInteractivitySupport from './deck/gltf-interactivity/mobile-support';
import geometrySupport from './experimental/gpu-geometry/mobile-support';
import pointCloudSupport from './experimental/gpu-pointcloud/mobile-support';
import pointCloudOctreeSupport from './experimental/gpu-pointcloud-octree/mobile-support';
import threeSupport from './experimental/three/mobile-support';
import dominoJunctionSupport from './three/domino-junction/mobile-support';
import galacticVortexSupport from './three/galactic-vortex/mobile-support';
import threeDeckLayersSupport from './three/deck-layers/mobile-support';
import gltfPhysicsSupport from './gltf/physics/mobile-support';
import authoredSceneStressSupport, {
  marionetteTheaterSupport
} from './gltf/authored-scene-stress/mobile-support';
import poolSupport from './experimental/gpu-pool/mobile-support';
import sphereWorldSupport from './experimental/gpu-sphere-world/mobile-support';
import sphereScaleSupport from './experimental/gpu-sphere-scale/mobile-support';
import vectorObservatorySupport from './experimental/vector-observatory/mobile-support';
import physicsBatchSupport from './experimental/physics-batch/mobile-support';
import offroadBuggySupport from './experimental/offroad-buggy/mobile-support';
import physicsStressSupport from './experimental/physics-stress/mobile-support';
import rigidBodyWorldSupport from './experimental/gpu-rigid-body-world/mobile-support';
import type {ExampleSupportDefinition} from './example-support';
import standaloneSupport0 from './api/texture-compressed/mobile-support';
import standaloneSupport1 from './integrations/hello-react/mobile-support';
import standaloneSupport2 from './showcase/algebraic-varieties/mobile-support';
import support0 from './showcase/gaussian-splat-viewer/mobile-support';
import reconstructionSupport from './showcase/gaussian-splats/reconstruction/mobile-support';
import support1 from './showcase/gaussian-splats/mobile-support';
import support2 from './showcase/instancing/mobile-support';
import support3 from './showcase/globe/mobile-support';
import support4 from './showcase/packet-spraying/mobile-support';
import riverSupport from './showcase/the-river-remembers/mobile-support';
import canyonSupport from './showcase/canyon-echo/mobile-support';
import support5 from './showcase/dof/mobile-support';
import support6 from './experimental/bloom/mobile-support';
import support7 from './showcase/persistence/mobile-support';
import support8 from './gltf/asset-studio/mobile-support';
import support9 from './anari/scenes/mobile-support';
import support10 from './showcase/lightstorm-megacity/mobile-support';
import support11 from './showcase/llm-network/mobile-support';
import support12 from './experimental/gpu-volume-lab/mobile-support';
import support13 from './experimental/volumetric-fire-forge/mobile-support';
import support14 from './showcase/tempest-ocean/mobile-support';
import support15 from './experimental/spectral-caustics/mobile-support';
import support16 from './experimental/fluid-foundry/mobile-support';
import support17 from './experimental/virtual-geometry-canyon/mobile-support';
import support18 from './experimental/advanced-effects/mobile-support';
import support19 from './experimental/deferred-rendering/mobile-support';
import support20 from './experimental/shadow-map/mobile-support';
import support21 from './v10/gpgpu/mobile-support';
import gpuSimpleGraphSupport from './v10/gpu-simple-graph/mobile-support';
import support22 from './experimental/gpu-frustum-culling/mobile-support';
import parquetSupport from './experimental/gpu-parquet-constellation/mobile-support';
import support23 from './experimental/gpu-trace-viewer/mobile-support';
import timeSeriesSupport from './experimental/gpu-timeseries/mobile-support';
import support24 from './experimental/gpu-graph-explorer/mobile-support';
import support25 from './experimental/gpu-trace-scene/mobile-support';
import support26 from './experimental/gpu-scene-graph/mobile-support';
import sceneEffectAttachmentsSupport from './experimental/scene-effect-attachments/mobile-support';
import support27 from './showcase/vector-field-lab/mobile-support';
import support28 from './showcase/quantum-state-studio/mobile-support';
import support29 from './experimental/gpu-sort/mobile-support';
import support30 from './experimental/gpu-data-analysis/mobile-support';
import support31 from './showcase/million-row-crossfilter/mobile-support';
import support32 from './showcase/raster-lab/mobile-support';
import support33 from './showcase/billion-point-spatial-atlas/mobile-support';
import support34 from './experimental/gpt-2/mobile-support';
import support35 from './api/animation/mobile-support';
import support36 from './showcase/postprocessing/mobile-support';
import support37 from './api/blending/mobile-support';
import support38 from './api/multi-canvas/mobile-support';
import support39 from './api/cubemap/mobile-support';
import support40 from './api/texture-3d/mobile-support';
import support41 from './api/texture-sampling/mobile-support';
import support42 from './api/texture-tester/mobile-support';
import support43 from './api/video-texture/mobile-support';
import support44 from './api/render-bundles/mobile-support';
import support45 from './integrations/external-context/mobile-support';
import support46 from './integrations/react-strict-mode/mobile-support';
import support47 from './tutorials/hello-triangle/mobile-support';
import support48 from './tutorials/hello-triangle-geometry/mobile-support';
import support49 from './tutorials/hello-cube/mobile-support';
import support50 from './tutorials/lighting/mobile-support';
import support51 from './tutorials/hello-gltf/mobile-support';
import support52 from './tutorials/two-cubes/mobile-support';
import support53 from './tutorials/instanced-cubes/mobile-support';
import support54 from './tutorials/hello-instancing/mobile-support';
import support55 from './tutorials/shader-modules/mobile-support';
import support56 from './tutorials/shader-injection/mobile-support';
import support57 from './tutorials/shader-plugins/mobile-support';
import slangParticlesSupport from './tutorials/slang-particles/mobile-support';
import slangShadersSupport from './tutorials/slang-shaders/mobile-support';
import support58 from './tutorials/transform-feedback/mobile-support';
import support59 from './tutorials/transform/mobile-support';
import support60 from './experimental/a-buffer/mobile-support';
import support61 from './experimental/antialiasing/mobile-support';
import support62 from './experimental/fp64/mobile-support';
import support63 from './experimental/text-space-crawl/mobile-support';
import support64 from './experimental/html-ui-prism/mobile-support';
import support65 from './experimental/webxr-kaleidoscope/mobile-support';
import support66 from './arrow/arrow-points/mobile-support';
import support67 from './arrow/arrow-filtering/mobile-support';
import support68 from './arrow/arrow-lines/mobile-support';
import support69 from './arrow/arrow-polygons/mobile-support';
import support70 from './arrow/arrow-geoarrow/mobile-support';
import support71 from './arrow/arrow-float64-precision/mobile-support';
import support72 from './arrow/arrow-text-2d/mobile-support';
import support73 from './arrow/arrow-temporal-starfield/mobile-support';
import support74 from './arrow/arrow-time-columns/mobile-support';
import support75 from './arrow/arrow-mesh-geometry/mobile-support';
import support76 from './arrow/arrow-particles/mobile-support';
import support77 from './arrow/arrow-dggs-polygons/mobile-support';
import support78 from './arrow/arrow-columns/mobile-support';
import support79 from './deck/arrow-path-layer/mobile-support';
import support80 from './deck/arrow-polygon-layer/mobile-support';
import support81 from './deck/arrow-text-layer/mobile-support';
import support82 from './deck/gpu-spatial-taxi/mobile-support';
import support83 from './deck/gpu-graph-explorer/mobile-support';
import support84 from './deck/gpu-culled-trace/mobile-support';
import support85 from './showcase/spectral-wave-lab/mobile-support';

/**
 * Metadata-only support registry. Importing this file never imports an example application.
 */
export const EXAMPLE_SUPPORT_REGISTRY: Readonly<Record<string, ExampleSupportDefinition>> = {
  'showcase/gaussian-splat-viewer': support0,
  'showcase/gaussian-splats/reconstruction': reconstructionSupport,
  'showcase/gaussian-splats': support1,
  'showcase/instancing': support2,
  'showcase/globe': support3,
  'showcase/packet-spraying': support4,
  'showcase/the-river-remembers': riverSupport,
  'showcase/canyon-echo': canyonSupport,
  'showcase/dof': support5,
  'experimental/bloom': support6,
  'showcase/persistence': support7,
  'gltf/asset-studio': support8,
  'gltf/clearcoat': {...support8, id: 'gltf/clearcoat', sourceDirectory: 'gltf/asset-studio'},
  'gltf/sheen': {...support8, id: 'gltf/sheen', sourceDirectory: 'gltf/asset-studio'},
  'gltf/iridescence': {...support8, id: 'gltf/iridescence', sourceDirectory: 'gltf/asset-studio'},
  'gltf/anisotropy': {...support8, id: 'gltf/anisotropy', sourceDirectory: 'gltf/asset-studio'},
  'showcase/gltf-audio': gltfAudioSupport,
  'showcase/gltf-audio-environment': {...gltfAudioSupport, id: 'showcase/gltf-audio-environment'},
  'showcase/gltf-audio-graph': {...gltfAudioSupport, id: 'showcase/gltf-audio-graph'},
  'anari/scenes': support9,
  'showcase/lightstorm-megacity': support10,
  'showcase/llm-network': support11,
  'experimental/gpu-volume-lab': support12,
  'experimental/volumetric-fire-forge': support13,
  'showcase/tempest-ocean': support14,
  'experimental/spectral-caustics': support15,
  'experimental/fluid-foundry': support16,
  'experimental/virtual-geometry-canyon': support17,
  'experimental/advanced-effects': support18,
  'experimental/deferred-rendering': support19,
  'experimental/shadow-map': support20,
  'v10/gpgpu': support21,
  'v10/gpu-simple-graph': gpuSimpleGraphSupport,
  'experimental/gpu-frustum-culling': support22,
  'experimental/gpu-trace-viewer': support23,
  'experimental/gpu-graph-explorer': support24,
  'experimental/gpu-geometry': geometrySupport,
  'experimental/gpu-pointcloud': pointCloudSupport,
  'experimental/gpu-pointcloud-octree': pointCloudOctreeSupport,
  'experimental/gpu-timeseries': timeSeriesSupport,
  'experimental/gpu-trace-scene': support25,
  'experimental/gpu-scene-graph': support26,
  'experimental/scene-effect-attachments': sceneEffectAttachmentsSupport,
  'showcase/vector-field-lab': support27,
  'showcase/quantum-state-studio': support28,
  'experimental/gpu-sort': support29,
  'experimental/gpu-data-analysis': support30,
  'showcase/million-row-crossfilter': support31,
  'showcase/raster-lab': support32,
  'showcase/billion-point-spatial-atlas': support33,
  'experimental/gpt-2': support34,
  'api/animation': support35,
  'showcase/postprocessing': support36,
  'api/blending': support37,
  'api/multi-canvas': support38,
  'api/cubemap': support39,
  'api/texture-3d': support40,
  'api/texture-sampling': support41,
  'api/texture-tester': support42,
  'api/video-texture': support43,
  'api/render-bundles': support44,
  'integrations/external-context': support45,
  'experimental/three': threeSupport,
  'three/galactic-vortex': galacticVortexSupport,
  'three/domino-junction': dominoJunctionSupport,
  'three/deck-layers': threeDeckLayersSupport,
  'gltf/physics': gltfPhysicsSupport,
  'gltf/authored-scene-stress': authoredSceneStressSupport,
  'gltf/marionette-theater': marionetteTheaterSupport,
  'experimental/gpu-pool': poolSupport,
  'experimental/gpu-sphere-world': sphereWorldSupport,
  'experimental/gpu-sphere-scale': sphereScaleSupport,
  'experimental/gpu-rigid-body-world': rigidBodyWorldSupport,
  'experimental/newtons-cradle': {
    ...rigidBodyWorldSupport,
    id: 'experimental/newtons-cradle',
    sourceDirectory: 'experimental/gpu-rigid-body-world'
  },
  'experimental/dominoes': {
    ...rigidBodyWorldSupport,
    id: 'experimental/dominoes',
    sourceDirectory: 'experimental/gpu-rigid-body-world'
  },
  'experimental/wrecking-ball': {
    ...rigidBodyWorldSupport,
    id: 'experimental/wrecking-ball',
    sourceDirectory: 'experimental/gpu-rigid-body-world'
  },
  'experimental/vector-observatory': vectorObservatorySupport,
  'experimental/physics-batch': physicsBatchSupport,
  'experimental/offroad-buggy': offroadBuggySupport,
  'experimental/physics-stress': physicsStressSupport,
  'integrations/react-strict-mode': support46,
  'tutorials/hello-triangle': support47,
  'tutorials/hello-triangle-geometry': support48,
  'tutorials/hello-cube': support49,
  'tutorials/lighting': support50,
  'tutorials/hello-gltf': support51,
  'showcase/gltf-billboard': gltfBillboardSupport,
  'showcase/gltf-scatter': {...gltfBillboardSupport, id: 'showcase/gltf-scatter'},
  'showcase/gltf-area-lights': {...gltfBillboardSupport, id: 'showcase/gltf-area-lights'},
  'showcase/gltf-lightmap': {...gltfBillboardSupport, id: 'showcase/gltf-lightmap'},
  'tutorials/two-cubes': support52,
  'tutorials/instanced-cubes': support53,
  'tutorials/hello-instancing': support54,
  'tutorials/shader-modules': support55,
  'tutorials/shader-injection': support56,
  'tutorials/shader-plugins': support57,
  'tutorials/slang-shaders': slangShadersSupport,
  'tutorials/slang-particles': slangParticlesSupport,
  'tutorials/transform-feedback': support58,
  'tutorials/transform': support59,
  'experimental/a-buffer': support60,
  'experimental/antialiasing': support61,
  'experimental/fp64': support62,
  'experimental/text-space-crawl': support63,
  'experimental/html-ui-prism': support64,
  'experimental/webxr-kaleidoscope': support65,
  'arrow/arrow-points': support66,
  'arrow/arrow-filtering': support67,
  'arrow/arrow-lines': support68,
  'arrow/arrow-polygons': support69,
  'arrow/arrow-geoarrow': support70,
  'arrow/arrow-float64-precision': support71,
  'arrow/arrow-text-2d': support72,
  'arrow/arrow-temporal-starfield': support73,
  'arrow/arrow-time-columns': support74,
  'arrow/arrow-mesh-geometry': support75,
  'arrow/arrow-particles': support76,
  'arrow/arrow-dggs-polygons': support77,
  'arrow/arrow-columns': support78,
  'deck/gltf-interactivity': gltfInteractivitySupport,
  'deck/arrow-path-layer': support79,
  'deck/arrow-polygon-layer': support80,
  'deck/arrow-text-layer': support81,
  'deck/gpu-spatial-taxi': support82,
  'deck/gpu-graph-explorer': support83,
  'deck/gpu-culled-trace': support84,
  'showcase/spectral-wave-lab': support85,
  'api/texture-compressed': standaloneSupport0,
  'api/lightmap-baking': lightmapBakingSupport,
  'api/baked-cornell-box': bakedCornellBoxSupport,

  'api/pbr-shadows': pbrShadowsSupport,
  'api/prefiltered-environment': prefilteredEnvironmentSupport,
  'integrations/hello-react': standaloneSupport1,
  'showcase/algebraic-varieties': standaloneSupport2,
  'experimental/gpu-parquet-constellation': parquetSupport,
  'homepage/instancing': support2
};

export function getExampleSupportDefinition(id: string): ExampleSupportDefinition | undefined {
  return EXAMPLE_SUPPORT_REGISTRY[id];
}
