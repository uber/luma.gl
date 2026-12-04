// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {PrimitiveTopology, BufferLayout, ResourceInput} from '@luma.gl/core/api';
import {Device, Buffer, Resource} from '@luma.gl/core/api';
import type {Geometry} from '@math.gl/geometry/primitives';
import {getBufferLayoutFromGeometryAttributes, getGeometryShaderAttributeName} from './geometry';
import {makeInterleavedGeometry} from './geometry-utils';
import {uid} from '../utils/uid';

/** Properties used to create a {@link GPUGeometry}. */
export type GPUGeometryProps = {
  owner?: Resource;
  /** Application-provided identifier. */
  id?: string;

  /** Determines how vertices are assembled into primitives. */
  topology: 'point-list' | 'line-list' | 'line-strip' | 'triangle-list' | 'triangle-strip';

  /** Draw vertex count. */
  vertexCount: number;

  /** Buffer layout matching the supplied GPU vertex buffers. */
  bufferLayout: BufferLayout[];

  /** Optional GPU index buffer. */
  indices?: ResourceInput<Buffer> | null;

  /** GPU vertex buffers, keyed by buffer layout name. */
  attributes: Record<string, ResourceInput<Buffer>>;
};

/**
 * GPU-backed geometry container.
 *
 * `GPUGeometry` destroys bare vertex and index buffers. Use explicit ownership descriptors to control their lifetime. It retains the `bufferLayout` metadata
 * needed to bind those buffers to shader attributes.
 */
export class GPUGeometry extends Resource {
  /** Application-provided or generated identifier. */
  readonly id: string;

  /** Application-owned metadata. */
  userData: Record<string, unknown> = {};

  /** Determines how vertices are assembled into primitives. */
  readonly topology?: PrimitiveTopology;

  /** Buffer layout matching {@link GPUGeometry.attributes}. */
  readonly bufferLayout: BufferLayout[] = [];

  /** Resolved draw vertex count. */
  readonly vertexCount: number;

  /** Optional GPU index buffer. */
  readonly indices?: Buffer | null;

  /** GPU vertex buffers, keyed by buffer layout name. */
  readonly attributes: Record<string, Buffer>;

  private readonly legacyBuffers = new Map<Buffer, Resource>();

  /** Creates GPU-backed geometry from existing buffers. */
  constructor(props: GPUGeometryProps) {
    super();
    this.id = props.id || uid('geometry');
    this.topology = props.topology;
    const claims = new Set<Buffer>();
    this.indices = props.indices ? resolveBuffer(props.indices, claims, this.legacyBuffers) : null;
    this.attributes = {};
    for (const [name, input] of Object.entries(props.attributes)) {
      this.attributes[name] = resolveBuffer(input, claims, this.legacyBuffers);
    }

    this.vertexCount = props.vertexCount;

    this.bufferLayout = props.bufferLayout || [];

    if (this.indices) {
      if (!(this.indices.usage & Buffer.INDEX)) {
        throw new Error('Index buffer must have INDEX usage');
      }
    }
    props.owner?.takeOwnershipOf(this);
    for (const buffer of claims) {
      this.legacyBuffers.delete(buffer);
      this.takeOwnershipOf(buffer);
    }
  }

  protected override onDestroy(): void {
    for (const [buffer, originalOwner] of this.legacyBuffers) {
      if (buffer.owner === originalOwner) buffer.destroy();
    }
    this.legacyBuffers.clear();
  }

  /** Returns the draw vertex count. */
  getVertexCount(): number {
    return this.vertexCount;
  }

  /** Returns the GPU vertex buffers. */
  getAttributes(): Record<string, Buffer> {
    return this.attributes;
  }

  /** Returns the GPU index buffer, or `null` for non-indexed geometry. */
  getIndexes(): Buffer | null {
    return this.indices || null;
  }

  _calculateVertexCount(positions: Buffer): number {
    // Assume that positions is a fully packed float32x3 buffer
    const vertexCount = positions.byteLength / 12;
    return vertexCount;
  }
}

/**
 * Converts CPU geometry into GPU geometry.
 *
 * CPU `Geometry` input is interleaved before upload so the resulting `GPUGeometry` has one vertex
 * buffer plus an optional index buffer. Passing a `GPUGeometry` returns the original instance.
 */
export function makeGPUGeometry(
  device: Device,
  geometry: Geometry,
  options: {owner?: Resource}
): GPUGeometry;
export function makeGPUGeometry(device: Device, geometry: Geometry | GPUGeometry): GPUGeometry;
export function makeGPUGeometry(
  device: Device,
  geometry: Geometry | GPUGeometry,
  options: {owner?: Resource} = {}
): GPUGeometry {
  if (geometry instanceof GPUGeometry) {
    return geometry;
  }

  const sourceGeometry = makeInterleavedGeometry(geometry);
  const indices = getIndexBufferFromGeometry(device, sourceGeometry);
  let attributes: Record<string, Buffer> = {};
  try {
    const uploaded = getAttributeBuffersFromGeometry(device, sourceGeometry);
    attributes = uploaded.attributes;
    const result = new GPUGeometry({
      topology: sourceGeometry.topology || 'triangle-list',
      bufferLayout: uploaded.bufferLayout,
      vertexCount: sourceGeometry.vertexCount,
      owner: options.owner,
      indices: indices && {own: indices},
      attributes: Object.fromEntries(
        Object.entries(attributes).map(([name, buffer]) => [name, {own: buffer}])
      )
    });
    return result;
  } catch (error) {
    indices?.destroy();
    for (const buffer of Object.values(attributes)) buffer.destroy();
    throw error;
  }
}

/** Creates a GPU index buffer from CPU geometry index data, when present. */
export function getIndexBufferFromGeometry(device: Device, geometry: Geometry): Buffer | undefined {
  if (!geometry.indices) {
    return undefined;
  }
  const data = geometry.indices.value;
  return device.createBuffer({usage: Buffer.INDEX, data});
}

/**
 * Uploads one GPU vertex buffer for each CPU geometry attribute key and preserves its buffer
 * layout metadata.
 */
export function getAttributeBuffersFromGeometry(
  device: Device,
  geometry: Geometry & {bufferLayout?: BufferLayout[]}
): {attributes: Record<string, Buffer>; bufferLayout: BufferLayout[]; vertexCount: number} {
  const attributes: Record<string, Buffer> = {};
  try {
    for (const [attributeName, attribute] of Object.entries(geometry.attributes)) {
      const name =
        geometry.bufferLayout?.find(bufferLayout => bufferLayout.name === attributeName)?.name ||
        getGeometryShaderAttributeName(attributeName);
      if (attribute) {
        attributes[name] = device.createBuffer({
          data: attribute.value,
          id: `${attributeName}-buffer`
        });
      }
    }

    return {
      attributes,
      bufferLayout:
        geometry.bufferLayout || getBufferLayoutFromGeometryAttributes(geometry.attributes),
      vertexCount: geometry.vertexCount
    };
  } catch (error) {
    for (const buffer of Object.values(attributes)) buffer.destroy();
    throw error;
  }
}

function resolveBuffer(
  input: ResourceInput<Buffer>,
  claims: Set<Buffer>,
  legacyBuffers: Map<Buffer, Resource>
): Buffer {
  const {value, claim} = Resource.inspectInput(input);
  if (claim || (input instanceof Buffer && !input.owner)) claims.add(value);
  if (input instanceof Buffer && input.owner) legacyBuffers.set(input, input.owner);
  return value;
}
