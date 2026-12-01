// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraph} from './gpu-graph';
import {
  GPUGraphScalar,
  GPUGraphTexture,
  GPUGraphVector,
  valueDescriptors,
  type GPUGraphValueDescriptor
} from './gpu-graph-value';
import {
  GPUCompositeOperation,
  isGPUGraphOperationInstance,
  type GPUGraphStep
} from './gpu-operation';
import {
  getOperationVectorChunkLengths,
  getGPUOperationValueName,
  validateGPUOperationContract,
  type GPUGraphOperationContract
} from './gpu-operation-contract';

/** Carries a parent compilation's contracts into execution stages. @internal */
export const compiledOperationContracts = Symbol();

/** Contracts belong to one compilation, including its later binding-dependent lowering. @internal */
export class GPUGraphOperationContracts {
  private readonly contracts = new Map<GPUGraphStep, GPUGraphOperationContract | undefined>();

  get(operation: GPUGraphStep): GPUGraphOperationContract | undefined {
    if (!this.contracts.has(operation))
      this.contracts.set(
        operation,
        isGPUGraphOperationInstance(operation) ? operation.contract : undefined
      );
    return this.contracts.get(operation);
  }
}

/** Resolve operation-owned logical results without modifying the authored graph. @internal */
export function resolveGPUGraphDeclarations(
  source: GPUGraph,
  contracts = new GPUGraphOperationContracts()
): GPUGraph {
  const program = source.clone();
  const values = new Map(
    [...program.scalars, ...program.vectors, ...program.textures].map(value => [value.id, value])
  );
  const written = new Set<string>();
  const visit = (operation: GPUGraphStep, conditional = false): void => {
    if (operation instanceof GPUCompositeOperation) {
      for (const child of operation.operations)
        visit(child, conditional || operation.type !== 'composite');
      return;
    }
    if (!isGPUGraphOperationInstance(operation)) return;
    try {
      const contract = contracts.get(operation);
      if (!contract) return;
      const outputs =
        typeof contract.outputs === 'function'
          ? contract.outputs({
              getValue(name): GPUGraphValueDescriptor {
                const value = values.get(name);
                if (!value) throw new Error(`Undeclared operation value ${name}`);
                if (value instanceof GPUGraphTexture)
                  return (
                    value.descriptor ??
                    valueDescriptors.texture({
                      format: value.format,
                      dimension: value.dimension,
                      extent: {width: value.width!, height: value.height!, depth: value.depth},
                      mipLevels: value.mipLevels,
                      samples: value.samples
                    })
                  );
                return value instanceof GPUGraphScalar
                  ? valueDescriptors.scalar(value.format)
                  : valueDescriptors.vector(value.format, {
                      length: value.length,
                      chunkLengths: value.chunkLengths
                    });
              }
            })
          : contract.outputs;
      for (const [name, descriptor] of Object.entries(outputs ?? {})) {
        if (
          !contract.values.some(
            use => use.access === 'write' && getGPUOperationValueName(use.value) === name
          )
        )
          throw new Error(`Operation result ${name} requires a write`);
        if (descriptor.type === 'texture' && descriptor.extent && 'like' in descriptor.extent) {
          const sourceName = descriptor.extent.like;
          if (
            !(values.get(sourceName) instanceof GPUGraphTexture) ||
            !contract.values.some(
              use => use.access !== 'write' && getGPUOperationValueName(use.value) === sourceName
            )
          )
            throw new Error(`Texture extent source ${sourceName} must be a declared texture read`);
        }
        const existing = values.get(name);
        if (existing?.role === 'input' || existing?.role === 'state')
          throw new Error(`Operation result conflicts with ${existing.role} ${name}`);
        if (!existing) {
          if (conditional)
            throw new Error('Operation results inside control flow require explicit declarations');
          const shape = contract.values.find(
            use => getGPUOperationValueName(use.value) === name && use.access === 'write'
          )?.shape;
          let resolvedDescriptor = descriptor;
          if (descriptor.type === 'vector' && descriptor.length === undefined && shape) {
            const source =
              'like' in shape ? values.get(getGPUOperationValueName(shape.like)) : undefined;
            const dimensions =
              'length' in shape ? shape : source instanceof GPUGraphVector ? source : undefined;
            if (dimensions?.length !== undefined) {
              const chunkLengths =
                'like' in shape
                  ? getOperationVectorChunkLengths(shape, dimensions)
                  : dimensions.chunkLengths;
              const length =
                chunkLengths?.reduce((sum, count) => sum + count, 0) ??
                ('like' in shape && shape.getChunkLength ? undefined : dimensions.length);
              resolvedDescriptor = {
                ...descriptor,
                length,
                chunkLengths: descriptor.chunkLengths ?? chunkLengths
              };
            }
          }
          const declaration = program.addDeclaration(name, resolvedDescriptor, 'value');
          values.set(name, declaration);
        } else if (
          existing.format !== descriptor.format ||
          existing instanceof GPUGraphVector !== (descriptor.type === 'vector') ||
          existing instanceof GPUGraphTexture !== (descriptor.type === 'texture')
        )
          throw new Error(`Incompatible operation result ${name}`);
        else if (existing instanceof GPUGraphVector && descriptor.type === 'vector')
          values.set(name, program.constrainResult(existing, descriptor));
      }
      validateGPUOperationContract(program, contract);
      for (const use of contract.values) {
        const name = getGPUOperationValueName(use.value);
        const declaration = values.get(name);
        if (use.access !== 'read' && declaration?.role === 'input')
          throw new Error(`Cannot write graph input ${name}`);
        if (use.access !== 'write' && declaration?.role === 'value' && !written.has(name))
          throw new Error(`Reads ${name} before it is produced`);
      }
      const writes = new Set(
        contract.values
          .filter(use => use.access !== 'read')
          .map(use => getGPUOperationValueName(use.value))
      );
      for (const name of writes) {
        if (values.get(name)?.role === 'value' && written.has(name))
          throw new Error(`Multiple writers for graph result ${name}`);
        written.add(name);
      }
    } catch (error) {
      throw new Error(
        `${operation.id}: ${error instanceof Error ? error.message : String(error)}`,
        {cause: error}
      );
    }
  };
  program.operations.forEach(operation => visit(operation));
  return program;
}
