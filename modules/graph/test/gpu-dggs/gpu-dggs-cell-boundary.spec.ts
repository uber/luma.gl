// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {GPUA5CellBoundary} from '@luma.gl/graph/gpu-a5';
import {ArrowDggsPolygonRenderer} from '../../../../examples/arrow/arrow-dggs-polygons/arrow-dggs-polygon-renderer';
import {
  GPUH3CellBoundary,
  GPUH3CellBoundaryOffsets,
  GPUH3CompactCellBoundary
} from '@luma.gl/graph/gpu-h3';
import {Texture, Buffer} from '@luma.gl/core';
import {getWebGPUTestDevice} from '@luma.gl/core/test-utils';
import {
  GPUDGGSCellBoundary,
  getDGGSCellBoundaryCapacity,
  gpuDGGSCellBoundary,
  gpuDGGSCellProjection,
  type GPUDGGSCellBoundaryResult
} from '@luma.gl/graph/gpu-dggs';
import {GPUCommandGraph, type GPUGraphDataView} from '../../src/gpu-core/gpu-command-graph';
import {GPUGraph} from '../../src/gpu-core/gpu-graph';
import {gpuIf} from '../../src/gpu-core/gpu-control-flow-operation';
import {gpuScalarLiteral} from '../../src/gpu-core/gpu-semantic-state-operation';
import {GPUData, GPUVector} from '@luma.gl/graph/gpu-data';
import {
  compileProjectionProgram,
  gpuProjectCoordinates,
  type GPUProjectCoordinatesResult
} from '@luma.gl/graph/gpu-project';
import {cellToBoundary as getA5Boundary, cellToLonLat as getA5Center} from 'a5-js';
import {
  cellToBoundary as getH3Boundary,
  cellToLatLng as getH3Center,
  getPentagons,
  getRes0Cells,
  gridDisk
} from 'h3-js';
import {expect, it, vi} from 'vitest';

/** Cover all pentagons and their immediate face-crossing neighbors at every resolution, plus every base cell. */
const H3_KEYS = [
  ...new Set([
    ...getRes0Cells(),
    ...Array.from({length: 16}, (_, resolution) => resolution).flatMap(resolution =>
      getPentagons(resolution).flatMap(cell => gridDisk(cell, 1))
    )
  ])
]
  .map(cell => BigInt(`0x${cell}`))
  .concat([0x89283080c83ffffn, 0n]);
/** Includes an A5 triangle, a pentagon, and the reserved zero key. */
const A5_KEYS = [0x0500000000000000n, 0x1a38000000000000n, 0n];

/** Known corner order and malformed keys for four-corner families. */
const QUADRILATERALS = {
  s2: {
    keys: [0x1000000000000000n, 0n, 0xd000000000000000n, 2n],
    corners: [
      [-45, -35.26438968],
      [-45, 35.26438968],
      [45, 35.26438968],
      [45, -35.26438968]
    ]
  },
  quadkey: {
    keys: [1n << 58n, 0n, 30n << 58n, (1n << 58n) | 4n],
    corners: [
      [-180, 85.05112878],
      [0, 85.05112878],
      [0, 0],
      [-180, 0]
    ]
  },
  geohash: {
    keys: [(1n << 60n) | 24n, 0n, 13n << 60n, (1n << 60n) | 32n],
    corners: [
      [0, 45],
      [45, 45],
      [45, 0],
      [0, 0]
    ]
  }
};

