// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/* eslint-disable max-len */
import {expect, it} from 'vitest';
import {getTestDevices, getWebGLTestDevice} from '@luma.gl/core/test-utils';
import {Framebuffer} from '@luma.gl/core/api';
import {GL} from '@luma.gl/core/webgl-constants';
import {WEBGLFramebuffer} from '@luma.gl/core/webgl';

const TEST_CASES = [
  {
    title: 'Default attachments',
    getOpts: () => ({}),
    pass: false
  },
  {
    title: 'No attachments',
    getOpts: () => ({attachments: {}}),
    pass: false
  },
  {
    title: 'Autocreated Depth Renderbuffer + Color Texture',
    getOpts: () => ({
      colorAttachments: ['rgba8unorm'],
      depthStencilAttachment: 'depth16unorm'
    }),
    pass: true
  }
  /*
  {
    title: 'Supplied Depth Renderbuffer + Color Texture',
    getOpts: (device) => ({
      colorAttachments: [device.createTexture()],
      depthStencilAttachment: device.createTexture({format: 'depth16unorm'})
    }),
    pass: true
  },
  {
    title: 'Simple Stencil Renderbuffer + Color Texture',
    getOpts: (gl) => ({
      attachments: {
        colorAttachment0: webglDevice.createTexture(gl),
        depthStencilAttachment: webglDevice.createTexture({format: 'stencil8'})
      }
    }),
    pass: true
  },
  {
    title: 'Combined Depth/Stencil Renderbuffer + Color Texture',
    getOpts: (gl) => ({
      attachments: {
        colorAttachment0: webglDevice.createTexture(gl),
        depthStencilAttachment: webglDevice.createTexture({format: 'depth24plus'})
      }
    }),
    pass: true
  }
  */
  // {
  //   features: FEATURES.MULTIPLE_RENDER_TARGETS,
  //   getOpts(gl) {
  //     attachments: {
  //       [GL.COLOR_ATTACHMENT0]: webglDevice.createTexture(gl),
  //       [GL.COLOR_ARTTACHMENT1]: webglDevice.createTexture(gl),
  //       [GL.DEPTH]: webglDevice.createRenderbuffer(gl)
  //     }
  //   },
  //   pass: true
  // }
];

it('WebGLDevice.createFramebuffer()', async () => {
  for (const testDevice of await getTestDevices()) {
    expect(
      () => testDevice.createFramebuffer({}),
      'Framebuffer without attachment fails'
    ).toThrow();

    const framebuffer = testDevice.createFramebuffer({
      colorAttachments: ['rgba8unorm'],
      depthStencilAttachment: 'depth16unorm'
    });
    expect(Boolean(framebuffer instanceof Framebuffer), 'Framebuffer with attachment').toBe(true);

    framebuffer.destroy();
    expect(Boolean(framebuffer instanceof Framebuffer), 'Framebuffer delete successful').toBe(true);

    framebuffer.destroy();
    expect(
      Boolean(framebuffer instanceof Framebuffer),
      'Framebuffer repeated delete successful'
    ).toBe(true);
  }
  void 0;
});

it('Framebuffer#clone overrides size', async () => {
  for (const device of await getTestDevices()) {
    const framebuffer = device.createFramebuffer({
      width: 2,
      height: 2,
      colorAttachments: ['rgba8unorm'],
      depthStencilAttachment: 'depth16unorm'
    });

    const cloned = framebuffer.clone({width: 4, height: 4});

    expect(cloned, `${device.type}: clone returns new framebuffer`).not.toBe(framebuffer);
    expect(cloned.width, `${device.type}: cloned width is overridden`).toBe(4);
    expect(cloned.height, `${device.type}: cloned height is overridden`).toBe(4);
    expect(
      cloned.colorAttachments[0].texture.width,
      `${device.type}: cloned color attachment width overridden`
    ).toBe(4);
    expect(
      cloned.colorAttachments[0].texture.height,
      `${device.type}: cloned color attachment height overridden`
    ).toBe(4);
    expect(
      cloned.colorAttachments[0].texture,
      `${device.type}: cloned color attachment is new texture`
    ).not.toBe(framebuffer.colorAttachments[0].texture);

    expect(framebuffer.width, `${device.type}: original width unchanged`).toBe(2);
    expect(framebuffer.height, `${device.type}: original height unchanged`).toBe(2);

    framebuffer.destroy();
    cloned.destroy();
  }
  void 0;
});

