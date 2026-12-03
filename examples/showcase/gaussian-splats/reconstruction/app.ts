// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {COLMAPSource} from '@loaders.gl/scene/colmap/source';
import {luma} from '@luma.gl/core/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {makeGPUSplatData, SplatRenderer} from '@luma.gl/engine/splats';
import {loadCOLMAPTrainingInputs} from '@luma.gl/engine/splats/training/colmap';
import type {SparseCamera} from '@luma.gl/graph/gpu-sfm';
import {makeOrbit} from './orbit';
import {alignReferenceCamera, fitScene, getViewProjection, recoverScene} from './pipeline';

/** Pinned Bonsai capture root or the configured mirror. */
const captureRoot =
  import.meta.env.VITE_BONSAI_CAPTURE_ROOT ??
  'https://huggingface.co/datasets/nvs-bench/mipnerf360/resolve/2e0758f7f5d2bf82d5a29c795d3cbfb64af35474/bonsai';
/** URL options for local mirrors and the initial experiment. */
const query = new URLSearchParams(location.search);
/** Linear-to-sRGB transfer applied after blending on the canvas. */
const displayTransfer = Array.from({length: 256}, (_, index) => {
  const linear = index / 255;
  return linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
}).join(' ');
for (const channel of document.querySelectorAll('#linear-to-display feComponentTransfer > *')) {
  channel.setAttribute('tableValues', displayTransfer);
}
/** WebGPU render target for the selected reconstruction. */
const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
/** Current run stage or failure message. */
const status = document.querySelector<HTMLParagraphElement>('#status')!;
/** Validation scores for the completed run. */
const metrics = document.querySelector<HTMLParagraphElement>('#metrics')!;
/** Selects the reconstruction to inspect. */
const method = document.querySelector<HTMLSelectElement>('#method')!;
/** Selects the source camera shared by both panels. */
const view = document.querySelector<HTMLSelectElement>('#view')!;
/** Starts training from user-selected photos. */
const train = document.querySelector<HTMLButtonElement>('#train')!;
/** Starts the calibrated Bonsai comparison. */
const runDefault = document.querySelector<HTMLButtonElement>('#default')!;
/** Contains the trained scene and its source photograph. */
const result = document.querySelector<HTMLElement>('#result')!;

/** Maximum splat population for each fit. */
const budgetControl = document.querySelector<HTMLSelectElement>('#budget')!;
/** Training image size along its longest edge. */
const resolutionControl = document.querySelector<HTMLSelectElement>('#resolution')!;
/** Number of optimizer updates in each fit. */
const iterationControl = document.querySelector<HTMLSelectElement>('#iterations')!;
/** Selects the Bonsai comparison protocol. */
const experiment = document.querySelector<HTMLSelectElement>('#experiment')!;
if (query.has('coverage')) {
  experiment.value = 'coverage';
  budgetControl.value = query.get('coverage') === '1024' ? '1024' : '256';
}

/** Shares device initialization across runs and draws. */
let devicePromise: ReturnType<typeof luma.createDevice> | undefined;
/** Owns the draw model for the selected fit. */
let renderer: SplatRenderer | undefined;
/** Uploaded splats retained across camera movements. */
let data: ReturnType<typeof makeGPUSplatData> | undefined;
/** Fits and corresponding camera poses available for inspection. */
let results: {name: string; cameras: SparseCamera[]; fit: Awaited<ReturnType<typeof fitScene>>}[] =
  [];
/** Pixel dimensions used for the selected camera calibration. */
let trainingSize: [number, number] = [48, 32];
/** Displays the selected camera's original photograph. */
const sourcePhoto = document.querySelector<HTMLImageElement>('#source-photo')!;
/** Identifies the photograph and its evaluation role. */
const sourceCaption = document.querySelector<HTMLElement>('#source-caption')!;
/** Maps camera identifiers to remote or locally owned object URLs. */
let sourcePhotoURLs = new Map<string, string>();

/** Releases previous upload URLs and installs the new photo lookup. */
function replaceSourcePhotos(urls: Map<string, string>) {
  for (const url of sourcePhotoURLs.values()) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
  sourcePhotoURLs = urls;
}

