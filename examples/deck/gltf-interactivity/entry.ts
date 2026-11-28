// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

/** Select a mode within the existing standalone example. */
const georeferencing = new URLSearchParams(location.search).get('mode') === 'georeferencing';
/** Switch back to the other mode without retaining its Deck resources. */
const modeLink = document.querySelector<HTMLAnchorElement>('#mode-link')!;
modeLink.href = georeferencing ? './' : '?mode=georeferencing';
modeLink.textContent = georeferencing ? 'Interactivity' : 'Georeferencing';

if (georeferencing) {
  void import('./georeferencing');
} else {
  void import('./main');
}
