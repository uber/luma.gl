// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {getGPUDataBufferProps} from '../../gpu-data/gpu-data-buffer-props';
import {Device, type SignedDataType, type VertexFormat} from '@luma.gl/core/api';
import {DynamicBuffer} from '@luma.gl/core/dynamic';
import {
  GPUData,
  GPUVector,
  getGPUVectorFormatInfo,
  type FixedSizeList as GPUFixedSizeList,
  type GPUVectorBufferProps,
  type GPUVectorFormat,
  type ValueList,
  type VertexList
} from '@luma.gl/graph/gpu-data';
import {
  Data,
  DataType,
  Dictionary,
  FixedSizeList,
  Float32,
  Int16,
  Int32,
  Int8,
  List,
  Precision,
  Uint16,
  Uint32,
  Uint8,
  Utf8,
  Vector
} from 'apache-arrow';
import {
  getArrowDataBufferSource,
  getArrowFixedSizeListRowValidity,
  getArrowGPUDataReadbackMetadata,
  getArrowTypeByteStride,
  getArrowTypeStride,
  getArrowUtf8DataBufferSource,
  getArrowVariableLengthAttributeDataBufferSource,
  getArrowVectorBufferSource,
  readArrowGPUDataAsync as readArrowGPUDataChunkAsync,
  validateArrowGPUDataDirectUpload,
  type GPUDataReadbackMetadata
} from './arrow-gpu-data';
import {
  isInstanceArrowType,
  isVariableLengthAttributeArrowType,
  type AttributeArrowType,
  type NumericArrowType,
  type VariableLengthAttributeArrowType
} from '../arrow-utils/arrow-types';
import {getArrowMatrixVectorInfo} from '../vectors/arrow-matrix-vector';
export {getRequiredArrowGPUVectorDataType} from './arrow-gpu-data';

type ArrowUtf8DictionaryIndexType = Int8 | Int16 | Int32 | Uint8 | Uint16 | Uint32;
type ArrowUtf8Dictionary = Dictionary<Utf8, ArrowUtf8DictionaryIndexType>;
type VertexFormatForArrowScalarType<T extends DataType> = T extends Float32
  ? 'float32'
  : T extends Uint8
    ? 'uint8'
    : T extends Int8
      ? 'sint8'
      : T extends Uint16
        ? 'uint16'
        : T extends Int16
          ? 'sint16'
          : T extends Uint32
            ? 'uint32'
            : T extends Int32
              ? 'sint32'
              : never;
type VertexFormatForArrowFixedSizeListType<T extends DataType> =
  VertexFormatForArrowScalarType<T> extends infer Format extends string
    ? Extract<
        Format | `${Format}x2` | `${Format}x3` | `${Format}x3-webgl` | `${Format}x4`,
        VertexFormat
      >
    : never;
type VertexFormatForArrowType<T extends DataType> =
  T extends FixedSizeList<infer ChildType>
    ? VertexFormatForArrowFixedSizeListType<ChildType>
    : VertexFormatForArrowScalarType<T>;
type FixedSizeListFormatForArrowScalarType<T extends DataType> =
  VertexFormatForArrowScalarType<T> extends infer Format extends VertexFormat
    ? GPUFixedSizeList<Format>
    : never;
export type GPUVectorFormatForArrowType<T extends DataType = DataType> = T extends Utf8
  ? ValueList<'uint8'>
  : T extends Dictionary
    ? GPUVectorFormat
    : T extends List<infer ChildType>
      ? VertexFormatForArrowType<ChildType> extends never
        ? GPUVectorFormat
        : VertexList<VertexFormatForArrowType<ChildType>>
      : T extends FixedSizeList<infer ChildType>
        ? [VertexFormatForArrowScalarType<ChildType>] extends [never]
          ? GPUVectorFormat
          :
              | VertexFormatForArrowFixedSizeListType<ChildType>
              | FixedSizeListFormatForArrowScalarType<ChildType>
        : VertexFormatForArrowType<T> extends never
          ? GPUVectorFormat
          : VertexFormatForArrowType<T>;

