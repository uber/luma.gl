// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
import {graphDispose} from '../../utils/graph-dispose';
import {inspectEvaluators, type GPUEvaluatorInspection} from './gpu-evaluator-inspection';
import {
  Device,
  Buffer,
  SignedDataType,
  getDataTypeFromTypedArray,
  getTypedArrayFromDataType,
  type BufferAttributeLayout,
  type VertexFormat
} from '@luma.gl/core/api';
import {DynamicBuffer} from '../../api/dynamic-resources/index';
import {
  GPUData,
  GPUDataView,
  GPUVector,
  getGPUVectorFormatInfo,
  isValueListGPUVectorFormat,
  isVertexListGPUVectorFormat,
  type GPUVectorFormat,
  type ValueList,
  type VertexList
} from '../../api/data';
import type {TypedArray, TypedArrayConstructor} from '@math.gl/core/types';
import {bufferPool} from '../utils/buffer-pool';
import type {Operation} from './operation';
import type {GPUEvaluationScope} from './gpu-evaluation-scope';

type GPUDataEvaluatorBufferOwnership = 'owned' | 'borrowed';

/** Borrowed GPU buffer and row layout assigned to one deferred operation output. */
export type GPUDataEvaluatorTargetBuffer = {
  /** Buffer that receives the evaluated output. */
  buffer: Buffer;
  /** Number of bytes to skip before writing the first output row. */
  byteOffset?: number;
  /** Number of bytes between the starts of adjacent output rows. */
  byteStride?: number;
};

/** Options for materializing one {@link GPUDataEvaluator}. */
export type GPUDataEvaluatorEvaluateOptions = {
  /** Execution scope supplied by GPUEvaluationScope.evaluate(). @internal */
  scope?: GPUEvaluationScope;
  /** Name assigned to the materialized single-chunk `GPUVector`. */
  name?: string;
  /** Memory format for the materialized `GPUVector`. Defaults to the evaluator layout. */
  format?: GPUVectorFormat;
  /** Whether to expose the materialized buffer through an interleaved `GPUVector` view. */
  interleaved?:
    | boolean
    | {
        /** Attribute views stored in each interleaved row. */
        attributes?: BufferAttributeLayout[];
      };
};

/** Options for adapting one existing `GPUData` chunk into a {@link GPUDataEvaluator}. */
export type GPUDataEvaluatorFromGPUDataOptions = {
  /** Optional debug name used by {@link GPUDataEvaluator.toString}. */
  id?: string;
};

/** Options for adapting one existing {@link GPUDataView} into an evaluator. */
export type GPUDataEvaluatorFromGPUDataViewOptions = {
  /** Optional debug name used by {@link GPUDataEvaluator.toString}. */
  id?: string;
};

/** Properties used to construct one {@link GPUDataEvaluator}. */
export type GPUDataEvaluatorProps = {
  /** Optional debug name used by {@link GPUDataEvaluator.toString}. */
  id?: string;
  /** Scalar element type for every stored value. */
  type: SignedDataType;
  /** Number of scalar elements in each logical row. */
  size: number;
  /** Number of bytes to skip before reading the first element.
   * @default 0
   */
  offset?: number;
  /** Number of bytes between the starts of adjacent rows.
   * @default ValueType.BYTES_PER_ELEMENT * size
   */
  stride?: number;
  /** Whether integer values should be normalized when read as float vertex attributes. */
  normalized?: boolean;
  /** CPU buffer that initializes the evaluator, required unless another source is supplied. */
  value?: TypedArray;
  /** External GPU buffer that backs this evaluator and is not owned by it. */
  buffer?: Buffer | DynamicBuffer;
  /** External GPUData chunk that backs this evaluator and is not owned by it. */
  gpuData?: GPUData;
  /** Optional memory format preserved for GPUVector interop. */
  format?: GPUVectorFormat;
  /** Start indices when this evaluator represents flattened variable-length values. */
  startIndices?: GPUDataEvaluator;
  /** Original variable-length format used to preserve list kind across value transforms. */
  segmentedFormat?: VertexList | ValueList;
  /** Lazy operation or evaluator whose output initializes this evaluator. */
  source?: Operation | GPUDataEvaluator | null;
  /** Whether every row should read the same value. */
  isConstant?: boolean;
  /** Number of logical rows, inferred for constants and CPU-backed tables when omitted. */
  length?: number;
};

/**
 * Device-agnostic 2D numeric evaluator used by lazy GPGPU operations.
 *
 * @remarks
 * A `GPUDataEvaluator` describes exactly one logical `GPUData` chunk, a CPU value source, or a
 * deferred operation output. It does not allocate or run GPU work until
 * {@link GPUDataEvaluator.evaluate} is called. Use `GPUVectorEvaluator` when one transform should
 * be applied independently across every `GPUData` chunk in a `GPUVector`.
 */
export class GPUDataEvaluator {
  /** Maximum number of inactive evaluator buffers cached per device. */
  static get bufferPoolSize(): number {
    return bufferPool.poolSize;
  }

