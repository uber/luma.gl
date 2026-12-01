// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getNullTestDevice} from '@luma.gl/core/test-utils';
import {getPipelineDepthStencilFormat} from '../../../src/api/adapter/resources/render-pipeline';

it('getPipelineDepthStencilFormat follows the depth attachment over parameters.depthFormat', async () => {
  const device = await getNullTestDevice();
  // A pipeline built for another depth format is incompatible with the pass it draws into.
  expect(
    getPipelineDepthStencilFormat(device, {
      parameters: {depthFormat: 'depth24plus', depthWriteEnabled: true},
      depthStencilAttachmentFormat: 'depth32float'
    })
  ).toBe('depth32float');
});

it('getPipelineDepthStencilFormat falls back to parameters.depthFormat without an attachment', async () => {
  const device = await getNullTestDevice();
  expect(
    getPipelineDepthStencilFormat(device, {
      parameters: {depthFormat: 'depth32float', depthWriteEnabled: true}
    })
  ).toBe('depth32float');
  expect(getPipelineDepthStencilFormat(device, {parameters: {depthFormat: 'depth16unorm'}})).toBe(
    'depth16unorm'
  );
});