/** Accumulated camera captures and uploaded files. */
let files: File[] = [];
/** Prevents concurrent training runs. */
let busy = false;
/** Horizontal orbit angle in radians. */
let yaw = 0;
/** Vertical orbit angle in radians. */
let pitch = 0;
/** Distance multiplier relative to the captured viewpoint. */
let zoom = 1;
/** Computes camera poses around the selected scene pivot. */
let orbit: ReturnType<typeof makeOrbit> | undefined;
/** Pending animation frame for coalesced redraws. */
let frame = 0;
/** Pointer captured by the current drag gesture. */
let activePointer: number | undefined;
/** Last horizontal pointer position in CSS pixels. */
let previousX = 0;
/** Last vertical pointer position in CSS pixels. */
let previousY = 0;

/** Initializes the shared WebGPU canvas and allows a retry if initialization fails. */
function getDevice() {
  devicePromise ??= luma
    .createDevice({adapters: [webgpuAdapter], createCanvasContext: {canvas}})
    .catch(error => {
      devicePromise = undefined;
      throw error;
    });
  return devicePromise;
}

/** Reflects file selection and run state in the training controls. */
function updateControls() {
  train.disabled = busy || files.length < 2;
  runDefault.disabled = busy;
  for (const control of [budgetControl, resolutionControl, iterationControl, experiment])
    control.disabled = busy;
  method.disabled = busy;
  view.disabled = busy;
}

/** Lists the selected fit's cameras and restores a preferred camera when available. */
function chooseViews(preferred?: string) {
  const current = results[method.selectedIndex];
  view.replaceChildren(
    ...current.cameras.map(
      camera =>
        new Option(
          current.fit.heldOutPSNR[camera.imageId] === undefined
            ? `Photo ${camera.imageId}`
            : `Photo ${camera.imageId} (held out)`,
          camera.imageId
        )
    )
  );
  if (preferred && current.cameras.some(camera => camera.imageId === preferred))
    view.value = preferred;
}

/** Renders the selected fit with its current camera and viewport. */
async function draw() {
  const device = await getDevice();
  if (!renderer || !orbit) return;
  const camera = orbit(yaw, pitch, zoom);
  renderer.setProps({
    modelViewProjectionMatrix: getViewProjection(camera, ...trainingSize),
    viewportSize: device.canvasContext?.getDrawingBufferSize() ?? [canvas.width, canvas.height]
  });
  renderer.predraw(device.commandEncoder);
  const pass = device.beginRenderPass({clearColor: [0, 0, 0, 1], clearDepth: 0});
  renderer.draw(pass);
  pass.end();
  device.submit();
}

/** Coalesces camera and resize updates into one draw. */
function requestDraw() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    void draw();
  });
}

new ResizeObserver(() => {
  if (renderer) requestDraw();
}).observe(canvas);

/** Restores the selected camera and its matching source photograph. */
function resetOrbit() {
  const current = results[method.selectedIndex];
  const camera = current.cameras.find(item => item.imageId === view.value);
  if (!camera) throw new Error('Select a registered camera.');
  const url = sourcePhotoURLs.get(camera.imageId)!;
  if (sourcePhoto.getAttribute('src') !== url) sourcePhoto.src = url;
  const score = current.fit.heldOutPSNR[camera.imageId];
  sourceCaption.textContent = `Source · ${view.selectedOptions[0].text}${score === undefined ? '' : ` · ${score.toFixed(2)} dB`}`;
  document.querySelector<HTMLElement>('#timings')!.textContent =
    `${current.fit.measuredSubmissions} measured GPU submissions · longest queue completion ${current.fit.peakQueueMilliseconds.toFixed(1)} ms · interactive target 4 ms`;
  orbit = makeOrbit(camera, current.fit.splats.positions);
  yaw = pitch = 0;
  zoom = 1;
  return camera;
}

/** Uploads the selected fit and draws it from the selected camera. */
async function showScene() {
  const device = await getDevice();
  const current = results[method.selectedIndex];
  renderer?.destroy();
  data?.destroy();
  data = makeGPUSplatData(device, current.fit.splats);
  const camera = resetOrbit();
  renderer = new SplatRenderer(device, {
    data: [data],
    viewportSize: [canvas.width, canvas.height],
    modelViewProjectionMatrix: getViewProjection(camera, ...trainingSize),
    depthConvention: 'reverse',
    depthCompare: 'greater',
    toneMapping: 'none'
  });
  await draw();
}

