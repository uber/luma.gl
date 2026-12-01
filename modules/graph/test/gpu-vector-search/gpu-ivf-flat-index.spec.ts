import {expect, it} from 'vitest';
// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {
  GPUCommandGraph,
  GPUGraphVectorView,
  type GPUGraphDataView
} from '../../src/gpu-core/gpu-command-graph';
import {
  GPUData,
  GPUVector,
  type FixedSizeList,
  GPURecordBatch,
  GPUTable
} from '@luma.gl/graph/gpu-data';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {importGPUEmbeddingVector} from '../../src/gpu-vector-search/embedding-matrix';
import {
  gpuCrossfilterSelection,
  type GPUCrossfilterSelectionResult
} from '@luma.gl/graph/gpu-crossfilter';
import {
  column,
  GPUDataFrame,
  literal,
  type GPUDataFrameQueryContribution,
  type GPUDataFrameQueryParameters
} from '@luma.gl/graph/gpu-dataframe';
import type {GraphEmbeddingMatrix} from '../../src/gpu-vector-search/types';

import {
  gpuKMeans,
  gpuIVFFlatIndex,
  gpuIVFFlatSearch,
  GPUIVFFlatIndex,
  importGPUIVFFlatIndex,
  type GPUKMeansResult,
  type GPUSimilaritySearchResults
} from '@luma.gl/graph/gpu-vector-search';

const INVALID_SOURCE_ID = 0xffffffff;

it('trains once and publishes IVF-flat search results from shared graph storage', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const graph = new GPUCommandGraph(device);
  const resources: Buffer[] = [];
  try {
    const dataset = makeEmbeddingView(graph, resources, 'dataset', [
      {values: Float32Array.of(0, 0, 1, 0), sourceIds: Uint32Array.of(42, 7)},
      {values: Float32Array.of(10, 10, 11, 10), sourceIds: Uint32Array.of(100, 101)}
    ]);
    const queries = makeEmbeddingView(graph, resources, 'queries', [
      {values: Float32Array.of(0, 0, 10, 10)}
    ]);
    graph.add(gpuKMeans, {id: 'fit', dataset, clusterCount: 2, maxIterations: 3});
    const training = graph.getContribution<GPUKMeansResult>('fit');
    expect(training.labels.data.map(chunk => chunk.length)).toEqual([2, 2]);
    graph.add(gpuIVFFlatIndex, {id: 'index', training});
    const index = graph.getContribution<GPUIVFFlatIndex>('index');
    expect(index.centroids).toBe(training.centroids);
    expect(index.listCounts).toBe(training.counts);
    expect(() => importGPUIVFFlatIndex(graph, index, 'transient-index')).toThrow(/persistent/);
    graph.add(gpuIVFFlatSearch, {
      id: 'search',
      index,
      queries,
      k: 1,
      probeCount: 2,
      includeCandidateCounts: true
    });
    const search = graph.getContribution<GPUSimilaritySearchResults>('search');
    const readback = device.createBuffer({
      byteLength: 24,
      usage: Buffer.COPY_DST | Buffer.MAP_READ
    });
    resources.push(readback);
    const destination = graph.importBuffer(
      {
        id: 'readback',
        byteLength: readback.byteLength,
        usage: readback.usage
      },
      readback
    );
    const sources = [search.outputIds, search.resultCounts, search.candidateCounts!];
    graph.addCopyPass({
      id: 'inspect-indexed-search',
      resources: [
        ...sources.map(buffer => ({buffer, usage: 'copy-source' as const})),
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          for (const [index, source] of sources.entries()) {
            commandEncoder.copyBufferToBuffer({
              sourceBuffer: getBuffer(source),
              sourceOffset: source.byteOffset,
              destinationBuffer: getBuffer(destination),
              destinationOffset: index * 8,
              size: 8
            });
          }
        }
      })
    });
    const compiled = graph.compile();
    try {
      expect(compiled.stats.nodeOrder.some(identifier => identifier.startsWith('fit-'))).toBe(true);
      expect(
        compiled.stats.nodeOrder.some(identifier => identifier.startsWith('index-training-'))
      ).toBe(false);
      const encoder = device.createCommandEncoder();
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
      expect(await readUnsigned(readback, 6)).toEqual([42, 100, 1, 1, 4, 4]);
    } finally {
      compiled.destroy();
    }
  } finally {
    graph.destroy();
    for (const buffer of resources) buffer.destroy();
  }
});

