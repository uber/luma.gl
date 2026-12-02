// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Resource, assert, type RenderPass} from '@luma.gl/core/api';
import {Matrix4} from '@math.gl/core/matrix';
import {GroupNode} from './group-node';

/** Camera uniforms shared by all placements in a draw. */
export type ScenegraphView = {
  viewProjectionMatrix: Matrix4;
  cameraPosition: [number, number, number];
};

/** Prepared source for repeated placements. Instances borrow the source from its owner. */
export abstract class ScenegraphAsset extends Resource {
  /** Create the rendering state shared by placements in one scenegraph. */
  abstract createBatch(): ScenegraphBatch;
}

/** Per-graph rendering state for all visible placements of one asset. */
export abstract class ScenegraphBatch extends Resource {
  /** Submit compatible primitives and return the number of draws. */
  abstract draw(pass: RenderPass, transforms: readonly Matrix4[], view: ScenegraphView): number;
}

class Placement extends GroupNode {
  constructor(
    readonly asset: ScenegraphAsset,
    private release: () => void
  ) {
    super();
  }

  override destroy(): void {
    this.release();
    super.destroy();
  }
}

/** One runtime scene with independently movable, batched asset placements. */
export class Scenegraph extends Resource {
  /** Transform parent of the scene's placements. */
  readonly root = new GroupNode();
  private readonly batches = new Map<ScenegraphAsset, ScenegraphBatch>();

  /** Place a borrowed asset under the scene root. Destroy the returned group to remove it. */
  instantiate(asset: ScenegraphAsset): GroupNode {
    assert(!this.destroyed && !asset.destroyed);
    if (!this.batches.has(asset)) {
      this.batches.set(asset, asset.createBatch().transferOwnershipTo(this));
    }
    const placement = new Placement(asset, () => this.root.remove(placement));
    this.root.add(placement);
    return placement;
  }

  /** Batch visible root placements by asset, composing the scene and placement transforms. */
  draw(pass: RenderPass, view: ScenegraphView): number {
    const transforms = new Map<ScenegraphAsset, Matrix4[]>();
    if (!this.root.display) return 0;
    for (const node of this.root.children) {
      if (!(node instanceof Placement) || !node.display) continue;
      const matrices = transforms.get(node.asset) ?? [];
      matrices.push(new Matrix4(this.root.matrix).multiplyRight(node.matrix));
      transforms.set(node.asset, matrices);
    }
    let draws = 0;
    for (const [asset, matrices] of transforms) {
      assert(!asset.destroyed);
      draws += this.batches.get(asset)!.draw(pass, matrices, view);
    }
    return draws;
  }

  protected override onBeforeDestroy(): void {
    for (const child of [...this.root.children]) child.destroy();
    this.root.removeAll();
    this.batches.clear();
  }
}
