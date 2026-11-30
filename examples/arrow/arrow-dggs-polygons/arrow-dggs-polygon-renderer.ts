// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  packDggsA5CellKey,
  packDggsGeohashKey,
  packDggsH3CellKey,
  packDggsQuadkeyKey,
  packDggsS2CellKey,
  convertDggsCellIdsToGPUKeys,
  makeGPUVectorFromArrow,
  type DggsCellEncoding,
  type PreparedDggsCellKeyGPUVector
} from '@luma.gl/graph/arrow';
import {Buffer, type CommandEncoder, type Device, type RenderPass} from '@luma.gl/core';
import {GPURenderable} from '@luma.gl/graph/gpu-tables';
import {GPUGraph, gpuExpression} from '@luma.gl/graph/gpu-graph';
import {getDGGSCellBoundaryCapacity, gpuDGGSCellBoundary} from '@luma.gl/graph/gpu-dggs';
import {compileProjectionProgram, gpuProjectCoordinates} from '@luma.gl/graph/gpu-project';
import type {GPUVector} from '@luma.gl/graph/gpu-data';
import type {Model} from '@luma.gl/engine';
import * as arrow from 'apache-arrow';
import {
  createDggsPolygonPathModel,
  createDggsPolygonShaderInputs,
  projectDggsViewportCenter,
  type DggsPolygonShaderInputs
} from './dggs-polygon-model';

/** Source key representation used by the DGGS polygon example. */
export type DggsSourceKind = 'uint64' | 'utf8';

/** Public configuration for the Arrow DGGS polygon layer. */
export type ArrowDggsPolygonRendererProps = {
  /** Active DGGS encoding column. */
  encoding?: DggsCellEncoding;
  /** Whether to prepare cells from packed Uint64 keys or UTF-8 tokens. */
  sourceKind?: DggsSourceKind;
  /** View center in longitude/latitude. */
  center?: [number, number];
  /** Map scale applied by the DGGS viewport shader. */
  scale?: number;
  /** Constant polygon stroke color. Defaults to the active encoding color. */
  color?: [number, number, number, number];
};

/** Metrics displayed by the Arrow DGGS polygon example control panel. */
export type ArrowDggsPolygonRendererMetrics = {
  /** Active DGGS encoding column. */
  activeColumn: DggsCellEncoding;
  /** Number of DGGS cells in the sample table. */
  rowCount: number;
  /** Bytes used by the active key representation. */
  keyBytes: number;
  /** Bytes used by prepared boundary path data. */
  pathBytes: number;
  /** Temporary input and intermediate coordinate bytes used while generating paths. */
  transientBytes: number;
};

type DggsPreparedInput = {
  verticesPerCell: number;
  projected: GPUVector<'float32x2'>;
  counts: GPUVector<'uint32'>;
  keyByteLength: number;
  transientByteLength: number;
  encode: (encoder: CommandEncoder) => void;
  destroy: () => void;
};

// Halving longitude admits continuous rings that cross ±180°. Mercator is linear in longitude,
// so restoring the original scale after projection keeps those edges continuous.
const dggsProjection = compileProjectionProgram({
  precision: 'local-f32',
  arithmetic: 'float32',
  operations: [
    {type: 'unit', factor: Math.PI / 180},
    {type: 'web-mercator', arithmetic: 'float32', radius: 1 / Math.PI},
    {type: 'affine', scale: [2, 1], offset: [0, 0]}
  ]
});

const SAMPLE_GEOHASH_PRECISION = 2;
const SAMPLE_QUADKEY_ZOOM = 5;
const SAMPLE_S2_LEVEL = 4;

const SAMPLE_GEOHASHES = [
  '9q8yyk',
  '9q9j7n',
  'dr5reg',
  'dr72h7',
  'gcpvj0',
  'u4pruy',
  'xn774c',
  'r3gx2f',
  '6gkzwg',
  'ezs42e',
  'kbc6wj',
  's00000'
].map(geohash => geohash.slice(0, SAMPLE_GEOHASH_PRECISION));

const SAMPLE_LOCATIONS: Array<[number, number]> = [
  [-122.42, 37.78],
  [-118.24, 34.05],
  [-73.98, 40.75],
  [-71.06, 42.36],
  [-0.12, 51.5],
  [10.75, 59.91],
  [116.39, 39.9],
  [151.21, -33.86],
  [-58.38, -34.6],
  [-43.17, -22.91],
  [28.04, -26.2],
  [77.21, 28.61]
];

