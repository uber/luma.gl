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
function createWithResourceInputs<T extends Resource, P>(
  owner: Resource | undefined,
  claims: Set<Resource>,
  props: P,
  create: (props: P) => T
): T {
  assert(!owner?.destroyed);
  let result: T | undefined;
  try {
    result = create(props);
    for (const child of claims) result.takeOwnershipOf(child);
    owner?.takeOwnershipOf(result);
    return result;
  } catch (error) {
    result?.destroy();
    for (const child of claims) if (!child.owner) child.destroy();
    throw error;
  }
}

export function createOwnedTexture<T extends Texture>(
  props: CreateTextureProps,
  create: (props: TextureProps) => T
): T {
  const {owner, sampler, ...rest} = props;
  const claims = new Set<Resource>();
  const resolvedProps = {
    ...rest,
    ...(sampler && {
      sampler:
        'borrow' in sampler || 'own' in sampler
          ? resolveResourceInput<Sampler>(sampler, claims)
          : sampler
    })
  };
  return createWithResourceInputs(owner, claims, resolvedProps, create);
}

export function createOwnedFramebuffer<T extends Framebuffer>(
  props: CreateFramebufferProps,
  create: (props: FramebufferProps) => T
): T {
  const {owner, colorAttachments, depthStencilAttachment, ...rest} = props;
  const claims = new Set<Resource>();
  const resolvedProps = {
    ...rest,
    ...(colorAttachments && {
      colorAttachments: colorAttachments.map(value => resolveAttachment(value, claims))
    }),
    ...(depthStencilAttachment !== undefined && {
      depthStencilAttachment:
        depthStencilAttachment && resolveAttachment(depthStencilAttachment, claims)
    })
  };
  return createWithResourceInputs(owner, claims, resolvedProps, create);
}

function resolveResourceInput<R extends Resource>(
  input: ResourceInput<R>,
  claims: Set<Resource>
): R {
  if (input instanceof Resource) return input;
  if (input.borrow) return input.borrow;
  const child = input.own!;
  assert(!child.owner && !child.destroyed);
  claims.add(child);
  return child;
}

function resolveAttachment<F extends string>(
  attachment: ResourceInput<Texture> | TextureView | F,
  claims: Set<Resource>
) {
  return typeof attachment === 'string' || attachment instanceof TextureView
    ? attachment
    : resolveResourceInput<Texture>(attachment, claims);
}