  static set bufferPoolSize(poolSize: number) {
    if (!Number.isSafeInteger(poolSize) || poolSize < 0) {
      throw new Error('GPUDataEvaluator.bufferPoolSize must be a non-negative safe integer');
    }
    bufferPool.poolSize = poolSize;
    // Lowering the limit must release buffers that are already cached.
    bufferPool.purge();
  }

  /** Scalar element type for each stored value. */
  readonly type: SignedDataType;
  /** Number of scalar elements in each logical row. */
  readonly size: number;
  /** Number of bytes to skip before reading the first element. */
  get offset(): number {
    return this._offset;
  }
  /** Number of bytes between the starts of adjacent rows. */
  get stride(): number {
    return this._stride;
  }
  /** Whether integer values should be normalized when read as float vertex attributes. */
  readonly normalized: boolean;
  /** Whether all rows share the same value. */
  readonly isConstant: boolean;
  /** Number of logical rows. */
  readonly length: number;
  /** Total bytes needed for the table storage. */
  get byteLength(): number {
    return this._byteLength;
  }
  /** TypedArray constructor for CPU representation, derived from {@link GPUDataEvaluator.type}. */
  readonly ValueType: TypedArrayConstructor;
  /** Operation or evaluator whose output initializes this evaluator. */
  readonly source: Operation | GPUDataEvaluator | null = null;
  /** Optional memory format preserved for GPUVector interop. */
  readonly format?: GPUVectorFormat;
  /** Start indices when this evaluator represents flattened variable-length values. */
  readonly startIndices?: GPUDataEvaluator;
  /** Original variable-length format used to preserve list kind across value transforms. */
  readonly segmentedFormat?: VertexList | ValueList;

  /** User-assigned id for easy debugging. */
  protected _id?: string;
  /** Whether {@link GPUDataEvaluator.destroy} has been called. */
  protected _destroyed: boolean = false;
  private _evaluationScope?: GPUEvaluationScope;

  /** CPU buffer, either provided by the user or read back from the GPU. */
  protected _value?: TypedArray;
  /** Physical byte offset of the first row in the current buffer. */
  private _offset: number;
  /** Physical byte stride between rows in the current buffer. */
  private _stride: number;
  /** Number of bytes occupied by the current row layout, excluding its initial offset. */
  private _byteLength: number;
  /** Materialized GPU resource backing this evaluator. */
  private _gpuVector?: GPUVector;
  /** Whether this evaluator owns its backing GPU buffer or only borrows another resource's buffer. */
  private _bufferOwnership: GPUDataEvaluatorBufferOwnership = 'owned';
  /** Borrowed output storage applied when a deferred operation is next evaluated. */
  private _targetBuffer?: Required<GPUDataEvaluatorTargetBuffer>;
  /** Whether this evaluator created and owns its start-index evaluator. */
  private _ownsStartIndices = false;

  /**
   * Constructs one evaluator from a CPU array.
   *
   * Plain JavaScript arrays are converted to typed arrays using `type` or `float32` by default.
   * `Float64Array` inputs are reinterpreted as `uint32` pairs so they can be consumed by GPU
   * operations such as {@link fround}.
   *
   * @param value - CPU values laid out as contiguous rows.
   * @param props - Scalar type and row layout metadata for `value`.
   * @returns One lazy evaluator backed by the provided CPU values.
   */
  static fromArray(
    value: TypedArray | number[],
    {
      type,
      size = 1,
      offset = 0,
      stride = 0,
      normalized = false
    }: Partial<Pick<GPUDataEvaluatorProps, 'type' | 'size' | 'offset' | 'stride' | 'normalized'>>
  ): GPUDataEvaluator {
    let resolvedType = type;
    let typedValue: TypedArray;
    if (Array.isArray(value)) {
      resolvedType = resolvedType || 'float32';
      const ArrayType = getTypedArrayFromDataType(resolvedType);
      typedValue = new ArrayType(value) as TypedArray;
    } else if (value instanceof Float64Array) {
      // This is not really supported by GPU buffer, treat it as 2 uints
      resolvedType = 'uint32';
      size *= 2;
      offset *= 2;
      stride *= 2;
      typedValue = new Uint32Array(value.buffer, value.byteOffset, value.byteLength / 4);
    } else {
      resolvedType = resolvedType || getDataTypeFromTypedArray(value);
      typedValue = value;
    }
    const id = `<${resolvedType} * ${size}>`;
    return new GPUDataEvaluator({
      id,
      type: resolvedType,
      size,
      offset,
      stride,
      normalized,
      value: typedValue
    });
  }

  /**
   * Constructs one constant evaluator whose single row is broadcast across non-constant inputs.
   *
   * @param value - Scalar or row value.
   * @param type - Scalar element type used for the CPU representation.
   * @returns One lazy evaluator backed by the constant CPU row.
   */
  static fromConstant(
    value: number | number[],
    type: SignedDataType = 'float32'
  ): GPUDataEvaluator {
    const ArrayType = getTypedArrayFromDataType(type);
    let id: string;
    if (!Array.isArray(value)) {
      id = String(value);
      value = [value];
    } else {
      id = `[${value.join(',')}]`;
    }
    return new GPUDataEvaluator({
      id,
      isConstant: true,
      type,
      size: value.length,
      value: new ArrayType(value)
    });
  }