/** Props for uploading one Arrow vector into GPU storage. */
export type GPUVectorFromArrowProps<Format extends GPUVectorFormat = GPUVectorFormat> =
  GPUVectorBufferProps & {
    /** Stable vector name. */
    name?: string;
    /** Canonical GPUVector memory-layout descriptor. */
    format?: Format;
    /** Upload each Arrow Data chunk into its own GPUData buffer instead of packing one buffer. */
    preserveDataChunks?: boolean;
  };

export type ArrowGPUDataProps = GPUVectorBufferProps & {
  /** Canonical GPUVector memory-layout descriptor. */
  format?: GPUVectorFormat;
};

/** Returns the GPUVector memory format implied by an Arrow data type. */
/** Returns the canonical direct-upload GPU memory format for one supported Arrow data type. */
export function getGPUVectorFormatFromArrowDataType(type: DataType): GPUVectorFormat {
  const isVertexList = DataType.isList(type);
  const elementType = isVertexList ? type.children[0].type : type;
  const scalarType = DataType.isFixedSizeList(elementType)
    ? elementType.children[0].type
    : elementType;
  const size = DataType.isFixedSizeList(elementType) ? elementType.listSize : 1;

  if (!Number.isSafeInteger(size) || size < 1 || (size > 4 && isVertexList)) {
    throw new Error(`Cannot synthesize a GPUVector format for Arrow type ${type}`);
  }

  const signedDataType = getSignedArrowDataType(scalarType);
  if (size > 4) {
    return `fixed-size-list<${signedDataType},${size}>`;
  }
  if (signedDataType === 'float16' && size === 3) {
    throw new Error('Cannot synthesize a float16x3 GPUVector format');
  }

  const elementFormat =
    size === 1
      ? signedDataType
      : size === 3 && isWebGLOnlyIntegerFormat(signedDataType)
        ? `${signedDataType}x3-webgl`
        : `${signedDataType}x${size}`;

  return isVertexList
    ? (`vertex-list<${elementFormat}>` as GPUVectorFormat)
    : (elementFormat as GPUVectorFormat);
}

export function getSignedArrowDataType(type: DataType): SignedDataType {
  if (DataType.isInt(type)) {
    switch (type.bitWidth) {
      case 8:
        return type.isSigned ? 'sint8' : 'uint8';
      case 16:
        return type.isSigned ? 'sint16' : 'uint16';
      case 32:
        return type.isSigned ? 'sint32' : 'uint32';
    }
  }

  if (DataType.isFloat(type)) {
    switch (type.precision) {
      case Precision.HALF:
        return 'float16';
      case Precision.SINGLE:
        return 'float32';
    }
  }

  throw new Error(`Unsupported GPUVector logical type ${type}`);
}

function isWebGLOnlyIntegerFormat(signedDataType: SignedDataType): boolean {
  switch (signedDataType) {
    case 'uint8':
    case 'sint8':
    case 'uint16':
    case 'sint16':
      return true;
    default:
      return false;
  }
}

