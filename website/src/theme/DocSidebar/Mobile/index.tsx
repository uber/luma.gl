// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) Facebook, Inc. and its affiliates.
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import React, {useLayoutEffect, useRef} from 'react';
import {
  NavbarSecondaryMenuFiller,
  ThemeClassNames,
  type NavbarSecondaryMenuComponent
} from '@docusaurus/theme-common';
import {useNavbarMobileSidebar} from '@docusaurus/theme-common/internal';
import DocSidebarItems from '@theme/DocSidebarItems';
import type {Props} from '@theme/DocSidebar/Mobile';

/** Sizes the mobile drawer to visible labels and keeps it open while readers browse categories. */
const DocumentationMenu: NavbarSecondaryMenuComponent<Props> = ({sidebar, path}) => {
  const mobileSidebar = useNavbarMobileSidebar();
  const menu = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const list = menu.current;
    const drawer = list?.closest<HTMLElement>('.navbar-sidebar');
    if (!list || !drawer) return;
    /** Updates the drawer width to include indentation, label text, padding, and expansion controls. */
    const measure = () => {
      const left = list.getBoundingClientRect().left;
      let width = 0;
      for (const link of list.querySelectorAll<HTMLElement>('.menu__link')) {
        if (!link.getClientRects().length || link.closest('ul[hidden]')) continue;
        const styles = getComputedStyle(link);
        const context = canvas.getContext('2d');
        if (!context) continue;
        context.font = styles.font || `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
        const caret = link.parentElement?.querySelector('button')?.offsetWidth ?? 0;
        width = Math.max(width, link.getBoundingClientRect().left - left +
          context.measureText(link.innerText.trim()).width + parseFloat(styles.paddingLeft) +
          parseFloat(styles.paddingRight) + caret);
      }
      if (width) drawer.style.setProperty('--luma-doc-menu-width', `${Math.ceil(width + 20)}px`);
    };
    const canvas = document.createElement('canvas');
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(list, {subtree: true, childList: true, attributes: true});
    return () => {
      observer.disconnect();
      drawer.style.removeProperty('--luma-doc-menu-width');
    };
  }, [path]);
  return (
    <ul ref={menu} className={`${ThemeClassNames.docs.docSidebarMenu} menu__list`}>
      <DocSidebarItems
        items={sidebar}
        activePath={path}
        level={1}
        onItemClick={item => {
          // A section opens its landing page and exposes the next level of navigation.
          if (item.type === 'link') mobileSidebar.toggle();
        }}
      />
    </ul>
  );
};

/** Places the documentation tree in the mobile navbar’s secondary menu. */
export default function DocSidebarMobile(props: Props) {
  return <NavbarSecondaryMenuFiller component={DocumentationMenu} props={props} />;
}