  /**
   * Creates one evaluator view over an existing `GPUData` chunk.
   *
   * @param data - Fixed-width or variable-length `GPUData` chunk to borrow.
   * @param options - Optional debug metadata for the borrowed chunk.
   * @returns One lazy evaluator that borrows `data.buffer`.
   */
  static fromGPUData(
    data: GPUData,
    options: GPUDataEvaluatorFromGPUDataOptions = {}
  ): GPUDataEvaluator {
    if (
      data.format &&
      (isVertexListGPUVectorFormat(data.format) || isValueListGPUVectorFormat(data.format))
    ) {
      const evaluator = makeGPUDataEvaluatorFromSegmentedGPUData(data, options);
      evaluator._ownsStartIndices = true;
      return evaluator;
    }
    validateFixedWidthGPUData(data);
    const view = new GPUDataView({
      buffer: data.buffer,
      format: data.format as VertexFormat,
      length: data.length,
      byteOffset: data.byteOffset,
      byteStride: data.byteStride
    });
    return new GPUDataEvaluator({
      ...getGPUDataEvaluatorPropsFromGPUDataView(view),
      id: options.id,
      gpuData: data
    });
  }

  /**
   * Creates one evaluator over an existing borrowed fixed-width strided data view.
   *
   * @param view - Physical value view to borrow without copying.
   * @param options - Optional debug metadata for the borrowed view.
   * @returns One evaluator preserving the view's format, offset, stride, and length.
   */
  static fromGPUDataView(
    view: GPUDataView,
    options: GPUDataEvaluatorFromGPUDataViewOptions = {}
  ): GPUDataEvaluator {
    return new GPUDataEvaluator({
      ...getGPUDataEvaluatorPropsFromGPUDataView(view),
      id: options.id,
      buffer: view.buffer
    });
  }

  /**
   * Creates one evaluator from explicit row layout and source information.
   *
   * Prefer {@link GPUDataEvaluator.fromArray} or {@link GPUDataEvaluator.fromConstant} for CPU-backed tables.
   *
   * @param props - Row layout and one value, buffer, GPUData, or deferred source.
   */
  constructor(props: GPUDataEvaluatorProps) {
    const {
      id,
      value,
      buffer,
      gpuData,
      format,
      startIndices,
      segmentedFormat,
      source = null,
      isConstant = false
    } = props;
    if (!source && !value && !buffer && !gpuData) {
      throw new Error('GPUDataEvaluator must have a value source');
    }
    let {type, size, offset, stride, normalized, length} = props;
    if (source instanceof GPUDataEvaluator) {
      type = type ?? source.type;
      size = size ?? source.size;
      offset = offset ?? source.offset;
      stride = stride ?? source.stride;
      normalized = normalized ?? source.normalized;
      length = length ?? source.length;
    } else {
      size = size ?? 1;
      offset = offset ?? 0;
      normalized = normalized ?? false;
      length = isConstant ? 1 : length;
    }
    if (!type) {
      throw new Error('GPUDataEvaluator: type not defined');
    }

    this._id = id;
    this.type = type;
    this.size = size;
    this.ValueType = getTypedArrayFromDataType(this.type);
    this._offset = offset;
    this._stride = stride || this.ValueType.BYTES_PER_ELEMENT * size;
    this.normalized = normalized;
    this.source = source;
    this.format = format;
    this.startIndices =
      startIndices ?? (source instanceof GPUDataEvaluator ? source.startIndices : undefined);
    this.segmentedFormat =
      segmentedFormat ?? (source instanceof GPUDataEvaluator ? source.segmentedFormat : undefined);
    if (length === undefined) {
      if (isConstant) {
        length = 1;
      } else {
        if (!value) {
          throw new Error('GPUDataEvaluator: length not defined');
        }
        length = Math.ceil(value.byteLength / this.stride);
      }
    }
    this.isConstant = isConstant;
    this.length = length;
    const rowByteLength = this.ValueType.BYTES_PER_ELEMENT * this.size;
    this._byteLength = length === 0 ? 0 : (length - 1) * this.stride + rowByteLength;
    this._value = value;
    this._bufferOwnership =
      source instanceof GPUDataEvaluator || buffer || gpuData ? 'borrowed' : 'owned';
    if (gpuData) {
      this._gpuVector = new GPUVector({
        type: 'data',
        name: this._id ?? 'data',
        format: gpuData.format,
        data: [gpuData],
        stride: gpuData.stride,
        byteStride: gpuData.byteStride,
        rowByteLength: gpuData.rowByteLength
      });
    } else if (buffer) {
      this._gpuVector = this.createGPUVectorView({
        buffer,
        name: this._id,
        format: this.format
      });
    }
  }

  /** CPU-side typed array, when available. */
  get value(): TypedArray | undefined {
    return this._value || (this.source instanceof GPUDataEvaluator ? this.source.value : undefined);
  }

  /** Whether a single-chunk `GPUVector` has been materialized for this evaluator. */
  get evaluated(): boolean {
    return Boolean(this._gpuVector);
  }

  /** Returns metadata without evaluating or reading GPU resources. */
  getInspection(): GPUEvaluatorInspection {
    return inspectEvaluators([this]);
  }

