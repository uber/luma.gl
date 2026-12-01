// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {
  GL_PARAMETER_DEFAULTS,
  GL_PARAMETER_SETTERS
} from '@luma.gl/core/webgl/context/parameters/webgl-parameter-tables';

import {luma} from '@luma.gl/core/api';
import {
  WebGLDevice,
  getGLParameters,
  setGLParameters,
  resetGLParameters,
  WebGLStateTracker
} from '@luma.gl/core/webgl';

import {stringifyTypedArray} from './context-state.spec';

import {ENUM_STYLE_SETTINGS_SET1, ENUM_STYLE_SETTINGS_SET2} from './data/sample-enum-settings';

// Settings test, don't reuse a context
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
const devicePromise = luma.createDevice({
  type: 'webgl',
  createCanvasContext: true
}) as Promise<WebGLDevice>;

it('WebGLStateTracker#imports', async () => {
  expect(Boolean(typeof WebGLStateTracker === 'function'), 'WebGLStateTracker imported OK').toBe(
    true
  );
  void 0;
});

// test.skip('WebGLStateTracker#trackContextState', async t => {
//   const {gl} = device;
//   t.doesNotThrow(
//     () => trackContextState(gl, {copyState: false}),
//     'trackContextState call succeeded'
//   );
//   t.end();
// });

it('WebGLStateTracker#push & pop', async () => {
  const device = await devicePromise;
  const {gl} = device;

  resetGLParameters(gl);
  let parameters = getGLParameters(gl);

  // Verify default values.
  for (const key in GL_PARAMETER_DEFAULTS) {
    const value = parameters[key];
    expect(
      value,
      `default: got expected value ${stringifyTypedArray(value)} for key: ${key}`
    ).toEqual(GL_PARAMETER_DEFAULTS[key]);
  }

  device.pushState();

  // Set custom values and verify.
  setGLParameters(gl, ENUM_STYLE_SETTINGS_SET1);
  parameters = getGLParameters(gl);
  for (const key in ENUM_STYLE_SETTINGS_SET1) {
    const value = parameters[key];
    expect(
      value,
      `first set: got expected set value ${stringifyTypedArray(value)} for key: ${key}`
    ).toEqual(ENUM_STYLE_SETTINGS_SET1[key]);
  }

  device.pushState();

  // Set custom values and verify
  setGLParameters(gl, ENUM_STYLE_SETTINGS_SET2);
  parameters = getGLParameters(gl);
  for (const [key, value] of Object.entries(ENUM_STYLE_SETTINGS_SET2)) {
    expect(
      value,
      `second set: got expected value ${stringifyTypedArray(value)} for key: ${key}`
    ).toEqual(ENUM_STYLE_SETTINGS_SET2[key]);
  }

  // Pop and verify values restore to previous state
  device.popState();
  parameters = getGLParameters(gl);

  for (const key in ENUM_STYLE_SETTINGS_SET1) {
    const value = parameters[key];
    expect(
      value,
      `first pop: got expected value ${stringifyTypedArray(value)} for key: ${key}`
    ).toEqual(ENUM_STYLE_SETTINGS_SET1[key]);
  }

  device.popState();
  parameters = getGLParameters(gl);

  for (const key in GL_PARAMETER_DEFAULTS) {
    const value = parameters[key];
    expect(
      value,
      `second pop: got expected value ${stringifyTypedArray(value)} for key: ${key}`
    ).toEqual(GL_PARAMETER_DEFAULTS[key]);
  }

  void 0;
});

it('WebGLStateTracker#gl API', async () => {
  const device = await devicePromise;
  const {gl} = device;

  resetGLParameters(gl);
  let parameters = getGLParameters(gl);

  // Verify default values.
  for (const key in GL_PARAMETER_DEFAULTS) {
    const value = parameters[key];
    expect(value, `got expected value ${stringifyTypedArray(value)}`).toEqual(
      GL_PARAMETER_DEFAULTS[key]
    );
  }

  device.pushState();

  // TODO: test gl calls for compsite setters too (may be just call all gl calls).
  for (const key in ENUM_STYLE_SETTINGS_SET1) {
    const value = ENUM_STYLE_SETTINGS_SET1[key];
    const glSetter = GL_PARAMETER_SETTERS[key];
    // Skipping composite setters
    if (typeof glSetter !== 'string') {
      glSetter(gl, value, key);
    }
  }

  parameters = getGLParameters(gl);
  for (const key in ENUM_STYLE_SETTINGS_SET1) {
    // Skipping composite setters
    if (!Number.isNaN(Number(GL_PARAMETER_SETTERS[key]))) {
      // @ts-expect-error
      const value = getGLParameters(gl, [key])[key];
      expect(value, `got expected value ${stringifyTypedArray(value)}`).toEqual(
        ENUM_STYLE_SETTINGS_SET1[key]
      );
    }
  }

  device.popState();
  parameters = getGLParameters(gl);
  for (const key in GL_PARAMETER_DEFAULTS) {
    const value = parameters[key];
    expect(value, `got expected value ${stringifyTypedArray(value)}`).toEqual(
      GL_PARAMETER_DEFAULTS[key]
    );
  }

  void 0;
});

