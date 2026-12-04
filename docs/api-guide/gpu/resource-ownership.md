---
description: Manage owned and borrowed resources, transfer ownership, and release device resources.
---

import {GpuGuideDocsTabs} from '@site/src/components/docs/gpu-guide-docs-tabs';

# Resource ownership

luma.gl resources have explicit lifetimes. An owner destroys its owned resources when it is
destroyed. A borrower can use a resource, but does not control its lifetime.

<GpuGuideDocsTabs group="lifecycle" active="resources" />

## Create a resource

1. **Choose the contract.** Decide format, byte size, dimensions, usage, and backend
   compatibility before allocation.
2. **Create.** Use the matching `Device` factory or pass-begin method.
3. **Initialize.** Upload data immediately or encode an ordered copy.
4. **Bind and use.** Connect the resource to compatible layouts, pipelines, and passes.
5. **Update or reuse.** Change contents without reallocating when the resource contract remains
   valid.
6. **Replace deliberately.** Recreate when size, format, usage, or another structural property
   changes.
7. **Destroy owned resources.** Stop work that may reference them, then release them once.

Create device resources through their device. Use the [Device reference](/docs/api-reference/core/device) for the creation methods and the [Buffer reference](/docs/api-reference/core/resources/buffer) for allocation options.

## Resource and DeviceResource

`Resource` is a device-independent base class for deterministic cleanup. It provides ownership,
transfer, and destruction without requiring a GPU device or allocating GPU resource statistics.

`DeviceResource` extends `Resource` with a device, native handle, properties, identifiers, and GPU
statistics. Buffers, textures, framebuffers, and the other device-created resources extend this
class. Ownership of these objects follows the same rules as ownership of a device-free resource.

A `Device` creates GPU resources. Use a `Resource` as the owner when several objects
share a lifetime. For example, group a render target and its framebuffer under one scope:

```typescript
import {Resource, Texture} from '@luma.gl/core/api';

class RenderTargets extends Resource {}
const targets = new RenderTargets();
const sceneColor = device.createTexture({
  owner: targets, width: 256, height: 256, usage: Texture.RENDER
});
const framebuffer = device.createFramebuffer({owner: targets, colorAttachments: [sceneColor]});
// Call targets.destroy() after the final pass to release both resources.
```

## Choose who destroys a supplied resource

Use explicit descriptors to choose a lifetime independently of the bare-input default.

| Input | Who destroys the supplied resource? |
| --- | --- |
| `resource` | The existing API contract applies. Models destroy supplied GPU geometry, and GPU geometries destroy supplied vertex and index buffers. |
| `{borrow: resource}` | Its existing owner, or the caller if it has no owner. |
| `{own: resource}` | The recipient. Supply an unowned resource when making a new claim. |
| `newOwner.takeOwnershipOf(resource)` | The new owner, even if the resource had a previous owner. |
| `owner.releaseOwnershipOf(resource)` | The caller resumes responsibility for this direct child. |

Use `owner` in `TextureProps` or `FramebufferProps` to assign the initial owner.
After creation, call `newOwner.takeOwnershipOf(resource)` to move it or
`currentOwner.releaseOwnershipOf(resource)` to return cleanup responsibility to the caller.
Framebuffer texture
attachments, texture samplers and pre-uploaded Model geometry, and GPU geometry vertex and index buffers accept ownership descriptors.
Check the parameter type at other API boundaries.

```typescript
const scratch = device.createTexture({width: 256, height: 256, usage: Texture.RENDER});
const passTarget = device.createFramebuffer({
  colorAttachments: [sceneColor, {own: scratch}]
});
passTarget.destroy(); // Destroys scratch. sceneColor stays with targets.
```

### Let the first texture own a sampler

```ts
const sampler = device.createSampler({minFilter: 'linear', owner: 'first-parent'});
const first = device.createTexture({width, height, sampler});
const second = device.createTexture({width, height, sampler});
second.destroy(); // The sampler still belongs to first.
first.destroy();  // Destroys the sampler.
```

The factory returns a normal sampler. Its `owner` is initially `null`. The first successful
bare attachment through `createTexture` or `setSampler` claims it. A failed attachment or an
explicit `{borrow: sampler}` leaves the claim available. Explicitly taking ownership also
consumes the claim. Releasing the sampler later leaves it caller-managed. Destroy an
unattached sampler yourself, or supply an existing resource as its owner at creation.

### Share GPU geometry between models

Pass the same `GPUGeometry` to each model. Each model can keep its own draw state.
Keep the geometry alive through the last draw that uses it.

```typescript
const first = new Model(device, {...modelProps, geometry: {borrow: geometry}});
const second = new Model(device, {...modelProps, geometry: {borrow: geometry}});
first.destroy();
second.destroy();
geometry.destroy(); // The caller owned this pre-uploaded geometry.
```

For a private pre-uploaded geometry, use `geometry: {own: geometry}` to have the
model release it on replacement or destruction. When a model uploads a CPU geometry
it owns the resulting GPU geometry.

### Clone and async lifetimes

A texture or framebuffer clone starts with caller-managed lifetime. Pass
`texture.clone({owner: targets})` to assign a lifetime explicitly.
A `DynamicTexture` with an `owner` joins that owner after successful initialization.
Await `ready` when subsequent work needs the texture. Destroying the wrapper while
data is pending cancels publication and rejects `ready`. A destroyed owner cannot
receive the result.

