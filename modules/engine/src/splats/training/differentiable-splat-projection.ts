// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import type {GPUCommandGraph, GPUGraphBufferHandle} from '@luma.gl/graph/gpu-graph';
import {
  addDifferentiableSplatTiles,
  type DifferentiableSplatTileOptions
} from './differentiable-splat-tiles';
import {addSplatComputePass} from './splat-compute-pass';

/** Project visible anisotropic Gaussians and differentiate the tile compositor at fixed visibility.
 * World records contain XYZ, three positive linear standard deviations, a nonzero WXYZ quaternion,
 * opacity and RGB (14 floats). Gradients use the same layout, including the quaternion normalization.
 * Camera storage contains three world-to-camera affine rows followed by [fx, fy, cx, cy].
 * Camera-space +Z is forward, +Y points down. Centers at or behind the camera are culled.
 * Tile offsets and indices must conservatively cover the projected footprints in front-to-back order.
 */
export function addPerspectiveSplatTiles(
  graph: GPUCommandGraph,
  options: Omit<DifferentiableSplatTileOptions, 'parameters' | 'gradients'> & {
    /** Minimum image-space variance in squared pixels. */
    pixelVariance?: number;
    worldParameters: GPUGraphBufferHandle;
    camera: GPUGraphBufferHandle;
    worldGradients: GPUGraphBufferHandle;
  }
): void {
  const {worldParameters, camera, worldGradients, splatCount} = options;
  const descriptor = {byteLength: splatCount * 9 * 4, usage: Buffer.STORAGE};
  const projected = graph.createTransientBuffer({
    ...descriptor,
    id: 'perspective-splat-parameters'
  });
  const projectedGradients = graph.createTransientBuffer({
    ...descriptor,
    id: 'perspective-splat-gradients'
  });
  const dispatch: [number, number] = [Math.ceil(splatCount / 64), 1];
  const inputs = {worldParameters, camera};
  const {common, loadCenter, setup, projectAxis} = getSplatProjectionShader(splatCount);
  addSplatComputePass(
    graph,
    'splat-perspective-forward',
    inputs,
    {projected},
    dispatch,
    common +
      /* wgsl */ `
@group(0) @binding(2) var<storage, read_write> projected: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) invocation: vec3<u32>) {
  ${loadCenter}
  if(center.z <= 0.) {
    for (var component = 0u; component < 9u; component++) {projected[screenOffset+component] = 0.;}
    return;
  }
  ${setup}
  var covariance = vec3<f32>(0.);
  var screenAxes: array<vec2f, 3>;
  for (var component = 0u; component < 3u; component++) {
    ${projectAxis}
    screenAxes[component] = screenAxis;
    covariance += vec3<f32>(screenAxis.x * screenAxis.x, screenAxis.x * screenAxis.y, screenAxis.y * screenAxis.y);
  }
  // Cauchy-Binet: sum squared projected areas to avoid subtracting nearly equal variances.
  let areas = cross(vec3f(screenAxes[0].x, screenAxes[1].x, screenAxes[2].x),
                    vec3f(screenAxes[0].y, screenAxes[1].y, screenAxes[2].y));
  let pixelVariance = ${(options.pixelVariance ?? 0).toExponential(9)};
  let determinant = dot(areas, areas) + pixelVariance * (covariance.x + covariance.z + pixelVariance);
  covariance += vec3f(pixelVariance, 0., pixelVariance);
  let inverseCovariance = vec3<f32>(covariance.z, -covariance.y, covariance.x) / determinant;
  let pixel = camera[3].xy * normalizedCenter + camera[3].zw;
  projected[screenOffset] = pixel.x;
  projected[screenOffset+1] = pixel.y;
  for (var component = 0u; component < 3u; component++) {
    projected[screenOffset+2+component] = inverseCovariance[component];
  }
  for (var component = 0u; component < 4u; component++) {
    projected[screenOffset+5+component] = worldParameters[worldOffset+10+component];
  }
}`
  );
  addDifferentiableSplatTiles(graph, {
    ...options,
    parameters: projected,
    gradients: projectedGradients
  });
  addSplatComputePass(
    graph,
    'splat-perspective-backward',
    {...inputs, projected, projectedGradients},
    {worldGradients},
    dispatch,
    common +
      /* wgsl */ `
@group(0) @binding(2) var<storage, read> projected: array<f32>;
@group(0) @binding(3) var<storage, read> projectedGradients: array<f32>;
@group(0) @binding(4) var<storage, read_write> worldGradients: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) invocation: vec3<u32>) {
  ${loadCenter}
  if(center.z <= 0.) {
    for (var component = 0u; component < 14u; component++) {worldGradients[worldOffset+component] = 0.;}
    return;
  }
  ${setup}
  let inverseCovariance = mat2x2<f32>(projected[screenOffset+2], projected[screenOffset+3],
                              projected[screenOffset+3], projected[screenOffset+4]);
  // The scalar XY parameter represents both off-diagonal entries of the symmetric matrix.
  let mixedGradient = 0.5 * projectedGradients[screenOffset+3];
  let precisionGradient = mat2x2<f32>(projectedGradients[screenOffset+2], mixedGradient,
                                      mixedGradient, projectedGradients[screenOffset+4]);
  let covarianceGradient = -1. * inverseCovariance * precisionGradient * inverseCovariance;
  var normalizedCenterGradient = camera[3].xy * vec2<f32>(projectedGradients[screenOffset], projectedGradients[screenOffset+1]);
  var depthGradient = 0.;
  var rotationGradient = vec4<f32>(0.);
  for (var component = 0u; component < 3u; component++) {
    ${projectAxis}
    let screenAxisGradient = 2. * covarianceGradient * screenAxis;
    let planarGradient = focalOverDepth * screenAxisGradient;
    normalizedCenterGradient -= cameraAxis.z * planarGradient;
    depthGradient -= dot(screenAxisGradient, screenAxis) / center.z;
    let worldAxisGradient = transpose(view) * vec3<f32>(planarGradient, -dot(normalizedCenter, planarGradient));
    worldGradients[worldOffset+3+component] = dot(worldAxisGradient, rotated);
    let rotatedGradient = scales[component] * worldAxisGradient;
    let inner = cross(rotation.yzw, axis) + rotation.x * axis;
    let innerGradient = 2. * cross(rotatedGradient, rotation.yzw);
    rotationGradient += vec4<f32>(dot(innerGradient, axis),
      2. * cross(inner, rotatedGradient) + cross(axis, innerGradient));
  }
  let centerGradient = transpose(view) * vec3<f32>(normalizedCenterGradient / center.z,
    depthGradient - dot(normalizedCenterGradient, normalizedCenter) / center.z);
  let quaternionGradient = (rotationGradient - rotation * dot(rotationGradient, rotation)) / length(quaternion);
  for (var component = 0u; component < 3u; component++) {
    worldGradients[worldOffset+component] = centerGradient[component];
  }
  for (var component = 0u; component < 4u; component++) {
    worldGradients[worldOffset+6+component] = quaternionGradient[component];
    worldGradients[worldOffset+10+component] = projectedGradients[screenOffset+5+component];
  }
}`
  );
}

