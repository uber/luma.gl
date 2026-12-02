// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer} from '@luma.gl/core/api';
import type {
  GPUCommandGraph,
  GPUGraphDataView,
  GPUGraphVectorView
} from '../gpu-core/gpu-command-graph';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {alignGraphVectorViews, getGraphVectorData} from '../gpu-core/graph-vector-view-utils';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {validateChunkViews} from '../gpu-core/gpu-chunk-utils';
import {getSpatialOperationNodes} from '../utils/gpu-spatial-operation';

export type GPUPointCloudVoxelDownsampleProps = {
  id?: string;
  positions: GPUGraphDataView<'float32x3'> | GPUGraphVectorView<'float32x3'>;
  /** Optional row-aligned selection. Only rows with nonzero flags contribute. */
  mask?: GPUGraphDataView<'uint32'> | GPUGraphVectorView<'uint32'>;
  origin: readonly [number, number, number];
  voxelSize: number;
  gridSize: readonly [number, number, number];
  /** One source row ID per voxel, or 0xffffffff for an empty voxel. */
  representatives: GPUGraphDataView<'uint32'>;
  /** One population count per voxel. */
  counts: GPUGraphDataView<'uint32'>;
  /** Representative positions in voxel order. Empty voxels contain zero; use counts as validity. */
  output: GPUGraphDataView<'float32x3'>;
};

/** Deterministic minimum-source-ID voxel sampling, O(points + voxels), with explicit bounded grid. */
export class GPUPointCloudVoxelDownsample {
  readonly id: string;
  /** @deprecated Use `graph.add(gpuPointCloudVoxelDownsample, props)` or `gpuPointCloudVoxelDownsample.commands(props)`. */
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
    const pointChunks = getGraphVectorData(positions).filter(chunk => chunk.length > 0);
    validateChunkViews(graph, mask ? [positions, mask] : [positions], [
      representatives,
      counts,
      output
    ]);
    const spans = mask
      ? alignGraphVectorViews(graph, [positions, mask] as const)
      : pointChunks.map(chunk => [chunk, undefined] as const);
    const dimensions = gridSize.map(size => `${size}u`).join(', ');
    const locateVoxel = `
let coordinate = (readPositions(index) - vec3f(${origin.map(value => Math.fround(value)).join(', ')})) / ${Math.fround(voxelSize)};
if (!all(coordinate >= vec3f(0.0)) || !all(coordinate < vec3f(vec3u(${dimensions})))) { return; }
let cell = vec3u(floor(coordinate));
let voxel = (cell.z * ${gridSize[1]}u + cell.y) * ${gridSize[0]}u + cell.x;`;
    const nodes = getSpatialOperationNodes(graph, {
      id: `${this.id}-clear`,
      length: counts.length,
      inputs: {},
      outputs: {representatives, counts},
      atomicOutputs: true,
      body: 'writeRepresentatives(index, 0xffffffffu); writeCounts(index, 0u);'
    });
    let rowOffset = 0;
    for (const [index, [pointChunk, maskChunk]] of spans.entries()) {
      nodes.push(
        ...getSpatialOperationNodes(graph, {
          id: spans.length === 1 ? `${this.id}-select` : `${this.id}-select-${index}`,
          length: pointChunk.length,
          inputs: {positions: pointChunk, ...(maskChunk ? {mask: maskChunk} : {})},
          outputs: {representatives, counts},
          atomicOutputs: true,
          body: `${maskChunk ? 'if (readMask(index) == 0u) { return; }' : ''}${locateVoxel}
minRepresentatives(voxel, index + ${rowOffset}u); addCounts(voxel, 1u);`
        })
      );
      rowOffset += pointChunk.length;
    }

