// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {AnimationBinding} from './animation-track';
import type {GroupNode} from '../scenegraph/group-node';
import {setMorphWeights} from '../scenegraph/controllers/morph-controller';

export type NodePoseProperty = 'translation' | 'rotation' | 'scale' | 'weights';

export type NodeAnimationProperty = NodePoseProperty | 'visibility' | 'selectable' | 'hoverable';

/** Bind a property once to a node reference; playback does not resolve asset IDs. */
export function makeNodeAnimationBinding(
  node: GroupNode,
  property: NodeAnimationProperty,
  options: {id?: string; onVisibilityChange?: () => void} = {}
): AnimationBinding {
  return {
    id: options.id,
    ...(property === 'translation' ||
    property === 'rotation' ||
    property === 'scale' ||
    property === 'weights'
      ? {poseTarget: {node, property}}
      : {}),
    getValue: () => {
      switch (property) {
        case 'translation':
          return Array.from(node.position);
        case 'rotation':
          return Array.from(node.rotation);
        case 'scale':
          return Array.from(node.scale);
        case 'weights':
          return Array.from((node.userData['morphWeights'] as readonly number[] | undefined) ?? []);
        case 'visibility':
          return [node.display ? 1 : 0];
        case 'selectable':
          return [node.selectable ? 1 : 0];
        case 'hoverable':
          return [node.hoverable ? 1 : 0];
      }
    },
    setValue: value => {
      switch (property) {
        case 'translation':
          node.setPosition(value).updateMatrix();
          break;
        case 'rotation':
          node.setRotation(value).updateMatrix();
          break;
        case 'scale':
          node.setScale(value).updateMatrix();
          break;
        case 'weights':
          setMorphWeights(node, value);
          break;
        case 'selectable':
          node.setProps({selectable: value[0] !== 0});
          break;
        case 'hoverable':
          node.setProps({hoverable: value[0] !== 0});
          break;
        case 'visibility':
          node.setProps({display: value[0] !== 0});
          options.onVisibilityChange?.();
          break;
      }
    }
  };
}
