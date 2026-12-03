// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export type {AttachDeviceProps, CreateDeviceProps} from './adapter/luma';

export {luma} from './adapter/luma';

export {Adapter} from './adapter/adapter';

export type {
  DeviceProps,
  DeviceInfo,
  DeviceFeature,
  WebGPUDeviceFeature,
  BrowserDeviceFeature,
  DeviceTextureFormatCapabilities,
  WebGPUFeatureLevel,
  WebGPUDeviceFeatureLevel,
  DeviceLostInfo
} from './adapter/device';

export {Device, DeviceFeatures, DeviceLimits, isHTMLInCanvasSupported} from './adapter/device';

export type {CanvasContextProps} from './adapter/canvas-context';

export {CanvasContext} from './adapter/canvas-context';

export type {PresentationContextProps} from './adapter/presentation-context';

export {PresentationContext} from './adapter/presentation-context';

export {Resource, type ResourceInput} from './adapter/resources/resource';
export {DeviceResource, type DeviceResourceProps} from './adapter/resources/device-resource';

export {Buffer, type BufferProps, type BufferMapCallback} from './adapter/resources/buffer';

export {Texture, type TextureProps} from './adapter/resources/texture';

export {TextureView, type TextureViewProps} from './adapter/resources/texture-view';

export type {ExternalTextureProps} from './adapter/resources/external-texture';

export {ExternalTexture} from './adapter/resources/external-texture';

export type {ShaderProps} from './adapter/resources/shader';

export {Shader} from './adapter/resources/shader';

export type {SamplerProps, SamplerParameters} from './adapter/resources/sampler';

export {Sampler} from './adapter/resources/sampler';

export type {FramebufferProps} from './adapter/resources/framebuffer';

export {Framebuffer} from './adapter/resources/framebuffer';

export type {RenderPipelineProps} from './adapter/resources/render-pipeline';

export {RenderPipeline} from './adapter/resources/render-pipeline';

export {
  SharedRenderPipeline,
  type SharedRenderPipelineProps
} from './adapter/resources/shared-render-pipeline';

export type {PipelineFactoryProps} from './factories/pipeline-factory';

export {PipelineFactory} from './factories/pipeline-factory';

export {ShaderFactory} from './factories/shader-factory';

export {_getDefaultBindGroupFactory} from './factories/bind-group-factory';

export type {
  ClipDepthMode,
  RenderPassProps,
  RenderPassDrawOptions,
  RenderPassBindingOptions
} from './adapter/resources/render-pass';

export {RenderPass} from './adapter/resources/render-pass';

export type {RenderBundleEncoderProps} from './adapter/resources/render-bundle';

export {RenderBundle, RenderBundleEncoder} from './adapter/resources/render-bundle';

export type {ComputePipelineProps} from './adapter/resources/compute-pipeline';

export {ComputePipeline} from './adapter/resources/compute-pipeline';

export type {ComputePassProps} from './adapter/resources/compute-pass';

export {ComputePass} from './adapter/resources/compute-pass';

export type {
  CommandEncoderProps,
  GPUClockCorrelation,
  TimestampQuerySnapshot
} from './adapter/resources/command-encoder';

export {CommandEncoder} from './adapter/resources/command-encoder';

export {CommandBuffer} from './adapter/resources/command-buffer';

export type {VertexArrayProps} from './adapter/resources/vertex-array';

export {VertexArray} from './adapter/resources/vertex-array';

export type {TransformFeedbackProps, BufferRange} from './adapter/resources/transform-feedback';

export {TransformFeedback} from './adapter/resources/transform-feedback';

export type {QuerySetProps} from './adapter/resources/query-set';

export {QuerySet} from './adapter/resources/query-set';

export {Fence, type FenceProps} from './adapter/resources/fence';

export type {PipelineLayoutProps} from './adapter/resources/pipeline-layout';

export {PipelineLayout} from './adapter/resources/pipeline-layout';

export {ShaderBlockWriter} from './portable/shader-block-writer';

export {UniformBlock} from './portable/uniform-block';

export {UniformStore} from './portable/uniform-store';

export type {CompilerMessage} from './adapter/types/compiler-message';

export {
  type CopyElementImageOptions,
  type CopyExternalImageOptions,
  type CopyImageDataOptions,
  type TextureReadOptions,
  type TextureWriteOptions
} from './adapter/resources/texture';

export type {Parameters, PrimitiveTopology, IndexFormat} from './adapter/types/parameters';

export type {
  CullMode,
  FrontFace,
  RasterizationParameters,
  CompareFunction,
  StencilOperation,
  StencilFaceState,
  DepthStencilParameters,
  BlendFactor,
  BlendOperation,
  ColorParameters,
  MultisampleParameters,
  RenderPassParameters,
  RenderPipelineParameters,
  PolygonMode,
  ProvokingVertex
} from './adapter/types/parameters';

