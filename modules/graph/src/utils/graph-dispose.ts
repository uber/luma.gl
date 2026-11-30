// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

// Keep graph imports usable when the runtime lacks explicit resource management.
// Applications using a polyfill must load it before importing the graph package.
export const graphDispose: typeof Symbol.dispose = Symbol.dispose ?? Symbol.for('Symbol.dispose');
