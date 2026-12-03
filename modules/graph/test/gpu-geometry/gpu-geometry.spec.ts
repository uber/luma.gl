// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {Buffer, Texture} from '@luma.gl/core/api';
import {Model} from '@luma.gl/engine/api';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {GPURenderInputs} from '../../src/gpu-core/gpu-render-inputs';
import {type GPUGraphDataView} from '../../src/gpu-core/gpu-command-graph';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {
  GPUMeshNormals,
  gpuMeshFaceNormals,
  gpuMeshVertexNormals,
  gpuMeshSmoothing,
  gpuMeshTangents,
  type GPUMeshTangentsResult,
  type GPUMeshNormalsResult,
  type GPUMeshSmoothingResult
} from '@luma.gl/graph/gpu-geometry';
import {makeSpatialFixture, readFloats} from '../spatial-test-utils';

it('GPU geometry composes area-weighted face and vertex normals with offset views', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 3]),
      4
    );
    const indices = fixture.view(
      'uint32',
      new Uint32Array([0, 1, 2, 0, 3, 1, 0, 0, 0, 0, 1, 99]),
      12
    );
    const faces = fixture.view('float32x3', new Float32Array(12), 4);
    const offsets = fixture.view('uint32', new Uint32Array([0, 2, 4, 5, 6, 6]));
    const incidence = fixture.view('uint32', new Uint32Array([0, 1, 0, 1, 0, 1]));
    const normals = fixture.view('float32x3', new Float32Array(15), 8);
    fixture.graph.add([
      gpuMeshFaceNormals.commands({
        positions: positions.view,
        indices: indices.view,
        normals: faces.view,
        areaWeighted: true
      }),
      gpuMeshVertexNormals.commands({
        faceNormals: faces.view,
        offsets: offsets.view,
        faceIndices: incidence.view,
        normals: normals.view
      })
    ]);
    await fixture.run();
    expect(await readFloats(faces.buffer, 4)).toEqual([0, 0, 2, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
    const result = await readFloats(normals.buffer, 8);
    const expected = [
      0,
      6 / Math.sqrt(40),
      2 / Math.sqrt(40),
      0,
      6 / Math.sqrt(40),
      2 / Math.sqrt(40),
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      0,
      0
    ];
    result.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 5));

    const graph = new GPUGraph();
    graph.addInput('positions', {type: 'vector', format: 'float32x3'});
    graph.addInput('indices', {type: 'vector', format: 'uint32'});
    graph.addInput('offsets', {type: 'vector', format: 'uint32'});
    graph.addInput('incidence', {type: 'vector', format: 'uint32'});
    graph.add(gpuMeshFaceNormals, {
      positions: 'positions',
      indices: 'indices',
      output: 'faces',
      areaWeighted: true
    });
    graph.add(gpuMeshVertexNormals, {
      faceNormals: 'faces',
      offsets: 'offsets',
      faceIndices: 'incidence',
      output: 'normals'
    });
    const compiled = graph.compile(device, {
      outputs: {normals: {type: 'vector', format: 'float32x3'}}
    });
    const inputs = {
      positions: borrow(positions),
      indices: borrow(indices),
      offsets: borrow(offsets),
      incidence: borrow(incidence)
    };
    try {
      expect(() => compiled.prepare({inputs: {...inputs, indices: borrow(indices, 11)}})).toThrow(
        'Invalid derived operation output length'
      );
      const output = await compiled.run({inputs});
      try {
        expect(Object.keys(output)).toEqual(['normals']);
        expect(output.normals.length).toBe(5);
        const namedNormals = await readFloats(output.normals.data[0].buffer as Buffer);
        namedNormals.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 5));
      } finally {
        output.normals.destroy();
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    fixture.destroy();
  }
});

