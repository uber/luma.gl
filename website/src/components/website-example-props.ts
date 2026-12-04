// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type React from 'react';
import type {ExampleDisplayProps} from '../react-luma';

export type WebsiteExampleProps = React.PropsWithChildren<
  ExampleDisplayProps & {
    panel?: boolean;
    showHeader?: boolean;
    showStats?: boolean;
    templateInfoPlacement?: 'header' | 'page';
  }
>;
