// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {expect, it} from 'vitest';
import {Resource, DeviceResource} from '@luma.gl/core/api';
import {NullDevice} from '@luma.gl/core/test-utils';

class TestResource extends Resource {
  constructor(
    readonly name = 'resource',
    readonly events: string[] = [],
    readonly before?: () => void,
    readonly cleanup?: () => void
  ) {
    super();
  }

  protected override onBeforeDestroy(): void {
    this.events.push(`before:${this.name}`);
    this.before?.();
  }

  protected override onDestroy(): void {
    this.events.push(`destroy:${this.name}`);
    this.cleanup?.();
  }
}

it('Resource transfers exclusive ownership and exposes only snapshots', () => {
  const first = new TestResource();
  const second = new TestResource();
  const child = new TestResource();
  expect(child.owner).toBe(null);
  expect(child.transferOwnershipTo(first)).toBe(child);
  child.transferOwnershipTo(first);
  expect(first.ownedResources).toEqual([child]);
  (first.ownedResources as Resource[]).length = 0;
  expect(first.ownedResources).toEqual([child]);
  child.transferOwnershipTo(second);
  expect(first.ownedResources).toEqual([]);
  expect(second.ownedResources).toEqual([child]);
  first.destroy();
  expect(child.destroyed).toBe(false);
  child.transferOwnershipTo(null);
  second.destroy();
  expect(child.destroyed).toBe(false);
  child.destroy();
});

it('Resource rejects cycles and dead endpoints without changing ownership', () => {
  const root = new TestResource();
  const child = new TestResource().transferOwnershipTo(root);
  const grandchild = new TestResource().transferOwnershipTo(child);
  expect(() => root.transferOwnershipTo(root)).toThrow();
  expect(() => root.transferOwnershipTo(grandchild)).toThrow();
  expect(root.owner).toBe(null);
  expect(child.owner).toBe(root);
  const dead = new TestResource();
  dead.destroy();
  expect(() => child.transferOwnershipTo(dead)).toThrow();
  expect(() => dead.transferOwnershipTo(root)).toThrow();
  expect(child.owner).toBe(root);
  root.destroy();
});

it('Resource destroys descendants first, unregisters children, and tolerates reentrancy', () => {
  const events: string[] = [];
  const root = new TestResource('root', events);
  const child = new TestResource('child', events, () => root.destroy());
  const grandchild = new TestResource('grandchild', events);
  child.transferOwnershipTo(root);
  grandchild.transferOwnershipTo(child);
  root.destroy();
  root.destroy();
  expect(events).toEqual([
    'before:root',
    'before:child',
    'before:grandchild',
    'destroy:grandchild',
    'destroy:child',
    'destroy:root'
  ]);
  for (const resource of [root, child, grandchild]) {
    expect(resource.destroyed).toBe(true);
    expect(resource.owner).toBe(null);
    expect(resource.ownedResources).toEqual([]);
  }
  const owner = new TestResource();
  const independent = new TestResource().transferOwnershipTo(owner);
  independent.destroy();
  expect(owner.ownedResources).toEqual([]);
  owner.destroy();
});

it('Resource continues cleanup after failures and rejects transfers during teardown', () => {
  const events: string[] = [];
  const spare = new TestResource();
  const root = new TestResource(
    'root',
    events,
    () => {
      expect(() => spare.transferOwnershipTo(root)).toThrow();
      throw new Error('prepare failed');
    },
    () => {
      throw new Error('parent cleanup failed');
    }
  );
  const child = new TestResource(
    'child',
    events,
    () => {
      expect(() => child.transferOwnershipTo(null)).toThrow();
      expect(() => sibling.transferOwnershipTo(spare)).toThrow();
    },
    () => {
      throw new Error('child cleanup failed');
    }
  ).transferOwnershipTo(root);
  const sibling = new TestResource('sibling', events).transferOwnershipTo(root);
  expect(() => root.destroy()).toThrow(AggregateError);
  expect(events).toContain('destroy:sibling');
  expect(events.at(-1)).toBe('destroy:root');
  expect([root, child, sibling].every(resource => resource.destroyed)).toBe(true);
  expect(root.ownedResources).toEqual([]);
  expect(() => root.destroy()).not.toThrow();
  spare.destroy();
});

it('Resource attachment compatibility methods respect exclusive ownership', () => {
  const first = new TestResource();
  const second = new TestResource();
  const child = new TestResource();
  first.attachResource(child);
  second.attachResource(child);
  first.detachResource(child);
  first.destroyAttachedResource(child);
  expect(child.owner).toBe(second);
  expect(child.destroyed).toBe(false);
  second.detachResource(child);
  expect(child.owner).toBe(null);
  second.attachResource(child);
  second.destroyAttachedResources();
  expect(second.destroyed).toBe(false);
  expect(child.destroyed).toBe(true);
  expect(second.ownedResources).toEqual([]);
  first.destroy();
  second.destroy();
});

