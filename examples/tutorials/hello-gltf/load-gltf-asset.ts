// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {GLTFLoader, type GLTFLoaderOptions} from '@loaders.gl/scene/gltf';

/** Fetch and decode a glTF asset independently of the rendering device. */
export function loadGLTFAsset(url: string, options?: GLTFLoaderOptions) {
  options?.signal?.throwIfAborted();
  return load(url, GLTFLoader, options);
}
