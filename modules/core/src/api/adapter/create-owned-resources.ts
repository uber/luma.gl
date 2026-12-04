// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ResolvedFramebufferProps} from './resources/framebuffer';
import type {ResolvedTextureProps} from './resources/texture';
import {
  assert,
  Resource,
  type TextureView,
  type ResourceInput,
  type Texture,
  Sampler,
  type SamplerProps,
  type Framebuffer,
  type TextureProps,
  type TextureFormatColor,
  type TextureFormatDepthStencil,
  type FramebufferProps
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
  props: TextureProps,
  create: (props: ResolvedTextureProps) => T
): T {
  const {owner, sampler, ...rest} = props;
  const claims = new Set<Resource>();
  const resolvedProps = {
    ...rest,
    ...(sampler && {sampler: collectClaim<Sampler, SamplerProps>(sampler, claims)})
  };
  const texture = createWithResourceInputs(owner, claims, resolvedProps, create);
  if (sampler instanceof Sampler && sampler === texture.sampler && sampler._firstParentPending) {
    try {
      texture.takeOwnershipOf(sampler);
    } catch (error) {
      texture.destroy();
      throw error;
    }
  }
  return texture;
}

export function createOwnedFramebuffer<T extends Framebuffer>(
  props: FramebufferProps,
  create: (props: ResolvedFramebufferProps) => T
): T {
  const {owner, colorAttachments, depthStencilAttachment, ...rest} = props;
  const claims = new Set<Resource>();
  const resolvedProps = {
    ...rest,
    ...(colorAttachments && {
      colorAttachments: colorAttachments.map(value =>
        collectClaim<Texture, TextureView | TextureFormatColor>(value, claims)
      )
    }),
    ...(depthStencilAttachment !== undefined && {
      depthStencilAttachment:
        depthStencilAttachment &&
        collectClaim<Texture, TextureView | TextureFormatDepthStencil>(
          depthStencilAttachment,
          claims
        )
    })
  };
  return createWithResourceInputs(owner, claims, resolvedProps, create);
}

function collectClaim<R extends Resource, P>(
  input: ResourceInput<R> | P,
  claims: Set<Resource>
): R | P {
  const {value, claim} = Resource.inspectInput<R, P>(input);
  if (claim) claims.add(claim);
  return value;
}
