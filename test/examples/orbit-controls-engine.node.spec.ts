// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, test} from 'vitest';

const REPOSITORY_ROOT = process.cwd();
const ORBIT_CONTROL_EXAMPLES = [
  'examples/api/render-bundles/app.ts',
  'examples/experimental/a-buffer/app.ts',
  'examples/experimental/advanced-effects/app.ts',
  'examples/experimental/deferred-rendering/app.ts',
  'examples/experimental/gpu-frustum-culling/app.ts',
  'examples/experimental/shadow-map/app.ts',
  'examples/experimental/spectral-caustics/app.ts',
  'examples/experimental/text-space-crawl/app.ts',
  'examples/experimental/volumetric-fire-forge/app.ts',
  'examples/experimental/webxr-kaleidoscope/app.ts',
  'examples/anari/scenes/app.ts',
  'examples/anari/scenes/playground.ts',
  'examples/showcase/gaussian-splats/app.ts',
  'examples/showcase/globe/app.ts',
  'examples/gltf/asset-studio/gltf-catalog-app.ts',
  'examples/showcase/lightstorm-megacity/app.ts',
  'examples/showcase/packet-spraying/app.ts',
  'examples/showcase/tempest-ocean/app.ts',
  'examples/tutorials/hello-gltf/app.ts'
];

describe('engine-owned orbit camera controls', () => {
  test('exports the implementation and its public types from the engine', () => {
    const engineSource = readRepositoryFile('modules/engine/src/api/index.ts');
    const implementationSource = readRepositoryFile(
      'modules/engine/src/api/controls/orbit-controls.ts'
    );

    expect(engineSource).toContain("export {OrbitControls} from './controls/orbit-controls'");
    expect(engineSource).toContain('OrbitControlsProps, OrbitPosition');
    expect(implementationSource).toContain('export class OrbitControls');
    expect(implementationSource).toContain('export type OrbitControlsProps');
  });

  test('keeps OrbitControls in the rendering API', () => {
    const controls = readRepositoryFile('modules/engine/src/api/index.ts');
    for (const control of [
      'OrbitControls',
      'FlatController',
      'RectangleSelectController',
      'ComparisonSplitter'
    ]) {
      expect(controls).toContain(control);
    }
  });

  test.each(ORBIT_CONTROL_EXAMPLES)('%s imports orbit controls from the engine', examplePath => {
    const exampleSource = readRepositoryFile(examplePath);
    const engineImport = exampleSource.match(
      /import\s*\{([^}]*)\}\s*from\s*['"]@luma\.gl\/engine\/api['"]/s
    );
    const experimentalImport = exampleSource.match(
      /import\s*\{([^}]*)\}\s*from\s*['"]@luma\.gl\/experimental['"]/s
    );

    expect(engineImport?.[1]).toMatch(/\bOrbitControls\b/);
    expect(experimentalImport?.[1] ?? '').not.toMatch(/\bOrbitControls\b/);
    expect(exampleSource).not.toMatch(/\borbitControls\??\.update\(\s*tick\s*\)/);
  });

  test('removes the duplicate example-owned orbit controller', () => {
    expect(existsSync(path.join(REPOSITORY_ROOT, 'examples/orbit-controller.ts'))).toBe(false);
  });

  test('links the engine reference and interaction guide from the documentation sidebar', () => {
    const tableOfContents = readRepositoryFile('docs/table-of-contents.json');
    const interactionGuide = readRepositoryFile('docs/api-guide/engine/interactivity.md');
    const capabilities = readRepositoryFile('docs/capabilities/rendering-visualization.mdx');

    expect(tableOfContents).toContain('api-reference/engine/orbit-controls');
    expect(interactionGuide).toContain("import {OrbitControls} from '@luma.gl/engine/api'");
    expect(interactionGuide).toContain('/docs/api-reference/engine/orbit-controls');
    expect(capabilities).toContain('| Orbit camera controls | Available |');
  });
});

function readRepositoryFile(relativePath: string): string {
  return readFileSync(path.join(REPOSITORY_ROOT, relativePath), 'utf8');
}
