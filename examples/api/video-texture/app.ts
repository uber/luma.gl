// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ExternalTexture, NumberArray, VariableShaderType} from '@luma.gl/core/api';
import {Texture, UniformStore} from '@luma.gl/core/api';
import type {AnimationProps} from '@luma.gl/engine/api';
import {AnimationLoopTemplate, CylinderGeometry, Model, VideoTexture} from '@luma.gl/engine/api';
import {GPUCommandGraph, type CompiledGPUCommandGraph} from '@luma.gl/graph/gpu-graph';
import {Matrix4} from '@math.gl/core/matrix';
import {Input, ALL_FORMATS, BlobSource, VideoSampleSink} from 'mediabunny';
import {VIDEO_TEXTURE_INFO_HTML, VideoScrubber} from './app-ui';

export const title = 'Video Texture';
export const description = 'Wraps a live video texture around a rotating cylinder.';

type AppUniforms = {
  modelMatrix: NumberArray;
  modelViewProjectionMatrix: NumberArray;
  time: number;
  videoFlipX: number;
};

type LiveVideoSource = {
  video: HTMLVideoElement;
  drawFrame: (time: number) => void;
  destroy: () => void;
};

type MediabunnySource = {
  input: Input;
  sink: VideoSampleSink;
  currentFrame: VideoFrame | null;
  duration: number;
};

const VIDEO_URL = 'https://assets.mixkit.co/videos/188/188-720.mp4';

const {app, source, vs, fs} = getShaderSources();

export default class AppAnimationLoopTemplate extends AnimationLoopTemplate {
  static current: AppAnimationLoopTemplate | null = null;

  static info = VIDEO_TEXTURE_INFO_HTML;

  readonly modelMatrix = new Matrix4();
  readonly modelViewProjectionMatrix = new Matrix4();
  readonly viewMatrix = new Matrix4().lookAt({eye: [0, 0.1, 4.4], center: [0, 0, 0]});
  readonly uniformStore: UniformStore<{app: AppUniforms}>;
  videoSource: LiveVideoSource | null;
  readonly videoTexture: VideoTexture;
  readonly model: Model;
  private _compiledGraph: CompiledGPUCommandGraph | null = null;
  private _externalTextureWidth = 0;
  private _externalTextureHeight = 0;
  private _frameId = 0;
  private _isFinalized = false;
  private _videoFlipX = 0;
  private _mediabunnySource: MediabunnySource | null = null;
  private readonly _scrubber = new VideoScrubber({
    onPlay: fromTime => this._startPlayback(fromTime),
    onPause: () => this._stopPlayback(),
    onSeek: timeSeconds => {
      this._stopPlayback();
      void this._seekMediabunny(timeSeconds);
    }
  });
  private _seekGeneration = 0;
  private _playing = false;
  private _playbackAbort: AbortController | null = null;

  constructor({device}: AnimationProps) {
    super();
    AppAnimationLoopTemplate.current = this;
    this.uniformStore = new UniformStore(device, {app});
    this.videoSource = createProceduralVideoSource();
    this.videoTexture = new VideoTexture(device, {
      source: this.videoSource.video,
      sampler: {
        minFilter: 'linear',
        magFilter: 'linear'
      }
    });
    this.model = new Model(device, {
      id: 'video-texture-beacon',
      source,
      vs,
      fs,
      geometry: new CylinderGeometry({
        radius: 1.25,
        height: 2.7,
        nradial: 96,
        nvertical: 32
      }),
      bindings: {
        app: this.uniformStore.getManagedUniformBuffer('app'),
        videoTexture: this.videoTexture
      },
      parameters: {
        depthWriteEnabled: true,
        depthCompare: 'less-equal'
      }
    });
  }

  onFinalize(): void {
    this._isFinalized = true;
    if (AppAnimationLoopTemplate.current === this) {
      AppAnimationLoopTemplate.current = null;
    }
    this.model.destroy();
    this._compiledGraph?.destroy();
    this.videoTexture.destroy();
    this._teardownMediabunny();
    this.videoSource?.destroy();
    this.uniformStore.destroy();
    this._scrubber.destroy();
  }

