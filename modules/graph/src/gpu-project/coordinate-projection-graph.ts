// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// SPDX-FileComment: Independently implemented for WebGPU; inspired by NVIDIA RAPIDS cuProj.

import {graphDispose} from '../utils/graph-dispose';
import {assert, type Device} from '@luma.gl/core/api';
import {CPUVector, GPUVector} from '@luma.gl/graph/gpu-data';
import {GPUSimpleGraph} from '../gpu-simple-graph/gpu-simple-graph';
import {GPUGraph} from '../gpu-core/gpu-graph';
import {gpuGraphOperationConfiguration} from '../gpu-core/gpu-operation-definition';
import type {CPUProjectionOperationProps} from './cpu-projection-operation';
import {gpuProjectCoordinates} from './gpu-project-coordinates';

export type CoordinateProjectionGraphProps = {
  format: 'float32x2' | 'float32x3';
  projection: CPUProjectionOperationProps['projection'];
};
export type ProjectedCoordinateResult = {
  positions: GPUVector<CoordinateProjectionGraphProps['format']>;
  /** Release this invocation's GPU result after downstream consumers finish. */
  destroy(): void;
  [graphDispose](): void;
};

/** Reusable layer-facing point-coordinate pipeline. Projection loading remains caller-owned. */
export class CoordinateProjectionGraph {
  /** Reusable executor with a checked positions result. */
  private readonly graph;
  readonly format: CoordinateProjectionGraphProps['format'];

  constructor(device: Device, props: CoordinateProjectionGraphProps) {
    this.format = props.format;
    const graph = device.type === 'webgpu' ? new GPUGraph() : new GPUSimpleGraph();
    graph.addInput('source', {type: 'vector', format: props.format});
    const operation = gpuProjectCoordinates[gpuGraphOperationConfiguration]({
      id: 'project-coordinates',
      input: 'source',
      output: 'positions',
      format: props.format,
      projection: props.projection
    });
    // SimpleGraph and GPUGraph have different add() overloads.
    if (graph instanceof GPUSimpleGraph) graph.add(operation);
    else graph.add(operation);
    this.graph = graph.compile(device, {
      outputs: {positions: {type: 'vector', format: props.format}}
    });
  }

  /** Borrow input storage and preserve row/chunk boundaries; each result owns independent storage. */
  async run(source: CPUVector | GPUVector): Promise<ProjectedCoordinateResult> {
    assert(source.format === this.format);
    // Point layers must handle null filtering before this numeric projection boundary.
    assert(source.data.every(chunk => !chunk.nullBitmap && !chunk.valueOffsets));
    const {positions} = await this.graph.run({inputs: {source}});
    const destroy = () => positions.destroy();
    return {positions, destroy, [graphDispose]: destroy};
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Destroy the compiled pipeline. Previously returned results remain caller-owned. */
  destroy(): void {
    this.graph.destroy();
  }
}
