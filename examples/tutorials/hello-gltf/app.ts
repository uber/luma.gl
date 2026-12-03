// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {AnimationLoopTemplate, AnimationProps, OrbitControls} from '@luma.gl/engine/api';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import type {Spinner3DModel} from '@luma.gl/engine/models';
import {Color, Device, log, Texture, type Framebuffer, type RenderPass} from '@luma.gl/core/api';
import {load} from '@loaders.gl/core';
import {GLTFLoader, type GLTFLoaderOptions} from '@loaders.gl/scene/gltf';
import {postProcessGLTF} from '@luma.gl/engine/gltf';
import {createScenegraphsFromGLTF} from '@luma.gl/engine/gltf';
import {Light, LightingProps} from '@luma.gl/shaders/modules';
import {Matrix4} from '@math.gl/core/matrix';
import {INFO_HTML, showError} from './app-ui';

const MODEL_URL =
  'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CesiumMan/glTF/CesiumMan.gltf';
const MAX_CAMERA_TILT = 0.6;
const CAMERA_TILT_HEIGHT_FACTOR = 0.35;

const lightSources = {
  ambientLight: {
    color: [255, 255, 255],
    intensity: 0.35,
    type: 'ambient'
  },
  directionalLights: [
    {
      color: [255, 244, 235],
      direction: [0.6, -0.7, 0.5],
      intensity: 2.4,
      type: 'directional'
    },
    {
      color: [214, 232, 255],
      direction: [-0.45, -0.35, -0.7],
      intensity: 0.8,
      type: 'directional'
    }
  ]
} as const satisfies LightingProps;

export type GLTFViewerOptions = {
  modelUrl?: string;
  /** Options forwarded when loading the selected glTF asset. */
  loaderOptions?: GLTFLoaderOptions;
  /** Create the decorative loading mesh only for viewers that request one. */
  createLoadingModel?: (device: Device) => Spinner3DModel;
  /** Frame material comparisons from the front with the glTF Sample Viewer field of view. */
  comparisonView?: boolean;
  animate?: boolean;
  materialVariant?: string;
  onLoad?: (scenegraphs: ReturnType<typeof createScenegraphsFromGLTF>) => void;
  onUnload?: (scenegraphs: ReturnType<typeof createScenegraphsFromGLTF>) => void;
};

export default class AppAnimationLoopTemplate extends AnimationLoopTemplate {
  static info = INFO_HTML;

  device: Device;
  readonly viewerOptions: GLTFViewerOptions;
  orbitControls: OrbitControls;
  scenegraphsFromGLTF?: ReturnType<typeof createScenegraphsFromGLTF>;
  modelLights: Light[] = [];
  center = [0, 0, 0];
  cameraHeight = 0;
  sceneRadius = 1;
  isFinalized = false;
  loadingVisualDrawn = false;
  private transmissionTarget?: Framebuffer;
  /** Safe texture for a transmission-capable shader drawn outside the glass pass. */
  private inactiveTransmissionTexture?: Texture;
  private hasTransmission = false;
  private loadingModel?: Spinner3DModel;
  private loadingVisualFailed = false;
  private reducedMotion?: MediaQueryList;
  private loadingAspect = 0;
  /** Status of the first frame containing a glTF draw, observed by embedded previews. */
  firstFrameStatus: 'loading' | 'ready' | Error = 'loading';
  private readonly originalCanvasOpacity: string;

  constructor({device}: AnimationProps, viewerOptions: GLTFViewerOptions = {}) {
    super();
    this.device = device;
    this.viewerOptions = viewerOptions;

    const canvas = this.device.getDefaultCanvasContext().canvas as HTMLCanvasElement;
    this.originalCanvasOpacity = canvas.style.opacity;
    this.orbitControls = new OrbitControls(canvas, {
      distance: 2,
      yaw: viewerOptions.comparisonView ? 0 : Math.PI / 4,
      pitch: viewerOptions.comparisonView ? 0 : 0.18,
      minDistance: 0.05,
      maxDistance: 40,
      minPitch: -MAX_CAMERA_TILT,
      maxPitch: MAX_CAMERA_TILT,
      rotateSpeed: 0.01,
      zoomSpeed: 0.0015
    });

    this.loadGLTF();
  }

