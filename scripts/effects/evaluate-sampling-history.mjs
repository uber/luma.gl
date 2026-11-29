// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readFileSync} from 'node:fs';

/** Path and dimensions supplied by the caller. */
const [maskPath, widthArgument, heightArgument, slicesArgument] = process.argv.slice(2);
/** Width, height, and frame count of the unsigned byte mask. */
const [maskWidth, maskHeight, slices] = [widthArgument, heightArgument, slicesArgument].map(Number);
if (!maskPath || ![maskWidth, maskHeight, slices].every(size => Number.isInteger(size) && size > 0)) {
  throw new Error('Usage: node scripts/effects/evaluate-sampling-history.mjs mask.r8 width height slices');
}
/** Tightly packed red-channel samples in frame-major order. */
const mask = readFileSync(maskPath);
if (mask.length !== maskWidth * maskHeight * slices) {
  throw new Error('Expected tightly packed R8 slices in frame order');
}

/** Width of the simulated scene in pixels. */
const WIDTH = 64;
/** Height of the simulated scene in pixels. */
const HEIGHT = 64;
/** Number of pixels in each signal frame. */
const PIXELS = WIDTH * HEIGHT;
/** Number of frames recorded in each scene phase. */
const FRAMES_PER_PHASE = 32;
/** Length of the static, motion, and lighting sequence. */
const FRAMES = FRAMES_PER_PHASE * 3;
/** Maximum contribution of valid previous history. */
const HISTORY_WEIGHT = 0.875;
/** Side length of a block used to measure low-frequency error. */
const BLOCK_SIZE = 8;
/** Number of error blocks across one row. */
const BLOCKS_PER_ROW = WIDTH / BLOCK_SIZE;
/** Number of error blocks in the scene. */
const BLOCKS = BLOCKS_PER_ROW * (HEIGHT / BLOCK_SIZE);
/** CSV phase labels in chronological order. */
const PHASES = ['static', 'motion', 'lighting change'];

/** Stateless 32-bit hash, with an independently indexed sample per pixel and frame. */
function hashNoise(x, y, frame) {
  let bits = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(frame, 0xc2b2ae3d);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 0x100000000;
}

/** Reads a centered quantized value and wraps all three mask axes. */
function sampleMask(x, y, frame) {
  const offset = ((frame % slices) * maskHeight + y % maskHeight) * maskWidth + x % maskWidth;
  return (mask[offset] + 0.5) / 256;
}

/** Competing per-pixel sampling strategies at equal sample count. */
const samplers = {
  hash: hashNoise,
  'shifted 2D': (x, y, frame) => sampleMask(x + 17 * frame, y + 31 * frame, 0),
  STBN: sampleMask
};

/** One-sample estimators with closed-form expectations for four proxy signals. */
const signals = {
  AO: {
    sample: (value, visibility) => Number(value < visibility),
    expected: visibility => visibility
  },
  reflections: {
    sample: (value, visibility, light) => value < visibility ? light * value / visibility : 0,
    expected: (visibility, light) => light * visibility * 0.5
  },
  shadows: {
    sample: (value, visibility, light) => Number(value < visibility * light),
    expected: (visibility, light) => visibility * light
  },
  volumetrics: {
    sample: (value, density, light) => light * Math.exp(-density * value),
    expected: (density, light) => light * -Math.expm1(-density) / density
  }
};

/**
 * Runs static, reprojected motion/disocclusion, and an abrupt same-depth lighting
 * change. Tracking uses exact integer motion to isolate sampling and acceptance.
 */
function evaluate(signal, sampleNoise, policy) {
  let colors = new Float64Array(PIXELS);
  let depths = new Uint8Array(PIXELS);
  let previousErrors = new Float64Array(PIXELS);
  let nextColors = new Float64Array(PIXELS);
  let nextDepths = new Uint8Array(PIXELS);
  let nextErrors = new Float64Array(PIXELS);
  const blockErrors = new Float64Array(BLOCKS);
  const measurements = PHASES.map(() => ({error: 0, blockError: 0, flicker: 0, pairs: 0, settling: 0}));
  for (let frame = 0; frame < FRAMES; frame++) {
    const phase = Math.floor(frame / FRAMES_PER_PHASE);
    const isMoving = phase === 1;
    const shift = Math.max(0, Math.min(frame - FRAMES_PER_PHASE + 1, FRAMES_PER_PHASE));
    const light = phase === 2 ? 0.25 : 1;
    const metric = measurements[phase];
    blockErrors.fill(0);
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const pixel = y * WIDTH + x;
        const materialX = x - shift;
        const foreground = materialX >= 9 && materialX < 34 && y >= 14 && y < 49;
        const depth = foreground ? 1 : 2;
        const visibility = foreground ? 0.36 : 0.74;
        const reference = signal.expected(visibility, light);
        const current = signal.sample(sampleNoise(x, y, frame), visibility, light);
        const previousX = x - Number(isMoving && foreground);
        const previousPixel = y * WIDTH + previousX;
        const historyValid = frame > 0 && previousX >= 0 && depths[previousPixel] === depth;
        const lightingChanged = frame === 2 * FRAMES_PER_PHASE && signal !== signals.AO;
        const confidence = policy === 'depth + reactive' && lightingChanged ? 0.125 : 1;
        const weight = historyValid && policy !== 'none' ? HISTORY_WEIGHT * confidence : 0;
        const output = weight > 0 ? current * (1 - weight) + colors[previousPixel] * weight : current;
        const error = output - reference;
        nextColors[pixel] = output;
        nextDepths[pixel] = depth;
        nextErrors[pixel] = error;
        metric.error += error ** 2;
        const block = Math.floor(y / BLOCK_SIZE) * BLOCKS_PER_ROW + Math.floor(x / BLOCK_SIZE);
        blockErrors[block] += error;
        if (historyValid && frame % FRAMES_PER_PHASE > 0) {
          metric.flicker += (error - previousErrors[previousPixel]) ** 2;
          metric.pairs++;
        }
        if (frame % FRAMES_PER_PHASE < 4) metric.settling += Math.abs(error);
      }
    }
    for (const blockError of blockErrors) {
      metric.blockError += (blockError / (BLOCK_SIZE ** 2)) ** 2;
    }
    [colors, nextColors] = [nextColors, colors];
    [depths, nextDepths] = [nextDepths, depths];
    [previousErrors, nextErrors] = [nextErrors, previousErrors];
  }
  return measurements.map(({error, blockError, flicker, pairs, settling}) => [
    Math.sqrt(error / (FRAMES_PER_PHASE * PIXELS)),
    Math.sqrt(blockError / (FRAMES_PER_PHASE * BLOCKS)),
    Math.sqrt(flicker / pairs),
    settling / (4 * PIXELS)
  ].map(value => value.toFixed(5)));
}

console.log('signal,sampling,history,phase,rmse,block-rmse,reprojected-error-flicker,first-four-frame-mae');
for (const [signalName, signal] of Object.entries(signals)) {
  for (const [noiseName, sampleNoise] of Object.entries(samplers)) {
    for (const policy of ['none', 'depth', 'depth + reactive']) {
      evaluate(signal, sampleNoise, policy).forEach((metrics, phase) => {
        console.log([signalName, noiseName, policy, PHASES[phase], ...metrics].join(','));
      });
    }
  }
}
