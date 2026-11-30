// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core';
import {createArrowComputeKernel} from '@luma.gl/graph/_internal/arrow';
import {DynamicBuffer} from '@luma.gl/core/dynamic';
import {dggs} from '@luma.gl/shaders';
import {GPUCommandGraph} from '../../gpu-core/gpu-command-graph';
import {
  GPUDGGSCellBoundary,
  GPUH3CellBoundaryOffsets,
  GPUH3CompactCellBoundary,
  type DGGSCellBoundaryFamily,
  getDGGSCellBoundaryCapacity
} from '../../gpu-dggs/gpu-dggs-cell-boundary';
import {GPUData, GPUVector, type GPUVectorFormat} from '@luma.gl/graph/gpu-data';
import {
  Data,
  DataType,
  Field,
  FixedSizeList,
  Float32,
  List,
  Uint64,
  Utf8,
  Vector
} from 'apache-arrow';
import {makeGPUVectorFromArrow} from '@luma.gl/graph/arrow';
import {getArrowUtf8DataBufferSource} from '@luma.gl/graph/_internal/arrow';

type DggsCellPathCoordinateType = List<FixedSizeList<Float32>>;
export type DggsCellPathCoordinateFormat = 'float32' | 'fp64-split';

/** DGGS cell key encodings accepted by the GPU key and polygon helpers. */
export type DggsCellEncoding = DGGSCellBoundaryFamily;

/** Options for expanding DGGS Uint64 cell keys into GPU polygon paths. */
export type DggsCellPathGPUVectorOptions = {
  /** Stable label used for transient and generated GPU resources. */
  id?: string;
  /** Input cell key encoding. */
  encoding: DggsCellEncoding;
  /**
   * Output coordinate layout. `fp64-split` emits [longitudeHigh, latitudeHigh,
   * longitudeLow, latitudeLow], but DGGS decoding currently computes Float32
   * coordinates so low components are zero.
   */
  coordinateFormat?: DggsCellPathCoordinateFormat;
};

/** Options for parsing UTF-8 DGGS cell keys into Uint64 GPU keys. */
export type DggsCellKeyGPUVectorOptions = {
  /** Stable label used for transient and generated GPU resources. */
  id?: string;
  /** Input cell key encoding. */
  encoding: DggsCellEncoding;
};

/** Prepared DGGS Uint64 keys plus transient allocation accounting. */
export type PreparedDggsCellKeyGPUVector = {
  /** GPU-only Uint64 keys, encoded for the selected DGGS format. */
  keys: GPUVector<'uint32x2'>;
  /** Bytes in the generated key buffer. */
  keyByteLength: number;
  /** Bytes in transient string byte, offset, and config buffers. */
  transientByteLength: number;
  /** Releases owned generated GPU key resources. */
  destroy: () => void;
};

/** Prepared DGGS polygon paths plus generated allocation accounting. */
export type PreparedDggsCellPathGPUVector = {
  /** GPU-only List<FixedSizeList<Float32>[2|4]> path polygons, one row per cell key. */
  paths: GPUVector;
  /** Boundary points generated per input cell, including the closing point. */
  pointCount: number;
  /** Bytes in the generated path coordinate buffer. */
  pathByteLength: number;
  /** Bytes in transient compute input buffers. */
  transientByteLength: number;
  /** Releases owned generated GPU path resources. */
  destroy: () => void;
};

const GEOHASH_MAXIMUM_LENGTH = 12;
const GEOHASH_LENGTH_BIT_OFFSET = 60n;
const QUADKEY_MAXIMUM_LENGTH = 29;
const QUADKEY_LENGTH_BIT_OFFSET = 58n;
const A5_HEX_MAXIMUM_LENGTH = 16;
const H3_HEX_MAXIMUM_LENGTH = 16;
const UINT64_WORD_MASK = 0xffffffffn;
const GEOHASH_BASE32_CODES = '0123456789bcdefghjkmnpqrstuvwxyz';
const GEOHASH_BASE32_CODE_MAP = new Map<string, number>(
  Array.from(GEOHASH_BASE32_CODES, (character, index) => [character, index])
);

/**
 * Packs a geohash string into a Uint64 key consumed by the DGGS WGSL helpers.
 *
 * The high 4 bits store length and the low 60 bits store 5-bit base32 codes.
 */
