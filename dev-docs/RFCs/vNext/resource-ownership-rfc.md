# RFC: Borrow supplied resources by default

**Status:** Draft. The default changes proposed here target a major release.

## Motivation

Two scenegraph models can draw the same uploaded geometry with different transforms. Passing a prepared `GPUGeometry` already avoids a second upload, but a model that destroys that geometry on replacement or teardown also invalidates its sibling. Applications should be able to tell who releases a GPU allocation by reading the call that creates or receives it.

Core already has a useful precedent. A framebuffer allocates attachments specified by format and can draw into an existing texture. A texture can create a sampler from properties or use an existing sampler. This RFC gives those choices the same meaning across core and engine.

## Contract

| Input or operation | Lifetime |
| --- | --- |
| Supply a live resource directly or as `{borrow: resource}` | Borrow it. Its current owner keeps destruction responsibility. |
| Supply a descriptor or CPU data that requires an upload | The recipient owns the resources it creates. |
| Supply `{own: resource}` in a supported slot | A caller-managed resource becomes a child of the recipient. An existing direct child stays owned. Reject a resource owned by anyone else before changing any binding or owner. |
| Call `owner.takeOwnershipOf(child)` | Move the child from its previous owner to this one. Bindings stay as configured. |
| Call `owner.releaseOwnershipOf(child)` | Detach a direct child and return it live to caller-managed lifetime. Bindings stay as configured. |

Each resource has at most one destruction owner and may have multiple borrowers. A borrower must finish using the resource before its owner destroys it, including submission requirements for recorded GPU work. Borrowing carries no reference count. Buffer contents, synchronization, and per-draw uniform storage remain separate concerns.

## Proposed API

Illustrative signatures on the common ownership base:

```ts
type ResourceInput<T extends Resource> =
  | T
  | {readonly borrow: T; readonly own?: never}
  | {readonly own: T; readonly borrow?: never};

takeOwnershipOf<T extends Resource>(child: T): T;
releaseOwnershipOf<T extends Resource>(child: T): T;
```

Both methods return the child. Implement them using the exclusive owner relationship in the resource-lifetime API. Taking an existing direct child is idempotent. Reject cycles, self-ownership, and transfers involving resources undergoing destruction. Release requires the receiver to be the current owner. This catches a stale owner attempting to release a child that has since moved to another asset. Retain `child.transferOwnershipTo(owner)` and its caller-managed `null` form for compatibility.

Ownership covers destruction responsibility. Each API defines its own resize and mutation behavior. Bare handles and `{borrow}` have identical semantics, including when the recipient already owns the resource.

| Input | Caller-managed | Already owned by recipient | Owned by another resource |
| --- | --- | --- | --- |
| Bare handle or `{borrow}` | Bind | Bind | Bind |
| `{own}` | Claim and bind | Bind | Reject |
| `recipient.takeOwnershipOf(resource)` | Claim | Keep ownership | Move to recipient |

When another resource already owns the child, the recipient must call `takeOwnershipOf(child)` to claim it. To hand an asset-owned texture to a newly constructed framebuffer, bind it as borrowed during construction, then call `framebuffer.takeOwnershipOf(texture)` after construction succeeds.

## Ownership at creation

Factories that allocate a new manageable resource accept `owner?: Resource` in their named creation props. Omission means caller-managed lifetime. On success the returned resource has the specified owner and appears once in its child set. An owner controls destruction only. Getters, cache lookups and overloads that return a supplied resource retain its existing ownership. For example, only the CPU-upload overload of `makeGPUGeometry` accepts an owner.

```ts
const sceneColor = device.createTexture({...colorProps, owner: sceneAsset});
const framebuffer = device.createFramebuffer({colorAttachments: [sceneColor]});
```

The asset owns the texture from successful creation. The framebuffer borrows it. Read the current relationship from `resource.owner` since an explicit transfer can move the resource later.

### Cloning and replacement

Ownership is creation-only metadata. A clone copies the source's documented resource settings and takes its lifetime solely from the clone call. This applies even if the original creation props still contain an owner or the source has since moved between owners.

```ts
const temporary = sceneColor.clone();                       // Caller-managed
const retained = sceneColor.clone({owner: anotherAsset});   // Owned by anotherAsset
```

Clone implementations must exclude the source owner when copying props. During framebuffer resize, give replacement attachments to the framebuffer after all replacements are ready. If one allocation fails, release the staged replacements and preserve the old attachments and owner links.

### Asynchronous creation

Validate a supplied owner before starting work. The factory holds cleanup responsibility for partial allocations while initialization is pending. At completion, check that the owner can still accept children, register the initialized child, and publish success in the same synchronous step. For a promise-returning factory, the promise resolves with the resource already registered. For an API that exposes a pending wrapper, its readiness signal is the publication boundary.

If initialization fails, the owner begins teardown before registration, or the pending wrapper is disposed, clean up partial allocations and signal failure through the existing error or readiness API. Late completion must release any newly arrived handles and must never publish the disposed resource. Existing children of the proposed owner survive an allocation failure. Once registration succeeds, ordinary owner teardown applies, even if it occurs before the caller resumes after an await.

## Core examples

```ts
const framebuffer = device.createFramebuffer({
  colorAttachments: [{borrow: sceneColor}, {own: scratchColor}],
  depthStencilAttachment: 'depth24plus'
});

texture.setSampler(sharedSampler);
texture.setSampler({own: privateSampler});
```

