// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {CanvasContext, Device} from '@luma.gl/core/api';
import {Timeline} from '../animation/timeline';
import type {AnimationLoop} from './animation-loop';

/** Properties passed to every render frame  */
export type AnimationProps = {
  animationLoop: AnimationLoop;
  device: Device;
  canvasContext: CanvasContext;
  canvas: HTMLCanvasElement | OffscreenCanvas;
  width: number;
  height: number;
  aspect: number;

  // Animation props
  time: number;
  startTime: number;
  engineTime: number;
  tick: number;
  tock: number;

  // Initial values
  needsRedraw?: string | false;

  timeline: Timeline | null;

  // Experimental
  /** Experimental v10 work-in-progress frame payload from a custom animation frame provider. */
  animationFrame: unknown | null;
  _mousePosition?: [number, number] | null; // [offsetX, offsetY],

  /** Optional application-provided quality settings for adaptive renderers. */
  mobileQuality?: Readonly<Record<string, boolean | number>>;
};