it('WebGLStateTracker#intercept gl calls', async () => {
  const device = await devicePromise;
  const {gl} = device;

  resetGLParameters(gl);

  device.pushState();

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  expect(gl.getParameter(gl.ARRAY_BUFFER_BINDING), 'buffer is bound').toBe(buffer);

  gl.blendEquation(gl.FUNC_SUBTRACT);
  expect(getGLParameters(gl, gl.BLEND_EQUATION_RGB), 'direct gl call is tracked').toBe(
    gl.FUNC_SUBTRACT
  );

  gl.blendFunc(gl.ONE, gl.ONE);
  expect(getGLParameters(gl, gl.BLEND_SRC_RGB), 'direct gl call is tracked').toBe(gl.ONE);

  gl.stencilMask(8);
  expect(getGLParameters(gl, gl.STENCIL_WRITEMASK), 'direct gl call is tracked').toBe(8);

  gl.stencilFunc(gl.NEVER, 0, 1);
  expect(getGLParameters(gl, gl.STENCIL_FUNC), 'direct gl call is tracked').toBe(gl.NEVER);

  gl.stencilOp(gl.KEEP, gl.ZERO, gl.REPLACE);
  expect(getGLParameters(gl, gl.STENCIL_PASS_DEPTH_FAIL), 'direct gl call is tracked').toBe(
    gl.ZERO
  );

  device.popState();
  const parameters = getGLParameters(gl);

  // Verify default values.
  for (const key in GL_PARAMETER_DEFAULTS) {
    const value = parameters[key];
    expect(value, `got expected value ${stringifyTypedArray(value)}`).toEqual(
      GL_PARAMETER_DEFAULTS[key]
    );
  }

  gl.deleteBuffer(buffer);
  void 0;
});

it('WebGLStateTracker#tracks buffer bindings by target', async () => {
  const device = await devicePromise;
  const {gl} = device;
  const state = WebGLStateTracker.get(gl);

  resetGLParameters(gl);

  const bindingParameters = [
    [gl.ARRAY_BUFFER, gl.ARRAY_BUFFER_BINDING],
    [gl.COPY_READ_BUFFER, gl.COPY_READ_BUFFER_BINDING],
    [gl.COPY_WRITE_BUFFER, gl.COPY_WRITE_BUFFER_BINDING],
    [gl.PIXEL_PACK_BUFFER, gl.PIXEL_PACK_BUFFER_BINDING],
    [gl.PIXEL_UNPACK_BUFFER, gl.PIXEL_UNPACK_BUFFER_BINDING]
  ];
  // Each target starts with its own buffer, so restoring one target's binding onto another fails
  const initialBuffers = bindingParameters.map(() => gl.createBuffer());
  const buffers = bindingParameters.map(() => gl.createBuffer());

  // While tracking is enabled, getParameter() answers from the cache. Disable it to read the
  // bindings WebGL actually holds, then restore the previous setting.
  const getActualParameter = (pname: number) => {
    const enabled = state.enable;
    state.enable = false;
    try {
      return gl.getParameter(pname);
    } finally {
      state.enable = enabled;
    }
  };

  for (const [index, [target]] of bindingParameters.entries()) {
    gl.bindBuffer(target, initialBuffers[index]);
  }

  device.pushState();
  for (const [index, [target, bindingParameter]] of bindingParameters.entries()) {
    gl.bindBuffer(target, buffers[index]);
    expect(state.cache[bindingParameter], `binding of target ${target} is tracked`).toBe(
      buffers[index]
    );
  }
  for (const [index, [, bindingParameter]] of bindingParameters.entries()) {
    expect(gl.getParameter(bindingParameter), `binding ${bindingParameter} is current`).toBe(
      buffers[index]
    );
    expect(
      getActualParameter(bindingParameter),
      `binding ${bindingParameter} is bound in WebGL`
    ).toBe(buffers[index]);
  }

  const uniformBuffer = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, uniformBuffer);
  expect(state.cache[gl.UNIFORM_BUFFER_BINDING], 'uniform buffer binding is not tracked').toBe(
    undefined
  );
  gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  device.popState();

  for (const [index, [target, bindingParameter]] of bindingParameters.entries()) {
    expect(gl.getParameter(bindingParameter), `binding ${bindingParameter} is restored`).toBe(
      initialBuffers[index]
    );
    expect(
      getActualParameter(bindingParameter),
      `binding ${bindingParameter} is restored in WebGL`
    ).toBe(initialBuffers[index]);
    gl.bindBuffer(target, null);
  }

  for (const buffer of [...initialBuffers, ...buffers, uniformBuffer]) gl.deleteBuffer(buffer);
});

it('WebGLStateTracker#not cached parameters', async () => {
  const device = await devicePromise;
  const {gl} = device;

  resetGLParameters(gl);

  expect(gl.getParameter(gl.TEXTURE_BINDING_2D), 'no bound texture').toBe(null);

  const tex = device.createTexture({width: 1, height: 1});
  tex._bind();
  expect(gl.getParameter(gl.TEXTURE_BINDING_2D), 'bound texture').toBe(tex.handle);

  gl.activeTexture(gl.TEXTURE1);
  expect(gl.getParameter(gl.TEXTURE_BINDING_2D), 'no binding for texture1').toBe(null);

  gl.activeTexture(gl.TEXTURE0);
  expect(gl.getParameter(gl.TEXTURE_BINDING_2D), 'bound texture at texture0').toBe(tex.handle);

  tex._unbind();
  expect(gl.getParameter(gl.TEXTURE_BINDING_2D), 'no binding for texture0').toBe(null);

  tex.destroy();
  void 0;
});

it('WebGLStateTracker#tracks metadata on gl.lumaState', async () => {
  const device = await devicePromise;
  const {gl} = device;

  const state = WebGLStateTracker.get(gl);
  expect(Boolean(state), 'WebGLStateTracker.get returns a state tracker').toBe(true);
  expect(
    (gl as {lumaState?: WebGLStateTracker}).lumaState,
    'tracker is stored on gl.lumaState'
  ).toBe(state);
  // @ts-expect-error
  expect((gl as {state?: unknown}).state, 'legacy gl.state metadata slot is not used').toBe(
    undefined
  );
  expect(typeof (gl.lumaState?.cache || null), 'lumaState has cache object').toBe('object');

  void 0;
});
