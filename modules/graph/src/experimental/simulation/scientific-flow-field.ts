// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {graphDispose} from '../../utils/graph-dispose';
import {assert, Texture, type Device} from '@luma.gl/core/api';
import {uploadStaggeredFlowField, type StaggeredVectorFieldInput} from './staggered-flow-field';
import {validateFlowParticleDomain, type FlowParticleField} from './flow-particle-field';

/**
 * Structural contract matching loaders.gl's ScientificVectorField.
 * No runtime dependency on @loaders.gl/scientific is required.
 */
export type ScientificVectorFieldInput = {
  /** Collocated node samples; omitted for loaders.gl structural compatibility. */
  layout?: 'collocated';
  dimensions: readonly [string, string];
  shape: readonly [number, number]; // [rows, columns]
  eastward: Float32Array;
  northward: Float32Array;
  valid: Uint8Array;
  geographic?: {
    longitudeStart: number;
    latitudeStart: number;
    longitudeStep: number;
    latitudeStep: number;
  };
};
/** Supported native sampling layouts. */
export type ScientificFlowInput = ScientificVectorFieldInput | StaggeredVectorFieldInput;

export type ScientificFlowFieldProps = {
  id?: string;
  /** Required for grids lacking geographic coordinates. */
  bounds?: readonly [number, number, number, number];
  coordinates?: 'lnglat' | 'cartesian';
  /** Wrap the horizontal coordinate; the first and last grid columns must represent the same meridian. */
  periodicLongitude?: boolean;
  /** Input row zero must represent the southern/lower edge. */
  input: ScientificFlowInput;
};
/** Uploads normalized scientific vector components into a GPU-resident velocity texture. */
export class ScientificFlowField {
  /** Texture interpretation, retained across temporal snapshots. */
  readonly layout: 'collocated' | 'c-grid';
  readonly texture: Texture;
  readonly maximumCellSpeed: number;
  readonly periodicLongitude: boolean;
  readonly field: FlowParticleField;
  constructor(device: Device, props: ScientificFlowFieldProps) {
    const {input} = props;
    this.periodicLongitude = props.periodicLongitude ?? false;
    this.layout = input.layout ?? 'collocated';
    if (input.layout === 'c-grid') {
      // C-grids require exterior bounds in Cartesian units; geographic metrics and basis rotation are unsupported.
      assert(props.bounds && props.coordinates !== 'lnglat');
      /** Owned packed faces and their conservative timestep speed bound. */
      const uploaded = uploadStaggeredFlowField(
        device,
        input,
        props.bounds,
        this.periodicLongitude,
        props.id
      );
      this.texture = uploaded.texture;
      this.maximumCellSpeed = uploaded.maximumCellSpeed;
      this.field = {texture: this.texture, bounds: props.bounds, coordinates: 'cartesian'};
      return;
    }
    const [height, width] = input.shape;
    assert(
      Number.isSafeInteger(width) &&
        width >= 2 &&
        Number.isSafeInteger(height) &&
        height >= 2 &&
        width * height <= 4194304
    );
    assert(
      width <= device.limits.maxTextureDimension2D && height <= device.limits.maxTextureDimension2D
    );
    assert(
      input.eastward.length === width * height &&
        input.northward.length === width * height &&
        input.valid.length === width * height
    );
    const geographic = input.geographic;
    if (
      geographic &&
      (geographic.longitudeStep <= 0 ||
        geographic.latitudeStep <= 0 ||
        !Object.values(geographic).every(Number.isFinite))
    ) {
      throw new Error('ScientificFlowField: expected eastward/south-to-north regular grid');
    }
    const bounds: readonly [number, number, number, number] =
      props.bounds ??
      (geographic
        ? [
            geographic.longitudeStart,
            geographic.latitudeStart,
            geographic.longitudeStart + geographic.longitudeStep * (width - 1),
            geographic.latitudeStart + geographic.latitudeStep * (height - 1)
          ]
        : (() => {
            throw new Error('ScientificFlowField: bounds required');
          })());
    const coordinates = props.coordinates ?? (geographic ? 'lnglat' : 'cartesian');
    validateFlowParticleDomain({bounds, coordinates});
    // Preserve missing samples as finite values; shader validity is authoritative.
    const texels = new Float32Array(width * height * 4);
    let maximumCellSpeed = 0;
    const longitudeScale =
      coordinates === 'lnglat'
        ? 111195.08 * Math.cos((Math.max(Math.abs(bounds[1]), Math.abs(bounds[3])) * Math.PI) / 180)
        : 1;
    const latitudeScale = coordinates === 'lnglat' ? 111195.08 : 1;
    for (let index = 0; index < width * height; index++) {
      if (input.valid[index]) {
        const eastward = input.eastward[index],
          northward = input.northward[index];
        assert(Number.isFinite(eastward) && Number.isFinite(northward));
        maximumCellSpeed = Math.max(
          maximumCellSpeed,
          (Math.abs(eastward) * (width - 1)) / ((bounds[2] - bounds[0]) * longitudeScale),
          (Math.abs(northward) * (height - 1)) / ((bounds[3] - bounds[1]) * latitudeScale)
        );
        texels[4 * index] = eastward;
        texels[4 * index + 1] = northward;
        texels[4 * index + 2] = 1;
      }
    }
    this.maximumCellSpeed = maximumCellSpeed;
    this.texture = device.createTexture({
      id: props.id ?? 'scientific-flow-field',
      width,
      height,
      format: 'rgba32float',
      usage: Texture.SAMPLE | Texture.COPY_DST | Texture.COPY_SRC,
      data: texels,
      sampler: {minFilter: 'nearest', magFilter: 'nearest'}
    });
    this.field = {texture: this.texture, bounds, coordinates};
  }
  /** Releases this object at scope exit. */
  [graphDispose](): void {
    this.destroy();
  }

  destroy(): void {
    if (!this.texture.destroyed) this.texture.destroy();
  }
}
