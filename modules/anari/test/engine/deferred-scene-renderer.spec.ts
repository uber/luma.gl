// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device, type Framebuffer, Texture} from '@luma.gl/core/api';
import {Geometry} from '@luma.gl/engine/api';
import {GroupNode} from '@luma.gl/engine/scenegraph';
import {
  DeferredSceneRenderer,
  type SceneRenderOptions,
  type SceneSurface
} from '@luma.gl/anari/api';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {Matrix4} from '@math.gl/core/matrix';
import {expect, it, vi} from 'vitest';

/** One PBR texture slot whose enable flag the deferred G-buffer pass must honor. */
type DeferredMaterialMapCase = {
  /** Case label used in assertion messages and frame identifiers. */
  name: string;
  /** Uniform that enables sampling of the slot's texture. */
  flagName: 'baseColorMapEnabled' | 'normalMapEnabled' | 'metallicRoughnessMapEnabled';
  /** Group-3 binding that holds the slot's texture. */
  bindingName: 'pbr_baseColorSampler' | 'pbr_normalSampler' | 'pbr_metallicRoughnessSampler';
  /** Masked materials discard the fragment when an alpha-zero texel is sampled. */
  alphaMode: 'OPAQUE' | 'MASK';
  /** Metallic and roughness factors of the material. */
  metallicRoughnessValues: [number, number];
  /** One RGBA8 texel that visibly changes the deferred output when the texture is sampled. */
  texel: [number, number, number, number];
};

/** Texture slots the G-buffer pass reads, each with a texel that changes the resolved image. */
const DEFERRED_MATERIAL_MAP_CASES: DeferredMaterialMapCase[] = [
  {
    name: 'base-color',
    flagName: 'baseColorMapEnabled',
    bindingName: 'pbr_baseColorSampler',
    alphaMode: 'OPAQUE',
    metallicRoughnessValues: [0, 1],
    texel: [255, 0, 0, 255]
  },
  {
    name: 'base-color-alpha',
    flagName: 'baseColorMapEnabled',
    bindingName: 'pbr_baseColorSampler',
    alphaMode: 'MASK',
    metallicRoughnessValues: [0, 1],
    texel: [255, 255, 255, 0]
  },
  // Tangent-space normal tilted 45 degrees away from the light.
  {
    name: 'normal',
    flagName: 'normalMapEnabled',
    bindingName: 'pbr_normalSampler',
    alphaMode: 'OPAQUE',
    metallicRoughnessValues: [0, 1],
    texel: [218, 128, 218, 255]
  },
  // Green is roughness and blue is metallic, so sampling turns a rough metal into a dielectric.
  {
    name: 'metallic-roughness',
    flagName: 'metallicRoughnessMapEnabled',
    bindingName: 'pbr_metallicRoughnessSampler',
    alphaMode: 'OPAQUE',
    metallicRoughnessValues: [1, 1],
    texel: [0, 255, 0, 255]
  }
];

/** Edge length of the square deferred render target in pixels. */
const DEFERRED_TARGET_SIZE = 32;

/** Linear background that a discarded fragment leaves in the resolved image. */
const DEFERRED_BACKGROUND = [0, 0, 0, 1];

/** Center pixel of a deferred frame and whether the forward pick pass hit the triangle there. */
type DeferredCenterSample = {
  /** RGBA8 bytes of the resolved center pixel. */
  pixel: number[];
  /** Whether picking the center pixel returned the triangle's node. */
  picked: boolean;
};

/**
 * Resolves one deferred frame of a camera-facing triangle and picks its center.
 * A null texture draws the material without the slot's binding.
 */
