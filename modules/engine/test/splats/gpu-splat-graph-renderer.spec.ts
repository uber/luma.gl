// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it, vi} from 'vitest';
import {Buffer, Texture, type Device} from '@luma.gl/core/api';
import {
  GPUSplatGraphMixedRenderer,
  GPUSplatGraphRenderer,
  evaluateSplatSphericalHarmonics,
  makeGPUSplatData,
  type SplatSource
} from '@luma.gl/engine/splats';
import {getTestDevices, getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {GPUCommandGraph, GPUGraphFrame} from '@luma.gl/graph/gpu-graph';
import {
  gpuCrossfilterSelection,
  type GPUCrossfilterSelectionResult
} from '@luma.gl/graph/gpu-crossfilter';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';

it('GPUSplatGraphRenderer projects, culls, globally sorts, and indirectly draws preserved WebGPU batches', async () => {
  const devices = await getTestDevices(['webgpu']);
  expect(Boolean(devices.length > 0), 'a browser WebGPU adapter is available').toBe(true);

  for (const device of devices) {
    const firstBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.2, 0.9], 0));
    const secondSource = makeBrowserGraphSplatSource([0.6, 0.4], 2);
    secondSource.opacities[1] = 0;
    const secondBatch = makeGPUSplatData(device, secondSource);
    const renderer = new GPUSplatGraphRenderer(device, {
      data: [firstBatch, secondBatch],
      viewportSize: [32, 32],
      alphaCutoff: 0.01,
      clearColor: [0, 0, 0, 0]
    });

    using abandoned = new GPUGraphFrame(device.createCommandEncoder());
    expect(renderer.encode(abandoned)).toBeDefined();
    abandoned.complete();
    expect(renderer.lastEncoding).toBeUndefined();

    using frame = new GPUGraphFrame(device.createCommandEncoder());
    const encoding = renderer.encode(frame);
    expect(
      Boolean(encoding),
      'encodes every projection, global sort, and render node into the caller encoder'
    ).toBe(true);
    expect(
      Boolean(renderer.compiledGraph?.stats.nodeOrder.includes('gaussian-splat-project-batch-0')),
      'projects the first preserved source batch on the GPU'
    ).toBe(true);
    expect(
      Boolean(renderer.compiledGraph?.stats.nodeOrder.includes('gaussian-splat-project-batch-1')),
      'projects the second preserved source batch on the GPU'
    ).toBe(true);
    expect(
      Boolean(renderer.compiledGraph?.stats.nodeOrder.includes('gaussian-splat-indirect-render')),
      'schedules exactly one graph-native indirect render pass'
    ).toBe(true);
    expect(
      renderer.stats.drawCallCount,
      'renders all source batches through one indirect draw'
    ).toBe(1);
    frame.submit();
    frame.complete();

    if (isSoftwareBackedGraphDevice(device)) {
      void 0;
    } else {
      const commandBytes = await renderer.drawCommands.buffer.readAsync();
      const commandWords = new Uint32Array(
        commandBytes.buffer,
        commandBytes.byteOffset,
        commandBytes.byteLength / Uint32Array.BYTES_PER_ELEMENT
      );
      expect(
        Array.from(commandWords),
        'GPU projection publishes three visible quad instances into its indirect command'
      ).toEqual([4, 3, 0, 0]);

      const sortedIndexBytes = await renderer.sortedIndexBuffer!.readAsync();
      const sortedIndices = new Uint32Array(
        sortedIndexBytes.buffer,
        sortedIndexBytes.byteOffset,
        sortedIndexBytes.byteLength / Uint32Array.BYTES_PER_ELEMENT
      );
      expect(
        Array.from(sortedIndices.slice(0, 4)),
        'globally sorts visible rows far-to-near and moves the culled sentinel to the end'
      ).toEqual([1, 2, 0, 3]);
      expect(
        Array.from(sortedIndices.slice(4)),
        'retains inactive reserved row identifiers behind every populated source row'
      ).toEqual([4, 5, 6, 7]);
    }

    expect(
      renderer.encode(device.commandEncoder),
      'does not repeat GPU projection and sorting when the camera remains stationary'
    ).toBe(undefined);
    const previousGraph = renderer.compiledGraph;
    renderer.setProps({radiusScale: 1.5});
    const preparation = renderer.prepare(device.commandEncoder);
    expect(preparation).toBeDefined();
    expect(preparation?.stats.nodes.some(node => node.type === 'render')).toBe(false);
    expect(renderer.prepare(device.commandEncoder)).toBeUndefined();
    const presentation = renderer.encode(device.commandEncoder);
    expect(presentation?.stats.nodes.map(node => node.id)).toEqual([
      'gaussian-splat-indirect-render'
    ]);
    expect(renderer.compiledGraph, 'reuses the compiled graph for property changes').toBe(
      previousGraph
    );
    device.submit();

    const firstPositionBuffer = firstBatch.positions.data[0].buffer;
    renderer.destroy();
    expect(
      Boolean(firstPositionBuffer.destroyed),
      'destroying the renderer preserves borrowed source data'
    ).toBe(false);
    firstBatch.destroy();
    secondBatch.destroy();
  }

  void 0;
});