it('Framebuffer owns resized and cloned textures while preserving supplied attachments', async () => {
  for (const device of await getTestDevices()) {
    for (const attachmentKind of ['format', 'texture', 'view'] as const) {
      const colorTexture = device.createTexture({width: 2, height: 2});
      const depthTexture = device.createTexture({width: 2, height: 2, format: 'depth16unorm'});
      const framebuffer = device.createFramebuffer({
        width: 2,
        height: 2,
        colorAttachments: [
          attachmentKind === 'format'
            ? 'rgba8unorm'
            : attachmentKind === 'texture'
              ? colorTexture
              : colorTexture.view
        ],
        depthStencilAttachment:
          attachmentKind === 'format'
            ? 'depth16unorm'
            : attachmentKind === 'texture'
              ? depthTexture
              : depthTexture.view
      });
      const originalColor = framebuffer.colorAttachments[0].texture;
      const originalDepth = framebuffer.depthStencilAttachment!.texture;
      const cloned = framebuffer.clone({width: 3, height: 3});
      const clonedColor = cloned.colorAttachments[0].texture;
      const clonedDepth = cloned.depthStencilAttachment!.texture;
      cloned.destroy();
      expect(clonedColor.destroyed).toBe(true);
      expect(clonedDepth.destroyed).toBe(true);
      expect(originalColor.destroyed).toBe(false);
      expect(originalDepth.destroyed).toBe(false);
      framebuffer.resize({width: 2, height: 2});
      expect(framebuffer.colorAttachments[0].texture).toBe(originalColor);
      for (const size of [4, 8]) {
        const previousColor = framebuffer.colorAttachments[0].texture;
        const previousDepth = framebuffer.depthStencilAttachment!.texture;
        framebuffer.resize({width: size, height: size});
        const ownsPrevious = size === 8 || attachmentKind === 'format';
        expect(previousColor.destroyed).toBe(ownsPrevious);
        expect(previousDepth.destroyed).toBe(ownsPrevious);
        expect(framebuffer.colorAttachments[0].texture.destroyed).toBe(false);
        expect(framebuffer.depthStencilAttachment!.texture.destroyed).toBe(false);
      }
      const finalColor = framebuffer.colorAttachments[0].texture;
      const finalDepth = framebuffer.depthStencilAttachment!.texture;
      framebuffer.destroy();
      expect(finalColor.destroyed).toBe(true);
      expect(finalDepth.destroyed).toBe(true);
      expect(colorTexture.destroyed).toBe(false);
      expect(depthTexture.destroyed).toBe(false);
      colorTexture.destroy();
      depthTexture.destroy();
    }
  }
});

it('WebGLFramebuffer#destroy deletes its GL framebuffer but not a supplied handle', async () => {
  const device = await getWebGLTestDevice();
  const {gl} = device;

  const framebuffer = device.createFramebuffer({
    width: 1,
    height: 1,
    colorAttachments: ['rgba8unorm']
  });
  const {handle} = framebuffer;
  expect(gl.isFramebuffer(handle), 'framebuffer handle is live').toBe(true);
  framebuffer.destroy();
  expect(gl.isFramebuffer(handle), 'destroy deletes the framebuffer handle').toBe(false);
  expect(() => framebuffer.destroy(), 'repeated destroy is a no-op').not.toThrow();

  const suppliedHandle = gl.createFramebuffer();
  gl.bindFramebuffer(GL.FRAMEBUFFER, suppliedHandle);
  gl.bindFramebuffer(GL.FRAMEBUFFER, null);
  const wrapper = device.createFramebuffer({handle: suppliedHandle, width: 1, height: 1});
  wrapper.destroy();
  expect(gl.isFramebuffer(suppliedHandle), 'destroy keeps a supplied handle').toBe(true);
  gl.deleteFramebuffer(suppliedHandle);
});