const SAMPLE_S2_KEYS = [
  makeSampleS2CellKey(0, [0, 1, 2, 3, 0]),
  makeSampleS2CellKey(0, [1, 2, 3, 0, 1]),
  makeSampleS2CellKey(1, [2, 2, 1, 0, 3]),
  makeSampleS2CellKey(1, [3, 0, 1, 1, 2]),
  makeSampleS2CellKey(2, [0, 3, 3, 2, 1]),
  makeSampleS2CellKey(2, [2, 1, 0, 2, 3]),
  makeSampleS2CellKey(3, [1, 1, 2, 0, 0]),
  makeSampleS2CellKey(3, [3, 2, 0, 1, 1]),
  makeSampleS2CellKey(4, [0, 2, 1, 3, 2]),
  makeSampleS2CellKey(4, [2, 3, 0, 0, 1]),
  makeSampleS2CellKey(5, [1, 0, 3, 2, 2]),
  makeSampleS2CellKey(5, [3, 1, 1, 0, 3])
] as const;

const SAMPLE_A5_KEYS = [
  0x1ae0000000000000n,
  0x1960000000000000n,
  0x24e0000000000000n,
  0x2620000000000000n,
  0x6360000000000000n,
  0x0c20000000000000n,
  0x8160000000000000n,
  0x8f60000000000000n,
  0x3220000000000000n,
  0x3920000000000000n,
  0x46a0000000000000n,
  0x75e0000000000000n
] as const;

const SAMPLE_H3_KEYS = [
  0x822837fffffffffn,
  0x8229a7fffffffffn,
  0x822a17fffffffffn,
  0x822a37fffffffffn,
  0x822f5ffffffffffn,
  0x82be0ffffffffffn,
  0x82a8a7fffffffffn,
  0x827a6ffffffffffn,
  0x823da7fffffffffn,
  0x824997fffffffffn,
  0x828c17fffffffffn,
  0x82464ffffffffffn
] as const;

const ENCODING_COLORS: Record<DggsCellEncoding, [number, number, number, number]> = {
  geohash: [72, 205, 217, 235],
  quadkey: [255, 186, 73, 235],
  s2: [152, 221, 132, 235],
  a5: [238, 128, 255, 235],
  h3: [255, 112, 112, 235]
};
const DEFAULT_DGGS_CENTER: [number, number] = [0, 18];
const DEFAULT_DGGS_SCALE = 1.25;

/** Example layer that prepares Arrow DGGS cell keys and renders their GPU-decoded boundaries. */
export class ArrowDggsPolygonRenderer extends GPURenderable<[RenderPass, {aspect: number}]> {
  readonly device: Device;
  readonly uint64Table = makeDggsUint64Table();
  readonly stringTable = makeDggsStringTable();
  readonly shaderInputs: DggsPolygonShaderInputs = createDggsPolygonShaderInputs();
  readonly preparedInputs: Partial<Record<string, DggsPreparedInput>> = {};
  activeEncoding: DggsCellEncoding;
  activeSourceKind: DggsSourceKind;
  activeInput!: DggsPreparedInput;
  readonly pathModel: Model;
  props: ArrowDggsPolygonRendererProps;

  constructor(device: Device, props: ArrowDggsPolygonRendererProps = {}) {
    super();
    if (device.type !== 'webgpu') {
      throw new Error('Global Grids example requires WebGPU');
    }
    this.device = device;
    this.props = props;
    this.activeEncoding = props.encoding ?? 'geohash';
    this.activeSourceKind = props.sourceKind ?? 'uint64';
    this.activeInput = this.getOrCreatePreparedInput(this.activeEncoding, this.activeSourceKind);
    this.pathModel = createDggsPolygonPathModel(this.device, this.shaderInputs);
  }

  setProps(props: ArrowDggsPolygonRendererProps): void {
    const encoding = props.encoding ?? this.activeEncoding;
    const sourceKind = props.sourceKind ?? this.activeSourceKind;
    this.activeInput = this.getOrCreatePreparedInput(encoding, sourceKind);
    this.props = {...this.props, ...props};
    this.activeEncoding = encoding;
    this.activeSourceKind = sourceKind;
  }

