// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert, Buffer} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphDataView} from '../gpu-core/gpu-command-graph';
import {gpuCommand} from '../gpu-core/gpu-command-operation';
import {
  gpuCommandGraphContribution,
  type GPUCommandGraphContribution,
  type GPUCommandGraphContributor
} from '../gpu-core/gpu-command-node';
import {
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from '../gpu-core/gpu-operation-definition';
import {createTransientView} from '../gpu-core/graph-data-view-utils';
import {getPackedSpatialView, getSpatialOperationNodes} from '../utils/gpu-spatial-operation';

/** Packed views borrowed by a tangent-generation graph operation. */
export type GPUMeshTangentsProps = {
  /** Optional command node ID. */
  id?: string;
  /** One object-space position per vertex. */
  positions: GPUGraphDataView<'float32x3'>;
  /** One object-space normal per vertex. The operation normalizes each input normal. */
  normals: GPUGraphDataView<'float32x3'>;
  /** One UV pair per vertex for the tangent frame's texture coordinate set. */
  textureCoordinates: GPUGraphDataView<'float32x2'>;
  /** One glTF tangent per vertex. Zero marks a zero normal or conflicting handedness. */
  tangents: GPUGraphDataView<'float32x4'>;
  /** Omit for an unindexed triangle list. */
  topology?: {
    /** Packed triangle-list indices, with three vertex IDs per face. */
    indices: GPUGraphDataView<'uint32'>;
    /** CSR vertex-to-face incidence offsets, one per vertex plus a sentinel. */
    offsets: GPUGraphDataView<'uint32'>;
    /** Packed incident face IDs, with each incident face listed once per vertex. */
    faceIndices: GPUGraphDataView<'uint32'>;
  };
};

/** Computes tangents for a GPU-resident triangle mesh without changing topology. */
export class GPUMeshTangents {
  /** Command node ID. */
  readonly id: string;
  /** Mesh inputs, topology, and destination buffer. */
  readonly props: GPUMeshTangentsProps;

  /** @deprecated Use `graph.add(gpuMeshTangents, props)` or `gpuMeshTangents.commands(props)`. */
  constructor(props: GPUMeshTangentsProps) {
    this.props = props;
    this.id = props.id ?? 'gpu-mesh-tangents';
    const {positions, normals, textureCoordinates, tangents, topology} = props;
    // All vertex attributes need the same row count.
    assert(positions.length === normals.length && positions.length === textureCoordinates.length);
    assert(positions.length === tangents.length);
    // Each triangle has three corners, and indexed meshes require CSR offsets.
    assert(
      topology
        ? topology.indices.length % 3 === 0 && topology.offsets.length === positions.length + 1
        : positions.length % 3 === 0
    );
  }

  /** Builds the WebGPU compute node using the graph’s borrowed storage views. */
  getCommandNodes<Parameters>(graph: GPUCommandGraph<Parameters>) {
    const {positions, normals, textureCoordinates, tangents, topology} = this.props;
    return getSpatialOperationNodes(graph, {
      id: this.id,
      length: positions.length,
      inputs: {positions, normals, textureCoordinates, ...topology},
      outputs: {tangents},
      body: `let normal = safeNormal(readNormals(index));
if (all(normal == vec3f(0.0))) {
  writeTangents(index, vec4f(0.0));
  return;
}
var tangentSum = vec3f(0.0);
var handedness = 0.0;
let begin = ${topology ? 'readOffsets(index)' : 'index / 3u'};
let end = ${topology ? `min(readOffsets(index + 1u), ${topology.faceIndices.length}u)` : 'begin + 1u'};
for (var entry = begin; entry < end; entry++) {
  ${
    topology
      ? `
  let face = readFaceIndices(entry);
  if (face >= ${topology.indices.length / 3}u) { continue; }
  let first = readIndices(face * 3u);
  let second = readIndices(face * 3u + 1u);
  let third = readIndices(face * 3u + 2u);
  if (max(first, max(second, third)) >= ${positions.length}u) { continue; }
  if (index != first && index != second && index != third) { continue; }`
      : `
  let first = entry * 3u;
  let second = first + 1u;
  let third = first + 2u;`
  }
  let firstEdge = readPositions(second) - readPositions(first);
  let secondEdge = readPositions(third) - readPositions(first);
  let firstUV = readTextureCoordinates(second) - readTextureCoordinates(first);
  let secondUV = readTextureCoordinates(third) - readTextureCoordinates(first);
  let determinant = firstUV.x * secondUV.y - secondUV.x * firstUV.y;
  let orientation = dot(cross(firstEdge, secondEdge), normal);
  if (determinant == 0.0 || orientation == 0.0) { continue; }
  let uvOrientation = sign(determinant);
  let tangent = safeNormal(firstEdge * secondUV.y - secondEdge * firstUV.y);
  if (all(tangent == vec3f(0.0))) { continue; }
  let signForFace = sign(orientation) * uvOrientation;
  if (handedness != 0.0 && handedness != signForFace) {
    writeTangents(index, vec4f(0.0));
    return;
  }
  handedness = signForFace;
  tangentSum += tangent * uvOrientation;
}
let projected = tangentSum - normal * dot(normal, tangentSum);
var tangent = safeNormal(projected);
if (length(projected) <= 1e-6 * length(tangentSum)) {
  let axis = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(normal.x) < 0.9);
  tangent = safeNormal(cross(normal, axis));
}
writeTangents(index, vec4f(tangent, select(handedness, 1.0, handedness == 0.0)));`
    });
  }
}

/** Named vertex attributes and optional indexed topology for tangent generation in GPUGraph. */
export type GPUMeshTangentsOperationProps = {
  positions: string;
  normals: string;
  textureCoordinates: string;
  output: string;
  topology?: {
    indices: string;
    offsets: string;
    faceIndices: string;
  };
};

/** Concrete vertex attributes and an optional caller-owned tangent destination. */
export type GPUMeshTangentsContributionProps = Omit<GPUMeshTangentsProps, 'id' | 'tangents'> & {
  id: string;
  tangents?: GPUGraphDataView<'float32x4'>;
};

/** Packed glTF tangents, one per input vertex. */
export type GPUMeshTangentsResult = {
  readonly tangents: GPUGraphDataView<'float32x4'>;
};

/** Computes mesh tangents using named values or concrete command graph views. */
export const gpuMeshTangents = {
  type: 'mesh-tangents',
  [gpuGraphOperationConfiguration]({
    positions,
    normals,
    textureCoordinates,
    output,
    topology
  }: GPUMeshTangentsOperationProps) {
    const id = output + '-mesh-tangents';
    const ports = {positions, normals, textureCoordinates, output, ...topology};
    const inputs = [
      [positions, 'float32x3'],
      [normals, 'float32x3'],
      [textureCoordinates, 'float32x2'],
      ...(topology
        ? ([
            [topology.indices, 'uint32'],
            [topology.offsets, 'uint32'],
            [topology.faceIndices, 'uint32']
          ] as const)
        : [])
    ] as const;
    const reads = new Set(inputs.map(([name]) => name));
    // The tangent destination is separate from the inputs.
    assert(!reads.has(output));
    return gpuCommand[gpuGraphOperationConfiguration]({
      id,
      ports,
      contract: {
        values: [
          ...Array.from(reads, value => ({value, access: 'read' as const})),
          {value: output, access: 'write', shape: {like: positions}}
        ],
        outputs: ({getValue}) => {
          for (const [name, format] of inputs) {
            const value = getValue(name);
            // Each shader accessor expects the declared packed format.
            assert(value.type === 'vector' && value.format === format);
          }
          return {[output]: {type: 'vector', format: 'float32x4'}};
        }
      },
      createNodes: ({resolveVector}) => {
        const tangents = resolveVector<'float32x4'>('output');
        const vertexPositions = resolveVector<'float32x3'>('positions');
        const vertexNormals = resolveVector<'float32x3'>('normals');
        const vertexTextureCoordinates = resolveVector<'float32x2'>('textureCoordinates');
        // Check vertex counts even when the graph has no work to dispatch.
        assert(
          vertexPositions.length === vertexNormals.length &&
            vertexPositions.length === vertexTextureCoordinates.length
        );
        if (!tangents.length) return [];
        return bindTangentCommands({
          id,
          positions: getPackedSpatialView(vertexPositions),
          normals: getPackedSpatialView(vertexNormals),
          textureCoordinates: getPackedSpatialView(vertexTextureCoordinates),
          tangents: getPackedSpatialView(tangents),
          topology: topology && {
            indices: getPackedSpatialView(resolveVector<'uint32'>('indices')),
            offsets: getPackedSpatialView(resolveVector<'uint32'>('offsets')),
            faceIndices: getPackedSpatialView(resolveVector<'uint32'>('faceIndices'))
          }
        });
      }
    });
  },
  commands: bindTangentCommands,
  [gpuCommandGraphContribution]<Parameters>(
    graph: GPUCommandGraph<Parameters>,
    props: GPUMeshTangentsContributionProps
  ): GPUCommandGraphContribution<GPUMeshTangentsResult> {
    const tangents =
      props.tangents ??
      createTransientView(
        graph,
        `${props.id}-tangents`,
        'float32x4',
        props.positions.length,
        Buffer.STORAGE | Buffer.VERTEX
      );
    graph.add(bindTangentCommands({...props, tangents}));
    return {result: {tangents}, destroy() {}};
  }
} as const satisfies GPUGraphOperation &
  GPUCommandGraphContributor<void, GPUMeshTangentsContributionProps> & {
    commands: typeof bindTangentCommands;
  };

/** Binds caller-owned mesh views for use inside a nested command producer. */
function bindTangentCommands(
  props: GPUMeshTangentsProps
): Pick<GPUMeshTangents, 'getCommandNodes'> {
  return new GPUMeshTangents(props);
}
