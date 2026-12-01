// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Synchronous disposal key, with a private fallback for runtimes without Symbol.dispose. */
export const DISPOSE_SYMBOL: typeof Symbol.dispose =
  Symbol.dispose ?? (Symbol() as typeof Symbol.dispose);