/** Updates the orbit distance within the inspection range. */
function changeZoom(factor: number) {
  zoom = Math.min(5, Math.max(0.15, zoom * factor));
  requestDraw();
}

canvas.addEventListener('pointerdown', event => {
  if (!orbit || activePointer !== undefined || event.button !== 0) return;
  activePointer = event.pointerId;
  previousX = event.clientX;
  previousY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  if (event.pointerId !== activePointer) return;
  yaw -= (event.clientX - previousX) * 0.006;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - (event.clientY - previousY) * 0.006));
  previousX = event.clientX;
  previousY = event.clientY;
  requestDraw();
});
canvas.addEventListener('lostpointercapture', event => {
  if (event.pointerId === activePointer) activePointer = undefined;
});
canvas.addEventListener(
  'wheel',
  event => {
    if (!orbit) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    changeZoom(Math.exp(event.deltaY * units * 0.0015));
  },
  {passive: false}
);

/** Displays completed fits and selects the initial reconstruction and camera. */
async function show(preferred?: string, reconstructionIndex = 0) {
  reportPhase('Rendering reconstruction');
  document.querySelector<HTMLElement>('#preview')!.hidden = true;
  result.hidden = false;
  method.replaceChildren(...results.map(item => new Option(item.name)));
  method.selectedIndex = reconstructionIndex;
  chooseViews(preferred);
  canvas.height = Math.round((canvas.width * trainingSize[1]) / trainingSize[0]);
  canvas.style.aspectRatio = `${trainingSize[0]}/${trainingSize[1]}`;
  await showScene();
}

/** Updates the upload count and availability of the training action. */
function describeFiles() {
  status.textContent = `${files.length} photos selected (2–8 supported). Enter your lens's horizontal field of view if known.`;
  updateControls();
}

for (const id of ['camera', 'files']) {
  const input = document.querySelector<HTMLInputElement>(`#${id}`)!;
  input.addEventListener('change', () => {
    files = [...files, ...Array.from(input.files ?? [])].slice(0, 8);
    input.value = '';
    describeFiles();
  });
}
document.querySelector('#reset')!.addEventListener('click', () => {
  files = [];
  describeFiles();
});
method.addEventListener('change', () => {
  chooseViews(view.value);
  void showScene();
});
view.addEventListener('change', () => {
  resetOrbit();
  requestDraw();
});

const progressPanel = document.querySelector<HTMLElement>('#progress')!;
const phaseBar = document.querySelector<HTMLProgressElement>('#phase-progress')!;
const phaseLabel = document.querySelector<HTMLElement>('#phase-label')!;
const phaseCount = document.querySelector<HTMLElement>('#phase-count')!;

/** Starts an indeterminate phase or reports work completed within a measured phase. */
function reportPhase(label: string, completed?: number, total?: number, unit = '') {
  phaseLabel.textContent = label;
  if (completed === undefined || !total) {
    phaseBar.removeAttribute('value');
    phaseCount.textContent = '';
    return;
  }
  phaseBar.max = total;
  phaseBar.value = completed;
  phaseCount.textContent = `${completed} / ${total} ${unit}`;
}

function beginLoading(label: string, total: number) {
  const report = (completed: number) => reportPhase(label, completed, total, 'photos');
  report(0);
  return report;
}

function reportPairs(completed: number, total: number) {
  reportPhase('Recovering camera poses', completed, total, 'image pairs');
}

/** Each fit starts a fresh progress range, including comparison runs with multiple fits. */
function beginTraining() {
  const total = Number(iterationControl.value);
  reportPhase('Preparing splat fit');
  return {
    onIteration: (completed: number) => reportPhase('Training splats', completed, total, 'updates'),
    onEvaluationProgress: (phase: 'initial' | 'final', completed: number, photoCount: number) =>
      reportPhase(
        phase === 'initial' ? 'Scoring initial fit' : 'Scoring trained fit',
        completed,
        photoCount,
        'photos'
      )
  };
}

/** Serializes training actions and restores the controls after success or failure. */
async function run(action: () => Promise<void>) {
  if (busy) return;
  busy = true;
  progressPanel.hidden = false;
  reportPhase('Starting WebGPU');
  updateControls();
  try {
    await action();
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    progressPanel.hidden = true;
    busy = false;
    updateControls();
  }
}