export function packDggsGeohashKey(geohash: string): bigint {
  const normalizedGeohash = geohash.toLowerCase();
  if (normalizedGeohash.length < 1 || normalizedGeohash.length > GEOHASH_MAXIMUM_LENGTH) {
    throw new Error(`Geohash keys must contain 1-${GEOHASH_MAXIMUM_LENGTH} characters`);
  }

  let encodedValue = 0n;
  for (const character of normalizedGeohash) {
    const characterCode = GEOHASH_BASE32_CODE_MAP.get(character);
    if (characterCode === undefined) {
      throw new Error(`Invalid geohash character "${character}"`);
    }
    encodedValue = (encodedValue << 5n) | BigInt(characterCode);
  }
  return (BigInt(normalizedGeohash.length) << GEOHASH_LENGTH_BIT_OFFSET) | encodedValue;
}

/**
 * Packs a quadkey string into a Uint64 key consumed by the DGGS WGSL helpers.
 *
 * The high 6 bits store length and the low 58 bits store 2-bit base4 digits.
 */
export function packDggsQuadkeyKey(quadkey: string): bigint {
  if (quadkey.length < 1 || quadkey.length > QUADKEY_MAXIMUM_LENGTH) {
    throw new Error(`Quadkey keys must contain 1-${QUADKEY_MAXIMUM_LENGTH} digits`);
  }

  let encodedValue = 0n;
  for (const digitCharacter of quadkey) {
    const digit = digitCharacter.charCodeAt(0) - 48;
    if (digit < 0 || digit > 3) {
      throw new Error(`Invalid quadkey digit "${digitCharacter}"`);
    }
    encodedValue = (encodedValue << 2n) | BigInt(digit);
  }
  return (BigInt(quadkey.length) << QUADKEY_LENGTH_BIT_OFFSET) | encodedValue;
}

/** Creates an S2 CellId from a face and child-position digits, mainly for examples and tests. */
export function packDggsS2CellKey(face: number, childPositions: readonly number[]): bigint {
  if (!Number.isInteger(face) || face < 0 || face > 5) {
    throw new Error('S2 face must be an integer in [0, 5]');
  }
  if (childPositions.length > 30) {
    throw new Error('S2 child position arrays cannot exceed 30 levels');
  }

  let positionBits = 0n;
  for (const childPosition of childPositions) {
    if (!Number.isInteger(childPosition) || childPosition < 0 || childPosition > 3) {
      throw new Error('S2 child positions must be integers in [0, 3]');
    }
    positionBits = (positionBits << 2n) | BigInt(childPosition);
  }

  const level = BigInt(childPositions.length);
  const sentinelBitOffset = 2n * (30n - level);
  return (
    (BigInt(face) << 61n) | (positionBits << (sentinelBitOffset + 1n)) | (1n << sentinelBitOffset)
  );
}

/** Normalizes a native A5 Uint64 cell id from a bigint or hexadecimal string. */
export function packDggsA5CellKey(cellId: bigint | string): bigint {
  return packDggsHexCellKey(cellId, 'A5', A5_HEX_MAXIMUM_LENGTH);
}

/** Normalizes a native H3 Uint64 cell id from a bigint or hexadecimal string. */
export function packDggsH3CellKey(cellId: bigint | string): bigint {
  return packDggsHexCellKey(cellId, 'H3', H3_HEX_MAXIMUM_LENGTH);
}

function packDggsHexCellKey(
  cellId: bigint | string,
  encodingName: string,
  maximumHexLength: number
): bigint {
  if (typeof cellId === 'bigint') {
    return BigInt.asUintN(64, cellId);
  }

  const normalizedCellId = cellId.trim().replace(/^0x/i, '');
  if (normalizedCellId.length < 1 || normalizedCellId.length > maximumHexLength) {
    throw new Error(
      `${encodingName} cell ids must contain 1-${maximumHexLength} hexadecimal digits`
    );
  }
  if (!/^[0-9a-fA-F]+$/.test(normalizedCellId)) {
    throw new Error(`Invalid ${encodingName} cell id "${cellId}"`);
  }
  return BigInt.asUintN(64, BigInt(`0x${normalizedCellId}`));
}

