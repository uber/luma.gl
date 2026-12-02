// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Resource, assert, type RenderPass} from '@luma.gl/core/api';
import {Matrix4} from '@math.gl/core/matrix';
import {GroupNode} from './group-node';

/** Camera uniforms shared by all placements in a draw. */
export type ScenegraphView = {
  /** Stable camera slot. Distinct slots can be drawn before one GPU submission. */
  id?: string;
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
  constructor(private release: (() => void) | null) {
    super();
  }

  override destroy(): void {
    const release = this.release;
    this.release = null;
    try {
      release?.();
    } finally {
      super.destroy();
    }
  }
}

/** One runtime scene with independently movable, batched asset placements. */
export class Scenegraph extends Resource {
  /** Transform parent of the scene's placements. */
  readonly root = new GroupNode();
  private readonly batches = new Map<
    ScenegraphAsset,
    {slots: Map<string | undefined, ScenegraphBatch>; count: number}
  >();
  private readonly placementAssets = new Map<GroupNode, ScenegraphAsset>();

  /** Place a borrowed asset under the scene root. Destroy the returned group to remove it. */
  instantiate(asset: ScenegraphAsset): GroupNode {
    assert(!this.destroyed && !asset.destroyed);
    let entry = this.batches.get(asset);
    if (!entry) {
      entry = {slots: new Map(), count: 0};
      this.batches.set(asset, entry);
    }
    entry.count++;
    const placement = new Placement(() => this.releasePlacement(placement));
    this.placementAssets.set(placement, asset);
    this.root.add(placement);
    return placement;
  }

  /** Batch visible root placements by asset, composing the scene and placement transforms. */
  draw(pass: RenderPass, view: ScenegraphView): number {
    const transforms = new Map<ScenegraphAsset, Matrix4[]>();
    if (!this.root.display) return 0;
    for (const node of this.root.children) {
      if (!(node instanceof Placement) || !node.display) continue;
      const asset = this.placementAssets.get(node);
      if (!asset) continue;
      const matrices = transforms.get(asset) ?? [];
      matrices.push(new Matrix4(this.root.matrix).multiplyRight(node.matrix));
      transforms.set(asset, matrices);
    }
    let draws = 0;
    for (const [asset, matrices] of transforms) {
      assert(!asset.destroyed);
      const slots = this.batches.get(asset)!.slots;
      let batch = slots.get(view.id);
      if (!batch) {
        batch = asset.createBatch().transferOwnershipTo(this);
        slots.set(view.id, batch);
      }
      draws += batch.draw(pass, matrices, view);
    }
    return draws;
  }

  /** Release a removed view after submitting the last pass that references it. */
  releaseView(id: string): void {
    for (const {slots} of this.batches.values()) {
      const batch = slots.get(id);
      slots.delete(id);
      batch?.destroy();
    }
  }

  private releasePlacement(placement: GroupNode): void {
    const asset = this.placementAssets.get(placement);
    if (!asset) return;
    this.placementAssets.delete(placement);
    this.root.remove(placement);
    const entry = this.batches.get(asset)!;
    if (--entry.count === 0) {
      this.batches.delete(asset);
      for (const batch of entry.slots.values()) batch.destroy();
    }
  }

  protected override onBeforeDestroy(): void {
    // A detached placement still belongs to this graph until explicitly destroyed.
    const errors: unknown[] = [];
    for (const placement of this.placementAssets.keys()) {
      try {
        placement.destroy();
      } catch (error) {
        errors.push(error);
      }
    }
    this.root.removeAll();
    this.batches.clear();
    if (errors.length) throw new AggregateError(errors);
  }
}
