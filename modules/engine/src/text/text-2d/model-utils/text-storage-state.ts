// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {type Buffer} from '@luma.gl/core/api';
import {DynamicBuffer, DynamicTexture} from '@luma.gl/core/dynamic';
import type {FontAtlasRenderSettings} from '../../fonts/atlas/font-atlas';
import type {GpuExpandedTextStream, GpuTextDictionaryCompressedStream} from './gpu-text-types';

export type TextStorageBuffer = Buffer | DynamicBuffer;

type TextStorageOwnedResource = {
  destroy: () => void;
};

/** Per-source-batch row bindings retained by prepared storage text state. */
export type TextStorageBatchState = {
  /** Global source text row index assigned to local row zero. */
  batchRowIndexBase: number;
  /** Global row-storage index assigned to local row zero. */
  rowStorageIndexBase: number;
  /** Source text rows included in this storage batch. */
  rowCount: number;
  /** Glyph instances generated from this storage batch. */
  glyphCount: number;
  /** Read-only storage buffer for label origins. */
  rowPositionsBuffer: TextStorageBuffer;
  /** Read-only storage buffer for packed RGBA8 row colors. */
  rowColorsBuffer: TextStorageBuffer;
  /** Read-only storage buffer for per-row angles. */
  rowAnglesBuffer: TextStorageBuffer;
  /** Read-only storage buffer for per-row text sizes. */
  rowSizesBuffer: TextStorageBuffer;
  /** Read-only storage buffer for per-row pixel offsets. */
  rowPixelOffsetsBuffer: TextStorageBuffer;
  /** Read-only storage buffer for packed per-row text anchor enums. */
  rowTextAnchorsBuffer: TextStorageBuffer;
  /** Read-only storage buffer for packed per-row alignment baseline enums. */
  rowAlignmentBaselinesBuffer: TextStorageBuffer;
  /** Read-only storage buffer for packed per-row clip rectangles. */
  rowClipRectsBuffer: Buffer;
  /** Optional read-only storage buffer for cumulative row glyph starts. */
  rowGlyphStartsBuffer?: Buffer;
  /** Uniform buffer selecting row style binding usage and constant fallbacks. */
  styleConfigBuffer: DynamicBuffer;
};

/** Generated storage text render-batch state. */
export type TextStorageRenderBatchState = {
  /** Source storage batch whose row bindings feed this generated render batch. */
  rowBindingBatchIndex: number;
  /** First source text row included in this generated render batch. */
  rowStart: number;
  /** Source text row after the last row included in this generated render batch. */
  rowEnd: number;
  /** Global glyph index assigned to local glyph zero. */
  glyphIndexBase: number;
  /** Glyph instances drawn by this render batch. */
  glyphCount: number;
  /** Generated compact glyph vertex buffer. */
  compactGlyphVertexData: Buffer;
  /** Uniform buffer scoping row/glyph lookup to this render batch. */
  storageRenderConfigBuffer: DynamicBuffer;
};

/** Reusable WebGPU storage text expansion and row-binding state. */
export type TextStorageState = {
  /** Optional atlas texture owned by this storage state. */
  atlasTexture?: DynamicTexture;
  /** Optional character set accumulated while laying out glyphs. */
  characterSet?: Set<string>;
  /** Optional compact glyph stream retained for CPU-expanded storage mode. */
  glyphStream?: GpuExpandedTextStream;
  /** Glyph instances across all preserved render batches. */
  glyphCount: number;
  /** CPU time spent building generated glyph attributes. */
  glyphAttributeBuildTimeMs: number;
  /** Bytes occupied by generated glyph attributes and render control buffers. */
  glyphAttributeByteLength: number;
  /** CPU time spent building compact glyph stream inputs. */
  compactStreamBuildTimeMs: number;
  /** Bytes occupied by compact glyph stream inputs. */
  compactStreamByteLength: number;
  /** Bytes occupied by generated compact glyph vertex buffers. */
  generatedRenderBufferByteLength: number;
  /** Bytes occupied by row glyph starts and per-render-batch config buffers. */
  renderControlByteLength: number;
  /** Bytes occupied by retained row style/default binding resources. */
  rowStorageByteLength: number;
  /** Bytes occupied by retained glyph frame/lookup definition resources. */
  glyphDefinitionStorageByteLength: number;
  /** Bytes occupied by transient compute input buffers released after expansion. */
  transientComputeInputByteLength: number;
  /** Whether generated glyph records include a per-glyph source-row index attribute. */
  hasGlyphRowIndices?: boolean;
  /** Raster font render settings retained for built-in fragment shader uniforms. */
  fontRenderSettings: FontAtlasRenderSettings;
  /** Read-only storage buffer for glyph atlas frames. */
  glyphFramesBuffer: Buffer;
  /** Per-source-batch row bindings. */
  batches: TextStorageBatchState[];
  /** Generated render batches preserved for device buffer-size limits. */
  renderBatches: TextStorageRenderBatchState[];
  /** Row/default binding resources owned by this storage state. */
  ownedRowBindingResources: TextStorageOwnedResource[];
  /** Glyph definition and render-control resources owned by this storage state. */
  ownedGlyphResources: TextStorageOwnedResource[];
  /** Releases owned atlas, row, glyph, and generated render resources. */
  destroy: () => void;
};