it('DeviceResource participates in device-free ownership and balances statistics', () => {
  const device = new NullDevice({});
  const counts = device.statsManager.getStats('GPU Resource Counts');
  const memory = device.statsManager.getStats('GPU Time and Memory');
  const activeBefore = counts.get('Resources Active').count;
  const memoryBefore = memory.get('GPU Memory').count;
  const scope = new TestResource();
  const buffer = device.createBuffer({byteLength: 16}).transferOwnershipTo(scope);
  const texture = device.createTexture({width: 2, height: 2}).transferOwnershipTo(scope);
  const view = texture.view;
  expect(buffer).toBeInstanceOf(DeviceResource);
  expect(buffer).toBeInstanceOf(Resource);
  expect(view.owner).toBe(texture);
  scope.destroy();
  scope.destroy();
  expect(buffer.destroyed).toBe(true);
  expect(view.destroyed).toBe(true);
  expect(counts.get('Resources Active').count).toBe(activeBefore);
  expect(memory.get('GPU Memory').count).toBe(memoryBefore);
  device.destroy();
});

it('DeviceResource finalizes statistics when native cleanup fails', () => {
  const device = new NullDevice({});
  const counts = device.statsManager.getStats('GPU Resource Counts');
  const memory = device.statsManager.getStats('GPU Time and Memory');
  const activeBefore = counts.get('Resources Active').count;
  const memoryBefore = memory.get('GPU Memory').count;
  const child = new TestResource();
  class FailingResource extends DeviceResource {
    readonly handle = null;
    override get [Symbol.toStringTag](): string {
      return 'FailingResource';
    }
    constructor(readonly device: NullDevice) {
      super(device, {}, DeviceResource.defaultProps);
      this.trackAllocatedMemory(16);
      child.transferOwnershipTo(this);
    }
    protected override destroyHandle(): void {
      expect(child.destroyed).toBe(true);
      throw new Error('native cleanup failed');
    }
  }
  const resource = new FailingResource(device);
  expect(() => resource.destroy()).toThrow(AggregateError);
  expect(resource.destroyed).toBe(true);
  expect(resource.ownedResources).toEqual([]);
  resource.destroy();
  expect(counts.get('Resources Active').count).toBe(activeBefore);
  expect(memory.get('GPU Memory').count).toBe(memoryBefore);
  device.destroy();
});

it.each([
  false,
  true
])('Resource defers parent destruction during child-only cleanup (failure: %s)', fail => {
  const events: string[] = [];
  const parent = new TestResource('parent', events);
  const child = new TestResource(
    'child',
    events,
    () => {
      parent.destroy();
      parent.destroy();
      expect(parent.destroyed).toBe(false);
      expect(events).not.toContain('destroy:parent');
    },
    () => {
      expect(parent.destroyed).toBe(false);
      if (fail) throw new Error('child cleanup failed');
    }
  ).transferOwnershipTo(parent);
  const sibling = new TestResource('sibling', events).transferOwnershipTo(parent);
  if (fail) {
    expect(() => parent.destroyAttachedResources()).toThrow(AggregateError);
  } else {
    parent.destroyAttachedResources();
  }
  expect(events).toEqual([
    'before:child',
    'destroy:child',
    'before:sibling',
    'destroy:sibling',
    'before:parent',
    'destroy:parent'
  ]);
  expect([parent, child, sibling].every(resource => resource.destroyed)).toBe(true);
  expect(parent.ownedResources).toEqual([]);
  expect(() => parent.destroy()).not.toThrow();
});

it('keeps framebuffer claims atomic and requires explicit reparenting', () => {
  using device = new NullDevice({});
  using asset = new TestResource();
  const shared = device.createTexture({width: 1, height: 1, owner: asset});
  const scratch = device.createTexture({width: 1, height: 1});
  expect(() =>
    device.createFramebuffer({colorAttachments: [{own: scratch}, {own: shared}]})
  ).toThrow();
  expect(shared.owner).toBe(asset);
  expect(scratch.owner).toBeNull();
  const framebuffer = device.createFramebuffer({
    colorAttachments: [{borrow: shared}, {own: scratch}]
  });
  expect(scratch.owner).toBe(framebuffer);
  framebuffer.takeOwnershipOf(shared);
  expect(() => asset.releaseOwnershipOf(shared)).toThrow();
  framebuffer.releaseOwnershipOf(shared);
  framebuffer.destroy();
  expect(scratch.destroyed).toBe(true);
  expect(shared.destroyed).toBe(false);
  shared.destroy();
});

