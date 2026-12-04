import {CoreDocsTabs} from '@site/src/components/docs/core-docs-tabs';

# Resource

<CoreDocsTabs group="resources" active="resource" />

`Resource` is the abstract device-independent base for explicit ownership and deterministic
cleanup. It has no constructor arguments, device, handle, or GPU statistics. Extend it directly
for application resource scopes, or extend [DeviceResource](/docs/api-reference/core/resources/device-resource)
for device-backed resources.

## Members

- `owner: Resource | null` — Read-only owner, or `null` for caller-managed lifetime.
- `ownedResources: readonly Resource[]` — A detached snapshot of direct owned children.
- `destroyed: boolean` — Read-only; true once destruction finishes, including after cleanup errors.

## Methods

### `resolveInput(input)`

Returns the supplied resource or options. A bare value or `{borrow: child}` keeps its existing
ownership. With `{own: child}`, the receiver takes ownership before returning the child. The
claim throws if the child has been destroyed or belongs to a different owner.

### `Resource.inspectInput(input, recipient?)`

Returns the unwrapped `value` and, for a valid `{own: child}`, a `claim` containing the child.
Use this in factories that need to validate several inputs before taking ownership of any of
them. Pass the intended recipient when an existing child of that recipient may be supplied again.

### `takeOwnershipOf<T extends Resource>(child: T): T`

Moves a live child from its previous owner to this resource and returns the child.
Destroying this resource also destroys the child while it remains owned here.

### `releaseOwnershipOf<T extends Resource>(child: T): T`

Releases a direct child and returns it alive with its `owner` set to `null`.
The caller takes responsibility for cleanup. Throws if this resource does not own the child.

### `transferOwnershipTo(owner: Resource | null): this`

Transfers exclusive ownership without destroying the resource. Removes it from the old owner
and registers it with the new owner. Use `null` to release ownership to the caller.
Rejects self-ownership, cycles, and changes involving destruction. Validation precedes mutation.
Transferring to the same live owner is a no-op.

### `destroy(): void`

Detaches from the owner, runs preparation, destroys owned descendants, and releases local state.
Repeated and reentrant calls do nothing. Cleanup continues after failures and throws an
`AggregateError` after finalization. Failed cleanup is not retried.

## Protected extension hooks

### `onBeforeDestroy(): void`

Stop activity before children are destroyed.

### `onDestroy(): void`

Release local state after children are destroyed.

Override hooks instead of `destroy()`. DeviceResource backend subclasses use `destroyHandle()`.
Neither hook can veto destruction: an error is collected while remaining cleanup continues.
APIs that reject destruction while work is active must retain their guarded lifecycle until an
admission or deferred-release policy is designed; see the
[ownership guide](/docs/api-guide/gpu/resource-ownership#cleanup-cannot-veto-destruction).

## Deprecated compatibility methods

### `delete(): this`

Calls `destroy()`.

### `attachResource(child)`

Transfers the child to this owner.

### `detachResource(child)`

Releases the child only if this resource owns it.

### `destroyAttachedResource(child)`

Destroys the child only if this resource owns it.

### `destroyAttachedResources()`

Destroys current children, keeping this owner alive.

See [Resource ownership](/docs/api-guide/gpu/resource-ownership) for examples, borrowing,
cleanup failures, native handle ownership, and GPU lifetime boundaries.