  onFinalize(): void {
    this.isFinalized = true;
    this.releaseLoadingModel();
    const canvas = this.device.getDefaultCanvasContext().canvas as HTMLCanvasElement;
    canvas.style.opacity = this.originalCanvasOpacity;
    this.orbitControls.destroy();

    this.releaseScenegraphs();
  }

  private releaseScenegraphs(): void {
    const scenegraphs = this.scenegraphsFromGLTF;
    this.scenegraphsFromGLTF = undefined;
    this.modelLights = [];
    this.transmissionTarget?.destroy();
    this.transmissionTarget = undefined;
    this.inactiveTransmissionTexture?.destroy();
    this.inactiveTransmissionTexture = undefined;
    this.hasTransmission = false;
    try {
      if (scenegraphs) {
        this.viewerOptions.onUnload?.(scenegraphs);
      }
    } finally {
      scenegraphs?.destroy();
    }
  }

  getClearColor(): Color {
    return [0.95, 0.95, 0.97, 1];
  }

  async loadGLTF(): Promise<void> {
    const canvas = this.device.getDefaultCanvasContext().canvas as HTMLCanvasElement;

    try {
      const modelUrl = this.viewerOptions.modelUrl || MODEL_URL;
      log.log(0, 'Starting glTF load', {modelUrl})();
      showError();
      if (!this.viewerOptions.createLoadingModel) canvas.style.opacity = '0.2';

      const gltf = await load(modelUrl, GLTFLoader, this.viewerOptions.loaderOptions);
      if (this.isFinalized) return;
      const processedGLTF = postProcessGLTF(gltf);
      const scenegraphsFromGLTF = createScenegraphsFromGLTF(this.device, processedGLTF, {
        lights: true,
        pbrDebug: false,
        transmissionFramebuffer: true,
        modelOptions: {defines: {USE_SCENE_COLOR_MANAGEMENT: true}},
        useTangents: true
      });

      if (this.isFinalized) {
        scenegraphsFromGLTF.destroy();
        return;
      }

      this.releaseScenegraphs();
      this.scenegraphsFromGLTF = scenegraphsFromGLTF;
      this.modelLights = scenegraphsFromGLTF.lights;
      if (this.viewerOptions.materialVariant) {
        scenegraphsFromGLTF.variants.selectVariant(this.viewerOptions.materialVariant);
      }

      scenegraphsFromGLTF.scenes[0]?.preorderTraversal(node => {
        this.hasTransmission ||= Boolean(node.userData['gltfTransmissionFramebuffer']);
      });

      const sceneBounds = scenegraphsFromGLTF.sceneBounds[0] || scenegraphsFromGLTF.modelBounds;
      this.center = [...sceneBounds.center];
      this.sceneRadius = sceneBounds.radius;
      this.cameraHeight =
        this.center[1] + (this.viewerOptions.comparisonView ? 0 : this.sceneRadius * 0.3);
      let distance = sceneBounds.recommendedOrbitDistance;
      if (this.viewerOptions.comparisonView) {
        const [width, height] = this.device.getDefaultCanvasContext().getDrawingBufferSize();
        const aspect = Math.max(1, width) / Math.max(1, height);
        const [sizeX, sizeY, sizeZ] = sceneBounds.size;
        // Fit the front face of the bounds, including on narrow portrait canvases.
        const frontDistance = Math.max(sizeX / aspect, sizeY) / (2 * Math.tan(Math.PI / 8));
        distance = sizeZ / 2 + Math.max(frontDistance, this.sceneRadius * 0.05, 0.025);
      }
      this.orbitControls.setProps({
        target: [this.center[0], this.cameraHeight, this.center[2]],
        distance,
        minDistance: Math.max(this.sceneRadius * 0.08, 0.025),
        maxDistance: Math.max(this.sceneRadius * 32, 12)
      });

      canvas.style.opacity = this.originalCanvasOpacity;
      showError();
      this.viewerOptions.onLoad?.(scenegraphsFromGLTF);
    } catch (error) {
      if (this.isFinalized) {
        return;
      }

      this.releaseLoadingModel();
      this.firstFrameStatus = error instanceof Error ? error : new Error(String(error));
      log.error('Failed to load tutorial glTF model', error)();
      canvas.style.opacity = this.originalCanvasOpacity;
      showError(error);
    }
  }