it('consumes and refreshes a graph-produced selection in splat source row order', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice('core');
  if (!device) return skip();

  const firstBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.2, 0.9], 0));
  const secondBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.6, 0.4, 0.3], 2));
  const renderer = new GPUSplatGraphRenderer(device, {
    data: [firstBatch, secondBatch],
    viewportSize: [32, 32]
  });
  const input = device.createBuffer({
    data: Uint32Array.of(1, 2, 2, 3, 1),
    usage: Buffer.STORAGE
  });
  const maskBuffer = device.createBuffer({byteLength: 280, usage: Buffer.STORAGE});
  using graph = new GPUCommandGraph(device);

  // Borrow two chunks in one allocation, both at nonzero byte offsets.
  const mask = new GPUVector({
    type: 'data',
    name: 'splat-selection',
    data: [
      new GPUData({buffer: maskBuffer, format: 'uint32', length: 2, byteOffset: 8}),
      new GPUData({buffer: maskBuffer, format: 'uint32', length: 3, byteOffset: 268})
    ]
  });
  const categories = new GPUVector({
    type: 'data',
    name: 'categories',
    data: [
      new GPUData({buffer: input, format: 'uint32', length: 2}),
      new GPUData({buffer: input, format: 'uint32', length: 3, byteOffset: 8})
    ]
  });
  try {
    graph.add(gpuCrossfilterSelection, {
      id: 'brush',
      kind: 'range',
      input: graph.importGPUVector('categories', categories),
      mask: graph.importGPUVector('mask', mask)
    });
    const brush = graph.getContribution<GPUCrossfilterSelectionResult>('brush');
    using compiled = graph.compile();

    const checkRows = async (expectedIds: number[], range?: [number, number]): Promise<void> => {
      renderer.setProps({selectionMask: range ? mask : undefined});
      using frame = new GPUGraphFrame(device.createCommandEncoder());
      if (range) {
        brush.setRange(range);
        compiled.encode(frame.commandEncoder, {parameters: undefined});
      }
      expect(renderer.prepare(frame)).toBeDefined();
      frame.submit();
      frame.complete();
      const drawBytes = await renderer.drawCommands.buffer.readAsync();
      expect(new DataView(drawBytes.buffer, drawBytes.byteOffset).getUint32(4, true)).toBe(
        expectedIds.length
      );
      const ids = await renderer.sortedIndexBuffer!.readAsync();
      expect(Array.from(new Uint32Array(ids.buffer, ids.byteOffset, expectedIds.length))).toEqual(
        expectedIds
      );
    };

    expect(renderer.getPreparedDraw()).toBeUndefined();
    await checkRows([1, 2, 3, 4, 0]);
    const submittedDraw = renderer.getPreparedDraw();
    expect(submittedDraw?.bindings.projectedRecords).toBe(renderer.projectedRecordBuffer);
    expect(submittedDraw?.bindings.sortedIds).toBe(renderer.sortedIndexBuffer);
    expect(submittedDraw?.drawCommands).toBe(renderer.drawCommands);
    expect(submittedDraw?.batches).toEqual([firstBatch, secondBatch]);

    const originalGraph = renderer.compiledGraph;
    const lastEncoding = renderer.lastEncoding;
    renderer.setProps({selectionMask: mask});
    using abandoned = new GPUGraphFrame(device.createCommandEncoder());
    brush.setRange([2, 2]);
    compiled.encode(abandoned.commandEncoder, {parameters: undefined});
    expect(renderer.prepare(abandoned)).toBeDefined();
    expect(renderer.getPreparedDraw()).not.toBe(submittedDraw);
    expect(() => renderer.destroy()).toThrow('pending graph frame');
    abandoned.complete();
    expect(renderer.lastEncoding).toBe(lastEncoding);
    expect(renderer.getPreparedDraw()).toBe(submittedDraw);
    const retainedDraw = await renderer.drawCommands.buffer.readAsync();
    expect(new DataView(retainedDraw.buffer, retainedDraw.byteOffset).getUint32(4, true)).toBe(5);

    await checkRows([1, 2], [2, 2]);
    await checkRows([4, 0], [1, 1]);
    await checkRows([], [4, 4]);
    await checkRows([1, 2, 3, 4, 0]);
    expect(renderer.compiledGraph).toBe(originalGraph);

    renderer.destroy();
    expect(maskBuffer.destroyed).toBe(false);
  } finally {
    renderer.destroy();
    firstBatch.destroy();
    secondBatch.destroy();
    categories.destroy();
    mask.destroy();
    input.destroy();
    maskBuffer.destroy();
  }
});

