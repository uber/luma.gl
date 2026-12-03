// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ExampleSupportDefinition} from '../../../example-support';

/** WebGPU and mobile workload metadata for the reconstruction showcase. */
const exampleSupport = {
  id: 'showcase/gaussian-splats/reconstruction',
  mobileMode: 'reduced',
  mobileProfile: 'large-data',
  requirements: {backends: ['webgpu']}
} satisfies ExampleSupportDefinition;

export default exampleSupport;