/** Expands prepared DGGS Uint64 keys into closed Float32 polygon paths on WebGPU. */
export function convertDggsCellKeysToGPUPaths(
  device: Device,
  keys: Vector<Uint64> | GPUVector,
  options: DggsCellPathGPUVectorOptions
): PreparedDggsCellPathGPUVector {
  if (device.type !== 'webgpu') {
    throw new Error('convertDggsCellKeysToGPUPaths requires a WebGPU device');
  }

  const resourceIdentifier = options.id || `dggs-${options.encoding}-cell-polygons`;
  const cellPolygonPointCount = getDGGSCellBoundaryCapacity(options.encoding);
  const coordinateFormat = options.coordinateFormat || 'float32';
  const pathValueComponentCount = getDggsCellPathCoordinateComponentCount(coordinateFormat);
  const pathFormat = `vertex-list<float32x${pathValueComponentCount}>` as GPUVectorFormat;
  const pathType = makeDggsCellPathCoordinateType(pathValueComponentCount);
  const ownsKeyVector = !(keys instanceof GPUVector);
  const keyVector = ownsKeyVector
    ? makeGPUVectorFromArrow(device, keys, {
        id: `${resourceIdentifier}-keys`,
        name: `${options.encoding}Keys`,
        format: 'uint32x2'
      })
    : keys;
  const pathDataChunks: Array<GPUData> = [];
  let pathByteLength = 0;
  const transientByteLength = ownsKeyVector ? getUint64KeyVectorByteLength(keyVector) : 0;

  const allocatedBuffers: DynamicBuffer[] = [];
  try {
    assertDggsCellKeyVector(keyVector, 'convertDggsCellKeysToGPUPaths');
    for (const [chunkIndex, keyData] of keyVector.data.entries()) {
      const valueOffsets = makeFixedCellPathValueOffsets(keyData.length, cellPolygonPointCount);
      const generatedPathByteLength =
        keyData.length *
        cellPolygonPointCount *
        pathValueComponentCount *
        Float32Array.BYTES_PER_ELEMENT;
      const pathValuesBuffer = new DynamicBuffer(device, {
        id: `${resourceIdentifier}-path-values-${chunkIndex}`,
        usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
        byteLength: Math.max(generatedPathByteLength, Float32Array.BYTES_PER_ELEMENT)
      });
      allocatedBuffers.push(pathValuesBuffer);
      dispatchResidentBoundary(device, {
        id: `${resourceIdentifier}-${chunkIndex}`,
        family: options.encoding,
        keys: keyData,
        vertices: pathValuesBuffer,
        format: coordinateFormat === 'fp64-split' ? 'float32x4' : 'float32x2'
      });
      pathByteLength += generatedPathByteLength;
      pathDataChunks.push(
        makeBoundaryPathData(
          pathValuesBuffer,
          pathType,
          pathFormat,
          valueOffsets,
          pathValueComponentCount
        )
      );
    }

    return {
      ...makeBoundaryPathResult(
        pathDataChunks,
        pathType,
        pathFormat,
        pathValueComponentCount,
        pathByteLength,
        transientByteLength
      ),
      pointCount: cellPolygonPointCount
    };
  } catch (error) {
    for (const buffer of allocatedBuffers) buffer.destroy();
    throw error;
  } finally {
    if (ownsKeyVector) keyVector.destroy();
  }
}

/** Packed H3 polygon output with variable-length rows and no physical padding. */
export type PreparedCompactH3CellPathGPUVector = Omit<PreparedDggsCellPathGPUVector, 'pointCount'>;

/**
 * Generates compact H3 polygons. Reads back only list offsets for Arrow metadata and exact
 * allocation. Coordinates stay on the GPU. Keep borrowed keys unchanged until completion.
 */