it('GPUIVFFlatIndex builds stable lists and exactly reranks bounded approximate probes', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const graph = new GPUCommandGraph(device, {id: 'luvs-ivf-flat'});
  const resources: Buffer[] = [];
  const dataset = makeEmbeddingView(graph, resources, 'dataset', [
    {
      values: Float32Array.from([0, 0, 1, 0, 0, 1]),
      sourceIds: Uint32Array.from([42, 7, 9])
    },
    {
      values: Float32Array.from([10, 10, 11, 10, 10, 11]),
      sourceIds: Uint32Array.from([100, 101, 102])
    }
  ]);
  const queries = makeEmbeddingView(graph, resources, 'queries', [
    {values: Float32Array.from([0, 0, 10, 10])}
  ]);
  const centroids = makeOutput(graph, resources, 'centroids', 'float32', 4);
  const labels = makeOutput(graph, resources, 'labels', 'uint32', dataset.rowCount);
  const listCounts = makeOutput(graph, resources, 'list-counts', 'uint32', 2);
  const listOffsets = makeOutput(graph, resources, 'list-offsets', 'uint32', 3);
  const listSourceIds = makeOutput(graph, resources, 'list-source-ids', 'uint32', dataset.rowCount);
  const listRowIndices = makeOutput(
    graph,
    resources,
    'list-row-indices',
    'uint32',
    dataset.rowCount
  );
  const status = makeOutput(graph, resources, 'training-status', 'uint32', 3);
  const index = new GPUIVFFlatIndex({
    id: 'ivf-stable',
    dataset,
    listCount: 2,
    centroids: centroids.view,
    labels: labels.view,
    listCounts: listCounts.view,
    listOffsets: listOffsets.view,
    listSourceIds: listSourceIds.view,
    listRowIndices: listRowIndices.view,
    status: status.view,
    maxIterations: 3
  });
  expect(index.isBuildRegistered, 'the constructor does not build or submit index work').toBe(
    false
  );
  index.addBuildToGraph(graph);
  expect(index.isBuildRegistered, 'index construction has an explicit graph lifecycle').toBe(true);

  const approximate = makeSearchOutputs(graph, resources, 'approximate', 2, 2);
  index.addSearchToGraph(graph, {
    id: 'approximate',
    queries,
    ...approximate.views,
    k: 2,
    probeCount: 1,
    tileSize: 2,
    fallback: 'none'
  });

  const firstFilter = makeInput(graph, resources, 'filter-first', Uint32Array.from([0, 0, 1]));
  const secondFilter = makeInput(graph, resources, 'filter-second', Uint32Array.from([1, 0, 0]));
  const filterMask = new GPUGraphVectorView({
    id: 'chunked-filter',
    name: 'chunked-filter',
    format: 'uint32',
    length: dataset.rowCount,
    valueLength: dataset.rowCount,
    stride: 1,
    byteStride: Uint32Array.BYTES_PER_ELEMENT,
    rowByteLength: Uint32Array.BYTES_PER_ELEMENT,
    data: [firstFilter, secondFilter]
  });

  const expanded = makeSearchOutputs(graph, resources, 'expanded', 2, 2);
  index.addSearchToGraph(graph, {
    id: 'expanded',
    queries,
    ...expanded.views,
    k: 2,
    probeCount: 1,
    filterMask,
    tileSize: 2
  });

  const restricted = makeSearchOutputs(graph, resources, 'restricted', 2, 2);
  index.addSearchToGraph(graph, {
    id: 'restricted',
    queries,
    ...restricted.views,
    k: 2,
    probeCount: 1,
    filterMask,
    fallback: 'none',
    tileSize: 2
  });

  const zeroResults = makeSearchOutputs(graph, resources, 'zero-results', 2, 0);
  index.addSearchToGraph(graph, {
    id: 'zero-results',
    queries,
    ...zeroResults.views,
    k: 0,
    probeCount: 1,
    tileSize: 2
  });
  const zeroResultsWithoutCounts = makeSearchOutputs(
    graph,
    resources,
    'zero-results-without-counts',
    2,
    0
  );
  index.addSearchToGraph(graph, {
    id: 'zero-results-without-counts',
    queries,
    outputIds: zeroResultsWithoutCounts.views.outputIds,
    outputScores: zeroResultsWithoutCounts.views.outputScores,
    resultCounts: zeroResultsWithoutCounts.views.resultCounts,
    k: 0
  });

  const compiled = graph.compile();
  try {
    const encoder = device.createCommandEncoder({id: 'ivf-flat-encoder'});
    compiled.encode(encoder, {parameters: undefined});
    device.submit(encoder.finish());

    expect(await readUnsigned(listCounts.buffer, 2), 'both inverted lists are counted').toEqual([
      3, 3
    ]);
    expect(
      await readUnsigned(listOffsets.buffer, 3),
      'exclusive offsets include the trailing total'
    ).toEqual([0, 3, 6]);
    expect(
      await readUnsigned(listSourceIds.buffer, 6),
      'explicit source IDs remain stable in original source order'
    ).toEqual([42, 7, 9, 100, 101, 102]);
    expect(
      await readUnsigned(listRowIndices.buffer, 6),
      'persistent logical row references remain parallel to stable inverted-list source IDs'
    ).toEqual([0, 1, 2, 3, 4, 5]);
    expect(
      await readSearchOutputs(approximate, 2, 2),
      'bounded exact reranking breaks equal-score ties by stable source ID'
    ).toEqual({
      ids: [42, 7, 100, 101],
      scores: [0, 1, 0, 1],
      resultCounts: [2, 2],
      candidateCounts: [3, 3]
    });
    expect(
      await readSearchOutputs(expanded, 2, 2),
      'restrictive chunked LuxFilter masks expand all lists when fewer than K candidates remain'
    ).toEqual({
      ids: [9, 100, 100, 9],
      scores: [1, 200, 0, 181],
      resultCounts: [2, 2],
      candidateCounts: [2, 2]
    });
    expect(
      await readSearchOutputs(restricted, 2, 2),
      'disabling fallback preserves approximate reduced probing and explicit result counts'
    ).toEqual({
      ids: [9, INVALID_SOURCE_ID, 100, INVALID_SOURCE_ID],
      scores: [1, Number.POSITIVE_INFINITY, 0, Number.POSITIVE_INFINITY],
      resultCounts: [1, 1],
      candidateCounts: [1, 1]
    });
    expect(
      await readSearchOutputs(zeroResults, 2, 0),
      'zero K never binds empty result arrays and still reports filtered eligible candidates'
    ).toEqual({ids: [], scores: [], resultCounts: [0, 0], candidateCounts: [3, 3]});
    expect(
      await readUnsigned(zeroResultsWithoutCounts.resultCounts, 2),
      'zero K without candidate counts clears result counts without evaluating source rows'
    ).toEqual([0, 0]);

    const repeatEncoder = device.createCommandEncoder({id: 'ivf-flat-repeat'});
    compiled.encode(repeatEncoder, {parameters: undefined});
    device.submit(repeatEncoder.finish());
    expect(
      await readUnsigned(listSourceIds.buffer, 6),
      'repeated graph encodings deterministically rebuild all stable source IDs'
    ).toEqual([42, 7, 9, 100, 101, 102]);
  } finally {
    compiled.destroy();
    for (const resource of resources) resource.destroy();
  }
});