it('renders projected boundaries from both key sources in the Global Grids example', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();

  const width = 256;
  const height = 128;
  const target = device.createTexture({
    width,
    height,
    format: device.preferredColorFormat,
    usage: Texture.RENDER_ATTACHMENT | Texture.COPY_SRC
  });
  const framebuffer = device.createFramebuffer({width, height, colorAttachments: [target]});
  const memory = target.computeMemoryLayout({width, height});
  const readback = device.createBuffer({
    byteLength: memory.byteLength,
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  const renderer = new ArrowDggsPolygonRenderer(device, {encoding: 'h3'});
  try {
    for (const encoding of ['geohash', 'quadkey', 's2', 'a5', 'h3'] as const) {
      let packedPixels: Uint8Array | undefined;
      for (const sourceKind of ['uint64', 'utf8'] as const) {
        renderer.setProps({encoding, sourceKind});
        expect(renderer.getMetrics().rowCount).toBe(renderer.uint64Table.numRows);
        const encoder = device.createCommandEncoder();
        try {
          renderer.predraw(encoder);
          const pass = encoder.beginRenderPass({framebuffer, clearColor: [0, 0, 0, 1]});
          try {
            renderer.draw(pass, {aspect: width / height});
          } finally {
            pass.end();
          }
          device.submit(encoder.finish());
        } finally {
          encoder.destroy();
        }
        target.readBuffer({width, height}, readback);
        const bytes = await readback.readAsync();
        expect(
          bytes.some((component, index) => index % 4 !== 3 && component > 0),
          `${encoding} ${sourceKind} draws at least one edge`
        ).toBe(true);
        if (packedPixels) {
          const expected = packedPixels;
          const differences = bytes.reduce(
            (count, component, index) => count + Number(component !== expected[index]),
            0
          );
          expect(differences, `${encoding} has matching projected paths from both sources`).toBe(0);
        } else {
          packedPixels = bytes;
        }
      }
    }
  } finally {
    renderer.destroy();
    readback.destroy();
    framebuffer.destroy();
    target.destroy();
  }
});

it.for([
  'h3',
  'a5'
] as const)('projects %s boundary slots and cell centers in one caller-owned submission', async (family, {
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  const keys = family === 'h3' ? [0x89283080c83ffffn, H3_KEYS[4]] : A5_KEYS.slice(0, 2);
  const cells = new GPUVector({
    type: 'data',
    name: 'cells',
    format: 'uint32x2',
    ownsData: true,
    data: [[keys[0]], [0n, keys[1]]].map(
      chunk =>
        new GPUData({
          format: 'uint32x2',
          length: chunk.length,
          ownsBuffer: true,
          buffer: device.createBuffer({
            data: Uint32Array.from(
              chunk.flatMap(key => [Number(key & 0xffffffffn), Number(key >> 32n)])
            ),
            usage: Buffer.STORAGE
          })
        })
    )
  });
  const capacity = getDGGSCellBoundaryCapacity(family);
  const graph = new GPUGraph();
  graph.compiler.vector('cells', 'uint32x2', 3, {chunkLengths: [1, 2], external: true});
  const program = compileProjectionProgram({
    precision: 'local-f32',
    arithmetic: 'float32',
    operations: [{type: 'affine', scale: [2, 3], offset: [1, -1]}]
  });
  function seedVector<Format extends 'uint32' | 'float32x2'>(
    name: string,
    format: Format,
    chunkLengths: number[]
  ) {
    graph.compiler.vector(name, format, {chunkLengths, external: true});
    return new GPUVector({
      type: 'data',
      format,
      ownsData: true,
      data: chunkLengths.map(
        length =>
          new GPUData({
            format,
            length,
            ownsBuffer: true,
            buffer: device!.createBuffer({
              byteLength: length * (format === 'float32x2' ? 8 : 4),
              usage: Buffer.STORAGE | Buffer.COPY_SRC
            })
          })
      )
    });
  }
  const seed = {
    vertices: seedVector('vertices', 'float32x2', [capacity, 2 * capacity]),
    centers: seedVector('centers', 'float32x2', [1, 2]),
    counts: seedVector('counts', 'uint32', [1, 2]),
    validCenters: seedVector('validCenters', 'uint32', [1, 2])
  };
  const enabled = graph.compiler.scalar('enabled', 'uint32');
  graph
    .add(gpuScalarLiteral, {output: enabled, value: 1})
    .add(gpuIf, {
      predicate: {id: 'compute-cells', source: 'gpu', value: enabled},
      body: [
        gpuDGGSCellBoundary.bind({family, cells: 'cells', vertices: 'vertices', counts: 'counts'}),
        gpuDGGSCellProjection.bind({
          family,
          cells: 'cells',
          output: 'centers',
          validity: 'validCenters'
        })
      ]
    })
    .add(gpuProjectCoordinates, {input: 'vertices', output: 'projected', program})
    .add(gpuProjectCoordinates, {
      input: 'centers',
      inputValidity: 'validCenters',
      output: 'projectedCenters',
      validity: 'projectedCenterValidity',
      program
    });
  const compiled = graph.compile(device, {
    outputs: {
      projected: {type: 'vector', format: 'float32x2'},
      counts: {type: 'vector', format: 'uint32'},
      projectedCenters: {type: 'vector', format: 'float32x2'},
      projectedCenterValidity: {type: 'vector', format: 'uint32'}
    }
  });
  const encoder = device.createCommandEncoder();
  const projectedBytes = 3 * capacity * 8;
  const staging = device.createBuffer({
    byteLength: projectedBytes + 3 * (4 + 8 + 4),
    usage: Buffer.COPY_DST | Buffer.MAP_READ
  });
  const submit = vi.spyOn(device, 'submit');
  try {
    const execution = compiled.prepare({cells, ...seed});
    const {projected, counts, projectedCenters, projectedCenterValidity} = execution.outputs;
    try {
      expect(projected.data.map((chunk: GPUData) => chunk.length)).toEqual([
        capacity,
        2 * capacity
      ]);
      expect(counts.data.map((chunk: GPUData) => chunk.length)).toEqual([1, 2]);
      expect(projectedCenters.data.map((chunk: GPUData) => chunk.length)).toEqual([1, 2]);
      expect(projectedCenterValidity.data.map((chunk: GPUData) => chunk.length)).toEqual([1, 2]);
      execution.encode(encoder);
      let destinationOffset = 0;
      for (const vector of [projected, counts, projectedCenters, projectedCenterValidity]) {
        for (const chunk of vector.data) {
          const size = chunk.length * (vector.format === 'float32x2' ? 8 : 4);
          encoder.copyBufferToBuffer({
            sourceBuffer: chunk.buffer instanceof Buffer ? chunk.buffer : chunk.buffer.buffer,
            sourceOffset: chunk.byteOffset,
            destinationBuffer: staging,
            destinationOffset,
            size
          });
          destinationOffset += size;
        }
      }
      expect(submit).not.toHaveBeenCalled();
      device.submit(encoder.finish());
      const bytes = await staging.readAsync();
      const coordinates = new Float32Array(bytes.buffer, bytes.byteOffset, 3 * capacity * 2);
      const vertexCounts = new Uint32Array(bytes.buffer, bytes.byteOffset + projectedBytes, 3);
      const centerCoordinates = new Float32Array(
        bytes.buffer,
        bytes.byteOffset + projectedBytes + 12,
        6
      );
      const centerFlags = new Uint32Array(bytes.buffer, bytes.byteOffset + projectedBytes + 36, 3);
      expect(Array.from(centerFlags)).toEqual([1, 0, 1]);
      expect(Array.from(centerCoordinates.slice(2, 4))).toEqual([0, 0]);
      expect(vertexCounts[1]).toBe(0);
      for (const [index, key] of keys.entries()) {
        const ring =
          family === 'h3'
            ? getH3Boundary(key.toString(16), true)
            : getA5Boundary(key, {segments: 1, closedRing: true});
        const row = index * 2;
        expect(vertexCounts[row]).toBe(ring.length);
        const [centerLongitude, centerLatitude] =
          family === 'h3' ? [...getH3Center(key.toString(16))].reverse() : getA5Center(key);
        const centerLongitudeDelta = Math.abs(
          centerCoordinates[row * 2] - (centerLongitude * 2 + 1)
        );
        expect(Math.min(centerLongitudeDelta, Math.abs(centerLongitudeDelta - 720))).toBeLessThan(
          0.06
        );
        expect(Math.abs(centerCoordinates[row * 2 + 1] - (centerLatitude * 3 - 1))).toBeLessThan(
          0.09
        );
        for (const [vertex, [longitude, latitude]] of ring.entries()) {
          const offset = 2 * (row * capacity + vertex);
          const longitudeDelta = Math.abs(coordinates[offset] - (longitude * 2 + 1));
          expect(Math.min(longitudeDelta, Math.abs(longitudeDelta - 720))).toBeLessThan(0.06);
          expect(Math.abs(coordinates[offset + 1] - (latitude * 3 - 1))).toBeLessThan(0.09);
        }
      }
    } finally {
      execution.destroy();
      projected.destroy();
      projectedCenters.destroy();
      projectedCenterValidity.destroy();
    }
  } finally {
    submit.mockRestore();
    staging.destroy();
    encoder.destroy();
    compiled.destroy();
    cells.destroy();
    for (const vector of Object.values(seed)) vector.destroy();
  }
});

it('decodes all five resident boundary families with sliced buffers and per-cell counts', async context => {
  const device = await getWebGPUTestDevice();
  if (!device) return context.skip();
  for (const family of ['h3', 'a5', 's2', 'quadkey', 'geohash'] as const) {
    const h3 = family === 'h3';
    const a5 = family === 'a5';
    const keys = h3 ? H3_KEYS : a5 ? A5_KEYS : QUADRILATERALS[family].keys;
    const capacity = getDGGSCellBoundaryCapacity(family);
    const format = h3 ? 'float32x2' : 'float32x4';
    const components = h3 ? 2 : 4;
    // Match the coordinate tolerances used by the existing Arrow parity suite.
    const tolerance = family === 'quadkey' ? 0.1 : a5 ? 0.01 : 0.03;
    const wordOrder = h3 ? 'little-endian' : 'high-low';
    const words = new Uint32Array(1 + keys.length * 2);
    keys.forEach((key, index) => {
      const lower = Number(key & 0xffffffffn);
      const upper = Number(key >> 32n);
      words.set(h3 ? [lower, upper] : [upper, lower], 1 + index * 2);
    });
    const cellsBuffer = device.createBuffer({data: words, usage: Buffer.STORAGE});
    const verticesBuffer = device.createBuffer({
      data: new Float32Array(1 + keys.length * capacity * components).fill(-1),
      usage: Buffer.STORAGE | Buffer.COPY_SRC
    });
    const countsBuffer = device.createBuffer({
      data: new Uint32Array(1 + keys.length).fill(100),
      usage: Buffer.STORAGE | Buffer.COPY_SRC
    });
    const graph = new GPUCommandGraph<void>(device);
    const cellsHandle = graph.importBuffer(
      {id: 'cells', byteLength: cellsBuffer.byteLength, usage: cellsBuffer.usage},
      cellsBuffer
    );
    const verticesHandle = graph.importBuffer(
      {id: 'vertices', byteLength: verticesBuffer.byteLength, usage: verticesBuffer.usage},
      verticesBuffer
    );
    const countsHandle = graph.importBuffer(
      {id: 'counts', byteLength: countsBuffer.byteLength, usage: countsBuffer.usage},
      countsBuffer
    );
    const cells = graph.createDataView(cellsHandle, {
      format: 'uint32x2',
      length: keys.length,
      byteOffset: 4
    });
    const vertices = graph.createDataView(verticesHandle, {
      format,
      length: keys.length * capacity,
      byteOffset: 4
    });
    const counts = graph.createDataView(countsHandle, {
      format: 'uint32',
      length: keys.length,
      byteOffset: 4
    });
    const shorter = graph.createDataView(verticesHandle, {format, length: capacity, byteOffset: 4});
    expect(() => new GPUDGGSCellBoundary({family, cells, vertices: shorter})).toThrow(
      /output lengths/
    );
    const props = {cells, vertices, counts, wordOrder} as const;
    if (h3) new GPUH3CellBoundary(props).addToGraph(graph);
    else if (a5) new GPUA5CellBoundary(props).addToGraph(graph);
    else {
      graph.add(gpuDGGSCellBoundary, {id: family, family, ...props});
      const result = graph.getContribution<GPUDGGSCellBoundaryResult>(family);
      expect(result.vertices).toBe(vertices);
      expect(result.counts).toBe(counts);
    }
    const compact = h3 ? addCompactH3TestPasses(graph, cells, keys) : undefined;
    const compiled = graph.compile();
    try {
      const commandEncoder = device.createCommandEncoder();
      compiled.encode(commandEncoder, {parameters: undefined});
      device.submit(commandEncoder.finish());
      const [vertexBytes, countBytes] = await Promise.all([
        verticesBuffer.readAsync(),
        countsBuffer.readAsync()
      ]);
      const values = new Float32Array(
        vertexBytes.buffer,
        vertexBytes.byteOffset,
        vertexBytes.byteLength / 4
      );
      const lengths = new Uint32Array(
        countBytes.buffer,
        countBytes.byteOffset,
        countBytes.byteLength / 4
      );
      expect(values[0]).toBe(-1);
      expect(lengths[0]).toBe(100);
      for (let rowIndex = 0; rowIndex < keys.length; rowIndex++) {
        const key = keys[rowIndex];
        const expected = h3
          ? key
            ? getH3Boundary(key.toString(16), true)
            : []
          : a5
            ? key
              ? getA5Boundary(key, {segments: 1, closedRing: true})
              : []
            : rowIndex === 0
              ? [...QUADRILATERALS[family].corners, QUADRILATERALS[family].corners[0]]
              : [];
        expect(lengths[rowIndex + 1], `${family} ${key.toString(16)} count`).toBe(expected.length);
        for (let vertexIndex = 0; vertexIndex < capacity; vertexIndex++) {
          const [longitude, latitude] = expected[vertexIndex] ?? expected[0] ?? [0, 0];
          const offset = 1 + (rowIndex * capacity + vertexIndex) * components;
          if (expected.length === 0) {
            expect([...values.slice(offset, offset + components)]).toEqual(
              new Array(components).fill(0)
            );
          } else {
            const longitudeDelta = Math.abs(values[offset] - longitude);
            expect(
              Math.min(longitudeDelta, Math.abs(longitudeDelta - 360)),
              `${family} ${key.toString(16)} vertex ${vertexIndex} longitude`
            ).toBeLessThanOrEqual(tolerance);
            expect(
              Math.abs(values[offset + 1] - latitude),
              `${family} ${key.toString(16)} vertex ${vertexIndex} latitude`
            ).toBeLessThanOrEqual(tolerance);
            if (vertexIndex >= expected.length - 1) {
              const firstOffset = 1 + rowIndex * capacity * components;
              expect([...values.slice(offset, offset + components)]).toEqual([
                ...values.slice(firstOffset, firstOffset + components)
              ]);
            }
          }
          if (!h3) expect([...values.slice(offset + 2, offset + 4)]).toEqual([0, 0]);
        }
      }
      await compact?.verify();
    } finally {
      compact?.destroy();
      compiled.destroy();
      expect(cellsBuffer.destroyed).toBe(false);
      cellsBuffer.destroy();
      verticesBuffer.destroy();
      countsBuffer.destroy();
    }
  }
});

it('projects graph-owned boundary slots and reads counts to the same command submission', async ({
  skip
}) => {
  const device = await getWebGPUTestDevice();
  if (!device) return skip();
  using graph = new GPUCommandGraph(device);
  const key = H3_KEYS[0];
  const input = device.createBuffer({
    data: Uint32Array.of(Number(key & 0xffffffffn), Number(key >> 32n), 0, 0),
    usage: Buffer.STORAGE
  });
  const output = device.createBuffer({byteLength: 24, usage: Buffer.COPY_DST | Buffer.MAP_READ});
  try {
    const source = graph.importBuffer({id: 'input', byteLength: 16, usage: input.usage}, input);
    const cells = graph.createDataView(source, {format: 'uint32x2', length: 2});
    graph.add(gpuDGGSCellBoundary, {id: 'boundary', family: 'h3', cells, counts: true});
    const {vertices, counts} =
      graph.getContribution<GPUDGGSCellBoundaryResult<'float32x2'>>('boundary');
    expect(vertices.length).toBe(2 * getDGGSCellBoundaryCapacity('h3'));
    expect(vertices.buffer.transient).toBe(true);
    expect(counts!.buffer.transient).toBe(true);
    graph.add(gpuProjectCoordinates, {
      id: 'projection',
      input: vertices,
      program: compileProjectionProgram({
        precision: 'local-f32',
        arithmetic: 'float32',
        operations: [{type: 'unit', factor: 2}]
      })
    });
    const {output: projected} =
      graph.getContribution<GPUProjectCoordinatesResult<'float32x2', 'data'>>('projection');
    expect(projected.length).toBe(vertices.length);
    const destination = graph.importBuffer(
      {id: 'readback', byteLength: output.byteLength, usage: output.usage},
      output
    );
    graph.addCopyPass({
      id: 'inspect-boundary',
      resources: [
        {buffer: projected, usage: 'copy-source'},
        {buffer: counts!, usage: 'copy-source'},
        {buffer: destination, usage: 'copy-destination'}
      ],
      compile: () => ({
        encode: ({commandEncoder, getBuffer}) => {
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(counts!),
            destinationBuffer: getBuffer(destination),
            size: 8
          });
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(projected),
            destinationBuffer: getBuffer(destination),
            destinationOffset: 8,
            size: 8
          });
          commandEncoder.copyBufferToBuffer({
            sourceBuffer: getBuffer(projected),
            destinationBuffer: getBuffer(destination),
            sourceOffset: getDGGSCellBoundaryCapacity('h3') * 8,
            destinationOffset: 16,
            size: 8
          });
        }
      })
    });
    using compiled = graph.compile();
    const encoder = device.createCommandEncoder();
    try {
      compiled.encode(encoder, {parameters: undefined});
      device.submit(encoder.finish());
      const bytes = await output.readAsync();
      const boundary = getH3Boundary(key.toString(16), true);
      expect(Array.from(new Uint32Array(bytes.buffer, bytes.byteOffset, 2))).toEqual([
        boundary.length,
        0
      ]);
      const coordinates = new Float32Array(bytes.buffer, bytes.byteOffset + 8, 4);
      expect(coordinates[0]).toBeCloseTo(boundary[0][0] * 2, 2);
      expect(coordinates[1]).toBeCloseTo(boundary[0][1] * 2, 2);
      expect(Array.from(coordinates.slice(2))).toEqual([0, 0]);
    } finally {
      encoder.destroy();
    }
  } finally {
    output.destroy();
    input.destroy();
  }
});