it('WebGLFramebuffer create and resize attachments', async () => {
  for (const testDevice of await getTestDevices()) {
    for (const tc of TEST_CASES) {
      let props;

      expect(() => {
        props = tc.getOpts(testDevice);
      }, `Framebuffer options constructed for "${tc.title}"`).not.toThrow();

      const testFramebufferOpts = () => {
        const framebuffer = testDevice.createFramebuffer(props);

        framebuffer.resize({width: 1000, height: 1000});
        expect(framebuffer.width, 'Framebuffer width updated correctly on resize').toBe(1000);
        expect(framebuffer.height, 'Framebuffer height updated correctly on resize').toBe(1000);

        framebuffer.resize({width: 100, height: 100});
        expect(framebuffer.width, 'Framebuffer width updated correctly on resize').toBe(100);
        expect(framebuffer.height, 'Framebuffer height updated correctly on resize').toBe(100);

        framebuffer.destroy(); // {recursive: true}
      };

      if (tc.pass) {
        expect(
          testFramebufferOpts,
          `${testDevice.id}.createFramebuffer() success as expected for "${tc.title}"`
        ).not.toThrow();
      } else {
        expect(
          testFramebufferOpts,
          `${testDevice.id}.createFramebuffer() failure as expected for "${tc.title}"`
        ).toThrow();
      }
    }
  }
  void 0;
});

it('WebGLFramebuffer resize', async () => {
  for (const testDevice of await getTestDevices()) {
    const framebuffer = testDevice.createFramebuffer({
      colorAttachments: ['rgba8unorm'],
      depthStencilAttachment: 'depth16unorm'
    });

    framebuffer.resize({width: 2, height: 2});
    expect(framebuffer.width, 'Framebuffer width updated correctly on resize').toBe(2);
    expect(framebuffer.height, 'Framebuffer height updated correctly on resize').toBe(2);
    framebuffer.delete();
  }

  void 0;
});

it('WebGLFramebuffer contents', async () => {
  for (const testDevice of await getTestDevices()) {
    const framebuffer = testDevice.createFramebuffer({
      colorAttachments: ['rgba8unorm'],
      depthStencilAttachment: 'depth16unorm',
      width: 2,
      height: 2
    });

    if (testDevice.type === 'webgl') {
      try {
        void 0;
        const renderPass = testDevice.beginRenderPass({
          framebuffer,
          clearColor: [1, 0, 0, 1],
          clearDepth: 1
        });
        void 0;
        renderPass.end();
      } catch (_error) {
        void 0;
      }

      void 0;
      const pixels = testDevice.readPixelsToArrayWebGL(framebuffer);
      void 0;
      expect(Array.from(pixels), 'Framebuffer pixel colors are set correctly').toEqual([
        255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255
      ]);
    }
    framebuffer.delete();
  }

  void 0;
});

it('Framebuffer#getDefaultFramebuffer', async () => {
  for (const testDevice of await getTestDevices()) {
    if (testDevice.type === 'webgl') {
      const framebuffer = testDevice.getDefaultCanvasContext().getCurrentFramebuffer();
      expect(Boolean(framebuffer instanceof Framebuffer), 'getDefaultFramebuffer successful').toBe(
        true
      );

      expect(
        () => framebuffer.resize({width: 1000, height: 1000}),
        'defaultFramebuffer.resize({width, height}) updates size'
      ).not.toThrow();
      expect(framebuffer.width, 'defaultFramebuffer width updates').toBe(1000);
      expect(framebuffer.height, 'defaultFramebuffer height updates').toBe(1000);
    }
  }

  void 0;
});

