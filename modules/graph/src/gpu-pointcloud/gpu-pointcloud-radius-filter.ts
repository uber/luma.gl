// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core';
import type {GPUCommandGraph, GraphDataView} from '../gpu-core/gpu-command-graph';
import {GPUCommandOperation} from '../gpu-core/gpu-command-operation';
import type {GPUGraphOperation} from '../gpu-core/gpu-operation-definition';
import {getSpatialOperationNodes} from '../utils/gpu-spatial-operation';

export type GPUPointCloudRadiusFilterProps = {
  id?: string;
  positions: GraphDataView<'float32x3'>;
  radius: number;
  /** Minimum other points within the inclusive radius. Default 1. */
  minimumNeighbors?: number;
  /** Optional nonzero validity flags; also excludes invalid rows from neighbor searches. */
  validity?: GraphDataView<'uint32'>;
  counts: GraphDataView<'uint32'>;
  mask: GraphDataView<'uint32'>;
};

/** Exact all-pairs radius counts and outlier mask for bounded clouds. O(N²); no hidden truncation. */
export class GPUPointCloudRadiusFilter {
  readonly id: string;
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

/** Count neighbors and select points in one packed cloud while preserving source row order. */
export const gpuPointCloudRadiusFilter = {
  type: 'point-cloud-radius-filter',
  bind({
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
    return new GPUCommandOperation({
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
        return new GPUPointCloudRadiusFilter({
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
  }
} as const satisfies GPUGraphOperation;