it('GPUIVFFlatIndex preserves cosine, inner-product, zero-vector, and non-finite semantics', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const graph = new GPUCommandGraph(device, {id: 'luvs-ivf-flat-metrics'});
  const resources: Buffer[] = [];
  const dataset = makeEmbeddingView(graph, resources, 'metric-dataset', [
    {
      values: Float32Array.from([
        0,
        0,
        3e38,
        0,
        0,
        1e20,
        Number.NaN,
        1,
        Number.POSITIVE_INFINITY,
        1,
        1,
        0,
        2,
        2
      ]),
      sourceIds: Uint32Array.from([12, 5, 7, 99, 100, 3, INVALID_SOURCE_ID])
    }
  ]);
  const queries = makeEmbeddingView(graph, resources, 'metric-queries', [
    {values: Float32Array.from([0, 0, 3e38, 0, Number.NaN, 0])}
  ]);
  const metricLabels = makeOutput(graph, resources, 'metric-labels', 'uint32', dataset.rowCount);
  const metricRowIndices = makeOutput(
    graph,
    resources,
    'metric-row-indices',
    'uint32',
    dataset.rowCount
  );
  const index = new GPUIVFFlatIndex({
    id: 'metric-index',
    dataset,
    listCount: 1,
    centroids: makeOutput(graph, resources, 'metric-centroids', 'float32', 2).view,
    labels: metricLabels.view,
    listCounts: makeOutput(graph, resources, 'metric-counts', 'uint32', 1).view,
    listOffsets: makeOutput(graph, resources, 'metric-offsets', 'uint32', 2).view,
    listSourceIds: makeOutput(graph, resources, 'metric-source-ids', 'uint32', dataset.rowCount)
      .view,
    listRowIndices: metricRowIndices.view,
    maxIterations: 2
  });
  const overlappingLabels = graph.createDataView(dataset.chunks[0].values.buffer, {
    format: 'uint32',
    length: dataset.rowCount
  });
  expect(
    () =>
      new GPUIVFFlatIndex({
        id: 'overlapping-index',
        dataset,
        listCount: 1,
        centroids: index.centroids,
        labels: overlappingLabels,
        listCounts: index.listCounts,
        listOffsets: index.listOffsets,
        listSourceIds: index.listSourceIds,
        listRowIndices: index.listRowIndices
      }),
    'writable inverted-list assignments cannot overwrite embedding source rows'
  ).toThrow(/must not overlap source embedding data/);
  index.addToGraph(graph);

  const cosine = makeSearchOutputs(graph, resources, 'cosine', 3, 3);
  index.addSearchToGraph(graph, {
    id: 'cosine',
    queries,
    ...cosine.views,
    k: 3,
    metric: 'cosine',
    tileSize: 2
  });
  const innerProduct = makeSearchOutputs(graph, resources, 'inner-product', 3, 3);
  index.addSearchToGraph(graph, {
    id: 'inner-product',
    queries,
    ...innerProduct.views,
    k: 3,
    metric: 'inner-product',
    tileSize: 2
  });
  const squaredOverflow = makeSearchOutputs(graph, resources, 'squared-overflow', 3, 4);
  index.addSearchToGraph(graph, {
    id: 'squared-overflow',
    queries,
    ...squaredOverflow.views,
    k: 4,
    metric: 'squared-euclidean',
    tileSize: 2
  });

  expect(
    () =>
      index.addSearchToGraph(graph, {
        id: 'aliased-result',
        queries,
        ...cosine.views,
        outputIds: index.listSourceIds,
        k: 1
      }),
    'query results must not overwrite caller-owned inverted-list source IDs'
  ).toThrow(/must not alias source or index buffers/);

  const compiled = graph.compile();
  try {
    const encoder = device.createCommandEncoder({id: 'ivf-flat-metric-encoder'});
    compiled.encode(encoder, {parameters: undefined});
    device.submit(encoder.finish());

    const cosineOutput = await readSearchOutputs(cosine, 3, 3);
    expect(
      (await readUnsigned(metricLabels.buffer, dataset.rowCount)).at(-1),
      'the reserved invalid source ID never enters cluster labels or inverted-list candidate ranges'
    ).toBe(INVALID_SOURCE_ID);
    expect(
      (await readUnsigned(metricRowIndices.buffer, dataset.rowCount)).slice(0, 4),
      'sorted persistent row references exclude non-finite rows and reserved source IDs'
    ).toEqual([0, 1, 2, 5]);
    expect(
      cosineOutput.ids,
      'zero vectors, large equal-direction vectors, and invalid queries preserve deterministic IDs'
    ).toEqual([12, 3, 5, 3, 5, 7, INVALID_SOURCE_ID, INVALID_SOURCE_ID, INVALID_SOURCE_ID]);
    expect(cosineOutput.scores.slice(0, 3), 'zero-vector cosine remains exact').toEqual([1, 0, 0]);
    expect(
      Boolean(
        Math.abs(cosineOutput.scores[3] - 1) < 1e-6 && Math.abs(cosineOutput.scores[4] - 1) < 1e-6
      ),
      'clamped normalized cosine handles near-maximum float32 inputs without overflowing norms'
    ).toBe(true);
    expect(
      cosineOutput.scores.slice(5),
      'invalid cosine results retain their metric-specific negative-infinity sentinel'
    ).toEqual([0, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]);
    expect(cosineOutput.resultCounts, 'non-finite queries have no matches').toEqual([3, 3, 0]);
    expect(cosineOutput.candidateCounts, 'non-finite source rows remain excluded').toEqual([
      4, 4, 0
    ]);

    const innerProductOutput = await readSearchOutputs(innerProduct, 3, 3);
    expect(
      innerProductOutput.ids,
      'inner-product ties use stable IDs and positive overflow sorts before finite products'
    ).toEqual([3, 5, 7, 5, 3, 7, INVALID_SOURCE_ID, INVALID_SOURCE_ID, INVALID_SOURCE_ID]);
    expect(
      innerProductOutput.scores[3],
      'finite Float32 source values retain an overflowing inner-product score'
    ).toBe(Number.POSITIVE_INFINITY);
    expect(innerProductOutput.resultCounts).toEqual([3, 3, 0]);
    expect(innerProductOutput.candidateCounts).toEqual([4, 4, 0]);

    const squaredOverflowOutput = await readSearchOutputs(squaredOverflow, 3, 4);
    expect(
      squaredOverflowOutput.ids,
      'overflowing squared-distance ties still fill top-K in stable source-ID order'
    ).toEqual([
      12,
      3,
      5,
      7,
      5,
      3,
      7,
      12,
      INVALID_SOURCE_ID,
      INVALID_SOURCE_ID,
      INVALID_SOURCE_ID,
      INVALID_SOURCE_ID
    ]);
    expect(
      squaredOverflowOutput.scores.slice(4, 8),
      'all finite source embeddings retain their representable or infinite distance scores'
    ).toEqual([0, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]);
    expect(squaredOverflowOutput.resultCounts).toEqual([4, 4, 0]);
    expect(squaredOverflowOutput.candidateCounts).toEqual([4, 4, 0]);
  } finally {
    compiled.destroy();
    for (const resource of resources) resource.destroy();
  }
});