it('borrows samplers, claims on same-handle assignment, and clones without inheriting ownership', () => {
  using device = new NullDevice({});
  using asset = new TestResource();
  const sampler = device.createSampler({});
  const texture = device.createTexture({width: 1, height: 1, owner: asset, sampler});
  expect(sampler.owner).toBeNull();
  texture.setSampler({own: sampler});
  expect(sampler.owner).toBe(texture);
  using clone = texture.clone();
  expect(clone.owner).toBeNull();
  texture.destroy();
  expect(sampler.destroyed).toBe(true);
});

it('cleans up cloned attachments when the destination owner is unavailable', () => {
  using device = new NullDevice({});
  using texture = device.createTexture({width: 1, height: 1});
  using source = device.createFramebuffer({colorAttachments: [texture]});
  // The null backend does not populate native attachment views.
  source.colorAttachments = [texture.view];
  const owner = new TestResource();
  owner.destroy();
  const counts = device.statsManager.getStats('GPU Resource Counts').get('Resources Active');
  const before = counts.count;
  expect(() => source.clone({owner})).toThrow();
  expect(counts.count).toBe(before);
  expect(source.colorAttachments[0].texture.destroyed).toBe(false);
});

it('resolves borrowed inputs and validates ownership before committing a claim', () => {
  using owner = new TestResource();
  using other = new TestResource();
  const child = new TestResource();
  expect(Resource.inspectInput({own: child})).toEqual({value: child, claim: child});
  expect(child.owner).toBeNull();
  expect(owner.resolveInput({own: child})).toBe(child);
  expect(owner.resolveInput({own: child})).toBe(child);
  expect(other.resolveInput({borrow: child})).toBe(child);
  expect(other.resolveInput(child)).toBe(child);
  expect(() => other.resolveInput({own: child})).toThrow();
  expect(child.owner).toBe(owner);
  child.destroy();
  expect(() => owner.resolveInput({own: child})).toThrow();
});

it('preserves legacy null sampler inputs while honoring explicit borrows', () => {
  using device = new NullDevice({});
  using sampler = device.createSampler({});
  using texture = device.createTexture({width: 1, height: 1, sampler});
  const original = texture.sampler;
  expect(original).not.toBe(sampler);
  texture.setSampler(sampler);
  expect(texture.sampler).toBe(original);
  texture.setSampler({borrow: sampler});
  expect(texture.sampler).toBe(sampler);
  expect(sampler.owner).toBeNull();
});

it.each([
  'create',
  'set'
] as const)('only the first successful %s attachment owns a deferred sampler', method => {
  using device = new NullDevice({});
  using sampler = device.createSampler({owner: 'first-parent', minFilter: 'linear'});
  using observer = device.createTexture({width: 1, height: 1, sampler: {borrow: sampler}});
  expect(observer.sampler).toBe(sampler);
  expect(sampler.owner).toBeNull();

  // Attaching would form a cycle: the proposed texture is already owned by the sampler.
  expect(() => device.createTexture({width: 1, height: 1, owner: sampler, sampler})).toThrow();
  using rejected = device.createTexture({width: 1, height: 1, owner: sampler});
  const previous = rejected.sampler;
  expect(() => rejected.setSampler(sampler)).toThrow();
  expect(rejected.sampler).toBe(previous);
  expect(previous.destroyed).toBe(false);
  expect(sampler.destroyed).toBe(false);
  expect(sampler.owner).toBeNull();

  using first = device.createTexture({
    width: 1,
    height: 1,
    sampler: method === 'create' ? sampler : undefined
  });
  if (method === 'set') first.setSampler(sampler);
  using second = device.createTexture({width: 1, height: 1, sampler});
  second.setSampler(sampler);
  expect(first.sampler).toBe(sampler);
  expect(second.sampler).toBe(sampler);
  expect(sampler.owner).toBe(first);
  second.destroy();
  expect(sampler.destroyed).toBe(false);
  first.destroy();
  expect(sampler.destroyed).toBe(true);
});

it('release does not rearm first-parent ownership, including after an explicit transfer', () => {
  using device = new NullDevice({});
  using first = new TestResource();
  using direct = device.createSampler({owner: first});
  expect(direct.owner).toBe(first);
  using sampler = device.createSampler({owner: 'first-parent'});
  first.takeOwnershipOf(sampler);
  first.releaseOwnershipOf(sampler);
  using second = device.createTexture({width: 1, height: 1, sampler});
  expect(second.sampler).toBe(sampler);
  expect(sampler.owner).toBeNull();
});
