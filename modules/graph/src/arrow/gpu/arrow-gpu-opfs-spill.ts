// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ArrowGPUIndexSpill} from './arrow-gpu-external';

/**
 * Creates a file-backed GPU analytics spill store in an Origin Private File System directory.
 * Each run uses a unique file and is deleted on completion, failure, or iterator cancellation.
 */
export function makeArrowGPUOPFSSpill(directory: FileSystemDirectoryHandle): ArrowGPUIndexSpill {
  return {
    async write(indices) {
      /** Unique name allows independent sorts and joins to share the same directory. */
      const name = `luma-arrow-spill-${crypto.randomUUID()}.u32`;
      /** The spill file can be reopened for arbitrary pageable reads. */
      const handle = await directory.getFileHandle(name, {create: true});
      try {
        /** Commit the file before publishing the run handle. */
        const writable = await handle.createWritable();
        try {
          await writable.write(indices.slice().buffer);
          await writable.close();
        } catch (error) {
          await writable.abort().catch(() => undefined);
          throw error;
        }
      } catch (error) {
        await directory.removeEntry(name).catch(() => undefined);
        throw error;
      }
      return {
        async read(offset, length) {
          /** File slices read the exact requested uint32 page. */
          const file = await handle.getFile();
          /** Returned bytes are independent of the backing file. */
          const page = await file.slice(offset * 4, (offset + length) * 4).arrayBuffer();
          return new Uint32Array(page);
        },
        async destroy() {
          await directory.removeEntry(name);
        }
      };
    }
  };
}