async function renderDeferredCenter(
  device: Device,
  renderer: DeferredSceneRenderer,
  target: {color: Texture; framebuffer: Framebuffer},
  materialMapCase: DeferredMaterialMapCase,
  texture: Texture | null,
  mapEnabled: boolean
): Promise<DeferredCenterSample> {
  const {name, flagName, bindingName, alphaMode, metallicRoughnessValues} = materialMapCase;
  const identifier = `${name}-${texture ? (mapEnabled ? 'enabled' : 'disabled') : 'untextured'}`;
  const node = new GroupNode({id: identifier});
  const surface: SceneSurface = {
    id: identifier,
    geometry: new Geometry({
      topology: 'triangle-list',
      attributes: {
        POSITION: {size: 3, value: new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0])},
        NORMAL: {size: 3, value: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])},
        TEXCOORD_0: {size: 2, value: new Float32Array([0, 0, 1, 0, 0.5, 1])}
      }
    }),
    material: {
      id: identifier,
      alphaMode,
      uniforms: {
        baseColorFactor: [1, 1, 1, 1],
        metallicRoughnessValues,
        alphaCutoff: 0.5,
        [flagName]: mapEnabled
      },
      bindings: texture ? {[bindingName]: texture} : {}
    },
    transforms: [new Matrix4()],
    nodes: [node]
  };
  const options: SceneRenderOptions = {
    id: identifier,
    surfaces: [surface],
    framebuffer: target.framebuffer,
    camera: {
      viewMatrix: new Matrix4().lookAt({eye: [0, 0, 4], center: [0, 0, 0], up: [0, 1, 0]}),
      projectionMatrix: new Matrix4().perspective({
        fovy: Math.PI / 3,
        aspect: 1,
        near: 0.1,
        far: 100
      }),
      position: [0, 0, 4]
    },
    lights: [{type: 'directional', direction: [0, 0, -1], color: [1, 1, 1], intensity: 1}],
    background: DEFERRED_BACKGROUND
  };
  const layout = target.color.computeMemoryLayout({width: 1, height: 1});
  const readback = device.createBuffer({
    byteLength: layout.byteLength,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  try {
    renderer.render(options);
    device.submit();
    expect(
      Boolean(renderer.getLastDepthTexture(identifier)),
      `${identifier} renders through the G-buffer`
    ).toBe(true);
    const center = DEFERRED_TARGET_SIZE / 2;
    target.color.readBuffer({x: center, y: center, width: 1, height: 1}, readback);
    const pixel = Array.from((await readback.readAsync(0, layout.byteLength)).subarray(0, 4));
    const picked = (await renderer.pick(options, {x: center, y: center})) === node;
    return {pixel, picked};
  } finally {
    readback.destroy();
    renderer.destroyFrame(identifier);
  }
}

/** Returns the largest per-channel difference between two pixels. */
function getLargestChannelDifference(pixel: number[], otherPixel: number[]): number {
  return Math.max(...pixel.map((value, channel) => Math.abs(value - otherPixel[channel])));
}

it('DeferredSceneRenderer resolves generic instanced PBR surfaces within WebGPU core limits', async () => {
  const device = await getWebGPUTestDevice('core');
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const supportsRawValidationErrorScopes =
    device.info.gpu !== 'software' && device.info.gpuType !== 'cpu' && !device.info.fallback;
  if (!supportsRawValidationErrorScopes) {
    void 0;
  }

  expect(
    device.limits.maxColorAttachmentBytesPerSample,
    'the deferred renderer uses the default 32-byte WebGPU core attachment limit'
  ).toBe(32);
  const renderer = new DeferredSceneRenderer(device);
  const surface: SceneSurface = {
    id: 'deferred-surface',
    geometry: new Geometry({
      topology: 'triangle-list',
      attributes: {
        POSITION: {size: 3, value: new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0])},
        NORMAL: {size: 3, value: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1])}
      }
    }),
    material: {
      id: 'deferred-material',
      uniforms: {
        baseColorFactor: [0.8, 0.4, 0.2, 1],
        metallicRoughnessValues: [0.7, 0.25]
      }
    },
    transforms: [new Matrix4().translate([-0.5, 0, 0]), new Matrix4().translate([0.5, 0, 0])]
  };
  const options: SceneRenderOptions = {
    id: 'deferred-frame',
    surfaces: [surface],
    camera: {
      viewMatrix: new Matrix4().lookAt({eye: [0, 0, 4], center: [0, 0, 0], up: [0, 1, 0]}),
      projectionMatrix: new Matrix4().perspective({
        fovy: Math.PI / 3,
        aspect: 1,
        near: 0.1,
        far: 100
      }),
      position: [0, 0, 4]
    },
    lights: [
      {type: 'ambient', color: [1, 1, 1], intensity: 0.2},
      {type: 'directional', direction: [0, 0, -1], intensity: 1},
      {type: 'point', position: [0, 0.5, 2], intensity: 8}
    ],
    width: 32,
    height: 32
  };
  const offscreenTexture = device.createTexture({
    id: 'deferred-offscreen-color',
    width: 32,
    height: 32,
    format: 'rgba8unorm',
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const offscreenFramebuffer = device.createFramebuffer({
    id: 'deferred-offscreen-framebuffer',
    width: 32,
    height: 32,
    colorAttachments: [offscreenTexture]
  });
  // The Linux runner cannot allocate the headless swap chain, so Chromium drops the page's GPU
  // connection and the next test loses this shared device. Draw the default target offscreen.
  const canvasFramebuffer = device.createFramebuffer({
    width: 32,
    height: 32,
    colorAttachments: [device.preferredColorFormat],
    depthStencilAttachment: 'depth24plus'
  });
  const presentation = vi
    .spyOn(device.getDefaultCanvasContext(), 'getCurrentFramebuffer')
    .mockReturnValue(canvasFramebuffer);

  try {
    if (supportsRawValidationErrorScopes) {
      device.handle.pushErrorScope('validation');
    }
    const deferredStatistics = renderer.render(options);
    expect(
      Boolean(renderer.getLastDepthTexture(options.id)),
      'compatible deferred frames expose their sampleable G-buffer depth'
    ).toBe(true);
    device.submit();
    if (supportsRawValidationErrorScopes) {
      const deferredValidationError = await device.handle.popErrorScope();
      expect(
        deferredValidationError,
        'compact HDR deferred capture and submission avoid WebGPU validation errors'
      ).toBe(null);
    }
    expect(deferredStatistics.drawCount, 'deferred capture preserves one instanced draw').toBe(1);
    expect(deferredStatistics.instanceCount, 'deferred capture preserves placements').toBe(2);

    const offscreenStatistics = renderer.render({
      ...options,
      id: 'deferred-offscreen-frame',
      framebuffer: offscreenFramebuffer
    });
    device.submit();
    expect(offscreenStatistics.drawCount, 'deferred resolve honors caller framebuffer').toBe(1);

    if (device.info.gpu !== 'software' && device.info.gpuType !== 'cpu' && !device.info.fallback) {
      const layout = offscreenTexture.computeMemoryLayout({width: 1, height: 1});
      const readback = device.createBuffer({
        byteLength: layout.byteLength,
        usage: Buffer.COPY_DST | Buffer.MAP_READ
      });
      try {
        offscreenTexture.readBuffer({x: 16, y: 16, width: 1, height: 1}, readback);
        const pixel = await readback.readAsync(0, layout.byteLength);
        expect(
          Boolean(pixel[0] > 0 || pixel[1] > 0 || pixel[2] > 0),
          'deferred lighting writes visible color into the supplied offscreen target'
        ).toBe(true);
      } finally {
        readback.destroy();
      }
    } else {
      void 0;
    }

    surface.material.uniforms = {...surface.material.uniforms, transmissionFactor: 0.4};
    const forwardStatistics = renderer.render(options);
    expect(
      renderer.getLastDepthTexture(options.id),
      'forward fallback does not expose stale deferred depth'
    ).toBe(null);
    device.submit();
    expect(forwardStatistics.drawCount, 'advanced materials use shared forward fallback').toBe(1);
    expect(forwardStatistics.instanceCount, 'forward fallback preserves placements').toBe(2);
  } finally {
    presentation.mockRestore();
    renderer.destroy();
    canvasFramebuffer.destroy();
    offscreenFramebuffer.destroy();
    offscreenTexture.destroy();
  }
  void 0;
});

