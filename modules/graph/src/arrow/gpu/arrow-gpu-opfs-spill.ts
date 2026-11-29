// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {tableFromIPC, tableToIPC} from 'apache-arrow';
import type {ArrowGPUPayloadSpill} from './arrow-gpu-payload-sort';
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
      /** Committed index file used by all later page reads. */
      const handle = await writeSpillFile(directory, name, indices.slice().buffer);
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

/** Creates an Origin Private File System store for Arrow IPC payload pages. */
export function makeArrowGPUPayloadOPFSSpill(
  directory: FileSystemDirectoryHandle
): ArrowGPUPayloadSpill {
  return {
    async write(table) {
      /** Unique Arrow IPC path for concurrent queries sharing a directory. */
      const name = `luma-arrow-payload-${crypto.randomUUID()}.arrow`;
      /** One bounded Arrow IPC stream, including dictionaries. */
      const bytes = tableToIPC(table);
      /** Committed Arrow IPC file owned by the returned spill page. */
      const handle = await writeSpillFile(directory, name, bytes.slice().buffer);
      return {
        async read() {
          return tableFromIPC(await (await handle.getFile()).arrayBuffer());
        },
        async destroy() {
          await directory.removeEntry(name);
        }
      };
    }
  };
}

/** Commits the file atomically and removes any unfinished entry on failure. */
async function writeSpillFile(
  directory: FileSystemDirectoryHandle,
  name: string,
  bytes: ArrayBuffer
): Promise<FileSystemFileHandle> {
  /** Creates the temporary file before opening the writer. */
  const handle = await directory.getFileHandle(name, {create: true});
  try {
    /** Publishes data on close and aborts incomplete writes. */
    const writable = await handle.createWritable();
    try {
      await writable.write(bytes);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => undefined);
      throw error;
    }
    return handle;
  } catch (error) {
    await directory.removeEntry(name).catch(() => undefined);
    throw error;
  }
}
