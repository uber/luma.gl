// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {PathLayer} from '@deck.gl/layers';
import {ScenegraphLayer} from '@deck.gl/mesh-layers';

/** EPSG:3857 radius in meters. */
const MERCATOR_RADIUS = 6378137;
/** Bounds from #1381 in Web Mercator meters. */
const BOUNDS = [
  -13626844.045070592, 4552046.34776861, -13626364.313725019, 4552229.3712238865
] as const;
/** Local model height in physical meters. */
const BUILDING_HEIGHT = 38;

/** Inverts EPSG:3857 horizontal coordinates to longitude and latitude in degrees. */
function unprojectMercator(easting: number, northing: number): [number, number] {
  return [
    ((easting / MERCATOR_RADIUS) * 180) / Math.PI,
    (Math.atan(Math.sinh(northing / MERCATOR_RADIUS)) * 180) / Math.PI
  ];
}

/** Builds a local Y-up glTF proxy for the unavailable original model. */
function makeBuildingGLTF(halfWidth: number, halfDepth: number): string {
  /** Positions are recentered before going into Float32 storage. */
  const positions = new Float32Array([
    -halfWidth,
    0,
    halfDepth,
    halfWidth,
    0,
    halfDepth,
    halfWidth,
    0,
    -halfDepth,
    -halfWidth,
    0,
    -halfDepth,
    -halfWidth,
    BUILDING_HEIGHT,
    halfDepth,
    halfWidth,
    BUILDING_HEIGHT,
    halfDepth,
    halfWidth,
    BUILDING_HEIGHT,
    -halfDepth,
    -halfWidth,
    BUILDING_HEIGHT,
    -halfDepth
  ]);
  /** Counterclockwise triangle indices for the six box faces. */
  const indices = new Uint16Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0,
    4, 3, 4, 7
  ]);
  /** One embedded glTF buffer holding positions followed by indices. */
  const bytes = new Uint8Array(positions.byteLength + indices.byteLength);
  bytes.set(new Uint8Array(positions.buffer));
  bytes.set(new Uint8Array(indices.buffer), positions.byteLength);
  /** Minimal scene containing one mesh and one material. */
  const scene = {
    asset: {version: '2.0'},
    scene: 0,
    scenes: [{nodes: [0]}],
    nodes: [{mesh: 0}],
    meshes: [{primitives: [{attributes: {POSITION: 0}, indices: 1, material: 0}]}],
    extensionsUsed: ['KHR_materials_unlit'],
    materials: [{extensions: {KHR_materials_unlit: {}}}],
    buffers: [
      {
        byteLength: bytes.length,
        uri: 'data:application/octet-stream;base64,' + btoa(String.fromCharCode(...bytes))
      }
    ],
    bufferViews: [
      {buffer: 0, byteLength: positions.byteLength, target: 34962},
      {buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963}
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 8,
        type: 'VEC3',
        min: [-halfWidth, 0, -halfDepth],
        max: [halfWidth, BUILDING_HEIGHT, halfDepth]
      },
      {bufferView: 1, componentType: 5123, count: indices.length, type: 'SCALAR'}
    ]
  };
  return 'data:model/gltf+json;base64,' + btoa(JSON.stringify(scene));
}

const [west, south, east, north] = BOUNDS;
const [longitude, latitude] = unprojectMercator((west + east) / 2, (south + north) / 2);
const groundScale = Math.cos((latitude * Math.PI) / 180);
const footprint = [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south]
].map(([easting, northing]) => unprojectMercator(easting, northing));
const building = makeBuildingGLTF((east - west) / 2, (north - south) / 2);

export function getGeoreferencingViewState(width: number, height: number) {
  const zoom = 16.5 + Math.log2(Math.min(1, width / 900, height / 580));
  return {longitude, latitude, zoom, pitch: 0, bearing: -25};
}

export function getGeoreferencingStatus(correctScale: boolean): string {
  const horizontalScale = correctScale ? groundScale : 1;
  return `San Francisco · ${latitude.toFixed(4)}° N · Horizontal scale ${horizontalScale.toFixed(3)} · Orange EPSG:3857 footprint`;
}

export function createGeoreferencingLayers(correctScale: boolean) {
  const horizontalScale = correctScale ? groundScale : 1;
  // Rotate glTF +Y to map +Z and scale only the projected horizontal axes.
  const transform = [horizontalScale, 0, 0, 0, 0, 0, 1, 0, 0, -horizontalScale, 0, 0, 0, 0, 0, 1];
  return [
    new ScenegraphLayer({
      id: 'georeferenced-building',
      data: [0],
      scenegraph: building,
      coordinateSystem: 'meter-offsets',
      coordinateOrigin: [longitude, latitude, 0],
      getPosition: [0, 0, 0],
      getTransformMatrix: transform,
      getColor: [60, 124, 202],
      _lighting: 'flat'
    }),
    new PathLayer({
      id: 'reference-footprint',
      data: [footprint],
      getPath: path => path,
      getColor: [235, 144, 28],
      getWidth: 3,
      widthUnits: 'pixels',
      parameters: {depthCompare: 'always', depthWriteEnabled: false}
    })
  ];
}