it('GPU geometry normalizes winding and handles empty triangle lists', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view('float32x3', new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0]));
    const indices = fixture.view('uint32', new Uint32Array([0, 2, 1]));
    const normals = fixture.view('float32x3', new Float32Array(3));
    fixture.graph.add(
      new GPUMeshNormals({positions: positions.view, indices: indices.view, normals: normals.view})
    );
    const emptyIndices = fixture.view('uint32', new Uint32Array());
    const emptyNormals = fixture.view('float32x3', new Float32Array());
    expect(
      new GPUMeshNormals({
        positions: positions.view,
        indices: emptyIndices.view,
        normals: emptyNormals.view
      }).getCommandNodes(fixture.graph)
    ).toEqual([]);
    await fixture.run();
    expect(await readFloats(normals.buffer)).toEqual([0, 0, -1]);
  } finally {
    fixture.destroy();
  }
});

it('GPU smoothing preserves pins and isolated vertices across two composed iterations', async () => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 2, 0, 0, 8, 0, 0, 12, 0, 0])
    );
    const offsets = fixture.view('uint32', new Uint32Array([0, 1, 3, 4, 4]));
    const neighbors = fixture.view('uint32', new Uint32Array([1, 0, 2, 1]));
    const pinned = fixture.view('uint32', new Uint32Array([1, 0, 0, 0]));
    const intermediate = fixture.view('float32x3', new Float32Array(12));
    const output = fixture.view('float32x3', new Float32Array(12));
    const common = {
      offsets: offsets.view,
      neighbors: neighbors.view,
      pinned: pinned.view,
      factor: 0.5
    };
    fixture.graph.add([
      gpuMeshSmoothing.commands({
        ...common,
        id: 'first',
        positions: positions.view,
        output: intermediate.view
      }),
      gpuMeshSmoothing.commands({
        ...common,
        id: 'second',
        positions: intermediate.view,
        output: output.view
      })
    ]);
    await fixture.run();
    expect(await readFloats(intermediate.buffer)).toEqual([0, 0, 0, 3, 0, 0, 5, 0, 0, 12, 0, 0]);
    expect(await readFloats(output.buffer)).toEqual([0, 0, 0, 2.75, 0, 0, 4, 0, 0, 12, 0, 0]);
  } finally {
    fixture.destroy();
  }
});

