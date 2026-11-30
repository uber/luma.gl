// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export type {
  KernelProps,
  KernelDispatchOptions,
  KernelDispatchIndirectOptions
} from './compute/kernel';

export {Kernel} from './compute/kernel';

export {RenderKernel} from './compute/render-kernel';

export type {
  RenderKernelProps,
  RenderKernelDrawOptions,
  RenderKernelIndirectDrawOptions
} from './compute/render-kernel';

export {getPlatformInfo} from './utils/get-platform-info';
