import {expect, it} from 'vitest';
// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {DrawCommandBuffer} from '../../src/gpu-core/draw-command-buffer';
import {
  GPUCommandGraph,
  type CompiledGPUCommandGraph,
  type GPUGraphDataView
} from '../../src/gpu-core/gpu-command-graph';
import {GPUScene} from '../../src/gpu-core/gpu-scene';
import {GPUSceneDrawGeneration} from '../../src/gpu-core/gpu-scene-draw-generation';
import {GPUSceneResourceGroups} from '../../src/gpu-core/gpu-scene-resource-groups';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {getGPUSceneResourceGroupDispatchLayout} from '../../src/gpu-core/gpu-scene-resource-groups';

const STORAGE_USAGE = Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC;
const UINT32_BYTE_LENGTH = Uint32Array.BYTES_PER_ELEMENT;
const BOUNDS = {minimum: [0, 0, 0], maximum: [1, 1, 1]} as const;

it('GPUSceneResourceGroups plans bounded multidimensional command dispatches', () => {
  expect(getGPUSceneResourceGroupDispatchLayout(0, 4)).toEqual({x: 1, y: 1, z: 1});
  expect(
    getGPUSceneResourceGroupDispatchLayout(4 * 256, 4),
    'one-dimensional dispatch remains valid at its exact limit'
  ).toEqual({x: 4, y: 1, z: 1});
  expect(
    getGPUSceneResourceGroupDispatchLayout(4 * 256 + 1, 4),
    'commands beyond the X workgroup limit spill into Y'
  ).toEqual({x: 4, y: 2, z: 1});
  expect(
    getGPUSceneResourceGroupDispatchLayout(4 * 4 * 256 + 1, 4),
    'commands beyond the XY workgroup limit spill into Z'
  ).toEqual({x: 4, y: 4, z: 2});
  expect(
    () => getGPUSceneResourceGroupDispatchLayout((4 * 4 * 4 + 1) * 256, 4),
    'capacities beyond all three supported dimensions fail before encoding'
  ).toThrow(/dispatch limit/);
});