  onRender({device, aspect, tick}: AnimationProps): void {
    const time = tick * 0.001;
    this.videoSource?.drawFrame(time);
    this.modelMatrix
      .identity()
      .rotateX(-0.12 + Math.sin(time * 0.9) * 0.08)
      .rotateY(time * 1.45)
      .rotateZ(Math.sin(time * 0.65) * 0.06);
    this.modelViewProjectionMatrix
      .perspective({fovy: Math.PI / 3.4, aspect})
      .multiplyRight(this.viewMatrix)
      .multiplyRight(this.modelMatrix);
    this.uniformStore.setUniforms({
      app: {
        modelMatrix: this.modelMatrix,
        modelViewProjectionMatrix: this.modelViewProjectionMatrix,
        time,
        videoFlipX: this._videoFlipX
      }
    });

    if (device.type === 'webgpu') {
      const externalTexture = this.videoTexture.resolveTextureBinding({
        type: 'external-texture',
        name: 'videoTexture',
        group: 0,
        location: 1
      });
      if (externalTexture && !(externalTexture instanceof Texture)) {
        this._ensureExternalTextureGraph(externalTexture);
        this._compiledGraph!.encode(device.commandEncoder, {
          parameters: undefined,
          externalTextures: {
            video: {texture: externalTexture, frameId: this._frameId++}
          }
        });
      }
    } else {
      const renderPass = device.beginRenderPass({
        clearColor: [0.015, 0.02, 0.05, 1],
        clearDepth: 1
      });
      this.model.draw(renderPass);
      renderPass.end();
    }
  }

  private _ensureExternalTextureGraph(externalTexture: ExternalTexture): void {
    if (
      this._compiledGraph &&
      externalTexture.width === this._externalTextureWidth &&
      externalTexture.height === this._externalTextureHeight
    ) {
      return;
    }
    this._compiledGraph?.destroy();
    const graph = new GPUCommandGraph(this.model.device, {id: 'video-texture-frame'});
    const externalTextureHandle = graph.importExternalTexture({
      id: 'video',
      width: externalTexture.width,
      height: externalTexture.height
    });
    graph.addRenderPass({
      id: 'render-video-frame',
      resources: [{externalTexture: externalTextureHandle, usage: 'sampled'}],
      compile: () => ({
        getRenderPassProps: () => ({clearColor: [0.015, 0.02, 0.05, 1], clearDepth: 1}),
        encode: ({renderPass, getExternalTexture}) => {
          this.model.setBindings({videoTexture: getExternalTexture(externalTextureHandle)});
          this.model.draw(renderPass);
        }
      })
    });
    this._compiledGraph = graph.compile();
    this._externalTextureWidth = externalTexture.width;
    this._externalTextureHeight = externalTexture.height;
    this._frameId = 0;
  }

  async useCamera(): Promise<void> {
    const cameraVideoSource = await createCameraVideoSource();
    if (this._isFinalized) {
      cameraVideoSource.destroy();
      return;
    }

    this._teardownMediabunny();
    const previousVideoSource = this.videoSource;
    this.videoSource = cameraVideoSource;
    this.videoTexture.setSource(cameraVideoSource.video);
    this._videoFlipX = 1;
    previousVideoSource?.destroy();
    this._scrubber.hide();
  }

