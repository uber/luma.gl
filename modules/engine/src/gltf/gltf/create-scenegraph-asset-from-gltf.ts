// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, type Device, type RenderPass} from '@luma.gl/core/api';
import {Matrix4} from '@math.gl/core/matrix';
import {ScenegraphAsset, ScenegraphBatch, type ScenegraphView} from '../../scenegraph/scenegraph';
import {GLTFAnimatedCrowd, type GLTFCrowdActor} from './gltf-animated-crowd';
import type {GLTFPostprocessed} from '../types/gltf-postprocessed-schema';

/** Prepare a single-scene asset for repeated placement. Capacity bounds visible copies per graph. */
export function createScenegraphAssetFromGLTF(
  device: Device,
  source: GLTFPostprocessed,
  options: {capacity: number}
): ScenegraphAsset {
  assert(
    source.scenes.length === 1 && Number.isSafeInteger(options.capacity) && options.capacity > 0
  );
  // Static placements use authored transforms and weights. Selecting even a paused clip
  // would sample its first key while constructing the shared scene and its actors.
  return new GLTFPlacementAsset({
    device,
    source: {...source, animations: []},
    capacity: options.capacity
  });
}

class GLTFPlacementAsset extends ScenegraphAsset {
  constructor(private data: {device: Device; source: GLTFPostprocessed; capacity: number} | null) {
    super();
  }

  createBatch(): ScenegraphBatch {
    const data = this.data;
    assert(data);
    return new GLTFPlacementBatch(
      new GLTFAnimatedCrowd(data.device, data.source, {capacity: data.capacity})
    );
  }

  protected override onDestroy(): void {
    this.data = null;
  }
}

class GLTFPlacementBatch extends ScenegraphBatch {
  private readonly actors: GLTFCrowdActor[] = [];

  constructor(private readonly crowd: GLTFAnimatedCrowd) {
    super();
  }

  draw(pass: RenderPass, transforms: readonly Matrix4[], view: ScenegraphView): number {
    assert(transforms.length <= this.crowd.capacity);
    if (transforms.length > this.actors.length) {
      const additions = transforms
        .slice(this.actors.length)
        .map(transform => ({transform, playing: false}));
      this.actors.push(...this.crowd.addActors(additions));
    } else if (transforms.length < this.actors.length) {
      this.crowd.removeActors(this.actors.splice(transforms.length).map(actor => actor.id));
    }
    for (const [index, matrix] of transforms.entries()) this.actors[index].root.setMatrix(matrix);
    this.crowd.refresh();
    const identity = new Matrix4();
    for (const model of this.crowd.models) {
      model.shaderInputs.setProps({
        pbrProjection: {
          camera: view.cameraPosition,
          modelViewProjectionMatrix: view.viewProjectionMatrix,
          modelMatrix: identity,
          normalMatrix: identity
        }
      });
    }
    return this.crowd.draw(pass);
  }

  protected override onDestroy(): void {
    this.crowd.destroy();
    this.actors.length = 0;
  }
}
