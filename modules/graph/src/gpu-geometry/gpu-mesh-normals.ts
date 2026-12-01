// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {getPackedSpatialView, getSpatialOperationNodes} from '../utils/gpu-spatial-operation';

export type GPUMeshNormalsProps = {
  id?: string;
  positions: GPUGraphDataView<'float32x3'>;
  /** Packed triangle-list indices, three vertex IDs per face. */
  indices: GPUGraphDataView<'uint32'>;
  /** One normal per face. Degenerate or invalid faces produce zero. */
  normals: GPUGraphDataView<'float32x3'>;
  /** Keep cross products for area-weighted vertex normal accumulation. Default false. */
  areaWeighted?: boolean;
};

/** Computes triangle normals in O(triangle count), preserving winding and source face IDs. */
export class GPUMeshNormals {
  readonly id: string;
  /** @deprecated Use `graph.add(gpuMeshFaceNormals, props)` or `gpuMeshFaceNormals.commands(props)`. */
  constructor(readonly props: GPUMeshNormalsProps) {
    this.id = props.id ?? 'gpu-mesh-normals';
    // Triangle lists require three indices and one output row per face.
    assert(props.indices.length % 3 === 0 && props.normals.length === props.indices.length / 3);
  }
  getCommandNodes<Parameters>(graph: GPUCommandGraph<Parameters>) {
    const {positions, indices, normals, areaWeighted} = this.props;
    return getSpatialOperationNodes(graph, {
      id: this.id,
      length: normals.length,
      inputs: {positions, indices},
      outputs: {normals},
      body: `let first = readIndices(index * 3u);
let second = readIndices(index * 3u + 1u);
let third = readIndices(index * 3u + 2u);
var normal = vec3f(0.0);
if (first < ${positions.length}u && second < ${positions.length}u && third < ${positions.length}u) {
  normal = cross(readPositions(second) - readPositions(first), readPositions(third) - readPositions(first));
}
writeNormals(index, ${areaWeighted ? 'normal' : 'safeNormal(normal)'});`
    });
  }
}

export type GPUMeshVertexNormalsProps = {
  id?: string;
  faceNormals: GPUGraphDataView<'float32x3'>;
  /** CSR vertex-to-face incidence. Must be monotonic, start at zero and end at faceIndices.length. */
  offsets: GPUGraphDataView<'uint32'>;
  faceIndices: GPUGraphDataView<'uint32'>;
  normals: GPUGraphDataView<'float32x3'>;
};

/** Normalizes incident face sums. Use area-weighted face normals for area-weighted smoothing. */
export class GPUMeshVertexNormals {
  readonly id: string;
  /** @deprecated Use `graph.add(gpuMeshVertexNormals, props)` or `gpuMeshVertexNormals.commands(props)`. */
  constructor(readonly props: GPUMeshVertexNormalsProps) {
    this.id = props.id ?? 'gpu-mesh-vertex-normals';
    // CSR offsets contain one sentinel after the final vertex.
    assert(props.offsets.length === props.normals.length + 1);
  }
  getCommandNodes<Parameters>(graph: GPUCommandGraph<Parameters>) {
    const {faceNormals, offsets, faceIndices, normals} = this.props;
    return getSpatialOperationNodes(graph, {
      id: this.id,
      length: normals.length,
      inputs: {faceNormals, offsets, faceIndices},
      outputs: {normals},
      body: `var normal = vec3f(0.0);
let end = min(readOffsets(index + 1u), ${faceIndices.length}u);
for (var entry = readOffsets(index); entry < end; entry++) {
  let face = readFaceIndices(entry);
  if (face < ${faceNormals.length}u) { normal += readFaceNormals(face); }
}
writeNormals(index, safeNormal(normal));`
    });
  }
}

/** Packed normals produced by either normal generation step. */
export type GPUMeshNormalsResult = {
  readonly normals: GPUGraphDataView<'float32x3'>;
};

/** Face normal inputs for a command graph, with an optional caller-owned destination. */
export type GPUMeshFaceNormalsContributionProps = Omit<GPUMeshNormalsProps, 'id' | 'normals'> & {
  id: string;
  normals?: GPUGraphDataView<'float32x3'>;
};

/** Vertex normal inputs for a command graph, with an optional caller-owned destination. */
export type GPUMeshVertexNormalsContributionProps = Omit<
  GPUMeshVertexNormalsProps,
  'id' | 'normals'
> & {
  id: string;
  normals?: GPUGraphDataView<'float32x3'>;
};

/** Packed vertex positions and triangle indices, with one produced normal per face. */
export type GPUMeshFaceNormalsProps = {
  positions: string;
  indices: string;
  output: string;
  areaWeighted?: boolean;
};

