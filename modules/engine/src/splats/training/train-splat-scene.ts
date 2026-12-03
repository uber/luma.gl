// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {adaptSplatTopology, type SplatAdaptationOptions} from './splat-topology';
import {addSphericalHarmonicTraining, copyAppearanceRows} from './spherical-harmonic-training';
import type {GPUGraphBufferHandle} from '@luma.gl/graph/gpu-graph';
import type {GPUCommandGraphExecutionBudgetController} from '@luma.gl/graph/gpu-graph/diagnostics';
import {trainingViews} from './training-order';
import {Buffer, type Device} from '@luma.gl/core/api';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import type {SparseReconstruction} from '@luma.gl/graph/gpu-sfm';
import {addSparseTileCounts, addSparseTileScatter} from './sparse-tile-layout';
import {addPerspectiveSplatTiles} from './differentiable-splat-projection';
import type {SplatSource} from '../splat-data';

/** Pixel coordinates and intrinsics must refer to this exact resolution. RGB is linear, alpha unused. */
export type SplatTrainingPhoto = {
  /** Image identifier matching a registered camera. */
  imageId: string;
  /** Image width in pixels. */
  width: number;
  /** Image height in pixels. */
  height: number;
  /** Pixel-major linear RGBA samples. */
  rgba: Float32Array;
};

/** Fit a fixed set of Gaussians to small calibrated multi-view images. Each iteration visits one view.
 * Image IDs omitted from trainingImageIds are evaluated without updating parameters or initializing colors.
 * Pair scratch grows to the largest visible tile list encountered during optimization.
 */