it('GPUSplatGraphRenderer progressively binds borrowed batches without rebuilding its reserved graph', async () => {
  const devices = await getTestDevices(['webgpu']);

  for (const device of devices) {
    const firstBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.2, 0.9], 0));
    const renderer = new GPUSplatGraphRenderer(device, {
      data: firstBatch,
      expectedSplatCount: 6,
      expectedBatchCount: 3,
      viewportSize: [32, 32],
      alphaCutoff: 0.01
    });
    expect(
      Boolean(renderer.encode(device.commandEncoder)),
      'renders the first streamed source batch'
    ).toBe(true);
    device.submit();
    const originalGraph = renderer.compiledGraph;
    expect(renderer.capacity, 'reserves exact stream totals').toEqual({
      splatCount: 6,
      batchCount: 3
    });
    await assertVisibleGraphInstanceCount(device, renderer, 2);

    const secondSource = makeBrowserGraphSplatSource([0.6, 0.4], 2);
    secondSource.colors = new Float32Array([2, 0.5, 0.25, 1, 3, 1, 0.5, 1]);
    secondSource.opacities[1] = 0;
    const secondBatch = makeGPUSplatData(device, secondSource);
    renderer.appendData(secondBatch);
    expect(
      Boolean(renderer.encode(device.commandEncoder)),
      'renders the newly appended Float32 HDR batch'
    ).toBe(true);
    device.submit();
    expect(renderer.compiledGraph, 'reuses the original graph for the second batch').toBe(
      originalGraph
    );
    expect(renderer.props.toneMapping, 'adapts mixed HDR source colors on SDR').toBe('reinhard');
    await assertVisibleGraphInstanceCount(device, renderer, 3);

    const thirdBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.75, 0.3], 4));
    renderer.appendData(thirdBatch);
    expect(
      Boolean(renderer.encode(device.commandEncoder)),
      'renders the final appended Uint8 source batch'
    ).toBe(true);
    device.submit();
    expect(renderer.compiledGraph, 'still uses the graph compiled for batch one').toBe(
      originalGraph
    );
    await assertVisibleGraphInstanceCount(device, renderer, 5);
    if (!isSoftwareBackedGraphDevice(device)) {
      const sortedBytes = await renderer.sortedIndexBuffer!.readAsync();
      const sortedIndices = new Uint32Array(
        sortedBytes.buffer,
        sortedBytes.byteOffset,
        sortedBytes.byteLength / Uint32Array.BYTES_PER_ELEMENT
      );
      expect(
        Array.from(sortedIndices),
        'globally sorts three original mixed-format batches and retains the culled sentinel last'
      ).toEqual([1, 4, 2, 5, 0, 3]);
    }

    const firstSourceBuffer = firstBatch.positions.data[0].buffer;
    const secondSourceBuffer = secondBatch.colors.data[0].buffer;
    renderer.destroy();
    expect(
      Boolean(firstSourceBuffer.destroyed),
      'preserves the original borrowed first source allocation'
    ).toBe(false);
    expect(
      Boolean(secondSourceBuffer.destroyed),
      'preserves the original borrowed HDR color allocation'
    ).toBe(false);
    firstBatch.destroy();
    secondBatch.destroy();
    thirdBatch.destroy();
  }

  void 0;
});