runDefault.addEventListener(
  'click',
  () =>
    void run(async () => {
      status.textContent = 'Starting WebGPU…';
      const device = await getDevice();
      reportPhase('Opening COLMAP model');
      status.textContent = 'Loading Bonsai calibration and sparse points…';
      const root =
        experiment.value === 'full'
          ? (import.meta.env.VITE_FULL_BONSAI_CAPTURE_ROOT ?? captureRoot)
          : captureRoot;
      const source = await COLMAPSource.open(
        query.get('cameras') ?? `${root}/sparse/0/cameras.bin`,
        {
          imageBaseUrl: query.get('images') ?? `${root}/images`
        },
        {load}
      );
      const width = Number(resolutionControl.value);
      const height = Math.round((width * 2) / 3);
      const iterations = Number(iterationControl.value);
      const selectedBudget = Number(budgetControl.value);
      if (experiment.value === 'full') {
        const ordered = [...source.model.images.values()].sort((first, second) =>
          first.name.localeCompare(second.name)
        );
        const training = ordered
          .filter((_, index) => index % 8 !== 0)
          .map(image => String(image.id));
        const evaluation = ordered
          .filter((_, index) => index % 8 === 0)
          .map(image => String(image.id));
        const subset = Array.from(
          {length: 11},
          (_, index) => training[Math.round((index * (training.length - 1)) / 10)]
        );
        const inputs = await loadCOLMAPTrainingInputs(source, {
          imageIds: ordered.map(image => image.id),
          width,
          height,
          onPhotoDecoded: beginLoading('Full capture', ordered.length)
        });
        const comparisons: typeof results = [];
        for (const selected of [subset, training]) {
          const visible = new Set([...selected, ...evaluation]);
          status.textContent = `Training splats from ${selected.length} COLMAP cameras…`;
          const fit = await fitScene(
            device,
            inputs.reconstruction,
            inputs.photos.filter(photo => visible.has(photo.imageId)),
            selected,
            selectedBudget,
            iterations,
            beginTraining(),
            0.3
          );
          comparisons.push({
            name: `COLMAP · ${selected.length} training photos`,
            cameras: inputs.reconstruction.cameras.filter(camera => visible.has(camera.imageId)),
            fit
          });
        }
        replaceSourcePhotos(
          new Map(ordered.map(image => [String(image.id), source.getImageURL(image.id)]))
        );
        results = comparisons;
        trainingSize = [width, height];
        metrics.textContent =
          comparisons
            .map(({name, fit}) => {
              const mean =
                evaluation.reduce((sum, imageId) => sum + fit.heldOutPSNR[imageId], 0) /
                evaluation.length;
              return `${name}: ${mean.toFixed(2)} dB`;
            })
            .join(' · ') +
          ` (mean over ${evaluation.length} held-out photos). ${evaluation.filter(imageId => comparisons[1].fit.heldOutPSNR[imageId] > comparisons[0].fit.heldOutPSNR[imageId]).length} views improved.`;
        await show(evaluation[0], 1);
        status.textContent = `Bonsai comparison ready. ${training.length} training photos, ${evaluation.length} held out, ${selectedBudget} splats and ${iterations} updates per fit.`;
        return;
      }
      const imageIds = Array.from({length: 13}, (_, index) => index + 1);
      const candidateIds = imageIds.filter(imageId => imageId !== 2);
      status.textContent = 'Preparing photographs…';
      const reference = await loadCOLMAPTrainingInputs(source, {
        imageIds,
        onPhotoDecoded: beginLoading('Training images', imageIds.length),
        width,
        height
      });
      const matching = await loadCOLMAPTrainingInputs(source, {
        imageIds: candidateIds,
        onPhotoDecoded: beginLoading('Matching images', candidateIds.length),
        width: 640,
        height: 426
      });
      status.textContent = 'Recovering poses from 12 training photos…';
      const {scene} = await recoverScene(
        device,
        matching.photos,
        matching.reconstruction.cameras,
        width,
        height,
        reportPairs
      );
      const trainingIds = scene.cameras.map(camera => camera.imageId);
      if (experiment.value === 'coverage') {
        // Farthest-point sampling of Bonsai's COLMAP camera centers, starting at photo 1.
        const spread = [1, 149, 71, 202, 35, 287, 110, 165, 24, 247, 9].map(String);
        const evaluation = ['2', '148', '72', '201'];
        const coverageImageIds = [...new Set([...trainingIds, ...spread, ...evaluation])];
        const inputs = await loadCOLMAPTrainingInputs(source, {
          imageIds: coverageImageIds.map(Number),
          onPhotoDecoded: beginLoading('Coverage images', coverageImageIds.length),
          width,
          height
        });
        const comparisons = [];
        const budget = selectedBudget;
        for (const [index, selected] of [trainingIds, spread].entries()) {
          const name = index === 0 ? 'Nearby cameras' : 'Distributed cameras';
          status.textContent = `Training COLMAP · ${name}…`;
          const visible = new Set([...selected, ...evaluation]);
          const fit = await fitScene(
            device,
            inputs.reconstruction,
            inputs.photos.filter(photo => visible.has(photo.imageId)),
            selected,
            budget,
            iterations,
            beginTraining()
          );
          comparisons.push({
            name,
            fit,
            cameras: inputs.reconstruction.cameras.filter(camera => visible.has(camera.imageId))
          });
        }
        replaceSourcePhotos(
          new Map(coverageImageIds.map(id => [id, source.getImageURL(Number(id))]))
        );
        results = comparisons;
        trainingSize = [width, height];
        metrics.textContent = comparisons
          .map(
            ({name, fit}) =>
              `${name} · ${evaluation.map(id => `photo ${id}: ${fit.heldOutPSNR[id].toFixed(2)} dB`).join(', ')}`
          )
          .join(' | ');
        await show('2');
        status.textContent = `Bonsai comparison ready. COLMAP coverage comparison at ${budget} splats, ${iterations} updates.`;
        return;
      }
      const [first, second] = scene.cameras.map(
        camera => reference.reconstruction.cameras.find(item => item.imageId === camera.imageId)!
      );
      const relative = alignReferenceCamera(first, second, 1).worldToCamera;
      const baseline = Math.hypot(relative[3], relative[7], relative[11]);
      const heldOut = reference.reconstruction.cameras.find(camera => camera.imageId === '2')!;
      scene.cameras.push(alignReferenceCamera(first, heldOut, baseline));
      const predicted = scene.cameras[1].worldToCamera;
      const cosine =
        (relative.reduce(
          (sum, value, index) => sum + (index % 4 === 3 ? 0 : value * predicted[index]),
          0
        ) -
          1) /
        2;
      const rotation = (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
      const directionCosine =
        (relative[3] * predicted[3] + relative[7] * predicted[7] + relative[11] * predicted[11]) /
        (baseline * Math.hypot(predicted[3], predicted[7], predicted[11]));
      const directionError =
        (Math.acos(Math.max(-1, Math.min(1, directionCosine))) * 180) / Math.PI;
      const comparisonPhotos = reference.photos.filter(
        photo => trainingIds.includes(photo.imageId) || photo.imageId === '2'
      );
      const fits = [];
      const budgets = experiment.value === 'compare' ? [256, 1024] : [selectedBudget];
      for (const budget of budgets) {
        status.textContent = `Training COLMAP with ${budget} splats…`;
        fits.push(
          await fitScene(
            device,
            reference.reconstruction,
            comparisonPhotos,
            trainingIds,
            budget,
            iterations,
            beginTraining()
          )
        );
      }
      const winner = fits.length > 1 && fits[1].heldOutPSNR['2'] > fits[0].heldOutPSNR['2'] ? 1 : 0;
      const budget = budgets[winner];
      status.textContent = `Training GPU SfM with a budget of ${budget} splats…`;
      const estimated = await fitScene(
        device,
        scene,
        comparisonPhotos,
        trainingIds,
        budget,
        iterations,
        beginTraining()
      );
      replaceSourcePhotos(new Map(imageIds.map(id => [String(id), source.getImageURL(id)])));
      results = [
        {name: 'GPU SfM', cameras: scene.cameras, fit: estimated},
        ...fits.map(fit => ({
          name: `COLMAP · ${fit.splats.opacities.length} splats`,
          cameras: reference.reconstruction.cameras.filter(camera =>
            comparisonPhotos.some(photo => photo.imageId === camera.imageId)
          ),
          fit
        }))
      ];
      trainingSize = [width, height];
      metrics.textContent = `Held-out photo 2 · GPU SfM ${estimated.heldOutPSNR['2'].toFixed(2)} dB · ${fits.map(fit => `COLMAP (${fit.splats.opacities.length} splats) ${fit.heldOutPSNR['2'].toFixed(2)} dB`).join(' · ')}. Relative rotation error ${rotation.toFixed(2)}°, translation direction error ${directionError.toFixed(2)}°.`;
      await show('2', 1 + winner);
      status.textContent = `Bonsai comparison ready. Registered and trained on ${trainingIds.length} of 12 photos. ${estimated.splats.opacities.length} fitted splats at ${width} × ${height}, ${iterations} updates.`;
    })
);

/** Resamples an uploaded image and converts its color channels to linear RGB. */
function decodePhoto(bitmap: ImageBitmap, imageId: string, width: number, height: number) {
  const context = new OffscreenCanvas(width, height).getContext('2d')!;
  context.drawImage(bitmap, 0, 0, width, height);
  const bytes = context.getImageData(0, 0, width, height).data;
  const linearPixels = Float32Array.from(bytes, (byte, index) => {
    const value = byte / 255;
    return index % 4 === 3
      ? value
      : value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
  });
  return {imageId, width, height, rgba: linearPixels};
}

document.querySelector('form')!.addEventListener('submit', event => {
  event.preventDefault();
  if (files.length < 2) return;
  const selected = files.slice();
  void run(async () => {
    status.textContent = 'Decoding photos…';
    const device = await getDevice();
    const matching = [];
    const photos = [];
    let aspect = 1;
    const reportDecoded = beginLoading('Uploaded images', selected.length);
    for (const [index, file] of selected.entries()) {
      const bitmap = await createImageBitmap(file);
      try {
        const ratio = bitmap.width / bitmap.height;
        if (index === 0) aspect = ratio;
        if (Math.abs(ratio / aspect - 1) > 0.01)
          throw new Error('Use photos with the same aspect ratio and orientation.');
        const imageId = String(index + 1);
        const matchingWidth = Math.round(640 * Math.min(1, aspect));
        const matchingHeight = Math.round(640 * Math.min(1, 1 / aspect));
        const width = Math.round(Number(resolutionControl.value) * Math.min(1, aspect));
        const height = Math.round(Number(resolutionControl.value) * Math.min(1, 1 / aspect));
        if (Math.min(width, height) < 8)
          throw new Error('Use standard landscape or portrait photos.');
        matching.push(decodePhoto(bitmap, imageId, matchingWidth, matchingHeight));
        photos.push(decodePhoto(bitmap, imageId, width, height));
        reportDecoded(index + 1);
      } finally {
        bitmap.close();
      }
    }
    const {width, height} = photos[0];
    const horizontalFieldOfView = document.querySelector<HTMLInputElement>('#fov')!.valueAsNumber;
    if (!(horizontalFieldOfView >= 15 && horizontalFieldOfView <= 120))
      throw new Error('Enter a horizontal field of view from 15° to 120°.');
    const calibration = matching.map(photo => {
      const focal = photo.width / (2 * Math.tan((horizontalFieldOfView * Math.PI) / 360));
      return {
        imageId: photo.imageId,
        intrinsics: [focal, focal, photo.width / 2, photo.height / 2] as const
      };
    });
    status.textContent = 'Matching photos and recovering camera poses…';
    const {scene, unregisteredImageIds} = await recoverScene(
      device,
      matching,
      calibration,
      width,
      height,
      reportPairs
    );
    status.textContent = 'Training Gaussian splats…';
    const fit = await fitScene(
      device,
      scene,
      photos,
      scene.cameras.map(camera => camera.imageId),
      Number(budgetControl.value),
      Number(iterationControl.value),
      beginTraining()
    );
    replaceSourcePhotos(
      new Map(selected.map((file, index) => [String(index + 1), URL.createObjectURL(file)]))
    );
    results = [{name: 'GPU SfM', cameras: scene.cameras, fit}];
    trainingSize = [width, height];
    metrics.textContent = `${fit.splats.opacities.length} splats trained using the supplied field of view. Reconstruction scale is relative to the seed-camera baseline.`;
    await show();
    status.textContent = `Registered ${scene.cameras.length} of ${selected.length} photos.${unregisteredImageIds.length ? ` Unregistered photos: ${unregisteredImageIds.join(', ')}.` : ''}`;
  });
});
