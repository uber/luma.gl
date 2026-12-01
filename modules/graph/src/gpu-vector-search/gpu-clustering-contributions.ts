// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuVS.

import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {GPUGraphVectorView, type GPUCommandGraph} from '../gpu-core/gpu-command-graph';
import {GPUKMeans, type GPUKMeansProps} from './gpu-k-means';
import {GPUIVFFlatIndex, type GPUIVFFlatSearchProps} from './gpu-ivf-flat-index';
import {createGPUSearchResultViews, type GPUSimilaritySearchResults} from './gpu-similarity-search';

type TrainingOutputs = 'centroids' | 'labels' | 'counts' | 'status';

/** Graph-managed k-means training over a borrowed embedding matrix. */
export type GPUKMeansContributionProps = Omit<GPUKMeansProps, 'id' | TrainingOutputs> & {
  id: string;
};

/** Borrowed training views, retaining their original matrix and cluster count. */
export type GPUKMeansResult = Readonly<
  Required<Pick<GPUKMeansProps, 'centroids' | 'counts' | 'status' | 'dataset' | 'clusterCount'>> & {
    labels: GPUGraphVectorView<'uint32'>;
  }
>;

/** Train once in the enclosing graph and publish the assignments for downstream use. */
export const gpuKMeans = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUKMeansContributionProps
  ): GPUCommandGraphContribution<GPUKMeansResult> {
    const {id, dataset, clusterCount} = props;
    const labels = new GPUGraphVectorView({
      id: id + '-labels',
      name: id + '-labels',
      format: 'uint32',
      length: dataset.rowCount,
      valueLength: dataset.rowCount,
      stride: 1,
      byteStride: 4,
      rowByteLength: 4,
      data: dataset.chunks.map((chunk, index) =>
        createTransientView(graph, id + '-labels-' + index, 'uint32', chunk.rowCount)
      )
    });
    const result = {
      dataset,
      clusterCount,
      labels,
      centroids: createTransientView(
        graph,
        id + '-centroids',
        'float32',
        clusterCount * dataset.dimensions
      ),
      counts: createTransientView(graph, id + '-counts', 'uint32', clusterCount),
      status: createTransientView(graph, id + '-status', 'uint32', 3)
    };
    new GPUKMeans({...props, ...result}).addToGraph(graph);
    return {result, destroy() {}};
  }
} as const satisfies GPUCommandGraphContributor<void, GPUKMeansContributionProps>;

/** Build inverted lists over k-means outputs already added to this graph. */
export type GPUIVFFlatIndexContributionProps = {
  id: string;
  training: GPUKMeansResult;
};

/** Contribute index construction using the published counts and assignments. */
export const gpuIVFFlatIndex = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {id, training}: GPUIVFFlatIndexContributionProps
  ): GPUCommandGraphContribution<GPUIVFFlatIndex> {
    const {dataset, clusterCount, centroids, labels, counts, status} = training;
    const index = new GPUIVFFlatIndex({
      id,
      dataset,
      listCount: clusterCount,
      centroids,
      labels,
      listCounts: counts,
      status,
      listOffsets: createTransientView(graph, id + '-offsets', 'uint32', clusterCount + 1),
      listSourceIds: createTransientView(graph, id + '-source-ids', 'uint32', dataset.rowCount),
      listRowIndices: createTransientView(graph, id + '-row-indices', 'uint32', dataset.rowCount)
    });
    index.addTrainedListsToGraph(graph);
    return {result: index, destroy() {}};
  }
} as const satisfies GPUCommandGraphContributor<void, GPUIVFFlatIndexContributionProps>;

/** Search a borrowed IVF-flat index with optional caller-owned result views. */
export type GPUIVFFlatSearchContributionProps = Omit<
  GPUIVFFlatSearchProps,
  'id' | keyof GPUSimilaritySearchResults
> &
  Partial<GPUSimilaritySearchResults> & {
    id: string;
    index: GPUIVFFlatIndex;
    /** Allocate candidate counts when a candidate-count destination is omitted. */
    includeCandidateCounts?: boolean;
  };

/** Contribute search against the index in the same enclosing graph. */
export const gpuIVFFlatSearch = {
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    {index, ...props}: GPUIVFFlatSearchContributionProps
  ): GPUCommandGraphContribution<GPUSimilaritySearchResults> {
    const result = createGPUSearchResultViews(
      graph,
      props.id,
      props.queries.rowCount,
      props.k,
      props
    );
    index.addSearchToGraph(graph, {...props, ...result});
    return {result, destroy() {}};
  }
} as const satisfies GPUCommandGraphContributor<void, GPUIVFFlatSearchContributionProps>;
