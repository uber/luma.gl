// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUByteRangeGather} from '../../gpu-core/gpu-byte-range-gather';
import {GPUCommandGraph, type GPUGraphDataView} from '../../gpu-core/gpu-command-graph';

export type GPUParquetPlainByteArrayDecoderProps = {
  id?: string;
  input: GPUGraphDataView<'uint32'>;
  sourceOffsets: GPUGraphDataView<'uint32'>;
  valueLengths: GPUGraphDataView<'uint32'>;
  valueOffsets: GPUGraphDataView<'uint32'>;
  output: GPUGraphDataView<'uint32'>;
  encodedByteLength: number;
  outputByteLength: number;
};

/** Adapts a PLAIN BYTE_ARRAY plan to the generic packed byte-range gather. */
export class GPUParquetPlainByteArrayDecoder {
  readonly id: string;
  readonly props: Readonly<GPUParquetPlainByteArrayDecoderProps>;

  constructor(props: GPUParquetPlainByteArrayDecoderProps) {
    this.id = props.id ?? 'gpu-parquet-plain-byte-array';
    this.props = Object.freeze({...props, id: this.id});
  }

  addToGraph<Parameters>(graph: GPUCommandGraph<Parameters>): void {
    graph.add(
      new GPUByteRangeGather({
        id: this.id,
        source: this.props.input,
        sourceOffsets: this.props.sourceOffsets,
        lengths: this.props.valueLengths,
        outputOffsets: this.props.valueOffsets,
        output: this.props.output,
        sourceByteLength: this.props.encodedByteLength,
        outputByteCapacity: this.props.outputByteLength
      })
    );
  }
}
