// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import React, {useSyncExternalStore} from 'react';
import {useLocation} from '@docusaurus/router';
import OriginalSidebar from '@theme-original/DocRoot/Layout/Sidebar';
import DesktopSidebarContent from '@theme/DocSidebar/Desktop/Content';
import type {Props} from '@theme/DocRoot/Layout/Sidebar';

// Wide touch viewports have space for two columns even below the theme's desktop breakpoint.
const compactSidebarQuery =
  '(min-width: 680px) and (max-width: 996px) and (pointer: coarse) and (orientation: landscape), ' +
  '(min-width: 680px) and (max-width: 996px) and (horizontal-viewport-segments: 2)';

function subscribeToLayout(onChange: () => void): () => void {
  const media = window.matchMedia(compactSidebarQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export default function Sidebar(props: Props): React.JSX.Element {
  const {pathname} = useLocation();
  const persistent = useSyncExternalStore(subscribeToLayout, () => window.matchMedia(compactSidebarQuery).matches, () => false);
  if (!persistent) return <OriginalSidebar {...props} />;
  return (
    <aside className="theme-doc-sidebar-container luma-landscape-sidebar">
      <DesktopSidebarContent sidebar={props.sidebar} path={pathname} />
    </aside>
  );
}
