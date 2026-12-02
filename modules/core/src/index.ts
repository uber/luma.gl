// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export type {
  /** @deprecated Import from `@luma.gl/core/api`. */
  AttachDeviceProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CreateDeviceProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceFeature,
  /** @deprecated Import from `@luma.gl/core/api`. */
  WebGPUDeviceFeature,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BrowserDeviceFeature,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceTextureFormatCapabilities,
  /** @deprecated Import from `@luma.gl/core/api`. */
  WebGPUFeatureLevel,
  /** @deprecated Import from `@luma.gl/core/api`. */
  WebGPUDeviceFeatureLevel,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceLostInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CanvasContextProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PresentationContextProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceResourceProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BufferProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BufferMapCallback,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureViewProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ExternalTextureProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ShaderProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  SamplerProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  SamplerParameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  FramebufferProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPipelineProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  SharedRenderPipelineProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PipelineFactoryProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ClipDepthMode,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPassProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPassDrawOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPassBindingOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderBundleEncoderProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ComputePipelineProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ComputePassProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CommandEncoderProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  GPUClockCorrelation,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TimestampQuerySnapshot,
  /** @deprecated Import from `@luma.gl/core/api`. */
  VertexArrayProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TransformFeedbackProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BufferRange,
  /** @deprecated Import from `@luma.gl/core/api`. */
  QuerySetProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  FenceProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PipelineLayoutProps,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ShaderBlockLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ShaderBlockLayoutEntry,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ShaderBlockLayoutOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CompilerMessage,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ExternalImage,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CopyElementImageOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CopyExternalImageOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CopyImageDataOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureReadOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureWriteOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Parameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PrimitiveTopology,
  /** @deprecated Import from `@luma.gl/core/api`. */
  IndexFormat,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CullMode,
  /** @deprecated Import from `@luma.gl/core/api`. */
  FrontFace,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RasterizationParameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CompareFunction,
  /** @deprecated Import from `@luma.gl/core/api`. */
  StencilOperation,
  /** @deprecated Import from `@luma.gl/core/api`. */
  StencilFaceState,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DepthStencilParameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BlendFactor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BlendOperation,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ColorParameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  MultisampleParameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPassParameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPipelineParameters,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PolygonMode,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ProvokingVertex,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ColorAttachment,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DepthStencilAttachment,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ShaderLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ComputeShaderLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  AttributeDeclaration,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BindingDeclaration,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Binding,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Bindings,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BindingsByGroup,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformBlockLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformBufferBindingLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  StorageBufferBindingLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureBindingLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ExternalTextureBindingLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  SamplerBindingLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  StorageTextureBindingLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BufferLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BufferAttributeLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  AttributeBinding,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformBinding,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformBlockBinding,
  /** @deprecated Import from `@luma.gl/core/api`. */
  VaryingBinding,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformValue,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CompositeUniformValue,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CompositeUniformValueArray,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CompositeUniformValueStruct,
  /** @deprecated Import from `@luma.gl/core/api`. */
  NumberArray,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TypedArray,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TypedArrayConstructor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BigTypedArray,
  /** @deprecated Import from `@luma.gl/core/api`. */
  BigTypedArrayConstructor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PrimitiveDataType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  SignedDataType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  NormalizedDataType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DataTypeInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PrimitiveDataTypeT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  SignedDataTypeT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TypedArrayConstructorT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  NormalizedTypedArrayConstructorT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  AttributeShaderTypeT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  AttributeShaderType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ArrayShaderType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CompositeShaderType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  StructShaderType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  VariableShaderTypeT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  VariableShaderType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  AttributeShaderTypeInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  VertexFormat,
  /** @deprecated Import from `@luma.gl/core/api`. */
  VertexFormatDataTypeT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureFormat,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureFormatColor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureFormatDepthStencil,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CompressedTextureFormat,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureCompression,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureFormatInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureFormatCapabilities,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureMemoryLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureFormatDataTypeT,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureFormatDecoder,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PixelData,
  /** @deprecated Import from `@luma.gl/core/api`. */
  StatsManager,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CopyBufferToBufferOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CopyBufferToTextureOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CopyTextureToBufferOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CopyTextureToTextureOptions,
  /** @deprecated Import from `@luma.gl/core/api`. */
  AttributeInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  LogicalAttributeMapping
} from './api/index';