it('DeferredSceneRenderer G-buffer honors disabled base color, normal, and metallic-roughness maps', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice('core');
  if (!device) return skip();
  const renderer = new DeferredSceneRenderer(device);
  const color = device.createTexture({
    width: DEFERRED_TARGET_SIZE,
    height: DEFERRED_TARGET_SIZE,
    format: 'rgba8unorm',
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const framebuffer = device.createFramebuffer({
    width: DEFERRED_TARGET_SIZE,
    height: DEFERRED_TARGET_SIZE,
    colorAttachments: [color]
  });
  const target = {color, framebuffer};
  const background = DEFERRED_BACKGROUND.map(channel => channel * 255);
  try {
    for (const materialMapCase of DEFERRED_MATERIAL_MAP_CASES) {
      const {name, texel} = materialMapCase;
      const texture = device.createTexture({
        width: 1,
        height: 1,
        format: 'rgba8unorm',
        data: new Uint8Array(texel)
      });
      try {
        const untextured = await renderDeferredCenter(
          device,
          renderer,
          target,
          materialMapCase,
          null,
          false
        );
        const enabled = await renderDeferredCenter(
          device,
          renderer,
          target,
          materialMapCase,
          texture,
          true
        );
        const disabled = await renderDeferredCenter(
          device,
          renderer,
          target,
          materialMapCase,
          texture,
          false
        );
        expect(
          getLargestChannelDifference(untextured.pixel, background),
          `${name} draws the triangle`
        ).toBeGreaterThan(10);
        expect(
          getLargestChannelDifference(enabled.pixel, untextured.pixel),
          `${name} enabled map changes the deferred output`
        ).toBeGreaterThan(10);
        // A disabled map must resolve exactly like a material without the texture.
        expect(
          getLargestChannelDifference(disabled.pixel, untextured.pixel),
          `${name} disabled map leaves the deferred output unchanged`
        ).toBeLessThanOrEqual(1);
        // Picking runs the forward pass, which must keep the same fragments as the G-buffer.
        for (const [variant, sample] of Object.entries({untextured, enabled, disabled})) {
          const drawn = getLargestChannelDifference(sample.pixel, background) > 1;
          expect(sample.picked, `${name} ${variant} pick agrees with the G-buffer`).toBe(drawn);
        }
      } finally {
        texture.destroy();
      }
    }
  } finally {
    renderer.destroy();
    framebuffer.destroy();
    color.destroy();
  }
});
