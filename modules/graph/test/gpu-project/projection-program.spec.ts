// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer, type Device} from '@luma.gl/core/api';
import {Computation} from '@luma.gl/engine/api';
import {
  GPUCommandGraph,
  GPUGraphVectorView,
  type GPUGraphDataView
} from '../../src/gpu-core/gpu-command-graph';
import {GPUData, GPUVector, type GPUVectorFormat} from '@luma.gl/graph/gpu-data';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {projectionEngine} from '@math.gl/geospatial/projection';
import {planCRSProjection, planProjectionPipeline} from '@luma.gl/graph/gpu-project-crs';
import {expect, it, vi, type TestContext} from 'vitest';
import {
  compileProjectionPlan,
  compileProjectionProgram,
  evaluateProjectionProgram,
  GPUProjectionProgram,
  gpuProjectCoordinates,
  type GPUProjectCoordinatesResult,
  type CompiledProjection,
  invertProjectionProgram,
  type ProjectionProgram,
  type ProjectionInputFormat
} from '@luma.gl/graph/gpu-project';
import {
  addFP64UniformUse,
  addGeospatialPass,
  getPlatformFP64Arithmetic
} from '../../src/gpu-geospatial/geospatial-utils';
import {
  geographicCRS,
  makeTransverseMercatorCRS,
  makeWebMercatorCRS
} from './projection-crs-fixtures';

const formats: ProjectionInputFormat[] = ['float32x2', 'float32x4', 'uint32x4'];
for (const inputFormat of formats) {
  for (const precision of ['local-f32', 'double-single'] as const) {
    it(`composes ${inputFormat} to ${precision} identically inline and in a graph`, async context => {
      const device = await getWebGPUTestDevice();
      if (!device) {
        return;
      }
      skipSoftwareDevice(device, context);
      const plan = compileProjectionPlan({
        projection: position => [
          10_000_000 + position[0] * 2 + position[1] ** 2 * 0.001,
          20_000_000 + position[1] * 3
        ],
        bounds: [-4, -4, 4, 4],
        degree: 2,
        tolerance: 1e-6,
        precision: 'double-single'
      });
      const definition: ProjectionProgram = {
        precision,
        destinationOrigin: [20_000_000.125, -59_999_900],
        operations: [
          {type: 'axis', order: [1, 0]},
          {type: 'unit', factor: Math.PI / 180},
          {type: 'adaptive', plan},
          {type: 'affine', scale: [2, -3], offset: [0.125, 100]}
        ]
      };
      const projection = compileProjectionProgram(definition, {inputFormat});
      const points = [
        [0, 0],
        [37.123456, -122.123456],
        [Infinity, 0],
        [999, 999],
        [1, 2]
      ];
      const encoded = encodePositions(inputFormat, points);
      const outputWidth = precision === 'local-f32' ? 2 : 4;
      const outputFormat = precision === 'local-f32' ? 'float32x2' : 'float32x4';
      const graph = new GPUCommandGraph(device);
      const buffers: Buffer[] = [];
      const makeView = <Format extends GPUVectorFormat>(
        id: string,
        format: Format,
        data: Float32Array | Uint32Array
      ): GPUGraphDataView<Format> => {
        const buffer = device.createBuffer({
          byteLength: 256 + data.byteLength,
          usage: Buffer.STORAGE | Buffer.COPY_SRC | Buffer.COPY_DST
        });
        buffer.write(data, 256);
        buffers.push(buffer);
        return importView(graph, id, buffer, format, points.length, 256);
      };
      const input = makeView('input', inputFormat, encoded);
      const output = makeView(
        'output',
        outputFormat,
        new Float32Array(points.length * outputWidth)
      );
      const validity = makeView('validity', 'uint32', new Uint32Array(points.length));
      const mask = makeView('mask', 'uint32', Uint32Array.of(1, 1, 1, 1, 0));
      const inlineOutput = makeView(
        'inline-output',
        outputFormat,
        new Float32Array(points.length * outputWidth)
      );
      const inlineValidity = makeView('inline-validity', 'uint32', new Uint32Array(points.length));
      const contributor = new GPUProjectionProgram({
        projection,
        positions: input,
        output,
        validity,
        inputValidity: mask
      });
      const submit = vi.spyOn(device, 'submit');
      contributor.addToGraph(graph);
      expect(submit).not.toHaveBeenCalled();
      const shader = projection.getShader({namespace: 'inline', parameterOffset: 64});
      const parameterData = projection.packParameters();
      const parameterBuffer = device.createBuffer({
        byteLength: 256 + parameterData.byteLength,
        usage: Buffer.STORAGE | Buffer.COPY_DST
      });
      parameterBuffer.write(parameterData, 256);
      buffers.push(parameterBuffer);
      const parameters = importView(
        graph,
        'inline-parameters',
        parameterBuffer,
        'uint32',
        64 + parameterData.length
      );
      addGeospatialPass(graph, {
        id: 'inline-consumer',
        precise: true,
        fp64Arithmetic: 'platform',
        dispatchLayout: {x: 1, y: 1, z: 1},
        bindings: {
          [shader.bindingName]: parameters,
          inputs: input,
          mask,
          outputs: inlineOutput,
          validity: inlineValidity
        },
        resources: [
          {buffer: parameters, usage: 'storage-read'},
          {buffer: input, usage: 'storage-read'},
          {buffer: mask, usage: 'storage-read'},
          {buffer: inlineOutput, usage: 'storage-write'},
          {buffer: inlineValidity, usage: 'storage-write'}
        ],
        source: `${shader.source}
@group(0) @binding(auto) var<storage, read> inputs: array<${shader.inputType}>;
@group(0) @binding(auto) var<storage, read> mask: array<u32>;
@group(0) @binding(auto) var<storage, read_write> outputs: array<${shader.outputType}>;
@group(0) @binding(auto) var<storage, read_write> validity: array<u32>;
@compute @workgroup_size(1) fn main() {
  for (var index = 0u; index < 5u; index += 1u) {
    let result = ${shader.entryPoint}(inputs[index], mask[index]);
    outputs[index] = result.position;
    validity[index] = result.valid;
  }
}`
      });
      const compiled = graph.compile();
      expect(submit).not.toHaveBeenCalled();
      submit.mockRestore();
      execute(device, compiled);
      const actual = new Float32Array(
        (await buffers[1].readAsync(256, points.length * outputWidth * 4)).buffer
      );
      const inline = new Float32Array(
        (await buffers[4].readAsync(256, points.length * outputWidth * 4)).buffer
      );
      expect(new Uint32Array(actual.buffer)).toEqual(new Uint32Array(inline.buffer));
      expect(new Uint32Array((await buffers[2].readAsync(256, 20)).buffer)).toEqual(
        Uint32Array.of(1, 1, 0, 0, 0)
      );
      expect(new Uint32Array((await buffers[5].readAsync(256, 20)).buffer)).toEqual(
        Uint32Array.of(1, 1, 0, 0, 0)
      );
      for (let row = 0; row < 2; row++) {
        const x = inputFormat === 'float32x2' ? Math.fround(points[row][0]) : points[row][0];
        const y = inputFormat === 'float32x2' ? Math.fround(points[row][1]) : points[row][1];
        const longitude = (y * Math.PI) / 180;
        const latitude = (x * Math.PI) / 180;
        const expected = [
          (10_000_000 + longitude * 2 + latitude ** 2 * 0.001) * 2 + 0.125,
          (20_000_000 + latitude * 3) * -3 + 100
        ];
        const reconstructed =
          precision === 'double-single'
            ? [actual[row * 4] + actual[row * 4 + 1], actual[row * 4 + 2] + actual[row * 4 + 3]]
            : [actual[row * 2] + 20_000_000.125, actual[row * 2 + 1] - 59_999_900];
        for (let axis = 0; axis < 2; axis++) {
          expect(Math.abs(reconstructed[axis] - expected[axis])).toBeLessThan(3e-6);
        }
      }
      expect([...actual.slice(2 * outputWidth)]).toEqual(new Array(3 * outputWidth).fill(0));
      compiled.destroy();
      contributor.destroy();
      for (const buffer of buffers) {
        expect(buffer.destroyed).toBe(false);
        buffer.destroy();
      }
    });
  }
}