/** Shared projection expressions for footprint binning and differentiation. */
export function getSplatProjectionShader(splatCount: number) {
  const common = /* wgsl */ `
@group(0) @binding(0) var<storage, read> worldParameters: array<f32>;
@group(0) @binding(1) var<storage, read> camera: array<vec4<f32>, 4>;
fn worldVector(offset: u32) -> vec3<f32> {
  return vec3<f32>(worldParameters[offset], worldParameters[offset+1], worldParameters[offset+2]);
}
fn cameraRotation() -> mat3x3<f32> {
  return transpose(mat3x3<f32>(camera[0].xyz, camera[1].xyz, camera[2].xyz));
}
fn rotateAxis(rotation: vec4<f32>, axis: vec3<f32>) -> vec3<f32> {
  return axis + 2. * cross(rotation.yzw, cross(rotation.yzw, axis) + rotation.x * axis);
}
`;
  const loadCenter = /* wgsl */ `
  let index = invocation.x;
  if (index >= ${splatCount}u) { return; }
  let worldOffset = index * 14u;
  let screenOffset = index * 9u;
  let view = cameraRotation();
  let center = view * worldVector(worldOffset) + vec3<f32>(camera[0].w, camera[1].w, camera[2].w);
`;
  const setup = /* wgsl */ `
  let normalizedCenter = center.xy / center.z;
  let focalOverDepth = camera[3].xy / center.z;
  let scales = worldVector(worldOffset + 3u);
  let quaternion = vec4<f32>(worldParameters[worldOffset+6], worldVector(worldOffset+7));
  let rotation = normalize(quaternion);
  let basis = mat3x3<f32>(vec3<f32>(1,0,0), vec3<f32>(0,1,0), vec3<f32>(0,0,1));`;
  const projectAxis = /* wgsl */ `
    let axis = basis[component];
    let rotated = rotateAxis(rotation, axis);
    let cameraAxis = view * (scales[component] * rotated);
    let screenAxis = focalOverDepth * (cameraAxis.xy - normalizedCenter * cameraAxis.z);`;

  return {common, loadCenter, setup, projectAxis};
}
