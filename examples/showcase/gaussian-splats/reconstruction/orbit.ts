// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Vector3} from '@math.gl/core/matrix';
import type {SparseCamera} from '@luma.gl/graph/gpu-sfm';

/** Orbit around the center ray at the median visible splat depth. */
export function makeOrbit(camera: SparseCamera, positions: Float32Array) {
  const pose = camera.worldToCamera;
  const right = new Vector3(pose.slice(0, 3));
  const down = new Vector3(pose.slice(4, 7));
  const forward = new Vector3(pose.slice(8, 11));
  const center = right
    .clone()
    .scale(-pose[3])
    .add(down.clone().scale(-pose[7]))
    .add(forward.clone().scale(-pose[11]));
  const depths: number[] = [];
  for (let index = 0; index < positions.length; index += 3) {
    const depth = forward.dot(positions.subarray(index, index + 3)) + pose[11];
    if (Number.isFinite(depth) && depth > 0.001) depths.push(depth);
  }
  depths.sort((first, second) => first - second);
  const distance = depths[Math.floor(depths.length / 2)] ?? 1;
  const pivot = center.clone().add(forward.clone().scale(distance));

  return (yaw: number, pitch: number, zoom: number): SparseCamera => {
    if (yaw === 0 && pitch === 0 && zoom === 1) return camera;
    const turn = (vector: Vector3, axis: Vector3, angle: number) =>
      vector
        .clone()
        .scale(Math.cos(angle))
        .add(axis.clone().cross(vector).scale(Math.sin(angle)))
        .add(axis.clone().scale(axis.dot(vector) * (1 - Math.cos(angle))));
    const orbitRight = turn(right, down, yaw);
    const orbitDown = turn(down, orbitRight, pitch);
    const orbitForward = turn(turn(forward, down, yaw), orbitRight, pitch);
    const eye = pivot.clone().subtract(orbitForward.clone().scale(distance * zoom));
    return {
      ...camera,
      worldToCamera: [orbitRight, orbitDown, orbitForward].flatMap(axis => [
        ...axis,
        -axis.dot(eye)
      ])
    };
  };
}
