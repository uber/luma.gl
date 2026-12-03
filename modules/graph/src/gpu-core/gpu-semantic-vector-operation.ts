// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core/api';
import {GPUDotProductScalar} from './gpu-dot-product-scalar';
import {GPUVectorScalarMADD} from './gpu-elementwise-scalar';
import {
  createPortOperation,
  type GPUGraphOperation,
  gpuGraphOperationConfiguration
} from './gpu-operation-definition';
import type {GPUGraphOperationLoweringContext} from './gpu-graph-lowering';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationInstance, GPUGraphOperationMetadata} from './gpu-operation';
import type {GPUGraphScalar, GPUGraphVector} from './gpu-graph-value';

/** Semantic broadcast multiply-add: output = scale * input + addend. */
export class GPUGraphVectorMADD implements GPUGraphOperationInstance {
  /** Logical reads and writes for the vector multiply-add, including in-place use. */
  get contract(): GPUGraphOperationContract {
    const {input, scale, addend, output} = this.props;
    return {
      values: [
        {value: input, access: 'read'},
        {value: scale, access: 'read'},
        {value: addend, access: 'read'},
        {value: output, access: 'write', shape: {like: input}}
      ]
    };
  }
  /** Discriminator used to select the vector multiply-add lowering. */
  readonly type = 'vector-madd';
  /** ID of this vector multiply-add occurrence. */
  readonly id: string;
  /** Diagnostic workload and resources available for inspection. */
  readonly metadata: GPUGraphOperationMetadata;
  /** @deprecated Use `graph.add(gpuMultiplyAdd, props)`. */
  constructor(
    /** Configured operands and destination for this multiply-add occurrence. */
    readonly props: {
      /** Optional ID for this operation occurrence. */
      id?: string;
      /** Float32 vector multiplied by the scalar. */
      input: GPUGraphVector<'float32'>;
      /** Logical float32 scalar applied to every input row. */
      scale: GPUGraphScalar<'float32'>;
      /** Float32 vector added elementwise after scaling. */
      addend: GPUGraphVector<'float32'>;
      /** Float32 vector receiving the results. */
      output: GPUGraphVector<'float32'>;
    }
  ) {
    this.id = props.id ?? 'gpu-vector-madd';
    if (
      [props.input.length, props.addend.length, props.output.length]
        .filter(length => length !== undefined)
        .some((length, _, lengths) => length !== lengths[0])
    ) {
      throw new Error(`${this.id} vector lengths must match`);
    }
    this.metadata = Object.freeze(
      props.output.length === undefined ? {} : {workload: {elements: props.output.length}}
    );
  }
}

/** Semantic float32 dot product writing one scalar. */
export class GPUGraphDotProduct implements GPUGraphOperationInstance {
  /** Logical reads of the two vectors and write of the resulting scalar. */
  get contract(): GPUGraphOperationContract {
    return {
      values: [
        {value: this.props.left, access: 'read'},
        {value: this.props.right, access: 'read'},
        {value: this.props.output, access: 'write'}
      ]
    };
  }
  /** Discriminator used to select the vector dot-product lowering. */
  readonly type = 'dot-product';
  /** ID of this dot-product occurrence. */
  readonly id: string;
  /** Diagnostic workload and resources available for inspection. */
  readonly metadata: GPUGraphOperationMetadata;
  /** @deprecated Use `graph.add(gpuDotProduct, props)`. */
  constructor(
    /** Configured vectors and scalar destination for this dot-product occurrence. */
    readonly props: {
      /** Optional ID for this operation occurrence. */
      id?: string;
      /** First float32 vector input. */
      left: GPUGraphVector<'float32'>;
      /** Second float32 vector input with matching length. */
      right: GPUGraphVector<'float32'>;
      /** Logical float32 scalar receiving the sum of elementwise products. */
      output: GPUGraphScalar<'float32'>;
    }
  ) {
    this.id = props.id ?? 'gpu-dot-product';
    if (
      props.left.length !== undefined &&
      props.right.length !== undefined &&
      props.left.length !== props.right.length
    )
      throw new Error(`${this.id} vector lengths must match`);
    this.metadata = Object.freeze(
      props.left.length === undefined ? {} : {workload: {elements: props.left.length}}
    );
  }
}

const vector = {type: 'vector', format: 'float32'} as const;
const scalar = {type: 'scalar', format: 'float32'} as const;