  override predraw(commandEncoder: CommandEncoder): void {
    this.activeInput.encode(commandEncoder);
  }

  override draw(renderPass: RenderPass, props: {aspect: number}): void {
    const {verticesPerCell, projected, counts} = this.activeInput;
    const [red, green, blue, alpha] = this.props.color ?? ENCODING_COLORS[this.activeEncoding];
    this.shaderInputs.setProps({
      dggsViewport: {
        center: projectDggsViewportCenter(this.props.center ?? DEFAULT_DGGS_CENTER),
        scale: this.props.scale ?? DEFAULT_DGGS_SCALE,
        aspect: props.aspect,
        color: [red / 255, green / 255, blue / 255, alpha / 255],
        verticesPerCell
      }
    });
    for (const [index, chunk] of counts.data.entries()) {
      if (!chunk.length) continue;
      this.pathModel.setBindings({
        vertices: projected.data[index].buffer,
        vertexCounts: chunk.buffer
      });
      this.pathModel.setInstanceCount(chunk.length * (verticesPerCell - 1));
      this.pathModel.draw(renderPass);
    }
  }

  destroy(): void {
    this.pathModel.destroy();
    for (const preparedInput of Object.values(this.preparedInputs)) {
      preparedInput?.destroy();
    }
  }

  getMetrics(): ArrowDggsPolygonRendererMetrics {
    const {keyByteLength, projected, counts, transientByteLength} = this.activeInput;
    return {
      activeColumn: this.activeEncoding,
      rowCount: counts.length,
      keyBytes: keyByteLength,
      pathBytes: projected.length * 8 + counts.length * 4,
      transientBytes: transientByteLength
    };
  }

  getOrCreatePreparedInput(
    encoding: DggsCellEncoding,
    sourceKind: DggsSourceKind
  ): DggsPreparedInput {
    const cacheKey = `${sourceKind}-${encoding}`;
    const cachedInput = this.preparedInputs[cacheKey];
    if (cachedInput) {
      return cachedInput;
    }

    const id = `dggs-${sourceKind}-${encoding}`;
    const preparedKeys: PreparedDggsCellKeyGPUVector | undefined =
      sourceKind === 'utf8'
        ? convertDggsCellIdsToGPUKeys(
            this.device,
            getTableVector<arrow.Utf8>(this.stringTable, encoding),
            {id, encoding}
          )
        : undefined;
    const cells =
      preparedKeys?.keys ??
      makeGPUVectorFromArrow(
        this.device,
        getTableVector<arrow.Uint64>(this.uint64Table, encoding),
        {id, format: 'uint32x2', usage: Buffer.STORAGE | Buffer.COPY_DST}
      );
    const destroyCells = () => (preparedKeys ? preparedKeys.destroy() : cells.destroy());
    const verticesPerCell = getDGGSCellBoundaryCapacity(encoding);
    const graph = new GPUGraph();
    graph.addInput('cells', {type: 'vector', format: 'uint32x2'});
    graph
      .add(gpuDGGSCellBoundary, {
        family: encoding,
        cells: 'cells',
        vertices: 'lonLat',
        counts: 'counts'
      })
      .add(gpuExpression, {
        expression:
          'vec2(lonLat.x * 0.5, select(-85 > lonLat.y, -85, select(lonLat.y > 85, 85, lonLat.y)))',
        output: 'projectionInput'
      })
      .add(gpuProjectCoordinates, {
        input: 'projectionInput',
        output: 'projected',
        program: dggsProjection
      });
    try {
      const compiled = graph.compile(this.device, {
        outputs: {
          projected: {type: 'vector', format: 'float32x2'},
          counts: {type: 'vector', format: 'uint32'}
        }
      });
      try {
        const execution = compiled.prepare({inputs: {cells}});
        const {projected, counts} = execution.outputs;
        let recorded = false;
        const preparedInput: DggsPreparedInput = {
          verticesPerCell,
          projected,
          counts,
          keyByteLength: cells.length * 8,
          transientByteLength: (preparedKeys?.transientByteLength ?? 0) + projected.length * 16,
          encode: encoder => {
            if (recorded) return;
            execution.encode(encoder);
            recorded = true;
          },
          destroy: () => {
            execution.destroy();
            compiled.destroy();
            projected.destroy();
            counts.destroy();
            destroyCells();
          }
        };
        this.preparedInputs[cacheKey] = preparedInput;
        return preparedInput;
      } catch (error) {
        compiled.destroy();
        throw error;
      }
    } catch (error) {
      destroyCells();
      throw error;
    }
  }
}