export type {ColorAttachment, DepthStencilAttachment} from './adapter/types/attachments';

export type {
  ShaderLayout,
  ComputeShaderLayout,
  AttributeDeclaration,
  BindingDeclaration,
  Binding,
  Bindings,
  BindingsByGroup,
  UniformBlockLayout,
  UniformBufferBindingLayout,
  UniformInfo,
  StorageBufferBindingLayout,
  TextureBindingLayout,
  ExternalTextureBindingLayout,
  SamplerBindingLayout,
  StorageTextureBindingLayout
} from './adapter/types/shader-layout';

export type {BufferLayout, BufferAttributeLayout} from './adapter/types/buffer-layout';

export type {
  // Deprecated, todo
  AttributeBinding,
  UniformBinding,
  UniformBlockBinding,
  VaryingBinding
} from './adapter/types/shader-layout';

export type {UniformValue} from './adapter/types/uniforms';

export type {
  CompositeUniformValue,
  CompositeUniformValueArray,
  CompositeUniformValueStruct
} from './adapter/types/uniforms';

export type {
  NumberArray,
  TypedArray,
  TypedArrayConstructor,
  BigTypedArray,
  BigTypedArrayConstructor
} from './types';

export {
  getFloat16ArrayConstructor,
  isFloat16ArrayConstructor,
  NativeFloat16ArrayConstructor
} from './types';

export type {StatsManager} from './utils/stats-manager';

export type {
  CopyBufferToBufferOptions,
  CopyBufferToTextureOptions,
  CopyTextureToBufferOptions,
  CopyTextureToTextureOptions
} from './adapter/resources/command-encoder';

export {log} from './utils/log';

export {
  getShaderLayoutBinding,
  normalizeBindingsByGroup,
  flattenBindingsByGroup
} from './adapter-utils/bind-groups';

export {assert, assertDefined} from './utils/assert';

export {getScratchArray} from './utils/array-utils-flat';

export type {AttributeInfo} from './adapter-utils/get-attribute-from-layouts';

export {getAttributeInfosFromLayouts} from './adapter-utils/get-attribute-from-layouts';

export type {LogicalAttributeMapping} from './adapter-utils/buffer-layout-utils';

export {
  getBufferLayoutAttributeNames,
  getBufferLayoutMinAttributeLocation,
  getLogicalBufferSlots,
  getMinimumAttributeLocation,
  getShaderAttributeLocationMap,
  resolveLogicalAttributeMappings
} from './adapter-utils/buffer-layout-utils';

export {
  makeShaderBlockLayout,
  type ShaderBlockLayout,
  type ShaderBlockLayoutEntry,
  type ShaderBlockLayoutOptions
} from '../shadertypes/index';

export type {ExternalImage} from '../shadertypes/index';

export {
  type PrimitiveDataType,
  type SignedDataType,
  type NormalizedDataType,
  type DataTypeInfo,
  type PrimitiveDataTypeT,
  type SignedDataTypeT,
  type TypedArrayConstructorT,
  type NormalizedTypedArrayConstructorT
} from '../shadertypes/index';

export {dataTypeDecoder} from '../shadertypes/index';

export {
  getDataTypeByteLength,
  getDataTypeFromTypedArray,
  getTypedArrayConstructor,
  getTypedArrayFromDataType
} from '../shadertypes/index';

export {
  type AttributeShaderTypeT,
  type AttributeShaderType,
  type ArrayShaderType,
  type CompositeShaderType,
  type StructShaderType,
  type VariableShaderTypeT,
  type VariableShaderType
} from '../shadertypes/index';

export {
  shaderTypeDecoder,
  getAttributeShaderTypeInfo,
  getVariableShaderTypeInfo,
  type AttributeShaderTypeInfo
} from '../shadertypes/index';

export {
  type VertexFormat,
  type VertexFormatDataTypeT
} from '../shadertypes/index';

export {vertexFormatDecoder} from '../shadertypes/index';

export {
  type TextureFormat,
  type TextureFormatColor,
  type TextureFormatDepthStencil,
  type CompressedTextureFormat,
  type TextureCompression,
  type TextureFormatInfo,
  type TextureFormatCapabilities,
  type TextureMemoryLayout
} from '../shadertypes/index';

export {type TextureFormatDataTypeT} from '../shadertypes/index';

export {
  type TextureFormatDecoder,
  textureFormatDecoder
} from '../shadertypes/index';

export {getTextureImageView, setTextureImageData} from '../shadertypes/index';

export {type PixelData, readPixel, writePixel} from '../shadertypes/index';

export {isExternalImage, getExternalImageSize} from '../shadertypes/index';

export {
  _getTextureFormatDefinition,
  _getTextureFormatTable
} from '../shadertypes/index';

export type {CreateFramebufferProps} from './adapter/resources/framebuffer';

export type {CreateTextureProps} from './adapter/resources/texture';