/** Uploads one Arrow `Data` chunk into generic GPU storage. */
export function makeGPUDataFromArrowData<T extends DataType>(
  device: Device,
  data: Data<T>,
  props: ArrowGPUDataProps = {}
): GPUData {
  const arrowType = data.type as T;
  const {format = getGPUVectorFormatForArrowType(arrowType), ...bufferProps} = props;
  const readbackMetadata = getArrowGPUDataReadbackMetadata(data) as GPUDataReadbackMetadata;
  const variableLengthMetadata =
    readbackMetadata?.kind === 'utf8' || readbackMetadata?.kind === 'variable-length-attribute'
      ? readbackMetadata
      : undefined;
  const numericNullBitmap =
    readbackMetadata?.kind === 'numeric' ? readbackMetadata.nullBitmap : undefined;

  if (isArrowUtf8DictionaryType(arrowType)) {
    const byteStride = getArrowTypeByteStride(arrowType.indices);
    return new GPUData({
      buffer: new DynamicBuffer(device, {
        ...(bufferProps.usage === undefined
          ? getGPUDataBufferProps(device, format === 'uint16' ? 'uint16' : 'uint32')
          : {}),
        ...bufferProps,
        data: getArrowDictionaryIndexBufferSource(data as unknown as Data<ArrowUtf8Dictionary>)
      }),
      dataType: arrowType,
      format,
      length: data.length,
      stride: 1,
      byteStride,
      rowByteLength: byteStride,
      ownsBuffer: true
    }) as GPUData;
  }

  if (DataType.isUtf8(arrowType)) {
    return new GPUData({
      buffer: new DynamicBuffer(device, {
        ...(bufferProps.usage === undefined
          ? getGPUDataBufferProps(device, format === 'uint16' ? 'uint16' : 'uint32')
          : {}),
        ...bufferProps,
        data: getArrowUtf8DataBufferSource(data as Data<Utf8>)
      }),
      dataType: arrowType,
      format,
      length: data.length,
      valueLength: variableLengthMetadata?.valueByteLength ?? 0,
      stride: 1,
      byteStride: 1,
      rowByteLength: 1,
      ownsBuffer: true,
      readbackMetadata,
      valueOffsets: variableLengthMetadata?.valueOffsets,
      nullBitmap: variableLengthMetadata?.nullBitmap,
      valueByteLength: variableLengthMetadata?.valueByteLength
    });
  }

  if (isVariableLengthAttributeArrowType(arrowType)) {
    validateArrowGPUDataDirectUpload(
      'makeGPUDataFromArrowData',
      data as unknown as Data<VariableLengthAttributeArrowType>
    );
    const byteStride = getArrowTypeByteStride(arrowType);
    return new GPUData({
      buffer: new DynamicBuffer(device, {
        ...(bufferProps.usage === undefined
          ? getGPUDataBufferProps(device, format === 'uint16' ? 'uint16' : 'uint32')
          : {}),
        ...bufferProps,
        data: getArrowVariableLengthAttributeDataBufferSource(
          data as unknown as Data<VariableLengthAttributeArrowType>
        )
      }),
      dataType: arrowType,
      format,
      length: data.length,
      valueLength: getArrowDataValueLength(data),
      stride: getArrowTypeStride(arrowType),
      byteStride,
      rowByteLength: byteStride,
      ownsBuffer: true,
      readbackMetadata,
      valueOffsets: variableLengthMetadata?.valueOffsets,
      nullBitmap: variableLengthMetadata?.nullBitmap,
      valueByteLength: variableLengthMetadata?.valueByteLength
    });
  }

  const byteStride = getArrowTypeByteStride(arrowType);
  return new GPUData({
    buffer: new DynamicBuffer(device, {
      ...(bufferProps.usage === undefined
        ? getGPUDataBufferProps(device, format === 'uint16' ? 'uint16' : 'uint32')
        : {}),
      ...bufferProps,
      data: getArrowDataBufferSource(data as unknown as Data<AttributeArrowType>)
    }),
    dataType: arrowType,
    format,
    length: data.length,
    stride: getArrowTypeStride(arrowType),
    byteStride,
    rowByteLength: byteStride,
    ownsBuffer: true,
    readbackMetadata,
    ...(readbackMetadata?.kind === 'fixed-size-list'
      ? {
          nullBitmap: makeArrowGPUValidityBitmap(
            getArrowFixedSizeListRowValidity(
              data as unknown as Data<FixedSizeList<NumericArrowType>>
            )
          )
        }
      : numericNullBitmap
        ? {nullBitmap: numericNullBitmap}
        : {})
  });
}

/** Uploads one Arrow vector into a generic GPU vector. */
export function makeGPUVectorFromArrow<
  Format extends GPUVectorFormat,
  T extends DataType = DataType
