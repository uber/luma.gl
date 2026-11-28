// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {parse} from 'yaml';

const workflow = parse(await readFile(new URL('../../.github/workflows/test.yml', import.meta.url), 'utf8'));

test('presentation remains a required gate without blocking coverage collection', () => {
  assert(workflow.jobs.test.needs.includes('presentation'));
  const browserDependencies = [workflow.jobs.browser_coverage.needs].flat();
  assert(!browserDependencies.includes('presentation'));
  assert(workflow.jobs.presentation.steps.some(step => step.run?.includes('test-presentation')));
  const gate = workflow.jobs.test.steps.find(step => step.name === 'Verify all coverage and prerequisite jobs passed');
  assert.equal(gate.env.PRESENTATION_RESULT, '${{ needs.presentation.result }}');
  assert(gate.run.includes('"$PRESENTATION_RESULT" != "success"'));
});

test('package consumers run after the only package build in the required build job', () => {
  const job = workflow.jobs.examples;
  assert.equal(job.name, 'Build, lint, Node tests, examples, and website');
  assert.equal(job.needs, undefined);
  const builds = Object.values(workflow.jobs).flatMap(workflowJob => workflowJob.steps || [])
    .filter(step => /^yarn build$/m.test(step.run || ''));
  assert.equal(builds.length, 1);
  const buildIndex = job.steps.indexOf(builds[0]);
  assert(buildIndex >= 0);
  for (const consumer of [
    'Verify experimental geospatial package imports',
    'Check attribution and package notices',
    'Typecheck examples',
    'Build standalone website examples',
    'Build Docusaurus website'
  ]) {
    const consumerIndex = job.steps.findIndex(step => step.name === consumer);
    assert(consumerIndex > buildIndex, consumer);
  }
});