/** Bind multiply-add using names or typed compiler handles. */
export type GPUMultiplyAddProps =
  | {id?: string; input: string; scale: string; addend: string; output: string}
  | GPUGraphVectorMADD['props'];

/** Broadcast multiply-add over named float32 ports. Output capacity follows the input. */
export const gpuMultiplyAdd = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'vector-madd',
  /** Float32 input and addend vectors and the float32 scalar multiplier. */
  inputs: {input: vector, scale: scalar, addend: vector},
  /** Float32 vector whose capacity follows the input vector. */
  outputs: {output: {...vector, capacityLike: 'input'}},
  /** Captures named bindings or logical handles for one vector multiply-add. */
  [gpuGraphOperationConfiguration]({
    id,
    input,
    scale,
    addend,
    output
  }: GPUMultiplyAddProps): GPUGraphOperationInstance {
    if (typeof input === 'string') {
      // Named bindings and compiler handles are separate authoring forms.
      assert(typeof scale === 'string' && typeof addend === 'string' && typeof output === 'string');
      return createPortOperation(
        gpuMultiplyAdd,
        {input, scale, addend, output},
        id ?? `${output}-vector-madd`
      );
    }
    assert(typeof scale !== 'string' && typeof addend !== 'string' && typeof output !== 'string');
    return new GPUGraphVectorMADD({id, input, scale, addend, output});
  },
  /** Resolves the vectors and scalar, then adds the GPU multiply-add dispatches. */
  lower<Parameters>(
    context: GPUGraphOperationLoweringContext<Parameters>,
    {input, scale, addend, output}: Readonly<Record<string, string>> | GPUGraphVectorMADD['props'],
    id: string
  ) {
    context.graph.add(
      new GPUVectorScalarMADD({
        id,
        input: context.resolveVector<'float32'>(input),
        scale: context.resolveScalar<'float32'>(scale),
        addend: context.resolveVector<'float32'>(addend),
        output: context.resolveVector<'float32'>(output)
      })
    );
    context.recordDecision({
      operationId: id,
      operationType: 'vector-madd',
      lowering: 'webgpu-vector-madd',
      reason: 'dense float32 MADD lowers through explicit command nodes'
    });
  }
} as const satisfies GPUGraphOperation;

/** Bind dot product using names or typed compiler handles. */
export type GPUDotProductProps =
  | {id?: string; left: string; right: string; output: string}
  | GPUGraphDotProduct['props'];

/** Whole-vector float32 dot product writing a named scalar. */
export const gpuDotProduct = {
  /** Semantic discriminator for this operation in planning and diagnostics. */
  type: 'dot-product',
  /** Two float32 vectors with matching row counts. */
  inputs: {left: vector, right: vector},
  /** One float32 scalar receiving the sum of the elementwise products. */
  outputs: {output: scalar},
  /** Captures named bindings or logical handles for one vector dot product. */
  [gpuGraphOperationConfiguration]({
    id,
    left,
    right,
    output
  }: GPUDotProductProps): GPUGraphOperationInstance {
    if (typeof left === 'string') {
      // Named bindings and compiler handles are separate authoring forms.
      assert(typeof right === 'string' && typeof output === 'string');
      return createPortOperation(
        gpuDotProduct,
        {left, right, output},
        id ?? `${output}-dot-product`
      );
    }
    assert(typeof right !== 'string' && typeof output !== 'string');
    return new GPUGraphDotProduct({id, left, right, output});
  },
  /** Resolves the vectors and scalar destination, then adds the GPU dot-product work. */
  lower<Parameters>(
    context: GPUGraphOperationLoweringContext<Parameters>,
    {left, right, output}: Readonly<Record<string, string>> | GPUGraphDotProduct['props'],
    id: string
  ) {
    context.graph.add(
      new GPUDotProductScalar({
        id,
        left: context.resolveVector<'float32'>(left),
        right: context.resolveVector<'float32'>(right),
        output: context.resolveScalar<'float32'>(output)
      })
    );
    context.recordDecision({
      operationId: id,
      operationType: 'dot-product',
      lowering: 'webgpu-hierarchical-dot',
      reason: 'chunk dot products use bounded hierarchical reductions into the scalar arena'
    });
  }
} as const satisfies GPUGraphOperation;
