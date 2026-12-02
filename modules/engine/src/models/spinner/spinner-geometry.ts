// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Vector3} from '@math.gl/core/matrix';
import {Geometry} from '../../api/geometry/geometry';

/** Build three closed, flattened tubes winding around the same torus, 120 degrees apart. */
export function createSpinnerGeometry(): Geometry {
  const segments = 80;
  const sides = 8;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const enamel = [
    [0.04, 0.61, 0.66],
    [0.98, 0.54, 0.19],
    [0.3, 0.4, 0.84]
  ];
  for (const [ribbon, color] of enamel.entries()) {
    const start = positions.length / 3;
    for (let segment = 0; segment < segments; segment++) {
      const angle = (segment * 2 * Math.PI) / segments;
      const phase = angle + (ribbon * 2 * Math.PI) / 3;
      const radius = 0.64 + 0.29 * Math.cos(phase);
      const radialSlope = -0.29 * Math.sin(phase);
      const cosine = Math.cos(angle);
      const sine = Math.sin(angle);
      const center = new Vector3(radius * cosine, radius * sine, 0.54 * Math.sin(phase));
      const tangent = new Vector3(
        radialSlope * cosine - radius * sine,
        radialSlope * sine + radius * cosine,
        0.54 * Math.cos(phase)
      ).normalize();
      const across = new Vector3(cosine, sine, 0).cross(tangent).normalize();
      const outward = new Vector3(tangent).cross(across).normalize();
      for (let side = 0; side < sides; side++) {
        const section = (side * 2 * Math.PI) / sides;
        const width = Math.cos(section);
        const height = Math.sin(section);
        positions.push(
          ...new Vector3(center)
            .addScaledVector(across, width * 0.115)
            .addScaledVector(outward, height * 0.052)
        );
        normals.push(
          ...new Vector3(across)
            .scale(width / 0.115)
            .addScaledVector(outward, height / 0.052)
            .normalize()
        );
        colors.push(...color);
        const nextSegment = (segment + 1) % segments;
        const nextSide = (side + 1) % sides;
        const current = start + segment * sides;
        const next = start + nextSegment * sides;
        indices.push(
          current + side,
          current + nextSide,
          next + side,
          current + nextSide,
          next + nextSide,
          next + side
        );
      }
    }
  }
  return new Geometry({
    topology: 'triangle-list',
    indices: new Uint16Array(indices),
    attributes: {
      POSITION: {size: 3, value: new Float32Array(positions)},
      NORMAL: {size: 3, value: new Float32Array(normals)},
      COLOR_0: {size: 3, value: new Float32Array(colors)}
    }
  });
}
