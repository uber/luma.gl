// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {getSpatialOperationNodes} from '../utils/gpu-spatial-operation';

export type GPUPointCloudRadiusFilterProps = {
  id?: string;
  positions: GPUGraphDataView<'float32x3'>;
  radius: number;
  /** Minimum other points within the inclusive radius. Default 1. */
  minimumNeighbors?: number;
  /** Optional nonzero validity flags; also excludes invalid rows from neighbor searches. */
  validity?: GPUGraphDataView<'uint32'>;
  counts: GPUGraphDataView<'uint32'>;
  mask: GPUGraphDataView<'uint32'>;
};

/** Exact all-pairs radius counts and outlier mask for bounded clouds. O(N²); no hidden truncation. */
export class GPUPointCloudRadiusFilter {
  readonly id: string;
  /** @deprecated Use `graph.add(gpuPointCloudRadiusFilter, props)` or `gpuPointCloudRadiusFilter.commands(props)`. */
  constructor(readonly props: GPUPointCloudRadiusFilterProps) {
    this.id = props.id ?? 'gpu-pointcloud-radius-filter';
    // Squared distances must have a positive finite float32 threshold.
    assert(
      Math.fround(props.radius) > 0 &&
        Number.isFinite(Math.fround(props.radius * props.radius)) &&
        Math.fround(props.radius * props.radius) > 0
    );
    const minimum = props.minimumNeighbors ?? 1;
    assert(Number.isSafeInteger(minimum) && minimum >= 0 && minimum <= 0xffffffff);
    // Output and validity rows retain original point IDs.
    assert(
      props.counts.length === props.positions.length && props.mask.length === props.positions.length
    );
    assert(!props.validity || props.validity.length === props.positions.length);
  }
  getCommandNodes<Parameters>(graph: GPUCommandGraph<Parameters>) {
    const {positions, validity, counts, mask} = this.props;
    return getSpatialOperationNodes(graph, {
      id: this.id,
      length: positions.length,
      inputs: {positions, ...(validity ? {validity} : {})},
      outputs: {counts, mask},
      body: `let position = readPositions(index);
var count = 0u;
let valid = all(abs(position) <= vec3f(3.402823e38)) ${validity ? '&& readValidity(index) != 0u' : ''};
if (valid) {
  for (var neighbor = 0u; neighbor < ${positions.length}u; neighbor++) {
    if (neighbor == index) { continue; }
    ${validity ? 'if (readValidity(neighbor) == 0u) { continue; }' : ''}
    let delta = readPositions(neighbor) - position;
    if (dot(delta, delta) <= ${Math.fround(this.props.radius * this.props.radius)}) { count++; }
  }
}
writeCounts(index, count);
writeMask(index, select(0u, 1u, valid && count >= ${this.props.minimumNeighbors ?? 1}u));`
    });
  }
}

/** Named point positions, optional validity, and row-aligned count and selection outputs. */
export type GPUPointCloudRadiusFilterOperationProps = Pick<
  GPUPointCloudRadiusFilterProps,
  'radius' | 'minimumNeighbors'
> & {
  positions: string;
  validity?: string;
  counts: string;
  mask: string;
};

/** Packed point views and optional caller-owned destinations. */
export type GPUPointCloudRadiusFilterContributionProps = Omit<
  GPUPointCloudRadiusFilterProps,
  'id' | 'counts' | 'mask'
> & {
  id: string;
  counts?: GPUGraphDataView<'uint32'>;
  mask?: GPUGraphDataView<'uint32'>;
};

/** Neighbor counts and selection flags in input row order. */
export type GPUPointCloudRadiusFilterResult = {
  readonly counts: GPUGraphDataView<'uint32'>;
  readonly mask: GPUGraphDataView<'uint32'>;
};

/** Count neighbors and select points in one packed cloud while preserving source row order. */
export const gpuPointCloudRadiusFilter = {
  type: 'point-cloud-radius-filter',
  [gpuGraphOperationConfiguration]({
    positions,
    validity,
    counts,
    mask,
    radius,
    minimumNeighbors
  }: GPUPointCloudRadiusFilterOperationProps) {
    const id = mask + '-point-cloud-radius-filter';
    const inputs = validity === undefined ? [positions] : [positions, validity];
    const outputs = [counts, mask];
    // The two outputs must be distinct from each other and from the inputs.
    assert(new Set([...inputs, ...outputs]).size === inputs.length + outputs.length);
    return gpuCommand[gpuGraphOperationConfiguration]({
      id,
      ports: {positions, counts, mask, ...(validity === undefined ? {} : {validity})},
      contract: {
        values: [
          ...inputs.map(value => ({value, access: 'read' as const})),
          ...outputs.map(value => ({value, access: 'write' as const, shape: {like: positions}}))
        ],
        outputs: ({getValue}) => {
          const points = getValue(positions);
          assert(points.type === 'vector' && points.format === 'float32x3');
          if (validity !== undefined) {
            const flags = getValue(validity);
            assert(flags.type === 'vector' && flags.format === 'uint32');
          }
          const descriptor = {type: 'vector', format: 'uint32'} as const;
          return {[counts]: descriptor, [mask]: descriptor};
        }
      },
      createNodes: ({resolveVector}) => {
        const points = resolveVector<'float32x3'>('positions');
        const flags = validity === undefined ? undefined : resolveVector<'uint32'>('validity');
        // Neighbor searches require one packed cloud. An optional mask covers the same rows.
        assert(
          points.data.length <= 1 &&
            (!flags || (flags.data.length <= 1 && flags.length === points.length))
        );
        if (!points.data.length) return [];
        return bindRadiusFilterCommands({
          id,
          positions: points.data[0],
          counts: resolveVector<'uint32'>('counts').data[0],
          mask: resolveVector<'uint32'>('mask').data[0],
          validity: flags?.data[0],
          radius,
          minimumNeighbors
        });
      }
    });
  },
  commands: bindRadiusFilterCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUPointCloudRadiusFilterContributionProps
  ): GPUCommandGraphContribution<GPUPointCloudRadiusFilterResult> {
    const {id, positions} = props;
    const counts =
      props.counts ?? createTransientView(graph, `${id}-counts`, 'uint32', positions.length);
    const mask = props.mask ?? createTransientView(graph, `${id}-mask`, 'uint32', positions.length);
    graph.add(bindRadiusFilterCommands({...props, counts, mask}));
    return {result: {counts, mask}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUPointCloudRadiusFilterContributionProps> & {
    commands: typeof bindRadiusFilterCommands;
  };

/** Binds explicit destinations for use inside a nested command producer. */
function bindRadiusFilterCommands(
  props: GPUPointCloudRadiusFilterProps
): Pick<GPUPointCloudRadiusFilter, 'getCommandNodes'> {
  return new GPUPointCloudRadiusFilter(props);
}