/** Registers the offset and compact write stages in a single GPU graph. */
function addCompactH3TestPasses(
  graph: GPUCommandGraph<void>,
  cells: GPUGraphDataView<'uint32x2'>,
  keys: bigint[]
) {
  const {device} = graph;
  const rings = keys.map(key => (key ? getH3Boundary(key.toString(16), true) : []));
  const expectedOffsets = [0];
  for (const ring of rings) expectedOffsets.push(expectedOffsets.at(-1)! + ring.length);
  const expectedVertices = rings.flat().flat();
  const offsetsBuffer = device.createBuffer({
    byteLength: expectedOffsets.length * 4,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const verticesBuffer = device.createBuffer({
    byteLength: expectedVertices.length * 4,
    usage: Buffer.STORAGE | Buffer.COPY_SRC
  });
  const offsets = graph.createDataView(
    graph.importBuffer(
      {id: 'compact-offsets', byteLength: offsetsBuffer.byteLength, usage: offsetsBuffer.usage},
      offsetsBuffer
    ),
    {format: 'uint32', length: expectedOffsets.length}
  );
  const vertices = graph.createDataView(
    graph.importBuffer(
      {id: 'compact-vertices', byteLength: verticesBuffer.byteLength, usage: verticesBuffer.usage},
      verticesBuffer
    ),
    {format: 'float32x2', length: expectedVertices.length / 2}
  );
  new GPUH3CellBoundaryOffsets({cells, offsets}).addToGraph(graph);
  new GPUH3CompactCellBoundary({cells, offsets, vertices}).addToGraph(graph);
  return {
    verify: async () => {
      const [offsetBytes, vertexBytes] = await Promise.all([
        offsetsBuffer.readAsync(),
        verticesBuffer.readAsync()
      ]);
      expect([
        ...new Uint32Array(offsetBytes.buffer, offsetBytes.byteOffset, expectedOffsets.length)
      ]).toEqual(expectedOffsets);
      const actual = new Float32Array(
        vertexBytes.buffer,
        vertexBytes.byteOffset,
        expectedVertices.length
      );
      expectedVertices.forEach((coordinate, index) => {
        const difference = Math.abs(actual[index] - coordinate);
        expect(
          index % 2 ? difference : Math.min(difference, Math.abs(difference - 360)),
          `compact coordinate ${index}`
        ).toBeLessThanOrEqual(0.03);
      });
    },
    destroy: () => {
      offsetsBuffer.destroy();
      verticesBuffer.destroy();
    }
  };
}
