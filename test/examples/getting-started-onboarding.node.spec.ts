// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, test} from 'vitest';

const INTRODUCTION_SOURCE_PATH = path.join(process.cwd(), 'docs/README.mdx');
const ONBOARDING_SOURCE_PATH = path.join(process.cwd(), 'docs/getting-started.mdx');

const EXTRACTION_CHECKER_PATH = path.join(process.cwd(), 'website/scripts/check-llm-output.mjs');
const WEBSITE_STYLES_PATH = path.join(process.cwd(), 'website/src/custom.css');

const TUTORIAL_DOCS_TABS_SOURCE_PATH = path.join(
  process.cwd(),
  'website/src/components/docs/tutorial-docs-tabs.tsx'
);
const DOCUMENTATION_TABLE_OF_CONTENTS_PATH = path.join(
  process.cwd(),
  'docs/table-of-contents.json'
);

describe('getting-started onboarding', () => {
  test('introduces luma and its key information', () => {
    const documentationOverview = readFileSync(INTRODUCTION_SOURCE_PATH, 'utf-8');

    expect(documentationOverview).toContain('Why luma.gl');
    expect(documentationOverview).toContain('A WebGPU-style API');
    expect(documentationOverview).toContain('Key APIs');
    expect(documentationOverview).toContain('/docs/getting-started');
  });

  test('getting started onboards a user with installation instructions and project setup', () => {
    const onboardingSource = readFileSync(ONBOARDING_SOURCE_PATH, 'utf-8');

    for (const requiredSetup of [
      '## Create a project',
      'cd luma-demo',
      'npm install @luma.gl/core @luma.gl/engine',
      '## Render the triangle',
      '## Follow the frame',
      '## Troubleshoot'
    ]) {
      expect(onboardingSource).toContain(requiredSetup);
    }
    expect(onboardingSource.match(/class AppAnimationLoopTemplate/g)).toHaveLength(1);
  });

  test('keeps tutorial and developer navigation consistent with the onboarding journey', () => {
    const tutorialTabsSource = readFileSync(TUTORIAL_DOCS_TABS_SOURCE_PATH, 'utf8');
    const websiteStyles = readFileSync(WEBSITE_STYLES_PATH, 'utf8');
    const tableOfContents = JSON.parse(
      readFileSync(DOCUMENTATION_TABLE_OF_CONTENTS_PATH, 'utf8')
    ) as Array<{label: string; items?: Array<string | {label?: string; items?: unknown[]}>}>;
    const overview = tableOfContents.find(section => section.label === 'Overview');
    const gettingStarted = tableOfContents.find(section => section.label === 'Getting Started');
    expect(overview?.items?.at(-1)).toBe('api-guide/background/api-design');
    expect(gettingStarted?.items).toEqual(
      expect.arrayContaining([
        {type: 'doc', label: 'Choosing a package', id: 'api-reference/README'},
        'api-guide/background/learning-resources'
      ])
    );

    expect(tutorialTabsSource).toMatch(
      /id:\s*'setup',\s*label:\s*'Overview',\s*href:\s*'\/docs\/tutorials'/
    );
    expect(tutorialTabsSource).not.toMatch(/label:\s*'Setup'/);
    expect(websiteStyles).toContain('.container:has(.luma-example-page):not(:has(> .row))');
    const overviewItems = overview?.items ?? [];
    expect(overviewItems).toContain('community');
    expect(overviewItems[overviewItems.indexOf('community') + 1]).toBe('references-and-credits');
    expect(overviewItems).toContain('developer-guide/contributing');
  });

  test('makes the complete capability overview discoverable from the getting started page', () => {
    const onboardingSource = readFileSync(ONBOARDING_SOURCE_PATH, 'utf8');
    const documentationOverview = readFileSync(path.join(process.cwd(), 'docs/README.mdx'), 'utf8');
    const tableOfContents = JSON.parse(
      readFileSync(DOCUMENTATION_TABLE_OF_CONTENTS_PATH, 'utf8')
    ) as Array<string | {label?: string; items?: string[]}>;

    expect(JSON.stringify(tableOfContents)).toContain('capabilities/gpu-data-compute');
    expect(tableOfContents[0]).toMatchObject({
      label: 'Overview',
      link: {type: 'doc', id: 'README'}
    });

    expect(onboardingSource).toMatch(
      /<a\b(?=[^>]*\bclassName="docs-api-card")(?=[^>]*\bhref="\/docs\/fundamentals")[^>]*>/
    );
    expect(onboardingSource).toMatch(
      /<a\b(?=[^>]*\bclassName="docs-api-card")(?=[^>]*\bhref="\/docs\/capabilities")[^>]*>/
    );
    expect(onboardingSource).toMatch(
      /<a\b(?=[^>]*\bclassName="docs-api-card")(?=[^>]*\bhref="\/docs\/tutorials")[^>]*>/
    );
    expect(onboardingSource).toMatch(
      /<a\b(?=[^>]*\bclassName="docs-api-card")(?=[^>]*\bhref="\/docs\/capabilities")[^>]*>/
    );
    expect(onboardingSource).toMatch(
      /<a\b(?=[^>]*\bclassName="docs-api-card")(?=[^>]*\bhref="\/examples")[^>]*>/
    );
    expect(onboardingSource).toMatch(
      /<a\b(?=[^>]*\bclassName="docs-api-card")(?=[^>]*\bhref="\/docs\/api-guide")[^>]*>/
    );
    expect(onboardingSource).toMatch(
      /<a\b(?=[^>]*\bclassName="docs-api-card")(?=[^>]*\bhref="\/docs\/api-reference")[^>]*>/
    );
    expect(documentationOverview).not.toMatch(/\b(?:Three\.js|Babylon\.js)\b/i);
  });

  test('validates runnable LLM setup against Installing while keeping onboarding readable', () => {
    const extractionCheckerSource = readFileSync(EXTRACTION_CHECKER_PATH, 'utf8');

    expect(extractionCheckerSource).toContain(
      "const installingPath = requireFile('docs/developer-guide/installing.md')"
    );
    expect(extractionCheckerSource).toContain(
      "const installing = readFileSync(installingPath, 'utf8')"
    );
    expect(extractionCheckerSource).toContain('if (!installing.includes(expectedText))');
    expect(extractionCheckerSource).toContain("if (installing.includes('<DeveloperDocsTabs'))");
    expect(extractionCheckerSource).not.toContain('if (!gettingStarted.includes(expectedText))');
    expect(extractionCheckerSource).toContain('gettingStarted.trim().length');
    expect(extractionCheckerSource).toContain('unprocessed MDX components');
  });

  test('keeps discovery and local installation as separate documentation journeys', () => {
    const tutorialOverview = readFileSync(
      path.join(process.cwd(), 'docs/tutorials/README.mdx'),
      'utf8'
    );
    const helloTriangle = readFileSync(
      path.join(process.cwd(), 'docs/tutorials/hello-triangle.mdx'),
      'utf8'
    );

    for (const documentationSource of [tutorialOverview, helloTriangle]) {
      expect(documentationSource).toContain('/docs/getting-started');
      expect(documentationSource).toContain('/docs/developer-guide/installing');
    }
  });
});