it('GPUIVFFlatIndex reuses stable IDs while Crossfilter updates search and DataFrame selection', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const resources: Buffer[] = [];
  const buildGraph = new GPUCommandGraph(device, {id: 'luvs-ivf-prebuilt-build'});
  const buildDataset = makeEmbeddingView(buildGraph, resources, 'prebuilt-dataset', [
    {
      values: Float32Array.from([0, 0, 1, 0]),
      sourceIds: Uint32Array.from([42, 7])
    },
    {
      values: Float32Array.from([10, 10, 11, 10]),
      sourceIds: Uint32Array.from([99, 3])
    }
  ]);
  const centroids = makeOutput(buildGraph, resources, 'prebuilt-centroids', 'float32', 4);
  const labels = makeOutput(buildGraph, resources, 'prebuilt-labels', 'uint32', 4);
  const listCounts = makeOutput(buildGraph, resources, 'prebuilt-list-counts', 'uint32', 2);
  const listOffsets = makeOutput(buildGraph, resources, 'prebuilt-list-offsets', 'uint32', 3);
  const listSourceIds = makeOutput(buildGraph, resources, 'prebuilt-list-source-ids', 'uint32', 4);
  const listRowIndices = makeOutput(
    buildGraph,
    resources,
    'prebuilt-list-row-indices',
    'uint32',
    4
  );
  const buildProps = {
    id: 'prebuilt-index',
    dataset: buildDataset,
    listCount: 2,
    centroids: centroids.view,
    labels: labels.view,
    listCounts: listCounts.view,
    listOffsets: listOffsets.view,
    listSourceIds: listSourceIds.view,
    listRowIndices: listRowIndices.view,
    maxIterations: 3
  };

  for (const dimensions of [0, -1, 1.5]) {
    expect(
      () =>
        new GPUIVFFlatIndex({
          ...buildProps,
          dataset: {...buildDataset, dimensions}
        }),
      `direct IVF descriptor rejects ${dimensions} embedding dimensions`
    ).toThrow(/dimensions must be a positive uint32 integer/);
  }
  for (const rowStride of [0, 1]) {
    expect(
      () =>
        new GPUIVFFlatIndex({
          ...buildProps,
          dataset: {
            ...buildDataset,
            chunks: [{...buildDataset.chunks[0], rowStride}, ...buildDataset.chunks.slice(1)]
          }
        }),
      `direct IVF descriptor rejects incomplete stride ${rowStride} without entering tile loops`
    ).toThrow(/row stride must contain every embedding dimension/);
  }
  expect(
    () => new GPUIVFFlatIndex({...buildProps, dataset: {...buildDataset, rowCount: -1}}),
    'negative direct IVF row counts fail synchronously before allocation'
  ).toThrow(/row count must be a non-negative uint32 integer/);

  const buildIndex = new GPUIVFFlatIndex(buildProps);
  buildIndex.addToGraph(buildGraph);
  const compiledBuild = buildGraph.compile();
  try {
    const buildEncoder = device.createCommandEncoder({id: 'luvs-ivf-prebuilt-build-encoder'});
    compiledBuild.encode(buildEncoder, {parameters: undefined});
    device.submit(buildEncoder.finish());
    expect(
      await readUnsigned(listSourceIds.buffer, 4),
      'the build persists explicit stable IDs separately from logical source positions'
    ).toEqual([42, 7, 99, 3]);

    compiledBuild.destroy();
    using searchGraph = new GPUCommandGraph<GPUDataFrameQueryParameters>(device, {
      id: 'luvs-ivf-prebuilt-search'
    });
    const searchQueries = makeEmbeddingView(searchGraph, resources, 'prebuilt-queries', [
      {values: Float32Array.from([0, 0, 10, 10])}
    ]);
    const searchIndex = importGPUIVFFlatIndex(searchGraph, buildIndex);
    expect(searchIndex.dataset.chunks.map(chunk => chunk.rowCount)).toEqual([2, 2]);
    const results = makeSearchOutputs(searchGraph, resources, 'prebuilt-search-results', 2, 2);

    expect(
      () =>
        searchIndex.addSearchToGraph(searchGraph, {
          id: 'invalid-prebuilt-query',
          queries: {
            ...searchQueries,
            chunks: [{...searchQueries.chunks[0], rowStride: 1}]
          },
          ...results.views,
          k: 2
        }),
      'manually constructed query descriptors fail before graph resources or nodes are created'
    ).toThrow(/row stride must contain every embedding dimension/);

    const fields = [{name: 'category', format: 'uint32' as const}];
    const batches = [
      [1, 2],
      [2, 1]
    ].map(values => {
      const buffer = device.createBuffer({data: Uint32Array.from(values), usage: Buffer.STORAGE});
      resources.push(buffer);
      return new GPURecordBatch<{category: 'uint32'}>({
        fields,
        gpuData: {category: new GPUData({buffer, format: 'uint32', length: values.length})}
      });
    });
    using frame = new GPUDataFrame({
      table: new GPUTable<{category: 'uint32'}>({batches}),
      ownership: 'owned'
    });
    const categoryColumn = frame.column('category');
    if (!(categoryColumn instanceof GPUVector)) throw new Error('Expected a varying category');
    const category = searchGraph.importGPUVector('category', categoryColumn);
    searchGraph.add(gpuCrossfilterSelection, {id: 'brush', kind: 'range', input: category});
    const brush = searchGraph.getContribution<GPUCrossfilterSelectionResult>('brush');
    searchGraph.add(frame.filter(column('category').greaterThan(literal(1))), {
      id: 'selected',
      filterMask: brush.mask
    });
    const selected = searchGraph.getContribution<GPUDataFrameQueryContribution>('selected');
    searchGraph.add(gpuIVFFlatSearch, {
      id: 'prebuilt-search',
      index: searchIndex,
      queries: searchQueries,
      k: 2,
      probeCount: 1,
      tileSize: 1,
      filterMask: brush.mask,
      includeCandidateCounts: true
    });
    const search = searchGraph.getContribution<GPUSimilaritySearchResults>('prebuilt-search');
    const {readback} = addUint32Readback(searchGraph, resources, 'selected-neighbors', [
      search.outputIds,
      search.resultCounts,
      search.candidateCounts!,
      ...selected.selectedCounts.data
    ]);
    using compiled = searchGraph.compile();
    expect(compiled.stats.nodeOrder.some(id => id.startsWith('prebuilt-index-training'))).toBe(
      false
    );
    for (const [range, expected] of [
      [undefined, [42, 7, 99, 3, 2, 2, 2, 2, 1, 1]],
      [
        [1, 1],
        [42, 3, 3, 42, 2, 2, 2, 2, 0, 0]
      ],
      [
        [2, 2],
        [7, 99, 99, 7, 2, 2, 2, 2, 1, 1]
      ]
    ] as const) {
      if (range) brush.setRange(range);
      const encoder = device.createCommandEncoder();
      try {
        compiled.encode(encoder, {parameters: {}});
        device.submit(encoder.finish());
        expect(await readUnsigned(readback, 10)).toEqual(expected);
      } finally {
        encoder.destroy();
      }
    }
    compiled.destroy();
    expect(listSourceIds.buffer.destroyed).toBe(false);
    expect(() => brush.clear()).toThrow(/destroyed/);
  } finally {
    compiledBuild.destroy();
    for (const resource of resources) resource.destroy();
  }
});

