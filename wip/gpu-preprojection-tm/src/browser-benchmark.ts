// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// Spike: raw WebGPU / WebGL2 runners for the double-single transverse Mercator kernel, with
// accuracy against PROJ reference data and wall-clock timings. Bundled with esbuild for the page.

import {toDoubleSingle} from './double-single.ts';
import {
  getTransverseMercatorOrigin,
  projectTransverseMercatorDoubleSingle,
  type TransverseMercatorOrigin
} from './transverse-mercator-double-single.ts';
import {
  getTransverseMercatorConstants,
  getUTMParameters,
  projectTransverseMercator
} from './transverse-mercator-reference.ts';
import {getSelfTestPoints, measureSelfTestErrors, SELF_TEST_TOLERANCE_METRES} from './self-test.ts';
import {
  getTransverseMercatorShaders,
  TRANSVERSE_MERCATOR_GLSL_FRAGMENT,
  type TransverseMercatorShaders
} from './transverse-mercator-shaders.ts';

/** Reference data of one case. */
type ReferenceData = {
  zone: number;
  origin: TransverseMercatorOrigin;
  count: number;
  nearCount: number;
  longitudes: Float64Array;
  latitudes: Float64Array;
  eastings: Float64Array;
  northings: Float64Array;
  /** lonHigh, lonLow, latHigh, latLow per point. */
  inputs: Float32Array;
};

/** A GPU kernel runner. */
type Runner = {
  /** Uploads inputs, returns upload milliseconds. */
  upload(inputs: Float32Array, uniforms: Float32Array): Promise<number>;
  /** Runs the kernel once and waits for completion, returns milliseconds. */
  run(): Promise<number>;
  /** Reads offsets back, returns them and the milliseconds. */
  read(): Promise<{offsets: Float32Array; milliseconds: number}>;
  /** Releases resources. */
  destroy(): void;
};

/** One case entry of data/manifest.json. */
type ReferenceCaseInfo = {
  /** Case name, also the data file name. */
  name: string;
  /** UTM zone (north). */
  zone: number;
  /** Origin longitude in degrees. */
  originLongitude: number;
  /** Origin latitude in degrees. */
  originLatitude: number;
  /** Number of leading points that cluster near the origin. */
  nearCount: number;
};

/** Loads one reference case written by make-reference.py. */
async function loadReference(caseInfo: ReferenceCaseInfo): Promise<ReferenceData> {
  const buffer = await (await fetch(`/data/${caseInfo.name}.bin`)).arrayBuffer();
  const data = new Float64Array(buffer);
  const count = data.length / 4;
  const parameters = getUTMParameters(caseInfo.zone);
  const origin = getTransverseMercatorOrigin(
    parameters,
    caseInfo.originLongitude,
    caseInfo.originLatitude
  );
  const inputs = new Float32Array(4 * count);
  for (let index = 0; index < count; index++) {
    const longitude = toDoubleSingle(data[index]);
    const latitude = toDoubleSingle(data[count + index]);
    inputs[4 * index] = longitude[0];
    inputs[4 * index + 1] = longitude[1];
    inputs[4 * index + 2] = latitude[0];
    inputs[4 * index + 3] = latitude[1];
  }
  return {
    zone: caseInfo.zone,
    origin,
    count,
    nearCount: caseInfo.nearCount,
    longitudes: data.subarray(0, count),
    latitudes: data.subarray(count, 2 * count),
    eastings: data.subarray(2 * count, 3 * count),
    northings: data.subarray(3 * count, 4 * count),
    inputs
  };
}

/** Returns the max and p99 of an error array. */
function getStatistics(errors: Float64Array): {max: number; p99: number} {
  const sorted = Float64Array.from(errors).sort();
  return {max: sorted[sorted.length - 1], p99: sorted[Math.floor(sorted.length * 0.99)]};
}