  async useMediabunny(): Promise<void> {
    const response = await fetch(VIDEO_URL);
    const blob = await response.blob();
    const input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(blob)
    });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) {
      throw new Error('No video track found in media file');
    }
    const sink = new VideoSampleSink(videoTrack);
    const duration = (await videoTrack.getDurationFromMetadata()) ?? 596;

    if (this._isFinalized) {
      input.dispose();
      return;
    }

    this._teardownMediabunny();
    this._mediabunnySource = {input, sink, currentFrame: null, duration};

    this.videoSource?.destroy();
    this.videoSource = null;

    this._videoFlipX = 0;
    this._scrubber.show(duration);
    await this._seekMediabunny(0);
  }

  private async _seekMediabunny(timeSeconds: number): Promise<void> {
    const src = this._mediabunnySource;
    if (!src) return;

    const generation = ++this._seekGeneration;
    const sample = await src.sink.getSample(timeSeconds);
    if (!sample || generation !== this._seekGeneration) {
      sample?.close();
      return;
    }

    const frame = sample.toVideoFrame();
    sample.close();
    if (generation !== this._seekGeneration) {
      frame.close();
      return;
    }

    const previousFrame = src.currentFrame;
    src.currentFrame = frame;
    this.videoTexture.setSource(frame);
    previousFrame?.close();
  }

  private _startPlayback(fromTime = 0): void {
    this._stopPlayback();
    const src = this._mediabunnySource;
    if (!src) return;

    this._playing = true;
    this._scrubber.setPlaying(true);
    const abort = new AbortController();
    this._playbackAbort = abort;

    (async () => {
      let lastFrameTime = performance.now();
      for await (const sample of src.sink.samples(fromTime)) {
        if (abort.signal.aborted) {
          sample.close();
          break;
        }
        const frame = sample.toVideoFrame();
        const frameDuration = (sample.duration ?? 1 / 30) * 1000;
        sample.close();

        const elapsed = performance.now() - lastFrameTime;
        if (elapsed < frameDuration) {
          await new Promise(r => setTimeout(r, frameDuration - elapsed));
        }
        if (abort.signal.aborted) {
          frame.close();
          break;
        }

        lastFrameTime = performance.now();
        const previousFrame = src.currentFrame;
        src.currentFrame = frame;
        this.videoTexture.setSource(frame);
        previousFrame?.close();

        this._scrubber.setTime(sample.timestamp);
      }
      if (!abort.signal.aborted) {
        this._playing = false;
        this._scrubber.setPlaying(false);
      }
    })();
  }

  private _stopPlayback(): void {
    this._playbackAbort?.abort();
    this._playbackAbort = null;
    this._playing = false;
    this._scrubber.setPlaying(false);
  }

  private _teardownMediabunny(): void {
    this._stopPlayback();
    if (this._mediabunnySource) {
      this._mediabunnySource.currentFrame?.close();
      this._mediabunnySource.input.dispose();
      this._mediabunnySource = null;
    }
  }
}

function createProceduralVideoSource(): LiveVideoSource {
  if (typeof document === 'undefined') {
    throw new Error('Video texture example requires a browser document');
  }

  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 432;
  const context = canvas.getContext('2d', {alpha: false});
  if (!context) {
    throw new Error('Could not create video source canvas');
  }

  const video = createVideoElement();

  drawProceduralVideoFrame(context, canvas, 0);
  const stream = canvas.captureStream(0);
  video.srcObject = stream;
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
  track?.requestFrame?.();
  void video.play().catch(() => {});

  return {
    video,
    drawFrame: time => {
      drawProceduralVideoFrame(context, canvas, time);
      track?.requestFrame?.();
    },
    destroy: () => {
      video.pause();
      video.srcObject = null;
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
  };
}

async function createCameraVideoSource(): Promise<LiveVideoSource> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera capture is not supported in this browser');
  }

  const video = createVideoElement();
  const stream = await navigator.mediaDevices.getUserMedia({video: true});
  video.srcObject = stream;

  try {
    await startPlayingAndWaitForVideo(video);
  } catch (error) {
    destroyVideoStream(video, stream);
    throw error;
  }

  return {
    video,
    drawFrame: () => {},
    destroy: () => destroyVideoStream(video, stream)
  };
}

function createVideoElement(): HTMLVideoElement {
  if (typeof document === 'undefined') {
    throw new Error('Video texture example requires a browser document');
  }

  const video = document.createElement('video');
  video.autoplay = true;
  video.loop = true;
  video.muted = true;
  video.playsInline = true;
  return video;
}

