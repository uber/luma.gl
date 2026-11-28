// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Deck, MapView} from '@deck.gl/core';
import {PathLayer} from '@deck.gl/layers';
import {ScenegraphLayer} from '@deck.gl/mesh-layers';
import {getDeckExampleProps} from '../deck-example-device';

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

/** Mounts the placement comparison in the existing example canvas. */
function mountGeoreferencing(): void {
  /** Projected corners used by both the proxy mesh and the reference outline. */
  const [west, south, east, north] = BOUNDS;
  /** Geographic anchor corresponding to the recentered projected mesh. */
  const [longitude, latitude] = unprojectMercator((west + east) / 2, (south + north) / 2);
  /** Converts local projected horizontal units to ground meters at the anchor. */
  const groundScale = Math.cos((latitude * Math.PI) / 180);
  /** Independent footprint derived by inverse-projecting the original corners. */
  const footprint = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south]
  ].map(([easting, northing]) => unprojectMercator(easting, northing));
  /** The reusable proxy asset has the same horizontal projected extent as the report. */
  const building = makeBuildingGLTF((east - west) / 2, (north - south) / 2);
  /** Checkbox and status live in the existing example shell. */
  const controls = document.querySelector<HTMLElement>('#georeferencing-controls')!;
  /** Enables the latitude-dependent horizontal conversion. */
  const correction = document.querySelector<HTMLInputElement>('#mercator-correction')!;
  /** Describes the comparison and current horizontal scale. */
  const help = document.querySelector<HTMLElement>('#scene-help')!;
  controls.hidden = false;

  /** Returns the reference outline and a model in east, north, up meter offsets. */
  function getLayers() {
    /** The uncorrected view deliberately treats projected units as ground meters. */
    const horizontalScale = correction.checked ? groundScale : 1;
    /** Rotates glTF +Y up to map +Z up and scales only the projected horizontal axes. */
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

  /** Updates the status without changing the map camera. */
  function updateStatus(): void {
    help.textContent = `San Francisco · ${latitude.toFixed(4)}° N · Horizontal scale ${correction.checked ? groundScale.toFixed(3) : '1.000'} · Orange EPSG:3857 footprint`;
  }

  /** Keep the wider uncorrected footprint visible on narrow screens. */
  const parent = document.querySelector<HTMLDivElement>('#scene')!;
  /** Fit the comparison relative to its 900 by 580 desktop view. */
  const zoom = 16.5 + Math.log2(Math.min(1, parent.clientWidth / 900, parent.clientHeight / 580));
  /** One map view owns the scenegraph and the footprint. */
  const deck = new Deck({
    ...getDeckExampleProps({deviceType: 'webgl'}),
    parent,
    views: new MapView({controller: true, orthographic: true}),
    initialViewState: {longitude, latitude, zoom, pitch: 0, bearing: -25},
    layers: getLayers(),
    onError: error => {
      help.textContent = error.message;
    }
  });
  updateStatus();
  correction.addEventListener('change', () => {
    deck.setProps({layers: getLayers()});
    updateStatus();
  });
  window.addEventListener('pagehide', () => deck.finalize(), {once: true});
}

mountGeoreferencing();
