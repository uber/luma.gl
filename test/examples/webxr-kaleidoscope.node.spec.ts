// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, test} from 'vitest';
import {WgslReflect} from 'wgsl_reflect';
import {getExampleSupportDefinition} from '../../examples/example-support-registry';

const APPLICATION_PATH = path.join(
  process.cwd(),
  'examples/experimental/webxr-kaleidoscope/app.ts'
);
const APPLICATION_UI_PATH = path.join(
  process.cwd(),
  'examples/experimental/webxr-kaleidoscope/app-ui.ts'
);
const STANDALONE_PATH = path.join(
  process.cwd(),
  'examples/experimental/webxr-kaleidoscope/index.html'
);
const PACKAGE_PATH = path.join(
  process.cwd(),
  'examples/experimental/webxr-kaleidoscope/package.json'
);
const WEBSITE_EXAMPLES_PATH = path.join(process.cwd(), 'website/src/examples.tsx');
const WEBSITE_EXAMPLE_WRAPPER_PATH = path.join(
  process.cwd(),
  'website/src/react-luma/components/luma-example.tsx'
);
const WEBSITE_DEVICE_STORE_PATH = path.join(
  process.cwd(),
  'website/src/react-luma/store/device-store.tsx'
);
const EXAMPLE_METADATA_PATH = path.join(
  process.cwd(),
  'website/content/examples/experimental/webxr-kaleidoscope.mdx'
);

