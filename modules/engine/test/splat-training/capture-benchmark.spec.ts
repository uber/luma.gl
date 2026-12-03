// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {COLMAPSource} from '@loaders.gl/scene/colmap/source';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {trainSplatScene} from '@luma.gl/engine/splat-training';
import {loadCOLMAPTrainingInputs} from '@luma.gl/engine/splat-training/colmap';
import {expect, it} from 'vitest';
import {estimateTrainingPair} from './estimated-capture';

type CaptureOptions = {
  camerasUrl: string;
  imageBaseUrl: string;
  imageIds: number[];
  trainingImageIds: number[];
  width: number;
  height: number;
  iterations: number;
  maxSplats: number;
  seed: number;
  matchingWidth?: number;
  matchingHeight?: number;
};
const configuration = import.meta.env.VITE_SPLAT_CAPTURE;
it.skipIf(!configuration)(
  'measures reconstruction-conditioned training on reserved views',
  async ({annotate}) => {
    const options: CaptureOptions = JSON.parse(configuration);
    const source = await COLMAPSource.open(
      options.camerasUrl,
      {imageBaseUrl: options.imageBaseUrl},
      {load}
    );
    const {photos, reconstruction} = await loadCOLMAPTrainingInputs(source, options);
    const device = await getWebGPUTestDevice('core-max');
    if (!device) throw new Error('WebGPU required');
    const scenes = [{name: 'COLMAP', reconstruction}];
    if (options.matchingWidth && options.matchingHeight)
      scenes.push({
        name: 'two-view SfM',
        reconstruction: await estimateTrainingPair(device, source, reconstruction, {
          ...options,
          matchingWidth: options.matchingWidth,
          matchingHeight: options.matchingHeight
        })
      });
    for (const scene of scenes) {
      const start = performance.now();
      const result = await trainSplatScene(device, scene.reconstruction, photos, {
        ...options,
        trainingImageIds: options.trainingImageIds.map(String),
        profile: true
      });
      const elapsedMilliseconds = performance.now() - start;
      expect(Object.keys(result.heldOutPSNR).sort()).toEqual(
        options.imageIds
          .filter(id => !options.trainingImageIds.includes(id))
          .map(String)
          .sort()
      );
      await annotate(
        JSON.stringify({
          reconstruction: scene.name,
          seed: options.seed,
          imageIds: options.imageIds,
          trainingImageIds: options.trainingImageIds,
          heldOutPSNR: result.heldOutPSNR,
          initialMSE: result.initialMeanSquaredError,
          finalMSE: result.finalMeanSquaredError,
          peakBufferBytes: result.peakBufferBytes,
          peakPairScratchBytes: result.peakPairScratchBytes,
          trainingGpuMilliseconds: result.trainingGpuMilliseconds,
          elapsedMilliseconds
        })
      );
    }
  },
  120000
);