  private releaseLoadingModel(): void {
    this.loadingModel?.destroy();
    this.loadingModel = undefined;
    this.loadingVisualDrawn = false;
  }

  private drawLoadingModel(pass: RenderPass, aspect: number, time: number): void {
    if (
      !this.viewerOptions.createLoadingModel ||
      this.loadingVisualFailed ||
      this.firstFrameStatus !== 'loading'
    )
      return;
    try {
      this.loadingModel ??= this.viewerOptions.createLoadingModel(this.device);
      if (aspect !== this.loadingAspect) {
        this.loadingAspect = aspect;
        this.loadingModel.setViewProjectionMatrix(
          new Matrix4()
            .translate([0, 0, 0.5])
            .scale([0.33 / Math.max(1, aspect), 0.33 * Math.min(1, aspect), -0.4])
        );
      }
      this.reducedMotion ??= window.matchMedia('(prefers-reduced-motion: reduce)');
      this.loadingModel.setTime(this.reducedMotion.matches ? 0 : time / 1000);
      this.loadingVisualDrawn =
        this.loadingModel.draw(pass) &&
        (this.device.type === 'webgl' || !this.loadingModel.pipeline.isPending) &&
        !this.loadingModel.pipeline.isErrored;
    } catch (error) {
      this.loadingVisualFailed = true;
      this.releaseLoadingModel();
      log.warn('Could not render the glTF loading indicator', error)();
    }
  }

  /** The capture owns both attachments and follows the physical canvas size. */
  private getTransmissionTarget(): Framebuffer {
    const [width, height] = this.device.getDefaultCanvasContext().getDrawingBufferSize();
    if (this.transmissionTarget?.width !== width || this.transmissionTarget.height !== height) {
      this.transmissionTarget?.destroy();
      const floatColor = this.device.getTextureFormatCapabilities('rgba16float');
      const color = this.device.createTexture({
        width,
        height,
        format: floatColor.render && floatColor.filter ? 'rgba16float' : 'rgba8unorm',
        usage: Texture.RENDER | Texture.SAMPLE,
        sampler: {minFilter: 'linear', magFilter: 'linear'}
      });
      this.transmissionTarget = this.device.createFramebuffer({
        width,
        height,
        colorAttachments: [color],
        depthStencilAttachment: 'depth24plus'
      });
      this.transmissionTarget.attachResource(color);
    }
    return this.transmissionTarget;
  }

  /** Keep the shader binding valid without sampling the current capture attachment. */
  private getInactiveTransmissionTexture(): Texture {
    this.inactiveTransmissionTexture ??= this.device.createTexture({
      width: 1,
      height: 1,
      format: 'rgba8unorm',
      usage: Texture.SAMPLE
    });
    return this.inactiveTransmissionTexture;
  }

