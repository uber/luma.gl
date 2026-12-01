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

it('getPipelineDepthStencilFormat falls back to parameters.depthFormat while the attachment is unknown', async () => {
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

it('getPipelineDepthStencilFormat resolves no depth state for a pass without a depth attachment', async () => {
  const device = await getNullTestDevice();
  expect(
    getPipelineDepthStencilFormat(device, {
      parameters: {depthFormat: 'depth24plus', depthWriteEnabled: false},
      depthStencilAttachmentFormat: false
    })
  ).toBe(false);
  expect(
    getPipelineDepthStencilFormat(device, {
      parameters: {depthWriteEnabled: true, depthCompare: 'less-equal'},
      depthStencilAttachmentFormat: false
    })
  ).toBe(false);
  // Without depth parameters the pipeline is the same as one for an unknown attachment.
  expect(
    getPipelineDepthStencilFormat(device, {
      parameters: {depthWriteEnabled: false, cullMode: 'back'},
      depthStencilAttachmentFormat: false
    })
  ).toBeUndefined();
  // Stencil state needs a stencil attachment, as it does with a depth-only format.
  expect(() =>
    getPipelineDepthStencilFormat(device, {
      parameters: {stencilCompare: 'equal'},
      depthStencilAttachmentFormat: false
    })
  ).toThrow('Active stencil state requires a stencil attachment format.');
});