export async function convertH3CellKeysToCompactGPUPaths(
  device: Device,
  keys: Vector<Uint64> | GPUVector,
  options: Omit<DggsCellPathGPUVectorOptions, 'encoding'> = {}
): Promise<PreparedCompactH3CellPathGPUVector> {
  if (device.type !== 'webgpu') throw new Error('Compact H3 boundaries require WebGPU');
  const id = options.id ?? 'h3-compact-boundaries';
  const components = getDggsCellPathCoordinateComponentCount(options.coordinateFormat ?? 'float32');
  const format = components === 4 ? 'float32x4' : 'float32x2';
  const pathFormat = `vertex-list<${format}>` as const;
  const pathType = makeDggsCellPathCoordinateType(components);
  const ownsKeys = !(keys instanceof GPUVector);
  const keyVector = ownsKeys
    ? makeGPUVectorFromArrow(device, keys, {id: `${id}-keys`, name: 'h3Keys', format: 'uint32x2'})
    : keys;

  const chunks: GPUData[] = [];
  const allocatedBuffers: DynamicBuffer[] = [];
  let pathByteLength = 0;
  let transientByteLength = ownsKeys ? getUint64KeyVectorByteLength(keyVector) : 0;
  try {
    assertDggsCellKeyVector(keyVector, 'convertH3CellKeysToCompactGPUPaths');
    for (const [chunkIndex, keyData] of keyVector.data.entries()) {
      const chunkId = `${id}-${chunkIndex}`;
      if (keyData.length * getDGGSCellBoundaryCapacity('h3') > 0x7fffffff) {
        throw new Error('Compact H3 boundaries exceed Arrow list offset capacity');
      }
      const offsetsLength = keyData.length + 1;
      const byteLength = offsetsLength * 4;
      const offsetsBuffer = device.createBuffer({
        id: `${chunkId}-offsets`,
        byteLength,
        usage: Buffer.STORAGE | Buffer.COPY_SRC
      });
      transientByteLength += byteLength;
      try {
        const layoutGraph = new GPUCommandGraph<void>(device);
        const layoutOffsets = importBoundaryOffsets(layoutGraph, offsetsBuffer, offsetsLength);
        new GPUH3CellBoundaryOffsets({
          cells: importBoundaryKeys(layoutGraph, keyData),
          offsets: layoutOffsets
        }).addToGraph(layoutGraph);
        submitBoundaryGraph(layoutGraph, `${chunkId}-layout`);
        const bytes = await offsetsBuffer.readAsync();
        const offsets = new Int32Array(bytes.buffer, bytes.byteOffset, offsetsLength);
        const vertexCount = offsets[keyData.length];
        const valueBytes = vertexCount * components * 4;
        const output = new DynamicBuffer(device, {
          id: `${chunkId}-vertices`,
          byteLength: Math.max(4, valueBytes),
          usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC
        });
        allocatedBuffers.push(output);
        if (vertexCount) {
          const writeGraph = new GPUCommandGraph<void>(device);
          const outputHandle = writeGraph.importBuffer(
            {id: 'vertices', byteLength: output.buffer.byteLength, usage: output.buffer.usage},
            output
          );
          new GPUH3CompactCellBoundary({
            cells: importBoundaryKeys(writeGraph, keyData),
            offsets: importBoundaryOffsets(writeGraph, offsetsBuffer, offsetsLength),
            vertices: writeGraph.createDataView(outputHandle, {format, length: vertexCount})
          }).addToGraph(writeGraph);
          submitBoundaryGraph(writeGraph, `${chunkId}-write`);
        }
        pathByteLength += valueBytes;
        chunks.push(makeBoundaryPathData(output, pathType, pathFormat, offsets, components));
      } finally {
        offsetsBuffer.destroy();
      }
    }
    return makeBoundaryPathResult(
      chunks,
      pathType,
      pathFormat,
      components,
      pathByteLength,
      transientByteLength
    );
  } catch (error) {
    for (const buffer of allocatedBuffers) buffer.destroy();
    throw error;
  } finally {
    if (ownsKeys) keyVector.destroy();
  }
}

/** Wraps GPU coordinate storage with the Arrow list layout shared by both adapters. */
function makeBoundaryPathData(
  buffer: DynamicBuffer,
  dataType: DggsCellPathCoordinateType,
  format: GPUVectorFormat,
  valueOffsets: Int32Array,
  components: number
): GPUData {
  const length = valueOffsets.length - 1;
  const valueLength = valueOffsets[length];
  const valueByteLength = valueLength * components * 4;
  return new GPUData({
    buffer,
    dataType,
    format,
    length,
    valueOffsets,
    valueLength,
    valueByteLength,
    stride: components,
    byteStride: components * 4,
    rowByteLength: components * 4,
    ownsBuffer: true,
    readbackMetadata: {
      kind: 'variable-length-attribute',
      valueOffsets,
      nullCount: 0,
      valueByteLength
    }
  });
}

/** Returns an owned path vector with allocation accounting. */
function makeBoundaryPathResult(
  data: GPUData[],
  dataType: DggsCellPathCoordinateType,
  format: GPUVectorFormat,
  components: number,
  pathByteLength: number,
  transientByteLength: number
): PreparedCompactH3CellPathGPUVector {
  const paths = new GPUVector({
    type: 'data',
    name: 'paths',
    dataType,
    format,
    data,
    stride: components,
    byteStride: components * 4,
    rowByteLength: components * 4,
    ownsData: true
  });
  let destroyed = false;
  return {
    paths,
    pathByteLength,
    transientByteLength,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      paths.destroy();
    }
  };
}

