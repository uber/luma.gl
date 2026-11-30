// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core';
import {
  GPUCommandOperation,
  type GPUCommandOperationContext,
  type GPUCommandOperationProps
} from '../gpu-core/gpu-command-operation';
import type {GPUGraphOperation} from '../gpu-core/gpu-operation-definition';
import {GPURasterBandMath, type GPURasterBandMathProps} from './gpu-raster-band-math';
import {GPURasterThreshold, type GPURasterThresholdProps} from './gpu-raster-threshold';
import type {GPURasterBufferBand, GPURasterScalarFormat} from './types';

/** Named packed raster samples and optional validity, with raw nodata and calibration. */
export type GPURasterBandBinding = {
  values: string;
  validity?: string;
  noDataValue?: number;
  scale?: number;
  offset?: number;
};

/** Pointwise band math over named rasters. Each band and output has width × height rows. */
export type GPURasterBandMathOperationProps = Omit<
  GPURasterBandMathProps,
  'left' | 'right' | 'output' | 'outputValidity'
> & {
  left: GPURasterBandBinding;
  right: GPURasterBandBinding;
  output: string;
  outputValidity: string;
};

/** Produce calibrated values and their mask with the existing buffer-backed raster kernel. */
export const gpuRasterBandMath = {
  type: 'raster-band-math',
  bind({left, right, output, outputValidity, ...props}: GPURasterBandMathOperationProps) {
    const id = props.id ?? output + '-raster-band-math';
    // Both products must have distinct names before constructing the output map.
    assert(output !== outputValidity);
    const leftBand = {...left};
    const rightBand = {...right};
    return bindRasterOperation(
      id,
      [leftBand, rightBand],
      {[output]: 'float32', [outputValidity]: 'uint32'},
      props.width * props.height,
      undefined,
      context =>
        new GPURasterBandMath({
          ...props,
          id,
          left: resolveBand(context, leftBand),
          right: resolveBand(context, rightBand),
          output: resolvePackedView<'float32'>(context, output),
          outputValidity: resolvePackedView<'uint32'>(context, outputValidity)
        })
    );
  }
} as const satisfies GPUGraphOperation;

/** Classify a named raster band against a literal or a named packed float32 threshold vector. */
export type GPURasterThresholdOperationProps = Omit<
  GPURasterThresholdProps,
  'input' | 'output' | 'threshold'
> & {
  input: GPURasterBandBinding;
  output: string;
  threshold: number | readonly [number, number] | string;
};

/** Produce a mask while applying the source band’s validity, nodata and calibration rules. */
export const gpuRasterThreshold = {
  type: 'raster-threshold',
  bind({input, output, threshold, ...props}: GPURasterThresholdOperationProps) {
    const id = props.id ?? output + '-raster-threshold';
    const inputBand = {...input};
    return bindRasterOperation(
      id,
      [inputBand],
      {[output]: 'uint32'},
      props.width * props.height,
      typeof threshold === 'string' ? threshold : undefined,
      context =>
        new GPURasterThreshold({
          ...props,
          id,
          input: resolveBand(context, inputBand),
          output: resolvePackedView<'uint32'>(context, output),
          threshold:
            typeof threshold === 'string'
              ? resolvePackedView<'float32'>(context, threshold)
              : threshold
        })
    );
  }
} as const satisfies GPUGraphOperation;

function bindRasterOperation(
  id: string,
  bands: readonly GPURasterBandBinding[],
  outputs: Readonly<Record<string, GPURasterScalarFormat>>,
  length: number,
  threshold: string | undefined,
  createNodes: GPUCommandOperationProps['createNodes']
): GPUCommandOperation {
  const bandValues = bands.map(band => band.values);
  const masks = bands.flatMap(band => (band.validity === undefined ? [] : [band.validity]));
  const inputs = new Set([
    ...bandValues,
    ...masks,
    ...(threshold === undefined ? [] : [threshold])
  ]);
  const outputNames = Object.keys(outputs);
  assert(outputNames.every(name => !inputs.has(name)));
  return new GPUCommandOperation({
    id,
    ports: Object.fromEntries([...inputs, ...outputNames].map(name => [name, name])),
    contract: {
      values: [
        ...Array.from(inputs, value => ({value, access: 'read' as const})),
        ...outputNames.map(value => ({value, access: 'write' as const, shape: {length}}))
      ],
      outputs: ({getValue}) => {
        for (const name of bandValues) {
          const value = getValue(name);
          assert(
            value.type === 'vector' &&
              (value.format === 'float32' || value.format === 'uint32' || value.format === 'sint32')
          );
        }
        for (const name of masks) {
          const value = getValue(name);
          assert(value.type === 'vector' && value.format === 'uint32');
        }
        if (threshold !== undefined) {
          const value = getValue(threshold);
          assert(value.type === 'vector' && value.format === 'float32');
        }
        return Object.fromEntries(
          Object.entries(outputs).map(([name, format]) => [name, {type: 'vector', format, length}])
        );
      }
    },
    createNodes
  });
}

function resolvePackedView<Format extends GPURasterScalarFormat>(
  context: GPUCommandOperationContext,
  name: string
) {
  const vector = context.resolveVector<Format>(name);
  // The raster kernels index one packed tile. Partitioned inputs require explicit tile dispatch.
  assert(vector.data.length === 1);
  return vector.data[0];
}

function resolveBand(
  context: GPUCommandOperationContext,
  {values, validity, ...metadata}: GPURasterBandBinding
): GPURasterBufferBand {
  const view = resolvePackedView(context, values);
  // The view supplies the exact scalar format used by the same buffer.
  return {
    ...metadata,
    id: values,
    format: view.format,
    storage: {kind: 'buffer', values: view},
    validity: validity === undefined ? undefined : resolvePackedView<'uint32'>(context, validity)
  } as GPURasterBufferBand;
}