it('replaces an IVF-flat index and its aligned Crossfilter contributions while the original remains live', async ({
  skip
}) => {
  const testDevice = await getWebGPUTestDevice();
  if (!testDevice) return skip();
  const device = testDevice;

  type SourceChunk = {
    values: readonly number[];
    sourceIds: readonly number[];
    categories: readonly number[];
  };
  const firstChunks: readonly SourceChunk[] = [
    {values: [0, 0, 1, 0], sourceIds: [42, 7], categories: [1, 2]},
    {values: [10, 10, 11, 10], sourceIds: [99, 3], categories: [2, 1]}
  ];
  const replacementChunks: readonly SourceChunk[] = [
    {values: [11, 10], sourceIds: [103], categories: [1]},
    {values: [0, 0, 10, 10, 1, 0], sourceIds: [142, 199, 107], categories: [1, 2, 2]}
  ];
  const fields = [{name: 'category', format: 'uint32' as const}];

  function makeFrame(chunks: readonly SourceChunk[]) {
    const batches = chunks.map(
      ({categories}) =>
        new GPURecordBatch<{category: 'uint32'}>({
          fields,
          gpuData: {
            category: new GPUData({
              buffer: device.createBuffer({
                data: Uint32Array.from(categories),
                usage: Buffer.STORAGE
              }),
              format: 'uint32',
              length: categories.length,
              ownsBuffer: true
            })
          }
        })
    );
    return new GPUDataFrame({table: new GPUTable({batches}), ownership: 'owned'});
  }

  using firstFrame = makeFrame(firstChunks);
  using replacementFrame = makeFrame(replacementChunks);
  const firstIndexBuffers: Buffer[] = [];
  const replacementIndexBuffers: Buffer[] = [];
  const searchBuffers: Buffer[] = [];

  function buildIndex(id: string, resources: Buffer[], chunks: readonly SourceChunk[]) {
    using graph = new GPUCommandGraph(device, {id});
    const dataset = makeEmbeddingView(
      graph,
      resources,
      `${id}-dataset`,
      chunks.map(({values, sourceIds}) => ({
        values: Float32Array.from(values),
        sourceIds: Uint32Array.from(sourceIds)
      }))
    );
    const index = new GPUIVFFlatIndex({
      id,
      dataset,
      listCount: 2,
      centroids: makeOutput(graph, resources, `${id}-centroids`, 'float32', 4).view,
      labels: makeOutput(graph, resources, `${id}-labels`, 'uint32', 4).view,
      listCounts: makeOutput(graph, resources, `${id}-counts`, 'uint32', 2).view,
      listOffsets: makeOutput(graph, resources, `${id}-offsets`, 'uint32', 3).view,
      listSourceIds: makeOutput(graph, resources, `${id}-ids`, 'uint32', 4).view,
      listRowIndices: makeOutput(graph, resources, `${id}-rows`, 'uint32', 4).view,
      maxIterations: 3
    });
    index.addToGraph(graph);
    using compiled = graph.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
    } finally {
      encoder.destroy();
    }
    return index;
  }

  function compileSearch(
    index: GPUIVFFlatIndex,
    frame: GPUDataFrame<{category: 'uint32'}>,
    previousFrame?: GPUDataFrame<{category: 'uint32'}>
  ) {
    using graph = new GPUCommandGraph<GPUDataFrameQueryParameters>(device, {
      id: `${index.id}-search`
    });
    const category = frame.column('category');
    if (!(category instanceof GPUVector)) throw new Error('Expected a varying category');
    const input = graph.importGPUVector('category', category);
    const mask = new GPUGraphVectorView({
      id: 'sliced-mask',
      name: 'sliced-mask',
      format: 'uint32',
      length: input.length,
      valueLength: input.length,
      stride: 1,
      byteStride: Uint32Array.BYTES_PER_ELEMENT,
      rowByteLength: Uint32Array.BYTES_PER_ELEMENT,
      data: input.data.map((chunk, index) => {
        const buffer = graph.createTransientBuffer({
          id: 'mask-chunk-' + index,
          byteLength: (chunk.length + 2) * Uint32Array.BYTES_PER_ELEMENT,
          usage: Buffer.STORAGE
        });
        return graph.createDataView(buffer, {
          format: 'uint32',
          length: chunk.length,
          byteOffset: Uint32Array.BYTES_PER_ELEMENT
        });
      })
    });
    graph.add(gpuCrossfilterSelection, {id: 'brush', kind: 'range', input, mask});
    const brush = graph.getContribution('brush', gpuCrossfilterSelection);
    const query = frame.filter(column('category').greaterThan(literal(0)));
    graph.add(query, {id: 'selected', filterMask: brush.mask});
    const selected = graph.getContribution('selected', query);
    const queries = makeEmbeddingView(graph, searchBuffers, 'queries', [
      {values: Float32Array.of(0, 0, 10, 10)}
    ]);
    const outputs = makeSearchOutputs(graph, searchBuffers, 'results', 2, 2);
    const importedIndex = importGPUIVFFlatIndex(graph, index);
    const searchOptions = {...outputs.views, queries, k: 2, probeCount: 1};
    if (previousFrame) {
      const previousCategory = previousFrame.column('category');
      if (!(previousCategory instanceof GPUVector)) throw new Error('Expected a varying category');
      const previousMaskLayout = graph.importGPUVector('previous-category', previousCategory);
      expect(() =>
        importedIndex.addSearchToGraph(graph, {...searchOptions, filterMask: previousMaskLayout})
      ).toThrow(/filterMask.*chunk/);
    }
    graph.add(gpuIVFFlatSearch, {
      ...searchOptions,
      id: 'neighbors',
      index: importedIndex,
      filterMask: brush.mask
    });
    const neighbors = graph.getContribution('neighbors', gpuIVFFlatSearch);
    expect(neighbors.outputIds).toBe(outputs.views.outputIds);
    expect(neighbors.candidateCounts).toBe(outputs.views.candidateCounts);

    const {readback, wordCount} = addUint32Readback(graph, searchBuffers, 'selected-rows', [
      ...selected.selectedCounts.data,
      ...selected.rowIndices.data
    ]);
    const compiled = graph.compile();
    return {
      [Symbol.dispose]: () => compiled.destroy(),
      async search(range: readonly [number, number]) {
        brush.setRange(range);
        const encoder = device.createCommandEncoder();
        try {
          compiled.encode(encoder, {parameters: {}});
          device.submit(encoder.finish());
        } finally {
          encoder.destroy();
        }
        const selection = await readUnsigned(readback, wordCount);
        const selectedCounts = selection.slice(0, selected.selectedCounts.data.length);
        let rowOffset = selectedCounts.length;
        const selectedRows = selected.rowIndices.data.map((chunk, index) => {
          const rows = selection.slice(rowOffset, rowOffset + selectedCounts[index]);
          rowOffset += chunk.length;
          return rows;
        });
        return {
          ids: await readUnsigned(outputs.outputIds, 4),
          counts: await readUnsigned(outputs.resultCounts, 2),
          selectedCounts,
          selectedRows
        };
      }
    };
  }

  try {
    const first = buildIndex('first', firstIndexBuffers, firstChunks);
    {
      using firstSearch = compileSearch(first, firstFrame);
      expect(await firstSearch.search([1, 1])).toEqual({
        ids: [42, 3, 3, 42],
        counts: [2, 2],
        selectedCounts: [1, 1],
        selectedRows: [[0], [3]]
      });

      const replacement = buildIndex('replacement', replacementIndexBuffers, replacementChunks);
      using replacementSearch = compileSearch(replacement, replacementFrame, firstFrame);
      expect(await replacementSearch.search([1, 1])).toEqual({
        ids: [142, 103, 103, 142],
        counts: [2, 2],
        selectedCounts: [1, 1],
        selectedRows: [[0], [1]]
      });
      expect(await firstSearch.search([2, 2])).toEqual({
        ids: [7, 99, 99, 7],
        counts: [2, 2],
        selectedCounts: [1, 1],
        selectedRows: [[1], [2]]
      });

      firstSearch[Symbol.dispose]();
      expect(firstIndexBuffers.every(buffer => !buffer.destroyed)).toBe(true);
      for (const buffer of firstIndexBuffers) buffer.destroy();
      expect(await replacementSearch.search([1, 2])).toEqual({
        ids: [142, 107, 199, 103],
        counts: [2, 2],
        selectedCounts: [1, 3],
        selectedRows: [[0], [1, 2, 3]]
      });
    }
    expect(replacementIndexBuffers.every(buffer => !buffer.destroyed)).toBe(true);
  } finally {
    for (const buffer of [...firstIndexBuffers, ...replacementIndexBuffers, ...searchBuffers]) {
      buffer.destroy();
    }
  }
});