describe('immersive WebGPU and WebGL2 prism portal', () => {
  test('keeps valid native WGSL and portable GLSL rendering paths', () => {
    const applicationSource = readFileSync(APPLICATION_PATH, 'utf8');
    const shaderDeclaration = applicationSource.indexOf('const WGSL_SHADER = /* wgsl */');
    const shaderStart = applicationSource.indexOf('\n', shaderDeclaration) + 1;
    const shaderEnd = applicationSource.indexOf('\n`;', shaderStart);
    let bindingIndex = 0;

    expect(shaderDeclaration).toBeGreaterThan(0);
    expect(shaderEnd).toBeGreaterThan(shaderStart);

    const shaderSource = applicationSource
      .slice(shaderStart, shaderEnd)
      .replaceAll(/@binding\(auto\)/g, () => `@binding(${bindingIndex++})`);
    const reflectedShader = new WgslReflect(shaderSource);

    expect(reflectedShader.entry.vertex.map(entry => entry.name)).toEqual(['vertexMain']);
    expect(reflectedShader.entry.fragment.map(entry => entry.name)).toEqual(['fragmentMain']);
    expect(reflectedShader.uniforms.map(uniform => uniform.name)).toContain('app');
    expect(reflectedShader.textures.map(texture => texture.name)).toContain('cameraTexture');
    expect(reflectedShader.samplers.map(sampler => sampler.name)).toContain('cameraTextureSampler');
    expect(applicationSource).toContain('source: WGSL_SHADER');
    expect(applicationSource).toContain('vs: VS_GLSL');
    expect(applicationSource).toContain('fs: FS_GLSL');
    expect(applicationSource).toContain('source: CONTROLLER_RAY_WGSL_SHADER');
    expect(applicationSource).toContain('vs: CONTROLLER_RAY_VS_GLSL');
    expect(applicationSource).toContain('fs: CONTROLLER_RAY_FS_GLSL');
    expect(applicationSource).not.toContain('WebXR Kaleidoscope requires WebGL2');
  });

  test('creates a genuinely three-dimensional GPU-animated prism tunnel', () => {
    const applicationSource = readFileSync(APPLICATION_PATH, 'utf8');

    expect(applicationSource).toMatch(/const PORTAL_RING_COUNT\s*=\s*(?:1[0-9]|[2-9][0-9]+)/);
    expect(applicationSource).toMatch(
      /const PARTICLE_COUNT\s*=\s*(?:[2-9][0-9]{2,}|[1-9][0-9]{3,})/
    );
    expect(applicationSource).toContain('appendPortalRings(positions, texCoords, shardAttributes)');
    expect(applicationSource).toContain(
      'appendHelicalRibbons(positions, texCoords, shardAttributes)'
    );
    expect(applicationSource).toContain(
      'appendFloatingPrisms(positions, texCoords, shardAttributes)'
    );
    expect(applicationSource).toContain('depthFactor * PORTAL_DEPTH');
    expect(applicationSource).toContain('shardData: {size: 4');
    expect(applicationSource).toContain('time: elapsedTimeMilliseconds');
    expect(applicationSource).toContain('new OrbitControls(canvas');
  });

  test('negotiates native WebGPU sessions without misrepresenting raw-camera support', () => {
    const applicationSource = readFileSync(APPLICATION_PATH, 'utf8');

    expect(applicationSource).toContain("requiredFeatures: ['webgpu']");
    expect(applicationSource).toContain("optionalFeatures: ['camera-access', 'local-floor']");
    expect(applicationSource).toMatch(
      /sessionMode\s*===\s*'immersive-ar'\s*&&\s*this\.device\.type\s*===\s*'webgl'/
    );
    expect(applicationSource).toContain('!this.device.props.xrCompatible');
    expect(applicationSource).toContain("!('XRGPUBinding' in globalThis)");
    expect(applicationSource).toContain('Switch to WebGL2 for immersive fallback');
    expect(applicationSource).not.toMatch(/requiredFeatures:\s*\[[^\]]*['"]layers['"]/);
  });

  test('orders per-eye uploads before render passes and clears shared targets only once', () => {
    const applicationSource = readFileSync(APPLICATION_PATH, 'utf8');
    const renderMethodStart = applicationSource.indexOf('private renderXRFrame(');
    const renderMethodEnd = applicationSource.indexOf(
      '\n  private preparePortal(',
      renderMethodStart
    );
    const renderMethod = applicationSource.slice(renderMethodStart, renderMethodEnd);
    const previewMethodStart = applicationSource.indexOf('private renderPreviewFrame(');
    const previewMethodEnd = applicationSource.indexOf(
      '\n  private renderXRFrame(',
      previewMethodStart
    );
    const previewMethod = applicationSource.slice(previewMethodStart, previewMethodEnd);
    const prepareMethodStart = applicationSource.indexOf('private preparePortal(');
    const prepareMethodEnd = applicationSource.indexOf(
      '\n  private drawPortal(',
      prepareMethodStart
    );
    const prepareMethod = applicationSource.slice(prepareMethodStart, prepareMethodEnd);
    const prepareControllerMethodStart = applicationSource.indexOf(
      'private prepareControllerTargets('
    );
    const prepareControllerMethodEnd = applicationSource.indexOf(
      '\n  private drawControllerTargets(',
      prepareControllerMethodStart
    );
    const prepareControllerMethod = applicationSource.slice(
      prepareControllerMethodStart,
      prepareControllerMethodEnd
    );
    const drawControllerMethodStart = applicationSource.indexOf('private drawControllerTargets(');
    const drawControllerMethodEnd = applicationSource.indexOf(
      '\n  private updateModelMatrix(',
      drawControllerMethodStart
    );
    const drawControllerMethod = applicationSource.slice(
      drawControllerMethodStart,
      drawControllerMethodEnd
    );

    expect(renderMethodStart).toBeGreaterThan(0);
    expect(renderMethodEnd).toBeGreaterThan(renderMethodStart);
    expect(previewMethodStart).toBeGreaterThan(0);
    expect(previewMethodEnd).toBeGreaterThan(previewMethodStart);
    expect(prepareControllerMethodStart).toBeGreaterThan(0);
    expect(prepareControllerMethodEnd).toBeGreaterThan(prepareControllerMethodStart);
    expect(drawControllerMethodStart).toBeGreaterThan(0);
    expect(drawControllerMethodEnd).toBeGreaterThan(drawControllerMethodStart);
    expect(previewMethod).toContain('const renderPass = device.beginRenderPass(');
    expect(previewMethod).toContain('this.drawPortal(renderPass)');
    expect(previewMethod).toContain('renderPass.end()');
    expect(renderMethod).toContain('view.framebuffer ?? frameState.framebuffer');
    expect(renderMethod).toContain('new Set<Framebuffer>()');
    expect(renderMethod).toContain('!renderedFramebuffers.has(framebuffer)');
    expect(renderMethod).toContain('renderedFramebuffers.add(framebuffer)');
    expect(renderMethod).toContain(
      'const controllerTargets = this.prepareControllerTargets(view, inputState, time)'
    );
    expect(renderMethod).toContain('this.drawControllerTargets(renderPass, controllerTargets)');
    expect(renderMethod).toMatch(
      /this\.xrSessionMode\s*===\s*'immersive-ar'\s*\?\s*\[0,\s*0,\s*0,\s*0\]/
    );
    expect(renderMethod.indexOf('this.prepareControllerTargets(')).toBeLessThan(
      renderMethod.indexOf('this.device.beginRenderPass({')
    );
    expect(renderMethod.indexOf('this.preparePortal({')).toBeLessThan(
      renderMethod.indexOf('this.device.beginRenderPass({')
    );
    expect(renderMethod).toContain('renderPass.setParameters({viewport: view.viewport})');
    expect(renderMethod.indexOf('this.device.beginRenderPass({')).toBeLessThan(
      renderMethod.indexOf('renderPass.setParameters({viewport: view.viewport})')
    );
    expect(
      renderMethod.indexOf('renderPass.setParameters({viewport: view.viewport})')
    ).toBeLessThan(renderMethod.indexOf('this.drawPortal(renderPass)'));
    expect(renderMethod.indexOf('this.drawPortal(renderPass)')).toBeLessThan(
      renderMethod.indexOf('this.drawControllerTargets(renderPass, controllerTargets)')
    );
    expect(prepareMethod).toContain('this.uniformStore.setUniforms(');
    expect(prepareMethod).toContain('this.device.commandEncoder');
    expect(prepareMethod).toContain('this.model.predraw(this.device.commandEncoder)');
    expect(prepareMethod.indexOf('this.uniformStore.setUniforms(')).toBeLessThan(
      prepareMethod.indexOf('this.model.predraw(this.device.commandEncoder)')
    );
    expect(prepareControllerMethod).toContain('rayUniforms.uniformStore.setUniforms(');
    expect(prepareControllerMethod).toContain('reticleUniforms.uniformStore.setUniforms(');
    expect(prepareControllerMethod).toContain('this.device.commandEncoder');
    expect(prepareControllerMethod).toContain(
      'this.controllerRayModel.predraw(this.device.commandEncoder)'
    );
    expect(prepareControllerMethod).toContain(
      'this.controllerReticleModel.predraw(this.device.commandEncoder)'
    );
    expect(drawControllerMethod).not.toContain('setUniforms(');
    expect(drawControllerMethod).not.toContain('this.device.commandEncoder');
    expect(drawControllerMethod).toContain(
      'this.controllerRayModel.setBindings({app: controllerTarget.rayUniformBuffer})'
    );
    expect(drawControllerMethod).toContain(
      'this.controllerReticleModel.setBindings({app: controllerTarget.reticleUniformBuffer})'
    );
  });

  test('renders tracked-pointer controller rays from WebXR input snapshots', () => {
    const applicationSource = readFileSync(APPLICATION_PATH, 'utf8');
    const renderMethodStart = applicationSource.indexOf('private renderXRFrame(');
    const renderMethodEnd = applicationSource.indexOf(
      '\n  private preparePortal(',
      renderMethodStart
    );
    const renderMethod = applicationSource.slice(renderMethodStart, renderMethodEnd);
    const rayMethodStart = applicationSource.indexOf('private prepareControllerTargets(');
    const rayMethodEnd = applicationSource.indexOf(
      '\n  private drawControllerTargets(',
      rayMethodStart
    );
    const rayMethod = applicationSource.slice(rayMethodStart, rayMethodEnd);
    const drawMethodStart = applicationSource.indexOf('private drawControllerTargets(');
    const drawMethodEnd = applicationSource.indexOf(
      '\n  private updateModelMatrix(',
      drawMethodStart
    );
    const drawMethod = applicationSource.slice(drawMethodStart, drawMethodEnd);

    expect(applicationSource).toContain('type WebXRInputState');
    expect(applicationSource).toContain('getWebXRInputRay');
    expect(applicationSource).toContain('getWebXRInputRayPlaneIntersection');
    expect(applicationSource).toContain('this.webXRManager.getInputState(xrFrame)');
    expect(applicationSource).toContain("id: 'immersive-prism-controller-rays'");
    expect(applicationSource).toContain("id: 'immersive-prism-controller-reticles'");
    expect(applicationSource).toContain("topology: 'line-list'");
    expect(applicationSource).toContain('new Float32Array([0, 0, 0, 0, 0, -3.2])');
    expect(applicationSource).toContain('function makeControllerReticleGeometry()');
    expect(applicationSource).toContain('const segmentCount = 32');
    expect(renderMethod).toContain('inputState: readonly WebXRInputState[]');
    expect(renderMethod).toContain('renderPass.end()');
    expect(rayMethodStart).toBeGreaterThan(0);
    expect(rayMethodEnd).toBeGreaterThan(rayMethodStart);
    expect(rayMethod).toContain('const inputRay = getWebXRInputRay(input)');
    expect(rayMethod).toContain("input.targetRayMode !== 'tracked-pointer'");
    expect(rayMethod).toContain('!inputRay');
    expect(rayMethod).toContain('this.controllerRayMatrix.copy(inputRay.matrix)');
    expect(rayMethod).toContain('multiplyRight(this.controllerRayMatrix.copy(inputRay.matrix))');
    expect(rayMethod).toContain('cameraMix: input.selectActive ? 1 : 0');
    expect(rayMethod).toContain('this.controllerRayModel.predraw(this.device.commandEncoder)');
    expect(drawMethod).toContain('this.controllerRayModel.draw(renderPass)');
    expect(rayMethod).toContain('getWebXRInputRayPlaneIntersection(inputRay, {maxDistance: 8})');
    expect(rayMethod).toContain(
      'this._floorHitByInputSource.set(input.inputSource, floorHit.point)'
    );
    expect(rayMethod).toContain(
      'this.controllerReticleMatrix.identity().translate(floorHit.point)'
    );
    expect(rayMethod).toContain('multiplyRight(this.controllerReticleMatrix)');
    expect(rayMethod).toContain('this.controllerReticleModel.predraw(this.device.commandEncoder)');
    expect(drawMethod).toContain('this.controllerReticleModel.draw(renderPass)');
  });

  test('uses select for teleport candidates and squeeze or keyboard for exit', () => {
    const applicationSource = readFileSync(APPLICATION_PATH, 'utf8');
    const enterMethodStart = applicationSource.indexOf('async enterXR(');
    const enterMethodEnd = applicationSource.indexOf('\n  async exitAR(', enterMethodStart);
    const enterMethod = applicationSource.slice(enterMethodStart, enterMethodEnd);
    const updateModelStart = applicationSource.indexOf('private updateModelMatrix(');
    const updateModelEnd = applicationSource.indexOf(
      '\n  private teleportToInputSource(',
      updateModelStart
    );
    const updateModelMethod = applicationSource.slice(updateModelStart, updateModelEnd);
    const teleportMethodStart = applicationSource.indexOf('private teleportToInputSource(');
    const teleportMethodEnd = applicationSource.indexOf(
      '\n  private createCameraTexture(',
      teleportMethodStart
    );
    const teleportMethod = applicationSource.slice(teleportMethodStart, teleportMethodEnd);
    const clearMethodStart = applicationSource.indexOf('private _clearXRSession(');
    const clearMethod = applicationSource.slice(clearMethodStart);

    expect(applicationSource).toContain('readonly xrSceneOffset: [number, number, number]');
    expect(applicationSource).toContain('new Map<XRInputSource, [number, number, number]>()');
    expect(applicationSource).not.toContain(
      'private _xrSelectEndListener = () => void this.exitXR()'
    );
    expect(applicationSource).toContain('private _xrSqueezeEndListener = () => void this.exitXR()');
    expect(applicationSource).toContain(
      'this.teleportToInputSource((event as XRInputSourceEvent).inputSource)'
    );
    expect(enterMethod).toContain(
      "session.addEventListener('selectend', this._xrSelectEndListener)"
    );
    expect(enterMethod).toContain(
      "session.addEventListener('squeezeend', this._xrSqueezeEndListener)"
    );
    expect(enterMethod).toContain('this.setXRSession(session, sessionMode)');
    expect(applicationSource).toContain("this.getWebXRManagerProps(sessionMode, 'local-floor')");
    expect(applicationSource).toContain("this.getWebXRManagerProps(sessionMode, 'local')");
    expect(updateModelMethod).toContain('translate(this.xrSceneOffset)');
    expect(teleportMethod).toContain('this._floorHitByInputSource.get(inputSource)');
    expect(teleportMethod).toContain('this.xrSceneOffset[0] -= floorHit[0]');
    expect(teleportMethod).toContain('this.xrSceneOffset[2] -= floorHit[2]');
    expect(teleportMethod).toContain('this._floorHitByInputSource.clear()');
    expect(clearMethod).toContain(
      "session?.removeEventListener('selectend', this._xrSelectEndListener)"
    );
    expect(clearMethod).toContain(
      "session?.removeEventListener('squeezeend', this._xrSqueezeEndListener)"
    );
    expect(clearMethod).toContain('this.xrSceneOffset[0] = 0');
    expect(clearMethod).toContain('this._floorHitByInputSource.clear()');
    expect(applicationSource).toContain(
      "event.key === 'Escape' || event.key.toLowerCase() === 'q'"
    );
  });

  test('requests isolated XR-compatible website devices while preserving preview fallback', () => {
    const examplesSource = readFileSync(WEBSITE_EXAMPLES_PATH, 'utf8');
    const wrapperSource = readFileSync(WEBSITE_EXAMPLE_WRAPPER_PATH, 'utf8');
    const deviceStoreSource = readFileSync(WEBSITE_DEVICE_STORE_PATH, 'utf8');
    const exampleStart = examplesSource.indexOf('export const WebXRKaleidoscopeExample');
    const exampleEnd = examplesSource.indexOf('\nfunction isCameraPermissionBlocked', exampleStart);
    const exampleSource = examplesSource.slice(exampleStart, exampleEnd);

    expect(exampleStart).toBeGreaterThan(0);
    expect(exampleEnd).toBeGreaterThan(exampleStart);
    expect(exampleSource).toContain("devices={['webgpu', 'webgl2']}");
    expect(exampleSource).toMatch(/\s+xrCompatible(?:\s|=)/);
    expect(exampleSource).toContain('native stereo projection layers when supported');
    expect(exampleSource).toContain('choose WebGL2 for immersive fallback');
    expect(wrapperSource).toContain('xrCompatible?: boolean');
    expect(wrapperSource).toContain('props.xrCompatible === true');
    expect(wrapperSource).toContain('continuing with desktop preview');
    expect(deviceStoreSource).toContain(':xr-compatible');
    expect(wrapperSource).toContain('createRequestedDevice({...request, xrCompatible: true})');
  });

  test('advertises native WebGPU XR only when the active application device supports it', () => {
    const applicationSource = readFileSync(APPLICATION_PATH, 'utf8');
    const examplesSource = readFileSync(WEBSITE_EXAMPLES_PATH, 'utf8');
    const exampleStart = examplesSource.indexOf('export const WebXRKaleidoscopeExample');
    const exampleEnd = examplesSource.indexOf('\nfunction isCameraPermissionBlocked', exampleStart);
    const exampleSource = examplesSource.slice(exampleStart, exampleEnd);

    expect(applicationSource).toContain('static subscribeToCurrent(listener: () => void)');
    expect(applicationSource).toContain('AppAnimationLoopTemplate.setCurrent(this)');
    expect(applicationSource).toContain('AppAnimationLoopTemplate.setCurrent(null)');
    expect(exampleSource).toContain('useSyncExternalStore(');
    expect(exampleSource).toContain('useDeferredExampleModule(loadWebXRKaleidoscopeApp)');
    expect(exampleSource).toContain('webXRApplication?.subscribeToCurrent');
    expect(exampleSource).toContain('const effectiveDevice = activeApplication?.device');
    expect(exampleSource).toContain('selectedDevice?.type === effectiveDevice?.type');
    expect(exampleSource).toContain('effectiveDevice?.props.xrCompatible === true');
    expect(exampleSource).toMatch(
      /const backendDescription\s*=\s*usesWebGPU\s*\?\s*hasNativeWebGPUXR/
    );
  });

  test('keeps standalone launch, sidebar, and backend metadata accurate', () => {
    const applicationUiSource = readFileSync(APPLICATION_UI_PATH, 'utf8');
    const standaloneSource = readFileSync(STANDALONE_PATH, 'utf8');
    const metadataSource = readFileSync(EXAMPLE_METADATA_PATH, 'utf8');
    const packageSource = JSON.parse(readFileSync(PACKAGE_PATH, 'utf8')) as {
      dependencies: Record<string, string>;
    };

    expect(standaloneSource).toContain("import {luma} from '@luma.gl/core/api'");
    expect(standaloneSource).toContain("import {webgpuAdapter} from '@luma.gl/core/webgpu'");
    expect(standaloneSource).toContain("import {webgl2Adapter} from '@luma.gl/core/webgl'");
    expect(standaloneSource).toContain("luma.createDevice(makeDeviceProps('webgpu', true))");
    expect(standaloneSource).toContain(
      'makeAnimationLoop(AnimationLoopTemplate, {device: currentDevice})'
    );
    expect(standaloneSource).toContain("toggleSession('immersive-vr')");
    expect(standaloneSource).toContain("toggleSession('immersive-ar')");
    expect(standaloneSource).toContain('switch-backend');
    expect(applicationUiSource).toContain(
      'https://chromewebstore.google.com/detail/codex/hehggadaopoacecdllhhajmbjkdcmajg?pli=1'
    );
    expect(
      getExampleSupportDefinition('experimental/webxr-kaleidoscope')?.requirements?.backends
    ).toEqual(['webgpu', 'webgl2']);
    expect(metadataSource).toContain('Immersive Prism Portal');
    expect(packageSource.dependencies).toHaveProperty('@luma.gl/core');
  });
});