it('draws from graph-owned smoothed positions, vertex normals, and tangents', async ({skip}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const fixture = makeSpatialFixture(device);
  const {graph, view} = fixture;
  const indexBuffer = device.createBuffer({
    data: Uint32Array.of(0, 1, 2),
    usage: Buffer.INDEX | Buffer.STORAGE,
    indexType: 'uint32'
  });
  const color = device.createTexture({
    width: 1,
    height: 1,
    format: 'rgba8unorm',
    usage: Texture.RENDER | Texture.COPY_SRC
  });
  const readback = device.createBuffer({byteLength: 256, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    const original = view('float32x3', Float32Array.of(-1, -1, 0, 3, -1, 0, -1, 3, 0, 1, 3, 2));
    const indexHandle = graph.importBuffer(
      {id: 'mesh-indices', byteLength: indexBuffer.byteLength, usage: indexBuffer.usage},
      indexBuffer
    );
    const indices = graph.createDataView(indexHandle, {format: 'uint32', length: 3});
    graph.add(gpuMeshSmoothing, {
      id: 'smooth',
      positions: original.view,
      offsets: view('uint32', Uint32Array.of(0, 0, 0, 1, 1)).view,
      neighbors: view('uint32', Uint32Array.of(3)).view
    });
    const {positions} = graph.getContribution<GPUMeshSmoothingResult>('smooth');
    graph.add(gpuMeshFaceNormals, {id: 'faces', positions, indices, areaWeighted: true});
    const {normals: faceNormals} = graph.getContribution<GPUMeshNormalsResult>('faces');
    const offsets = view('uint32', Uint32Array.of(0, 1, 2, 3, 3)).view;
    const faceIndices = view('uint32', Uint32Array.of(0, 0, 0)).view;
    graph.add(gpuMeshVertexNormals, {id: 'vertices', faceNormals, offsets, faceIndices});
    const {normals} = graph.getContribution<GPUMeshNormalsResult>('vertices');
    graph.add(gpuMeshTangents, {
      id: 'tangents',
      positions,
      normals,
      textureCoordinates: view('float32x2', Float32Array.of(0, 0, 1, 0, 0, 1, 1, 1)).view,
      topology: {indices, offsets, faceIndices}
    });
    const {tangents} = graph.getContribution<GPUMeshTangentsResult>('tangents');

    const target = graph.importTexture(
      {id: 'normal-pixel', format: 'rgba8unorm', width: 1, height: 1, usage: color.props.usage},
      color
    );
    const inputs = new GPURenderInputs({
      attributes: {
        position: {source: positions},
        normal: {source: normals},
        tangent: {source: tangents}
      }
    });
    let renderedBuffers: Buffer[] = [];
    graph.addRenderPass({
      id: 'draw-smoothed-mesh',
      inputs,
      resources: [{buffer: indices, usage: 'index'}],
      attachments: {colorAttachments: [graph.createTextureView(target)]},
      compile: ({device: renderDevice}) => {
        const model = new Model(renderDevice, {
          source: /* wgsl */ `
struct VertexOutput {
  @builtin(position) clipPosition: vec4f,
  @location(0) normal: vec3f,
  @location(1) tangentX: f32
}
@vertex fn vertexMain(
  @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) tangent: vec4f
) -> VertexOutput {
  return VertexOutput(vec4f(position.xy, 0.0, 1.0), normal, tangent.x);
}
@fragment fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  return vec4f(input.normal.z, -input.normal.y, input.tangentX, 1.0);
}`,
          vertexCount: indices.length,
          bufferLayout: inputs.bufferLayout,
          colorAttachmentFormats: ['rgba8unorm'],
          shaderLayout: {
            attributes: [
              {name: 'position', location: 0, type: 'vec3<f32>'},
              {name: 'normal', location: 1, type: 'vec3<f32>'},
              {name: 'tangent', location: 2, type: 'vec4<f32>'}
            ],
            bindings: []
          }
        });
        return {
          encode: context => {
            renderedBuffers = [
              context.getBuffer(positions),
              context.getBuffer(normals),
              context.getBuffer(tangents)
            ];
            inputs.apply(model, context);
            model.setIndexBuffer(context.getBuffer(indices));
            model.draw(context.renderPass);
          },
          destroy: () => model.destroy()
        };
      }
    });
    using compiled = graph.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: undefined});
      encoder.copyTextureToBuffer({
        sourceTexture: color,
        destinationBuffer: readback,
        width: 1,
        height: 1,
        bytesPerRow: 256
      });
      device.submit(encoder.finish());
      const pixel = await readback.readAsync();
      expect(Array.from(pixel.slice(0, 4))).toEqual([247, 62, 255, 255]);
    } finally {
      encoder.destroy();
    }
    expect(renderedBuffers).toHaveLength(3);
    expect(renderedBuffers.every(buffer => !buffer.destroyed)).toBe(true);
    compiled.destroy();
    expect(renderedBuffers.every(buffer => buffer.destroyed)).toBe(true);
    expect(original.buffer.destroyed).toBe(false);
    expect(indexBuffer.destroyed).toBe(false);
  } finally {
    graph.destroy();
    fixture.destroy();
    indexBuffer.destroy();
    color.destroy();
    readback.destroy();
  }
});

it('GPU geometry normalizes finite cross products at very large and small scales', async context => {
  const device = await getWebGPUTestDevice('core');
  if (!device) {
    context.skip();
    return;
  }
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 1e10, 0, 0, 0, 1e10, 0, 0, 0, 0, 1e-10, 0, 0, 0, 1e-10, 0])
    );
    const indices = fixture.view('uint32', new Uint32Array([0, 1, 2, 3, 4, 5]));
    const normals = fixture.view('float32x3', new Float32Array(6));
    fixture.graph.add(
      new GPUMeshNormals({positions: positions.view, indices: indices.view, normals: normals.view})
    );
    await fixture.run();
    expect(await readFloats(normals.buffer)).toEqual([0, 0, 1, 0, 0, 1]);
  } finally {
    fixture.destroy();
  }
});