/** Parses UTF-8 DGGS cell keys into GPU-only Uint64 keys on WebGPU. */
export function convertDggsCellIdsToGPUKeys(
  device: Device,
  strings: Vector<Utf8>,
  options: DggsCellKeyGPUVectorOptions
): PreparedDggsCellKeyGPUVector {
  if (device.type !== 'webgpu') {
    throw new Error('convertDggsCellIdsToGPUKeys requires a WebGPU device');
  }
  if (!DataType.isUtf8(strings.type)) {
    throw new Error('convertDggsCellIdsToGPUKeys requires a Vector<Utf8>');
  }

  const resourceIdentifier = options.id || `dggs-${options.encoding}-cell-keys`;
  const keyType = new Uint64();
  const keyDataChunks: GPUData<'uint32x2'>[] = [];
  let keyByteLength = 0;
  let transientByteLength = 0;

  for (const [chunkIndex, stringData] of strings.data.entries()) {
    const stringBytes = getArrowUtf8DataBufferSource(stringData as Data<Utf8>);
    const stringOffsets = getNormalizedUtf8Offsets(stringData as Data<Utf8>);
    const packedStringBytes = packUtf8BytesAsUint32Words(stringBytes);
    const stringBytesBuffer = device.createBuffer({
      id: `${resourceIdentifier}-string-bytes-${chunkIndex}`,
      usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
      data: packedStringBytes
    });
    const stringOffsetsBuffer = device.createBuffer({
      id: `${resourceIdentifier}-string-offsets-${chunkIndex}`,
      usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
      data: new Uint32Array(stringOffsets.buffer, stringOffsets.byteOffset, stringOffsets.length)
    });
    const stringConfigBuffer = device.createBuffer({
      id: `${resourceIdentifier}-string-config-${chunkIndex}`,
      usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
      data: new Uint32Array([stringData.length])
    });
    const keyBufferByteLength = stringData.length * BigUint64Array.BYTES_PER_ELEMENT;
    const keyBuffer = new DynamicBuffer(device, {
      id: `${resourceIdentifier}-keys-${chunkIndex}`,
      usage: Buffer.VERTEX | Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC,
      byteLength: Math.max(keyBufferByteLength, BigUint64Array.BYTES_PER_ELEMENT)
    });

    dispatchDggsCellKeyParsingCompute(device, {
      resourceIdentifier: `${resourceIdentifier}-${chunkIndex}`,
      encoding: options.encoding,
      stringBytes: stringBytesBuffer,
      stringOffsets: stringOffsetsBuffer,
      stringConfig: stringConfigBuffer,
      keys: keyBuffer,
      stringCount: stringData.length
    });

    stringBytesBuffer.destroy();
    stringOffsetsBuffer.destroy();
    stringConfigBuffer.destroy();

    keyByteLength += keyBufferByteLength;
    transientByteLength +=
      packedStringBytes.byteLength + stringOffsets.byteLength + Uint32Array.BYTES_PER_ELEMENT;
    keyDataChunks.push(
      new GPUData({
        buffer: keyBuffer,
        dataType: keyType,
        format: 'uint32x2',
        length: stringData.length,
        stride: 1,
        byteStride: BigUint64Array.BYTES_PER_ELEMENT,
        rowByteLength: BigUint64Array.BYTES_PER_ELEMENT,
        ownsBuffer: true
      })
    );
  }

  const keys = new GPUVector({
    type: 'data',
    name: `${options.encoding}Keys`,
    dataType: keyType,
    format: 'uint32x2',
    data: keyDataChunks,
    stride: 1,
    byteStride: BigUint64Array.BYTES_PER_ELEMENT,
    rowByteLength: BigUint64Array.BYTES_PER_ELEMENT,
    ownsData: true
  });
  let destroyed = false;

  return {
    keys,
    keyByteLength,
    transientByteLength,
    destroy: () => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      keys.destroy();
    }
  };
}

/** Adapts resident Arrow key and output storage to one boundary graph pass. */
function dispatchResidentBoundary(
  device: Device,
  props: {
    id: string;
    family: DGGSCellBoundaryFamily;
    keys: GPUData;
    vertices: DynamicBuffer;
    format: 'float32x2' | 'float32x4';
  }
): void {
  const {id, family, keys, vertices, format} = props;
  if (!keys.length) return;
  const graph = new GPUCommandGraph<void>(device);
  const vertexHandle = graph.importBuffer(
    {id: `${id}-vertices`, byteLength: vertices.buffer.byteLength, usage: vertices.buffer.usage},
    vertices
  );
  new GPUDGGSCellBoundary({
    id: `${id}-extract`,
    family,
    cells: importBoundaryKeys(graph, keys),
    vertices: graph.createDataView(vertexHandle, {
      format,
      length: keys.length * getDGGSCellBoundaryCapacity(family)
    })
  }).addToGraph(graph);
  submitBoundaryGraph(graph, id);
}

