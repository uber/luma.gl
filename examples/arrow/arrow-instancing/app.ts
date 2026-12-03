// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {AnimationProps} from '@luma.gl/engine/api';
import {ArrowInstancingDataSourceController} from './arrow-instancing-data-source';

/** Rendering-only entrypoint; data generation and controls live in the data-source controller. */
export default class AppAnimationLoopTemplate extends ArrowInstancingDataSourceController {
  override onRender(animationProps: AnimationProps): void {
    super.onRender(animationProps);
  }
}