it('GPUIVFFlatIndex initializes empty datasets and accepts zero-row query batches', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const graph = new GPUCommandGraph(device, {id: 'luvs-ivf-flat-empty'});
  const resources: Buffer[] = [];
  const dataset = makeEmbeddingView(graph, resources, 'empty-dataset', [
    {values: new Float32Array(0)}
  ]);
  const queries = makeEmbeddingView(graph, resources, 'nonempty-query', [
    {values: Float32Array.from([2, 3])}
  ]);
  const emptyQueries = makeEmbeddingView(graph, resources, 'empty-query', []);
  const listCounts = makeOutput(graph, resources, 'empty-counts', 'uint32', 2);
  const listOffsets = makeOutput(graph, resources, 'empty-offsets', 'uint32', 3);
  const status = makeOutput(graph, resources, 'empty-status', 'uint32', 3);
  const index = new GPUIVFFlatIndex({
    id: 'empty-index',
    dataset,
    listCount: 2,
    centroids: makeOutput(graph, resources, 'empty-centroids', 'float32', 4).view,
    labels: makeOutput(graph, resources, 'empty-labels', 'uint32', 0).view,
    listCounts: listCounts.view,
    listOffsets: listOffsets.view,
    listSourceIds: makeOutput(graph, resources, 'empty-source-ids', 'uint32', 0).view,
    listRowIndices: makeOutput(graph, resources, 'empty-row-indices', 'uint32', 0).view,
    status: status.view,
    maxIterations: 2
  });
  index.addToGraph(graph);
  const results = makeSearchOutputs(graph, resources, 'empty-results', 1, 2);
  index.addSearchToGraph(graph, {id: 'empty-results', queries, ...results.views, k: 2});
  const noQueries = makeSearchOutputs(graph, resources, 'no-queries', 0, 2);
  index.addSearchToGraph(graph, {
    id: 'no-queries',
    queries: emptyQueries,
    ...noQueries.views,
    k: 2
  });

  const compiled = graph.compile();
  try {
    const encoder = device.createCommandEncoder({id: 'ivf-flat-empty-encoder'});
    compiled.encode(encoder, {parameters: undefined});
    device.submit(encoder.finish());
    expect(await readUnsigned(listCounts.buffer, 2), 'empty list counts are cleared').toEqual([
      0, 0
    ]);
    expect(await readUnsigned(listOffsets.buffer, 3), 'empty offsets include zero').toEqual([
      0, 0, 0
    ]);
    expect(await readUnsigned(status.buffer, 3), 'empty training starts converged').toEqual([
      0, 0, 1
    ]);
    expect(
      await readSearchOutputs(results, 1, 2),
      'empty candidate populations preserve explicit sentinel scores and zero match counts'
    ).toEqual({
      ids: [INVALID_SOURCE_ID, INVALID_SOURCE_ID],
      scores: [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
      resultCounts: [0],
      candidateCounts: [0]
    });
  } finally {
    compiled.destroy();
    for (const resource of resources) resource.destroy();
  }
});

