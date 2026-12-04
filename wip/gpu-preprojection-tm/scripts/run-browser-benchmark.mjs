// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors
// Spike: bundles src/browser-benchmark.ts, serves it on 127.0.0.1, runs it in headless Chromium
// (the repo's Playwright browser, no download) and writes data/browser.json and
// data/self-test.json. The optional third argument 'unfenced' runs the kernel without the
// error-free-transform fences and writes data/browser-unfenced.json and data/self-test-unfenced.json.
// Usage: node scripts/run-browser-benchmark.mjs [webgpu,webgl2] [repeats] [fenced|unfenced]

import {readFile, writeFile} from 'node:fs/promises';
import http from 'node:http';
import {dirname, extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const backends = (process.argv[2] ?? 'webgpu,webgl2').split(',');
const repeats = Number(process.argv[3] ?? 5);
const fence = process.argv[4] !== 'unfenced';
const suffix = fence ? '' : '-unfenced';

await build({
  entryPoints: [join(root, 'src/browser-benchmark.ts')],
  bundle: true,
  format: 'esm',
  outfile: join(root, 'dist/browser-benchmark.js'),
  logLevel: 'warning'
});

const TYPES = {'.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html'};
const server = http.createServer(async (request, response) => {
  const path = request.url === '/' ? '/index.html' : request.url;
  if (path === '/index.html') {
    response.setHeader('content-type', 'text/html');
    response.end('<!doctype html><script type="module" src="/dist/browser-benchmark.js"></script>');
    return;
  }
  try {
    const body = await readFile(join(root, path.replace(/\.\./g, '')));
    response.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream');
    response.end(body);
  } catch {
    response.statusCode = 404;
    response.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const {port} = server.address();

const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: [
    '--no-sandbox',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-gpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader'
  ]
});
try {
  const page = await browser.newPage();
  page.on('console', message => process.stdout.write(`[page] ${message.text()}\n`));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => typeof globalThis.runBenchmark === 'function');
  const results = await page.evaluate(options => globalThis.runBenchmark(options), {
    repeats,
    backends,
    fence
  });
  results.chromium = browser.version();
  await writeFile(join(root, `data/browser${suffix}.json`), JSON.stringify(results, null, 2));
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  const selfTests = [];
  for (const backend of backends) {
    selfTests.push(
      await page.evaluate(options => globalThis.runSelfTest(options), {backend, fence})
    );
  }
  await writeFile(join(root, `data/self-test${suffix}.json`), JSON.stringify(selfTests, null, 2));
  process.stdout.write(`${JSON.stringify(selfTests, null, 2)}\n`);
} finally {
  await browser.close();
  server.close();
}
