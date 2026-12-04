// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {AnimationProps} from '@luma.gl/engine/api';
import type {LightingProps} from '@luma.gl/shaders/modules';
import type {MaterialPanel} from './material-panel';

/** Begin CPU loading immediately. The host can create the animation loop when its device is ready. */
export function prepareMaterialViewer(
  url: string,
  options: {
    embedded?: boolean;
    animate?: boolean;
    studioLighting?: boolean;
    lighting?: LightingProps;
  },
  panel: MaterialPanel
) {
  const controller = new AbortController();
  const mobile = options.embedded && window.matchMedia('(pointer: coarse)').matches;
  const data = import('./load-gltf-asset').then(({loadGLTFAsset}) =>
    loadGLTFAsset(url, {
      signal: controller.signal,
      gltf: {
        excludeExtensions: ['KHR_texture_transform'],
        ...(mobile ? {streamGLB: true, maxTextureDimension: 1024} : {})
      }
    })
  );
  // The device may finish initializing after the request rejects.
  void data.catch(() => {});
  const asset = {data, signal: controller.signal};
  return {
    close: () => controller.abort(),
    async loadTemplate() {
      const [{default: Viewer}, Spinner] = await Promise.all([
        import('./app'),
        options.embedded
          ? import('@luma.gl/engine/models').then(module => module.Spinner3DModel)
          : undefined
      ]);
      return {
        default: class extends Viewer {
          constructor(props: AnimationProps) {
            super(props, {
              asset,
              modelUrl: url,
              animate: options.animate,
              comparisonView: options.embedded,
              studioLighting: options.studioLighting,
              get lighting() {
                return options.lighting;
              },
              createLoadingModel: Spinner ? device => new Spinner(device) : undefined,
              onLoad: panel.attachScene,
              onUnload: panel.detachScene
            });
          }
        }
      };
    }
  };
}