/** Imports resident packed key data while preserving its slice offset. */
function importBoundaryKeys(graph: GPUCommandGraph<void>, keys: GPUData) {
  const cellBuffer = keys.buffer instanceof DynamicBuffer ? keys.buffer.buffer : keys.buffer;
  const cellHandle = graph.importBuffer(
    {id: 'cells', byteLength: cellBuffer.byteLength, usage: cellBuffer.usage},
    keys.buffer
  );
  return graph.createDataView(cellHandle, {
    format: 'uint32x2',
    length: keys.length,
    byteOffset: keys.byteOffset,
    byteStride: keys.byteStride,
    rowByteLength: keys.rowByteLength
  });
}

/** Imports the GPU list offsets into either phase's graph. */
function importBoundaryOffsets(graph: GPUCommandGraph<void>, buffer: Buffer, length: number) {
  const handle = graph.importBuffer(
    {id: 'offsets', byteLength: buffer.byteLength, usage: buffer.usage},
    buffer
  );
  return graph.createDataView(handle, {format: 'uint32', length});
}

/** Submits one Arrow adapter graph and releases its executable. */
function submitBoundaryGraph(graph: GPUCommandGraph<void>, id: string): void {
  const {device} = graph;
  const compiled = graph.compile();
  try {
    const encoder = device.createCommandEncoder({id});
    try {
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
    } catch (error) {
      encoder.destroy();
      throw error;
    }
  } finally {
    compiled.destroy();
  }
}

function dispatchDggsCellKeyParsingCompute(
  device: Device,
  props: {
    resourceIdentifier: string;
    encoding: DggsCellEncoding;
    stringBytes: Buffer;
    stringOffsets: Buffer;
    stringConfig: Buffer;
    keys: DynamicBuffer;
    stringCount: number;
  }
): void {
  const kernelBindings = {
    dggsStringBytes: props.stringBytes,
    dggsStringOffsets: props.stringOffsets,
    dggsStringParsingConfig: props.stringConfig,
    dggsParsedKeys: props.keys
  };
  const kernel = createArrowComputeKernel(device, {
    id: `${props.resourceIdentifier}-parse`,
    source: getDggsCellKeyParsingSource(props.encoding),
    modules: [dggs],
    shaderLayout: {
      bindings: [
        {name: 'dggsStringBytes', type: 'read-only-storage', group: 0, location: 0},
        {name: 'dggsStringOffsets', type: 'read-only-storage', group: 0, location: 1},
        {name: 'dggsStringParsingConfig', type: 'read-only-storage', group: 0, location: 2},
        {name: 'dggsParsedKeys', type: 'storage', group: 0, location: 3}
      ]
    }
  });
  if (props.stringCount > 0) {
    const computePass = device.beginComputePass({});
    kernel.dispatch(computePass, {x: Math.ceil(props.stringCount / 64), bindings: kernelBindings});
    computePass.end();
    device.submit();
  }
  kernel.destroy();
}

