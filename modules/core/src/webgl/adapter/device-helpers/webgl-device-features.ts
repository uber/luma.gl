// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// Feature detection for WebGL
// Provides a function that enables simple checking of which WebGL features are

import {DeviceFeature, DeviceFeatures, isHTMLInCanvasSupported} from '../../../api/index';
import {GLExtensions} from '../../../webgl-constants/index';
import {getWebGLExtension} from '../../context/helpers/webgl-extensions';
import {
  isTextureFeature,
  checkTextureFeature,
  TEXTURE_FEATURES
} from '../converters/webgl-texture-table';

/**
 * Defines luma.gl "feature" names and semantics
 * when value is 'string' it is the name of the extension that enables this feature
 */
type WebGLFeatureDefinition = boolean | string | ((gl: WebGL2RenderingContext) => boolean);

const WEBGL_FEATURES: Partial<Record<DeviceFeature, WebGLFeatureDefinition>> = {
  // optional WebGPU features
  // WebGPU `depth-clip-control` enables `unclippedDepth`. Both it and EXT_depth_clamp turn off
  // near/far clipping and clamp the fragment depth to the depth range. The name is from WebGPU.
  // It does not mean EXT_clip_control. See 'clip-control-webgl' for that extension.
  'depth-clip-control': 'EXT_depth_clamp',
  'timestamp-query': 'EXT_disjoint_timer_query_webgl2',
  // "indirect-first-instance"
  // Textures are handled by getTextureFeatures()
  // 'depth32float-stencil8' // GPUTextureFormat 'depth32float-stencil8'

  // optional WebGL features
  'compilation-status-async-webgl': 'KHR_parallel_shader_compile',
  'stencil-texturing-webgl': 'WEBGL_stencil_texturing',
  'clip-control-webgl': 'EXT_clip_control',
  'html-in-canvas': gl =>
    isHTMLInCanvasSupported() &&
    typeof (
      gl as WebGL2RenderingContext & {
        texElementImage2D?: unknown;
      }
    ).texElementImage2D === 'function',
  'polygon-mode-webgl': 'WEBGL_polygon_mode',
  'polygon-offset-clamp-webgl': 'EXT_polygon_offset_clamp',
  'provoking-vertex-webgl': 'WEBGL_provoking_vertex',
  'shader-clip-cull-distance-webgl': 'WEBGL_clip_cull_distance',
  'shader-noperspective-interpolation-webgl': 'NV_shader_noperspective_interpolation',
  'shader-conservative-depth-webgl': 'EXT_conservative_depth'

  // Textures are handled by getTextureFeatures()
};

/**
 * WebGL extensions exposed as luma.gl features
 * To minimize GL log noise and improve performance, this class ensures that
 * - WebGL extensions are not queried until the corresponding feature is checked.
 * - WebGL extensions are only queried once.
 */
export class WebGLDeviceFeatures extends DeviceFeatures {
  protected gl: WebGL2RenderingContext;
  protected extensions: GLExtensions;
  protected testedFeatures = new Set<DeviceFeature>();

  constructor(
    gl: WebGL2RenderingContext,
    extensions: GLExtensions,
    disabledFeatures: Partial<Record<DeviceFeature, boolean>>
  ) {
    super([], disabledFeatures);
    this.gl = gl;
    this.extensions = extensions;
    // TODO - is this really needed?
    // Enable EXT_float_blend first: https://developer.mozilla.org/en-US/docs/Web/API/EXT_float_blend
    getWebGLExtension(gl, 'EXT_color_buffer_float', extensions);
  }

  override *[Symbol.iterator](): IterableIterator<DeviceFeature> {
    const features = this.getFeatures();
    for (const feature of features) {
      if (this.has(feature)) {
        yield feature;
      }
    }
    return [];
  }

  override has(feature: DeviceFeature): boolean {
    if (this.disabledFeatures?.[feature]) {
      return false;
    }

    // We have already tested this feature
    if (!this.testedFeatures.has(feature)) {
      this.testedFeatures.add(feature);

      // Check the feature once
      if (isTextureFeature(feature) && checkTextureFeature(this.gl, feature, this.extensions)) {
        this.features.add(feature);
      }

      if (this.getWebGLFeature(feature)) {
        this.features.add(feature);
      }
    }
    return this.features.has(feature);
  }

  // FOR DEVICE

  initializeFeatures() {
    // Initialize all features by checking them.
    // Except WEBGL_polygon_mode since Chrome logs ugly console warnings
    const features = this.getFeatures().filter(feature => feature !== 'polygon-mode-webgl');
    for (const feature of features) {
      this.has(feature);
    }
  }

  // IMPLEMENTATION

  getFeatures() {
    return [...Object.keys(WEBGL_FEATURES), ...Object.keys(TEXTURE_FEATURES)] as DeviceFeature[];
  }

  /** Extract all WebGL features */
  protected getWebGLFeature(feature: DeviceFeature): boolean {
    const featureInfo = WEBGL_FEATURES[feature];
    // string value requires checking the corresponding WebGL extension
    const isSupported =
      typeof featureInfo === 'string'
        ? Boolean(getWebGLExtension(this.gl, featureInfo, this.extensions))
        : typeof featureInfo === 'function'
          ? featureInfo(this.gl)
          : Boolean(featureInfo);

    return isSupported;
  }
}