## Owned and borrowed references

A resource has at most one owner. `resource.owner` is that owner, or `null` when the caller is
responsible for destruction. `owner.ownedResources` returns a read-only snapshot of direct children.
It is not a list of every resource the owner uses.

Passing an existing resource as a binding or attachment does not itself transfer ownership.
For example, a framebuffer borrows a texture passed through `colorAttachments`. A framebuffer
created with attachment format strings owns the textures it creates. A texture owns its default
view, while a separate view returned by `createView()` is caller-managed. Views reference their
texture; owning a view does not imply ownership of its texture.

Ordinary and external textures own samplers created from sampler properties. Replacing such a
sampler destroys the previous owned sampler; passing a sampler instance borrows it instead.

```typescript
const texture = device.createTexture({width: 256, height: 256});
const framebuffer = device.createFramebuffer({colorAttachments: [texture]});

framebuffer.destroy(); // texture remains alive
texture.destroy();
```

Borrowing is an ordinary JavaScript reference, not reference counting. Borrowers must stop using a
resource before its owner destroys it. Keeping a reference does not keep the underlying resource
alive. A shared cache can own a resource while many consumers borrow it.

## Transferring ownership

```typescript
texture.transferOwnershipTo(firstScope);
texture.transferOwnershipTo(secondScope); // Removes it from firstScope atomically.
texture.transferOwnershipTo(null); // Caller resumes responsibility; nothing is destroyed.
```

Transferring to the current owner is a no-op for live resources. Self-ownership and ownership cycles
are rejected. Transfers involving a destroyed resource, a destroying resource, or an owner tearing
down its children are rejected before changing ownership. Directly destroying a child automatically
removes it from its owner.

Transfer changes cleanup responsibility only. It does not copy data, move a resource to another
GPU device, rebind consumers, or extend native GPU submission lifetimes.

## Destruction and extension hooks

Call `destroy()` explicitly; garbage collection is not the ownership mechanism. Repeated and
reentrant calls are harmless. Destruction proceeds as follows:

1. Mark the resource as destroying and remove it from its owner.
2. Run `onBeforeDestroy()` to stop callbacks or other activity.
3. Recursively destroy owned children.
4. Run `onDestroy()` to release the resource's own state.
5. Mark the resource as destroyed.

Do not rely on sibling destruction order. Model cleanup dependencies through ownership or explicit
preparation. All children and the parent's cleanup are attempted even if a hook throws. The resource
is finalized and an `AggregateError` reports the failures; another `destroy()` call does not retry
failed cleanup.

### Cleanup cannot veto destruction

`onBeforeDestroy()` is a cleanup hook, not an admission check. Throwing from it does **not**
leave the resource alive: owned children and local state are still cleaned up, then an
`AggregateError` is thrown. Do not put an active-execution assertion in this hook.

For example, the independent graph-state API proposed in
[PR #3639](https://github.com/visgl/luma.gl/pull/3639) retains state while prepared executions
are active and rejects destruction until those executions release it. Moving that assertion
into `onBeforeDestroy()` would destroy storage that those executions still need.

Such APIs should keep their existing guarded lifecycle for now. Adoption requires a separate
destruction-admission or deferred-release design, including what happens when destruction
cascades from an owner. This ownership foundation does not supply either policy.

Extend `Resource` by overriding the protected hooks, not `destroy()`:

```typescript
class SubscriptionScope extends Resource {
  constructor(private unsubscribe: () => void) {
    super();
  }

  protected override onBeforeDestroy(): void {
    this.unsubscribe();
  }
}
```

Device backend subclasses override `destroyHandle()` for native cleanup instead of `onDestroy()`.
`DeviceResource` runs that hook after owned children are destroyed and balances memory and resource
statistics even if native cleanup throws. TypeScript cannot prevent overriding `destroy()`, so
subclasses must honor this extension contract.

## Native handles and asynchronous GPU work

Ownership of a luma.gl wrapper is separate from ownership of its native handle. An owner may destroy
a wrapper around an externally supplied handle without destroying that handle. Wrapper-owned
children and wrapper statistics are still cleaned up. Handle borrowing does not grant permission
to mutate an opaque externally owned handle.

Ownership also does not synchronize GPU execution. Existing encoding, submission, readback, and
completion rules still apply. Transfer responsibility to the appropriate lifetime owner, and only
destroy resources when their API's GPU lifetime requirements permit it.

## Migrating attachment APIs

`attachResource(child)` now transfers exclusive ownership to the receiver; it cannot register a
child under multiple owners. Prefer `owner.takeOwnershipOf(child)`.

`detachResource(child)` releases a child only if the receiver owns it. Prefer checking `child.owner`
and calling `owner.releaseOwnershipOf(child)`. `destroyAttachedResource(child)` similarly destroys
only a child owned by the receiver. `destroyAttachedResources()` destroys current children without
destroying the receiver. These attachment methods remain as deprecated compatibility helpers.

See the [Resource reference](/docs/api-reference/core/resources/resource),
[DeviceResource reference](/docs/api-reference/core/resources/device-resource), and
[Upgrading](/docs/upgrade-guide).