/** Per-source-batch dictionary glyph storage retained by compressed dictionary text state. */
export type TextDictionaryBatchState = TextStorageBatchState & {
  /** Per row `(dictionary index, row glyph start)` records plus one terminal sentinel. */
  rowDictionaryRecordsBuffer: Buffer;
  /** Per dictionary value half-open ranges into `dictionaryGlyphRecordsBuffer`. */
  dictionaryGlyphRangesBuffer: Buffer;
  /** Shared per-glyph layout records for unique dictionary values in this source batch. */
  dictionaryGlyphRecordsBuffer: Buffer;
  /** Glyph atlas frames referenced by the shared dictionary glyph records. */
  glyphFramesBuffer: Buffer;
  /** Shared dictionary glyph records in this batch. */
  dictionaryGlyphCount: number;
  /** Normalized dictionary values in this batch. */
  dictionaryValueCount: number;
};

/** Generated compressed dictionary text render-batch state. */
export type TextDictionaryRenderBatchState = {
  /** Source storage batch whose row bindings feed this generated render batch. */
  rowBindingBatchIndex: number;
  /** First source text row included in this generated render batch. */
  rowStart: number;
  /** Source text row after the last row included in this generated render batch. */
  rowEnd: number;
  /** Global visible-glyph base for this draw batch; added to `instance_index` in WGSL. */
  glyphIndexBase: number;
  /** Glyph instances drawn by this render batch. */
  glyphCount: number;
  /** Tiny uniform that scopes row lookup to this render batch. */
  dictionaryRenderConfigBuffer: DynamicBuffer;
};

/** Reusable WebGPU compressed dictionary text storage and row-binding state. */
export type TextDictionaryState = Omit<
  TextStorageState,
  | 'glyphStream'
  | 'batches'
  | 'renderBatches'
  | 'ownedGlyphResources'
  | 'glyphFramesBuffer'
  | 'rowGlyphStartsBuffer'
  | 'storageRenderConfigBuffer'
  | 'compactGlyphVertexData'
  | 'renderControlByteLength'
> & {
  /** Optional compressed dictionary glyph stream retained for diagnostics. */
  glyphStream?: GpuTextDictionaryCompressedStream;
  /** Shared glyph records across unique dictionary values. */
  dictionaryGlyphCount: number;
  /** Normalized dictionary values retained across data chunks. */
  dictionaryValueCount: number;
  /** Per-source-batch row and dictionary glyph bindings. */
  batches: TextDictionaryBatchState[];
  /** Generated render batches preserved for device buffer-size limits. */
  renderBatches: TextDictionaryRenderBatchState[];
  /** Dictionary glyph and render-control resources owned by this dictionary storage state. */
  ownedDictionaryResources: TextStorageOwnedResource[];
};

export function getFirstTextStorageBatch(
  storageState: Pick<TextStorageState, 'batches'>
): TextStorageBatchState {
  const firstBatch = storageState.batches[0];
  if (!firstBatch) {
    throw new Error('TextStorageState requires at least one row-binding batch');
  }
  return firstBatch;
}

export function getFirstTextStorageRenderBatch(
  storageState: Pick<TextStorageState, 'renderBatches'>
): TextStorageRenderBatchState {
  const firstRenderBatch = storageState.renderBatches[0];
  if (!firstRenderBatch) {
    throw new Error('TextStorageState requires at least one render batch');
  }
  return firstRenderBatch;
}

export function getTextStorageRowGlyphStartsBuffer(batch: TextStorageBatchState): Buffer {
  if (!batch.rowGlyphStartsBuffer) {
    throw new Error('TextStorageState batch is missing row glyph starts');
  }
  return batch.rowGlyphStartsBuffer;
}

export function getFirstTextDictionaryBatch(
  storageState: Pick<TextDictionaryState, 'batches'>
): TextDictionaryBatchState {
  const firstBatch = storageState.batches[0];
  if (!firstBatch) {
    throw new Error('TextDictionaryState requires at least one row-binding batch');
  }
  return firstBatch;
}

export function getFirstTextDictionaryRenderBatch(
  storageState: Pick<TextDictionaryState, 'renderBatches'>
): TextDictionaryRenderBatchState {
  const firstRenderBatch = storageState.renderBatches[0];
  if (!firstRenderBatch) {
    throw new Error('TextDictionaryState requires at least one render batch');
  }
  return firstRenderBatch;
}