it('GPU tangents compute mirrored frames for offset unindexed views', async context => {
  const device = await getWebGPUTestDevice('core');
  if (!device) {
    context.skip();
    return;
  }
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view('float32x3', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 4);
    const normals = fixture.view('float32x3', new Float32Array([0, 0, 2, 0, 0, 2, 0, 0, 2]), 8);
    const textureCoordinates = fixture.view('float32x2', new Float32Array([0, 0, -1, 0, 0, 1]), 4);
    const tangents = fixture.view('float32x4', new Float32Array(12), 12);
    fixture.graph.add(gpuMeshTangents, {
      id: 'tangents',
      positions: positions.view,
      normals: normals.view,
      textureCoordinates: textureCoordinates.view,
      tangents: tangents.view
    });
    const result = fixture.graph.getContribution<GPUMeshTangentsResult>('tangents');
    expect(result.tangents).toBe(tangents.view);
    await fixture.run();
    expect(await readFloats(tangents.buffer, 12)).toEqual([
      -1, 0, 0, -1, -1, 0, 0, -1, -1, 0, 0, -1
    ]);
  } finally {
    fixture.destroy();
  }
});

it('GPU tangents mark indexed vertices shared across mirrored charts', async context => {
  const device = await getWebGPUTestDevice('core');
  if (!device) {
    context.skip();
    return;
  }
  const fixture = makeSpatialFixture(device);
  try {
    const positions = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0])
    );
    const normals = fixture.view(
      'float32x3',
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])
    );
    const textureCoordinates = fixture.view(
      'float32x2',
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 1])
    );
    const indices = fixture.view('uint32', new Uint32Array([0, 1, 2, 1, 0, 3]));
    const offsets = fixture.view('uint32', new Uint32Array([0, 2, 4, 5, 6]));
    const faceIndices = fixture.view('uint32', new Uint32Array([0, 1, 0, 1, 0, 1]));
    const graph = new GPUGraph();
    graph.addInput('positions', {type: 'vector', format: 'float32x3'});
    graph.addInput('normals', {type: 'vector', format: 'float32x3'});
    graph.addInput('uvs', {type: 'vector', format: 'float32x2'});
    graph.addInput('indices', {type: 'vector', format: 'uint32'});
    graph.addInput('offsets', {type: 'vector', format: 'uint32'});
    graph.addInput('faceIndices', {type: 'vector', format: 'uint32'});
    graph.add(gpuMeshTangents, {
      positions: 'positions',
      normals: 'normals',
      textureCoordinates: 'uvs',
      output: 'tangents',
      topology: {indices: 'indices', offsets: 'offsets', faceIndices: 'faceIndices'}
    });
    const compiled = graph.compile(device, {
      outputs: {tangents: {type: 'vector', format: 'float32x4'}}
    });
    try {
      const {tangents} = await compiled.run({
        inputs: {
          positions: borrow(positions),
          normals: borrow(normals),
          uvs: borrow(textureCoordinates),
          indices: borrow(indices),
          offsets: borrow(offsets),
          faceIndices: borrow(faceIndices)
        }
      });
      try {
        expect(tangents.length).toBe(positions.view.length);
        expect(await readFloats(tangents.data[0].buffer as Buffer)).toEqual([
          0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, -1
        ]);
      } finally {
        tangents.destroy();
      }
    } finally {
      compiled.destroy();
    }
  } finally {
    fixture.destroy();
  }
});

function borrow<Format extends 'float32x2' | 'float32x3' | 'uint32'>(
  {buffer, view}: {buffer: Buffer; view: GPUGraphDataView<Format>},
  length = view.length
) {
  return new GPUVector({
    type: 'data',
    format: view.format,
    data: [new GPUData({buffer, format: view.format, length, byteOffset: view.byteOffset})]
  });
}