it('GPUSplatGraphRenderer grows unknown stream capacity geometrically', async () => {
  const devices = await getTestDevices(['webgpu']);

  for (const device of devices) {
    const batches = [makeGPUSplatData(device, makeBrowserGraphSplatSource([0.1], 0))];
    const renderer = new GPUSplatGraphRenderer(device, {
      data: batches[0],
      viewportSize: [32, 32]
    });
    renderer.encode(device.commandEncoder);
    device.submit();
    const initialGraph = renderer.compiledGraph;
    expect(renderer.capacity, 'reserves four unknown slots').toEqual({
      splatCount: 4,
      batchCount: 4
    });

    for (let batchIndex = 1; batchIndex < 4; batchIndex++) {
      const batch = makeGPUSplatData(
        device,
        makeBrowserGraphSplatSource([0.1 + batchIndex * 0.1], batchIndex)
      );
      batches.push(batch);
      renderer.appendData(batch);
      renderer.encode(device.commandEncoder);
      device.submit();
      expect(renderer.compiledGraph, 'keeps the graph until its capacity fills').toBe(initialGraph);
    }

    const overflowBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.8], 4));
    batches.push(overflowBatch);
    renderer.appendData(overflowBatch);
    renderer.encode(device.commandEncoder);
    device.submit();
    expect(renderer.compiledGraph, 'rebuilds once when both capacities overflow').not.toBe(
      initialGraph
    );
    expect(renderer.capacity, 'doubles reserved row and slot capacity').toEqual({
      splatCount: 8,
      batchCount: 8
    });

    renderer.destroy();
    for (const batch of batches) {
      batch.destroy();
    }
  }

  void 0;
});

it('evaluates all fourth-band terms against an independent off-axis reference', async () => {
  // Real normalized SH from associated Legendre polynomials at (2, 3, 6) / 7,
  // in order m = -4 through +4 with the Condon–Shortley phase.
  const expectedBasis = [
    -0.0312787539583, -0.0398113542558, 0.4799836649033, -0.5266547135874, -0.0157290463343,
    -0.3511031423916, -0.1999931937097, 0.2034802550851, -0.0310180976753
  ];
  const coefficientCount = 72;
  const firstFourthBandCoefficient = 45;
  const baseColor = [1, 0, 0, 1] as const;
  const source = makeBrowserGraphSplatSource(
    expectedBasis.map(() => 0.5),
    0
  );
  source.colors = Float32Array.from(expectedBasis.flatMap(() => baseColor));
  const coefficients = new Float32Array(expectedBasis.length * coefficientCount);
  source.sphericalHarmonics = coefficients;
  source.sphericalHarmonicsDegree = 4;
  for (const [index, expected] of expectedBasis.entries()) {
    const start = index * coefficientCount;
    coefficients[start + firstFourthBandCoefficient + index * 3] = 1;
    const [red] = evaluateSplatSphericalHarmonics(
      baseColor,
      coefficients.subarray(start, start + coefficientCount),
      [2, 3, 6]
    );
    expect(red - 1, `CPU basis m = ${index - 4}`).toBeCloseTo(expected, 6);
  }

  const device = await getWebGPUTestDevice();
  expect(device).toBeTruthy();
  if (!device || isSoftwareBackedGraphDevice(device)) return;
  const batch = makeGPUSplatData(device, source);
  const renderer = new GPUSplatGraphRenderer(device, {
    data: batch,
    cameraPosition: [-2, -3, -5.5],
    viewportSize: [16, 16]
  });
  try {
    renderer.encode(device.commandEncoder);
    device.submit();
    const bytes = await renderer.projectedRecordBuffer!.readAsync();
    const projectedRecords = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    for (const [index, expected] of expectedBasis.entries()) {
      expect(projectedRecords[index * 12 + 8] - 1, `WGSL basis m = ${index - 4}`).toBeCloseTo(
        expected,
        5
      );
    }
  } finally {
    renderer.destroy();
    batch.destroy();
  }
});

