// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  assert,
  type Device,
  type RenderPass,
  type RenderBundle,
  type RenderBundleEncoderProps,
  type Framebuffer
} from '@luma.gl/core/api';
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
  return new GLTFPlacementAsset({device, source, capacity: options.capacity});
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

  private bundle: RenderBundle | null = null;
  private bundleKey = '';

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
    // The slot's buffers remain stable across camera and transform updates.
    const framebuffer =
      pass.props.framebuffer ?? (pass as RenderPass & {framebuffer?: Framebuffer}).framebuffer;
    if (
      view.id === undefined ||
      pass.device.type !== 'webgpu' ||
      !framebuffer ||
      framebuffer.props.samples === 4
    ) {
      return this.crowd.draw(pass);
    }
    const depth = framebuffer.depthStencilAttachment;
    const descriptor: RenderBundleEncoderProps = {
      colorAttachmentFormats: framebuffer.colorAttachments.map(
        attachment => attachment && (attachment.props.format ?? attachment.texture.format)
      ) as RenderBundleEncoderProps['colorAttachmentFormats'],
      depthStencilAttachmentFormat: ((depth && (depth.props.format ?? depth.texture.format)) ||
        false) as RenderBundleEncoderProps['depthStencilAttachmentFormat'],
      depthReadOnly: pass.props.depthReadOnly,
      stencilReadOnly: pass.props.stencilReadOnly
    };
    const counts = this.crowd.models.map(model => model.instanceCount);
    const drawCount = counts.filter(count => count > 0).length;
    const key = JSON.stringify([descriptor, counts]);
    if (!this.bundle || this.bundleKey !== key) {
      this.bundle?.destroy();
      this.bundle = null;
      const encoder = pass.device.createRenderBundleEncoder(descriptor);
      try {
        const recorded = this.crowd.draw(encoder);
        const bundle = encoder.finish();
        if (recorded !== drawCount) {
          // Retry pending model bindings on the next draw.
          pass.executeBundles([bundle]);
          bundle.destroy();
          return recorded;
        }
        this.bundle = bundle;
        this.bundleKey = key;
      } finally {
        encoder.destroy();
      }
    } else {
      for (const model of this.crowd.models) model.updateShaderInputs();
    }
    pass.executeBundles([this.bundle]);
    return drawCount;
  }

  protected override onDestroy(): void {
    this.bundle?.destroy();
    this.crowd.destroy();
    this.actors.length = 0;
  }
}