export async function trainSplatScene(
  device: Device,
  reconstruction: SparseReconstruction,
  photos: readonly SplatTrainingPhoto[],
  options: {
    iterations: number;
    /** Add isotropic variance to the projected covariance, in squared pixels. */
    pixelVariance?: number;
    /** Split submissions at graph-node boundaries and calibrate subsequent executions. */
    executionBudgetController?: GPUCommandGraphExecutionBudgetController;
    /** Reports completed camera views during the scoring passes before and after optimization. */
    onEvaluationProgress?: (phase: 'initial' | 'final', completed: number, total: number) => void;
    onIteration?: (iteration: number) => void | Promise<void>;
    /** Fit the first non-DC renderer SH band. Defaults to constant RGB. */
    sphericalHarmonicsDegree?: 0 | 1;
    /** Periodically prune and split training Gaussians within maxSplats. */
    adaptation?: SplatAdaptationOptions;
    trainingImageIds?: readonly string[];
    learningRate?: number;
    maxSplats?: number;
    /** Shuffle once per epoch using this uint32 seed. Omit for cyclic selection. */
    seed?: number;
    /** Absolute Adam rates. A zero group rate freezes that parameter group. */
    learningRates?: Partial<
      Record<'position' | 'scale' | 'rotation' | 'opacity' | 'color', number>
    >;
    /** Read per-stage GPU timestamps on devices with timestamp-query enabled. */
    profile?: boolean;
  }
) {
  const {iterations, learningRate = 0.015, maxSplats = 64} = options;
  const rates = options.learningRates ?? {};
  const groupRates = [rates.position, rates.scale, rates.rotation, rates.opacity, rates.color].map(
    rate => rate ?? learningRate
  );
  if (
    groupRates.some(rate => !Number.isFinite(rate) || rate < 0) ||
    (options.seed !== undefined &&
      (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 0xffffffff))
  )
    throw new Error('Invalid training schedule');
  if (
    !photos.length ||
    (options.pixelVariance !== undefined &&
      !(Number.isFinite(options.pixelVariance) && options.pixelVariance >= 0)) ||
    !Number.isSafeInteger(iterations) ||
    iterations < 0 ||
    !(learningRate > 0 && Number.isFinite(learningRate)) ||
    !Number.isSafeInteger(maxSplats) ||
    maxSplats < 1
  )
    throw new Error('Invalid splat training options');
  const {width, height} = photos[0];
  const pixelCount = width * height;
  const cameraById = new Map(reconstruction.cameras.map(camera => [camera.imageId, camera]));
  const photoById = new Map(photos.map(photo => [photo.imageId, photo]));
  const training = options.trainingImageIds ?? photos.map(photo => photo.imageId);
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !training.length ||
    training.some(id => !photoById.has(id)) ||
    photoById.size !== photos.length ||
    photos.some(
      photo =>
        !cameraById.has(photo.imageId) ||
        photo.width !== width ||
        photo.height !== height ||
        photo.rgba.length !== pixelCount * 4
    )
  )
    throw new Error('Incompatible calibrated training photos');
  const trainingIds = new Set(training);
  const seeds = reconstruction.points.filter(point =>
    point.observations.some(observation => trainingIds.has(observation.imageId))
  );
  const adaptation = options.adaptation;
  if (
    adaptation &&
    (!Number.isSafeInteger(adaptation.initialSplats) ||
      adaptation.initialSplats < 1 ||
      adaptation.initialSplats > maxSplats ||
      !Number.isSafeInteger(adaptation.interval) ||
      adaptation.interval < 1 ||
      !Number.isFinite(adaptation.pruneOpacity) ||
      adaptation.pruneOpacity < 0 ||
      adaptation.pruneOpacity > 1 ||
      !Number.isFinite(adaptation.splitGradient) ||
      adaptation.splitGradient < 0)
  )
    throw new Error('Invalid splat adaptation options');
  let activeCount = Math.min(adaptation?.initialSplats ?? maxSplats, seeds.length);
  const count = adaptation ? maxSplats : activeCount;
  if (count * 14 * 8 > device.limits.maxStorageBufferBindingSize)
    throw new Error('Splat population exceeds device storage limit');
  if (!activeCount) throw new Error('No observed splat seeds');
  const parameters = new Float32Array(count * 14);
  let minimumScale = Infinity;
  for (let index = 0; index < activeCount; index++) {
    const seed = seeds[Math.floor((index * seeds.length) / activeCount)];
    const colors = [0, 0, 0];
    let observed = 0,
      projectedScale = 0;
    for (const observation of seed.observations) {
      if (!trainingIds.has(observation.imageId)) continue;
      const photo = photoById.get(observation.imageId)!;
      const camera = cameraById.get(observation.imageId)!;
      const x = Math.floor(observation.pixel[0]),
        y = Math.floor(observation.pixel[1]);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const depth = camera.worldToCamera
        .slice(8, 11)
        .reduce(
          (sum, value, componentIndex) => sum + value * seed.position[componentIndex],
          camera.worldToCamera[11]
        );
      if (!(depth > 0)) continue;
      for (let channel = 0; channel < 3; channel++)
        colors[channel] += photo.rgba[4 * (width * y + x) + channel];
      projectedScale += depth / camera.intrinsics[0];
      observed++;
    }
    if (!observed) throw new Error('Seed has no visible training observation');
    const scale = (projectedScale / observed) * 1.5;
    minimumScale = Math.min(minimumScale, scale * 0.001);
    parameters.set(
      [
        ...seed.position,
        scale,
        scale,
        scale,
        1,
        0,
        0,
        0,
        0.6,
        ...colors.map(value => value / observed)
      ],
      index * 14
    );
  }
  // Unused rows still pass through the projection kernel. Keep their covariance and rotation valid.
  for (let slot = activeCount; slot < count; slot++)
    parameters.set(parameters.subarray(0, 14), slot * 14);
  const tileCount = Math.ceil(width / 8) * Math.ceil(height / 8);
  if (tileCount * count > 0xffffffff) throw new Error('Tile pair offsets exceed uint32');
  const buffers: Buffer[] = [];
  function storage(id: string, data: Float32Array | Uint32Array) {
    const buffer = device.createBuffer({
      id,
      data,
      usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
    });
    buffers.push(buffer);
    return buffer;
  }
  function bind(graph: GPUCommandGraph, buffer: Buffer) {
    return graph.importBuffer(
      {id: buffer.id, byteLength: buffer.byteLength, usage: buffer.usage},
      buffer
    );
  }
  try {
    const world = storage('world', parameters),
      camera = storage('camera', new Float32Array(16));
    const target = storage('target', new Float32Array(pixelCount * 4)),
      image = storage('image', new Float32Array(pixelCount * 4));
    const control = storage('adam-control', new Float32Array(9));
    const moments = storage('adam-moments', new Float32Array(parameters.length * 2));
    const coefficients =
      options.sphericalHarmonicsDegree === 1
        ? storage('sh-coefficients', new Float32Array(count * 9))
        : undefined;
    const coefficientMoments = coefficients
      ? storage('sh-moments', new Float32Array(count * 18))
      : undefined;
    const offsets = storage('tile-offsets', new Uint32Array(tileCount + 1));
    const bounds = storage('bounds', new Uint32Array(count * 4));
    const ordered = storage('depth-order', new Uint32Array(count));
    const planner = new GPUCommandGraph(device, {id: 'training-tile-layout'});
    addSparseTileCounts(
      planner,
      width,
      height,
      count,
      bind(planner, world),
      bind(planner, camera),
      bind(planner, bounds),
      bind(planner, ordered),
      bind(planner, offsets),
      adaptation ? bind(planner, control) : undefined,
      options.pixelVariance
    );
    function compileTraining(entryCount: number) {
      const graph = new GPUCommandGraph(device, {id: 'splat-training'});
      const cameraHandle = bind(graph, camera);
      const controlHandle = bind(graph, control);
      const tileOffsets = bind(graph, offsets);
      const splatIndices = graph.createTransientBuffer({
        id: 'sorted-tile-indices',
        byteLength: entryCount * 4,
        usage: Buffer.STORAGE
      });
      const imageGradient = graph.createTransientBuffer({
        id: 'image-gradient',
        byteLength: pixelCount * 16,
        usage: Buffer.STORAGE
      });
      const worldGradients = graph.createTransientBuffer({
        id: 'world-gradients',
        byteLength: parameters.byteLength,
        usage: Buffer.STORAGE
      });
      const worldHandle = bind(graph, world),
        imageHandle = bind(graph, image);
      const reverse = {
        offsets: graph.createTransientBuffer({
          id: 'splat-tile-starts',
          byteLength: (count + 1) * 4,
          usage: Buffer.STORAGE
        }),
        entries: graph.createTransientBuffer({
          id: 'splat-tile-entries',
          byteLength: entryCount * 4,
          usage: Buffer.STORAGE
        })
      };
      addSparseTileScatter(
        graph,
        width,
        height,
        count,
        bind(graph, bounds),
        bind(graph, ordered),
        tileOffsets,
        splatIndices,
        reverse
      );
      const addProjection = (
        projectionWorld: GPUGraphBufferHandle,
        projectionGradients: GPUGraphBufferHandle
      ) =>
        addPerspectiveSplatTiles(graph, {
          width,
          height,
          splatCount: count,
          entryCount,
          pixelVariance: options.pixelVariance,
          worldParameters: projectionWorld,
          camera: cameraHandle,
          worldGradients: projectionGradients,
          tileOffsets,
          reverse,
          splatIndices,
          image: imageHandle,
          imageGradient,
          addImageLoss: () =>
            graph.add({
              command: 'dispatch',
              id: 'rgb-mse',
              workgroups: [Math.ceil(pixelCount / 64), 1, 1],
              bindings: [
                {name: 'image', buffer: imageHandle, usage: 'storage-read'},
                {name: 'truth', buffer: bind(graph, target), usage: 'storage-read'},
                {name: 'gradient', buffer: imageGradient, usage: 'storage-write'}
              ],
              source: `
@group(0) @binding(0) var<storage,read> image:array<vec4f>;
@group(0) @binding(1) var<storage,read> truth:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> gradient:array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let index=invocation.x;if(index<${pixelCount}u){gradient[index]=vec4f((image[index].rgb-truth[index].rgb)*(2./${pixelCount * 3}.),0.);}
}`
            })
        });
      if (coefficients && coefficientMoments) {
        const coefficientHandle = bind(graph, coefficients);
        const coefficientGradients = graph.createTransientBuffer({
          id: 'sh-gradients',
          byteLength: coefficients.byteLength,
          usage: Buffer.STORAGE
        });
        addSphericalHarmonicTraining(
          graph,
          count,
          {world: worldHandle, camera: cameraHandle, coefficients: coefficientHandle},
          {worldGradients, coefficientGradients},
          addProjection
        );
        graph.add({
          command: 'dispatch',
          id: 'sh-adam-update',
          workgroups: [Math.ceil((count * 9) / 64), 1, 1],
          bindings: [
            {name: 'coefficients', buffer: coefficientHandle, usage: 'storage-read-write'},
            {name: 'gradients', buffer: coefficientGradients, usage: 'storage-read'},
            {name: 'moments', buffer: bind(graph, coefficientMoments), usage: 'storage-read-write'},
            {name: 'control', buffer: controlHandle, usage: 'storage-read'}
          ],
          source: `
@group(0) @binding(0) var<storage,read_write> coefficients:array<f32>;
@group(0) @binding(1) var<storage,read> gradients:array<f32>;
@group(0) @binding(2) var<storage,read_write> moments:array<vec2f>;
@group(0) @binding(3) var<storage,read> control:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let index=invocation.x;if(index>=u32(control[8])*9u || control[0]==0. || control[7]==0.){return;}
 let gradient=gradients[index];
 let updated=moments[index]*vec2f(.9,.999)+vec2f(.1*gradient,.001*gradient*gradient);
 moments[index]=updated;
 coefficients[index]-=control[7]*(updated.x/control[1])/(sqrt(updated.y/control[2])+1e-8);
}`
        });
      } else addProjection(worldHandle, worldGradients);
      graph.add({
        command: 'dispatch',
        id: 'adam-update',
        workgroups: [Math.ceil(parameters.length / 64), 1, 1],
        bindings: [
          {name: 'world', buffer: worldHandle, usage: 'storage-read-write'},
          {name: 'gradients', buffer: worldGradients, usage: 'storage-read'},
          {name: 'moments', buffer: bind(graph, moments), usage: 'storage-read-write'},
          {name: 'control', buffer: controlHandle, usage: 'storage-read'}
        ],
        source: `
@group(0) @binding(0) var<storage,read_write> world:array<f32>;
@group(0) @binding(1) var<storage,read> gradients:array<f32>;
@group(0) @binding(2) var<storage,read_write> moments:array<vec2f>;
@group(0) @binding(3) var<storage,read> control:array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) invocation:vec3u){
 let parameterIndex=invocation.x;if(parameterIndex>=${parameters.length}u || parameterIndex/14u>=u32(control[8]) || control[0]==0.){return;}
 let gradient=gradients[parameterIndex];
 // An unrepresentable derivative must not poison the persistent Adam state.
 if (!(abs(gradient)<=1e19)) {return;}
 let updatedMoments=moments[parameterIndex]*vec2f(.9,.999)+vec2f(.1*gradient,.001*gradient*gradient);moments[parameterIndex]=updatedMoments;
 let component=parameterIndex%14u;
 let group=select(select(0u,1u,component>=3u),select(2u,select(3u,4u,component>=11u),component>=10u),component>=6u);
 let delta=control[3u+group]*(updatedMoments.x/control[1])/(sqrt(updatedMoments.y/control[2])+1e-8);
 var value=world[parameterIndex]-delta;
 if(component>=3u && component<6u){value=max(${minimumScale.toExponential(9)},value);}
 if(component>=10u){value=clamp(value,0.,1.);}
 world[parameterIndex]=value;
}`
      });
      return graph.compile();
    }
    const layout = planner.compile();
    let compiled: ReturnType<typeof compileTraining> | undefined;
    let peakTileEntries = 0;
    let capacity = 0;
    let peakBufferBytes = 0;
    let measuredSubmissions = 0;
    let peakQueueMilliseconds = 0;
    const trainingGpuMilliseconds: Record<string, number> = Object.create(null);
    let queries: ReturnType<Device['createQuerySet']> | undefined;
    try {
      if (
        options.profile &&
        device.features.has('timestamp-query') &&
        device.commandEncoder.withTimeProfilingQuerySet
      ) {
        queries = device.createQuerySet({type: 'timestamp', count: 128});
      }
      async function submit(graph: ReturnType<typeof compileTraining>, iteration: number) {
        const controller = options.executionBudgetController;
        const plan =
          controller &&
          graph.createExecution(controller.budget, {latencyPriority: controller.latencyPriority});
        do {
          const encoder = device.commandEncoder;
          const encode = () => {
            const plannedStep = plan?.encodeNext(encoder, {parameters: undefined});
            return {
              plannedStep,
              encoding: plannedStep?.encoding ?? graph.encode(encoder, {parameters: undefined})
            };
          };
          const timed = iteration !== 0 && queries && encoder.withTimeProfilingQuerySet;
          const step = timed ? encoder.withTimeProfilingQuerySet!(queries!, encode) : encode();
          const started = performance.now();
          device.submit();
          if (controller && plan && step.plannedStep) {
            const fence = device.createFence();
            try {
              await fence.signaled;
            } finally {
              fence.destroy();
            }
            if (device.isLost) throw new Error('GPU device lost during training');
            const elapsed = performance.now() - started;
            if (elapsed > 0) {
              controller.observeStep(step.plannedStep, elapsed, plan.budget);
              measuredSubmissions++;
              peakQueueMilliseconds = Math.max(peakQueueMilliseconds, elapsed);
            }
            if (elapsed >= controller.targetStepMilliseconds) {
              await new Promise(resolve => setTimeout(resolve, Math.min(16, elapsed)));
            }
          }
          if (timed) {
            const report = await step.encoding.readTimings();
            for (const stage of report.nodes)
              if (stage.gpuTimeMilliseconds !== undefined) {
                trainingGpuMilliseconds[stage.id] =
                  (trainingGpuMilliseconds[stage.id] ?? 0) + stage.gpuTimeMilliseconds;
              }
          }
        } while (plan && !plan.completed);
      }
      async function step(id: string, iteration: number) {
        const calibratedCamera = cameraById.get(id)!;
        camera.write(
          new Float32Array([...calibratedCamera.worldToCamera, ...calibratedCamera.intrinsics])
        );
        target.write(photoById.get(id)!.rgba);
        control.write(
          new Float32Array([
            iteration ? 1 : 0,
            1 - 0.9 ** iteration,
            1 - 0.999 ** iteration,
            ...groupRates,
            activeCount
          ])
        );
        await submit(layout, iteration);
        const total = await offsets.readAsync(tileCount * 4, 4);
        const activeEntries = new DataView(total.buffer, total.byteOffset, 4).getUint32(0, true);
        peakTileEntries = Math.max(peakTileEntries, activeEntries);
        if (!compiled || activeEntries > capacity) {
          capacity = Math.max(1, activeEntries);
          if (capacity * 64 * 4 > device.limits.maxStorageBufferBindingSize)
            throw new Error('Visible splat pairs exceed the device storage binding limit');
          compiled?.destroy();
          compiled = undefined;
          compiled = compileTraining(capacity);
        }
        peakBufferBytes = Math.max(
          peakBufferBytes,
          buffers.reduce((total, buffer) => total + buffer.byteLength, 0) +
            layout.stats.physicalTransientResourceBytes +
            compiled.stats.physicalTransientResourceBytes
        );
        await submit(compiled, iteration);
      }
      async function evaluate(phase: 'initial' | 'final') {
        const errors: Record<string, number> = Object.create(null);
        options.onEvaluationProgress?.(phase, 0, photos.length);
        for (const [index, photo] of photos.entries()) {
          await step(photo.imageId, 0);
          const bytes = await image.readAsync();
          const prediction = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
          let sum = 0;
          for (let index = 0; index < prediction.length; index++)
            if (index % 4 !== 3) sum += (prediction[index] - photo.rgba[index]) ** 2;
          errors[photo.imageId] = sum / (3 * pixelCount);
          options.onEvaluationProgress?.(phase, index + 1, photos.length);
        }
        return errors;
      }
      const initialMeanSquaredError = await evaluate('initial');
      const schedule = trainingViews(training, options.seed);
      let splitCount = 0,
        prunedCount = 0;
      for (let iteration = 1; iteration <= iterations; iteration++) {
        await step(schedule.next().value, iteration);
        if (adaptation && iteration < iterations && iteration % adaptation.interval === 0) {
          const [worldBytes, momentBytes] = await Promise.all([
            world.readAsync(),
            moments.readAsync()
          ]);
          const worldValues = new Float32Array(
            worldBytes.buffer,
            worldBytes.byteOffset,
            worldBytes.byteLength / 4
          );
          const optimizerValues = new Float32Array(
            momentBytes.buffer,
            momentBytes.byteOffset,
            momentBytes.byteLength / 4
          );
          const update = adaptSplatTopology(worldValues, optimizerValues, activeCount, adaptation);
          activeCount = update.activeCount;
          splitCount += update.split;
          prunedCount += update.pruned;
          if (update.split || update.pruned) {
            if (coefficients && coefficientMoments && update.sourceSlots) {
              for (const [buffer, stride] of [
                [coefficients, 9],
                [coefficientMoments, 18]
              ] as const) {
                const bytes = await buffer.readAsync();
                const previous = new Float32Array(
                  bytes.buffer,
                  bytes.byteOffset,
                  bytes.byteLength / 4
                );
                buffer.write(copyAppearanceRows(previous, stride, update.sourceSlots));
              }
            }
            world.write(worldValues);
            moments.write(optimizerValues);
          }
        }
        if (options.onIteration) await options.onIteration(iteration);
      }
      const finalMeanSquaredError = await evaluate('final');
      const bytes = await world.readAsync();
      const trained = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      const splats: SplatSource = {
        positions: new Float32Array(activeCount * 3),
        scales: new Float32Array(activeCount * 3),
        rotations: new Float32Array(activeCount * 4),
        opacities: new Float32Array(activeCount),
        colors: new Float32Array(activeCount * 4)
      };
      for (let index = 0; index < activeCount; index++) {
        const row = trained.subarray(index * 14, (index + 1) * 14);
        splats.positions.set(row.subarray(0, 3), index * 3);
        splats.scales.set(row.subarray(3, 6), index * 3);
        const quaternion = row.slice(6, 10);
        splats.rotations.set(
          quaternion.map(value => value / Math.hypot(...quaternion)),
          index * 4
        );
        splats.opacities[index] = row[10];
        splats.colors.set([...row.subarray(11, 14), 1], index * 4);
      }
      if (coefficients) {
        const bytes = await coefficients.readAsync(0, activeCount * 9 * 4);
        splats.sphericalHarmonics = new Float32Array(
          bytes.buffer,
          bytes.byteOffset,
          activeCount * 9
        );
        splats.sphericalHarmonicsDegree = 1;
      }
      return {
        splats,
        splitCount,
        prunedCount,
        initialMeanSquaredError,
        finalMeanSquaredError,
        peakTileEntries,
        peakBufferBytes,
        trainingGpuMilliseconds,
        measuredSubmissions,
        peakQueueMilliseconds,
        heldOutPSNR: Object.fromEntries(
          photos
            .filter(photo => !trainingIds.has(photo.imageId))
            .map(photo => [photo.imageId, -10 * Math.log10(finalMeanSquaredError[photo.imageId])])
        ),
        // Two entry indices, 64 pixel transmittances and nine projected gradients per pair.
        peakPairScratchBytes: capacity * (2 + 64 + 9) * 4
      };
    } finally {
      queries?.destroy();
      compiled?.destroy();
      layout.destroy();
    }
  } finally {
    for (const buffer of buffers) buffer.destroy();
  }
}