/** Creates a WebGPU runner, or null without an adapter. */
async function createWebGPURunner(
  shaders: TransverseMercatorShaders
): Promise<(Runner & {info: string}) | null> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize
    }
  });
  const module = device.createShaderModule({code: shaders.wgsl});
  const messages = (await module.getCompilationInfo()).messages.filter(
    message => message.type === 'error'
  );
  if (messages.length) throw new Error(messages.map(message => message.message).join('\n'));
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: {module, entryPoint: 'main'}
  });
  const maxPoints = Math.floor(device.limits.maxStorageBufferBindingSize / 16 / 256) * 256;
  let uniformBuffer: GPUBuffer;
  let inputBuffer: GPUBuffer;
  let outputBuffer: GPUBuffer;
  let readBuffer: GPUBuffer;
  let bindGroups: {bindGroup: GPUBindGroup; count: number}[] = [];
  let count = 0;
  return {
    info: JSON.stringify({
      vendor: adapter.info?.vendor,
      architecture: adapter.info?.architecture,
      device: adapter.info?.device,
      description: adapter.info?.description,
      maxStorageBufferBindingSize: device.limits.maxStorageBufferBindingSize
    }),
    async upload(inputs, uniforms) {
      count = inputs.length / 4;
      const start = performance.now();
      uniformBuffer = device.createBuffer({
        size: uniforms.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
      });
      inputBuffer = device.createBuffer({
        size: inputs.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      });
      outputBuffer = device.createBuffer({
        size: inputs.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
      });
      readBuffer = device.createBuffer({
        size: inputs.byteLength,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
      });
      device.queue.writeBuffer(uniformBuffer, 0, uniforms);
      device.queue.writeBuffer(inputBuffer, 0, inputs);
      await device.queue.onSubmittedWorkDone();
      // Chunk dispatches so each binding stays under maxStorageBufferBindingSize.
      bindGroups = [];
      for (let first = 0; first < count; first += maxPoints) {
        const chunk = Math.min(maxPoints, count - first);
        bindGroups.push({
          count: chunk,
          bindGroup: device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              {binding: 0, resource: {buffer: uniformBuffer}},
              {binding: 1, resource: {buffer: inputBuffer, offset: first * 16, size: chunk * 16}},
              {binding: 2, resource: {buffer: outputBuffer, offset: first * 16, size: chunk * 16}}
            ]
          })
        });
      }
      return performance.now() - start;
    },
    async run() {
      const start = performance.now();
      const encoder = device.createCommandEncoder();
      for (const {bindGroup, count: chunk} of bindGroups) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(Math.ceil(chunk / 256));
        pass.end();
      }
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      return performance.now() - start;
    },
    async read() {
      const start = performance.now();
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(outputBuffer, 0, readBuffer, 0, count * 16);
      device.queue.submit([encoder.finish()]);
      await readBuffer.mapAsync(GPUMapMode.READ);
      const offsets = new Float32Array(readBuffer.getMappedRange().slice(0));
      readBuffer.unmap();
      return {offsets, milliseconds: performance.now() - start};
    },
    destroy() {
      for (const buffer of [uniformBuffer, inputBuffer, outputBuffer, readBuffer])
        buffer?.destroy();
    }
  };
}

/** Creates a WebGL2 transform-feedback runner. */
function createWebGL2Runner(shaders: TransverseMercatorShaders): (Runner & {info: string}) | null {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  if (!gl) return null;
  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || 'compile failed');
    }
    return shader;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, shaders.glslVertex));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, TRANSVERSE_MERCATOR_GLSL_FRAGMENT));
  gl.transformFeedbackVaryings(program, ['offsets'], gl.SEPARATE_ATTRIBS);
  gl.bindAttribLocation(program, 0, 'position');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'link failed');
  }
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const vertexArray = gl.createVertexArray();
  const transformFeedback = gl.createTransformFeedback();
  let inputBuffer: WebGLBuffer | null = null;
  let outputBuffer: WebGLBuffer | null = null;
  let count = 0;
  const wait = async (): Promise<void> => {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    gl.flush();
    while (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    gl.deleteSync(sync);
  };
  return {
    info: debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER),
    async upload(inputs, uniforms) {
      count = inputs.length / 4;
      const start = performance.now();
      gl.useProgram(program);
      gl.uniform4fv(gl.getUniformLocation(program, 'values'), uniforms);
      gl.bindVertexArray(vertexArray);
      inputBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, inputBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, inputs, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      outputBuffer = gl.createBuffer();
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, outputBuffer);
      gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, inputs.byteLength, gl.STREAM_COPY);
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null);
      await wait();
      return performance.now() - start;
    },
    async run() {
      const start = performance.now();
      gl.useProgram(program);
      gl.bindVertexArray(vertexArray);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.endTransformFeedback();
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindVertexArray(null);
      await wait();
      return performance.now() - start;
    },
    async read() {
      const start = performance.now();
      const offsets = new Float32Array(count * 4);
      gl.bindBuffer(gl.COPY_READ_BUFFER, outputBuffer);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, offsets);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
      return {offsets, milliseconds: performance.now() - start};
    },
    destroy() {
      gl.deleteBuffer(inputBuffer);
      gl.deleteBuffer(outputBuffer);
    }
  };
}

