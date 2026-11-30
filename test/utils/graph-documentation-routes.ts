// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {readFileSync, readdirSync} from 'node:fs';
import {join, relative} from 'node:path';

const docsDirectory = join(process.cwd(), 'docs');
const graphDirectory = join(docsDirectory, 'api-reference/graph');

export const graphDocumentsByRoute = new Map<string, string>();
for (const entry of readdirSync(graphDirectory, {recursive: true, withFileTypes: true})) {
  if (!entry.isFile() || !/\.mdx?$/.test(entry.name)) continue;
  const filename = join(entry.parentPath, entry.name);
  const slug = readFileSync(filename, 'utf8').match(/^slug: \/(\S+)$/m)?.[1];
  const route =
    slug ||
    relative(docsDirectory, filename)
      .replace(/\.mdx?$/, '')
      .replace(/\/README$/, '');
  graphDocumentsByRoute.set(route, filename);
}