it('GPUSplatGraphRenderer evaluates higher-order spherical harmonics on real WebGPU buffers', async () => {
  const devices = await getTestDevices(['webgpu']);
  expect(Boolean(devices.length > 0), 'a browser WebGPU adapter is available').toBe(true);

  for (const device of devices) {
    if (isSoftwareBackedGraphDevice(device)) {
      void 0;
      continue;
    }

    const source = makeBrowserGraphSplatSource([0.5], 0);
    source.colors = new Float32Array([0.5, 0.25, 0.25, 1]);
    source.sphericalHarmonics = new Float32Array(72);
    source.sphericalHarmonics[2 * 3] = 0.75;
    source.sphericalHarmonics[5 * 3 + 1] = 0.5;
    source.sphericalHarmonics[11 * 3 + 2] = 0.5;
    source.sphericalHarmonics[19 * 3 + 2] = 0.5;
    source.sphericalHarmonicsDegree = 4;
    const batch = makeGPUSplatData(device, source);
    const sourceCoefficientBuffer = batch.sphericalHarmonics!.data[0].buffer;
    const renderer = new GPUSplatGraphRenderer(device, {
      data: batch,
      viewportSize: [16, 16],
      cameraPosition: [-1, 0, 0.5],
      sphericalHarmonicsDegree: 1,
      toneMapping: 'none'
    });
    const textureSize = 16;
    const mixedRenderer = new GPUSplatGraphMixedRenderer(renderer, {
      colorAttachmentFormat: 'rgba8unorm',
      depthStencilAttachmentFormat: 'depth24plus'
    });
    const colorTexture = device.createTexture({
      width: textureSize,
      height: textureSize,
      format: 'rgba8unorm',
      usage: Texture.RENDER_ATTACHMENT | Texture.COPY_SRC
    });
    const framebuffer = device.createFramebuffer({
      width: textureSize,
      height: textureSize,
      colorAttachments: [colorTexture],
      depthStencilAttachment: 'depth24plus'
    });
    const pixelLayout = colorTexture.computeMemoryLayout({
      width: textureSize,
      height: textureSize
    });
    const pixelReadback = device.createBuffer({
      byteLength: pixelLayout.byteLength,
      usage: Buffer.COPY_DST | Buffer.MAP_READ
    });
    const renderDirectionalPixel = async (): Promise<Uint8Array> => {
      mixedRenderer.predraw(device.commandEncoder);
      const renderPass = device.beginRenderPass({
        framebuffer,
        clearColor: [0, 0, 0, 0],
        clearDepth: 1
      });
      mixedRenderer.draw(renderPass);
      renderPass.end();
      device.submit();
      colorTexture.readBuffer({width: textureSize, height: textureSize}, pixelReadback);
      const pixels = await pixelReadback.readAsync(0, pixelLayout.byteLength);
      const pixelOffset = (textureSize / 2) * pixelLayout.bytesPerRow + (textureSize / 2) * 4;
      return pixels.slice(pixelOffset, pixelOffset + 4);
    };

    renderer.encode(device.commandEncoder);
    device.submit();
    const initialGraph = renderer.compiledGraph;
    const firstRecordBytes = await renderer.projectedRecordBuffer!.readAsync();
    const firstRecord = new Float32Array(
      firstRecordBytes.buffer,
      firstRecordBytes.byteOffset,
      firstRecordBytes.byteLength / Float32Array.BYTES_PER_ELEMENT
    );
    const firstRed = firstRecord[8];
    const firstGreen = firstRecord[9];
    expect(
      Boolean(firstRed < 0.2),
      'evaluates negative first-order directional red radiance directly on GPU'
    ).toBe(true);
    const firstPixel = await renderDirectionalPixel();

    renderer.setProps({cameraPosition: [1, 0, 0.5]});
    renderer.encode(device.commandEncoder);
    device.submit();
    const secondRecordBytes = await renderer.projectedRecordBuffer!.readAsync();
    const secondRecord = new Float32Array(
      secondRecordBytes.buffer,
      secondRecordBytes.byteOffset,
      secondRecordBytes.byteLength / Float32Array.BYTES_PER_ELEMENT
    );
    expect(
      Boolean(secondRecord[8] > firstRed + 0.7),
      'reverses the SH basis when the camera crosses the row'
    ).toBe(true);
    expect(
      Boolean(Math.abs(secondRecord[9] - firstGreen) < 0.0001),
      'retains unrelated diffuse color channels'
    ).toBe(true);
    const secondPixel = await renderDirectionalPixel();
    expect(
      Boolean(secondPixel[0] > firstPixel[0] + 120),
      'reverses the actual rendered WebGPU pixel as the camera crosses the degree-one Gaussian'
    ).toBe(true);
    expect(
      Boolean(Math.abs(secondPixel[1] - firstPixel[1]) < 5),
      'leaves unrelated rendered diffuse channels unchanged across degree-one camera movement'
    ).toBe(true);
    expect(renderer.compiledGraph, 'reuses the graph across camera-direction changes').toBe(
      initialGraph
    );
    expect(batch.sphericalHarmonics?.data[0].buffer, 'borrows source SH').toBe(
      sourceCoefficientBuffer
    );
    expect(Array.from(source.colors), 'never rewrites source-owned diffuse radiance').toEqual([
      0.5, 0.25, 0.25, 1
    ]);

    renderer.setProps({cameraPosition: [0, 0, -0.5], sphericalHarmonicsDegree: 2});
    renderer.encode(device.commandEncoder);
    device.submit();
    const secondDegreeBytes = await renderer.projectedRecordBuffer!.readAsync();
    const secondDegreeRecord = new Float32Array(
      secondDegreeBytes.buffer,
      secondDegreeBytes.byteOffset,
      secondDegreeBytes.byteLength / Float32Array.BYTES_PER_ELEMENT
    );
    expect(
      Boolean(secondDegreeRecord[9] > 0.55),
      'evaluates the complete second-order zonal green basis'
    ).toBe(true);
    expect(
      Boolean(Math.abs(secondDegreeRecord[10] - 0.25) < 0.0001),
      'caps third-order blue at degree two'
    ).toBe(true);

    renderer.setProps({sphericalHarmonicsDegree: 3});
    renderer.encode(device.commandEncoder);
    device.submit();
    const thirdDegreeBytes = await renderer.projectedRecordBuffer!.readAsync();
    const thirdDegreeRecord = new Float32Array(
      thirdDegreeBytes.buffer,
      thirdDegreeBytes.byteOffset,
      thirdDegreeBytes.byteLength / Float32Array.BYTES_PER_ELEMENT
    );
    expect(
      Boolean(thirdDegreeRecord[10] > 0.6),
      'evaluates the complete third-order zonal blue basis'
    ).toBe(true);
    renderer.setProps({sphericalHarmonicsDegree: 4});
    renderer.encode(device.commandEncoder);
    device.submit();
    const fourthDegreeBytes = await renderer.projectedRecordBuffer!.readAsync();
    const fourthDegreeRecord = new Float32Array(
      fourthDegreeBytes.buffer,
      fourthDegreeBytes.byteOffset,
      fourthDegreeBytes.byteLength / Float32Array.BYTES_PER_ELEMENT
    );
    expect(fourthDegreeRecord[10] - thirdDegreeRecord[10]).toBeCloseTo(0.4231421877, 5);
    expect(renderer.compiledGraph, 'changes SH degree without recompiling the graph').toBe(
      initialGraph
    );

    renderer.setProps({sphericalHarmonicsDegree: 0});
    renderer.encode(device.commandEncoder);
    device.submit();
    const restoredRecordBytes = await renderer.projectedRecordBuffer!.readAsync();
    const restoredRecord = new Float32Array(
      restoredRecordBytes.buffer,
      restoredRecordBytes.byteOffset,
      restoredRecordBytes.byteLength / Float32Array.BYTES_PER_ELEMENT
    );
    expect(
      Boolean(Math.abs(restoredRecord[8] - 0.5) < 0.0001),
      'restores DC radiance when bands are disabled'
    ).toBe(true);

    pixelReadback.destroy();
    mixedRenderer.destroy();
    renderer.destroy();
    expect(
      Boolean(sourceCoefficientBuffer.destroyed),
      'graph destruction preserves caller-owned SH data'
    ).toBe(false);
    batch.destroy();
    framebuffer.destroy();
    colorTexture.destroy();
  }

  void 0;
});