/** Measures one runner: accuracy on 1M points, timings for 1M and 10M points. */
async function measureRunner(
  runner: Runner,
  reference: ReferenceData,
  repeats: number
): Promise<Record<string, unknown>> {
  const {origin, count} = reference;
  const result: Record<string, unknown> = {};
  result.uploadMilliseconds1M = await runner.upload(reference.inputs, origin.uniforms);
  await runner.run();
  const {offsets, milliseconds} = await runner.read();
  result.readbackMilliseconds1M = milliseconds;
  const absoluteErrors = new Float64Array(count);
  const offsetErrors = new Float64Array(count);
  let nonFinite = 0;
  for (let index = 0; index < count; index++) {
    const referenceEasting = reference.eastings[index] - origin.easting;
    const referenceNorthing = reference.northings[index] - origin.northing;
    const eastingHigh = offsets[4 * index];
    const northingHigh = offsets[4 * index + 2];
    if (!Number.isFinite(eastingHigh) || !Number.isFinite(northingHigh)) nonFinite++;
    absoluteErrors[index] = Math.hypot(
      eastingHigh + offsets[4 * index + 1] - referenceEasting,
      northingHigh + offsets[4 * index + 3] - referenceNorthing
    );
    offsetErrors[index] = Math.hypot(
      eastingHigh - referenceEasting,
      northingHigh - referenceNorthing
    );
  }
  result.nonFinite = nonFinite;
  result.absolute = getStatistics(absoluteErrors);
  result.offset = getStatistics(offsetErrors);
  result.absoluteNear = getStatistics(absoluteErrors.subarray(0, reference.nearCount));
  result.offsetNear = getStatistics(offsetErrors.subarray(0, reference.nearCount));
  // GPU against the f32 emulator on a sample of points.
  const emulated = new Float64Array(4);
  let emulatorDifference = 0;
  for (let index = 0; index < count; index += 50) {
    projectTransverseMercatorDoubleSingle(
      reference.inputs[4 * index],
      reference.inputs[4 * index + 1],
      reference.inputs[4 * index + 2],
      reference.inputs[4 * index + 3],
      origin.uniforms,
      undefined,
      emulated
    );
    emulatorDifference = Math.max(
      emulatorDifference,
      Math.hypot(
        offsets[4 * index] + offsets[4 * index + 1] - emulated[0] - emulated[1],
        offsets[4 * index + 2] + offsets[4 * index + 3] - emulated[2] - emulated[3]
      )
    );
  }
  result.maxDifferenceToEmulator = emulatorDifference;
  const runs1M: number[] = [];
  for (let repeat = 0; repeat < repeats; repeat++) runs1M.push(await runner.run());
  result.computeMilliseconds1M = runs1M;
  runner.destroy();

  // 10M points: the 1M inputs repeated ten times.
  const inputs10M = new Float32Array(reference.inputs.length * 10);
  for (let copy = 0; copy < 10; copy++)
    inputs10M.set(reference.inputs, copy * reference.inputs.length);
  result.uploadMilliseconds10M = await runner.upload(inputs10M, origin.uniforms);
  await runner.run();
  const runs10M: number[] = [];
  for (let repeat = 0; repeat < repeats; repeat++) runs10M.push(await runner.run());
  result.computeMilliseconds10M = runs10M;
  const read10M = await runner.read();
  result.readbackMilliseconds10M = read10M.milliseconds;
  let mismatches = 0;
  for (let index = 0; index < reference.inputs.length; index += 997) {
    if (read10M.offsets[9 * reference.inputs.length + index] !== offsets[index]) mismatches++;
  }
  result.tenMillionLastCopyMismatches = mismatches;
  runner.destroy();
  return result;
}

