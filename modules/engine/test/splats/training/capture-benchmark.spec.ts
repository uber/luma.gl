// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {load} from '@loaders.gl/core';
import {COLMAPSource} from '@loaders.gl/scene/colmap/source';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {trainSplatScene} from '@luma.gl/engine/splats/training';
import {loadCOLMAPTrainingInputs} from '@luma.gl/engine/splats/training/colmap';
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
  sphericalHarmonicsDegree?: 0 | 1;
  /** Optional common evaluation ceilings and candidate step counts for adaptive versus fixed fitting. */
  comparison?: {
    maxMilliseconds: number;
    maxBufferBytes: number;
    iterations: number[];
    initialSplats: number;
    interval: number;
    pruneOpacity: number;
    splitGradient: number;
  };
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
    if (options.comparison) {
      const budget = options.comparison;
      // Warm pipelines and compare only completed candidates that fit both common ceilings.
      for (const scene of scenes) {
        for (const adaptive of [false, true]) {
          const adaptation = adaptive
            ? {
                initialSplats: budget.initialSplats,
                interval: budget.interval,
                pruneOpacity: budget.pruneOpacity,
                splitGradient: budget.splitGradient
              }
            : undefined;
          const settings = {
            ...options,
            trainingImageIds: options.trainingImageIds.map(String),
            adaptation,
            profile: false
          };
          await trainSplatScene(device, scene.reconstruction, photos, {...settings, iterations: 1});
          let best:
            | {
                iterations: number;
                elapsedMilliseconds: number;
                peakBufferBytes: number;
                heldOutPSNR: Record<string, number>;
                splats: number;
                split: number;
                pruned: number;
              }
            | undefined;
          for (const iterations of [...budget.iterations].sort((first, second) => first - second)) {
            const started = performance.now();
            const result = await trainSplatScene(device, scene.reconstruction, photos, {
              ...settings,
              iterations
            });
            const elapsedMilliseconds = performance.now() - started;
            if (
              elapsedMilliseconds <= budget.maxMilliseconds &&
              result.peakBufferBytes <= budget.maxBufferBytes
            )
              best = {
                iterations,
                elapsedMilliseconds,
                peakBufferBytes: result.peakBufferBytes,
                heldOutPSNR: result.heldOutPSNR,
                splats: result.splats.opacities.length,
                split: result.splitCount,
                pruned: result.prunedCount
              };
          }
          expect(best).toBeDefined();
          await annotate(
            JSON.stringify({
              reconstruction: scene.name,
              adaptive,
              maxMilliseconds: budget.maxMilliseconds,
              maxBufferBytes: budget.maxBufferBytes,
              ...best
            })
          );
        }
      }
      return;
    }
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
          sphericalHarmonicsDegree: options.sphericalHarmonicsDegree ?? 0,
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