/*

const RGB_TO = {
  [GL.UNSIGNED_BYTE]: (r, g, b) => [r * 256, g * 256, b * 256],
  [GL.UNSIGNED_SHORT_5_6_5]: (r, g, b) => r * 32 << 11 + g * 64 << 6 + b * 32
};
// const RGB_FROM = {
//   [GL.UNSIGNED_BYTE]: v => [v[0] / 256, v[1] / 256, v[2] / 256],
//   [GL.UNSIGNED_SHORT_5_6_5]: v => [v >> 11 / 32, v >> 6 % 64 / 64, v % 32 * 32]
// };

const DATA = [1, 0.5, 0.25, 0.125];
const TEXTURE_DATA = {
  [GL.UNSIGNED_BYTE]: webglDevice.createUint8Array(RGB_TO[GL.UNSIGNED_BYTE](DATA)),
  [GL.UNSIGNED_SHORT_5_6_5]: webglDevice.createUint16Array(RGB_TO[GL.UNSIGNED_SHORT_5_6_5](DATA))
};
const DEFAULT_TEXTURE_DATA = webglDevice.createUint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

test('WebGL2#Framebuffer texture attach and read', t => {
  const {gl2} = fixture;

  const framebuffer = webglDevice.createFramebuffer(gl2, {depth: true, width: 1, height: 1, check: false});

  for (let format in TEXTURE_FORMATS) {
    const textureFormat = TEXTURE_FORMATS[format];

    const {dataFormat, types, compressed} = textureFormat;
    format = Number(format);

    if (Texture2D.isSupported(gl2, {format}) && !compressed) {

      let texture;

      for (const type of types) {
        // texture = webglDevice.createTexture(gl2, Object.assign({format, dataFormat, type}));
        // t.equals(texture.format, format,
        //   `Texture2D({format: ${getKey(format)}, type: ${getKey(type)}, dataFormat: ${getKey(dataFormat)}) created`);
        // texture.destroy()
        const data = TEXTURE_DATA[type] || DEFAULT_TEXTURE_DATA;
        texture = webglDevice.createTexture(gl2, {format, dataFormat, type, data, width: 1, height: 1});
        t.equals(texture.format, format,
          `Texture2D({format: ${getKey(format)}, type: ${getKey(type)}, dataFormat: ${getKey(dataFormat)}) created`);

        framebuffer.attach({
          [GL.COLOR_ATTACHMENT0]: texture
        });
        t.doesNotThrow(
          () => framebuffer.checkStatus(),
          'Framebuffer is attachment complete'
        );

        let pixels;
        t.doesNotThrow(
          () => {
            pixels = radPixelsToArray(framebuffer);
          },
          'Framebuffer.readPixels returned'
        );
        t.ok(pixels, 'Received pixels');
        texture.destroy();
      }
    }
  }

  t.end();
});
*/

it('creates and clones a color framebuffer with stencil-only storage', async () => {
  for (const device of await getTestDevices(['webgl', 'webgpu'])) {
    const framebuffer = device.createFramebuffer({
      width: 2,
      height: 2,
      colorAttachments: ['rgba8unorm'],
      depthStencilAttachment: 'stencil8'
    });
    try {
      framebuffer.resize({width: 4, height: 4});
      const resized = framebuffer.clone();
      try {
        expect(resized.width).toBe(4);
        expect(
          resized.depthStencilAttachment?.texture.format ?? resized.props.depthStencilAttachment
        ).toBe('stencil8');
        const renderPass = device.beginRenderPass({framebuffer: resized, clearStencil: 128});
        if (resized instanceof WEBGLFramebuffer) {
          expect(resized.gl.getParameter(GL.STENCIL_BITS)).toBe(8);
          expect(resized.gl.getParameter(GL.DEPTH_BITS)).toBe(0);
          expect(resized.depthStencilAttachment).toBeNull();
        }
        renderPass.end();
        device.submit();
      } finally {
        resized.destroy();
      }
    } finally {
      framebuffer.destroy();
    }
  }
});