/** Times the binary64 JS series in the browser for 1M and 10M points. */
function measureJavaScript(reference: ReferenceData): Record<string, number> {
  const parameters = getUTMParameters(reference.zone);
  const constants = getTransverseMercatorConstants(parameters);
  const point: [number, number] = [0, 0];
  const output = new Float32Array(4 * reference.count);
  const timings: Record<string, number> = {};
  for (const repeat of [1, 10]) {
    const start = performance.now();
    for (let pass = 0; pass < repeat; pass++) {
      for (let index = 0; index < reference.count; index++) {
        projectTransverseMercator(
          reference.longitudes[index],
          reference.latitudes[index],
          parameters,
          constants,
          point
        );
        output[2 * index] = point[0] - reference.origin.easting;
        output[2 * index + 1] = point[1] - reference.origin.northing;
      }
    }
    timings[`${repeat}M`] = performance.now() - start;
  }
  return timings;
}

/** Creates the runner of one backend name, or null when the backend is not available. */
async function createRunner(
  backend: string,
  shaders: TransverseMercatorShaders
): Promise<(Runner & {info: string}) | null> {
  return backend === 'webgpu' ? await createWebGPURunner(shaders) : createWebGL2Runner(shaders);
}

/**
 * Entry point called by the Playwright driver. `fence: false` runs the unfenced kernel (to show
 * the driver effect); the default is the fenced kernel. The result shape does not change.
 */
async function runBenchmark(options: {
  repeats: number;
  backends: string[];
  fence?: boolean;
}): Promise<unknown> {
  const shaders = getTransverseMercatorShaders({fence: options.fence ?? true});
  const manifest = await (await fetch('/data/manifest.json')).json();
  const results: Record<string, unknown> = {userAgent: navigator.userAgent, cases: {}};
  for (const caseInfo of manifest.cases) {
    const reference = await loadReference(caseInfo);
    const caseResult: Record<string, unknown> = {javascriptBinary64: measureJavaScript(reference)};
    if (options.backends.includes('webgpu')) {
      const runner = await createWebGPURunner(shaders);
      results.webgpuInfo = runner ? runner.info : 'no WebGPU adapter';
      if (runner) caseResult.webgpu = await measureRunner(runner, reference, options.repeats);
    }
    if (options.backends.includes('webgl2')) {
      const runner = createWebGL2Runner(shaders);
      results.webgl2Info = runner ? runner.info : 'no WebGL2 context';
      if (runner) caseResult.webgl2 = await measureRunner(runner, reference, options.repeats);
    }
    (results.cases as Record<string, unknown>)[caseInfo.name] = caseResult;
  }
  return results;
}

/**
 * Projects 16 fixed points on one backend and compares them with the binary64 JS series.
 * A failed check means the driver broke the double-single arithmetic: use the CPU path.
 */
async function runSelfTest(options: {backend: string; fence?: boolean}): Promise<unknown> {
  const shaders = getTransverseMercatorShaders({fence: options.fence ?? true});
  const runner = await createRunner(options.backend, shaders);
  if (!runner) return {backend: options.backend, available: false};
  const points = getSelfTestPoints();
  try {
    await runner.upload(points.inputs, points.origin.uniforms);
    await runner.run();
    const {offsets} = await runner.read();
    return {
      backend: options.backend,
      available: true,
      info: runner.info,
      fence: options.fence ?? true,
      pointCount: points.longitudes.length,
      toleranceMetres: SELF_TEST_TOLERANCE_METRES,
      ...measureSelfTestErrors(points, offsets)
    };
  } finally {
    runner.destroy();
  }
}

/** Page globals that the Playwright driver and manual runs call. */
type BenchmarkGlobals = {runBenchmark: typeof runBenchmark; runSelfTest: typeof runSelfTest};

(globalThis as unknown as BenchmarkGlobals).runBenchmark = runBenchmark;
(globalThis as unknown as BenchmarkGlobals).runSelfTest = runSelfTest;