function startPlayingAndWaitForVideo(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    const videoWithFrameCallback = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (callback: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    let frameCallbackHandle: number | null = null;
    let animationFrameHandle: number | null = null;

    const cleanup = () => {
      video.removeEventListener('error', rejectVideoError);
      if (frameCallbackHandle !== null) {
        videoWithFrameCallback.cancelVideoFrameCallback?.(frameCallbackHandle);
      }
      if (animationFrameHandle !== null) {
        cancelAnimationFrame(animationFrameHandle);
      }
    };
    const resolveVideo = () => {
      cleanup();
      resolve();
    };
    const rejectVideo = (error: unknown) => {
      cleanup();
      reject(error instanceof Error ? error : new Error('Could not start camera video'));
    };
    const rejectVideoError = () => rejectVideo(new Error('Could not load camera video'));
    const watchCurrentTime = () => {
      if (video.readyState >= 2 && video.currentTime > 0) {
        resolveVideo();
      } else {
        animationFrameHandle = requestAnimationFrame(watchCurrentTime);
      }
    };

    video.addEventListener('error', rejectVideoError, {once: true});
    if (videoWithFrameCallback.requestVideoFrameCallback) {
      frameCallbackHandle = videoWithFrameCallback.requestVideoFrameCallback(resolveVideo);
    } else {
      watchCurrentTime();
    }
    void video.play().catch(rejectVideo);
  });
}

function destroyVideoStream(video: HTMLVideoElement, stream: MediaStream): void {
  video.pause();
  video.srcObject = null;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function drawProceduralVideoFrame(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  time: number
): void {
  const {width, height} = canvas;
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
  context.globalCompositeOperation = 'source-over';
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, pulse > 0.5 ? '#071944' : '#091129');
  gradient.addColorStop(0.45, pulse > 0.5 ? '#107e9a' : '#104b74');
  gradient.addColorStop(1, pulse > 0.5 ? '#ff3e9b' : '#f02d8b');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  context.globalCompositeOperation = 'screen';
  for (let lineIndex = 0; lineIndex < 18; lineIndex++) {
    const y = (lineIndex + 0.5) * (height / 18);
    context.beginPath();
    for (let x = 0; x <= width; x += 12) {
      const shiftedX = x + time * 260;
      const wave =
        Math.sin(shiftedX * 0.022 + lineIndex * 0.55) * 22 +
        Math.cos(shiftedX * 0.009 - lineIndex * 0.32) * 13;
      if (x === 0) {
        context.moveTo(x, y + wave);
      } else {
        context.lineTo(x, y + wave);
      }
    }
    context.lineWidth = lineIndex % 3 === 0 ? 5 : 2;
    context.strokeStyle =
      lineIndex % 3 === 0 ? 'rgba(132, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.22)';
    context.stroke();
  }

  const bandX = ((time * 430) % (width + 180)) - 180;
  const bandGradient = context.createLinearGradient(bandX, 0, bandX + 180, 0);
  bandGradient.addColorStop(0, 'rgba(255, 255, 255, 0)');
  bandGradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.7)');
  bandGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = bandGradient;
  context.fillRect(bandX, 0, 180, height);

  const orbX = width * (0.5 + 0.34 * Math.cos(time * 2.4));
  const orbY = height * (0.42 + 0.24 * Math.sin(time * 3.1));
  const orbGradient = context.createRadialGradient(orbX, orbY, 0, orbX, orbY, 140);
  orbGradient.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  orbGradient.addColorStop(0.25, 'rgba(85, 247, 255, 0.62)');
  orbGradient.addColorStop(1, 'rgba(85, 247, 255, 0)');
  context.fillStyle = orbGradient;
  context.fillRect(orbX - 140, orbY - 140, 280, 280);
}

