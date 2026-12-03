// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import * as experimentalRoot from '@luma.gl/graph/gpu-simulation';
import * as simpleGraphRoot from '@luma.gl/graph/gpu-simple-graph';
import * as executionGraph from '@luma.gl/graph/gpu-graph';
import * as gpuCore from '../../modules/graph/src/gpu-core';
import * as gpuData from '@luma.gl/graph/gpu-data';
import * as gpuCrossfilter from '@luma.gl/graph/gpu-crossfilter';
import * as gpuDataframe from '@luma.gl/graph/gpu-dataframe';
import * as gpuSQL from '@luma.gl/graph/gpu-sql';
import * as gpuGraphModule from '@luma.gl/graph/gpu-graph-algorithms';
import * as gpuVectorSearch from '@luma.gl/graph/gpu-vector-search';
import * as gpuProject from '@luma.gl/graph/gpu-project';
import * as gpuRaster from '@luma.gl/graph/gpu-raster';
import * as models from '@luma.gl/engine/models';
import * as gpuModels from '@luma.gl/graph/gpu-models';
import * as gpuTrace from '@luma.gl/graph/gpu-trace';
import {describe, expect, test} from 'vitest';

const DATA_MODULES = ['gpu-data'] as const;
const EXPERIMENTAL_MODULES = ['models', 'simulation'] as const;
const GRAPH_MODULES = [
  'gpu-primitives',
  'gpu-graph',
  'gpu-graph-algorithms',
  'gpu-parse',
  'gpu-physics',
  'gpu-vector-search',
  'gpu-timeseries',
  'gpu-geometry',
  'gpu-pointcloud',
  'gpu-dggs',
  'gpu-h3',
  'gpu-a5',
  'gpu-dataframe',
  'gpu-sql',
  'gpu-crossfilter',
  'gpu-project',
  'gpu-raster',
  'gpu-trace',
  'gpu-geospatial',
  'gpu-volume',
  'gpu-simulation',
  'gpu-effects'
] as const;
const UNPUBLISHED_WORKING_NAMES = [
  'lugraph',
  'luraster',
  'luproj',
  'ludf',
  'luvs',
  'luxfilter',
  'lutrace'
] as const;