  /** Optional debug id. */
  get id(): string | undefined {
    return this._id;
  }

  /** Materialized single-chunk `GPUVector` for this evaluator. */
  get gpuVector(): GPUVector {
    if (!this._gpuVector) {
      throw new Error(`${this} not evaluated`);
    }
    return this._gpuVector;
  }

  /** Materialized GPU buffer backing this evaluator. */
  get buffer(): Buffer {
    return getBufferFromGPUVector(this.gpuVector);
  }

  /**
   * Assigns borrowed output storage for the next evaluation of a deferred operation.
   *
   * The evaluator keeps its logical output layout until evaluation starts. Evaluation then updates
   * `offset`, `stride`, and `byteLength` to describe the target buffer location.
   */
  setTargetBuffer({
    buffer,
    byteOffset = 0,
    byteStride = this.stride
  }: GPUDataEvaluatorTargetBuffer): void {
    this.assertScopeAccess();
    if (this._destroyed) {
      throw new Error(`GPUDataEvaluator ${this} already destroyed`);
    }
    if (this._gpuVector) {
      throw new Error(`GPUDataEvaluator ${this} already evaluated`);
    }
    if (!this.source || this.source instanceof GPUDataEvaluator) {
      throw new Error('GPUDataEvaluator target buffers require a deferred operation source');
    }
    this._targetBuffer = {buffer, byteOffset, byteStride};
  }

  /**
   * Materializes this evaluator on a device and returns the requested output format.
   *
   * If the evaluator is operation-backed, dependencies are evaluated first and then the backend
   * operation writes into a cached GPU buffer.
   *
   * @param device - Device used to materialize the evaluator.
   * @param options - Output view metadata for the materialized single-chunk `GPUVector`.
   * @returns The cached or newly materialized single-chunk `GPUVector`.
   */
  async evaluate(
    device: Device,
    options: GPUDataEvaluatorEvaluateOptions = {}
  ): Promise<GPUVector> {
    if (this._destroyed) {
      throw new Error(`GPUDataEvaluator ${this} already destroyed`);
    }
    this.assertScopeAccess(options.scope);
    if (options.scope) {
      options.scope.assertEvaluating(device);
      if (!this._evaluationScope) {
        const hadOutput = Boolean(this._gpuVector);
        const originalLayout = {
          offset: this._offset,
          stride: this._stride,
          byteLength: this._byteLength,
          ownership: this._bufferOwnership,
          target: this._targetBuffer
        };
        this._evaluationScope = options.scope;
        options.scope.retain(submitted => {
          this._evaluationScope = undefined;
          if (!submitted && !hadOutput && this._gpuVector) {
            if (this._bufferOwnership === 'owned') {
              bufferPool.recycle(getBufferFromGPUVector(this._gpuVector));
            }
            this._gpuVector = undefined;
          }
          if (!submitted && !hadOutput) {
            this._offset = originalLayout.offset;
            this._stride = originalLayout.stride;
            this._byteLength = originalLayout.byteLength;
            this._bufferOwnership = originalLayout.ownership;
            this._targetBuffer = originalLayout.target;
          }
        });
      }
    }
    if (this._gpuVector) {
      if (options.scope && this.source instanceof GPUDataEvaluator) {
        // An existing alias borrows its source allocation; retain the owner too.
        await this.source.evaluate(device, {scope: options.scope});
      }
      if (options.scope && this.buffer.device !== device) {
        throw new Error('Evaluator buffer belongs to a different device');
      }
      return this._gpuVector;
    }

    let buffer: Buffer;
    if (this.source instanceof GPUDataEvaluator) {
      const sourceGPUVector = await this.source.evaluate(device, {scope: options.scope});
      this._gpuVector = this.createGPUVectorView({
        ...options,
        buffer: getBufferFromGPUVector(sourceGPUVector)
      });
      return this._gpuVector;
    }

    buffer = this._getEvaluationBuffer(device);
    if (this._value) {
      buffer.write(this._value);
    } else {
      let result;
      try {
        result = await this.source!.execute(device, buffer, options.scope);
      } catch (error) {
        if (options.scope && this._bufferOwnership === 'owned') bufferPool.recycle(buffer);
        throw error;
      }
      if (!result.success) {
        if (options.scope && this._bufferOwnership === 'owned') bufferPool.recycle(buffer);
        throw result.error || new Error(`${this.source} evaluation failed`);
      }
      if (result.value) {
        this._value = result.value;
      }
    }
    this._gpuVector = this.createGPUVectorView({...options, buffer});
    return this._gpuVector;
  }