function getShaderSources() {
  const app: {uniformTypes: Record<keyof AppUniforms, VariableShaderType>} = {
    uniformTypes: {
      modelMatrix: 'mat4x4<f32>',
      modelViewProjectionMatrix: 'mat4x4<f32>',
      time: 'f32',
      videoFlipX: 'f32'
    }
  };

  const source = /* wgsl */ `\
  struct AppUniforms {
    modelMatrix: mat4x4<f32>,
    modelViewProjectionMatrix: mat4x4<f32>,
    time: f32,
    videoFlipX: f32,
  };

  @group(0) @binding(auto) var<uniform> app : AppUniforms;
  @group(0) @binding(auto) var videoTexture : texture_external;
  @group(0) @binding(auto) var videoTextureSampler : sampler;

  struct VertexInputs {
    @location(0) positions : vec3<f32>,
    @location(1) normals : vec3<f32>,
    @location(2) texCoords : vec2<f32>,
  };

  struct FragmentInputs {
    @builtin(position) Position : vec4<f32>,
    @location(0) normal : vec3<f32>,
    @location(1) uv : vec2<f32>,
  };

  @vertex
  fn vertexMain(inputs: VertexInputs) -> FragmentInputs {
    var outputs : FragmentInputs;
    outputs.Position = app.modelViewProjectionMatrix * vec4<f32>(inputs.positions, 1.0);
    outputs.normal = normalize((app.modelMatrix * vec4<f32>(inputs.normals, 0.0)).xyz);
    outputs.uv = inputs.texCoords;
    return outputs;
  }

  @fragment
  fn fragmentMain(inputs: FragmentInputs) -> @location(0) vec4<f32> {
    let videoUv = vec2<f32>(
      mix(inputs.uv.x, 1.0 - inputs.uv.x, app.videoFlipX),
      1.0 - inputs.uv.y
    );
    let videoColor = textureSampleBaseClampToEdge(
      videoTexture,
      videoTextureSampler,
      videoUv
    ).rgb;
    let rim = pow(1.0 - abs(dot(normalize(inputs.normal), vec3<f32>(0.0, 0.0, 1.0))), 2.5);
    let scan = 0.88 + 0.12 * sin(inputs.uv.y * 90.0 - app.time * 5.0);
    let beaconColor = videoColor * scan + vec3<f32>(0.1, 0.55, 1.0) * rim;
    return vec4<f32>(beaconColor, 1.0);
  }
  `;

  const vs = /* glsl */ `\
  #version 300 es

  in vec3 positions;
  in vec3 normals;
  in vec2 texCoords;

  uniform appUniforms {
    mat4 modelMatrix;
    mat4 modelViewProjectionMatrix;
    float time;
    float videoFlipX;
  } app;

  out vec3 vNormal;
  out vec2 vUV;

  void main(void) {
    gl_Position = app.modelViewProjectionMatrix * vec4(positions, 1.0);
    vNormal = normalize(vec3(app.modelMatrix * vec4(normals, 0.0)));
    vUV = texCoords;
  }
  `;

  const fs = /* glsl */ `\
  #version 300 es
  precision highp float;

  uniform sampler2D videoTexture;

  uniform appUniforms {
    mat4 modelMatrix;
    mat4 modelViewProjectionMatrix;
    float time;
    float videoFlipX;
  } app;

  in vec3 vNormal;
  in vec2 vUV;

  out vec4 fragColor;

  void main(void) {
    vec2 videoUv = vec2(mix(vUV.x, 1.0 - vUV.x, app.videoFlipX), 1.0 - vUV.y);
    vec3 videoColor = texture(videoTexture, videoUv).rgb;
    float rim = pow(1.0 - abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0))), 2.5);
    float scan = 0.88 + 0.12 * sin(vUV.y * 90.0 - app.time * 5.0);
    vec3 beaconColor = videoColor * scan + vec3(0.1, 0.55, 1.0) * rim;
    fragColor = vec4(beaconColor, 1.0);
  }
  `;

  return {app, source, vs, fs} as const;
}