function makeDggsUint64Table(): arrow.Table {
  return new arrow.Table({
    geohash: makeUint64Vector(SAMPLE_GEOHASHES.map(packDggsGeohashKey)),
    quadkey: makeUint64Vector(
      SAMPLE_LOCATIONS.map(location =>
        packDggsQuadkeyKey(getQuadkey(location, SAMPLE_QUADKEY_ZOOM))
      )
    ),
    s2: makeUint64Vector(SAMPLE_S2_KEYS),
    a5: makeUint64Vector(SAMPLE_A5_KEYS.map(packDggsA5CellKey)),
    h3: makeUint64Vector(SAMPLE_H3_KEYS.map(packDggsH3CellKey))
  });
}

function makeDggsStringTable(): arrow.Table {
  return new arrow.Table({
    geohash: arrow.vectorFromArray([...SAMPLE_GEOHASHES], new arrow.Utf8()),
    quadkey: arrow.vectorFromArray(
      SAMPLE_LOCATIONS.map(location => getQuadkey(location, SAMPLE_QUADKEY_ZOOM)),
      new arrow.Utf8()
    ),
    s2: arrow.vectorFromArray(SAMPLE_S2_KEYS.map(getS2Token), new arrow.Utf8()),
    a5: arrow.vectorFromArray(SAMPLE_A5_KEYS.map(getA5Token), new arrow.Utf8()),
    h3: arrow.vectorFromArray(SAMPLE_H3_KEYS.map(getH3Token), new arrow.Utf8())
  });
}

function makeUint64Vector(values: readonly bigint[]): arrow.Vector<arrow.Uint64> {
  const typedValues = new BigUint64Array(values.length);
  for (let valueIndex = 0; valueIndex < values.length; valueIndex++) {
    typedValues[valueIndex] = BigInt.asUintN(64, values[valueIndex] ?? 0n);
  }
  const uint64Type = new arrow.Uint64();
  const uint64Data = new arrow.Data(uint64Type, 0, typedValues.length, 0, {
    [arrow.BufferType.DATA]: typedValues
  });
  return new arrow.Vector([uint64Data]) as arrow.Vector<arrow.Uint64>;
}

function getTableVector<T extends arrow.DataType>(
  table: arrow.Table,
  columnName: string
): arrow.Vector<T> {
  const vector = table.getChild(columnName);
  if (!vector) {
    throw new Error(`DGGS example table is missing column "${columnName}"`);
  }
  return vector as arrow.Vector<T>;
}

function makeSampleS2CellKey(face: number, childPositions: readonly number[]): bigint {
  return packDggsS2CellKey(face, childPositions.slice(0, SAMPLE_S2_LEVEL));
}

function getQuadkey([longitude, latitude]: [number, number], zoom: number): string {
  const tileScale = 1 << zoom;
  const sinLatitude = Math.sin((Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180);
  const tileX = Math.min(
    tileScale - 1,
    Math.max(0, Math.floor(((longitude + 180) / 360) * tileScale))
  );
  const tileY = Math.min(
    tileScale - 1,
    Math.max(
      0,
      Math.floor(
        (0.5 - Math.log((1 + sinLatitude) / (1 - sinLatitude)) / (4 * Math.PI)) * tileScale
      )
    )
  );
  let quadkey = '';
  for (let digitIndex = zoom; digitIndex > 0; digitIndex--) {
    let digit = 0;
    const mask = 1 << (digitIndex - 1);
    if ((tileX & mask) !== 0) {
      digit += 1;
    }
    if ((tileY & mask) !== 0) {
      digit += 2;
    }
    quadkey += String(digit);
  }
  return quadkey;
}

function getS2Token(cellKey: bigint): string {
  if (cellKey === 0n) {
    return 'X';
  }
  return cellKey.toString(16).padStart(16, '0').replace(/0+$/, '');
}

function getA5Token(cellKey: bigint): string {
  return packDggsA5CellKey(cellKey).toString(16);
}

function getH3Token(cellKey: bigint): string {
  return packDggsH3CellKey(cellKey).toString(16);
}
