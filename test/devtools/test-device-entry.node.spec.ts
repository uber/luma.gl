// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {parse} from 'yaml';
import {expect, test} from 'vitest';
import {getBrowserCoverageMatrix} from '../../scripts/ci/browser-coverage-matrix.mjs';
import {
  BROWSER_TEST_GROUPS,
  RENDER_CONFORMANCE_TEST_PATTERNS,
  getBrowserTestGroup,
  getReleaseQualificationExcludes,
  PHYSICS_ENDURANCE_TEST_PATTERNS
} from '../utils/browser-test-groups';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('device-only helpers do not load engine, graph, or eager legacy devices', async () => {
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['modules/core/src/test-utils/index.ts'],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    metafile: true,
    write: false,
    logLevel: 'silent'
  });
  const heavyweightInputs = Object.keys(result.metafile.inputs).filter(
    path =>
      /^modules\/(engine|graph)\//.test(path) ||
      path.startsWith('modules/core/src/test-utils/deprecated/')
  );
  expect(heavyweightInputs).toEqual([]);
});

test.each([
  {
    eventName: 'pull_request',
    changedPath: 'modules/graph/src/gpu-physics/gpu-rigid-body-world.ts',
    physics: true
  },
  {
    eventName: 'pull_request',
    changedPath: 'modules/graph/src/gpu-core/gpu-command-graph.ts',
    physics: true
  },
  {
    eventName: 'pull_request',
    changedPath: 'modules/core/src/webgpu/adapter/webgpu-device.ts',
    physics: true
  },
  {
    eventName: 'pull_request',
    changedPath: 'examples/experimental/gpu-rigid-body-world/robot-arm.ts',
    physics: true
  },
  {eventName: 'pull_request', changedPath: 'yarn.lock', physics: true},
  {eventName: 'pull_request', changedPath: 'modules/graph/src/gpu-sql/gpu-sql.ts', physics: false},
  {eventName: 'pull_request', changedPath: 'docs/developer-guide/contributing.md', physics: false},
  {eventName: 'push', changedPath: 'docs/developer-guide/contributing.md', physics: true},
  {eventName: 'merge_group', changedPath: 'vitest.config.ts', physics: false}
])('CI shards cover the matrix range for $eventName touching $changedPath', ({
  eventName,
  changedPath,
  physics
}) => {
  const workflow = parse(
    readFileSync(new URL('../../.github/workflows/test.yml', import.meta.url), 'utf8')
  );
  const job = workflow.jobs.browser_coverage;
  expect(job.needs).toBe('browser_plan');
  expect(job.strategy.matrix).toBe('${{ fromJSON(needs.browser_plan.outputs.matrix) }}');
  const plan = getBrowserCoverageMatrix(eventName, [changedPath]);
  expect(plan.physics).toBe(physics);
  const entries = plan.matrix.include;
  const expectedGroups = BROWSER_TEST_GROUPS.filter(group => physics || group !== 'physics');
  expect([...new Set(entries.map(entry => entry.group))]).toEqual(expectedGroups);
  for (const group of expectedGroups) {
    const shards = entries.filter(entry => entry.group === group).map(entry => entry.shard);
    const count = group === 'general' ? 3 : 2;
    expect(shards).toEqual(Array.from({length: count}, (_, index) => `${index + 1}/${count}`));
  }
  expect(entries.filter(entry => entry.runner === 'macos-15')).toHaveLength(physics ? 2 : 0);
  expect(workflow.on.merge_group.types).toEqual(['checks_requested']);
  expect(workflow.jobs.test.needs).toContain('browser_coverage');
});

test('browser coverage and fast browser testing use the same shard selection', () => {
  const workflow = parse(
    readFileSync(new URL('../../.github/workflows/test.yml', import.meta.url), 'utf8')
  );
  const steps = workflow.jobs.browser_coverage.steps as {name: string; if?: string; run?: string}[];
  const coverage = steps.find(step => step.name === 'Run headless tests and generate coverage');
  const fast = steps.find(step => step.name === 'Run headless tests without coverage');
  expect(coverage?.if).toBe("needs.browser_plan.outputs.physics == 'true'");
  expect(fast?.if).toBe("needs.browser_plan.outputs.physics == 'false'");
  expect(coverage?.run).toContain('--shard=${{ matrix.shard }}');
  expect(fast?.run).toContain('--shard=${{ matrix.shard }} --no-coverage');
});

test('browser group selection fails closed on unknown values', () => {
  expect(getBrowserTestGroup(undefined)).toBe('all');
  expect(getBrowserTestGroup('all')).toBe('all');
  expect(getBrowserTestGroup('release')).toBe('release');
  for (const group of BROWSER_TEST_GROUPS) expect(getBrowserTestGroup(group)).toBe(group);
  expect(() => getBrowserTestGroup('unknown')).toThrow();
});

