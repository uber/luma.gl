// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

/** Directories containing native physics suites, dependencies, fixtures, and browser tools. */
const PHYSICS_PATH_PREFIXES = [
  '.yarn/',
  'examples/experimental/gpu-rigid-body-world/',
  'modules/core/',
  'modules/engine/',
  'modules/graph/src/execution/',
  'modules/graph/src/gpu-core/',
  'modules/graph/src/gpu-data/',
  'modules/graph/src/gpu-physics/',
  'modules/graph/src/utils/',
  'modules/graph/test/gpu-physics/',
  'modules/graph/test/utils/',
  'modules/shaders/',
  'scripts/playwright/'
];

/** Individual configuration and entry files that can change native physics coverage. */
const PHYSICS_PATHS = new Set([
  '.github/workflows/test.yml',
  '.nvmrc',
  '.ocularrc.js',
  '.yarnrc.yml',
  'modules/graph/package.json',
  'modules/graph/src/gpu-graph/index.ts',
  'modules/graph/tsconfig.json',
  'package.json',
  'scripts/ci/browser-coverage-matrix.mjs',
  'test/utils/browser-process-shim.mjs',
  'test/utils/browser-test-groups.ts',
  'test/utils/browser-test-sequencer.ts',
  'test/utils/texture-compressor-shim.ts',
  'test/utils/vitest-tape.ts',
  'tsconfig.json',
  'vitest.config.ts',
  'yarn.lock'
]);

/** Selects native physics on master and for relevant PR changes. */
export function getBrowserCoverageMatrix(eventName, changedPaths) {
  const physics =
    eventName === 'push' ||
    (eventName === 'pull_request' &&
      changedPaths.some(
        path => PHYSICS_PATHS.has(path) || PHYSICS_PATH_PREFIXES.some(prefix => path.startsWith(prefix))
      ));

  const groups = [
    {group: 'general', runner: 'ubuntu-22.04', count: 3},
    {group: 'compute', runner: 'ubuntu-22.04', count: 2}
  ];
  if (physics) {
    groups.push({group: 'physics', runner: 'macos-15', count: 2});
  }
  const matrix = {
    include: groups.flatMap(({group, runner, count}) =>
      Array.from({length: count}, (_, index) => ({group, runner, shard: `${index + 1}/${count}`}))
    )
  };
  return {matrix, physics};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const eventName = process.env.GITHUB_EVENT_NAME;
  // The first parent of the PR test merge commit is the base being tested.
  // Disable rename detection so moving a physics file out of scope still triggers the suite.
  const changedPaths =
    eventName === 'pull_request'
      ? execFileSync('git', ['diff', '--name-only', '-z', '--no-renames', 'HEAD^1', 'HEAD'], {
          encoding: 'utf8'
        }).split('\0')
      : [];
  const {matrix, physics} = getBrowserCoverageMatrix(eventName, changedPaths);
  appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(matrix)}\nphysics=${physics}\n`);
}