The framebuffer borrows sceneColor, claims the caller-managed scratchColor, and owns the depth attachment it allocates. On resize, release an outgoing owned allocation only after its replacement succeeds. A supplied view borrows its backing texture. Initially accept the `{own}` wrapper for textures only in attachment slots, so the object handed over is exactly the object whose storage will be destroyed.

Texture construction and sampler replacement follow the same rules. A texture borrows a supplied sampler and the device's shared default sampler. It owns a private sampler it creates from properties. DynamicTexture must preserve the responsibility across asynchronous initialization, replacement, and recreation of the underlying texture. Test the null backend against the same contract as WebGL and WebGPU.

A pass binding buffers, shaders, or textures for a draw continues to borrow them. An API should accept the wrapper only where its recipient has a defined child lifetime. Native handle ownership, such as WebGL context ownership, has separate backend semantics.

## Model geometry

```ts
const geometry = makeGPUGeometry(device, sourceGeometry, {owner: asset});
const left = new Model(device, {...modelProps, geometry});
const right = new Model(device, {...modelProps, geometry});

left.setGeometry(new CubeGeometry()); // Model owns the resulting upload.
right.destroy();                      // The asset still owns geometry.
asset.releaseOwnershipOf(geometry);    // Caller can keep, transfer, or destroy it.
geometry.destroy();
left.destroy();
```

Here asset denotes an ownership-capable scene asset. Implementing this example requires Model and GPUGeometry to participate in the common lifetime mechanism. Define destruction once for each allocation. In particular, if several geometry attributes reference the same interleaved vertex buffer, the geometry registers that allocation once. Existing buffers supplied to a geometry are borrowed. The upload builder transfers the buffers it creates to the geometry.

An application handing a caller-managed prepared geometry to one model can write `new Model(device, {...modelProps, geometry: {own: geometry}})`. The same input forms apply to setGeometry. Applications that pass CPU geometry directly already get automatic cleanup. The glTF importer can prepare resources under a scene asset and supply bare handles to its model nodes.

## Replacement, aliasing, and failure

1. Validate all requested handoffs before changing any owner. Invalid input leaves the original ownership tree intact. For multiple attachments, validate the entire set and handle repeated resource identities once.
2. Once the recipient accepts a previously caller-managed resource, the recipient is responsible for cleanup if later initialization fails. Document this point for constructors and asynchronous factories. Track resources acquired by the current attempt so rollback preserves previously attached children.
3. Prepare replacement bindings before releasing working ones. If replacement fails, the previous binding remains usable. A rejected `{own}` request leaves the incoming resource with its existing owner.
4. Rebinding the same handle performs no destruction. Passing it bare preserves its current owner. Switching the same handle from `{borrow}` to `{own}` still checks its owner before claiming it.
5. Replacement may destroy an outgoing child only when the recipient still owns it and no retained slot of that recipient needs it. Independent borrowers elsewhere remain the caller's lifetime responsibility. Direct release keeps the child live even if a binding still references it.

## Migration and rollout

1. Inventory public constructors, setters, clone/resize paths and failure paths for each backend. Record the existing behavior and identify cases where implicit ownership transfer will become borrowing.
2. Add creation-only owner props to allocating factories, strip owner metadata from clone defaults, and audit async publication. Add the owner-side methods, typed wrappers, and documentation to the common lifetime API. Introduce explicit ownership transfer before changing defaults so application authors can migrate in stages.
3. Audit inline construction and anonymous uploads. For example, migrate `geometry: makeGPUGeometry(device, source)` to `geometry: source` when the model should upload its own copy, or to `geometry: {own: preparedGeometry}` when the geometry is caller-managed. For a deliberate move from an existing owner, bind it as borrowed and call `model.takeOwnershipOf(preparedGeometry)`. A shared asset can pass itself as owner at allocation and supply a bare handle to each borrower. A mechanical codemod cannot infer which lifetime a caller intended.
4. In the major release, switch audited supplied-resource inputs to borrowing, update first-party callers, and list every changed default in the upgrade guide. Prioritize framebuffer attachments, texture and dynamic-texture samplers, and the Model → GPUGeometry → buffer chain. Ship the engine foundation independently of glTF.
5. Convert the glTF importer and scenegraph placement paths. Measure allocations and preserve existing public teardown entry points. Reassess per-node model copies and per-draw uniform storage separately.

## Acceptance tests

- Create and clone with omitted and explicit owners. Reparent the source before cloning and check the exact child sets after destruction.
- Pause async creation before registration. Exercise success, initialization failure, owner teardown and early wrapper disposal. Check publication order and exact cleanup counts.
- Verify transfer from one owner to another, stale release, cycles, repeated transfer, child-first destruction and explicit release using destruction counters.
- Exercise each cell of the ownership table, including a rejected `{own}` request in the last slot of a multi-attachment constructor. Check that earlier slots and owners are untouched.
- Exercise mixed framebuffer attachments through resize and destruction. Verify externally borrowed textures remain usable and private allocations are released exactly once.
- Exercise sampler construction, replacement, repeated handles and asynchronous failure. Confirm a shared default sampler survives texture destruction.
- Draw two procedural models sharing one indexed geometry at distinct positions. Replace or destroy either model, draw its sibling, and verify one vertex upload, one index upload and one final release per owned allocation.
- Inject construction and replacement failures before and after acceptance of an `{own}` request. Assert old bindings, owner links and live allocation counts, including duplicate attachments.

## Decisions for review

Review the cleanup boundary for accepted `{own}` requests and the initial set of public slots. Prototype the framebuffer and Model examples before expanding the wrapper to other aggregate types.