test('release selection keeps simulation qualification in the endurance suite', () => {
  expect(getReleaseQualificationExcludes('release')).toEqual(PHYSICS_ENDURANCE_TEST_PATTERNS);
  expect(getReleaseQualificationExcludes('release')).toContain(
    'modules/graph/test/gpu-physics/domino-spiral.spec.ts'
  );
  for (const group of ['all', ...BROWSER_TEST_GROUPS] as const) {
    expect(getReleaseQualificationExcludes(group)).toEqual([]);
  }
  const workflow = parse(
    readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8')
  );
  const step = workflow.jobs.browser_tests.steps.find(
    (entry: {name?: string}) => entry.name === 'Run headless tests'
  );
  expect(step.env.LUMA_TEST_BROWSER_GROUP).toBe('release');
  expect(step.run).toContain('yarn test-headless --shard=${{ matrix.shard }}/6');
  expect(workflow.jobs.release.needs).toEqual(
    expect.arrayContaining(['node_tests', 'browser_tests'])
  );
});

test('bare test-utils imports preserve adapter registration', async () => {
  const result = await build({
    absWorkingDir: root,
    stdin: {contents: "import '@luma.gl/core/test-utils';", resolveDir: root},
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
    logLevel: 'silent'
  });
  expect(result.outputFiles[0].text).toContain('registerAdapters');
  expect(result.warnings.filter(warning => warning.id === 'ignored-bare-import')).toEqual([]);
});

test('full material conformance remains scheduled and cannot silently omit a case', () => {
  const workflow = parse(
    readFileSync(new URL('../../.github/workflows/render-conformance.yml', import.meta.url), 'utf8')
  );
  expect(workflow.on.schedule).toHaveLength(1);
  expect(workflow.on).toHaveProperty('workflow_dispatch');
  expect(workflow.on.pull_request.paths).toEqual(
    expect.arrayContaining([
      'vitest.config.ts',
      'test/utils/**',
      'modules/anari/src/**',
      'modules/anari/test/engine/ray-material*',
      'modules/shaders/src/**',
      'modules/core/src/**'
    ])
  );
  expect(workflow.jobs.conformance.strategy.matrix.shard).toEqual([1, 2, 3, 4]);
  expect(workflow.jobs.verify.needs).toBe('conformance');
  expect(workflow.jobs.verify.if).toBe('${{ !cancelled() }}');
  expect(workflow.jobs.verify.steps[0]).toMatchObject({
    name: 'Require all material shards to pass',
    env: {CONFORMANCE_RESULT: '${{ needs.conformance.result }}'}
  });
  expect(workflow.jobs.verify.steps[0].run).toContain('"$CONFORMANCE_RESULT" != "success"');
  const steps = workflow.jobs.conformance.steps;
  expect(
    steps.find((step: {name: string}) => step.name === 'Require WebGPU and WebGL presentation')
  ).toBeDefined();
  expect(
    steps.find((step: {name: string}) => step.name === 'Require WebGPU and WebGL presentation').run
  ).toBe('xvfb-run -a yarn test-presentation');
  const command = steps.find(
    (step: {name: string}) => step.name === 'Run full material matrix'
  ).run;
  expect(command).toContain('LUMA_TEST_BROWSER_GROUP=render-conformance');
  expect(command).toContain('yarn test-headless --shard=${{ matrix.shard }}/4');
  const verification = workflow.jobs.verify.steps.find(
    (step: {name: string}) => step.name === 'Verify the entire matrix executed'
  ).run;
  expect(verification).toContain(
    `assert.equal(totalTests, ${RENDER_CONFORMANCE_TEST_PATTERNS.length + 18},`
  );
  expect(verification).toContain('<skipped');
  for (const path of RENDER_CONFORMANCE_TEST_PATTERNS) {
    const source = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
    if (path.endsWith('ray-secondary-emitter-mis.spec.ts')) {
      expect(source).toContain("const TRANSPORT_MODES = ['diffuse', 'pbr']");
      expect(source.match(/^it\.each\(\s*TRANSPORT_MODES\s*\)/gm), path).toHaveLength(3);
    } else if (path.endsWith('ray-environment-lighting.spec.ts')) {
      expect(source.match(/^it\.each\(/gm), path).toHaveLength(1);
      expect(source.match(/^it\(/gm), path).toHaveLength(1);
    } else if (path.endsWith('gltf-area-lights-render.spec.ts')) {
      expect(source.match(/^test\.each\(/gm), path).toHaveLength(2);
    } else if (path.endsWith('geographic-renderer.spec.ts')) {
      expect(source.match(/^test\(/gm), path).toHaveLength(1);
    } else if (path.endsWith('animated-renderer.spec.ts')) {
      expect(source).toContain("['webgpu', 'webgl']");
      expect(source).toContain("['morph', 'skin', 'instances']");
    } else if (path.endsWith('physical-renderer.spec.ts')) {
      expect(source).toContain("['webgpu', 'webgl']");
      expect(source).toContain("['materials', 'transmission']");
    } else {
      expect(source.match(/^it\(/gm), path).toHaveLength(1);
    }
  }
  expect(getBrowserTestGroup('render-conformance')).toBe('render-conformance');
});
