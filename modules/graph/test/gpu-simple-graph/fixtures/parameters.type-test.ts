// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {gpuGraphOperationConfiguration} from '../../../src/gpu-core/gpu-operation-definition';
import type {Device} from '@luma.gl/core/api';
import {GPUSimpleGraph} from '@luma.gl/graph/gpu-simple-graph';
import {gpuRender} from '../../../src/gpu-core/gpu-render-operation';
import {GPUCompositeOperation} from '../../../src/gpu-core/gpu-operation';
import {GPUCommandGraph} from '../../../src/gpu-core/gpu-command-graph';
declare const device: Device;
const operation = gpuRender[gpuGraphOperationConfiguration]<{dirty: boolean}>({
  id: 'typed',
  createNodes: () => [
    {
      type: 'render',
      id: 'pass',
      condition: {id: 'dirty', source: 'cpu', evaluate: parameters => parameters.dirty},
      compile: () => ({
        encode: context => {
          const dirty: boolean = context.parameters.dirty;
          void dirty;
        }
      })
    }
  ]
});
const graph = new GPUSimpleGraph<{dirty: boolean}>(device);
graph.add(gpuRender, {
  id: 'configured',
  createNodes: () => [
    {
      type: 'render',
      id: 'configured-pass',
      condition: {id: 'dirty', source: 'cpu', evaluate: parameters => parameters.dirty},
      compile: () => ({encode: () => {}})
    }
  ]
});
graph.add(operation);
graph.add([operation, [new GPUCompositeOperation({operations: [operation]})]]);
graph.add(new GPUCompositeOperation([operation]));
new GPUCommandGraph<{dirty: boolean}>(device).add(operation);
const compiled = graph.compile();
compiled.run({parameters: {dirty: true}});
compiled.runSync({parameters: {dirty: false}});
// @ts-expect-error Required render parameters cannot disappear through add().
new GPUSimpleGraph(device).add(operation);
// @ts-expect-error Required render parameters cannot disappear through nested arrays.
new GPUSimpleGraph(device).add([[operation]]);
const stateless = gpuRender[gpuGraphOperationConfiguration]({
  id: 'stateless',
  createNodes: () => []
});
graph.add(stateless);
graph.addRenderOperation(stateless);
graph.add(new GPUCompositeOperation({operations: [stateless, operation]}));
graph.add([stateless, [new GPUCompositeOperation({operations: [operation, stateless]})]]);
new GPUCommandGraph<{dirty: boolean}>(device).add(stateless);
// @ts-expect-error A compatible sibling must not hide an incompatible operation.
new GPUSimpleGraph(device).add([stateless, operation]);
// @ts-expect-error Mixed composite children preserve every parameter requirement.
new GPUSimpleGraph(device).add(new GPUCompositeOperation({operations: [stateless, operation]}));
// @ts-expect-error Bound composites preserve child parameter requirements.
new GPUSimpleGraph(device).add(new GPUCompositeOperation({operations: [operation]}));
const nested = new GPUCompositeOperation({
  operations: [new GPUCompositeOperation({operations: [operation]})]
});
// @ts-expect-error Shared composite constructors preserve child parameter requirements.
new GPUSimpleGraph(device).add(nested);
// @ts-expect-error Different required parameter shapes are incompatible.
new GPUSimpleGraph<{other: number}>(device).add(operation);
// @ts-expect-error Non-void graph parameters are required.
compiled.run();
// @ts-expect-error Non-void graph parameters are required.
compiled.runSync();
// @ts-expect-error Parameter values must have the declared shape.
compiled.run({parameters: {missing: true}});
new GPUSimpleGraph(device).compile().run();
