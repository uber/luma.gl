// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';

export default defineConfig(({mode}) => ({
  base:
    mode === 'website'
      ? `${(process.env['WEBSITE_BASE_URL'] || '/').replace(/\/?$/, '/')}standalone-examples/three/`
      : './',
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        streamed: fileURLToPath(new URL('./streamed.html', import.meta.url)),
        embed: fileURLToPath(new URL('./embed.html', import.meta.url)),
        'gpu-graph-galaxy': fileURLToPath(new URL('./gpu-graph-galaxy.html', import.meta.url)),
        'domino-course': fileURLToPath(new URL('./domino-course.html', import.meta.url)),
        'host-overlay': fileURLToPath(new URL('./host-overlay.html', import.meta.url))
      }
    }
  },
  resolve: {
    alias: {
      '@luma.gl/graph/gpu-simple-graph-cpu': fileURLToPath(
        new URL('../../../modules/graph/src/gpu-simple-graph/operations/cpu', import.meta.url)
      ),
      '@luma.gl/graph/gpu-simple-graph-webgl': fileURLToPath(
        new URL('../../../modules/graph/src/gpu-simple-graph/operations/webgl', import.meta.url)
      ),
      '@luma.gl/graph/gpu-simple-graph-webgpu': fileURLToPath(
        new URL('../../../modules/graph/src/gpu-simple-graph/operations/webgpu', import.meta.url)
      ),

      '@luma.gl/graph/_internal/arrow': fileURLToPath(
        new URL('../../../modules/graph/src/arrow/internal.ts', import.meta.url)
      ),
      '@luma.gl/graph/_internal': fileURLToPath(
        new URL('../../../modules/graph/src/execution', import.meta.url)
      ),
      '@luma.gl/engine/models': fileURLToPath(
        new URL('../../../modules/engine/src/graph/models', import.meta.url)
      ),
      '@luma.gl/engine/physics': fileURLToPath(
        new URL('../../../modules/engine/src/graph/physics', import.meta.url)
      ),
      '@luma.gl/engine/tables': fileURLToPath(
        new URL('../../../modules/engine/src/graph/tables', import.meta.url)
      ),
      '@luma.gl/engine/text-fonts': fileURLToPath(
        new URL('../../../modules/engine/src/text/fonts', import.meta.url)
      ),
      ...Object.fromEntries(
        ['core', 'effects', 'engine', 'three', 'webgl', 'webgpu', 'shaders', 'graph'].map(name => [
          `@luma.gl/${name}`,
          fileURLToPath(new URL(`../../../modules/${name}/src`, import.meta.url))
        ])
      )
    }
  },
  optimizeDeps: {
    exclude: ['@deck.gl/core', '@deck.gl/layers'],
    // Prebundle the linked entry points together so shared GPU classes retain one identity.
    // Serving these large barrel exports as individual source modules creates a cold-load waterfall.
    include: [
      '@deck.gl/layers > earcut',
      '@deck.gl-community/panels',
      'preact',
      'preact/hooks',
      'react',
      'react-dom/client',
      '@luma.gl/core',
      '@luma.gl/core/webgl',
      '@luma.gl/core/webgpu',
      '@luma.gl/engine/effects',
      '@luma.gl/engine',
      '@luma.gl/graph/gpu-core',
      '@luma.gl/shaders',
      '@luma.gl/three/interop',
      'three/webgpu',
      'three/tsl',
      'three/addons/controls/OrbitControls.js',
      'three/addons/tsl/display/BloomNode.js'
    ],
    noDiscovery: true
  },
  server: {host: '127.0.0.1'}
}));