it('GPUSplatGraphRenderer filters semantic rows before the real GPU global sort and indirect draw', async () => {
  const devices = await getTestDevices(['webgpu']);
  expect(Boolean(devices.length > 0), 'a browser WebGPU adapter is available').toBe(true);

  for (const device of devices) {
    if (isSoftwareBackedGraphDevice(device)) {
      void 0;
      continue;
    }

    const labeledSource = makeBrowserGraphSplatSource([0.8, 0.2], 0);
    labeledSource.semanticIds = new Uint32Array([3, 7]);
    const labeledBatch = makeGPUSplatData(device, labeledSource);
    const unlabeledBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.5], 2));
    const renderer = new GPUSplatGraphRenderer(device, {
      data: [labeledBatch, unlabeledBatch],
      expectedSplatCount: 5,
      expectedBatchCount: 3,
      viewportSize: [16, 16],
      semanticFilter: {include: [7]}
    });

    renderer.encode(device.commandEncoder);
    device.submit();
    const initialGraph = renderer.compiledGraph;
    await assertVisibleGraphInstanceCount(device, renderer, 1);
    let sortedBytes = await renderer.sortedIndexBuffer!.readAsync();
    let sortedIndices = new Uint32Array(
      sortedBytes.buffer,
      sortedBytes.byteOffset,
      sortedBytes.byteLength / Uint32Array.BYTES_PER_ELEMENT
    );
    expect(sortedIndices[0], 'retains only the included source semantic class before sorting').toBe(
      1
    );
    expect(
      Boolean(renderer.graphStats?.nodeOrder.includes('gaussian-splat-features-batch-0')),
      'schedules semantic visibility and SH as a reusable GPU feature node'
    ).toBe(true);

    renderer.setProps({semanticFilter: {exclude: new Set([7]), includeUnlabeled: true}});
    renderer.encode(device.commandEncoder);
    device.submit();
    await assertVisibleGraphInstanceCount(device, renderer, 2);
    sortedBytes = await renderer.sortedIndexBuffer!.readAsync();
    sortedIndices = new Uint32Array(
      sortedBytes.buffer,
      sortedBytes.byteOffset,
      sortedBytes.byteLength / Uint32Array.BYTES_PER_ELEMENT
    );
    expect(
      Array.from(sortedIndices.subarray(0, 2)),
      'retains accepted labeled and unlabeled rows in their original far-to-near order'
    ).toEqual([0, 2]);
    expect(renderer.compiledGraph, 'changes semantic selections without rebuilding').toBe(
      initialGraph
    );

    renderer.setProps({semanticFilter: undefined});
    renderer.encode(device.commandEncoder);
    device.submit();
    await assertVisibleGraphInstanceCount(device, renderer, 3);
    expect(renderer.compiledGraph, 'restores every source row in the original graph').toBe(
      initialGraph
    );

    renderer.destroy();
    labeledBatch.destroy();
    unlabeledBatch.destroy();
  }

  void 0;
});