it('GPUIVFFlatIndex shards query outputs under artificial binding and dispatch limits', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  await withReducedDeviceLimits(
    device,
    {maxStorageBufferBindingSize: 2048, maxComputeWorkgroupsPerDimension: 2},
    async () => {
      const graph = new GPUCommandGraph(device, {id: 'luvs-ivf-bounded-queries'});
      const resources: Buffer[] = [];
      const dataset = makeEmbeddingView(graph, resources, 'bounded-dataset', [
        {values: Float32Array.from([0, 0, 1, 0, 2, 0, 3, 0])}
      ]);
      const queryCount = 257;
      const queries = makeEmbeddingView(graph, resources, 'bounded-queries', [
        {
          values: Float32Array.from({length: queryCount * 2}, (_, index) =>
            index % 2 === 0 ? Math.floor(index / 2) % 4 : 0
          )
        }
      ]);
      const index = new GPUIVFFlatIndex({
        id: 'bounded-index',
        dataset,
        listCount: 1,
        centroids: makeOutput(graph, resources, 'bounded-centroids', 'float32', 2).view,
        labels: makeOutput(graph, resources, 'bounded-labels', 'uint32', 4).view,
        listCounts: makeOutput(graph, resources, 'bounded-counts', 'uint32', 1).view,
        listOffsets: makeOutput(graph, resources, 'bounded-offsets', 'uint32', 2).view,
        listSourceIds: makeOutput(graph, resources, 'bounded-source-ids', 'uint32', 4).view,
        listRowIndices: makeOutput(graph, resources, 'bounded-row-indices', 'uint32', 4).view,
        maxIterations: 2
      });
      index.addToGraph(graph);
      const results = makeSearchOutputs(graph, resources, 'bounded-results', queryCount, 4);
      index.addSearchToGraph(graph, {
        id: 'bounded-results',
        queries,
        ...results.views,
        k: 4
      });

      const compiled = graph.compile();
      try {
        expect(
          Boolean(
            compiled.stats.nodeOrder.filter(identifier =>
              identifier.includes('bounded-results-query-')
            ).length >= 3
          ),
          'query-major results are split across multiple independently bounded graph passes'
        ).toBe(true);
        const encoder = device.createCommandEncoder({id: 'ivf-flat-bounded-query-encoder'});
        compiled.encode(encoder, {parameters: undefined});
        device.submit(encoder.finish());
        const actual = await readSearchOutputs(results, queryCount, 4);
        for (let queryIndex = 0; queryIndex < queryCount; queryIndex++) {
          const queryValue = queryIndex % 4;
          const expected = [0, 1, 2, 3].sort((first, second) => {
            const difference = (first - queryValue) ** 2 - (second - queryValue) ** 2;
            return difference || first - second;
          });
          expect(
            actual.ids.slice(queryIndex * 4, queryIndex * 4 + 4),
            `bounded query ${queryIndex} preserves deterministic exact global order`
          ).toEqual(expected);
        }
        expect(
          Boolean(actual.resultCounts.every(count => count === 4)),
          'all 257 query result counts survive'
        ).toBe(true);
        expect(
          Boolean(actual.candidateCounts.every(count => count === 4)),
          'all 257 query candidate counts survive'
        ).toBe(true);
      } finally {
        compiled.destroy();
        for (const resource of resources) resource.destroy();
      }
    }
  );
});

type EmbeddingFixture = {values: Float32Array; sourceIds?: Uint32Array};

function makeEmbeddingView<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  resources: Buffer[],
  id: string,
  chunks: EmbeddingFixture[]
): GraphEmbeddingMatrix {
  let sourceRowOffset = 0;
  const matrixChunks = chunks.map((chunk, chunkIndex) => {
    const valuesBuffer = graph.device.createBuffer({
      id: `${id}-values-${chunkIndex}`,
      data: chunk.values.length > 0 ? chunk.values : new Float32Array(1),
      usage: Buffer.STORAGE | Buffer.COPY_DST
    });
    resources.push(valuesBuffer);
    const rowCount = chunk.values.length / 2;
    const values = new GPUVector<FixedSizeList<'float32', 2>>({
      type: 'buffer',
      name: `${id}-values-${chunkIndex}`,
      buffer: valuesBuffer,
      format: 'fixed-size-list<float32,2>',
      length: rowCount
    });
    let sourceRowIds: GPUVector<'uint32'> | undefined;
    if (chunk.sourceIds) {
      const sourceIdsBuffer = graph.device.createBuffer({
        id: `${id}-source-ids-${chunkIndex}`,
        data: chunk.sourceIds.length > 0 ? chunk.sourceIds : new Uint32Array(1),
        usage: Buffer.STORAGE | Buffer.COPY_DST
      });
      resources.push(sourceIdsBuffer);
      sourceRowIds = new GPUVector({
        type: 'buffer',
        name: `${id}-source-ids-${chunkIndex}`,
        buffer: sourceIdsBuffer,
        format: 'uint32',
        length: rowCount
      });
    }
    const imported = importGPUEmbeddingVector(graph, values, {
      id: `${id}-values-${chunkIndex}`,
      sourceRowOffset,
      ...(sourceRowIds ? {sourceRowIds} : {})
    });
    sourceRowOffset += rowCount;
    return imported.chunks[0];
  });
  return {dimensions: 2, rowCount: sourceRowOffset, chunks: matrixChunks};
}

