// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Synchronous disposal key, with a private fallback for runtimes without Symbol.dispose. */
export const DISPOSE_SYMBOL: typeof Symbol.dispose =
  Symbol.dispose ?? (Symbol() as typeof Symbol.dispose);
/** Asynchronous disposal key, with a private fallback for runtimes without Symbol.asyncDispose. */
export const ASYNC_DISPOSE_SYMBOL: typeof Symbol.asyncDispose =
  Symbol.asyncDispose ?? (Symbol() as typeof Symbol.asyncDispose);
