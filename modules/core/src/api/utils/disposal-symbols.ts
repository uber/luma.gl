// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// Private keys keep package imports safe when the runtime lacks the well-known symbols.
export const disposeSymbol: typeof Symbol.dispose =
  Symbol.dispose ?? (Symbol() as typeof Symbol.dispose);
export const asyncDisposeSymbol: typeof Symbol.asyncDispose =
  Symbol.asyncDispose ?? (Symbol() as typeof Symbol.asyncDispose);
