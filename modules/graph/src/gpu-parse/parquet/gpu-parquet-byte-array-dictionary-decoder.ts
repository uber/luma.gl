// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUByteRangeGather} from '../../gpu-core/gpu-byte-range-gather';
import {GPUCommandGraph, type GPUGraphDataView} from '../../gpu-core/gpu-command-graph';
import {GPUScan} from '../../gpu-core/gpu-scan';
import {GPUUint32Gather} from '../../gpu-core/gpu-uint32-gather';
import {createTransientView} from '../../gpu-core/graph-data-view-utils';

export type GPUParquetByteArrayDictionaryDecoderProps = {
  id?: string;
  dictionary: GPUGraphDataView<'uint32'>;
  dictionaryLengths: GPUGraphDataView<'uint32'>;
  dictionaryOffsets: GPUGraphDataView<'uint32'>;
  indices: GPUGraphDataView<'uint32'>;
  outputLengths: GPUGraphDataView<'uint32'>;
  outputOffsets: GPUGraphDataView<'uint32'>;
  output: GPUGraphDataView<'uint32'>;
  dictionaryByteLength: number;
  outputByteCapacity: number;
};

/** Composes generic gathers and a scan for variable-width dictionary values. */
export class GPUParquetByteArrayDictionaryDecoder {
  readonly id: string;
  readonly props: Readonly<GPUParquetByteArrayDictionaryDecoderProps>;

  constructor(props: GPUParquetByteArrayDictionaryDecoderProps) {
    this.id = props.id ?? 'gpu-parquet-byte-array-dictionary';
    this.props = Object.freeze({...props, id: this.id});
    if (
      props.outputLengths.length < props.indices.length ||
      props.outputOffsets.length < props.indices.length
    ) {
      throw new Error(`${this.id} output metadata must contain at least indices.length rows`);
    }
  }

  addToGraph<Parameters>(graph: GPUCommandGraph<Parameters>): void {
    const sourceOffsets = createTransientView(
      graph,
      `${this.id}-source-offsets`,
      'uint32',
      this.props.indices.length
    );
    graph.add(
      new GPUUint32Gather({
        id: `${this.id}-lengths`,
        source: this.props.dictionaryLengths,
        indices: this.props.indices,
        output: this.props.outputLengths
      })
    );
    graph.add(
      new GPUUint32Gather({
        id: `${this.id}-source-offsets`,
        source: this.props.dictionaryOffsets,
        indices: this.props.indices,
        output: sourceOffsets
      })
    );
    graph.add(
      new GPUScan({
        id: `${this.id}-output-offsets`,
        input: this.props.outputLengths,
        output: this.props.outputOffsets,
        mode: 'exclusive'
      })
    );
    graph.add(
      new GPUByteRangeGather({
        id: `${this.id}-bytes`,
        source: this.props.dictionary,
        sourceOffsets,
        lengths: this.props.outputLengths,
        outputOffsets: this.props.outputOffsets,
        output: this.props.output,
        sourceByteLength: this.props.dictionaryByteLength,
        outputByteCapacity: this.props.outputByteCapacity
      })
    );
  }
}