>(
  device: Device,
  vector: Vector<T>,
  props: GPUVectorFromArrowProps<Format> & {format: Format}
): GPUVector<Format>;
export function makeGPUVectorFromArrow<T extends DataType>(
  device: Device,
  vector: Vector<T>,
  props?: GPUVectorFromArrowProps
): GPUVector<GPUVectorFormatForArrowType<T>>;
export function makeGPUVectorFromArrow<T extends DataType>(
  device: Device,
  vector: Vector<T>,
  props: GPUVectorFromArrowProps = {}
): GPUVector {
  const {name = 'vector', format, preserveDataChunks = true, ...bufferProps} = props;
  const arrowType = vector.type as T;
  const matrixInfo = getArrowMatrixVectorInfo(vector);
  const isCanonicalFloat32Matrix = matrixInfo && isCanonicalFloat32ArrowMatrixInfo(matrixInfo);
  if (
    !preserveDataChunks &&
    (DataType.isFixedSizeList(arrowType) ||
      DataType.isInt(arrowType) ||
      DataType.isFloat(arrowType)) &&
    vector.data.some(data => data.nullCount > 0 || (data.children[0]?.nullCount ?? 0) > 0)
  ) {
    throw new Error(
      'Nullable Arrow numeric and FixedSizeList vectors require preserved GPU data chunks'
    );
  }
  const requiresChunkedUpload =
    DataType.isUtf8(arrowType) ||
    isArrowUtf8DictionaryType(arrowType) ||
    isVariableLengthAttributeArrowType(arrowType);
  if (matrixInfo && !isCanonicalFloat32Matrix) {
    throw new Error(
      'GPUVector matrix columns require canonical Float32 column-major wgsl-storage values; use convertArrowMatrixToGPUVector() first'
    );
  }

  if (
    !isInstanceArrowType(arrowType) &&
    !isStorageFixedSizeListArrowType(arrowType) &&
    !isCanonicalFloat32Matrix &&
    !requiresChunkedUpload
  ) {
    throw new Error(`GPUVector does not support Arrow type ${arrowType}`);
  }

  const vectorFormat =
    format ?? (matrixInfo ? 'float32x4' : getGPUVectorFormatForArrowType(arrowType));
  const byteStride = DataType.isUtf8(arrowType)
    ? 1
    : isArrowUtf8DictionaryType(arrowType)
      ? getArrowTypeByteStride(arrowType.indices)
      : getArrowTypeByteStride(arrowType);
  const stride =
    DataType.isUtf8(arrowType) || isArrowUtf8DictionaryType(arrowType)
      ? 1
      : getArrowTypeStride(arrowType);
  if (preserveDataChunks || requiresChunkedUpload) {
    return new GPUVector({
      type: 'data',
      name,
      dataType: arrowType,
      format: vectorFormat,
      data: vector.data.map(data =>
        makeGPUDataFromArrowData(device, data as Data<T>, {...bufferProps, format: vectorFormat})
      ),
      stride,
      byteStride,
      rowByteLength: byteStride,
      ownsData: true
    });
  }

  const buffer = device.createBuffer({
    ...(bufferProps.usage === undefined
      ? getGPUDataBufferProps(device, vectorFormat === 'uint16' ? 'uint16' : 'uint32')
      : {}),
    ...bufferProps,
    data: getArrowVectorBufferSource(vector as unknown as Vector<AttributeArrowType>)
  });
  return new GPUVector({
    type: 'data',
    name,
    dataType: arrowType,
    format: vectorFormat,
    data: [
      new GPUData({
        buffer,
        dataType: arrowType,
        format: vectorFormat,
        length: vector.length,
        valueLength: getGPUVectorFormatInfo(vectorFormat).fixedSizeList
          ? vector.length * (getGPUVectorFormatInfo(vectorFormat).listSize ?? 1)
          : vector.data.reduce(
              (totalValueLength, chunk) => totalValueLength + getArrowDataValueLength(chunk),
              0
            ),
        stride,
        byteStride,
        rowByteLength: byteStride,
        ownsBuffer: true
      }) as GPUData
    ],
    stride,
    byteStride,
    rowByteLength: byteStride,
    ownsData: true
  });
}

