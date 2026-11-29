// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ExampleSupportDefinition} from '../../example-support';

/** Scene capture and fullscreen effects run on both supported graphics backends. */
const exampleSupport = {
  id: 'experimental/scene-effect-attachments',
  mobileMode: 'reduced',
  mobileProfile: 'effects',
  requirements: {backends: ['webgpu', 'webgl2']}
} satisfies ExampleSupportDefinition;

export default exampleSupport;
