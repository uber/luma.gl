// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Resource, type ResourceInput} from './resource';
import type {Device} from '../device';
import type {SamplerProps as ShaderSamplerProps} from '@luma.gl/shaders/types';
import {DeviceResource, DeviceResourceProps} from './device-resource';

/** Edge values sampling mode */
export type SamplerAddressMode = 'clamp-to-edge' | 'repeat' | 'mirror-repeat';

/** Sampler filtering mode */
export type SamplerFilterMode = 'nearest' | 'linear';
export type SamplerProps = DeviceResourceProps &
  ShaderSamplerProps & {
    /** Assign an owner now or let the first successful bare texture attachment claim this sampler. */
    owner?: Resource | 'first-parent';
  };

export type SamplerParameters = Omit<SamplerProps, keyof DeviceResourceProps | 'owner'>;

/** Immutable Sampler object */
export abstract class Sampler extends DeviceResource<Omit<SamplerProps, 'owner'>> {
  static override defaultProps: Required<Omit<SamplerProps, 'owner'>> = {
    ...DeviceResource.defaultProps,
    type: 'color-sampler',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
    addressModeW: 'clamp-to-edge',
    magFilter: 'nearest',
    minFilter: 'nearest',
    mipmapFilter: 'none',
    lodMinClamp: 0,
    lodMaxClamp: 32, // Per WebGPU spec
    compare: 'less-equal',
    maxAnisotropy: 1
  };

  override get [Symbol.toStringTag](): string {
    return 'Sampler';
  }

  constructor(device: Device, props: SamplerProps) {
    props = Sampler.normalizeProps(device, props);
    super(device, props, Sampler.defaultProps);
  }

  protected static normalizeProps(device: Device, props: SamplerProps): SamplerProps {
    return props;
  }
}

/** Replace a texture's sampler, owning only samplers created from properties. @internal */
export function setTextureSampler(
  texture: DeviceResource & {sampler: Sampler},
  input: ResourceInput<Sampler> | SamplerProps,
  apply?: (sampler: Sampler) => void
): void {
  const {value, claim} = Resource.inspectInput<Sampler, SamplerProps>(input, texture);
  const supplied = value instanceof Sampler;
  const next = supplied ? value : texture.device.createSampler(value);
  const shouldOwn = !supplied || Boolean(claim || (input === next && next._firstParentPending));
  try {
    if (shouldOwn) next._validateOwner(texture);
    apply?.call(texture, next);
    const previous = texture.sampler;
    if (previous !== next && previous?.owner === texture) previous.destroy();
    if (shouldOwn) texture.takeOwnershipOf(next);
    texture.sampler = next;
  } catch (error) {
    if (!supplied) next.destroy();
    throw error;
  }
}