  onRender({aspect, device, time}: AnimationProps): void {
    if (!this.scenegraphsFromGLTF?.scenes?.length) {
      const renderPass = device.beginRenderPass({clearColor: this.getClearColor(), clearDepth: 1});
      if (!this.scenegraphsFromGLTF) {
        this.drawLoadingModel(renderPass, aspect, time);
      } else if (this.firstFrameStatus === 'loading') {
        this.releaseLoadingModel();
        this.firstFrameStatus = new Error('The glTF asset contains no scene to render.');
      }
      renderPass.end();
      return;
    }

    if (this.viewerOptions.animate !== false) {
      this.scenegraphsFromGLTF.animator?.setTime(time);
    }
    this.orbitControls.update(time);

    const orbitDistance = this.orbitControls.distance;
    const far = Math.max(orbitDistance + this.sceneRadius * 8, 10);
    const near = Math.max(this.sceneRadius / 1000, 0.01);
    const projectionMatrix = new Matrix4().perspective({
      fovy: this.viewerOptions.comparisonView ? Math.PI / 4 : Math.PI / 3,
      aspect,
      near,
      far
    });
    const cameraPos = this.orbitControls.getEyePosition();
    if (!this.viewerOptions.comparisonView)
      cameraPos[1] =
        this.cameraHeight + (cameraPos[1] - this.cameraHeight) * CAMERA_TILT_HEIGHT_FACTOR;
    const viewMatrix = new Matrix4().lookAt({eye: cameraPos, center: this.center});
    const lighting = this.modelLights.length > 0 ? {lights: this.modelLights} : lightSources;

    let hasPendingModel = false;
    let failureMessage = 'The glTF scene contains no model to render.';
    const scene = this.scenegraphsFromGLTF.scenes[0];
    const target = this.hasTransmission ? this.getTransmissionTarget() : undefined;
    const drawScene = (
      renderPass: RenderPass,
      phase: 'capture' | 'surface' | 'glass' | 'blend'
    ) => {
      scene.traverse((node, {worldMatrix: modelMatrix}) => {
        const {model} = node as ModelNode;
        const transmissionCapable = Boolean(target && node.userData['gltfTransmissionFramebuffer']);
        // Animation or material edits can change the factor without changing shader capability.
        const factor = transmissionCapable
          ? model.material?.shaderInputs.getUniformValues().pbrMaterial?.transmissionFactor
          : undefined;
        const transmissive = typeof factor === 'number' && factor > 0;
        if (
          (phase === 'glass') !== Boolean(transmissive) ||
          (target && !transmissive && (phase === 'blend') !== Boolean(model.parameters.blend))
        )
          return;
        const modelViewProjectionMatrix = new Matrix4(projectionMatrix)
          .multiplyRight(viewMatrix)
          .multiplyRight(modelMatrix);

        model.shaderInputs.setProps({
          lighting,
          pbrScene: {
            toneMapMode: 0,
            outputEncoding: phase === 'capture' ? 0 : 1,
            ...(target && transmissionCapable
              ? {
                  projectionMatrix,
                  viewMatrix,
                  framebufferSize: [target.width, target.height],
                  pbr_transmissionFramebufferSampler: transmissive
                    ? target.colorAttachments[0].texture
                    : this.getInactiveTransmissionTexture()
                }
              : {})
          },
          pbrProjection: {
            camera: cameraPos,
            modelViewProjectionMatrix,
            modelMatrix,
            normalMatrix: new Matrix4(modelMatrix).invert().transpose()
          },
          skin: {
            scenegraphsFromGLTF: this.scenegraphsFromGLTF
          }
        });
        const drew = model.draw(renderPass);
        if (phase === 'capture') return;
        if (
          drew &&
          !model.pipeline.isErrored &&
          (device.type === 'webgl' || !model.pipeline.isPending)
        ) {
          this.firstFrameStatus = 'ready';
        } else if (this.firstFrameStatus === 'loading') {
          const failure = model.pipeline.isErrored
            ? 'The glTF render pipeline failed to initialize.'
            : model.vertexArray.getDrawValidationError();
          if (failure) {
            failureMessage = failure;
          } else {
            hasPendingModel = true;
          }
        }
      });
    };
    const clearColor = this.getClearColor();
    if (target) {
      const linear = (value: number) =>
        value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      const capture = device.beginRenderPass({
        framebuffer: target,
        clearColor: [
          linear(clearColor[0]),
          linear(clearColor[1]),
          linear(clearColor[2]),
          clearColor[3]
        ],
        clearDepth: 1
      });
      drawScene(capture, 'capture');
      capture.end();
      // Complete encoding before updating the same opaque models' output-encoding uniforms.
      device.submit();
    }
    const renderPass = device.beginRenderPass({clearColor, clearDepth: 1});
    drawScene(renderPass, 'surface');
    if (target) {
      drawScene(renderPass, 'glass');
      drawScene(renderPass, 'blend');
    }

    if (hasPendingModel && this.firstFrameStatus === 'loading') {
      this.drawLoadingModel(renderPass, aspect, time);
    } else if (this.loadingModel) {
      this.releaseLoadingModel();
    }
    renderPass.end();
    if (!hasPendingModel && this.firstFrameStatus === 'loading') {
      this.firstFrameStatus = new Error(failureMessage);
    }
  }
}
