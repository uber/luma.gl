// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {Device} from '../device';
import type {PrimitiveTopology, RenderPipelineParameters} from '../types/parameters';
import type {
  ShaderLayout,
  Bindings,
  BindingsByGroup,
  UniformBlockLayout
} from '../types/shader-layout';
import type {BufferLayout} from '../types/buffer-layout';
import type {
  TextureFormatColor,
  TextureFormatDepthStencil
} from '../../../shadertypes/texture-types/texture-formats';
import {textureFormatDecoder} from '../../../shadertypes/texture-types/texture-format-decoder';
import {
  hasStencilFaceState,
  hasStencilWriteOperation,
  resolveStencilFace
} from '../types/stencil-state';
import type {Shader} from './shader';
import type {SharedRenderPipeline} from './shared-render-pipeline';
import type {RenderPass} from './render-pass';
import {DeviceResource, DeviceResourceProps} from './device-resource';
import {VertexArray} from './vertex-array';
import {TransformFeedback} from './transform-feedback';

export type RenderPipelineProps = DeviceResourceProps & {
  // Shaders and shader layout

  /** Compiled vertex shader */
  vs?: Shader | null;
  /** Name of vertex shader stage main function (defaults to 'main'). WGSL only */
  vertexEntryPoint?: string; //
  /** Constant values to apply to compiled vertex shader. Do not require re-compilation. (WGSL only) */
  vsConstants?: Record<string, number>; // WGSL only
  /** Compiled fragment shader */
  fs?: Shader | null;
  /** Name of fragment shader stage main function (defaults to 'main'). WGSL only */
  fragmentEntryPoint?: string; // WGSL only
  /** Constant values to apply to compiled fragment shader. Do not require re-compilation. (WGSL only) */
  fsConstants?: Record<string, number>;

  /** Describes the attributes and bindings exposed by the pipeline shader(s). */
  shaderLayout?: ShaderLayout | null;
  /** Describes the buffers accepted by this pipeline and how they are mapped to shader attributes. */
  bufferLayout?: BufferLayout[]; // Record<string, Omit<BufferLayout, 'name'>

  /** Determines how vertices are read from the 'vertex' attributes */
  topology?: PrimitiveTopology;

  // color attachment information (needed on WebGPU)

  /** Color attachments expected by this pipeline. Defaults to [device.preferredColorFormat]. Array needs not be contiguous. */
  colorAttachmentFormats?: (TextureFormatColor | null)[];
  /**
   * Depth attachment expected by this pipeline. Takes precedence over `parameters.depthFormat`. Defaults to device.preferredDepthFormat, if depthWriteEnables parameter is set.
   * Set to `false` when the pipeline draws into passes without a depth/stencil attachment, which leaves it without depth/stencil state.
   */
  depthStencilAttachmentFormat?: TextureFormatDepthStencil | false;

  /** Parameters that are controlled by pipeline */
  parameters?: RenderPipelineParameters;

  /** Transform feedback varyings captured when linking a WebGL render pipeline. WebGL only. */
  varyings?: string[];
  /** Transform feedback buffer mode used when linking a WebGL render pipeline. WebGL only. */
  bufferMode?: number;

  /** Some applications intentionally supply unused attributes and bindings, and want to disable warnings */
  disableWarnings?: boolean;

  /** Internal hook for backend-specific shared pipeline implementations. */
  _sharedRenderPipeline?: SharedRenderPipeline;

  /** @internal Host-side layouts for shader-module GLSL uniform blocks. */
  _uniformBlockLayouts?: UniformBlockLayout[];

  /** @deprecated Set bindings on RenderPass instead. Will be removed in the next major release. */
  bindings?: Bindings;
  /** @deprecated Set bindings on RenderPass instead. Will be removed in the next major release. */
  bindGroups?: BindingsByGroup;
};

/**
 * Resolves the explicit or inferred format used by the native render pipeline and its cache key.
 * The depth attachment format wins over `parameters.depthFormat`, which applies only until an
 * attachment format is known. Returns `false` when the parameters would add depth/stencil state
 * that a pass without a depth/stencil attachment rejects, so the native pipeline leaves it out.
 * Returns `undefined` when the pipeline needs no format.
 */
export function getPipelineDepthStencilFormat(
  device: Device,
  props: RenderPipelineProps
): TextureFormatDepthStencil | false | undefined {
  const parameters = props.parameters ?? {};
  const front = resolveStencilFace(parameters, parameters.stencilFront);
  const back = resolveStencilFace(parameters, parameters.stencilBack);
  const usesStencil =
    (front.compare !== undefined && front.compare !== 'always') ||
    (back.compare !== undefined && back.compare !== 'always') ||
    hasStencilWriteOperation(front) ||
    hasStencilWriteOperation(back);
  // The attachment the pipeline draws into decides; depthFormat is the fallback before one is known.
  const format = usesStencil
    ? (props.depthStencilAttachmentFormat ?? parameters.depthFormat ?? 'depth24plus-stencil8')
    : (props.depthStencilAttachmentFormat ?? parameters.depthFormat);
  if (usesStencil) {
    const aspect = format ? textureFormatDecoder.getInfo(format).attachment : undefined;
    if (aspect !== 'stencil' && aspect !== 'depth-stencil') {
      throw new Error('Active stencil state requires a stencil attachment format.');
    }
  }
  // A pass without a depth attachment rejects depth state. Without depth parameters there is none
  // to leave out, so the pipeline keys like one for an unknown attachment.
  if (format === false) {
    return hasDepthStencilState(parameters) ? false : undefined;
  }
  const preferredFormat = device.preferredDepthFormat;
  return (
    format ??
    (parameters.depthWriteEnabled
      ? preferredFormat === 'depth16'
        ? 'depth16unorm'
        : preferredFormat
      : undefined)
  );
}

