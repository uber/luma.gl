// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {assert} from '@luma.gl/core';
import {GPUDotProductScalar} from './gpu-dot-product-scalar';
import {GPUVectorScalarMADD} from './gpu-elementwise-scalar';
import {BoundGraphOperation, type GPUGraphOperation} from './gpu-operation-definition';
import type {GPUGraphOperationLoweringContext} from './gpu-graph-lowering';
import type {GPUGraphOperationContract} from './gpu-operation-contract';
import type {GPUGraphOperationInstance, GPUOperationMetadata} from './gpu-operation';
import type {GPUGraphScalar, GPUGraphVector} from './gpu-graph-value';

/** Semantic broadcast multiply-add: output = scale * input + addend. */
export class GPUGraphVectorMADD implements GPUGraphOperationInstance {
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
  readonly type = 'vector-madd';
  readonly id: string;
  readonly metadata: GPUOperationMetadata;
  /** @deprecated Use `graph.add(gpuMultiplyAdd, props)` or `gpuMultiplyAdd.bind(props)`. */
  constructor(
    readonly props: {
      id?: string;
      input: GPUGraphVector<'float32'>;
      scale: GPUGraphScalar<'float32'>;
      addend: GPUGraphVector<'float32'>;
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
  get contract(): GPUGraphOperationContract {
    return {
      values: [
        {value: this.props.left, access: 'read'},
        {value: this.props.right, access: 'read'},
        {value: this.props.output, access: 'write'}
      ]
    };
  }
  readonly type = 'dot-product';
  readonly id: string;
  readonly metadata: GPUOperationMetadata;
  /** @deprecated Use `graph.add(gpuDotProduct, props)` or `gpuDotProduct.bind(props)`. */
  constructor(
    readonly props: {
      id?: string;
      left: GPUGraphVector<'float32'>;
      right: GPUGraphVector<'float32'>;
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
  type: 'vector-madd',
  inputs: {input: vector, scale: scalar, addend: vector},
  outputs: {output: {...vector, capacityLike: 'input'}},
  bind({id, input, scale, addend, output}: GPUMultiplyAddProps): GPUGraphOperationInstance {
    if (typeof input === 'string') {
      // Named bindings and compiler handles are separate authoring forms.
      assert(typeof scale === 'string' && typeof addend === 'string' && typeof output === 'string');
      return new BoundGraphOperation(
        gpuMultiplyAdd,
        {input, scale, addend, output},
        id ?? `${output}-vector-madd`
      );
    }
    assert(typeof scale !== 'string' && typeof addend !== 'string' && typeof output !== 'string');
    return new GPUGraphVectorMADD({id, input, scale, addend, output});
  },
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
  type: 'dot-product',
  inputs: {left: vector, right: vector},
  outputs: {output: scalar},
  bind({id, left, right, output}: GPUDotProductProps): GPUGraphOperationInstance {
    if (typeof left === 'string') {
      // Named bindings and compiler handles are separate authoring forms.
      assert(typeof right === 'string' && typeof output === 'string');
      return new BoundGraphOperation(
        gpuDotProduct,
        {left, right, output},
        id ?? `${output}-dot-product`
      );
    }
    assert(typeof right !== 'string' && typeof output !== 'string');
    return new GPUGraphDotProduct({id, left, right, output});
  },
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