  /** Materializes this evaluator synchronously and returns the requested output format. */
  evaluateSync(device: Device, options: GPUDataEvaluatorEvaluateOptions = {}): GPUVector {
    if (options.scope) throw new Error('Use scope.evaluate() for deferred submission');
    this.assertScopeAccess();
    if (this._destroyed) {
      throw new Error(`GPUDataEvaluator ${this} already destroyed`);
    }
    if (this._gpuVector) {
      return this._gpuVector;
    }

    let buffer: Buffer;
    if (this.source instanceof GPUDataEvaluator) {
      const sourceGPUVector = this.source.evaluateSync(device);
      this._gpuVector = this.createGPUVectorView({
        ...options,
        buffer: getBufferFromGPUVector(sourceGPUVector)
      });
      return this._gpuVector;
    }

    buffer = this._getEvaluationBuffer(device);
    if (this._value) {
      buffer.write(this._value);
    } else {
      const result = this.source!.executeSync(device, buffer);
      if (!result.success) {
        throw result.error || new Error(`${this.source} evaluation failed`);
      }
      if (result.value) {
        this._value = result.value;
      }
    }
    this._gpuVector = this.createGPUVectorView({...options, buffer});
    return this._gpuVector;
  }

  /** Creates a single-chunk `GPUVector` view over a materialized backing buffer. */
  private createGPUVectorView(
    options: GPUDataEvaluatorEvaluateOptions & {buffer: Buffer | DynamicBuffer}
  ): GPUVector {
    const name = options.name ?? this._id ?? 'vector';
    const format =
      options.format ?? this.format ?? tryGetVertexFormat(this.type, this.size, this.normalized);

    if (options.interleaved) {
      if (this.startIndices) {
        throw new Error('GPUDataEvaluator cannot materialize segmented data as interleaved rows');
      }
      const attributes =
        typeof options.interleaved === 'object' && options.interleaved.attributes
          ? options.interleaved.attributes
          : getInterleavedAttributes(this);
      return new GPUVector({
        type: 'interleaved',
        name,
        buffer: options.buffer,
        format: options.format ?? this.format,
        length: this.length,
        byteOffset: this.offset,
        byteStride: this.stride,
        attributes,
        ownsBuffer: false
      });
    }

    if (this.startIndices && this.segmentedFormat) {
      if (!format) {
        throw new Error('GPUDataEvaluator cannot determine a segmented output element format');
      }
      const valueOffsets = getStartIndicesValue(this.startIndices, this.length);
      const segmentedFormat = makeSegmentedGPUVectorFormat(this.segmentedFormat, format);
      const data = new GPUData({
        buffer: options.buffer,
        format: segmentedFormat,
        length: valueOffsets.length - 1,
        valueLength: this.length,
        stride: this.size,
        byteOffset: this.offset,
        byteStride: this.stride,
        rowByteLength: this.ValueType.BYTES_PER_ELEMENT * this.size,
        valueOffsets,
        valueByteLength: this.byteLength,
        ownsBuffer: false
      });
      return new GPUVector({
        type: 'data',
        name,
        format: segmentedFormat,
        data: [data],
        ownsData: false
      });
    }

    return new GPUVector({
      type: 'buffer',
      name,
      buffer: options.buffer,
      format,
      length: this.length,
      stride: this.size,
      byteOffset: this.offset,
      byteStride: this.stride,
      rowByteLength: this.ValueType.BYTES_PER_ELEMENT * this.size,
      ownsBuffer: false
    });
  }

  /** Selects assigned output storage or allocates owned storage for one evaluation. */
  private _getEvaluationBuffer(device: Device): Buffer {
    const target = this._targetBuffer;
    if (!target) {
      // CPU uploads include the entire view, including leading/trailing layout padding.
      return bufferPool.createOrReuse(
        device,
        Math.max(this.offset + this.byteLength, this._value?.byteLength ?? 0)
      );
    }

    if (target.buffer.device !== device) {
      throw new Error('GPUDataEvaluator target buffer belongs to a different device');
    }

    const rowByteLength = this.ValueType.BYTES_PER_ELEMENT * this.size;
    const targetByteLength =
      this.length === 0 ? 0 : (this.length - 1) * target.byteStride + rowByteLength;
    if (target.byteOffset + targetByteLength > target.buffer.byteLength) {
      throw new Error('GPUDataEvaluator target buffer is too small for the output layout');
    }

    this._offset = target.byteOffset;
    this._stride = target.byteStride;
    this._byteLength = targetByteLength;
    this._bufferOwnership = 'borrowed';
    this._targetBuffer = undefined;
    return target.buffer;
  }

