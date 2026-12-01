// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GPUGraphCompilation} from './gpu-graph-compiler';

/** Compact counts and backend decisions for inspecting a lowered graph. */
export type GPUGraphCompilationSummary = {
  /** Identifier of the semantic graph being inspected. */
  programId: string;
  /** Count of semantic operations including nested steps. */
  semanticOperationCount: number;
  /** Count of concrete command-graph nodes emitted by lowering. */
  loweredNodeCount: number;
  /** Count of recorded backend implementation choices. */
  loweringDecisionCount: number;
  /** Number of scalar declarations in the source program. */
  scalarCount: number;
  /** Number of vector declarations in the source program. */
  vectorCount: number;
  /** Number of logical vectors that refer to externally supplied storage. */
  externalVectorCount: number;
  /** Number of CPU readbacks accounted for by the lowering summary. */
  cpuReadbackCount: number;
  /** Backend that produced the graph. */
  backend: string;
  /** Human-readable lowering choices with their operation IDs and reasons. */
  decisions: readonly string[];
};

/** Compact semantic/backend summary suitable for examples, diagnostics and future inspector UI. */
export function inspectGPUGraphCompilation(
  compilation: GPUGraphCompilation
): GPUGraphCompilationSummary {
  const decisions = compilation.lowering.decisions.map(
    decision => `${decision.operationId}: ${decision.lowering} — ${decision.reason}`
  );
  return Object.freeze({
    programId: compilation.program.id,
    semanticOperationCount: countOperations(compilation.program.operationTree),
    loweredNodeCount: compilation.lowering.nodes.length,
    loweringDecisionCount: compilation.lowering.decisions.length,
    scalarCount: compilation.program.scalars.length,
    vectorCount: compilation.program.vectors.length,
    externalVectorCount: compilation.program.vectors.filter(vector => vector.external).length,
    cpuReadbackCount: 0,
    backend: 'webgpu',
    decisions: Object.freeze(decisions)
  });
}

function countOperations(trees: readonly {children?: readonly any[]}[]): number {
  return trees.reduce((count, tree) => count + 1 + countOperations(tree.children ?? []), 0);
}
