// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraph} from './gpu-graph';
import {GPUGraphOperationContracts, resolveGPUGraphDeclarations} from './gpu-graph-declarations';
import {validateGPUOperationContract} from './gpu-operation-contract';
import {
  GPUCompositeOperation,
  isGPUGraphOperationInstance,
  type GPUGraphStep
} from './gpu-operation';
import {GPUConditionalOperation, GPULoopOperation} from './gpu-control-flow-operation';
import type {GPUGraphBindings} from './gpu-graph-compiler';
/** One diagnostic attributed to the graph, a semantic operation, or a logical value. */
export type GPUGraphValidationIssue = {
  /** Issue severity. Errors invalidate the program; warnings remain diagnostic. */
  level: 'error' | 'warning';
  /** Machine-readable identifier for this validation rule. */
  code: string;
  /** Human-readable explanation of what failed validation. */
  message: string;
  /** Relevant operation ID, when the issue can be attributed to an operation. */
  operationId?: string;
  /** Relevant logical value ID, when the issue concerns a particular declaration. */
  valueId?: string;
};
/** Result of checking a semantic program against its declarations and supplied bindings. */
export type GPUGraphValidationReport = {
  /** Whether validation found no errors. */
  valid: boolean;
  /** Validation errors and warnings in the order they were collected. */
  issues: readonly GPUGraphValidationIssue[];
};
/** Validates semantic structure and required external bindings before WebGPU graph allocation/lowering. */
export function validateGPUGraph(
  program: GPUGraph,
  bindings: GPUGraphBindings = {}
): GPUGraphValidationReport {
  const contracts = new GPUGraphOperationContracts();
  try {
    program = resolveGPUGraphDeclarations(program, contracts);
  } catch (error) {
    return {
      valid: false,
      issues: [
        {
          level: 'error',
          code: 'invalid-operation-contract',
          message: error instanceof Error ? error.message : String(error)
        }
      ]
    };
  }
  return validateResolvedGraph(program, bindings, contracts);
}

/** Check concrete bindings and control flow after declaration resolution. @internal */
export function validateResolvedGraph(
  program: GPUGraph,
  bindings: GPUGraphBindings,
  contracts: GPUGraphOperationContracts
): GPUGraphValidationReport {
  const issues: GPUGraphValidationIssue[] = [];
  for (const scalar of program.scalars) {
    if (scalar.role === 'input' && bindings.scalars?.[scalar.id] === undefined)
      issues.push({
        level: 'error',
        code: 'missing-input',
        valueId: scalar.id,
        message: `Missing input binding ${scalar.id}`
      });
    if (scalar.role === 'value' && bindings.scalars?.[scalar.id] !== undefined)
      issues.push({
        level: 'error',
        code: 'result-binding',
        valueId: scalar.id,
        message: `Cannot initialize graph result ${scalar.id}`
      });
  }

  const scalars = new Set(program.scalars.map(value => value.id));
  for (const vector of program.vectors)
    if (vector.external && !bindings.vectors?.[vector.id])
      issues.push({
        level: 'error',
        code: 'missing-external-vector',
        valueId: vector.id,
        message: `External vector "${vector.id}" has no WebGPU binding`
      });
  const visit = (operation: GPUGraphStep): void => {
    const id = 'id' in operation && typeof operation.id === 'string' ? operation.id : undefined;
    if (operation instanceof GPUCompositeOperation && isGPUGraphOperationInstance(operation)) {
      try {
        const contract = contracts.get(operation);
        if (contract) validateGPUOperationContract(program, contract);
      } catch (error) {
        issues.push({
          level: 'error',
          code: 'invalid-operation-contract',
          operationId: id,
          message: `${id}: ${error instanceof Error ? error.message : String(error)}`
        });
      }
    }
    if (operation instanceof GPUConditionalOperation || operation instanceof GPULoopOperation) {
      const predicate = operation.predicate;
      if (predicate?.source === 'gpu') {
        if (predicate.value.format !== 'uint32')
          issues.push({
            level: 'error',
            code: 'invalid-predicate-format',
            operationId: id,
            valueId: predicate.value.id,
            message: `GPU predicate "${predicate.id}" must use uint32 state`
          });
        if (!scalars.has(predicate.value.id))
          issues.push({
            level: 'error',
            code: 'missing-predicate-scalar',
            operationId: id,
            valueId: predicate.value.id,
            message: `GPU predicate "${predicate.id}" references undeclared scalar "${predicate.value.id}"`
          });
      }
    }
    if (operation instanceof GPUCompositeOperation)
      for (const child of operation.operations) visit(child);
  };
  for (const operation of program.operations) visit(operation);
  return Object.freeze({
    valid: !issues.some(issue => issue.level === 'error'),
    issues: Object.freeze(issues.map(issue => Object.freeze({...issue})))
  });
}
