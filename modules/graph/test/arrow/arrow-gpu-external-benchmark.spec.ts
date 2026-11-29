// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  joinArrowTablesWithGPU,
  sortArrowTableWithGPU,
  type ArrowGPUExternalSample
} from '@luma.gl/graph/arrow';
import * as arrow from 'apache-arrow';
import {expect, test} from 'vitest';

test.each([1, 8, 32])('measures external GPU analytics with %s input batches', async batchCount => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const rows = 512;
  const source = arrow.tableFromArrays({
    id: Uint32Array.from({length: rows}, (_, index) => index),
    key: Uint32Array.from({length: rows}, (_, index) => (rows - 1 - index) % 256)
  });
  const size = rows / batchCount;
  const table = new arrow.Table(
    source.schema,
    Array.from(
      {length: batchCount},
      (_, index) => source.slice(index * size, (index + 1) * size).batches[0]
    )
  );
  for (const operation of ['sort', 'join'] as const) {
    const run = async () => {
      let peakBufferBytes = 0;
      let submissions = 0;
      let resultRows = 0;
      const onSample = ({bufferBytes}: ArrowGPUExternalSample) => {
        peakBufferBytes = Math.max(peakBufferBytes, bufferBytes);
        submissions++;
      };
      const start = performance.now();
      if (operation === 'sort') {
        for await (const chunk of sortArrowTableWithGPU(device, table, {
          keys: [{column: 'key'}],
          runRows: 128,
          outputRows: 128,
          onSample
        }))
          resultRows += chunk.numRows;
      } else {
        for await (const chunk of joinArrowTablesWithGPU(device, table, table, {
          keys: [{left: 'key', right: 'key'}],
          partitions: 8,
          tileRows: 64,
          pairCapacity: 4096,
          onSample
        }))
          resultRows += chunk.left.length;
      }
      const wallMilliseconds = performance.now() - start;
      expect(resultRows).toBe(operation === 'sort' ? rows : rows * 2);
      expect(peakBufferBytes).toBeGreaterThan(0);
      return {resultRows, submissions, peakBufferBytes, wallMilliseconds};
    };
    await run();
    const measurements = [];
    for (let sample = 0; sample < 3; sample++) measurements.push(await run());
    const median = measurements.sort(
      (left, right) => left.wallMilliseconds - right.wallMilliseconds
    )[1];
    console.log(
      JSON.stringify({
        operation,
        batchCount,
        rowsPerInput: rows,
        ...median,
        resultRowsPerSecond: median.resultRows / (median.wallMilliseconds / 1000)
      })
    );
  }
}, 120_000);