for (const nativeCRS of [false, true]) {
  it(`chains double-single output through inverse operations and preserves zero validity (native CRS: ${nativeCRS})`, async context => {
    const device = await getWebGPUTestDevice();
    if (!device) {
      return;
    }
    skipSoftwareDevice(device, context);
    let definition: ProjectionProgram = {
      precision: 'double-single',
      operations: [
        {type: 'axis', order: [1, 0]},
        {type: 'unit', factor: 0.125},
        {type: 'affine', scale: [3, -2], offset: [100_000_000.125, -200_000_000.25]}
      ]
    };
    if (nativeCRS) {
      const source = makeTransverseMercatorCRS();
      const target = {
        ...source,
        conversion: {
          ...source.conversion,
          parameters: source.conversion.parameters.map(parameter => ({
            ...parameter,
            value:
              parameter.value +
              (parameter.id.code === 8806
                ? 100000000.125
                : parameter.id.code === 8807
                  ? -200000000.25
                  : 0)
          }))
        },
        coordinate_system: {
          ...source.coordinate_system,
          axis: [
            {...source.coordinate_system.axis[1], direction: 'south' as const},
            {...source.coordinate_system.axis[0], direction: 'west' as const}
          ]
        }
      };
      const result = planCRSProjection({
        from: source,
        to: target,
        enforceAxis: true,
        allowAdaptive: false
      });
      if (result.status !== 'ready') throw new Error(JSON.stringify(result.reasons));
      expect(result.strategy).toBe('native');
      definition = result.program;
    }
    const graph = new GPUCommandGraph(device);
    const sourceBuffer = device.createBuffer({
      data: new Uint32Array(Float64Array.of(0, 0, 1.00001, 2.00002, NaN, 0).buffer),
      usage: Buffer.STORAGE
    });
    const intermediateBuffer = device.createBuffer({
      byteLength: 48,
      usage: Buffer.STORAGE | Buffer.COPY_SRC
    });
    const outputBuffer = device.createBuffer({
      byteLength: 48,
      usage: Buffer.STORAGE | Buffer.COPY_SRC
    });
    const validityBuffer = device.createBuffer({
      byteLength: 12,
      usage: Buffer.STORAGE | Buffer.COPY_SRC
    });
    const outputValidityBuffer = device.createBuffer({
      byteLength: 12,
      usage: Buffer.STORAGE | Buffer.COPY_SRC
    });
    const intermediate = importView(graph, 'intermediate', intermediateBuffer, 'float32x4', 3);
    const validity = importView(graph, 'validity', validityBuffer, 'uint32', 3);
    const forward = new GPUProjectionProgram({
      id: 'forward',
      projection: compileProjectionProgram(definition, {inputFormat: 'uint32x4'}),
      positions: importView(graph, 'source', sourceBuffer, 'uint32x4', 3),
      output: intermediate,
      validity
    });
    const inverse = new GPUProjectionProgram({
      id: 'inverse',
      projection: compileProjectionProgram(invertProjectionProgram(definition), {
        inputFormat: 'float32x4'
      }),
      positions: intermediate,
      inputValidity: validity,
      output: importView(graph, 'output', outputBuffer, 'float32x4', 3),
      validity: importView(graph, 'output-validity', outputValidityBuffer, 'uint32', 3)
    });
    forward.addToGraph(graph);
    inverse.addToGraph(graph);
    const compiled = graph.compile();
    execute(device, compiled);
    if (nativeCRS) {
      const intermediateResult = new Float32Array((await intermediateBuffer.readAsync()).buffer);
      expect(
        Math.abs(intermediateResult[4] + intermediateResult[5] - (200000000.25 - 2.00002))
      ).toBeLessThan(2e-6);
      expect(
        Math.abs(intermediateResult[6] + intermediateResult[7] + 100000000.125 + 1.00001)
      ).toBeLessThan(2e-6);
      expect(intermediateResult[5]).not.toBe(0);
      expect(intermediateResult[7]).not.toBe(0);
    }
    const result = new Float32Array((await outputBuffer.readAsync()).buffer);
    expect(Math.abs(result[4] + result[5] - 1.00001)).toBeLessThan(2e-6);
    expect(Math.abs(result[6] + result[7] - 2.00002)).toBeLessThan(2e-6);
    expect(new Uint32Array((await outputValidityBuffer.readAsync()).buffer)).toEqual(
      Uint32Array.of(1, 1, 0)
    );
    expect([...result.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    compiled.destroy();
    forward.destroy();
    inverse.destroy();
    for (const buffer of [
      sourceBuffer,
      intermediateBuffer,
      outputBuffer,
      validityBuffer,
      outputValidityBuffer
    ]) {
      buffer.destroy();
    }
  });
}

it('pairs separately bound offset chunks with masks and preserves parameter updates', async context => {
  const device = await getWebGPUTestDevice();
  if (!device || device.limits.maxStorageBuffersPerShaderStage < 9) return context.skip();
  skipSoftwareDevice(device, context);
  const lengths = [2, 0, 3, 1];
  const graph = new GPUCommandGraph(device);
  const makeVector = <Format extends GPUVectorFormat>(
    name: string,
    format: Format,
    rowBytes: number,
    initialize?: (length: number) => Float32Array | Uint32Array
  ) =>
    new GPUVector<Format>({
      type: 'data',
      name,
      format,
      ownsData: true,
      data: lengths.map(length => {
        const buffer = device.createBuffer({
          byteLength: rowBytes * (1 + Math.max(length, 1)),
          usage: Buffer.STORAGE | Buffer.COPY_DST | Buffer.COPY_SRC
        });
        if (length && initialize) buffer.write(initialize(length), rowBytes);
        return new GPUData({buffer, format, length, byteOffset: rowBytes, ownsBuffer: true});
      })
    });
  const input = makeVector('input', 'float32x2', 8, length =>
    Float32Array.from({length: 2 * length}, (_, index) => index + 1)
  );
  const mask = makeVector('mask', 'uint32', 4, length =>
    Uint32Array.from({length}, (_, index) => (index === 1 ? 0 : 2))
  );
  const output = makeVector('output', 'float32x4', 16);
  const validity = makeVector('validity', 'uint32', 4);
  const makeProjection = (factor: number) =>
    compileProjectionProgram({
      precision: 'double-single',
      operations: [{type: 'unit', factor}]
    });
  const program = new GPUProjectionProgram({
    groupChunks: true,
    projection: makeProjection(2),
    positions: graph.importGPUVector('input', input),
    inputValidity: graph.importGPUVector('mask', mask),
    output: graph.importGPUVector('output', output),
    validity: graph.importGPUVector('validity', validity)
  });
  program.addToGraph(graph);
  const compiled = graph.compile();
  try {
    for (const factor of [2, 3]) {
      program.updateProjection(makeProjection(factor));
      const encoder = device.createCommandEncoder();
      const result = compiled.encode(encoder, {parameters: undefined});
      expect(result.stats.nodeCount).toBe(2);
      device.submit(encoder.finish());
      for (const [chunkIndex, length] of lengths.entries()) {
        const outputBuffer = output.data[chunkIndex].buffer;
        const validityBuffer = validity.data[chunkIndex].buffer;
        const values = new Float32Array((await outputBuffer.readAsync()).buffer);
        const flags = new Uint32Array((await validityBuffer.readAsync()).buffer);
        expect([...values.slice(0, 4)]).toEqual([0, 0, 0, 0]);
        expect(flags[0]).toBe(0);
        for (let row = 0; row < length; row++) {
          const valid = row !== 1;
          expect(flags[row + 1]).toBe(Number(valid));
          expect([...values.slice(4 * (row + 1), 4 * (row + 2))]).toEqual(
            valid ? [(row * 2 + 1) * factor, 0, (row * 2 + 2) * factor, 0] : [0, 0, 0, 0]
          );
        }
      }
    }
  } finally {
    compiled.destroy();
    program.destroy();
    input.destroy();
    mask.destroy();
    output.destroy();
    validity.destroy();
  }
});

it('composes per-encoding projection parameters in one submission and preserves validity', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  using graph = new GPUCommandGraph<{projection?: CompiledProjection}>(device);
  const input = device.createBuffer({
    data: Float32Array.of(0, 0, 1, 2, 9, 10),
    usage: Buffer.STORAGE
  });
  const inputFlags = device.createBuffer({
    data: Uint32Array.of(1, 1, 0),
    usage: Buffer.STORAGE
  });
  const output = device.createBuffer({byteLength: 24, usage: Buffer.STORAGE | Buffer.COPY_SRC});
  const outputFlags = device.createBuffer({
    byteLength: 12,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const snapshot = device.createBuffer({
    byteLength: output.byteLength * 2,
    usage: Buffer.COPY_DST | Buffer.COPY_SRC
  });
  const makeVector = <Format extends 'float32x2' | 'uint32'>(
    id: string,
    buffer: Buffer,
    format: Format,
    components: number
  ) => {
    const data = importView(graph, id, buffer, format, 3);
    const byteLength = components * 4;
    return new GPUGraphVectorView({
      id,
      name: id,
      format,
      length: 3,
      valueLength: 3 * components,
      stride: components,
      byteStride: byteLength,
      rowByteLength: byteLength,
      data: [
        graph.createDataView(data.buffer, {format, length: 2}),
        graph.createDataView(data.buffer, {format, length: 0}),
        graph.createDataView(data.buffer, {format, length: 1, byteOffset: 2 * byteLength})
      ]
    });
  };
  const makeProgram = (factor: number) =>
    compileProjectionProgram({
      precision: 'local-f32',
      arithmetic: 'float32',
      operations: [{type: 'unit', factor}]
    });
  try {
    graph.add(gpuProjectCoordinates, {
      id: 'scale',
      program: makeProgram(2),
      programParameter: 'projection',
      input: makeVector('positions', input, 'float32x2', 2),
      inputValidity: makeVector('input-flags', inputFlags, 'uint32', 1),
      validity: true
    });
    const scaled =
      graph.getContribution<GPUProjectCoordinatesResult<'float32x2', 'vector'>>('scale');
    expect(scaled.output.data.map(chunk => chunk.length)).toEqual([2, 0, 1]);
    expect(scaled.validity?.data.map(chunk => chunk.length)).toEqual([2, 0, 1]);
    const outputView = makeVector('output', output, 'float32x2', 2);
    const outputValidity = makeVector('output-validity', outputFlags, 'uint32', 1);
    graph.add(gpuProjectCoordinates, {
      id: 'restore',
      program: makeProgram(0.5),
      input: scaled.output,
      inputValidity: scaled.validity,
      output: outputView,
      validity: outputValidity
    });
    const restored =
      graph.getContribution<GPUProjectCoordinatesResult<'float32x2', 'vector'>>('restore');
    expect(restored.output).toBe(outputView);
    expect(restored.validity).toBe(outputValidity);

    using compiled = graph.compile();
    const incompatible = device.createCommandEncoder();
    try {
      expect(() =>
        compiled.encode(incompatible, {
          parameters: {
            projection: compileProjectionProgram({
              precision: 'local-f32',
              arithmetic: 'float32',
              operations: []
            })
          }
        })
      ).toThrow(/compiled operation layout/);
    } finally {
      incompatible.destroy();
    }

    const encoder = device.createCommandEncoder();
    const submit = vi.spyOn(device, 'submit');
    try {
      for (const [index, parameters] of [{}, {projection: makeProgram(3)}].entries()) {
        compiled.encode(encoder, {parameters});
        encoder.copyBufferToBuffer({
          sourceBuffer: output,
          destinationBuffer: snapshot,
          destinationOffset: index * output.byteLength,
          size: output.byteLength
        });
      }
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      expect(submit).toHaveBeenCalledTimes(1);
    } finally {
      submit.mockRestore();
      encoder.destroy();
    }
    const positions = await snapshot.readAsync();
    const flags = await outputFlags.readAsync();
    expect(Array.from(new Float32Array(positions.buffer, positions.byteOffset, 12))).toEqual([
      0, 0, 1, 2, 0, 0, 0, 0, 1.5, 3, 0, 0
    ]);
    expect(Array.from(new Uint32Array(flags.buffer, flags.byteOffset, 3))).toEqual([1, 1, 0]);
  } finally {
    for (const buffer of [input, inputFlags, output, outputFlags, snapshot]) buffer.destroy();
  }
});

it('updates parameters on the existing graph and preserves empty source chunks', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  skipSoftwareDevice(device, context);
  const makeProjection = (factor: number) =>
    compileProjectionProgram({precision: 'double-single', operations: [{type: 'unit', factor}]});
  const graph = new GPUCommandGraph(device);
  const sourceBuffer = device.createBuffer({
    data: Float32Array.of(1, 2, 3, 4),
    usage: Buffer.STORAGE
  });
  const outputBuffer = device.createBuffer({
    byteLength: 32,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const source = importView(graph, 'source', sourceBuffer, 'float32x2', 2);
  const output = importView(graph, 'output', outputBuffer, 'float32x4', 2);
  const inputs = new GPUGraphVectorView({
    id: 'inputs',
    name: 'inputs',
    length: 2,
    valueLength: 4,
    stride: 2,
    byteStride: 8,
    rowByteLength: 8,
    format: 'float32x2',
    data: [graph.createDataView(source.buffer, {format: 'float32x2', length: 0}), source]
  });
  const outputs = new GPUGraphVectorView({
    id: 'outputs',
    name: 'outputs',
    length: 2,
    valueLength: 8,
    stride: 4,
    byteStride: 16,
    rowByteLength: 16,
    format: 'float32x4',
    data: [graph.createDataView(output.buffer, {format: 'float32x4', length: 0}), output]
  });
  const contributor = new GPUProjectionProgram({
    projection: makeProjection(2),
    positions: inputs,
    output: outputs
  });
  contributor.addToGraph(graph);
  const compiled = graph.compile();
  execute(device, compiled);
  expect(new Float32Array((await outputBuffer.readAsync()).buffer)).toEqual(
    Float32Array.of(2, 0, 4, 0, 6, 0, 8, 0)
  );
  const submit = vi.spyOn(device, 'submit');
  contributor.updateProjection(makeProjection(3));
  expect(submit).not.toHaveBeenCalled();
  submit.mockRestore();
  expect(() =>
    contributor.updateProjection(
      compileProjectionProgram({precision: 'double-single', operations: []})
    )
  ).toThrow(/layout/);
  execute(device, compiled);
  expect(new Float32Array((await outputBuffer.readAsync()).buffer)).toEqual(
    Float32Array.of(3, 0, 6, 0, 9, 0, 12, 0)
  );
  compiled.destroy();
  contributor.destroy();
  contributor.destroy();
  expect(sourceBuffer.destroyed).toBe(false);
  expect(outputBuffer.destroyed).toBe(false);
  expect(() => contributor.updateProjection(makeProjection(4))).toThrow(/destroyed/);
  sourceBuffer.destroy();
  outputBuffer.destroy();
});

it('embeds two namespaced programs directly in a consumer computation', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  skipSoftwareDevice(device, context);
  const definition: ProjectionProgram = {
    precision: 'double-single',
    operations: [{type: 'affine', scale: [2, -4], offset: [10_000_000.125, -20_000_000.25]}]
  };
  const forward = compileProjectionProgram(definition);
  const inverse = compileProjectionProgram(invertProjectionProgram(definition), {
    inputFormat: 'float32x4'
  });
  // Integer-controlled shaders are slow to compile on D3D12, so consumers there opt into classic
  // double-single arithmetic, which needs the fp64arithmetic uniforms bound and uploaded.
  const fp64Arithmetic = getPlatformFP64Arithmetic(device);
  const forwardShader = forward.getShader({namespace: 'forward', fp64Arithmetic});
  const inverseShader = inverse.getShader({namespace: 'inverse', fp64Arithmetic});
  const forwardBuffer = device.createBuffer({
    data: forward.packParameters(),
    usage: Buffer.STORAGE
  });
  const inverseBuffer = device.createBuffer({
    data: inverse.packParameters(),
    usage: Buffer.STORAGE
  });
  const output = device.createBuffer({byteLength: 16, usage: Buffer.STORAGE | Buffer.COPY_SRC});
  const source = `${forwardShader.source}\n${inverseShader.source}
@group(0) @binding(auto) var<storage, read_write> output: array<vec4f>;
@compute @workgroup_size(1) fn main() {
  let projected = ${forwardShader.entryPoint}(vec2f(0.015625, -0.03125), 1u);
  let restored = ${inverseShader.entryPoint}(projected.position, projected.valid);
  output[0] = restored.position;
}`;
  const computation = new Computation(device, {
    // A classic consumer statically uses the uniforms, so the inferred layout includes them.
    source: fp64Arithmetic === 'classic' ? addFP64UniformUse(source) : source,
    modules: forwardShader.modules,
    defines: forwardShader.defines,
    shaderLayout:
      fp64Arithmetic === 'classic'
        ? undefined
        : {
            bindings: [forwardShader.bindingName, inverseShader.bindingName, 'output'].map(
              (name, location) => ({name, location, group: 0, type: 'storage' as const})
            )
          }
  });
  computation.updateShaderInputs();
  computation.setBindings({
    [forwardShader.bindingName]: forwardBuffer,
    [inverseShader.bindingName]: inverseBuffer,
    output
  });
  const pass = device.beginComputePass({});
  computation.dispatch(pass, 1);
  pass.end();
  device.submit();
  expect(new Float32Array((await output.readAsync()).buffer)).toEqual(
    Float32Array.of(0.015625, 0, -0.03125, 0)
  );
  computation.destroy();
  forwardBuffer.destroy();
  inverseBuffer.destroy();
  output.destroy();
});

it('preserves raw binary64 origin subtraction through two adaptive stages', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  skipSoftwareDevice(device, context);
  const origin = 100_000_000;
  const firstPlan = compileProjectionPlan({
    projection: position => [position[0] - origin, position[1] - origin],
    bounds: [origin - 1, origin - 1, origin + 1, origin + 1],
    precision: 'double-single',
    degree: 1,
    tolerance: 1e-9
  });
  const secondPlan = compileProjectionPlan({
    projection: position => [position[0] * 2, position[1] * 3],
    bounds: [-2, -2, 2, 2],
    precision: 'double-single',
    degree: 1,
    tolerance: 1e-9
  });
  const projection = compileProjectionProgram(
    {
      precision: 'double-single',
      operations: [
        {type: 'adaptive', plan: firstPlan},
        {type: 'adaptive', plan: secondPlan}
      ]
    },
    {inputFormat: 'uint32x4'}
  );
  const graph = new GPUCommandGraph(device);
  const delta = 2 ** -26;
  const source = device.createBuffer({
    data: encodePositions('uint32x4', [[origin + delta, origin - delta]]),
    usage: Buffer.STORAGE
  });
  const output = device.createBuffer({byteLength: 16, usage: Buffer.STORAGE | Buffer.COPY_SRC});
  const contributor = new GPUProjectionProgram({
    projection,
    positions: importView(graph, 'source', source, 'uint32x4', 1),
    output: importView(graph, 'output', output, 'float32x4', 1)
  });
  contributor.addToGraph(graph);
  const compiled = graph.compile();
  execute(device, compiled);
  const result = new Float32Array((await output.readAsync()).buffer);
  expect(Math.abs(result[0] + result[1] - delta * 2)).toBeLessThan(1e-13);
  expect(Math.abs(result[2] + result[3] + delta * 3)).toBeLessThan(1e-13);
  compiled.destroy();
  contributor.destroy();
  source.destroy();
  output.destroy();
});

it('keeps double-single input bounds inside the exact binary64 domain', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  skipSoftwareDevice(device, context);
  const minimum = 1_209_248.0383019687;
  const maximum = minimum + 2;
  const plan = compileProjectionPlan({
    projection: position => [position[0] - minimum, position[1] - minimum],
    bounds: [minimum, minimum, maximum, maximum],
    precision: 'double-single',
    degree: 1,
    tolerance: 1e-7
  });
  const points = [
    minimum - 1e-8,
    minimum,
    minimum + 1e-8,
    maximum - 1e-8,
    maximum,
    maximum + 1e-8
  ].map(value => [value, value]);
  const encoded = encodePositions('float32x4', points);
  const expectedValidity = points.map((point, index) => {
    const represented = encoded[index * 4] + encoded[index * 4 + 1];
    return represented >= minimum && represented <= maximum ? 1 : 0;
  });
  const graph = new GPUCommandGraph(device);
  const source = device.createBuffer({data: encoded, usage: Buffer.STORAGE});
  const output = device.createBuffer({byteLength: points.length * 16, usage: Buffer.STORAGE});
  const validity = device.createBuffer({
    byteLength: points.length * 4,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const contributor = new GPUProjectionProgram({
    projection: compileProjectionProgram(
      {precision: 'double-single', operations: [{type: 'adaptive', plan}]},
      {inputFormat: 'float32x4'}
    ),
    positions: importView(graph, 'source', source, 'float32x4', points.length),
    output: importView(graph, 'output', output, 'float32x4', points.length),
    validity: importView(graph, 'validity', validity, 'uint32', points.length)
  });
  contributor.addToGraph(graph);
  const compiled = graph.compile();
  execute(device, compiled);
  expect(new Uint32Array((await validity.readAsync()).buffer)).toEqual(
    Uint32Array.from(expectedValidity)
  );
  compiled.destroy();
  contributor.destroy();
  source.destroy();
  output.destroy();
  validity.destroy();
});

for (const target of [
  'native',
  'EPSG:3857',
  'PROJJSON:3857',
  'analytic:3857',
  'PROJJSON:32610',
  'analytic:32610',
  '+proj=utm +zone=10 +datum=WGS84 +units=m'
] as const) {
  it(`executes a planned ${target} transformation with the declared arithmetic precision`, async context => {
    const device = await getWebGPUTestDevice();
    if (!device) {
      return;
    }
    skipSoftwareDevice(device, context);
    const analytic = target === 'analytic:3857' || target === 'analytic:32610';
    const explicitWebMercator = target === 'PROJJSON:3857' || target === 'analytic:3857';
    const explicitTransverseMercator = target === 'PROJJSON:32610' || target === 'analytic:32610';
    const planned =
      target === 'native'
        ? planProjectionPipeline({
            pipeline:
              '+proj=pipeline +step +proj=axisswap +order=-2,1 +step +proj=affine +s11=2 +s22=-3 +xoff=10000000 +yoff=20000000'
          })
        : planCRSProjection({
            from: explicitWebMercator || explicitTransverseMercator ? geographicCRS : 'EPSG:4326',
            to: explicitWebMercator
              ? makeWebMercatorCRS()
              : explicitTransverseMercator
                ? makeTransverseMercatorCRS()
                : target,
            projectionArithmetic: analytic ? 'float32' : 'double-single',
            bounds: [-122.5, 37.7, -122.3, 37.9],
            tolerance: 1e-5
          });
    if (planned.status !== 'ready') {
      throw new Error(JSON.stringify(planned.reasons));
    }
    expect(planned.compiled.metadata.arithmetic).toBe(analytic ? 'mixed' : 'double-single');
    if (analytic) expect(planned.strategy).toBe('native');
    const project =
      target === 'native'
        ? (coordinate: number[]) => [1e7 - 2 * coordinate[1], 2e7 - 3 * coordinate[0]]
        : projectionEngine.createProjection({
            from: 'EPSG:4326',
            to: explicitWebMercator
              ? 'EPSG:3857'
              : explicitTransverseMercator
                ? 'EPSG:32610'
                : target
          }).project;
    const points = [
      [-122.4194001, 37.7749001],
      [-122.4194002, 37.7749002],
      [Infinity, 0]
    ];
    const graph = new GPUCommandGraph(device);
    const source = device.createBuffer({
      data: encodePositions('uint32x4', points),
      usage: Buffer.STORAGE
    });
    const output = device.createBuffer({byteLength: 48, usage: Buffer.STORAGE | Buffer.COPY_SRC});
    const validity = device.createBuffer({byteLength: 12, usage: Buffer.STORAGE | Buffer.COPY_SRC});
    const contributor = new GPUProjectionProgram({
      projection: planned.compiled,
      positions: importView(graph, 'planned-source', source, 'uint32x4', 3),
      output: importView(graph, 'planned-output', output, 'float32x4', 3),
      validity: importView(graph, 'planned-validity', validity, 'uint32', 3)
    });
    contributor.addToGraph(graph);
    const compiled = graph.compile();
    try {
      execute(device, compiled);
      const actual = new Float32Array((await output.readAsync()).buffer);
      expect(new Uint32Array((await validity.readAsync()).buffer)).toEqual(Uint32Array.of(1, 1, 0));
      for (let row = 0; row < 2; row++) {
        const expected = project(points[row]);
        for (let axis = 0; axis < 2; axis++) {
          const offset = row * 4 + axis * 2;
          expect(Math.abs(actual[offset] + actual[offset + 1] - expected[axis])).toBeLessThan(
            analytic ? 20 : 1e-5
          );
        }
      }
      // The default retains detail below the high limb. Native formulas make no such guarantee.
      if (!analytic) {
        expect(actual[0]).toBe(actual[4]);
        expect(actual[0] + actual[1]).not.toBe(actual[4] + actual[5]);
      } else if (explicitWebMercator) {
        expect(actual[0] + actual[1]).toBe(actual[4] + actual[5]);
      }
    } finally {
      compiled.destroy();
      contributor.destroy();
      source.destroy();
      output.destroy();
      validity.destroy();
    }
  });
}

for (const {inputFormat, family} of formats.flatMap(inputFormat =>
  (
    ['web-mercator', 'transverse-mercator', 'lambert-conformal-conic', 'albers-equal-area'] as const
  ).map(family => ({inputFormat, family}))
)) {
  const transverse = family === 'transverse-mercator';
  const conic = family === 'lambert-conformal-conic' || family === 'albers-equal-area';
  for (const inverse of [false, true]) {
    it(`executes native ${family} ${inverse ? 'inverse' : 'forward'} with ${inputFormat} identically inline and in a graph`, async context => {
      const device = await getWebGPUTestDevice();
      if (!device) return;
      skipSoftwareDevice(device, context);
      const radius = 6378137;
      const definition: ProjectionProgram = {
        precision: 'double-single',
        operations: [
          conic
            ? {
                type: family,
                arithmetic: 'float32',
                semiMajorAxis: radius,
                semiMinorAxis: radius * (1 - 1 / 298.257223563),
                latitudeOrigin: 0.4,
                firstStandardParallel: 0.5,
                secondStandardParallel: 0.8,
                scaleFactor: 1,
                inverse
              }
            : transverse
              ? {
                  type: 'transverse-mercator',
                  arithmetic: 'float32',
                  semiMajorAxis: radius,
                  semiMinorAxis: radius * (1 - 1 / 298.257223563),
                  scaleFactor: 0.9996,
                  latitudeOrigin: 0,
                  inverse
                }
              : {type: 'web-mercator', arithmetic: 'float32', radius, inverse}
        ]
      };
      const projection = compileProjectionProgram(definition, {inputFormat});
      const domain = projection.metadata.stages[0].inputBounds!;
      const fractions = [
        -0.99999, -0.75, -0.01, -0.005, -1e-8, 0, 1e-8, 0.005, 0.01, 0.75, 0.99999
      ];
      const points = [
        ...fractions.map(fraction => {
          const point: readonly [number, number] = conic
            ? [((80 * Math.PI) / 180) * fraction, ((75 * Math.PI) / 180) * fraction]
            : transverse
              ? [((11.8 * Math.PI) / 180) * fraction, ((84 * Math.PI) / 180) * fraction]
              : [domain[2] * fraction, domain[3] * fraction];
          return (transverse || conic) && inverse
            ? [...evaluateProjectionProgram(invertProjectionProgram(definition), point).position]
            : [...point];
        }),
        [domain[2] + (inputFormat === 'float32x2' ? 1 : inverse ? 0.01 : 1e-8), 0],
        [0, domain[3] + (inputFormat === 'float32x2' ? 1 : inverse ? 0.01 : 1e-8)],
        ...(transverse && inverse
          ? [
              [1500000, 0],
              [0, 10000000]
            ]
          : []),
        [Infinity, 0],
        [0, NaN],
        [0, 0]
      ];
      const graph = new GPUCommandGraph(device);
      const buffers: Buffer[] = [];
      const makeView = <Format extends GPUVectorFormat>(
        id: string,
        format: Format,
        data: Float32Array | Uint32Array
      ) => {
        const buffer = device.createBuffer({data, usage: Buffer.STORAGE | Buffer.COPY_SRC});
        buffers.push(buffer);
        return importView(graph, id, buffer, format, points.length);
      };
      const input = makeView('analytic-input', inputFormat, encodePositions(inputFormat, points));
      const output = makeView('analytic-output', 'float32x4', new Float32Array(points.length * 4));
      const validity = makeView('analytic-validity', 'uint32', new Uint32Array(points.length));
      const mask = makeView(
        'analytic-mask',
        'uint32',
        Uint32Array.from(points, (_point, index) => (index === points.length - 1 ? 0 : 1))
      );
      const inlineOutput = makeView(
        'inline-output',
        'float32x4',
        new Float32Array(points.length * 4)
      );
      const inlineValidity = makeView('inline-validity', 'uint32', new Uint32Array(points.length));
      const parameterData = projection.packParameters();
      const parameterBuffer = device.createBuffer({data: parameterData, usage: Buffer.STORAGE});
      buffers.push(parameterBuffer);
      const parameters = importView(
        graph,
        'analytic-parameters',
        parameterBuffer,
        'uint32',
        parameterData.length
      );
      const contributor = new GPUProjectionProgram({
        projection,
        positions: input,
        output,
        validity,
        inputValidity: mask
      });
      contributor.addToGraph(graph);
      const shader = projection.getShader({namespace: 'analytic'});
      addGeospatialPass(graph, {
        id: 'inline-analytic',
        precise: true,
        fp64Arithmetic: 'platform',
        dispatchLayout: {x: points.length, y: 1, z: 1},
        bindings: {
          [shader.bindingName]: parameters,
          inputs: input,
          mask,
          outputs: inlineOutput,
          validity: inlineValidity
        },
        resources: [
          {buffer: parameters, usage: 'storage-read'},
          {buffer: input, usage: 'storage-read'},
          {buffer: mask, usage: 'storage-read'},
          {buffer: inlineOutput, usage: 'storage-write'},
          {buffer: inlineValidity, usage: 'storage-write'}
        ],
        source: `${shader.source}
@group(0) @binding(auto) var<storage, read> inputs: array<${shader.inputType}>;
@group(0) @binding(auto) var<storage, read> mask: array<u32>;
@group(0) @binding(auto) var<storage, read_write> outputs: array<vec4f>;
@group(0) @binding(auto) var<storage, read_write> validity: array<u32>;
@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) invocation: vec3u) {
  let result = ${shader.entryPoint}(inputs[invocation.x], mask[invocation.x]);
  outputs[invocation.x] = result.position;
  validity[invocation.x] = result.valid;
}`
      });
      const compiled = graph.compile();
      try {
        execute(device, compiled);
        const actual = new Float32Array((await buffers[1].readAsync()).buffer);
        const inline = new Float32Array((await buffers[4].readAsync()).buffer);
        expect(new Uint32Array(actual.buffer)).toEqual(new Uint32Array(inline.buffer));
        const expectedValidity = Uint32Array.from(points, (_point, index) =>
          index < fractions.length ? 1 : 0
        );
        expect(new Uint32Array((await buffers[2].readAsync()).buffer)).toEqual(expectedValidity);
        expect(new Uint32Array((await buffers[5].readAsync()).buffer)).toEqual(expectedValidity);
        for (let row = 0; row < fractions.length; row++) {
          const point = points[row].map(value =>
            inputFormat === 'float32x2' ? Math.fround(value) : value
          );
          const expected = evaluateProjectionProgram(definition, [point[0], point[1]]);
          expect(expected.valid).toBe(true);
          for (let axis = 0; axis < 2; axis++) {
            const offset = row * 4 + axis * 2;
            // Device-dependent transcendental rounding, not a portable global accuracy promise.
            // Conic opposite-hemisphere stress coordinates can exceed 60 million metres;
            // this per-axis 32 m gate is separate from the regional 20 m Euclidean benchmark.
            expect(
              Math.abs(actual[offset] + actual[offset + 1] - expected.position[axis])
            ).toBeLessThan(inverse ? 2e-6 : conic ? 32 : 20);
            if (!conic) expect(actual[offset + 1]).toBe(0);
            if (!conic && Math.abs(fractions[row]) <= 1e-8) {
              expect(Math.abs(actual[offset] - expected.position[axis])).toBeLessThan(
                inverse ? 1e-13 : 1e-7
              );
            }
          }
        }
        expect([...actual.slice(fractions.length * 4)]).toEqual(
          new Array((points.length - fractions.length) * 4).fill(0)
        );
      } finally {
        compiled.destroy();
        contributor.destroy();
        for (const buffer of buffers) buffer.destroy();
      }
    });
  }
}

it('reuses native forward/inverse GPU programs across all UTM zones and hemispheres', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) return;
  skipSoftwareDevice(device, context);
  const planZone = (zone: number, south: boolean) => {
    const result = planCRSProjection({
      from: geographicCRS,
      to: makeTransverseMercatorCRS(zone, south),
      projectionArithmetic: 'float32',
      allowAdaptive: false
    });
    if (result.status !== 'ready') throw new Error(JSON.stringify(result.reasons));
    return result;
  };
  const initial = planZone(1, false);
  const graph = new GPUCommandGraph(device);
  const rowCount = 7;
  const inputs = [0, 1].map(() =>
    device.createBuffer({byteLength: rowCount * 16, usage: Buffer.STORAGE | Buffer.COPY_DST})
  );
  const outputs = [0, 1].map(() =>
    device.createBuffer({byteLength: rowCount * 16, usage: Buffer.STORAGE | Buffer.COPY_SRC})
  );
  const validities = [0, 1].map(() =>
    device.createBuffer({byteLength: rowCount * 4, usage: Buffer.STORAGE | Buffer.COPY_SRC})
  );
  const contributors = [
    initial.compiled,
    compileProjectionProgram(invertProjectionProgram(initial.program), {inputFormat: 'uint32x4'})
  ].map((projection, index) => {
    const contributor = new GPUProjectionProgram({
      id: `utm-${index}`,
      projection,
      positions: importView(graph, `utm-input-${index}`, inputs[index], 'uint32x4', rowCount),
      output: importView(graph, `utm-output-${index}`, outputs[index], 'float32x4', rowCount),
      validity: importView(graph, `utm-validity-${index}`, validities[index], 'uint32', rowCount)
    });
    contributor.addToGraph(graph);
    return contributor;
  });
  const compiled = graph.compile();
  try {
    for (let zone = 1; zone <= 60; zone++) {
      for (const south of [false, true]) {
        const planned = planZone(zone, south);
        contributors[0].updateProjection(planned.compiled);
        contributors[1].updateProjection(
          compileProjectionProgram(invertProjectionProgram(planned.program), {
            inputFormat: 'uint32x4'
          })
        );
        const centralMeridian = zone * 6 - 183;
        const latitude = south ? -80 : 84;
        const positions = [
          [centralMeridian - 3, latitude],
          [centralMeridian, latitude],
          [centralMeridian + 3, latitude],
          [centralMeridian - 3, 0],
          [centralMeridian, 0],
          [centralMeridian + 3, 0],
          [centralMeridian + 0.001, south ? -45 : 45]
        ];
        const oracle = projectionEngine.createProjection({
          from: 'EPSG:4326',
          to: `+proj=utm +zone=${zone} ${south ? '+south' : ''} +datum=WGS84 +units=m`
        });
        const projected = positions.map(position => oracle.project(position));
        inputs[0].write(encodePositions('uint32x4', positions));
        // Independent oracle coordinates, not our forward result, exercise the inverse.
        inputs[1].write(encodePositions('uint32x4', projected));
        execute(device, compiled);
        for (let direction = 0; direction < 2; direction++) {
          expect(new Uint32Array((await validities[direction].readAsync()).buffer)).toEqual(
            new Uint32Array(rowCount).fill(1)
          );
          const actual = new Float32Array((await outputs[direction].readAsync()).buffer);
          const expected = direction === 0 ? projected : positions;
          for (let row = 0; row < rowCount; row++) {
            for (let axis = 0; axis < 2; axis++) {
              const offset = row * 4 + axis * 2;
              expect(
                Math.abs(actual[offset] + actual[offset + 1] - expected[row][axis])
              ).toBeLessThan(direction === 0 ? 20 : 0.0001);
            }
          }
        }
      }
    }
  } finally {
    compiled.destroy();
    for (const contributor of contributors) contributor.destroy();
    for (const buffer of [...inputs, ...outputs, ...validities]) buffer.destroy();
  }
}, 60000);

it('runs classic double-single arithmetic within double-single error of the CPU reference', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) {
    return;
  }
  skipSoftwareDevice(device, context);
  // Metal may reassociate the classic error-free transforms; it keeps integer arithmetic.
  if (getPlatformFP64Arithmetic(device) !== 'classic') {
    context.skip();
  }
  // Inexact scales and large offsets make the result depend on the low limbs, so missing or
  // zero fp64arithmetic uniforms (SPLIT = 0 disables splitting) show up as float32-sized errors.
  const program: ProjectionProgram = {
    precision: 'double-single',
    operations: [
      {type: 'affine', scale: [1 / 3, 7 / 9], offset: [123456.789, -98765.4321]},
      {type: 'unit', factor: 0.3048}
    ]
  };
  const coordinates = [
    [1234.5678, -4321.875],
    [-0.000123, 98765.4321],
    [33333.333, 0.1]
  ].map(point => point.map(Math.fround));
  const graph = new GPUCommandGraph(device);
  const inputBuffer = device.createBuffer({
    data: new Float32Array(coordinates.flat()),
    usage: Buffer.STORAGE
  });
  const outputBuffer = device.createBuffer({
    byteLength: coordinates.length * 16,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const contributor = new GPUProjectionProgram({
    projection: compileProjectionProgram(program, {inputFormat: 'float32x2'}),
    positions: importView(graph, 'classic-input', inputBuffer, 'float32x2', coordinates.length),
    output: importView(graph, 'classic-output', outputBuffer, 'float32x4', coordinates.length)
  });
  contributor.addToGraph(graph);
  const compiled = await graph.compileAsync();
  try {
    execute(device, compiled);
    const output = new Float32Array((await outputBuffer.readAsync()).buffer);
    for (let row = 0; row < coordinates.length; row++) {
      const expected = evaluateProjectionProgram(program, [
        coordinates[row][0],
        coordinates[row][1]
      ]);
      expect(expected.valid).toBe(true);
      const x = output[row * 4] + output[row * 4 + 1];
      const y = output[row * 4 + 2] + output[row * 4 + 3];
      // Float32 rounding of these magnitudes is about 1e-3; double-single is far below 1e-6.
      expect(Math.abs(x - expected.position[0]), `x ${row}`).toBeLessThan(1e-6);
      expect(Math.abs(y - expected.position[1]), `y ${row}`).toBeLessThan(1e-6);
    }
  } finally {
    compiled.destroy();
    contributor.destroy();
    inputBuffer.destroy();
    outputBuffer.destroy();
  }
});

function skipSoftwareDevice(device: Device, context: TestContext): void {
  // Like the P.1 projection tests, composed integer-fp64 shaders exceed SwiftShader's practical
  // compilation budget, even for the two-axis unit smoke test. CPU compiler tests run in CI;
  // hardware adapters run all numerical, inline/graph, and parameter-update checks.
  if (device.info.gpu === 'software' || device.info.gpuType === 'cpu' || device.info.fallback) {
    context.skip();
  }
}

function encodePositions(
  format: ProjectionInputFormat,
  points: number[][]
): Float32Array | Uint32Array {
  if (format === 'uint32x4') {
    return new Uint32Array(Float64Array.from(points.flat()).buffer);
  }
  if (format === 'float32x2') {
    return Float32Array.from(points.flat());
  }
  return Float32Array.from(
    points.flatMap(point =>
      point.flatMap(value => [
        Math.fround(value),
        Number.isFinite(value) ? value - Math.fround(value) : 0
      ])
    )
  );
}

function importView<Format extends GPUVectorFormat, Parameters>(
  graph: GPUCommandGraph<Parameters>,
  id: string,
  buffer: Buffer,
  format: Format,
  length: number,
  byteOffset = 0
): GPUGraphDataView<Format> {
  const handle = graph.importBuffer(
    {id, byteLength: buffer.byteLength, usage: buffer.usage},
    buffer
  );
  return graph.createDataView(handle, {format, length, byteOffset});
}

function execute(device: Device, compiled: ReturnType<GPUCommandGraph['compile']>): void {
  const encoder = device.createCommandEncoder();
  compiled.encode(encoder, {parameters: undefined});
  device.submit(encoder.finish());
}