function getDggsCellKeyParsingSource(encoding: DggsCellEncoding): string {
  const parsingFunction = getDggsStringParsingFunction(encoding);
  return /* wgsl */ `\
@group(0) @binding(0) var<storage, read> dggsStringBytes : array<u32>;
@group(0) @binding(1) var<storage, read> dggsStringOffsets : array<u32>;
@group(0) @binding(2) var<storage, read> dggsStringParsingConfig : array<u32>;
@group(0) @binding(3) var<storage, read_write> dggsParsedKeys : array<vec2u>;

fn dggs_read_string_byte(byteIndex: u32) -> u32 {
  let word = dggsStringBytes[byteIndex / 4u];
  return (word >> ((byteIndex % 4u) * 8u)) & 0xffu;
}

fn dggs_get_lowercase_ascii(byte: u32) -> u32 {
  if (byte >= 65u && byte <= 90u) {
    return byte + 32u;
  }
  return byte;
}

fn dggs_get_geohash_character_code(byte: u32) -> u32 {
  let lowercaseByte = dggs_get_lowercase_ascii(byte);
  if (lowercaseByte >= 48u && lowercaseByte <= 57u) {
    return lowercaseByte - 48u;
  }
  if (lowercaseByte >= 98u && lowercaseByte <= 104u) {
    return lowercaseByte - 88u;
  }
  if (lowercaseByte >= 106u && lowercaseByte <= 107u) {
    return lowercaseByte - 89u;
  }
  if (lowercaseByte >= 109u && lowercaseByte <= 110u) {
    return lowercaseByte - 90u;
  }
  if (lowercaseByte >= 112u && lowercaseByte <= 122u) {
    return lowercaseByte - 91u;
  }
  return 0u;
}

fn dggs_get_hex_character_code(byte: u32) -> u32 {
  let lowercaseByte = dggs_get_lowercase_ascii(byte);
  if (lowercaseByte >= 48u && lowercaseByte <= 57u) {
    return lowercaseByte - 48u;
  }
  if (lowercaseByte >= 97u && lowercaseByte <= 102u) {
    return lowercaseByte - 87u;
  }
  return 0u;
}

fn dggs_get_hex_character_code_or_invalid(byte: u32) -> u32 {
  let lowercaseByte = dggs_get_lowercase_ascii(byte);
  if (lowercaseByte >= 48u && lowercaseByte <= 57u) {
    return lowercaseByte - 48u;
  }
  if (lowercaseByte >= 97u && lowercaseByte <= 102u) {
    return lowercaseByte - 87u;
  }
  return 16u;
}

fn dggs_parse_geohash_string(startOffset: u32, endOffset: u32) -> vec2u {
  let stringLength = min(endOffset - startOffset, ${GEOHASH_MAXIMUM_LENGTH}u);
  var key = vec2u(0u);
  var characterIndex = 0u;
  loop {
    if (characterIndex >= stringLength) {
      break;
    }
    let characterCode = dggs_get_geohash_character_code(
      dggs_read_string_byte(startOffset + characterIndex)
    );
    key = dggs_u64_shift_left(key, 5u) | vec2u(0u, characterCode);
    characterIndex += 1u;
  }
  return dggs_u64_set_bits(key, ${GEOHASH_LENGTH_BIT_OFFSET}u, 4u, stringLength);
}

fn dggs_parse_quadkey_string(startOffset: u32, endOffset: u32) -> vec2u {
  let stringLength = min(endOffset - startOffset, ${QUADKEY_MAXIMUM_LENGTH}u);
  var key = vec2u(0u);
  var characterIndex = 0u;
  loop {
    if (characterIndex >= stringLength) {
      break;
    }
    let byte = dggs_read_string_byte(startOffset + characterIndex);
    var digit = 0u;
    if (byte >= 48u && byte <= 51u) {
      digit = byte - 48u;
    }
    key = dggs_u64_shift_left(key, 2u) | vec2u(0u, digit);
    characterIndex += 1u;
  }
  return dggs_u64_set_bits(key, ${QUADKEY_LENGTH_BIT_OFFSET}u, 6u, stringLength);
}

fn dggs_parse_s2_token_string(startOffset: u32, endOffset: u32) -> vec2u {
  let stringLength = endOffset - startOffset;
  if (stringLength == 1u) {
    let byte = dggs_get_lowercase_ascii(dggs_read_string_byte(startOffset));
    if (byte == 120u) {
      return vec2u(0u);
    }
  }

  var key = vec2u(0u);
  var characterIndex = 0u;
  loop {
    if (characterIndex >= 16u) {
      break;
    }
    var digit = 0u;
    if (characterIndex < stringLength) {
      digit = dggs_get_hex_character_code(dggs_read_string_byte(startOffset + characterIndex));
    }
    key = dggs_u64_shift_left(key, 4u) | vec2u(0u, digit);
    characterIndex += 1u;
  }
  return key;
}

fn dggs_parse_a5_hex_string(startOffset: u32, endOffset: u32) -> vec2u {
  var firstOffset = startOffset;
  if (endOffset - firstOffset >= 2u) {
    let firstByte = dggs_read_string_byte(firstOffset);
    let secondByte = dggs_get_lowercase_ascii(dggs_read_string_byte(firstOffset + 1u));
    if (firstByte == 48u && secondByte == 120u) {
      firstOffset += 2u;
    }
  }

  let stringLength = endOffset - firstOffset;
  if (stringLength == 0u || stringLength > ${A5_HEX_MAXIMUM_LENGTH}u) {
    return vec2u(0u);
  }

  var key = vec2u(0u);
  var characterIndex = 0u;
  loop {
    if (characterIndex >= stringLength) {
      break;
    }
    let digit = dggs_get_hex_character_code_or_invalid(
      dggs_read_string_byte(firstOffset + characterIndex)
    );
    if (digit >= 16u) {
      return vec2u(0u);
    }
    key = dggs_u64_shift_left(key, 4u) | vec2u(0u, digit);
    characterIndex += 1u;
  }
  return key;
}

fn dggs_parse_h3_hex_string(startOffset: u32, endOffset: u32) -> vec2u {
  return dggs_parse_a5_hex_string(startOffset, endOffset);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) globalInvocationId : vec3u) {
  let stringIndex = globalInvocationId.x;
  if (stringIndex >= dggsStringParsingConfig[0]) {
    return;
  }

  let startOffset = dggsStringOffsets[stringIndex];
  let endOffset = dggsStringOffsets[stringIndex + 1u];
  let key = ${parsingFunction}(startOffset, endOffset);
  dggsParsedKeys[stringIndex] = dggs_u64_to_little_endian_words(key);
}
`;
}