it('GPUSplatGraphRenderer reuses fixed graph slots across bounded residency frontier replacement', async () => {
  const devices = await getTestDevices(['webgpu']);

  for (const device of devices) {
    const firstBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.9, 0.4], 10));
    const secondBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.7], 30));
    const replacementBatch = makeGPUSplatData(device, makeBrowserGraphSplatSource([0.8, 0.2], 100));
    const renderer = new GPUSplatGraphRenderer(device, {
      data: [firstBatch, secondBatch],
      expectedSplatCount: 4,
      expectedBatchCount: 2,
      viewportSize: [16, 16]
    });
    renderer.encode(device.commandEncoder);
    device.submit();
    const originalGraph = renderer.compiledGraph;
    const originalProjectedBuffer = renderer.projectedRecordBuffer;
    const originalSortedBuffer = renderer.sortedIndexBuffer;

    renderer.setProps({data: replacementBatch});
    expect(renderer.compiledGraph, 'keeps the compiled graph during page swap').toBe(originalGraph);
    renderer.encode(device.commandEncoder);
    device.submit();
    expect(renderer.compiledGraph, 'reuses fixed source slots after page replacement').toBe(
      originalGraph
    );
    expect(renderer.projectedRecordBuffer, 'retains projected allocations').toBe(
      originalProjectedBuffer
    );
    expect(renderer.sortedIndexBuffer, 'retains globally sorted allocations').toBe(
      originalSortedBuffer
    );
    await assertVisibleGraphInstanceCount(device, renderer, 2);
    expect(renderer.batches, 'renders only the caller-selected frontier').toEqual([
      replacementBatch
    ]);
    expect(Boolean(firstBatch.destroyed), 'never destroys the evicted caller-owned page').toBe(
      false
    );
    expect(Boolean(secondBatch.destroyed), 'never destroys another caller-owned evicted page').toBe(
      false
    );

    expect(renderer.getPreparedDraw()).toBeDefined();
    renderer.setProps({data: []});
    expect(
      renderer.getPreparedDraw(),
      'hides stale draws before recording the empty frame'
    ).toBeUndefined();
    const hostPass = device.beginRenderPass({clearColor: false, clearDepth: false});
    const draw = vi.spyOn(hostPass, 'drawIndirect');
    renderer.draw(hostPass);
    expect(draw).not.toHaveBeenCalled();
    hostPass.end();
    expect(renderer.compiledGraph, 'retains the graph across an empty frontier').toBe(
      originalGraph
    );
    const emptyEncoding = renderer.encode(device.commandEncoder);
    expect(emptyEncoding?.stats.nodeCount, 'encodes exactly one empty-frontier clearing pass').toBe(
      1
    );
    expect(
      emptyEncoding?.stats.nodes[0].id,
      'clears previously presented splats when every resident page leaves the frontier'
    ).toBe('gaussian-splat-clear');
    device.submit();
    await assertVisibleGraphInstanceCount(device, renderer, 0);
    expect(
      renderer.encode(device.commandEncoder),
      'does not repeatedly clear a stationary empty residency frontier'
    ).toBe(undefined);
    expect(renderer.projectedRecordBuffer, 'keeps reserved empty rows').toBe(
      originalProjectedBuffer
    );
    expect(renderer.sortedIndexBuffer, 'keeps reserved empty sort slots').toBe(
      originalSortedBuffer
    );

    renderer.setProps({data: secondBatch});
    expect(
      Boolean(renderer.encode(device.commandEncoder)),
      'restores a newly resident source page'
    ).toBe(true);
    device.submit();
    expect(renderer.compiledGraph, 'reuses the same graph after an empty frontier').toBe(
      originalGraph
    );
    await assertVisibleGraphInstanceCount(device, renderer, 1);

    renderer.destroy();
    firstBatch.destroy();
    secondBatch.destroy();
    replacementBatch.destroy();
  }

  void 0;
});

