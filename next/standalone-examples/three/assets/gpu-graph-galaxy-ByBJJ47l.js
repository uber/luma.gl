import{A as e,An as t,At as n,B as r,C as i,D as a,Dt as o,Ei as s,H as ee,Ht as te,I as c,J as l,K as u,L as d,M as f,N as p,On as m,Pr as h,Q as g,S as _,T as ne,Tr as v,Ut as re,W as y,X as ie,Y as b,_ as x,a as ae,b as S,f as C,ft as oe,g as w,h as T,k as se,m as E,mn as ce,mt as le,oi as D,r as ue,si as O,u as de,w as k,y as fe,z as A,zt as j}from"./three.webgpu-D06lTUzU.js";import{u as M}from"./render-pipeline-Qi8FwFQo.js";import{t as N}from"./buffer-BewUOHG9.js";import{n as pe,t as me}from"./effect-renderer-Bj58vNz0.js";import{t as he}from"./webgpu-adapter-_Blsj4HH.js";import{n as ge}from"./dynamic-texture-XVYmzz2W.js";import{a as P,c as F,f as _e,i as I,l as L,n as R,o as z,r as B,t as ve,u as V}from"./gpu-graph-diagnostics-LobwBnop.js";import{n as ye,t as be}from"./interop-DvyfN5k8.js";var H=20,U=`\
const DEPTH_OF_FIELD_MAX_BLUR: i32 = ${H};

struct dofUniforms {
  depthRange: vec2<f32>,
  focusDistance: f32,
  blurCoefficient: f32,
  pixelsPerMillimeter: f32,
  texelOffset: vec2<f32>,
  circularAperture: f32,
};

@group(0) @binding(auto) var<uniform> dof: dofUniforms;
@group(0) @binding(auto) var depthTexture: texture_depth_2d;
@group(0) @binding(auto) var depthTextureSampler: sampler;

fn dof_sampleColor(
  sourceTexture: texture_2d<f32>,
  sourceTextureSampler: sampler,
  texSize: vec2f,
  texCoord: vec2f
) -> vec4f {
  let resolution = vec2<i32>(textureDimensions(sourceTexture, 0));
  let maxCoordinate = resolution - vec2<i32>(1, 1);
  let fragmentCoordinate = min(vec2<i32>(vec2<f32>(resolution) * texCoord), maxCoordinate);

  let depthSample = textureSample(depthTexture, depthTextureSampler, texCoord);
  let linearDepth =
    (dof.depthRange.x * dof.depthRange.y) /
    (dof.depthRange.y -
      depthSample * (dof.depthRange.y - dof.depthRange.x));

  let deltaDepth = abs(dof.focusDistance - linearDepth);
  let foregroundCompensation = select(
    abs(dof.focusDistance + deltaDepth),
    abs(dof.focusDistance - deltaDepth),
    linearDepth < dof.focusDistance
  );
  let blurRadius = min(
    floor(
      dof.blurCoefficient *
        (deltaDepth / max(foregroundCompensation, 0.0001)) *
        dof.pixelsPerMillimeter
    ),
    f32(DEPTH_OF_FIELD_MAX_BLUR)
  );

  var color = vec4f(0.0);

  if (blurRadius > 1.0 && dof.circularAperture > 0.5) {
    // Equal-area golden-angle samples cover a circular lens aperture in one pass.
    // Normalize the gather so constant HDR radiance is preserved.
    for (var sampleIndex = 0; sampleIndex < 48; sampleIndex++) {
      let sampleRadius = sqrt((f32(sampleIndex) + 0.5) / 48.0) * blurRadius * 0.5;
      let sampleAngle = f32(sampleIndex) * 2.39996323;
      let sampleCoordinate = clamp(fragmentCoordinate + vec2i(round(
        vec2f(cos(sampleAngle), sin(sampleAngle)) * sampleRadius)), vec2i(0), maxCoordinate);
      color += textureLoad(sourceTexture, sampleCoordinate, 0);
    }
    color /= 48.0;
  } else if (blurRadius > 1.0) {
    let halfBlur = blurRadius * 0.5;
    var sampleCount = 0.0;

    for (var sampleIndex: i32 = 0; sampleIndex <= DEPTH_OF_FIELD_MAX_BLUR; sampleIndex++) {
      if (f32(sampleIndex) > blurRadius) {
        break;
      }

      let sampleOffset = round((f32(sampleIndex) - halfBlur) * dof.texelOffset);
      let sampleCoordinate = clamp(
        fragmentCoordinate + vec2<i32>(sampleOffset),
        vec2<i32>(0, 0),
        maxCoordinate
      );
      color += textureLoad(sourceTexture, sampleCoordinate, 0);
      sampleCount += 1.0;
    }

    color /= sampleCount;
  } else {
    color = textureLoad(sourceTexture, fragmentCoordinate, 0);
  }

  return color;
}
`,W=`\
#define DEPTH_OF_FIELD_MAX_BLUR ${H}.0

uniform sampler2D depthTexture;

layout(std140) uniform dofUniforms {
  vec2 depthRange;
  float focusDistance;
  float blurCoefficient;
  float pixelsPerMillimeter;
  vec2 texelOffset;
  float circularAperture;
} dof;

vec4 dof_sampleColor(sampler2D sourceTexture, vec2 texSize, vec2 texCoord) {
  ivec2 resolution = textureSize(sourceTexture, 0);
  ivec2 maxCoordinate = resolution - 1;
  ivec2 fragmentCoordinate = min(ivec2(texCoord * vec2(resolution)), maxCoordinate);

  float depthSample = texelFetch(depthTexture, fragmentCoordinate, 0).r;
  float ndcDepth = depthSample * 2.0 - 1.0;
  float linearDepth = -(2.0 * dof.depthRange.y * dof.depthRange.x) /
    (ndcDepth * (dof.depthRange.y - dof.depthRange.x) -
      dof.depthRange.y -
      dof.depthRange.x);

  float deltaDepth = abs(dof.focusDistance - linearDepth);
  float foregroundCompensation =
    linearDepth < dof.focusDistance
      ? abs(dof.focusDistance - deltaDepth)
      : abs(dof.focusDistance + deltaDepth);
  float blurRadius = min(
    floor(
      dof.blurCoefficient *
        (deltaDepth / max(foregroundCompensation, 0.0001)) *
        dof.pixelsPerMillimeter
    ),
    DEPTH_OF_FIELD_MAX_BLUR
  );

  vec4 color = vec4(0.0);

  if (blurRadius > 1.0 && dof.circularAperture > 0.5) {
    for (int sampleIndex = 0; sampleIndex < 48; sampleIndex++) {
      float sampleRadius = sqrt((float(sampleIndex) + 0.5) / 48.0) * blurRadius * 0.5;
      float sampleAngle = float(sampleIndex) * 2.39996323;
      ivec2 sampleCoordinate = clamp(fragmentCoordinate + ivec2(round(
        vec2(cos(sampleAngle), sin(sampleAngle)) * sampleRadius)), ivec2(0), maxCoordinate);
      color += texelFetch(sourceTexture, sampleCoordinate, 0);
    }
    color /= 48.0;
  } else if (blurRadius > 1.0) {
    float halfBlur = blurRadius * 0.5;
    float sampleCount = 0.0;

    for (float sampleIndex = 0.0; sampleIndex <= DEPTH_OF_FIELD_MAX_BLUR; sampleIndex++) {
      if (sampleIndex > blurRadius) {
        break;
      }

      ivec2 sampleCoordinate = clamp(
        fragmentCoordinate + ivec2((sampleIndex - halfBlur) * dof.texelOffset),
        ivec2(0),
        maxCoordinate
      );
      color += texelFetch(sourceTexture, sampleCoordinate, 0);
      sampleCount += 1.0;
    }

    color /= sampleCount;
  } else {
    color = texelFetch(sourceTexture, fragmentCoordinate, 0);
  }

  return color;
}
`,G={name:`dof`,source:U,fs:W,bindingLayout:[{name:`depthTexture`,group:0}],props:{},uniforms:{},bindings:{},uniformTypes:{depthRange:`vec2<f32>`,focusDistance:`f32`,blurCoefficient:`f32`,pixelsPerMillimeter:`f32`,texelOffset:`vec2<f32>`,circularAperture:`f32`},propTypes:{depthRange:{value:[.1,100]},focusDistance:{value:1,min:1e-4},blurCoefficient:{value:1,min:0},pixelsPerMillimeter:{value:1,min:0},texelOffset:{value:[1,0],private:!0},circularAperture:{value:0,private:!0}},passes:[{sampler:!0}]},K={...G,name:`bokehDof`,source:U.replaceAll(`dof`,`bokehDof`),fs:W.replaceAll(`dof`,`bokehDof`),propTypes:{...G.propTypes,circularAperture:{value:1,private:!0}}},xe={name:K.name,resources:{},passes:[{kind:`fullscreen`,shaderPass:K,output:`previous`}]},Se=class{device;output=new n;passes;backend;source;depth;sourceHandle;outputHandle;constructor(e,t){this.device=e,this.backend=t.backend,this.output.flipY=!1,this.passes=new me(e,{effects:[xe],colorFormat:`rgba16float`,flipY:!0})}render(e,t,n,r,i){let a=this.backend.get(e).texture;this.sourceHandle!==a&&(this.source?.destroy(),this.depth?.destroy(),this.sourceHandle=a,this.source=this.borrowTexture(a),this.depth=this.borrowTexture(this.backend.get(t).texture),this.device.getCanvasContext().setDrawingBufferSize(a.width,a.height),this.passes.resize([a.width,a.height]));let o=this.passes.renderToTexture({sourceTexture:this.source,bindings:{depthTexture:this.depth},uniforms:{bokehDof:{depthRange:i,focusDistance:n,blurCoefficient:r*24,pixelsPerMillimeter:a.height/850}}});this.device.submit();let s=o.handle;this.outputHandle!==s&&(this.outputHandle&&this.output.dispose(),this.outputHandle=s,this.output.sourceTexture=s,this.output.needsUpdate=!0)}dispose(){this.output.dispose(),this.source?.destroy(),this.depth?.destroy(),this.passes.destroy()}borrowTexture(e){return this.device.createTexture({handle:e,_isHandleBorrowed:!0,width:e.width,height:e.height,format:e.format,sampler:{minFilter:`nearest`,magFilter:`nearest`}})}},Ce=`// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
//
// GPUCommandGraph -> borrowed GPU buffers -> upstream Three.js WebGPURenderer.
// Three 0.187.0 is intentionally pinned: the bridge uses private renderer hooks.
import {Buffer, luma, log} from '@luma.gl/core/api';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {Computation} from '@luma.gl/engine/api';
import {GPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {ThreeBufferBridge, getThreeBufferBridgeSupport} from '@luma.gl/three/interop';
import {
  WebGPURenderer,
  Scene,
  PerspectiveCamera,
  Color,
  PlaneGeometry,
  InstancedBufferAttribute,
  RenderPipeline,
  RenderTarget,
  DepthTexture,
  CircleGeometry,
  DoubleSide,
  HalfFloatType,
  NoBlending,
  ACESFilmicToneMapping,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  AdditiveBlending
} from 'three/webgpu';
import {
  attribute,
  cameraWorldMatrix,
  exp,
  positionLocal,
  screenUV,
  texture,
  uv,
  vec4
} from 'three/tsl';
import {GalaxyDepthOfField} from './galaxy-depth-of-field';
import {createGalaxyInfoBox} from './galaxy-info-box';
import {GPUGraphDiagnostics} from '../../gpu-graph-diagnostics';
import {bloom} from 'three/addons/tsl/display/BloomNode.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

const DISK_PARTICLE_COUNT = 98304;
const BULGE_PARTICLE_COUNT = 98304;
const PARTICLE_COUNT = DISK_PARTICLE_COUNT + BULGE_PARTICLE_COUNT;
// Match the main disk's 0.2 radians per animation second to an illustrative 250 Ma orbit.
const MILLION_YEARS_PER_ANIMATION_SECOND = (250 * 0.2) / (2 * Math.PI);
const PARTICLE_ANIMATION_SHADER = \`
struct SimulationParameters { time: f32, radius: f32, count: f32, padding: f32 };
@group(0) @binding(0) var<storage, read_write> offsets: array<f32>;
@group(0) @binding(1) var<storage, read_write> colors: array<f32>;
@group(0) @binding(2) var<uniform> parameters: SimulationParameters;

// Integer hashing avoids correlated bands from large floating-point sine arguments.
fn getRandomValue(seed: u32) -> f32 {
  var value = seed + 0x9e3779b9u;
  value = (value ^ (value >> 16u)) * 0x85ebca6bu;
  value = (value ^ (value >> 13u)) * 0xc2b2ae35u;
  value = value ^ (value >> 16u);
  return f32(value & 0x00ffffffu) / 16777216.0;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocationId: vec3u) {
  let particleIndex = invocationId.x;
  if (particleIndex >= u32(parameters.count)) { return; }
  let seed = particleIndex * 16u;
  var position: vec3f;
  var starColor: vec3f;
  var brightness: f32;

  // Added stars fill the warm bulge without taking particles away from the arms or disk.
  let population = select(particleIndex % 16u, 4u, particleIndex >= \${DISK_PARTICLE_COUNT}u);
  let radialFraction = pow(getRandomValue(seed), 0.65);
  let radialDistance = (0.08 + 9.8 * radialFraction) * parameters.radius;
  // Use a separate index from population so every stellar population fills all four arms.
  let arm = f32((particleIndex / 16u) % 4u) * 1.5707963;
  let filament = getRandomValue(seed + 6u);
  let strand = floor(filament * 4.0);
  let armVariation = sin(arm + 0.8);
  // Preserve arm structure during long sessions instead of winding it into rings.
  let orbitalAngle = parameters.time * 0.2
    + sin(parameters.time * 0.08) * 0.45 * (1.0 - radialFraction);
  // Correlated waves bend entire filaments; fine scatter breaks up their edges.
  let turbulence = sin(radialFraction * 23.0 + arm * 3.0 + parameters.time * 0.12) * 0.16
    + sin(radialFraction * 51.0 + filament * 5.0) * 0.035;
  var angle = arm + log(1.0 + radialFraction * 8.0) * (2.8 + armVariation * 0.2) + orbitalAngle + turbulence;
  let scatter = getRandomValue(seed + 1u) - 0.5;
  // Discrete braided ribbons leave dark channels between the luminous streams.
  angle += (strand - 1.5) * 0.105 + sin(radialFraction * 14.0 + strand * 1.7) * 0.07;
  angle += scatter * (0.055 + 0.14 * filament * filament);
  // Sculpt each arm around a raised centerline while retaining a thin underlying disk.
  // Coherent ridges and braided strands give the arms volume without scattering them apart.
  let armEnvelope = smoothstep(0.05, 0.25, radialFraction);
  let ridgePhase = radialFraction * 9.0 + arm + parameters.time * 0.12;
  let ridgeHeight = sin(ridgePhase) * (0.12 + radialFraction * (0.55 + 0.25 * armVariation)) * armEnvelope;
  let strandPhase = radialFraction * 12.0 + floor(filament * 4.0) * 1.5707963 + arm;
  let strandHeight = sin(strandPhase) * (0.04 + radialFraction * 0.24) * armEnvelope;
  let crossSection = getRandomValue(seed + 2u) * 6.2831853;
  let thickness = (0.035 + radialFraction * 0.24) * (1.0 - abs(scatter));
  let height = ridgeHeight + strandHeight + cos(crossSection) * thickness;
  position = vec3f(cos(angle) * radialDistance, height, sin(angle) * radialDistance);
  let gold = mix(vec3f(1.0, 0.16, 0.005), vec3f(1.0, 0.52, 0.07), getRandomValue(seed + 3u));
  let cyan = mix(vec3f(0.005, 0.18, 0.5), vec3f(0.04, 0.8, 1.0), getRandomValue(seed + 4u));
  // Warm and cool filaments overlap instead of forming uniform concentric color bands.
  let coolWeight = smoothstep(0.25, 0.8, radialFraction + sin(arm + strand * 0.7) * 0.23);
  starColor = mix(gold, cyan, coolWeight);
  // A brighter face and dimmer underside make the stream's rounded cross-section readable.
  let strandLight = 0.65 + 0.5 * (0.5 + 0.5 * cos(crossSection - 0.7));
  brightness = (0.38 + 3.2 * pow(getRandomValue(seed + 5u), 7.0)) * strandLight;
  if (population == 0u || population == 1u) {
    // Soft, oversized sprites trace translucent dust clouds above and below the stars.
    position.x += (getRandomValue(seed + 7u) - 0.5) * radialFraction * 1.2;
    position.z += (getRandomValue(seed + 8u) - 0.5) * radialFraction * 1.2;
    // Dust curls around the same arm centerline rather than forming a separate cloud.
    position.y += sin(strandPhase + crossSection * 0.35) * (0.1 + radialFraction * 0.3);
    brightness = 0.0015 + 0.003 * getRandomValue(seed + 5u);
    if (population == 0u) {
      // A continuous luminous disk supports the arm ridges rather than leaving empty gaps.
      let diskAngle = getRandomValue(seed + 9u) * 6.2831853 + parameters.time * 0.2;
      position = vec3f(cos(diskAngle) * radialDistance,
        (getRandomValue(seed + 2u) - 0.5) * 0.18, sin(diskAngle) * radialDistance);
      brightness = 0.004 * (1.0 - smoothstep(0.65, 1.0, radialFraction));
    }
  } else if (population == 2u) {
    // A loose foreground population supplies depth and a handful of defocused lights.
    angle = getRandomValue(seed + 1u) * 6.2831853 + parameters.time * 0.04;
    position = vec3f(cos(angle) * radialDistance * 1.2,
      (getRandomValue(seed + 2u) - 0.5) * 4.5, sin(angle) * radialDistance * 1.2);
    brightness = 0.018 + 0.07 * getRandomValue(seed + 5u);
  } else if (population == 3u || population == 4u) {
    // Keep a compact nucleus inside a broader, dimmer warm stellar envelope.
    // Independent azimuths avoid an artificial double spiral through the nucleus.
    // Rotation blends gently into the disk, with a soft outer falloff into the inner arms.
    let coreFraction = pow(getRandomValue(seed), 1.1);
    // Retain an exponential nucleus inside a filled, softly fading warm envelope.
    let isOuterBulge = population == 4u;
    let normalizedCoreRadius = select(-log(1.0 - coreFraction * 0.985) * 0.55,
      pow(getRandomValue(seed), 0.3333333) * 2.856, isOuterBulge);
    // Sample a filled ellipsoid: height and planar radius share the same spherical shell.
    // This avoids piling tall stars over tiny planar radii into a vertical column.
    let verticalDirection = getRandomValue(seed + 2u) * 2.0 - 1.0;
    let planarFraction = select(1.0, sqrt(1.0 - verticalDirection * verticalDirection), isOuterBulge);
    let coreRadius = normalizedCoreRadius * planarFraction * parameters.radius;
    let coreAngle = getRandomValue(seed + 1u) * 6.2831853;
    // Keep the visual angular-speed difference within ten percent of the main disk.
    let coreAngularSpeed = 0.2 + 0.02 * (1.0 - smoothstep(0.0, 2.856, normalizedCoreRadius));
    angle = coreAngle + parameters.time * coreAngularSpeed;
    let coreHeight = select(verticalDirection * sqrt(1.0 - coreFraction) * 0.275,
      verticalDirection * normalizedCoreRadius * 0.3168, isOuterBulge);
    position = vec3f(cos(angle) * coreRadius, coreHeight * parameters.radius,
      sin(angle) * coreRadius);
    // Define the white center in world radius so widening the envelope cannot widen it.
    let coreWhite = (1.0 - smoothstep(0.08, 0.55, normalizedCoreRadius))
      * select(1.0, 0.25, isOuterBulge);
    starColor = mix(vec3f(1.0, 0.48, 0.06), vec3f(1.0, 0.93, 0.72), coreWhite);
    let coreFade = select(1.0 - smoothstep(0.55, 1.0, coreFraction),
      1.1 * (1.0 - smoothstep(1.224, 2.856, normalizedCoreRadius)), isOuterBulge);
    brightness = (0.4 + 1.3 * getRandomValue(seed + 5u)) * coreFade
      * (0.7 + 0.3 * sin(coreAngle * 3.0 + coreFraction * 9.0));
  } else if (population >= 5u && population <= 8u) {
    // A dim stellar disk connects the bright filaments into a substantial galaxy.
    // These stars fill the gaps without adding another layer of blurry bloom.
    angle = getRandomValue(seed + 9u) * 6.2831853 + parameters.time * 0.2;
    position = vec3f(cos(angle) * radialDistance,
      (getRandomValue(seed + 2u) - 0.5) * (0.06 + radialFraction * 0.16),
      sin(angle) * radialDistance);
    brightness = (0.12 + 0.24 * getRandomValue(seed + 5u))
      * (1.0 - smoothstep(0.75, 1.0, radialFraction));
  }
  let color = starColor * brightness;
  offsets[particleIndex * 3u] = position.x;
  offsets[particleIndex * 3u + 1u] = position.y;
  offsets[particleIndex * 3u + 2u] = position.z;
  colors[particleIndex * 3u] = color.r;
  colors[particleIndex * 3u + 1u] = color.g;
  colors[particleIndex * 3u + 2u] = color.b;
}\`;

async function main() {
  if (!navigator.gpu) throw new Error('This showcase requires WebGPU.');
  const container = document.querySelector<HTMLElement>('#viewport')!;
  const status = document.querySelector<HTMLElement>('#status')!;
  const elapsedTime = document.querySelector<HTMLOutputElement>('#elapsed-time')!;
  const diagnostics = new GPUGraphDiagnostics();
  const infoBox = createGalaxyInfoBox(diagnostics);
  const canvas = document.createElement('canvas');
  container.append(canvas);
  status.textContent = 'Requesting shared WebGPU device…';
  const device = await luma.createDevice({
    adapters: [webgpuAdapter],
    type: 'webgpu',
    optionalFeatures: ['timestamp-query'],
    createCanvasContext: {canvas: document.createElement('canvas'), autoResize: false}
  });
  const renderer = new WebGPURenderer({
    canvas,
    device: device.handle as GPUDevice,
    antialias: true
  });
  status.textContent = 'Initializing Three renderer…';
  await renderer.init();
  const support = getThreeBufferBridgeSupport(device, renderer);
  if (!support.supported) throw new Error(support.reason);
  const bridge = new ThreeBufferBridge(device, renderer);
  // vec4 layout avoids alignment ambiguity in storage; Three consumes xyz with stride 16.
  // The bridge currently supports packed Float32 attributes, so use vec3 arrays instead.
  const positions = device.createBuffer({
    id: 'galaxy-positions',
    byteLength: PARTICLE_COUNT * 12,
    usage: Buffer.STORAGE | Buffer.VERTEX
  });
  const colors = device.createBuffer({
    id: 'galaxy-colors',
    byteLength: PARTICLE_COUNT * 12,
    usage: Buffer.STORAGE | Buffer.VERTEX
  });
  const parameterBuffer = device.createBuffer({
    id: 'galaxy-params',
    byteLength: 16,
    usage: Buffer.UNIFORM | Buffer.COPY_DST
  });
  const graph = new GPUCommandGraph(device, {id: 'galaxy-animation'});
  const positionHandle = graph.importBuffer(
    {id: 'positions', byteLength: positions.byteLength, usage: positions.usage},
    positions
  );
  const colorHandle = graph.importBuffer(
    {id: 'colors', byteLength: colors.byteLength, usage: colors.usage},
    colors
  );
  const parameterHandle = graph.importBuffer(
    {id: 'params', byteLength: parameterBuffer.byteLength, usage: parameterBuffer.usage},
    parameterBuffer
  );
  graph.addComputePass({
    id: 'animate-and-color',
    resources: [
      {buffer: positionHandle, usage: 'storage-write'},
      {buffer: colorHandle, usage: 'storage-write'},
      {buffer: parameterHandle, usage: 'uniform'}
    ],
    compile: ({device}) => {
      const computation = new Computation(device, {
        id: 'galaxy-kernel',
        source: PARTICLE_ANIMATION_SHADER,
        shaderLayout: {
          bindings: [
            {name: 'offsets', type: 'storage', group: 0, location: 0},
            {name: 'colors', type: 'storage', group: 0, location: 1},
            {name: 'parameters', type: 'uniform', group: 0, location: 2}
          ]
        }
      });
      return {
        encode: ({computePass, getBuffer}) => {
          computation.setBindings({
            offsets: getBuffer(positionHandle),
            colors: getBuffer(colorHandle),
            parameters: getBuffer(parameterHandle)
          });
          computation.dispatch(computePass, PARTICLE_COUNT / 256);
        },
        destroy: () => computation.destroy()
      };
    }
  });
  status.textContent = 'Compiling galaxy animation…';
  const compiled = await graph.compileAsync();
  // Camera-facing quads with analytic falloff read as light, rather than solid polyhedra.
  const base = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  const particleSizes = new Float32Array(PARTICLE_COUNT);
  for (let particleIndex = 0; particleIndex < PARTICLE_COUNT; particleIndex++) {
    const population = particleIndex >= DISK_PARTICLE_COUNT ? 4 : particleIndex % 16;
    const variation = ((particleIndex * 16807) % 65521) / 65521;
    particleSizes[particleIndex] =
      population < 2
        ? 0.7 + variation * 1.4
        : population === 2
          ? 0.08 + variation ** 8 * 0.9
          : population === 4
            ? 0.05 + variation ** 4 * 0.08
            : population >= 5 && population <= 8
              ? 0.07 + variation * 0.12
              : 0.024 + variation ** 4 * 0.09;
  }
  geometry.setAttribute('instanceSize', new InstancedBufferAttribute(particleSizes, 1));
  geometry.instanceCount = PARTICLE_COUNT;
  geometry.setAttribute(
    'instanceOffset',
    bridge.createInstancedAttribute(positions, 3, PARTICLE_COUNT)
  );
  geometry.setAttribute(
    'instanceColor',
    bridge.createInstancedAttribute(colors, 3, PARTICLE_COUNT)
  );
  const material = new MeshBasicNodeMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.85,
    blending: AdditiveBlending,
    depthWrite: false
  });
  const instanceSize = attribute<'float'>('instanceSize', 'float');
  const spritePosition = positionLocal.mul(instanceSize);
  material.positionNode = attribute<'vec3'>('instanceOffset', 'vec3').add(
    cameraWorldMatrix.mul(vec4(spritePosition, 0)).xyz
  );
  const squaredRadius = uv().sub(0.5).length().pow(2).mul(4);
  const spriteOpacity = exp(squaredRadius.mul(-5)).sub(Math.exp(-5)).max(0);
  material.opacityNode = spriteOpacity;
  material.colorNode = attribute<'vec3'>('instanceColor', 'vec3');
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.background = new Color('#010409');
  scene.add(mesh);
  const camera = new PerspectiveCamera(50, 1, 0.01, 200);
  camera.position.set(0, 8.2, 19.2);
  camera.up.set(0.3, 1, 0);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  // Keep manual orbit/zoom, but drive the automatic camera in the galaxy's world-space plane.
  let cameraInteracting = false;
  let cameraResumeTime = 0;
  let cameraOrbitTime = 0;
  controls.addEventListener('start', () => {
    cameraInteracting = true;
  });
  controls.addEventListener('end', () => {
    cameraInteracting = false;
    cameraResumeTime = performance.now() + 6000;
  });
  const depthOfField = new GalaxyDepthOfField(device, renderer);
  const sceneTarget = new RenderTarget(1, 1, {type: HalfFloatType});
  sceneTarget.depthTexture = new DepthTexture(1, 1);
  // Capture nearest sharp star depth separately; luminous dust must not mask the whole disk.
  const depthMaterial = material.clone();
  depthMaterial.transparent = false;
  depthMaterial.blending = NoBlending;
  depthMaterial.colorWrite = false;
  depthMaterial.depthWrite = true;
  depthMaterial.alphaTest = 0.2;
  depthMaterial.opacityNode = spriteOpacity.mul(instanceSize.lessThan(0.25).select(1, 0));
  const depthScene = new Scene();
  const depthStars = new Mesh(geometry, depthMaterial);
  depthStars.frustumCulled = false;
  depthScene.add(depthStars);
  // The stellar disk supplies continuous depth between sparse additive star sprites.
  // Otherwise empty pixels read as the far plane and turn every filament into a blur edge.
  const diskGeometry = new CircleGeometry(10.1, 96);
  const diskMaterial = new MeshBasicNodeMaterial({
    colorWrite: false,
    depthWrite: true,
    side: DoubleSide
  });
  const depthDisk = new Mesh(diskGeometry, diskMaterial);
  depthDisk.rotation.x = -Math.PI / 2;
  // Keep the gap-filling depth proxy below the raised and recessed stellar streams.
  depthDisk.position.y = -1;
  depthScene.add(depthDisk);
  const renderPipeline = new RenderPipeline(renderer);
  const sceneColor = texture(depthOfField.output, screenUV);
  const glow = bloom(sceneColor, 0.45, 0.3, 1.1);
  renderPipeline.outputNode = sceneColor.add(glow);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  let pixelRatio = window.devicePixelRatio;
  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    pixelRatio = window.devicePixelRatio;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    sceneTarget.setSize(canvas.width, canvas.height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();
  status.textContent = \`\${PARTICLE_COUNT.toLocaleString('en-US')} instances · GPU graph → shared buffers → Three.js\`;
  let time = 0,
    previousTimestamp = performance.now(),
    running = true;
  let isReady = false;
  const animate = (now: number) => {
    if (!running) return;
    if (window.devicePixelRatio !== pixelRatio) resize();
    const deltaTimeSeconds = Math.min((now - previousTimestamp) / 1000, 0.05);
    previousTimestamp = now;
    const paused = infoBox.settings.paused;
    if (!paused) time += deltaTimeSeconds * infoBox.settings.speed;
    // The main stellar disk completes one turn per 250 Ma; other motion remains illustrative.
    const elapsedTimeLabel = \`\${(time * MILLION_YEARS_PER_ANIMATION_SECOND).toFixed(0)} Ma\`;
    if (elapsedTime.textContent !== elapsedTimeLabel) elapsedTime.textContent = elapsedTimeLabel;
    parameterBuffer.write(new Float32Array([time, 1, PARTICLE_COUNT, 0]));
    diagnostics.encode(compiled, device.commandEncoder, {parameters: undefined});
    device.submit(); // Same GPU queue; no readback, no intermediate upload.
    controls.update();
    if (!paused && !cameraInteracting && now >= cameraResumeTime) {
      cameraOrbitTime += deltaTimeSeconds;
      const offset = camera.position.clone().sub(controls.target);
      const distance = offset.length();
      // One revolution takes six minutes; an 80-second cycle moves from 35° to 8° above the disk.
      const azimuth = Math.atan2(offset.x, offset.z) + (deltaTimeSeconds * Math.PI) / 180;
      const targetElevation =
        ((21.5 + 13.5 * Math.cos((cameraOrbitTime * Math.PI) / 40)) * Math.PI) / 180;
      const currentElevation = Math.asin(Math.max(-1, Math.min(1, offset.y / distance)));
      // Ease back from a user's chosen elevation rather than snapping after interaction.
      const elevation =
        currentElevation +
        (targetElevation - currentElevation) * (1 - Math.exp(-deltaTimeSeconds * 0.5));
      const planarDistance = distance * Math.cos(elevation);
      camera.position.set(
        controls.target.x + Math.sin(azimuth) * planarDistance,
        controls.target.y + Math.sin(elevation) * distance,
        controls.target.z + Math.cos(azimuth) * planarDistance
      );
      camera.lookAt(controls.target);
    }
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);
    // Preserve additive color while filling only the depth attachment.
    renderer.autoClear = false;
    renderer.render(depthScene, camera);
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    depthOfField.render(
      sceneTarget.texture,
      sceneTarget.depthTexture!,
      camera.position.distanceTo(controls.target),
      infoBox.settings.aperture,
      [camera.near, camera.far]
    );
    renderPipeline.render();
    if (!isReady) {
      isReady = true;
      window.parent.postMessage({type: 'luma-example-ready'}, window.location.origin);
    }
    infoBox.update();
    requestAnimationFrame(animate);
  };
  requestAnimationFrame(animate);
  window.addEventListener(
    'pagehide',
    () => {
      running = false;
      controls.dispose();
      infoBox.destroy();
      resizeObserver.disconnect();
      renderPipeline.dispose();
      glow.dispose();
      sceneTarget.dispose();
      depthMaterial.dispose();
      diskGeometry.dispose();
      diskMaterial.dispose();
      depthOfField.dispose();
      base.dispose();
      geometry.dispose();
      material.dispose();
      bridge.dispose();
      compiled.destroy();
      parameterBuffer.destroy();
      positions.destroy();
      colors.destroy();
      renderer.dispose();
      device.destroy();
    },
    {once: true}
  );
}
main().catch(error => {
  window.parent.postMessage(
    {type: 'luma-example-error', message: String(error)},
    window.location.origin
  );
  document.querySelector<HTMLElement>('#status')!.textContent = String(error);
  log.error(error instanceof Error ? error.message : String(error))();
});
`;function we(e){let t=document.querySelector(`#hud`),n=document.querySelector(`#galaxy-info`);F(n,`cinematic`);let r={speed:1,aperture:.2,paused:!1},i=null,a=new R({id:`galaxy-settings`,label:`Controls`,schema:{title:`Controls`,sections:[{id:`animation`,name:``,settings:[{name:`speed`,label:`Speed`,type:`number`,min:0,max:3,step:.05,persist:`none`},{name:`aperture`,label:`Aperture`,type:`number`,min:0,max:1.5,step:.05,persist:`none`},{name:`paused`,label:`Pause`,type:`boolean`,persist:`none`}]}]},settings:r,onSettingsChange:e=>{typeof e.speed==`number`&&(r.speed=e.speed),typeof e.aperture==`number`&&(r.aperture=e.aperture),typeof e.paused==`boolean`&&(r.paused=e.paused),i&&z(i,a.makePanel())}}),o=new L({id:`galaxy-info-box`,title:`Galactic Vortex`,placement:`top-left`,widthPx:340,collapsible:!0,defaultOpen:!0,panel:I({id:`galaxy-info-tabs`,theme:`dark`,panels:[P({id:`galaxy-controls`,title:`Controls`,html:``,onRender:e=>(B(e,`cinematic`),t.hidden=!1,e.append(t),i=document.createElement(`div`),B(i,`cinematic`),e.append(i),z(i,a.makePanel()),()=>{i&&=(z(i,null),i.remove(),null),t.hidden=!0,document.body.append(t)})}),P({id:`galaxy-info`,title:`Info`,html:`<h3>GPU architecture</h3><p>A luma GPU graph calculates star positions and colors in buffers shared with Three.js, without per-frame geometry readback or upload. Graph and Trace show the animation pass; Three rendering and postprocessing are submitted separately.</p>`,onRender:e=>B(e,`cinematic`)}),e.inspectorPanel.panel,e.tracePanel.panel,P({id:`example-source`,title:`Source`,html:``,onRender:e=>{B(e,`cinematic`);let t=document.createElement(`pre`);return t.style.cssText=`margin:0;max-height:60vh;overflow:auto;font:11px/1.5 monospace;white-space:pre-wrap;overflow-wrap:anywhere`,t.textContent=Ce,e.append(t),()=>t.remove()}})]})}),s=new V({parentElement:n});return s.setProps({components:[o]}),s.onRedraw({viewports:[],layers:[]}),{settings:r,update(){s.onRedraw({viewports:[],layers:[]})},destroy(){s.finalize(),a.finalize(),e.clear(),n.remove()}}}var q=new fe,J=new D,Te=new D(1,0),Ee=new D(0,1),Y,X=C(({input:e,threshold:t,smoothWidth:n})=>{let r=p(e.rgb),i=y(t,t.add(n),r);return c(g(0),e,i)}),De=class extends T{static get type(){return`BloomNode`}constructor(e,t=1,n=0,r=0){super(`vec4`),this.inputNode=e,this.strength=t.isNode?t:l(t),this.radius=n.isNode?n:l(n),this.threshold=r.isNode?r:l(r),this.smoothWidth=l(.01),this.bloomTintColors=[new O(1,1,1),new O(1,1,1),new O(1,1,1),new O(1,1,1),new O(1,1,1)],this._resolutionScale=.5,this.highPassFn=X,this._renderTargetsHorizontal=[],this._renderTargetsVertical=[],this._nMips=5,this._renderTargetBright=new v(1,1,{depthBuffer:!1,type:j}),this._renderTargetBright.texture.name=`UnrealBloomPass.bright`,this._renderTargetBright.texture.generateMipmaps=!1;for(let e=0;e<this._nMips;e++){let t=new v(1,1,{depthBuffer:!1,type:j});t.texture.name=`UnrealBloomPass.h`+e,t.texture.generateMipmaps=!1,this._renderTargetsHorizontal.push(t);let n=new v(1,1,{depthBuffer:!1,type:j});n.texture.name=`UnrealBloomPass.v`+e,n.texture.generateMipmaps=!1,this._renderTargetsVertical.push(n)}this._compositeMaterial=null,this._highPassFilterMaterial=null,this._separableBlurMaterials=[],this._textureNodeBright=u(this._renderTargetBright.texture),this._textureNodeBlur0=u(this._renderTargetsVertical[0].texture),this._textureNodeBlur1=u(this._renderTargetsVertical[1].texture),this._textureNodeBlur2=u(this._renderTargetsVertical[2].texture),this._textureNodeBlur3=u(this._renderTargetsVertical[3].texture),this._textureNodeBlur4=u(this._renderTargetsVertical[4].texture),this._textureOutput=A(this,this._renderTargetsHorizontal[0].texture),this.updateBeforeType=x.FRAME}getTextureNode(){return this._textureOutput}setResolutionScale(e){return this._resolutionScale=e,this}getResolutionScale(){return this._resolutionScale}setSize(e,t){let n=Math.floor(e*this._resolutionScale),r=Math.floor(t*this._resolutionScale);this._renderTargetBright.setSize(n,r);for(let e=0;e<this._nMips;e++)this._renderTargetsHorizontal[e].setSize(n,r),this._renderTargetsVertical[e].setSize(n,r),this._separableBlurMaterials[e].invSize.value.set(1/n,1/r),n=Math.floor(n/2),r=Math.floor(r/2)}updateBefore(e){let{renderer:t}=e;Y=S.resetRendererState(t,Y);let n=t.getDrawingBufferSize(J);this.setSize(n.width,n.height),t.setRenderTarget(this._renderTargetBright),q.material=this._highPassFilterMaterial,q.name=`Bloom [ High Pass ]`,q.render(t);let r=this._renderTargetBright;for(let e=0;e<this._nMips;e++)q.material=this._separableBlurMaterials[e],this._separableBlurMaterials[e].colorTexture.value=r.texture,this._separableBlurMaterials[e].direction.value=Te,t.setRenderTarget(this._renderTargetsHorizontal[e]),q.name=`Bloom [ Blur Horizontal - ${e} ]`,q.render(t),this._separableBlurMaterials[e].colorTexture.value=this._renderTargetsHorizontal[e].texture,this._separableBlurMaterials[e].direction.value=Ee,t.setRenderTarget(this._renderTargetsVertical[e]),q.name=`Bloom [ Blur Vertical - ${e} ]`,q.render(t),r=this._renderTargetsVertical[e];t.setRenderTarget(this._renderTargetsHorizontal[0]),q.material=this._compositeMaterial,q.name=`Bloom [ Composite ]`,q.render(t),S.restoreRendererState(t,Y)}setup(e){let t=a(e.getSharedContext());this._highPassFilterMaterial=this._highPassFilterMaterial||new w,this._highPassFilterMaterial.contextNode=t,this._highPassFilterMaterial.fragmentNode=this.highPassFn({input:this.inputNode,threshold:this.threshold,smoothWidth:this.smoothWidth}),this._highPassFilterMaterial.name=`Bloom_highPass`,this._highPassFilterMaterial.needsUpdate=!0;let n=[6,10,14,18,22];for(let e=0;e<this._nMips;e++)this._separableBlurMaterials.push(this._getSeparableBlurMaterial(t,n[e]));let r=i([1,.8,.6,.4,.2]),o=b(this.bloomTintColors),s=C(()=>{let e=Z(r.element(0),this.radius).mul(g(o.element(0),1)).mul(this._textureNodeBlur0),t=Z(r.element(1),this.radius).mul(g(o.element(1),1)).mul(this._textureNodeBlur1),n=Z(r.element(2),this.radius).mul(g(o.element(2),1)).mul(this._textureNodeBlur2),i=Z(r.element(3),this.radius).mul(g(o.element(3),1)).mul(this._textureNodeBlur3),a=Z(r.element(4),this.radius).mul(g(o.element(4),1)).mul(this._textureNodeBlur4);return e.add(t).add(n).add(i).add(a).mul(this.strength)});return this._compositeMaterial=this._compositeMaterial||new w,this._compositeMaterial.contextNode=t,this._compositeMaterial.fragmentNode=s(),this._compositeMaterial.name=`Bloom_comp`,this._compositeMaterial.needsUpdate=!0,this._textureOutput}dispose(){super.dispose();for(let e=0;e<this._renderTargetsHorizontal.length;e++)this._renderTargetsHorizontal[e].dispose();for(let e=0;e<this._renderTargetsVertical.length;e++)this._renderTargetsVertical[e].dispose();this._renderTargetBright.dispose(),this._highPassFilterMaterial!==null&&this._highPassFilterMaterial.dispose(),this._compositeMaterial!==null&&this._compositeMaterial.dispose();for(let e=0;e<this._separableBlurMaterials.length;e++)this._separableBlurMaterials[e].dispose()}_getSeparableBlurMaterial(e,t){let n=[],r=t/3;for(let e=0;e<t;e++)n.push(.39894*Math.exp(-.5*e*e/(r*r))/r);let a=n[0],o=[],s=[];for(let e=1;e<t;e+=2){let r=n[e],i=e+1<t?n[e+1]:0,a=r+i;o.push((e*r+(e+1)*i)/a),s.push(a)}let ee=u(null),te=i(o),c=i(s),d=l(new D),p=l(new D(.5,.5)),m=ie(),h=e=>ee.sample(e),ne=C(()=>{let e=h(m).rgb.mul(a).toVar();return E({start:f(0),end:f(o.length),type:`int`,condition:`<`},({i:t})=>{let n=c.element(t),r=p.mul(d).mul(te.element(t)),i=h(m.add(r)).rgb,a=h(m.sub(r)).rgb;e.addAssign(_(i,a).mul(n))}),g(e,1)}),v=new w;return v.contextNode=e,v.fragmentNode=ne(),v.name=`Bloom_separable`,v.needsUpdate=!0,v.colorTexture=ee,v.direction=p,v.invSize=d,v}},Z=C(({factor:t,radius:n})=>c(t,e(1.2).sub(t),n),{factor:`float`,radius:`float`,return:`float`}),Oe=(e,t,n,r)=>new De(d(e),t,n,r),ke=98304,Q=196608,Ae=250*.2/(2*Math.PI),je=`
struct SimulationParameters { time: f32, radius: f32, count: f32, padding: f32 };
@group(0) @binding(0) var<storage, read_write> offsets: array<f32>;
@group(0) @binding(1) var<storage, read_write> colors: array<f32>;
@group(0) @binding(2) var<uniform> parameters: SimulationParameters;

// Integer hashing avoids correlated bands from large floating-point sine arguments.
fn getRandomValue(seed: u32) -> f32 {
  var value = seed + 0x9e3779b9u;
  value = (value ^ (value >> 16u)) * 0x85ebca6bu;
  value = (value ^ (value >> 13u)) * 0xc2b2ae35u;
  value = value ^ (value >> 16u);
  return f32(value & 0x00ffffffu) / 16777216.0;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocationId: vec3u) {
  let particleIndex = invocationId.x;
  if (particleIndex >= u32(parameters.count)) { return; }
  let seed = particleIndex * 16u;
  var position: vec3f;
  var starColor: vec3f;
  var brightness: f32;

  // Added stars fill the warm bulge without taking particles away from the arms or disk.
  let population = select(particleIndex % 16u, 4u, particleIndex >= ${ke}u);
  let radialFraction = pow(getRandomValue(seed), 0.65);
  let radialDistance = (0.08 + 9.8 * radialFraction) * parameters.radius;
  // Use a separate index from population so every stellar population fills all four arms.
  let arm = f32((particleIndex / 16u) % 4u) * 1.5707963;
  let filament = getRandomValue(seed + 6u);
  let strand = floor(filament * 4.0);
  let armVariation = sin(arm + 0.8);
  // Preserve arm structure during long sessions instead of winding it into rings.
  let orbitalAngle = parameters.time * 0.2
    + sin(parameters.time * 0.08) * 0.45 * (1.0 - radialFraction);
  // Correlated waves bend entire filaments; fine scatter breaks up their edges.
  let turbulence = sin(radialFraction * 23.0 + arm * 3.0 + parameters.time * 0.12) * 0.16
    + sin(radialFraction * 51.0 + filament * 5.0) * 0.035;
  var angle = arm + log(1.0 + radialFraction * 8.0) * (2.8 + armVariation * 0.2) + orbitalAngle + turbulence;
  let scatter = getRandomValue(seed + 1u) - 0.5;
  // Discrete braided ribbons leave dark channels between the luminous streams.
  angle += (strand - 1.5) * 0.105 + sin(radialFraction * 14.0 + strand * 1.7) * 0.07;
  angle += scatter * (0.055 + 0.14 * filament * filament);
  // Sculpt each arm around a raised centerline while retaining a thin underlying disk.
  // Coherent ridges and braided strands give the arms volume without scattering them apart.
  let armEnvelope = smoothstep(0.05, 0.25, radialFraction);
  let ridgePhase = radialFraction * 9.0 + arm + parameters.time * 0.12;
  let ridgeHeight = sin(ridgePhase) * (0.12 + radialFraction * (0.55 + 0.25 * armVariation)) * armEnvelope;
  let strandPhase = radialFraction * 12.0 + floor(filament * 4.0) * 1.5707963 + arm;
  let strandHeight = sin(strandPhase) * (0.04 + radialFraction * 0.24) * armEnvelope;
  let crossSection = getRandomValue(seed + 2u) * 6.2831853;
  let thickness = (0.035 + radialFraction * 0.24) * (1.0 - abs(scatter));
  let height = ridgeHeight + strandHeight + cos(crossSection) * thickness;
  position = vec3f(cos(angle) * radialDistance, height, sin(angle) * radialDistance);
  let gold = mix(vec3f(1.0, 0.16, 0.005), vec3f(1.0, 0.52, 0.07), getRandomValue(seed + 3u));
  let cyan = mix(vec3f(0.005, 0.18, 0.5), vec3f(0.04, 0.8, 1.0), getRandomValue(seed + 4u));
  // Warm and cool filaments overlap instead of forming uniform concentric color bands.
  let coolWeight = smoothstep(0.25, 0.8, radialFraction + sin(arm + strand * 0.7) * 0.23);
  starColor = mix(gold, cyan, coolWeight);
  // A brighter face and dimmer underside make the stream's rounded cross-section readable.
  let strandLight = 0.65 + 0.5 * (0.5 + 0.5 * cos(crossSection - 0.7));
  brightness = (0.38 + 3.2 * pow(getRandomValue(seed + 5u), 7.0)) * strandLight;
  if (population == 0u || population == 1u) {
    // Soft, oversized sprites trace translucent dust clouds above and below the stars.
    position.x += (getRandomValue(seed + 7u) - 0.5) * radialFraction * 1.2;
    position.z += (getRandomValue(seed + 8u) - 0.5) * radialFraction * 1.2;
    // Dust curls around the same arm centerline rather than forming a separate cloud.
    position.y += sin(strandPhase + crossSection * 0.35) * (0.1 + radialFraction * 0.3);
    brightness = 0.0015 + 0.003 * getRandomValue(seed + 5u);
    if (population == 0u) {
      // A continuous luminous disk supports the arm ridges rather than leaving empty gaps.
      let diskAngle = getRandomValue(seed + 9u) * 6.2831853 + parameters.time * 0.2;
      position = vec3f(cos(diskAngle) * radialDistance,
        (getRandomValue(seed + 2u) - 0.5) * 0.18, sin(diskAngle) * radialDistance);
      brightness = 0.004 * (1.0 - smoothstep(0.65, 1.0, radialFraction));
    }
  } else if (population == 2u) {
    // A loose foreground population supplies depth and a handful of defocused lights.
    angle = getRandomValue(seed + 1u) * 6.2831853 + parameters.time * 0.04;
    position = vec3f(cos(angle) * radialDistance * 1.2,
      (getRandomValue(seed + 2u) - 0.5) * 4.5, sin(angle) * radialDistance * 1.2);
    brightness = 0.018 + 0.07 * getRandomValue(seed + 5u);
  } else if (population == 3u || population == 4u) {
    // Keep a compact nucleus inside a broader, dimmer warm stellar envelope.
    // Independent azimuths avoid an artificial double spiral through the nucleus.
    // Rotation blends gently into the disk, with a soft outer falloff into the inner arms.
    let coreFraction = pow(getRandomValue(seed), 1.1);
    // Retain an exponential nucleus inside a filled, softly fading warm envelope.
    let isOuterBulge = population == 4u;
    let normalizedCoreRadius = select(-log(1.0 - coreFraction * 0.985) * 0.55,
      pow(getRandomValue(seed), 0.3333333) * 2.856, isOuterBulge);
    // Sample a filled ellipsoid: height and planar radius share the same spherical shell.
    // This avoids piling tall stars over tiny planar radii into a vertical column.
    let verticalDirection = getRandomValue(seed + 2u) * 2.0 - 1.0;
    let planarFraction = select(1.0, sqrt(1.0 - verticalDirection * verticalDirection), isOuterBulge);
    let coreRadius = normalizedCoreRadius * planarFraction * parameters.radius;
    let coreAngle = getRandomValue(seed + 1u) * 6.2831853;
    // Keep the visual angular-speed difference within ten percent of the main disk.
    let coreAngularSpeed = 0.2 + 0.02 * (1.0 - smoothstep(0.0, 2.856, normalizedCoreRadius));
    angle = coreAngle + parameters.time * coreAngularSpeed;
    let coreHeight = select(verticalDirection * sqrt(1.0 - coreFraction) * 0.275,
      verticalDirection * normalizedCoreRadius * 0.3168, isOuterBulge);
    position = vec3f(cos(angle) * coreRadius, coreHeight * parameters.radius,
      sin(angle) * coreRadius);
    // Define the white center in world radius so widening the envelope cannot widen it.
    let coreWhite = (1.0 - smoothstep(0.08, 0.55, normalizedCoreRadius))
      * select(1.0, 0.25, isOuterBulge);
    starColor = mix(vec3f(1.0, 0.48, 0.06), vec3f(1.0, 0.93, 0.72), coreWhite);
    let coreFade = select(1.0 - smoothstep(0.55, 1.0, coreFraction),
      1.1 * (1.0 - smoothstep(1.224, 2.856, normalizedCoreRadius)), isOuterBulge);
    brightness = (0.4 + 1.3 * getRandomValue(seed + 5u)) * coreFade
      * (0.7 + 0.3 * sin(coreAngle * 3.0 + coreFraction * 9.0));
  } else if (population >= 5u && population <= 8u) {
    // A dim stellar disk connects the bright filaments into a substantial galaxy.
    // These stars fill the gaps without adding another layer of blurry bloom.
    angle = getRandomValue(seed + 9u) * 6.2831853 + parameters.time * 0.2;
    position = vec3f(cos(angle) * radialDistance,
      (getRandomValue(seed + 2u) - 0.5) * (0.06 + radialFraction * 0.16),
      sin(angle) * radialDistance);
    brightness = (0.12 + 0.24 * getRandomValue(seed + 5u))
      * (1.0 - smoothstep(0.75, 1.0, radialFraction));
  }
  let color = starColor * brightness;
  offsets[particleIndex * 3u] = position.x;
  offsets[particleIndex * 3u + 1u] = position.y;
  offsets[particleIndex * 3u + 2u] = position.z;
  colors[particleIndex * 3u] = color.r;
  colors[particleIndex * 3u + 1u] = color.g;
  colors[particleIndex * 3u + 2u] = color.b;
}`;async function $(){if(!navigator.gpu)throw Error(`This showcase requires WebGPU.`);let e=document.querySelector(`#viewport`),n=document.querySelector(`#status`),i=document.querySelector(`#elapsed-time`),a=new ve,c=we(a),l=document.createElement(`canvas`);e.append(l),n.textContent=`Requesting shared WebGPU device…`;let d=await s.createDevice({adapters:[he],type:`webgpu`,optionalFeatures:[`timestamp-query`],createCanvasContext:{canvas:document.createElement(`canvas`),autoResize:!1}}),f=new de({canvas:l,device:d.handle,antialias:!0});n.textContent=`Initializing Three renderer…`,await f.init();let p=ye(d,f);if(!p.supported)throw Error(p.reason);let _=new be(d,f),y=d.createBuffer({id:`galaxy-positions`,byteLength:Q*12,usage:N.STORAGE|N.VERTEX}),b=d.createBuffer({id:`galaxy-colors`,byteLength:Q*12,usage:N.STORAGE|N.VERTEX}),x=d.createBuffer({id:`galaxy-params`,byteLength:16,usage:N.UNIFORM|N.COPY_DST}),S=new _e(d,{id:`galaxy-animation`}),C=S.importBuffer({id:`positions`,byteLength:y.byteLength,usage:y.usage},y),w=S.importBuffer({id:`colors`,byteLength:b.byteLength,usage:b.usage},b),T=S.importBuffer({id:`params`,byteLength:x.byteLength,usage:x.usage},x);S.addComputePass({id:`animate-and-color`,resources:[{buffer:C,usage:`storage-write`},{buffer:w,usage:`storage-write`},{buffer:T,usage:`uniform`}],compile:({device:e})=>{let t=new pe(e,{id:`galaxy-kernel`,source:je,shaderLayout:{bindings:[{name:`offsets`,type:`storage`,group:0,location:0},{name:`colors`,type:`storage`,group:0,location:1},{name:`parameters`,type:`uniform`,group:0,location:2}]}});return{encode:({computePass:e,getBuffer:n})=>{t.setBindings({offsets:n(C),colors:n(w),parameters:n(T)}),t.dispatch(e,Q/256)},destroy:()=>t.destroy()}}}),n.textContent=`Compiling galaxy animation…`;let E=await S.compileAsync(),D=new t(1,1),O=new re;O.index=D.index,O.setAttribute(`position`,D.getAttribute(`position`)),O.setAttribute(`uv`,D.getAttribute(`uv`));let fe=new Float32Array(Q);for(let e=0;e<Q;e++){let t=e>=ke?4:e%16,n=e*16807%65521/65521;fe[e]=t<2?.7+n*1.4:t===2?.08+n**8*.9:t===4?.05+n**4*.08:t>=5&&t<=8?.07+n*.12:.024+n**4*.09}O.setAttribute(`instanceSize`,new te(fe,1)),O.instanceCount=Q,O.setAttribute(`instanceOffset`,_.createInstancedAttribute(y,3,Q)),O.setAttribute(`instanceColor`,_.createInstancedAttribute(b,3,Q));let A=new ue({color:`#ffffff`,transparent:!0,opacity:.85,blending:2,depthWrite:!1}),M=k(`instanceSize`,`float`),me=r.mul(M);A.positionNode=k(`instanceOffset`,`vec3`).add(ne.mul(g(me,0)).xyz);let P=se(ie().sub(.5).length().pow(2).mul(4).mul(-5)).sub(Math.exp(-5)).max(0);A.opacityNode=P,A.colorNode=k(`instanceColor`,`vec3`);let F=new ce(O,A);F.frustumCulled=!1;let I=new h;I.background=new le(`#010409`),I.add(F);let L=new m(50,1,.01,200);L.position.set(0,8.2,19.2),L.up.set(.3,1,0);let R=new ge(L,l);R.enableDamping=!0;let z=!1,B=0,V=0;R.addEventListener(`start`,()=>{z=!0}),R.addEventListener(`end`,()=>{z=!1,B=performance.now()+6e3});let H=new Se(d,f),U=new v(1,1,{type:j});U.depthTexture=new o(1,1);let W=A.clone();W.transparent=!1,W.blending=0,W.colorWrite=!1,W.depthWrite=!0,W.alphaTest=.2,W.opacityNode=P.mul(M.lessThan(.25).select(1,0));let G=new h,K=new ce(O,W);K.frustumCulled=!1,G.add(K);let xe=new oe(10.1,96),Ce=new ue({colorWrite:!1,depthWrite:!0,side:2}),q=new ce(xe,Ce);q.rotation.x=-Math.PI/2,q.position.y=-1,G.add(q);let J=new ae(f),Te=u(H.output,ee),Ee=Oe(Te,.45,.3,1.1);J.outputNode=Te.add(Ee),f.toneMapping=4,f.toneMappingExposure=1.05;let Y=window.devicePixelRatio,X=()=>{let t=Math.max(1,e.clientWidth),n=Math.max(1,e.clientHeight);Y=window.devicePixelRatio,f.setPixelRatio(Y),f.setSize(t,n,!1),U.setSize(l.width,l.height),L.aspect=t/n,L.updateProjectionMatrix()},De=new ResizeObserver(X);De.observe(e),X(),n.textContent=`${Q.toLocaleString(`en-US`)} instances · GPU graph → shared buffers → Three.js`;let Z=0,$=performance.now(),Me=!0,Ne=!1,Pe=e=>{if(!Me)return;window.devicePixelRatio!==Y&&X();let t=Math.min((e-$)/1e3,.05);$=e;let n=c.settings.paused;n||(Z+=t*c.settings.speed);let r=`${(Z*Ae).toFixed(0)} Ma`;if(i.textContent!==r&&(i.textContent=r),x.write(new Float32Array([Z,1,Q,0])),a.encode(E,d.commandEncoder,{parameters:void 0}),d.submit(),R.update(),!n&&!z&&e>=B){V+=t;let e=L.position.clone().sub(R.target),n=e.length(),r=Math.atan2(e.x,e.z)+t*Math.PI/180,i=(21.5+13.5*Math.cos(V*Math.PI/40))*Math.PI/180,a=Math.asin(Math.max(-1,Math.min(1,e.y/n))),o=a+(i-a)*(1-Math.exp(-t*.5)),s=n*Math.cos(o);L.position.set(R.target.x+Math.sin(r)*s,R.target.y+Math.sin(o)*n,R.target.z+Math.cos(r)*s),L.lookAt(R.target)}f.setRenderTarget(U),f.render(I,L),f.autoClear=!1,f.render(G,L),f.autoClear=!0,f.setRenderTarget(null),H.render(U.texture,U.depthTexture,L.position.distanceTo(R.target),c.settings.aperture,[L.near,L.far]),J.render(),Ne||(Ne=!0,window.parent.postMessage({type:`luma-example-ready`},window.location.origin)),c.update(),requestAnimationFrame(Pe)};requestAnimationFrame(Pe),window.addEventListener(`pagehide`,()=>{Me=!1,R.dispose(),c.destroy(),De.disconnect(),J.dispose(),Ee.dispose(),U.dispose(),W.dispose(),xe.dispose(),Ce.dispose(),H.dispose(),D.dispose(),O.dispose(),A.dispose(),_.dispose(),E.destroy(),x.destroy(),y.destroy(),b.destroy(),f.dispose(),d.destroy()},{once:!0})}$().catch(e=>{window.parent.postMessage({type:`luma-example-error`,message:String(e)},window.location.origin),document.querySelector(`#status`).textContent=String(e),M.error(e instanceof Error?e.message:String(e))()});