export {
  /** @deprecated Import from `@luma.gl/core/api`. */
  luma,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Adapter,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Device,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceFeatures,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceLimits,
  /** @deprecated Import from `@luma.gl/core/api`. */
  isHTMLInCanvasSupported,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CanvasContext,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PresentationContext,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Resource,
  /** @deprecated Import from `@luma.gl/core/api`. */
  DeviceResource,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Buffer,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Texture,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TextureView,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ExternalTexture,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Shader,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Sampler,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Framebuffer,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPipeline,
  /** @deprecated Import from `@luma.gl/core/api`. */
  SharedRenderPipeline,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PipelineFactory,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ShaderFactory,
  /** @deprecated Import from `@luma.gl/core/api`. */
  _getDefaultBindGroupFactory,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderPass,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderBundle,
  /** @deprecated Import from `@luma.gl/core/api`. */
  RenderBundleEncoder,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ComputePipeline,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ComputePass,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CommandEncoder,
  /** @deprecated Import from `@luma.gl/core/api`. */
  CommandBuffer,
  /** @deprecated Import from `@luma.gl/core/api`. */
  VertexArray,
  /** @deprecated Import from `@luma.gl/core/api`. */
  TransformFeedback,
  /** @deprecated Import from `@luma.gl/core/api`. */
  QuerySet,
  /** @deprecated Import from `@luma.gl/core/api`. */
  Fence,
  /** @deprecated Import from `@luma.gl/core/api`. */
  PipelineLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  makeShaderBlockLayout,
  /** @deprecated Import from `@luma.gl/core/api`. */
  ShaderBlockWriter,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformBlock,
  /** @deprecated Import from `@luma.gl/core/api`. */
  UniformStore,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getFloat16ArrayConstructor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  isFloat16ArrayConstructor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  NativeFloat16ArrayConstructor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  dataTypeDecoder,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getDataTypeByteLength,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getDataTypeFromTypedArray,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getTypedArrayConstructor,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getTypedArrayFromDataType,
  /** @deprecated Import from `@luma.gl/core/api`. */
  shaderTypeDecoder,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getAttributeShaderTypeInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getVariableShaderTypeInfo,
  /** @deprecated Import from `@luma.gl/core/api`. */
  vertexFormatDecoder,
  /** @deprecated Import from `@luma.gl/core/api`. */
  textureFormatDecoder,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getTextureImageView,
  /** @deprecated Import from `@luma.gl/core/api`. */
  setTextureImageData,
  /** @deprecated Import from `@luma.gl/core/api`. */
  readPixel,
  /** @deprecated Import from `@luma.gl/core/api`. */
  writePixel,
  /** @deprecated Import from `@luma.gl/core/api`. */
  isExternalImage,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getExternalImageSize,
  /** @deprecated Import from `@luma.gl/core/api`. */
  log,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getShaderLayoutBinding,
  /** @deprecated Import from `@luma.gl/core/api`. */
  normalizeBindingsByGroup,
  /** @deprecated Import from `@luma.gl/core/api`. */
  flattenBindingsByGroup,
  /** @deprecated Import from `@luma.gl/core/api`. */
  assert,
  /** @deprecated Import from `@luma.gl/core/api`. */
  assertDefined,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getScratchArray,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getAttributeInfosFromLayouts,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getBufferLayoutAttributeNames,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getBufferLayoutMinAttributeLocation,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getLogicalBufferSlots,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getMinimumAttributeLocation,
  /** @deprecated Import from `@luma.gl/core/api`. */
  getShaderAttributeLocationMap,
  /** @deprecated Import from `@luma.gl/core/api`. */
  resolveLogicalAttributeMappings,
  /** @deprecated Import from `@luma.gl/core/api`. */
  _getTextureFormatDefinition,
  /** @deprecated Import from `@luma.gl/core/api`. */
  _getTextureFormatTable
} from './api/index';