function getDggsStringParsingFunction(encoding: DggsCellEncoding): string {
  switch (encoding) {
    case 'geohash':
      return 'dggs_parse_geohash_string';
    case 'quadkey':
      return 'dggs_parse_quadkey_string';
    case 's2':
      return 'dggs_parse_s2_token_string';
    case 'a5':
      return 'dggs_parse_a5_hex_string';
    case 'h3':
      return 'dggs_parse_h3_hex_string';
  }
}

function makeDggsCellPathCoordinateType(componentCount: number): DggsCellPathCoordinateType {
  const coordinateType = new FixedSizeList(
    componentCount,
    new Field('values', new Float32(), false)
  );
  return new List(new Field('coordinates', coordinateType, false));
}

function getDggsCellPathCoordinateComponentCount(
  coordinateFormat: DggsCellPathCoordinateFormat
): number {
  return coordinateFormat === 'fp64-split' ? 4 : 2;
}

function makeFixedCellPathValueOffsets(cellCount: number, pointCount: number): Int32Array {
  const valueOffsets = new Int32Array(cellCount + 1);
  for (let cellIndex = 0; cellIndex <= cellCount; cellIndex++) {
    valueOffsets[cellIndex] = cellIndex * pointCount;
  }
  return valueOffsets;
}

function assertDggsCellKeyVector(keys: GPUVector, callerName: string): void {
  const keyType = keys.dataType;
  if (!DataType.isInt(keyType) || keyType.bitWidth !== 64 || keyType.isSigned !== false) {
    throw new Error(`${callerName} requires Uint64 keys`);
  }
}

function getUint64KeyVectorByteLength(keys: GPUVector): number {
  return keys.data.reduce((byteLength, data) => byteLength + data.length * data.byteStride, 0);
}

/** Splits a Uint64 DGGS key into low/high Uint32 words for WGSL `vec2<u32>` inputs. */
export function getDggsUint64Words(value: bigint): [number, number] {
  const normalizedValue = BigInt.asUintN(64, value);
  return [
    Number(normalizedValue & UINT64_WORD_MASK),
    Number((normalizedValue >> 32n) & UINT64_WORD_MASK)
  ];
}

function getNormalizedUtf8Offsets(data: Data<Utf8>): Uint32Array {
  const sourceOffsets = data.valueOffsets as Int32Array | undefined;
  const normalizedOffsets = new Uint32Array(data.length + 1);
  if (!sourceOffsets) {
    return normalizedOffsets;
  }
  // Arrow exposes Utf8 valueOffsets as the logical row slice for data.offset.
  const firstOffset = sourceOffsets[0] ?? 0;
  for (let offsetIndex = 0; offsetIndex <= data.length; offsetIndex++) {
    normalizedOffsets[offsetIndex] = Math.max(
      0,
      (sourceOffsets[offsetIndex] ?? firstOffset) - firstOffset
    );
  }
  return normalizedOffsets;
}

function packUtf8BytesAsUint32Words(bytes: Uint8Array): Uint32Array {
  const packedWords = new Uint32Array(Math.max(1, Math.ceil(bytes.length / 4)));
  for (let byteIndex = 0; byteIndex < bytes.length; byteIndex++) {
    const wordIndex = byteIndex >> 2;
    packedWords[wordIndex] =
      (packedWords[wordIndex] ?? 0) | ((bytes[byteIndex] ?? 0) << ((byteIndex & 3) * 8));
  }
  return packedWords;
}
