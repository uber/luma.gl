// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, test} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {runAndEncode} from '../../../../examples/v10/gpu-simple-graph/src/run-and-encode';

test('getting started: reuse a graph and copy its second result in the caller encoder', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  expect(await runAndEncode(device)).toEqual({first: [3, 5, 7], second: [4, 7, 10]});
});