    const firstChunk = pointChunks[0];
    if (pointChunks.length <= 1) {
      nodes.push(
        ...getSpatialOperationNodes(graph, {
          id: `${this.id}-gather`,
          length: output.length,
          inputs: firstChunk ? {positions: firstChunk, representatives} : {},
          outputs: {output},
          body: firstChunk
            ? `let representative = readRepresentatives(index);
var position = vec3f(0.0);
if (representative < ${positions.length}u) { position = readPositions(representative); }
writeOutput(index, position);`
            : 'writeOutput(index, vec3f(0.0));'
        })
      );
    } else {
      nodes.push(
        ...getSpatialOperationNodes(graph, {
          id: `${this.id}-clear-positions`,
          length: output.length,
          inputs: {},
          outputs: {output},
          body: 'writeOutput(index, vec3f(0.0));'
        })
      );
      // Only the elected source row can publish a voxel's position. Walking point chunks
      // avoids scanning the entire voxel grid once for every chunk.
      let pointOffset = 0;
      for (const [index, pointChunk] of pointChunks.entries()) {
        nodes.push(
          ...getSpatialOperationNodes(graph, {
            id: `${this.id}-gather-${index}`,
            length: pointChunk.length,
            inputs: {positions: pointChunk, representatives},
            outputs: {output},
            body: `${locateVoxel}
if (readRepresentatives(voxel) == index + ${pointOffset}u) {
  writeOutput(voxel, readPositions(index));
}`
          })
        );
        pointOffset += pointChunk.length;
      }
    }
    return nodes;
  }
}

/** Named position chunks and source-row selection, with results sized from the voxel grid. */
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

/** Concrete positions and source-row selection, with optional borrowed voxel destinations. */
export type GPUPointCloudVoxelDownsampleContributionProps = Omit<
  GPUPointCloudVoxelDownsampleProps,
  'id' | 'representatives' | 'counts' | 'output'
> & {
  id: string;
  representatives?: GPUGraphDataView<'uint32'>;
  counts?: GPUGraphDataView<'uint32'>;
  output?: GPUGraphDataView<'float32x3'>;
};

/** Voxel-ordered source row IDs, populations, and positions. */
export type GPUPointCloudVoxelDownsampleResult = {
  readonly representatives: GPUGraphDataView<'uint32'>;
  readonly counts: GPUGraphDataView<'uint32'>;
  readonly output: GPUGraphDataView<'float32x3'>;
};

/** Choose one representative per voxel from the selected original source rows. */
export const gpuPointCloudVoxelDownsample = {
  type: 'point-cloud-voxel-downsample',
  [gpuGraphOperationConfiguration]({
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
    return gpuCommand[gpuGraphOperationConfiguration]({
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
        return bindVoxelDownsampleCommands({
          id: identifier,
          positions: resolveVector<'float32x3'>('positions'),
          mask: mask === undefined ? undefined : resolveVector<'uint32'>('mask'),
          representatives: resolveVector<'uint32'>('representatives').data[0],
          counts: resolveVector<'uint32'>('counts').data[0],
          output: resolveVector<'float32x3'>('output').data[0],
          gridSize: dimensions,
          origin: gridOrigin,
          voxelSize
        });
      }
    });
  },
  commands: bindVoxelDownsampleCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUPointCloudVoxelDownsampleContributionProps
  ): GPUCommandGraphContribution<GPUPointCloudVoxelDownsampleResult> {
    const length = getVoxelCount(props.gridSize);
    const representatives =
      props.representatives ??
      createTransientView(graph, props.id + '-representatives', 'uint32', length);
    const counts =
      props.counts ?? createTransientView(graph, props.id + '-counts', 'uint32', length);
    const output =
      props.output ??
      createTransientView(
        graph,
        props.id + '-positions',
        'float32x3',
        length,
        Buffer.STORAGE | Buffer.VERTEX
      );
    const result = {representatives, counts, output};
    graph.add(bindVoxelDownsampleCommands({...props, ...result}));
    return {result, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUPointCloudVoxelDownsampleContributionProps> & {
    commands: typeof bindVoxelDownsampleCommands;
  };

function getVoxelCount(gridSize: readonly [number, number, number]): number {
  // Fixed grid capacities must fit uint32 and match all output views.
  assert(gridSize.every(size => Number.isSafeInteger(size) && size > 0));
  const count = gridSize.reduce((product, size) => product * size, 1);
  assert(Number.isSafeInteger(count) && count < 0xffffffff);
  return count;
}

/** Binds caller-owned views for use inside a nested command producer. */
function bindVoxelDownsampleCommands(
  props: GPUPointCloudVoxelDownsampleProps
): Pick<GPUPointCloudVoxelDownsample, 'getCommandNodes'> {
  return new GPUPointCloudVoxelDownsample(props);
}