describe('experimental GPU module naming', () => {
  test('exports canonical GPU SQL names without Lu compatibility aliases', () => {
    expect(gpuSQL.GPUSQLContext.name).toBe('GPUSQLContext');
    expect(gpuSQL.GPUSQLQuery.name).toBe('GPUSQLQuery');
    expect(Object.keys(gpuSQL).filter(name => /^Lu/.test(name))).toEqual([]);
    expect(Object.keys(gpuDataframe).filter(name => /^Lu/.test(name))).toEqual([]);
  });
  test('distinguishes semantic graphs, command graphs, and graph analytics', () => {
    expect(executionGraph.GPUGraph).toBe(gpuCore.GPUGraph);
    expect(gpuCore.GPUGraph).not.toBe(gpuCore.GPUCommandGraph);
    expect(gpuCore.GPUCommandGraph.name).toBe('GPUCommandGraph');
    expect(gpuGraphModule.GPUGraphAlgorithmsData.name).toBe('GPUGraphAlgorithmsData');
    expect(executionGraph.GPUCommandGraph).toBe(gpuCore.GPUCommandGraph);
    expect(gpuCore.GPUCommandGraph).not.toBe(gpuGraphModule.GPUGraphAlgorithmsData);
  });

  test('publishes only the canonical package subpaths', () => {
    expect(existsSync(path.join(process.cwd(), 'modules/experimental/package.json'))).toBe(false);
    expect(existsSync(path.join(process.cwd(), 'modules/gpgpu'))).toBe(false);

    const graphPackage = JSON.parse(
      readFileSync(path.join(process.cwd(), 'modules/graph/package.json'), 'utf8')
    ) as {exports: Record<string, unknown>};
    for (const moduleName of GRAPH_MODULES) {
      expect(graphPackage.exports[`./${moduleName}`], moduleName).toBeDefined();
    }
    for (const moduleName of DATA_MODULES) {
      expect(graphPackage.exports[`./${moduleName}`], moduleName).toBeDefined();
    }
    expect(graphPackage.exports['./gpu-graph-algorithms/benchmarks']).toBeDefined();
    for (const moduleName of EXPERIMENTAL_MODULES) {
      expect(graphPackage.exports[`./gpu-${moduleName}`], moduleName).toBeDefined();
    }
    for (const moduleName of UNPUBLISHED_WORKING_NAMES) {
      expect(graphPackage.exports[`./${moduleName}`]).toBeUndefined();
    }
  });

  test('uses canonical source directories without compatibility copies', () => {
    for (const moduleName of DATA_MODULES) {
      expect(
        existsSync(path.join(process.cwd(), 'modules/graph/src', moduleName)),
        moduleName
      ).toBe(true);
    }
    for (const moduleName of EXPERIMENTAL_MODULES) {
      expect(
        existsSync(path.join(process.cwd(), 'modules/graph/src/experimental', moduleName)),
        moduleName
      ).toBe(true);
    }
    for (const moduleName of GRAPH_MODULES) {
      expect(
        existsSync(path.join(process.cwd(), 'modules/graph/src', moduleName)),
        moduleName
      ).toBe(true);
    }
    expect(existsSync(path.join(process.cwd(), 'modules/experimental/src/gpu-core'))).toBe(false);
    expect(existsSync(path.join(process.cwd(), 'modules/experimental/src/gpu-graph'))).toBe(false);
    expect(existsSync(path.join(process.cwd(), 'modules/tables'))).toBe(false);
    for (const moduleName of UNPUBLISHED_WORKING_NAMES) {
      expect(
        existsSync(path.join(process.cwd(), 'modules/experimental/src', moduleName)),
        moduleName
      ).toBe(false);
    }
  });

  test('resolves new package subpaths and rejects removed package paths', () => {
    for (const packagePath of [
      '@luma.gl/graph/gpu-data',
      '@luma.gl/graph/gpu-primitives',
      '@luma.gl/graph/gpu-graph-algorithms',
      '@luma.gl/graph/gpu-physics',
      '@luma.gl/graph/gpu-graph-algorithms/benchmarks',
      '@luma.gl/graph/gpu-vector-search',
      '@luma.gl/graph/gpu-models',
      '@luma.gl/graph/gpu-simulation'
    ]) {
      expect(() => import.meta.resolve(packagePath), packagePath).not.toThrow();
    }
    for (const packagePath of [
      '@luma.gl/tables',
      '@luma.gl/experimental/gpu-tables',
      '@luma.gl/experimental/gpu-core',
      '@luma.gl/experimental/gpu-graph',
      '@luma.gl/experimental/gpu-graph/benchmarks'
    ]) {
      expect(() => import.meta.resolve(packagePath), packagePath).toThrow();
    }
  });

  test('exports the canonical public entry points', () => {
    expect(gpuData.GPUData).toBeTypeOf('function');
    expect(gpuData.GPUDataView).toBeTypeOf('function');
    expect(gpuData.GPUVector).toBeTypeOf('function');
    expect(gpuData.getDataTypeByteLength).toBeTypeOf('function');
    expect(gpuCore.GPUCommandGraph).toBeTypeOf('function');
    expect(gpuGraphModule.GPUGraphAlgorithmsData).toBeTypeOf('function');
    expect(gpuVectorSearch.GPUSimilaritySearch).toBeTypeOf('function');
    expect(gpuData.GPURecordBatch).toBeTypeOf('function');
    expect(gpuData.GPUTable).toBeTypeOf('function');
    expect(models.PathStorageModel).toBeTypeOf('function');
    expect(models.PolygonStorageModel).toBeTypeOf('function');
    expect(gpuModels.createGpuPathRangeState).toBeTypeOf('function');
    expect(gpuRaster.GPURaster).toBeTypeOf('function');
    expect(gpuProject.GPUProjection).toBeTypeOf('function');
    expect(gpuDataframe.GPUDataFrame).toBeTypeOf('function');
    expect(gpuCrossfilter.GPUCrossfilter).toBeTypeOf('function');
    expect(gpuTrace.GPUTraceScene).toBeTypeOf('function');

    for (const exportName of ['GPUData', 'GPUCommandGraph', 'GPUGraphAlgorithmsData']) {
      expect(exportName in simpleGraphRoot, exportName).toBe(false);
    }
    for (const exportName of ['GPURecordBatch', 'GPUTable', 'PathStorageModel']) {
      expect(exportName in experimentalRoot, exportName).toBe(false);
    }

    for (const moduleExports of [gpuGraphModule, gpuVectorSearch, gpuDataframe, gpuCrossfilter]) {
      expect(Object.keys(moduleExports).some(exportName => /^Lu|^Lux/u.test(exportName))).toBe(
        false
      );
    }
  });

  test('lists direct package imports and documents nested imports on the parent page', () => {
    type DocumentationCategory = {
      label: string;
      items: Array<string | DocumentationCategory>;
      id?: string;
      link?: {id: string};
    };
    const documentation = JSON.parse(
      readFileSync(path.join(process.cwd(), 'docs/table-of-contents.json'), 'utf8')
    ) as DocumentationCategory[];
    for (const moduleName of ['core', 'graph', 'engine', 'shaders', 'anari', 'slang', 'three']) {
      const packageName = `@luma.gl/${moduleName}`;
      const packageSection = documentation.find(
        category => category.label.replace(/ 🧪$/, '') === packageName
      );
      expect(packageSection, packageName).toBeDefined();
      const manifest = JSON.parse(
        readFileSync(path.join(process.cwd(), 'modules', moduleName, 'package.json'), 'utf8')
      ) as {exports: Record<string, unknown>};
      const importsWithoutSidebarEntries = new Set([
        '@luma.gl/engine/models',
        '@luma.gl/engine/text-fonts',
        '@luma.gl/core/test-utils-legacy',
        '@luma.gl/core/webgl-constants',
        '@luma.gl/core/webgl-debug',
        '@luma.gl/core/wgsl',
        '@luma.gl/core/wgsl-binding-scan',
        '@luma.gl/graph/experimental-simulation',
        '@luma.gl/graph/gpu-simple-graph-webgpu'
      ]);
      const sections =
        moduleName === 'graph'
          ? packageSection?.items.flatMap(group =>
              typeof group !== 'string' && group.label === 'GPU Graph Modules'
                ? group.items
                : [group]
            )
          : packageSection?.items;
      if (moduleName === 'graph') {
        expect(
          packageSection?.items.map(group => (typeof group === 'string' ? group : group.label))
        ).toEqual([
          'Guide',
          '/gpu-data',
          '/gpu-graph',
          '/gpu-simple-graph',
          '/arrow',
          'GPU Graph Modules'
        ]);
      }
      for (const subpath of Object.keys(manifest.exports).filter(key => key.startsWith('./'))) {
        const [parent, nested] = subpath.slice(2).split('/');
        const section = sections?.find(
          (item): item is DocumentationCategory =>
            typeof item !== 'string' && item.label.replace(/ 🧪$/, '') === '/' + parent
        );
        if (moduleName === 'shaders' && ['./glsl', './wgsl', './types'].includes(subpath)) {
          const overview = readFileSync('docs/api-reference/shaders/README.md', 'utf8');
          expect(overview).toContain(packageName + subpath.slice(1));
          expect(section, subpath).toBeUndefined();
          continue;
        }
        if (importsWithoutSidebarEntries.has(packageName + subpath.slice(1))) {
          expect(section, subpath).toBeUndefined();
          continue;
        }
        expect(section, subpath).toBeDefined();
        if (nested) {
          const page = path.join('docs', String(section?.id || section?.link?.id));
          const source = readFileSync(
            existsSync(page + '.md') ? page + '.md' : page + '.mdx',
            'utf8'
          );
          expect(source).toContain(packageName + subpath.slice(1));
          expect(
            section?.items?.some(
              item => typeof item !== 'string' && item.label?.endsWith('/' + nested)
            )
          ).toBeFalsy();
        }
      }
    }
  });

  test('publishes only canonical documentation routes', () => {
    for (const directory of [
      'gpu-vector-search',
      'gpu-primitives',
      'gpu-graph-algorithms',
      'gpu-raster',
      'gpu-project',
      'gpu-dataframe',
      'gpu-crossfilter',
      'gpu-trace'
    ]) {
      expect(
        existsSync(path.join('docs/api-reference/graph', directory, 'README.md')),
        directory
      ).toBe(true);
    }
    for (const moduleName of UNPUBLISHED_WORKING_NAMES) {
      expect(existsSync(path.join('docs/api-reference/graph', `${moduleName}.md`))).toBe(false);
      expect(existsSync(path.join('docs/api-reference/graph', moduleName))).toBe(false);
    }
  });
});