/** Computes triangle normals and derives their count from the packed triangle indices. */
export const gpuMeshFaceNormals = {
  type: 'mesh-face-normals',
  [gpuGraphOperationConfiguration]({
    positions,
    indices,
    output,
    areaWeighted
  }: GPUMeshFaceNormalsProps) {
    const id = output + '-mesh-face-normals';
    return gpuCommand[gpuGraphOperationConfiguration]({
      id,
      ports: {positions, indices, output},
      contract: {
        values: [
          {value: positions, access: 'read'},
          {value: indices, access: 'read'},
          {value: output, access: 'write', shape: {like: indices, getLength: length => length / 3}}
        ],
        outputs: ({getValue}) => {
          const vertex = getValue(positions);
          const triangles = getValue(indices);
          assert(vertex.type === 'vector' && vertex.format === 'float32x3');
          assert(triangles.type === 'vector' && triangles.format === 'uint32');
          return {[output]: {type: 'vector', format: 'float32x3'}};
        }
      },
      createNodes: ({resolveVector}) => {
        const normals = resolveVector<'float32x3'>('output');
        if (!normals.length) return [];
        return bindFaceNormalCommands({
          id,
          positions: getPackedSpatialView(resolveVector<'float32x3'>('positions')),
          indices: getPackedSpatialView(resolveVector<'uint32'>('indices')),
          normals: getPackedSpatialView(normals),
          areaWeighted
        });
      }
    });
  },
  commands: bindFaceNormalCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUMeshFaceNormalsContributionProps
  ): GPUCommandGraphContribution<GPUMeshNormalsResult> {
    const normals =
      props.normals ??
      createTransientView(
        graph,
        `${props.id}-normals`,
        'float32x3',
        props.indices.length / 3,
        Buffer.STORAGE | Buffer.VERTEX
      );
    graph.add(bindFaceNormalCommands({...props, normals}));
    return {result: {normals}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUMeshFaceNormalsContributionProps> & {
    commands: typeof bindFaceNormalCommands;
  };

/** Face normals and packed CSR vertex-to-face incidence, with one produced normal per vertex. */
export type GPUMeshVertexNormalsOperationProps = {
  faceNormals: string;
  offsets: string;
  faceIndices: string;
  output: string;
};

/** Computes vertex normals from the incident face normals and CSR row offsets. */
export const gpuMeshVertexNormals = {
  type: 'mesh-vertex-normals',
  [gpuGraphOperationConfiguration]({
    faceNormals,
    offsets,
    faceIndices,
    output
  }: GPUMeshVertexNormalsOperationProps) {
    const id = output + '-mesh-vertex-normals';
    return gpuCommand[gpuGraphOperationConfiguration]({
      id,
      ports: {faceNormals, offsets, faceIndices, output},
      contract: {
        values: [
          {value: faceNormals, access: 'read'},
          {value: offsets, access: 'read'},
          {value: faceIndices, access: 'read'},
          {value: output, access: 'write', shape: {like: offsets, getLength: length => length - 1}}
        ],
        outputs: ({getValue}) => {
          const normals = getValue(faceNormals);
          const rows = getValue(offsets);
          const faces = getValue(faceIndices);
          assert(normals.type === 'vector' && normals.format === 'float32x3');
          assert(rows.type === 'vector' && rows.format === 'uint32');
          assert(faces.type === 'vector' && faces.format === 'uint32');
          return {[output]: {type: 'vector', format: 'float32x3'}};
        }
      },
      createNodes: ({resolveVector}) => {
        const normals = resolveVector<'float32x3'>('output');
        if (!normals.length) return [];
        return bindVertexNormalCommands({
          id,
          faceNormals: getPackedSpatialView(resolveVector<'float32x3'>('faceNormals')),
          offsets: getPackedSpatialView(resolveVector<'uint32'>('offsets')),
          faceIndices: getPackedSpatialView(resolveVector<'uint32'>('faceIndices')),
          normals: getPackedSpatialView(normals)
        });
      }
    });
  },
  commands: bindVertexNormalCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUMeshVertexNormalsContributionProps
  ): GPUCommandGraphContribution<GPUMeshNormalsResult> {
    const normals =
      props.normals ??
      createTransientView(
        graph,
        `${props.id}-normals`,
        'float32x3',
        props.offsets.length - 1,
        Buffer.STORAGE | Buffer.VERTEX
      );
    graph.add(bindVertexNormalCommands({...props, normals}));
    return {result: {normals}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUMeshVertexNormalsContributionProps> & {
    commands: typeof bindVertexNormalCommands;
  };

/** Binds caller-owned views for use inside a nested command producer. */
function bindFaceNormalCommands(
  props: GPUMeshNormalsProps
): Pick<GPUMeshNormals, 'getCommandNodes'> {
  return new GPUMeshNormals(props);
}

/** Binds caller-owned views for use inside a nested command producer. */
function bindVertexNormalCommands(
  props: GPUMeshVertexNormalsProps
): Pick<GPUMeshVertexNormals, 'getCommandNodes'> {
  return new GPUMeshVertexNormals(props);
}