function makeInput(
  graph: GPUCommandGraph,
  resources: Buffer[],
  id: string,
  values: Uint32Array
): GPUGraphDataView<'uint32'> {
  const buffer = graph.device.createBuffer({
    id,
    data: values,
    usage: Buffer.STORAGE | Buffer.COPY_DST
  });
  resources.push(buffer);
  const handle = graph.importBuffer(
    {id, byteLength: buffer.byteLength, usage: buffer.usage},
    buffer
  );
  return graph.createDataView(handle, {format: 'uint32', length: values.length});
}

function makeOutput<Parameters, T extends 'uint32' | 'float32'>(
  graph: GPUCommandGraph<Parameters>,
  resources: Buffer[],
  id: string,
  format: T,
  length: number
): {view: GPUGraphDataView<T>; buffer: Buffer} {
  const buffer = graph.device.createBuffer({
    id,
    byteLength: Math.max(length, 1) * Uint32Array.BYTES_PER_ELEMENT,
    usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
  });
  resources.push(buffer);
  const handle = graph.importBuffer(
    {id, byteLength: buffer.byteLength, usage: buffer.usage},
    buffer
  );
  return {view: graph.createDataView(handle, {format, length}), buffer};
}

type IVFSearchFixture = {
  views: {
    outputIds: GPUGraphDataView<'uint32'>;
    outputScores: GPUGraphDataView<'float32'>;
    resultCounts: GPUGraphDataView<'uint32'>;
    candidateCounts: GPUGraphDataView<'uint32'>;
  };
  outputIds: Buffer;
  outputScores: Buffer;
  resultCounts: Buffer;
  candidateCounts: Buffer;
};

function makeSearchOutputs<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  resources: Buffer[],
  id: string,
  queryCount: number,
  k: number
): IVFSearchFixture {
  const outputIds = makeOutput(graph, resources, `${id}-ids`, 'uint32', queryCount * k);
  const outputScores = makeOutput(graph, resources, `${id}-scores`, 'float32', queryCount * k);
  const resultCounts = makeOutput(graph, resources, `${id}-result-counts`, 'uint32', queryCount);
  const candidateCounts = makeOutput(
    graph,
    resources,
    `${id}-candidate-counts`,
    'uint32',
    queryCount
  );
  return {
    views: {
      outputIds: outputIds.view,
      outputScores: outputScores.view,
      resultCounts: resultCounts.view,
      candidateCounts: candidateCounts.view
    },
    outputIds: outputIds.buffer,
    outputScores: outputScores.buffer,
    resultCounts: resultCounts.buffer,
    candidateCounts: candidateCounts.buffer
  };
}

async function readSearchOutputs(fixture: IVFSearchFixture, queryCount: number, k: number) {
  return {
    ids: await readUnsigned(fixture.outputIds, queryCount * k),
    scores: await readFloating(fixture.outputScores, queryCount * k),
    resultCounts: await readUnsigned(fixture.resultCounts, queryCount),
    candidateCounts: await readUnsigned(fixture.candidateCounts, queryCount)
  };
}

function addUint32Readback<Parameters>(
  graph: GPUCommandGraph<Parameters>,
  resources: Buffer[],
  id: string,
  sources: readonly GPUGraphDataView<'uint32'>[]
): {readback: Buffer; wordCount: number} {
  const wordCount = sources.reduce((sum, view) => sum + view.length, 0);
  const readback = graph.device.createBuffer({
    byteLength: wordCount * Uint32Array.BYTES_PER_ELEMENT,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  resources.push(readback);
  const destination = graph.importBuffer(
    {id, byteLength: readback.byteLength, usage: readback.usage},
    readback
  );
  graph.addCopyPass({
    id: `${id}-readback`,
    resources: [
      ...sources.map(buffer => ({buffer, usage: 'copy-source' as const})),
      {buffer: destination, usage: 'copy-destination'}
    ],
    compile: () => ({
      encode: ({commandEncoder, getBuffer}) => {
        let destinationOffset = 0;
        for (const source of sources) {
          const size = source.length * Uint32Array.BYTES_PER_ELEMENT;
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(source),
            sourceOffset: source.byteOffset,
            destinationBuffer: getBuffer(destination),
            destinationOffset,
            size
          });
          destinationOffset += size;
        }
      }
    })
  });
  return {readback, wordCount};
}

async function readUnsigned(buffer: Buffer, length: number): Promise<number[]> {
  const bytes = await buffer.readAsync();
  return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, length));
}

async function readFloating(buffer: Buffer, length: number): Promise<number[]> {
  const bytes = await buffer.readAsync();
  return Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, length));
}

async function withReducedDeviceLimits<Result>(
  device: Device,
  overrides: Partial<
    Pick<Device['limits'], 'maxStorageBufferBindingSize' | 'maxComputeWorkgroupsPerDimension'>
  >,
  callback: () => Promise<Result>
): Promise<Result> {
  const originalDescriptor = Object.getOwnPropertyDescriptor(device, 'limits');
  const originalLimits = device.limits;
  Object.defineProperty(device, 'limits', {
    configurable: true,
    enumerable: originalDescriptor?.enumerable ?? true,
    writable: true,
    value: new Proxy(originalLimits, {
      get(target, property) {
        if (property === 'maxStorageBufferBindingSize' && overrides.maxStorageBufferBindingSize) {
          return overrides.maxStorageBufferBindingSize;
        }
        if (
          property === 'maxComputeWorkgroupsPerDimension' &&
          overrides.maxComputeWorkgroupsPerDimension
        ) {
          return overrides.maxComputeWorkgroupsPerDimension;
        }
        return Reflect.get(target, property, target);
      }
    })
  });
  try {
    return await callback();
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(device, 'limits', originalDescriptor);
    } else {
      Object.defineProperty(device, 'limits', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: originalLimits
      });
    }
  }
}