  /**
   * Reads evaluator data back to the CPU.
   *
   * This is intended for debugging and validation. Tightly packed rows return a typed-array view;
   * strided rows are copied into a compact typed array.
   *
   * @param startRow - Inclusive first row to read.
   * @param endRow - Exclusive last row to read.
   * @returns CPU values for the requested row range.
   */
  async readValue(startRow: number = 0, endRow?: number): Promise<TypedArray> {
    this.assertScopeAccess();
    const {ValueType} = this;
    const {size, offset, stride, length} = this;
    const width = ValueType.BYTES_PER_ELEMENT * size;
    endRow = endRow ?? length;
    startRow = Math.max(0, Math.min(length, startRow));
    endRow = Math.max(startRow, Math.min(length, endRow));

    if (this._value) {
      return getRowsFromValue(this, this._value, startRow, endRow);
    }

    const rowCount = endRow - startRow;
    if (rowCount === 0) {
      return new ValueType(0) as TypedArray;
    }

    const byteOffset = offset + startRow * stride;
    const byteLength = stride === width ? rowCount * width : (rowCount - 1) * stride + width;
    const bytes = await this.buffer.readAsync(byteOffset, byteLength);
    const value = new ValueType(
      bytes.buffer as ArrayBuffer,
      bytes.byteOffset,
      bytes.byteLength / ValueType.BYTES_PER_ELEMENT
    );

    if (stride === width) {
      return value;
    }

    const compactBytes = new Uint8Array(width * rowCount);
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
      const sourceByteOffset = rowIndex * stride;
      compactBytes.set(
        bytes.subarray(sourceByteOffset, sourceByteOffset + width),
        rowIndex * width
      );
    }
    return new ValueType(compactBytes.buffer);
  }

  /** Loads the complete backing buffer into the CPU value cache for CPU operation handlers. @internal */
  async ensureCPUValue(): Promise<TypedArray> {
    this.assertScopeAccess();
    const existingValue = this.value;
    if (existingValue) {
      return existingValue;
    }
    const bytes = await this.buffer.readAsync(0, this.offset + this.byteLength);
    if (bytes.byteLength % this.ValueType.BYTES_PER_ELEMENT !== 0) {
      throw new Error(`${this} backing buffer byte length is not aligned to its scalar type`);
    }
    const copiedBytes = bytes.slice();
    this._value = new this.ValueType(
      copiedBytes.buffer,
      copiedBytes.byteOffset,
      copiedBytes.byteLength / this.ValueType.BYTES_PER_ELEMENT
    ) as TypedArray;
    return this._value;
  }

  /** Loads the complete backing buffer from the already-present CPU value cache or throws. @internal */
  ensureCPUValueSync(): TypedArray {
    this.assertScopeAccess();
    const existingValue = this.value;
    if (existingValue) {
      return existingValue;
    }
    throw new Error(`${this} CPU value is not available for synchronous evaluation`);
  }

  private assertScopeAccess(scope?: GPUEvaluationScope): void {
    if (this._evaluationScope && this._evaluationScope !== scope) {
      throw new Error('Evaluator is retained by an unsubmitted scope');
    }
  }

  /** Returns the debug id, source description, or class name. */
  toString(): string {
    return this._id ?? this.source?.toString() ?? this.constructor.name;
  }

  /**
   * Clears cached results after an input changes, without changing its fixed layout.
   * Does not propagate to consumers. Caller-owned input/target buffers remain borrowed.
   * Call only when no evaluation or readback is in flight.
   */
  invalidate(): void {
    this.assertScopeAccess();
    if (this._destroyed) throw new Error('Cannot invalidate a destroyed evaluator');
    if (this.source || this._bufferOwnership === 'borrowed') this._value = undefined;
    // A buffer-backed leaf keeps its source buffer. Only its readback cache is stale.
    if (!this.source && this._bufferOwnership === 'borrowed') return;
    if (this._gpuVector) {
      const buffer = getBufferFromGPUVector(this._gpuVector);
      if (this._bufferOwnership === 'owned') bufferPool.recycle(buffer);
      else if (!(this.source instanceof GPUDataEvaluator)) {
        // Preserve the explicit borrowed destination and its layout on the next evaluation.
        this._targetBuffer = {buffer, byteOffset: this.offset, byteStride: this.stride};
      }
      this._gpuVector = undefined;
    }
  }

  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  /** Releases cached GPU storage owned by this evaluator and prevents future evaluation. */
  destroy(): void {
    this.assertScopeAccess();
    if (this._ownsStartIndices) {
      this.startIndices?.destroy();
    }
    if (this._gpuVector) {
      if (this._bufferOwnership === 'owned') {
        bufferPool.recycle(getBufferFromGPUVector(this._gpuVector));
      }
      this._gpuVector = undefined;
    }
    this._targetBuffer = undefined;
    this._destroyed = true;
  }
}

function getRowsFromValue(
  table: GPUDataEvaluator,
  value: TypedArray,
  startRow: number,
  endRow: number
): TypedArray {
  const {ValueType, size, offset, stride} = table;
  const valueStride = stride / ValueType.BYTES_PER_ELEMENT;
  const valueOffset = offset / ValueType.BYTES_PER_ELEMENT;
  const rowCount = endRow - startRow;

  if (valueStride === size) {
    const startIndex = valueOffset + startRow * valueStride;
    return value.subarray(startIndex, startIndex + rowCount * size) as TypedArray;
  }

  const result = new ValueType(rowCount * size) as TypedArray;
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
    const sourceStart = valueOffset + (startRow + rowIndex) * valueStride;
    result.set(value.subarray(sourceStart, sourceStart + size), rowIndex * size);
  }
  return result;
}

/** Input accepted by operations that normalize one fixed-width value or constant into an evaluator. */
export type GPUDataEvaluatorInput = GPUDataEvaluator | GPUData | GPUDataView | number | number[];

/**
 * Returns one evaluator, adapting GPU data and constant inputs when needed.
 *
 * @param input - Existing evaluator, fixed-width GPU data, or a scalar or row constant.
 * @returns One `GPUDataEvaluator` for GPGPU operations.
 */
