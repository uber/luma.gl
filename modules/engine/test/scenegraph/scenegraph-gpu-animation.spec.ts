// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, Texture} from '@luma.gl/core/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  AnimationClip,
  AnimationMixer,
  AnimationTrack,
  MixerAnimationClip,
  Model,
  ScenegraphAnimator,
  ScenegraphGPUAnimationResources,
  bakeScenegraphGPUAnimation,
  getScenegraphGPUPlaybackClip,
  planScenegraphGPUAnimation
} from '@luma.gl/engine/api';
import {GroupNode, ModelNode, makeNodeAnimationBinding} from '@luma.gl/engine/scenegraph';
import {gpuAnimation} from '@luma.gl/shaders';
import {expect, test, vi} from 'vitest';

test('a programmatic scenegraph renders baked poses without evaluating live pose tracks', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    context.skip();
    return;
  }

  const root = new GroupNode();
  const track = new AnimationTrack({
    times: [0, 1],
    values: [
      [-0.5, 0, 0],
      [0.5, 0, 0]
    ],
    binding: makeNodeAnimationBinding(root, 'translation')
  });
  let property = 0;
  const propertyTrack = new AnimationTrack({
    times: [0, 1],
    values: [[0], [2]],
    binding: {
      setValue: value => {
        property = value[0];
      }
    }
  });
  const clip = new AnimationClip({name: 'move', tracks: [track, propertyTrack]});
  const {layout} = planScenegraphGPUAnimation(
    [clip],
    [{jointCount: 0, morphTargetCount: 0}],
    {sampleRate: 2},
    device
  );
  expect(layout).toBeTruthy();
  const resources = new ScenegraphGPUAnimationResources(device, layout!, 0, 0);
  root.add(
    new ModelNode({
      gpuAnimation: resources,
      managedResources: [resources],
      model: new Model(device, {
        source: /* wgsl */ `
        @vertex fn vertexMain(
          @builtin(vertex_index) vertexIndex: u32,
          @location(0) instanceAnimationFrames: vec4f,
          @location(1) instanceAnimationBlend: vec4f
        ) -> @builtin(position) vec4f {
          let triangle = array(vec2f(-0.2, -0.2), vec2f(0.2, -0.2), vec2f(0.0, 0.2));
          return sampleGPUAnimationMatrix(instanceAnimationFrames, instanceAnimationBlend, 0u, 4u)
            * vec4f(triangle[vertexIndex], 0.0, 1.0);
        }

        @fragment fn fragmentMain() -> @location(0) vec4f {
          return vec4f(1.0, 0.0, 0.0, 1.0);
        }
      `,
        defines: resources.defines,
        modules: [gpuAnimation],
        attributes: resources.attributes,
        bufferLayout: resources.bufferLayout,
        bindings: resources.bindings,
        vertexCount: 3,
        instanceCount: 1,
        isInstanced: true
      })
    })
  );
  const updatePlayback = bakeScenegraphGPUAnimation({
    scenes: [root],
    clips: [clip],
    layout: layout!,
    targets: [{node: root, resources}]
  });
  const mixer = new AnimationMixer();
  const animator = new ScenegraphAnimator(
    [new MixerAnimationClip(getScenegraphGPUPlaybackClip(clip), mixer)],
    mixer,
    {
      autoplay: 'first',
      onUpdate: () => updatePlayback(animator)
    }
  );

  const color = device.createTexture({
    width: 32,
    height: 32,
    format: device.preferredColorFormat,
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const framebuffer = device.createFramebuffer({colorAttachments: [color]});
  const {byteLength, bytesPerRow} = color.computeMemoryLayout({width: 32, height: 32});
  const readback = device.createBuffer({byteLength, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  const evaluate = vi.spyOn(track, 'evaluate');
  try {
    const alphaAt = async (time: number, column: number): Promise<number> => {
      animator.setTime(time);
      const pass = device.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 0]});
      root.traverse(node => {
        if (node instanceof ModelNode) expect(node.model.draw(pass)).toBe(true);
      });
      pass.end();
      device.submit();
      color.readBuffer({width: 32, height: 32}, readback);
      const pixels = new Uint8Array(await readback.readAsync(0, byteLength));
      return pixels[16 * bytesPerRow + column * 4 + 3];
    };
    expect(await alphaAt(0, 8)).toBe(255);
    expect(await alphaAt(500, 16)).toBe(255);
    expect(await alphaAt(500, 8)).toBe(0);
    expect(Array.from(root.position)).toEqual([0, 0, 0]);
    expect(evaluate).not.toHaveBeenCalled();
    expect(property).toBe(1);
  } finally {
    evaluate.mockRestore();
    readback.destroy();
    framebuffer.destroy();
    color.destroy();
    root.destroy();
  }
});
