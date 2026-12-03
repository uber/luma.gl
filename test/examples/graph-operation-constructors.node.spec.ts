// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {expect, test} from 'vitest';

/** Locate the configuration hook for each deprecated graph constructor. */
function getDeprecatedConstructors(files: string[]): Map<string, string> {
  const constructors = new Map<string, string>();
  for (const file of files.filter(
    path => path.startsWith('modules/graph/src/gpu-core/') && path.endsWith('.ts')
  )) {
    const source = readFileSync(file, 'utf8');
    if (!source.includes('@deprecated')) continue;
    const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    for (const statement of parsed.statements) {
      if (!ts.isClassDeclaration(statement) || !statement.name) continue;
      if (
        [statement, ...statement.members.filter(ts.isConstructorDeclaration)].some(node =>
          ts.getJSDocDeprecatedTag(node)
        )
      ) {
        constructors.set(statement.name.text, file);
      }
    }
  }
  // The semantic composite is allocated when the graph captures a scope.
  constructors.set('GPUCompositeOperation', 'modules/graph/src/gpu-core/gpu-graph-scope.ts');
  return constructors;
}

/** Report constructor expressions, including named import aliases and namespace accesses. */
function checkSource(
  file: string,
  source: string,
  constructors: Map<string, string>,
  firstLine: number
): string[] {
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    /[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const names = new Map([...constructors.keys()].map(name => [name, name]));
  for (const statement of parsed.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const imports = statement.importClause?.namedBindings;
    if (!imports || !ts.isNamedImports(imports)) continue;
    for (const specifier of imports.elements) {
      const original = (specifier.propertyName ?? specifier.name).text;
      if (constructors.has(original)) names.set(specifier.name.text, original);
    }
  }
  const violations: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isNewExpression(node)) {
      const target = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.name
        : node.expression;
      const name = names.get(target.getText(parsed));
      const method = ts.findAncestor(node, ts.isMethodDeclaration);
      const inDefinition =
        file === constructors.get(name ?? '') &&
        method?.name.getText(parsed) ===
          (name === 'GPUCompositeOperation'
            ? 'addOperationLike'
            : '[gpuGraphOperationConfiguration]');
      if (name && !inDefinition) {
        violations.push(
          `${file}:${firstLine + parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line} uses new ${name}`
        );
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  return violations;
}

test('first-party graph composition and examples use declarative operations', () => {
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      'modules/*/src/**',
      'examples',
      'docs/api-reference/graph'
    ],
    {encoding: 'utf8'}
  )
    .split('\0')
    .filter(file => /\.(?:[cm]?[jt]sx?|mdx?)$/.test(file));
  const constructors = getDeprecatedConstructors(files);
  expect(constructors.has('GPUCompactionOperation')).toBe(true);
  const candidates = new RegExp([...constructors.keys()].join('|'));
  const violations: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (!candidates.test(source) || !source.includes('new')) continue;
    if (/\.mdx?$/.test(file)) {
      for (const match of source.matchAll(
        /^```(?:ts|tsx|typescript|js|jsx|javascript)\s*\n([\s\S]*?)^```/gm
      )) {
        violations.push(
          ...checkSource(
            file,
            match[1],
            constructors,
            source.slice(0, match.index).split('\n').length + 1
          )
        );
      }
    } else {
      violations.push(...checkSource(file, source, constructors, 1));
    }
  }
  expect(violations).toEqual([]);
});

test('reports direct, renamed and namespace constructors while allowing declarative calls', () => {
  const constructors = new Map([['GPUCopyOperation', 'gpu-transfer-operation.ts']]);
  const example = [
    "import {GPUCopyOperation as LegacyCopy, gpuCopy} from '@luma.gl/graph/gpu-graph';",
    'graph.add(gpuCopy, props);',
    'new GPUCopyOperation(props);',
    'new LegacyCopy(props);',
    'new graphApi.GPUCopyOperation(props);'
  ].join('\n');
  expect(checkSource('example.ts', example, constructors, 1)).toEqual([
    'example.ts:3 uses new GPUCopyOperation',
    'example.ts:4 uses new GPUCopyOperation',
    'example.ts:5 uses new GPUCopyOperation'
  ]);
});

test('migrated graph producers declare their dispatches', () => {
  const sourceRoot = 'modules/graph/src';
  const families = [
    'gpu-graph-algorithms',
    'gpu-parse/parquet',
    'gpu-raster',
    'gpu-trace',
    'gpu-vector-search',
    'gpu-volume'
  ];
  const files = execFileSync(
    'git',
    ['ls-files', '--', ...families.map(family => `${sourceRoot}/${family}`)],
    {
      encoding: 'utf8'
    }
  )
    .trim()
    .split('\n')
    .filter(file => file.endsWith('.ts'));
  const violations: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node): void {
      if (
        (ts.isNewExpression(node) && node.expression.getText(parsed) === 'Kernel') ||
        (ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'addComputePass')
      ) {
        const {line} = parsed.getLineAndCharacterOfPosition(node.getStart(parsed));
        violations.push(`${file}:${line + 1}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(parsed);
  }
  expect(violations).toEqual([]);
});