it('GPUSceneResourceGroups preserves binding order and classifies regrouped commands', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const scene = new GPUScene(device, {
    records: [
      {id: 10, bounds: BOUNDS, groupId: 2, geometryId: 20, commandSlot: 2},
      {id: 11, bounds: BOUNDS, groupId: 1, geometryId: 10, commandSlot: 0},
      {id: 12, bounds: BOUNDS, groupId: 2, geometryId: 20, commandSlot: 3},
      {id: 13, bounds: BOUNDS, groupId: 3, geometryId: 30, commandSlot: 4},
      {id: 14, bounds: BOUNDS, groupId: 9, geometryId: 90, commandSlot: 1}
    ]
  });
  const visibilityBuffer = device.createBuffer({
    data: Uint32Array.from([1, 1, 1, 1, 1]),
    usage: STORAGE_USAGE
  });
  const commands = new DrawCommandBuffer(device, {
    type: 'draw-indexed',
    commands: Array.from({length: 5}, (_, index) => ({
      indexCount: 12 + index,
      instanceCount: 0,
      firstIndex: index * 3
    }))
  });
  const graph = new GPUCommandGraph(device, {id: 'scene-resource-groups-test'});
  const sceneView = scene.importToGraph(graph);
  const commandView = commands.importToGraph(graph);
  const visibility = importView(graph, visibilityBuffer, 'visibility', 5);
  const required = makeOutput(device, graph, 'required', 1);
  const published = makeOutput(device, graph, 'published', 1);
  const drawOverflow = makeOutput(device, graph, 'draw-overflow', 1);
  graph.add(
    new GPUSceneDrawGeneration({
      scene: sceneView,
      visibility,
      commands: commandView,
      requiredCount: required.view,
      publishedCount: published.view,
      overflow: drawOverflow.view
    })
  );

  const counts = makeOutput(device, graph, 'group-counts', 3);
  const overflows = makeOutput(device, graph, 'group-overflows', 3);
  const overflow = makeOutput(device, graph, 'group-overflow', 1);
  const groups = new GPUSceneResourceGroups({
    scene: sceneView,
    commands: commandView,
    groups: [
      {id: 2, firstCommand: 2, commandCount: 2, geometryId: 20},
      {id: 1, firstCommand: 0, commandCount: 2, geometryId: 10},
      {id: 3, firstCommand: 4, commandCount: 0, geometryId: 30}
    ],
    counts: counts.view,
    overflows: overflows.view,
    overflow: overflow.view
  });
  expect(groups.stats).toEqual({
    groupCount: 3,
    commandCapacity: 5,
    maximumGroupCommandCount: 2,
    outputByteLength: 28
  });
  graph.add(groups);
  const compiled = graph.compile();

  encode(device, compiled);
  expect(
    await readUint32(counts.buffer, 3),
    'renderer-authored group order is stable and empty groups remain present'
  ).toEqual([2, 1, 0]);
  expect(
    await readUint32(overflows.buffer, 3),
    'an active command targeting a zero-capacity group is reported on that group'
  ).toEqual([0, 0, 1]);
  expect(await readUint32(overflow.buffer, 1), 'unknown groups remain observable').toEqual([1]);

  scene.mutate({
    remove: [13],
    update: [
      {id: 10, groupId: 1, geometryId: 10, commandSlot: 1},
      {id: 12, geometryId: 99},
      {id: 14, groupId: 2, geometryId: 20, commandSlot: 2}
    ]
  });
  encode(device, compiled);
  expect(
    await readUint32(counts.buffer, 3),
    'changed group ownership reclassifies commands without rebuilding the compiled graph'
  ).toEqual([1, 2, 0]);
  expect(
    await readUint32(overflows.buffer, 3),
    'geometry/resource mismatches are attributed to the owning group'
  ).toEqual([1, 0, 0]);

  scene.mutate({update: [{id: 12, geometryId: 20}]});
  encode(device, compiled);
  expect(await readUint32(counts.buffer, 3)).toEqual([2, 2, 0]);
  expect(await readUint32(overflows.buffer, 3)).toEqual([0, 0, 0]);
  expect(await readUint32(overflow.buffer, 1), 'overflow clears after regrouping').toEqual([0]);

  visibilityBuffer.write(new Uint32Array(5));
  encode(device, compiled);
  expect(await readUint32(counts.buffer, 3), 'all groups clear when draws vanish').toEqual([
    0, 0, 0
  ]);
  expect(await readUint32(overflow.buffer, 1)).toEqual([0]);

  compiled.destroy();
  scene.destroy();
  commands.destroy();
  visibilityBuffer.destroy();
  for (const output of [required, published, drawOverflow, counts, overflows, overflow]) {
    output.buffer.destroy();
  }
});

it('GPUSceneResourceGroups rejects ambiguous windows and aliased diagnostics', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const scene = new GPUScene(device, {
    records: [{id: 1, bounds: BOUNDS, groupId: 1, commandSlot: 0}]
  });
  const commands = new DrawCommandBuffer(device, {
    type: 'draw',
    commands: [{vertexCount: 3}, {vertexCount: 3}]
  });
  const graph = new GPUCommandGraph(device);
  const sceneView = scene.importToGraph(graph);
  const commandView = commands.importToGraph(graph);
  const counts = makeOutput(device, graph, 'validation-counts', 2);
  const overflows = makeOutput(device, graph, 'validation-overflows', 2);
  const overflow = makeOutput(device, graph, 'validation-overflow', 1);
  const shared = {
    scene: sceneView,
    commands: commandView,
    counts: counts.view,
    overflows: overflows.view,
    overflow: overflow.view
  };

  expect(
    () =>
      new GPUSceneResourceGroups({
        ...shared,
        groups: [
          {id: 1, firstCommand: 0, commandCount: 1},
          {id: 1, firstCommand: 1, commandCount: 1}
        ]
      }),
    'one resource identity cannot have ambiguous binding groups'
  ).toThrow(/unique IDs/);
  expect(
    () =>
      new GPUSceneResourceGroups({
        ...shared,
        groups: [
          {id: 1, firstCommand: 0, commandCount: 2},
          {id: 2, firstCommand: 1, commandCount: 1}
        ]
      }),
    'binding-group command windows must remain disjoint'
  ).toThrow(/must not overlap/);
  expect(
    () =>
      new GPUSceneResourceGroups({
        ...shared,
        groups: [{id: 1, firstCommand: 1, commandCount: 2}]
      }),
    'renderer-owned windows cannot exceed command capacity'
  ).toThrow(/bounded slot windows/);
  expect(
    () =>
      new GPUSceneResourceGroups({
        ...shared,
        groups: [{id: 1, firstCommand: 0, commandCount: 1}],
        overflow: counts.view
      }),
    'global and per-group diagnostics cannot alias'
  ).toThrow(/cannot overlap one another/);

  scene.destroy();
  commands.destroy();
  counts.buffer.destroy();
  overflows.buffer.destroy();
  overflow.buffer.destroy();
});

