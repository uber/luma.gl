// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core';
import type {GPUCommandGraph, GraphDataView} from '../gpu-core/gpu-command-graph';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import type {GPUGraphOperation} from '../gpu-core/gpu-operation-definition';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {validateChunkViews} from '../gpu-core/gpu-chunk-utils';
import {getSpatialOperationNodes} from '../utils/gpu-spatial-operation';

export type GPUPointCloudVoxelDownsampleProps = {
  id?: string;
  positions: GraphDataView<'float32x3'>;
  /** Optional row-aligned selection. Only rows with nonzero flags contribute. */
  mask?: GraphDataView<'uint32'>;
  origin: readonly [number, number, number];
  voxelSize: number;
  gridSize: readonly [number, number, number];
  /** One source row ID per voxel, or 0xffffffff for an empty voxel. */
  representatives: GraphDataView<'uint32'>;
  /** One population count per voxel. */
  counts: GraphDataView<'uint32'>;
  /** Representative positions in voxel order. Empty voxels contain zero; use counts as validity. */
  output: GraphDataView<'float32x3'>;
};

/** Deterministic minimum-source-ID voxel sampling, O(points + voxels), with explicit bounded grid. */
export class GPUPointCloudVoxelDownsample {
  readonly id: string;
  constructor(readonly props: GPUPointCloudVoxelDownsampleProps) {
    this.id = props.id ?? 'gpu-pointcloud-voxel-downsample';
    const cells = getVoxelCount(props.gridSize);
    // Selection and position views use the same original row indices.
    assert(!props.mask || props.mask.length === props.positions.length);
    assert(
      props.counts.length === cells &&
        props.representatives.length === cells &&
        props.output.length === cells
    );
    // Grid arithmetic uses finite float32 coordinates and a positive representable cell size.
    assert(Number.isFinite(Math.fround(props.voxelSize)) && Math.fround(props.voxelSize) > 0);
    assert(props.origin.every(value => Number.isFinite(Math.fround(value))));
    assert(props.positions.length < 0xffffffff);
  }
  getCommandNodes<Parameters>(graph: GPUCommandGraph<Parameters>) {
    const {positions, mask, representatives, counts, output, gridSize, origin, voxelSize} =
      this.props;
    const inputs = {positions, ...(mask ? {mask} : {})};
    validateChunkViews(graph, Object.values(inputs), [representatives, counts, output]);
    const dimensions = gridSize.map(size => `${size}u`).join(', ');
    const nodes = getSpatialOperationNodes(graph, {
      id: `${this.id}-clear`,
      length: counts.length,
      inputs: {},
      outputs: {representatives, counts},
      atomicOutputs: true,
      body: 'writeRepresentatives(index, 0xffffffffu); writeCounts(index, 0u);'
    });
    nodes.push(
      ...getSpatialOperationNodes(graph, {
        id: `${this.id}-select`,
        length: positions.length,
        inputs,
        outputs: {representatives, counts},
        atomicOutputs: true,
        body: `${mask ? 'if (readMask(index) == 0u) { return; }' : ''}
let coordinate = (readPositions(index) - vec3f(${origin.map(value => Math.fround(value)).join(', ')})) / ${Math.fround(voxelSize)};
if (!all(coordinate >= vec3f(0.0)) || !all(coordinate < vec3f(vec3u(${dimensions})))) { return; }
let cell = vec3u(floor(coordinate));
let voxel = (cell.z * ${gridSize[1]}u + cell.y) * ${gridSize[0]}u + cell.x;
minRepresentatives(voxel, index); addCounts(voxel, 1u);`
      })
    );
    nodes.push(
      ...getSpatialOperationNodes(graph, {
        id: `${this.id}-gather`,
        length: output.length,
        inputs: positions.length ? {positions, representatives} : {},
        outputs: {output},
        body: positions.length
          ? `let representative = readRepresentatives(index);
var position = vec3f(0.0);
if (representative < ${positions.length}u) { position = readPositions(representative); }
writeOutput(index, position);`
          : 'writeOutput(index, vec3f(0.0));'
      })
    );
    return nodes;
  }
}

/** Packed named positions and selection, with results sized from the voxel grid. */
export type GPUPointCloudVoxelDownsampleOperationProps = Omit<
  GPUPointCloudVoxelDownsampleProps,
  'positions' | 'mask' | 'representatives' | 'counts' | 'output'
> & {
  positions: string;
  /** Optional uint32 mask that preserves source row order. */
  mask?: string;
  representatives: string;
  counts: string;
  output: string;
};

/** Choose one representative per voxel from the selected original source rows. */
export const gpuPointCloudVoxelDownsample = {
  type: 'point-cloud-voxel-downsample',
  bind({
    id,
    positions,
    mask,
    representatives,
    counts,
    output,
    origin,
    gridSize,
    voxelSize
  }: GPUPointCloudVoxelDownsampleOperationProps) {
    const inputs = mask === undefined ? [positions] : [positions, mask];
    const outputs = [representatives, counts, output];
    // Selection and voxel writes use distinct graph values.
    assert(new Set([...inputs, ...outputs]).size === inputs.length + outputs.length);
    const identifier = id ?? output + '-voxel-downsample';
    const dimensions = [...gridSize] as const;
    const gridOrigin = [...origin] as const;
    const length = getVoxelCount(dimensions);
    return gpuCommand.bind({
      id: identifier,
      ports: {positions, representatives, counts, output, ...(mask === undefined ? {} : {mask})},
      contract: {
        values: [
          ...inputs.map(value => ({value, access: 'read' as const})),
          ...outputs.map(value => ({
            value,
            access: 'write' as const,
            shape: {length, chunkLengths: [length]}
          }))
        ],
        outputs: ({getValue}) => {
          const points = getValue(positions);
          assert(points.type === 'vector' && points.format === 'float32x3');
          if (mask !== undefined) {
            const selection = getValue(mask);
            assert(selection.type === 'vector' && selection.format === 'uint32');
          }
          return {
            [representatives]: {type: 'vector', format: 'uint32'},
            [counts]: {type: 'vector', format: 'uint32'},
            [output]: {type: 'vector', format: 'float32x3'}
          };
        }
      },
      createNodes: ({graph, resolveVector}) => {
        const points = resolveVector<'float32x3'>('positions');
        const selection = mask === undefined ? undefined : resolveVector<'uint32'>('mask');
        // Voxel indexing uses one packed cloud and one flag per original row.
        assert(
          points.data.length <= 1 &&
            (!selection || (selection.data.length <= 1 && selection.length === points.length))
        );
        return new GPUPointCloudVoxelDownsample({
          id: identifier,
          positions:
            points.data[0] ?? createTransientView(graph, identifier + '-empty', 'float32x3', 0),
          mask: selection?.data[0],
          representatives: resolveVector<'uint32'>('representatives').data[0],
          counts: resolveVector<'uint32'>('counts').data[0],
          output: resolveVector<'float32x3'>('output').data[0],
          gridSize: dimensions,
          origin: gridOrigin,
          voxelSize
        });
      }
    });
  }
} as const satisfies GPUGraphOperation;

function getVoxelCount(gridSize: readonly [number, number, number]): number {
  // Fixed grid capacities must fit uint32 and match all output views.
  assert(gridSize.every(size => Number.isSafeInteger(size) && size > 0));
  const count = gridSize.reduce((product, size) => product * size, 1);
  assert(Number.isSafeInteger(count) && count < 0xffffffff);
  return count;
}
