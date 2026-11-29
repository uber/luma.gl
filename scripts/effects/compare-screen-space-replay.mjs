// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

/** Loads a JSON sidecar from a replay directory. */
function readJson(directory, name) {
  return JSON.parse(readFileSync(join(directory, name), 'utf8'));
}

/** Validates version, extent, and exact frame content before comparing outputs. */
function loadScene(directory) {
  const manifest = readFileSync(join(directory, 'scene.json'));
  const scene = JSON.parse(manifest);
  const {version, width, height, phaseFrames, frameHashes} = scene;
  if (
    version !== 1 ||
    ![width, height, phaseFrames].every(value => Number.isSafeInteger(value) && value > 0) ||
    phaseFrames < 9 ||
    !Array.isArray(frameHashes) ||
    frameHashes.length !== phaseFrames * 3
  ) {
    throw new Error('Expected a version 1 capture covering three equal phases');
  }
  for (const [frame, expectedHash] of frameHashes.entries()) {
    const name = String(frame).padStart(3, '0');
    const bytes = readFileSync(join(directory, 'inputs', name + '.bin'));
    if (
      bytes.length !== 16 * width * height ||
      createHash('sha256').update(bytes).digest('hex') !== expectedHash
    ) {
      throw new Error(`Capture frame ${name} does not match its scene manifest`);
    }
  }
  return {...scene, hash: createHash('sha256').update(manifest).digest('hex')};
}

/** Loads provider metadata and checks that it describes the same ordered scene. */
function loadRun(directory, scene) {
  const run = readJson(directory, 'run.json');
  if (
    !['gtao', 'ssr'].includes(run.effect) ||
    typeof run.implementation !== 'string' ||
    !run.implementation ||
    run.sceneHash !== scene.hash ||
    !Array.isArray(run.gpuMilliseconds) ||
    run.warmupFrames !== 8 ||
    run.gpuMilliseconds.length !== scene.frameHashes.length - run.warmupFrames ||
    !run.gpuMilliseconds.every(time => Number.isFinite(time) && time >= 0) ||
    !run.gpuMilliseconds.some(time => time > 0)
  ) {
    throw new Error(`Invalid result metadata or mismatched scene in ${directory}`);
  }
  return run;
}

/** Loads one normalized full-size RGBA8 signal frame. */
function loadOutput(directory, frame, byteLength) {
  const name = String(frame).padStart(3, '0') + '.rgba8';
  const bytes = readFileSync(join(directory, name));
  if (bytes.length !== byteLength) throw new Error(`Invalid output size in ${directory}/${name}`);
  return bytes;
}

/** Accumulates squared differences over matching linear RGB channels. */
function squareError(first, second) {
  let total = 0;
  for (let pixel = 0; pixel < first.length; pixel += 4) {
    for (let channel = pixel; channel < pixel + 3; channel++) {
      total += ((first[channel] - second[channel]) / 255) ** 2;
    }
  }
  return total;
}

/** Summarizes GPU pass times using the same warm-up and ranks as the browser baseline. */
function summarize(run) {
  const samples = [...run.gpuMilliseconds].sort((left, right) => left - right);
  return {
    implementation: run.implementation,
    revision: run.revision,
    adapter: run.adapter,
    options: run.options,
    timedScope: run.timedScope,
    samples: samples.length,
    medianMs: samples[Math.ceil(samples.length * 0.5) - 1],
    p90Ms: samples[Math.ceil(samples.length * 0.9) - 1]
  };
}

/** Compares full-frame temporal change and same-frame disagreement by phase. */
function compare(scene, firstDirectory, secondDirectory) {
  const baseline = loadRun(firstDirectory, scene);
  const candidate = loadRun(secondDirectory, scene);
  if (baseline.effect !== candidate.effect) throw new Error('Expected the same effect in both runs');
  const {width, height, phaseFrames} = scene;
  const byteLength = width * height * 4;
  const channels = width * height * 3;
  const phases = ['static', 'motion', 'settled'].map(phase => ({
    phase, framePairs: 0, frames: 0, baselineChange: 0, candidateChange: 0, disagreement: 0
  }));
  let previousBaseline;
  let previousCandidate;
  for (let frame = 0; frame < scene.frameHashes.length; frame++) {
    const phaseIndex = Math.floor(frame / phaseFrames);
    const withinPhase = frame % phaseFrames;
    const phase = phases[phaseIndex];
    const first = loadOutput(firstDirectory, frame, byteLength);
    const second = loadOutput(secondDirectory, frame, byteLength);
    phase.frames++;
    phase.disagreement += squareError(first, second);
    if (withinPhase > 0 && (phaseIndex === 1 || withinPhase >= 8)) {
      phase.framePairs++;
      phase.baselineChange += squareError(first, previousBaseline);
      phase.candidateChange += squareError(second, previousCandidate);
    }
    previousBaseline = first;
    previousCandidate = second;
  }
  return {
    effect: baseline.effect,
    width,
    height,
    baseline: summarize(baseline),
    candidate: summarize(candidate),
    phases: phases.map(phase => ({
      phase: phase.phase,
      framePairs: phase.framePairs,
      baselineRmsRgb: Math.sqrt(phase.baselineChange / (phase.framePairs * channels)),
      candidateRmsRgb: Math.sqrt(phase.candidateChange / (phase.framePairs * channels)),
      sameFrameRmsRgb: Math.sqrt(phase.disagreement / (phase.frames * channels))
    }))
  };
}

/** Capture directory and the two implementations to compare. */
const [sceneDirectory, baselineDirectory, candidateDirectory] = process.argv.slice(2);
if (!sceneDirectory || !baselineDirectory || !candidateDirectory) {
  throw new Error('Usage: node scripts/effects/compare-screen-space-replay.mjs scene baseline candidate');
}
console.log(JSON.stringify(compare(loadScene(sceneDirectory), baselineDirectory, candidateDirectory), null, 2));