async function assertVisibleGraphInstanceCount(
  device: Device,
  renderer: GPUSplatGraphRenderer,
  expectedCount: number
): Promise<void> {
  if (isSoftwareBackedGraphDevice(device)) {
    return;
  }
  const commandBytes = await renderer.drawCommands.buffer.readAsync();
  const commandWords = new Uint32Array(
    commandBytes.buffer,
    commandBytes.byteOffset,
    commandBytes.byteLength / Uint32Array.BYTES_PER_ELEMENT
  );
  expect(
    commandWords[1],
    `GPU culling publishes ${expectedCount} progressive indirect-draw instances`
  ).toBe(expectedCount);
}

function isSoftwareBackedGraphDevice(device: Device): boolean {
  return (
    device.info.gpu === 'software' || device.info.gpuType === 'cpu' || Boolean(device.info.fallback)
  );
}

function makeBrowserGraphSplatSource(depths: readonly number[], rowIndexBase: number): SplatSource {
  const positions = new Float32Array(depths.length * 3);
  const scales = new Float32Array(depths.length * 3);
  const rotations = new Float32Array(depths.length * 4);
  const colors = new Uint8Array(depths.length * 4);
  const opacities = new Float32Array(depths.length);
  for (const [rowIndex, depth] of depths.entries()) {
    positions[rowIndex * 3 + 2] = depth;
    scales.set([0.2, 0.1, 0.03], rowIndex * 3);
    rotations[rowIndex * 4] = 1;
    colors.set([255, 128, 32, 255], rowIndex * 4);
    opacities[rowIndex] = 1;
  }
  return {positions, scales, rotations, colors, opacities, rowIndexBase};
}