export function getGPUDataEvaluator(input: GPUDataEvaluatorInput): GPUDataEvaluator {
  if (input instanceof GPUDataEvaluator) {
    return input;
  }
  if (typeof input === 'number' || Array.isArray(input)) {
    return GPUDataEvaluator.fromConstant(input);
  }
  if (input instanceof GPUData) {
    return GPUDataEvaluator.fromGPUData(input);
  }
  if (input instanceof GPUDataView) {
    return GPUDataEvaluator.fromGPUDataView(input);
  }
  throw new Error(
    'getGPUDataEvaluator() requires GPUDataEvaluator, GPUData, GPUDataView, number, or number[]'
  );
}

/**
 * Returns the source format when it exactly matches a requested evaluator layout.
 *
 * @param input - Evaluator whose preserved format should be checked.
 * @param type - Required scalar element type.
 * @param size - Required scalar component count.
 * @param normalized - Required normalized integer interpretation.
 * @returns The compatible source format, or `undefined` when the layout changes.
 */
export function getCompatibleGPUDataEvaluatorFormat(
  input: GPUDataEvaluator,
  type: SignedDataType,
  size: number,
  normalized: boolean = false
): GPUVectorFormat | undefined {
  const expectedFormat = tryGetVertexFormat(type, size, normalized);
  return input.format === expectedFormat ? input.format : undefined;
}

function validateFixedWidthGPUData(data: GPUData): void {
  if (!data.format) {
    throw new Error('GPUDataEvaluator.fromGPUData() requires GPUData format metadata');
  }
  if (isVertexListGPUVectorFormat(data.format) || isValueListGPUVectorFormat(data.format)) {
    throw new Error('GPUDataEvaluator.fromGPUData() does not support variable-length input');
  }
  const formatInfo = getGPUVectorFormatInfo(data.format);
  const expectedRowByteLength = formatInfo.byteLength;
  if (data.rowByteLength !== expectedRowByteLength) {
    throw new Error(
      `GPUDataEvaluator.fromGPUData() requires rowByteLength ${expectedRowByteLength} for GPUData`
    );
  }
}

function makeGPUDataEvaluatorFromSegmentedGPUData(
  data: GPUData,
  options: GPUDataEvaluatorFromGPUDataOptions
): GPUDataEvaluator {
  const format = data.format;
  if (!format || (!isVertexListGPUVectorFormat(format) && !isValueListGPUVectorFormat(format))) {
    throw new Error('GPUDataEvaluator.fromGPUData() requires variable-length format metadata');
  }

  const formatInfo = getGPUVectorFormatInfo(format);
  if (data.rowByteLength !== formatInfo.byteLength) {
    throw new Error(
      `GPUDataEvaluator.fromGPUData() requires rowByteLength ${formatInfo.byteLength} for GPUData`
    );
  }
  if (data.byteStride !== data.rowByteLength) {
    throw new Error('GPUDataEvaluator.fromGPUData() requires packed variable-length input');
  }

  const valueOffsets = data.valueOffsets;
  if (!valueOffsets) {
    throw new Error('GPUDataEvaluator.fromGPUData() requires variable-length value offsets');
  }
  validateSegmentedValueOffsets(valueOffsets, data.length, data.valueLength);

  const id = options.id ?? 'data';
  const startIndices = new GPUDataEvaluator({
    id: `${id}.startIndices`,
    type: 'sint32',
    size: 1,
    value: valueOffsets
  });
  return new GPUDataEvaluator({
    id,
    type: formatInfo.signedDataType,
    size: formatInfo.components,
    offset: data.byteOffset,
    stride: data.byteStride,
    length: data.valueLength,
    normalized: formatInfo.normalized,
    gpuData: data,
    format: formatInfo.elementFormat,
    startIndices,
    segmentedFormat: format
  });
}

function validateSegmentedValueOffsets(
  valueOffsets: Int32Array,
  rowCount: number,
  valueLength: number
): void {
  if (valueOffsets.length !== rowCount + 1) {
    throw new Error('GPUDataEvaluator.fromGPUData() requires one value offset per row boundary');
  }
  if (valueOffsets[0] !== 0) {
    throw new Error(
      'GPUDataEvaluator.fromGPUData() requires chunk-local value offsets starting at 0'
    );
  }
  let previousValueOffset = 0;
  for (const valueOffset of valueOffsets) {
    if (valueOffset < previousValueOffset) {
      throw new Error('GPUDataEvaluator.fromGPUData() requires non-decreasing value offsets');
    }
    previousValueOffset = valueOffset;
  }
  if (previousValueOffset !== valueLength) {
    throw new Error(
      'GPUDataEvaluator.fromGPUData() requires the final value offset to match valueLength'
    );
  }
}

function getStartIndicesValue(startIndices: GPUDataEvaluator, valueLength: number): Int32Array {
  const valueOffsets = startIndices.value;
  if (!(valueOffsets instanceof Int32Array)) {
    throw new Error(
      'GPUDataEvaluator segmented start indices must be CPU-accessible sint32 values'
    );
  }
  validateSegmentedValueOffsets(valueOffsets, startIndices.length - 1, valueLength);
  return valueOffsets;
}