/**
 * Reports whether the parameters give a WebGPU pipeline depth/stencil state even without an
 * attachment format. Mirrors the parameters that add that state in the WebGPU parameter table.
 */
function hasDepthStencilState(parameters: RenderPipelineParameters): boolean {
  return (
    Boolean(parameters.depthWriteEnabled) ||
    parameters.depthCompare !== undefined ||
    parameters.depthFormat !== undefined ||
    parameters.depthBias !== undefined ||
    parameters.depthBiasSlopeScale !== undefined ||
    parameters.depthBiasClamp !== undefined ||
    parameters.stencilReadMask !== undefined ||
    parameters.stencilWriteMask !== undefined ||
    hasStencilFaceState(parameters)
  );
}

/**
 * A compiled and linked shader program
 */
export abstract class RenderPipeline extends DeviceResource<RenderPipelineProps> {
  override get [Symbol.toStringTag](): string {
    return 'RenderPipeline';
  }

  abstract readonly vs: Shader;
  abstract readonly fs: Shader | null;

  /** The merged layout */
  shaderLayout: ShaderLayout;
  /** Buffer map describing buffer interleaving etc */
  readonly bufferLayout: BufferLayout[];
  /** The linking status of the pipeline. 'pending' if linking is asynchronous, and on production */
  linkStatus: 'pending' | 'success' | 'error' = 'pending';
  /** The hash of the pipeline */
  hash: string = '';
  /** Optional shared backend implementation */
  sharedRenderPipeline: SharedRenderPipeline | null = null;

  /** Whether shader or pipeline compilation/linking is still in progress */
  get isPending(): boolean {
    return (
      this.linkStatus === 'pending' ||
      this.vs.compilationStatus === 'pending' ||
      this.fs?.compilationStatus === 'pending'
    );
  }

  /** Whether shader or pipeline compilation/linking has failed */
  get isErrored(): boolean {
    return (
      this.linkStatus === 'error' ||
      this.vs.compilationStatus === 'error' ||
      this.fs?.compilationStatus === 'error'
    );
  }

  constructor(device: Device, props: RenderPipelineProps) {
    super(device, props, RenderPipeline.defaultProps);
    this.shaderLayout = this.props.shaderLayout!;
    this.bufferLayout = this.props.bufferLayout || [];
    this.sharedRenderPipeline = this.props._sharedRenderPipeline || null;
  }

  /**
   * @deprecated Use RenderPass.setPipeline(), setBindings(), setVertexArray(), and draw().
   * Will be removed in the next major release.
   */
  abstract draw(options: {
    /** Render pass to draw into (targeting screen or framebuffer) */
    renderPass?: RenderPass;
    /** Parameters to be set during draw call. Note that most parameters can only be overridden in WebGL. */
    parameters?: RenderPipelineParameters;
    /** Topology. Note can only be overridden in WebGL. */
    topology?: PrimitiveTopology;
    /** vertex attributes */
    vertexArray: VertexArray;
    /** Use instanced rendering? */
    isInstanced?: boolean;
    /** Number of "rows" in 'instance' buffers */
    instanceCount?: number;
    /** Number of "rows" in 'vertex' buffers */
    vertexCount?: number;
    /** Number of "rows" in index buffer */
    indexCount?: number;
    /** First vertex to draw from */
    firstVertex?: number;
    /** First index to draw from */
    firstIndex?: number;
    /** First instance to draw from */
    firstInstance?: number;
    baseVertex?: number;
    /** Transform feedback. WebGL only. */
    transformFeedback?: TransformFeedback;
    /** @deprecated Set bindings on RenderPass instead. */
    bindings?: Bindings;
    /** @deprecated Set bindings on RenderPass instead. */
    bindGroups?: BindingsByGroup;
    /** Optional stable cache keys for backend bind-group reuse */
    _bindGroupCacheKeys?: Partial<Record<number, object>>;
    /** WebGL-only uniforms */
    uniforms?: Record<string, unknown>;
  }): boolean;

  static override defaultProps: Required<RenderPipelineProps> = {
    ...DeviceResource.defaultProps,

    vs: null,
    vertexEntryPoint: 'vertexMain',
    vsConstants: {},

    fs: null,
    fragmentEntryPoint: 'fragmentMain',
    fsConstants: {},

    shaderLayout: null,
    bufferLayout: [],
    topology: 'triangle-list',

    colorAttachmentFormats: undefined!,
    depthStencilAttachmentFormat: undefined!,

    parameters: {},
    varyings: undefined!,
    bufferMode: undefined!,
    disableWarnings: false,
    _sharedRenderPipeline: undefined!,
    _uniformBlockLayouts: [],
    bindings: undefined!,
    bindGroups: undefined!
  };
}
