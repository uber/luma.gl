// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, Texture, type Device, type VertexFormat} from '@luma.gl/core';
import {GPUCommandGraph, type GPUGraphDataView} from '../../src/gpu-core/gpu-command-graph';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {gpuIf} from '../../src/gpu-core/gpu-control-flow-operation';
import {gpuScalarLiteral} from '../../src/gpu-core/gpu-semantic-state-operation';
import {GPUVector} from '@luma.gl/graph/gpu-data';
import {
  gpuVolumeConnectedComponents,
  gpuVolumeMorphology,
  gpuVolumeRegionMeasurements,
  gpuVolumeThreshold,
  type GPUVolumeConnectedComponentsResult,
  type GPUVolumeMorphologyResult,
  type GPUVolumeRegionMeasurementsResult,
  type GPUVolumeThresholdResult
} from '@luma.gl/graph/gpu-volume';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {expect, it, vi} from 'vitest';
import {resolveBufferBindingSource} from '@luma.gl/core/dynamic';
import {compileVolumeLabRegionSelection} from '../../../../examples/experimental/gpu-volume-lab/volume-lab-engine';
import {VolumeLabRenderer} from '../../../../examples/experimental/gpu-volume-lab/volume-lab-renderer';

it('composes named volume operations without losing nodata or submitting between stages', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const grid = {width: 3, height: 1, depth: 2};
  const voxels = new GPUVector({
    type: 'buffer',
    name: 'voxels',
    format: 'sint32',
    length: 6,
    ownsBuffer: true,
    buffer: makeBuffer(device, Int32Array.of(5, -999, 5, 0, 0, 0))
  });
  const validity = new GPUVector({
    type: 'buffer',
    name: 'validity',
    format: 'uint32',
    length: 6,
    ownsBuffer: true,
    buffer: makeBuffer(device, Uint32Array.of(1, 1, 1, 1, 0, 1))
  });
  const cutoff = new GPUVector({
    type: 'buffer',
    name: 'cutoff',
    format: 'float32',
    length: 1,
    ownsBuffer: true,
    buffer: makeBuffer(device, Float32Array.of(8))
  });
  const graph = new GPUGraph();
  graph.addInput('voxels', {type: 'vector', format: 'sint32'});
  graph.addInput('validity', {type: 'vector', format: 'uint32'});
  graph.addInput('cutoff', {type: 'vector', format: 'float32'});
  graph
    .add(gpuVolumeThreshold, {
      ...grid,
      input: {values: 'voxels', validity: 'validity', noDataValue: -999, scale: 2},
      threshold: 'cutoff',
      output: 'seeds',
      outputValidity: 'seedValidity'
    })
    .add(gpuVolumeMorphology, {
      ...grid,
      input: {values: 'seeds', validity: 'seedValidity'},
      mode: 'binary',
      operation: 'dilate',
      radius: 1,
      structuringElement: 'octahedron',
      noDataPolicy: 'ignore',
      output: 'expanded',
      outputValidity: 'expandedValidity'
    })
    .add(gpuVolumeConnectedComponents, {
      ...grid,
      input: {values: 'expanded', validity: 'expandedValidity'},
      connectivity: 6,
      output: 'labels',
      outputValidity: 'labelValidity',
      converged: 'converged'
    })
    .add(gpuVolumeRegionMeasurements, {
      ...grid,
      labels: 'labels',
      labelValidity: 'labelValidity',
      output: {voxelCounts: 'counts', minimumCoordinates: 'minimum', maximumCoordinates: 'maximum'},
      overflow: 'overflow'
    });
  const compiled = graph.compile(device, {
    outputs: {
      counts: {type: 'vector', format: 'uint32'},
      maximum: {type: 'vector', format: 'uint32x3'},
      labelValidity: {type: 'vector', format: 'uint32'},
      converged: {type: 'vector', format: 'uint32'},
      overflow: {type: 'vector', format: 'uint32'}
    }
  });
  const input = {voxels, validity, cutoff};
  const encoder = device.createCommandEncoder();
  const readback = device.createBuffer({
    byteLength: (6 + 18 + 6 + 2) * 4,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  const submit = vi.spyOn(device, 'submit');
  try {
    const execution = compiled.prepare({inputs: input});
    const {counts, maximum, labelValidity, converged, overflow} = execution.outputs;
    const outputs = [counts, maximum, labelValidity, converged, overflow];
    try {
      execution.encode(encoder);
      let destinationOffset = 0;
      for (const vector of outputs) {
        const chunk = vector.data[0];
        const size = chunk.length * (vector.format === 'uint32x3' ? 12 : 4);
        encoder.copyBufferToBuffer({
          sourceBuffer: chunk.buffer instanceof Buffer ? chunk.buffer : chunk.buffer.buffer,
          sourceOffset: chunk.byteOffset,
          destinationBuffer: readback,
          destinationOffset,
          size
        });
        destinationOffset += size;
      }
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      const values = await readUint32(readback, 32);
      expect(values.slice(0, 6)).toEqual([2, 0, 2, 0, 0, 0]);
      expect(values.slice(6, 15)).toEqual([1, 1, 2, 0, 0, 0, 3, 1, 2]);
      expect(values.slice(24, 30)).toEqual([1, 0, 1, 1, 0, 1]);
      expect(values.slice(30)).toEqual([1, 0]);
    } finally {
      execution.destroy();
      for (const vector of outputs) vector.destroy();
    }
  } finally {
    submit.mockRestore();
    encoder.destroy();
    readback.destroy();
    compiled.destroy();
    for (const vector of Object.values(input)) vector.destroy();
  }
});

it.for([
  0, 1
])('preserves all depth workgroups in a GPU-predicated volume pair (%i)', async (enabled, {
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();

  const grid = {width: 1, height: 1, depth: 5};
  const density = new GPUVector({
    type: 'buffer',
    name: 'density',
    format: 'float32',
    length: grid.depth,
    ownsBuffer: true,
    buffer: makeBuffer(device, new Float32Array(grid.depth).fill(2))
  });
  const published = makeBuffer(device, new Uint32Array(grid.depth).fill(7));
  const closed = new GPUVector({
    type: 'buffer',
    name: 'closed',
    format: 'uint32',
    length: grid.depth,
    buffer: published
  });
  try {
    const graph = new GPUGraph();
    graph.addInput('density', {type: 'vector', format: 'float32'});
    graph.compiler.vector('seeds', 'uint32', grid.depth);
    graph.compiler.vector('closed-validity', 'uint32', grid.depth);
    graph.compiler.vector('closed', 'uint32', grid.depth, {external: true});
    const active = graph.compiler.scalar('active', 'uint32');
    graph.add(gpuScalarLiteral, {output: active, value: enabled});
    graph.add(gpuIf, {
      predicate: {id: 'active', source: 'gpu', value: active},
      body: [
        gpuVolumeThreshold.bind({
          ...grid,
          input: {values: 'density'},
          threshold: 1,
          output: 'seeds'
        }),
        gpuVolumeMorphology.bind({
          ...grid,
          input: {values: 'seeds'},
          mode: 'binary',
          operation: 'close',
          borderMode: 'clamp',
          radius: 1,
          output: 'closed',
          outputValidity: 'closed-validity'
        })
      ]
    });
    using compiled = graph.compile(device, {outputs: ['closed']});
    await compiled.run({inputs: {density, closed}});
    expect(await readUint32(published, grid.depth)).toEqual(
      new Array<number>(grid.depth).fill(enabled ? 1 : 7)
    );
  } finally {
    density.destroy();
    closed.destroy();
    published.destroy();
  }
});

it('GPU Volume Algorithms composes segmentation, measurements, and the region-size overlay', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    void 0;
    void 0;
    return;
  }

  const width = 3;
  const height = 3;
  const depth = 2;
  const voxelCount = width * height * depth;
  const graph = new GPUCommandGraph(device, {id: 'gpu-volume-pipeline'});
  const source = makeBuffer(
    device,
    Float32Array.from([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])
  );
  const thresholdMask = makeBuffer(device, voxelCount);
  const dilatedMask = makeBuffer(device, voxelCount);
  const sourceValidity = makeBuffer(device, new Uint32Array(voxelCount).fill(1));
  const labels = makeBuffer(device, voxelCount);
  const labelValidity = makeBuffer(device, voxelCount);
  const converged = makeBuffer(device, 1);
  const iterationCount = makeBuffer(device, 1);
  const voxelCounts = makeBuffer(device, voxelCount);
  const minimumCoordinates = makeBuffer(device, voxelCount * 3);
  const maximumCoordinates = makeBuffer(device, voxelCount * 3);
  const overflow = makeBuffer(device, 1);

  const sourceView = importView(graph, 'source', source, 'float32', voxelCount);
  const thresholdView = importView(graph, 'threshold-mask', thresholdMask, 'uint32', voxelCount);
  const dilatedView = importView(graph, 'dilated-mask', dilatedMask, 'uint32', voxelCount);
  const labelView = importView(graph, 'labels', labels, 'uint32', voxelCount);
  const labelValidityView = importView(
    graph,
    'label-validity',
    labelValidity,
    'uint32',
    voxelCount
  );

  graph.add(gpuVolumeThreshold, {
    id: 'select-seeds',
    width,
    height,
    depth,
    input: {
      id: 'density',
      format: 'float32',
      values: sourceView,
      validity: importView(graph, 'source-validity', sourceValidity, 'uint32', voxelCount)
    },
    output: thresholdView,
    outputValidity: true,
    threshold: 0.5
  });
  const seeds = graph.getContribution<GPUVolumeThresholdResult>('select-seeds');
  expect(seeds.output).toBe(thresholdView);
  expect(seeds.outputValidity?.length).toBe(voxelCount);
  graph.add(gpuVolumeMorphology, {
    id: 'expand-seeds',
    operation: 'dilate',
    mode: 'binary',
    width,
    height,
    depth,
    radius: 1,
    structuringElement: 'octahedron',
    borderMode: 'constant',
    borderValue: 0,
    input: {
      id: 'seed-mask',
      format: 'uint32',
      values: seeds.output,
      validity: seeds.outputValidity
    },
    output: dilatedView
  });
  const expanded = graph.getContribution<GPUVolumeMorphologyResult<'uint32'>>('expand-seeds');
  graph.add(gpuVolumeConnectedComponents, {
    id: 'label-expanded-seeds',
    width,
    height,
    depth,
    input: {
      id: 'expanded-seeds',
      format: 'uint32',
      values: expanded.output,
      validity: expanded.outputValidity
    },
    output: labelView,
    outputValidity: labelValidityView,
    converged: importView(graph, 'converged', converged, 'uint32', 1),
    iterationCount: importView(graph, 'iteration-count', iterationCount, 'uint32', 1),
    connectivity: 6,
    maximumIterations: 8
  });
  const components =
    graph.getContribution<GPUVolumeConnectedComponentsResult>('label-expanded-seeds');
  graph.add(gpuVolumeRegionMeasurements, {
    id: 'measure-expanded-seeds',
    width,
    height,
    depth,
    labels: components.output,
    labelValidity: components.outputValidity,
    output: {
      voxelCounts: importView(graph, 'voxel-counts', voxelCounts, 'uint32', voxelCount),
      minimumCoordinates: importView(
        graph,
        'minimum-coordinates',
        minimumCoordinates,
        'uint32x3',
        voxelCount
      ),
      maximumCoordinates: importView(
        graph,
        'maximum-coordinates',
        maximumCoordinates,
        'uint32x3',
        voxelCount
      )
    },
    overflow: importView(graph, 'overflow', overflow, 'uint32', 1)
  });
  const measurements =
    graph.getContribution<GPUVolumeRegionMeasurementsResult>('measure-expanded-seeds');
  expect(measurements.output.voxelCounts.length).toBe(voxelCount);

  const compiled = graph.compile();
  using regionSelection = compileVolumeLabRegionSelection(device, voxelCounts, voxelCount);
  const renderer = new VolumeLabRenderer(device, {
    dataset: {metadata: {width, height, depth}},
    sourceValues: source,
    sourceValidity,
    thresholdMask,
    componentLabels: labels,
    componentValidity: labelValidity,
    regionSelectionMask: resolveBufferBindingSource(regionSelection.selectionMask.data[0].buffer)
  });
  const target = device.createTexture({
    width: width * 3,
    height,
    format: device.preferredColorFormat,
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const framebuffer = device.createFramebuffer({
    width: target.width,
    height,
    colorAttachments: [target],
    depthStencilAttachment: 'depth24plus'
  });
  const bytesPerRow = 256;
  const readback = device.createBuffer({
    byteLength: bytesPerRow * height,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  try {
    const render = async (minimumRegionVoxels: number, updateAnalysis: boolean) => {
      const encoder = device.createCommandEncoder({id: 'gpu-volume-pipeline'});
      try {
        if (updateAnalysis) compiled.encode(encoder, {parameters: undefined});
        regionSelection.encode(encoder, {minimumRegionVoxels});
        renderer.render(encoder, framebuffer, {
          mode: 'components',
          slices: [2, 2, 0],
          windowCenter: 0.5,
          windowWidth: 1,
          overlayOpacity: 1,
          minimumRegionVoxels
        });
        encoder.copyTextureToBuffer({
          sourceTexture: target,
          destinationBuffer: readback,
          width: target.width,
          height,
          bytesPerRow
        });
        device.submit(encoder.finish());
        return await readback.readAsync();
      } finally {
        encoder.destroy();
      }
    };
    const visible = await render(4, true);
    const mask = resolveBufferBindingSource(regionSelection.selectionMask.data[0].buffer);
    expect(await readUint32(mask, voxelCount)).toEqual(
      Array.from({length: voxelCount}, (_, row) => Number(row === 0 || row === 8))
    );
    const hidden = await render(5, false);
    expect(await readUint32(mask, voxelCount)).toEqual(new Array<number>(voxelCount).fill(0));
    // The first pixel covers the four-voxel component at x=0, y=0, z=0.
    expect(Math.max(...visible.slice(0, 3))).toBeGreaterThan(220);
    expect(Math.max(...hidden.slice(0, 3))).toBeLessThan(90);
    // The background pixel at x=2 does not change with the component cutoff.
    expect(hidden.slice(8, 12)).toEqual(visible.slice(8, 12));
  } finally {
    renderer.destroy();
    framebuffer.destroy();
    target.destroy();
    readback.destroy();
  }

  expect(
    await readUint32(thresholdMask, voxelCount),
    'threshold publishes two canonical seed voxels'
  ).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  expect(
    await readUint32(dilatedMask, voxelCount),
    'octahedral dilation expands each corner through face neighbors'
  ).toEqual([1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1]);
  expect(
    await readUint32(labels, voxelCount),
    'six-connectivity publishes deterministic sparse minimum-root labels'
  ).toEqual([1, 1, 0, 1, 0, 0, 0, 0, 9, 1, 0, 0, 0, 0, 9, 0, 9, 9]);
  expect((await readUint32(converged, 1))[0], 'component rounds converge').toBe(1);
  expect(
    Boolean((await readUint32(iterationCount, 1))[0]! <= 8),
    'component rounds stay within the explicit budget'
  ).toBe(true);

  const counts = await readUint32(voxelCounts, voxelCount);
  expect(counts[0], 'first sparse root owns four voxels').toBe(4);
  expect(counts[8], 'second sparse root owns four voxels').toBe(4);
  expect(
    counts.reduce((sum, count) => sum + count, 0),
    'background and empty sparse slots do not contribute'
  ).toBe(8);
  const minimums = await readUint32(minimumCoordinates, voxelCount * 3);
  const maximums = await readUint32(maximumCoordinates, voxelCount * 3);
  expect(minimums.slice(0, 3), 'first component minimum is exact').toEqual([0, 0, 0]);
  expect(maximums.slice(0, 3), 'first exclusive maximum is exact').toEqual([2, 2, 2]);
  expect(minimums.slice(8 * 3, 9 * 3), 'second minimum is exact').toEqual([1, 1, 0]);
  expect(maximums.slice(8 * 3, 9 * 3), 'second maximum is exact').toEqual([3, 3, 2]);
  expect((await readUint32(overflow, 1))[0], 'measurement capacity is sufficient').toBe(0);

  compiled.destroy();
  expect(Boolean(source.destroyed), 'compiled graph borrows the source volume').toBe(false);
  for (const buffer of [
    source,
    thresholdMask,
    dilatedMask,
    sourceValidity,
    labels,
    labelValidity,
    converged,
    iterationCount,
    voxelCounts,
    minimumCoordinates,
    maximumCoordinates,
    overflow
  ]) {
    buffer.destroy();
  }
  void 0;
});

function makeBuffer(
  device: Device,
  dataOrLength: Float32Array | Int32Array | Uint32Array | number
): Buffer {
  const usage = Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST;
  return typeof dataOrLength === 'number'
    ? device.createBuffer({byteLength: Math.max(dataOrLength, 1) * 4, usage})
    : device.createBuffer({data: dataOrLength, usage});
}

function importView<Format extends VertexFormat>(
  graph: GPUCommandGraph,
  id: string,
  buffer: Buffer,
  format: Format,
  length: number
): GPUGraphDataView<Format> {
  const handle = graph.importBuffer(
    {id, byteLength: buffer.byteLength, usage: buffer.usage},
    buffer
  );
  return graph.createDataView(handle, {format, length});
}

async function readUint32(buffer: Buffer, length: number): Promise<number[]> {
  const bytes = await buffer.readAsync();
  return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, length));
}