function makeSegmentedGPUVectorFormat(
  sourceFormat: VertexList | ValueList,
  elementFormat: GPUVectorFormat
): VertexList | ValueList {
  const resolvedElementFormat = getGPUVectorFormatInfo(elementFormat).elementFormat;
  return isVertexListGPUVectorFormat(sourceFormat)
    ? `vertex-list<${resolvedElementFormat}>`
    : `value-list<${resolvedElementFormat}>`;
}

function getGPUDataEvaluatorPropsFromGPUDataView(
  view: GPUDataView
): Pick<
  GPUDataEvaluatorProps,
  'type' | 'size' | 'offset' | 'stride' | 'normalized' | 'length' | 'format'
> {
  const formatInfo = getGPUVectorFormatInfo(view.format);
  const ValueType = getTypedArrayFromDataType(formatInfo.signedDataType);
  const evaluatorRowByteLength = ValueType.BYTES_PER_ELEMENT * formatInfo.components;
  if (formatInfo.byteLength !== evaluatorRowByteLength) {
    throw new Error(
      `GPUDataEvaluator does not support packed vertex format ${view.format}: ` +
        `${formatInfo.byteLength} physical bytes cannot expose ${formatInfo.components} ` +
        `${formatInfo.signedDataType} components`
    );
  }
  if (
    view.byteOffset % ValueType.BYTES_PER_ELEMENT !== 0 ||
    view.byteStride % ValueType.BYTES_PER_ELEMENT !== 0
  ) {
    throw new Error(
      `GPUDataEvaluator requires ${view.format} offset and stride aligned to ${ValueType.BYTES_PER_ELEMENT} bytes`
    );
  }
  return {
    type: formatInfo.signedDataType,
    size: formatInfo.components,
    offset: view.byteOffset,
    stride: view.byteStride,
    normalized: formatInfo.normalized,
    length: view.length,
    format: view.format
  };
}

/** Returns the concrete Buffer for a GPUVector, unwrapping DynamicBuffer when needed. */
function getBufferFromGPUVector(vector: GPUVector): Buffer {
  const buffer = getSingleGPUVectorData(vector).buffer;
  return buffer instanceof DynamicBuffer ? buffer.buffer : buffer;
}

function getSingleGPUVectorData(vector: GPUVector) {
  const [data, ...remainingData] = vector.data;
  if (!data || remainingData.length > 0) {
    throw new Error(`GPUDataEvaluator requires exactly one GPUData chunk for "${vector.name}"`);
  }
  return data;
}

function getInterleavedAttributes(evaluator: GPUDataEvaluator): BufferAttributeLayout[] {
  const attributes: BufferAttributeLayout[] = [];
  collectInterleavedAttributes(evaluator, attributes, {byteOffset: 0});
  return attributes;
}

function collectInterleavedAttributes(
  evaluator: GPUDataEvaluator,
  attributes: BufferAttributeLayout[],
  state: {byteOffset: number}
): void {
  const source = evaluator.source;
  if (source && !(source instanceof GPUDataEvaluator) && source.name === 'interleave') {
    for (const input of Object.values(source.inputs)) {
      if (input instanceof GPUDataEvaluator) {
        collectInterleavedAttributes(input, attributes, state);
      }
    }
    return;
  }

  attributes.push({
    attribute: evaluator.id ?? evaluator.toString(),
    format: getVertexFormat(evaluator.type, evaluator.size, evaluator.normalized),
    byteOffset: state.byteOffset
  });
  state.byteOffset += evaluator.ValueType.BYTES_PER_ELEMENT * evaluator.size;
}

function getVertexFormat(
  type: SignedDataType,
  size: number,
  normalized: boolean = false
): VertexFormat {
  if (size < 1 || size > 4) {
    throw new Error(`Cannot synthesize a GPUVector vertex format with ${size} components`);
  }
  // Binary16 RGB has no vertex format; retain byte-identical packed storage for compute readers.
  if (type === 'float16' && size === 3 && !normalized) return 'uint16x3-webgl';
  let baseFormat: string = type;
  if (normalized) {
    switch (type) {
      case 'uint8':
        baseFormat = 'unorm8';
        break;
      case 'sint8':
        baseFormat = 'snorm8';
        break;
      case 'uint16':
        baseFormat = 'unorm16';
        break;
      case 'sint16':
        baseFormat = 'snorm16';
        break;
      case 'float32':
        baseFormat = 'float32';
        break;
      default:
        throw new Error(`Unsupported normalized vertex format for ${type}`);
    }
  }
  if (
    (baseFormat === 'uint8' ||
      baseFormat === 'sint8' ||
      baseFormat === 'uint16' ||
      baseFormat === 'sint16' ||
      baseFormat === 'unorm8' ||
      baseFormat === 'snorm8' ||
      baseFormat === 'unorm16' ||
      baseFormat === 'snorm16') &&
    size === 3
  ) {
    return `${baseFormat}x3-webgl` as VertexFormat;
  }
  return `${baseFormat}${size === 1 ? '' : `x${size}`}` as VertexFormat;
}

function tryGetVertexFormat(
  type: SignedDataType,
  size: number,
  normalized: boolean = false
): VertexFormat | undefined {
  return size >= 1 && size <= 4 ? getVertexFormat(type, size, normalized) : undefined;
}