it('GPUSceneResourceGroups classifies records inserted after graph compilation', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }

  const scene = new GPUScene(device, {capacity: 2});
  const commands = new DrawCommandBuffer(device, {
    type: 'draw',
    commands: [{vertexCount: 3}, {vertexCount: 6}]
  });
  const graph = new GPUCommandGraph(device, {id: 'growing-scene-resource-groups-test'});
  const sceneView = scene.importToGraph(graph);
  const commandView = commands.importToGraph(graph);
  const required = makeOutput(device, graph, 'growing-required', 1);
  const published = makeOutput(device, graph, 'growing-published', 1);
  const drawOverflow = makeOutput(device, graph, 'growing-draw-overflow', 1);
  graph.add(
    new GPUSceneDrawGeneration({
      scene: sceneView,
      commands: commandView,
      requiredCount: required.view,
      publishedCount: published.view,
      overflow: drawOverflow.view
    })
  );

  const counts = makeOutput(device, graph, 'growing-group-counts', 1);
  const overflows = makeOutput(device, graph, 'growing-group-overflows', 1);
  const overflow = makeOutput(device, graph, 'growing-group-overflow', 1);
  graph.add(
    new GPUSceneResourceGroups({
      scene: sceneView,
      commands: commandView,
      groups: [{id: 7, firstCommand: 0, commandCount: 2, geometryId: 11}],
      counts: counts.view,
      overflows: overflows.view,
      overflow: overflow.view
    })
  );

  const compiled = graph.compile();
  encode(device, compiled);
  expect(await readUint32(counts.buffer, 1)).toEqual([0]);

  scene.mutate({
    insert: [
      {id: 50, bounds: BOUNDS, groupId: 7, geometryId: 11, commandSlot: 0},
      {id: 51, bounds: BOUNDS, groupId: 7, geometryId: 11, commandSlot: 1}
    ]
  });
  encode(device, compiled);
  expect(await readUint32(counts.buffer, 1)).toEqual([2]);
  expect(await readUint32(overflows.buffer, 1)).toEqual([0]);
  expect(await readUint32(overflow.buffer, 1)).toEqual([0]);

  compiled.destroy();
  scene.destroy();
  commands.destroy();
  for (const output of [required, published, drawOverflow, counts, overflows, overflow]) {
    output.buffer.destroy();
  }
});

function makeOutput(
  device: Device,
  graph: GPUCommandGraph,
  id: string,
  length: number
): {buffer: Buffer; view: GPUGraphDataView<'uint32'>} {
  const buffer = device.createBuffer({
    byteLength: length * UINT32_BYTE_LENGTH,
    usage: STORAGE_USAGE
  });
  return {buffer, view: importView(graph, buffer, id, length)};
}

function importView(
  graph: GPUCommandGraph,
  buffer: Buffer,
  id: string,
  length: number
): GPUGraphDataView<'uint32'> {
  const handle = graph.importBuffer(
    {id, byteLength: buffer.byteLength, usage: buffer.usage},
    buffer
  );
  return graph.createDataView(handle, {format: 'uint32', length});
}

function encode(device: Device, compiled: CompiledGPUCommandGraph<void>): void {
  const commandEncoder = device.createCommandEncoder();
  compiled.encode(commandEncoder, {parameters: undefined});
  device.submit(commandEncoder.finish());
}

async function readUint32(buffer: Buffer, length: number): Promise<number[]> {
  const bytes = await buffer.readAsync();
  return Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, length));
}
