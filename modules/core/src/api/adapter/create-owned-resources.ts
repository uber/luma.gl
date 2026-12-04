// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  assert,
  Resource,
  TextureView,
  type ResourceInput,
  type Texture,
  type Sampler,
  type Framebuffer,
  type TextureProps,
  type FramebufferProps,
  type CreateTextureProps,
  type CreateFramebufferProps
} from '../index';

/** Resolve resource inputs before mutating ownership, then publish the completed resource. */
function createWithResourceInputs<T extends Resource>(
  owner: Resource | undefined,
  prepare: (resolve: <R extends Resource>(input: ResourceInput<R>) => R) => () => T
): T {
  const claims = new Set<Resource>();
  let accepted = false;
  let result: T | undefined;
  function resolve<R extends Resource>(input: ResourceInput<R>): R {
    if (input instanceof Resource) return input;
    if (input.borrow) return input.borrow;
    const child = input.own!;
    assert(!child.owner && !child.destroyed);
    claims.add(child);
    return child;
  }
  try {
    assert(!owner?.destroyed);
    const create = prepare(resolve);
    accepted = true;
    result = create();
    for (const child of claims) result.takeOwnershipOf(child);
    owner?.takeOwnershipOf(result);
    return result;
  } catch (error) {
    result?.destroy();
    if (accepted) for (const child of claims) if (!child.owner) child.destroy();
    throw error;
  }
}

export function createOwnedTexture<T extends Texture>(
  props: CreateTextureProps,
  create: (props: TextureProps) => T
): T {
  const {owner, sampler, ...rest} = props;
  return createWithResourceInputs(owner, resolve => {
    const resolvedProps = {
      ...rest,
      ...(sampler && {
        sampler: 'borrow' in sampler || 'own' in sampler ? resolve<Sampler>(sampler) : sampler
      })
    };
    return () => create(resolvedProps);
  });
}

export function createOwnedFramebuffer<T extends Framebuffer>(
  props: CreateFramebufferProps,
  create: (props: FramebufferProps) => T
): T {
  const {owner, colorAttachments, depthStencilAttachment, ...rest} = props;
  return createWithResourceInputs(owner, resolve => {
    const normalize = <F extends string>(attachment: ResourceInput<Texture> | TextureView | F) =>
      typeof attachment === 'string' || attachment instanceof TextureView
        ? attachment
        : resolve<Texture>(attachment);
    const resolvedProps = {
      ...rest,
      ...(colorAttachments && {colorAttachments: colorAttachments.map(value => normalize(value))}),
      ...(depthStencilAttachment !== undefined && {
        depthStencilAttachment: depthStencilAttachment && normalize(depthStencilAttachment)
      })
    };
    return () => create(resolvedProps);
  });
}