/** Reads one generic GPU data range back into Arrow `Data`. */
export async function readArrowGPUDataAsync<T extends DataType>(data: GPUData): Promise<Data<T>> {
  return readArrowGPUDataChunkAsync(data) as Promise<Data<T>>;
}

/** Reads one generic GPU vector back into an Arrow vector. */
export async function readArrowGPUVectorAsync<T extends DataType>(
  vector: GPUVector
): Promise<Vector<T>> {
  if (vector.bufferLayout) {
    throw new Error('readArrowGPUVectorAsync() does not support interleaved vectors');
  }
  const data = await Promise.all(vector.data.map(chunk => readArrowGPUDataAsync<T>(chunk)));
  return new Vector(data) as Vector<T>;
}

export function isArrowUtf8DictionaryType(type: DataType): type is ArrowUtf8Dictionary {
  return (
    DataType.isDictionary(type) &&
    type.dictionary instanceof Utf8 &&
    DataType.isInt(type.indices) &&
    type.indices.bitWidth <= 32
  );
}

export function isStorageFixedSizeListArrowType(type: DataType): boolean {
  return (
    DataType.isFixedSizeList(type) &&
    type.listSize > 4 &&
    (DataType.isFloat(type.children[0]?.type) || DataType.isInt(type.children[0]?.type))
  );
}

export function getGPUVectorFormatForArrowType(type: DataType): GPUVectorFormat {
  const matrixInfo = getArrowMatrixVectorInfo({type});
  if (matrixInfo) {
    if (!isCanonicalFloat32ArrowMatrixInfo(matrixInfo)) {
      throw new Error(
        'GPUVector matrix columns require canonical Float32 column-major wgsl-storage values; use convertArrowMatrixToGPUVector() first'
      );
    }
    return 'float32x4';
  }
  if (DataType.isUtf8(type)) {
    return 'value-list<uint8>';
  }
  if (isArrowUtf8DictionaryType(type)) {
    return getGPUVectorFormatFromArrowDataType(type.indices);
  }
  return getGPUVectorFormatFromArrowDataType(type);
}

export function isCanonicalFloat32ArrowMatrixInfo(
  matrixInfo: NonNullable<ReturnType<typeof getArrowMatrixVectorInfo>>
): boolean {
  return (
    matrixInfo.valueType === 'float32' &&
    matrixInfo.order === 'column-major' &&
    matrixInfo.layout === 'wgsl-storage'
  );
}

function getArrowDataValueLength(data: Data): number {
  if (!isVariableLengthAttributeArrowType(data.type)) {
    return data.length;
  }

  const valueOffsets = data.valueOffsets as Int32Array | undefined;
  if (!valueOffsets) {
    return 0;
  }

  const firstValueOffset = valueOffsets[0] ?? 0;
  const lastValueOffset = valueOffsets[data.length] ?? firstValueOffset;
  return Math.max(0, lastValueOffset - firstValueOffset);
}

export function makeArrowGPUValidityBitmap(
  validity: Uint32Array | undefined
): Uint8Array | undefined {
  if (!validity) {
    return undefined;
  }
  const nullBitmap = new Uint8Array(Math.ceil(validity.length / 8));
  let hasInvalidRows = false;
  for (let rowIndex = 0; rowIndex < validity.length; rowIndex++) {
    if (validity[rowIndex] !== 0) {
      nullBitmap[rowIndex >> 3] |= 1 << (rowIndex & 7);
    } else {
      hasInvalidRows = true;
    }
  }
  return hasInvalidRows ? nullBitmap : undefined;
}

function getArrowDictionaryIndexBufferSource(data: Data<ArrowUtf8Dictionary>): ArrayBufferView {
  const values = data.values as ArrayBufferView & {
    subarray: (start?: number, end?: number) => ArrayBufferView;
    length: number;
  };
  const startIndex = values.length === data.length ? 0 : (data.offset ?? 0);
  return values.subarray(startIndex, startIndex + data.length);
}
