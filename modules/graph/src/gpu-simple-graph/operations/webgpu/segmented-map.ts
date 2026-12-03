// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {Buffer} from '@luma.gl/core/api';
import {Kernel} from '../../../execution/compute/kernel';
import {OperationHandler} from '../../operation/operation';
import {GPUDataEvaluator} from '../../operation/gpu-data-evaluator';
import {getWebGPUDispatchLayout, getWebGPUDispatchRowIndex} from './common/dispatch';
import {
  getInputBinding,
  getOutputBinding,
  getOutputWriter,
  RANDOM_ACCESS_WORKGROUP_SIZE,
  getTableAccessor
} from './common/random-access-transform';

export const segmentedMap: OperationHandler<{
  segments: GPUDataEvaluator;
  vertexCount: number;
}> = async ({inputs, output, target}) => {
  const {segments} = inputs;
  const bindings = segments.isConstant ? [] : [{name: 'segments', input: segments, index: 0}];
  const dispatchLayout = getWebGPUDispatchLayout(
    Math.ceil(output.length / RANDOM_ACCESS_WORKGROUP_SIZE),
    target.device.limits.maxComputeWorkgroupsPerDimension
  );
  const source = /* wgsl */ `
${bindings.map(({name, input, index}) => getInputBinding(name, input, index)).join('\n')}
${getTableAccessor('segments', segments, 'uint32')}
${getOutputBinding(output, bindings.length)}
${getOutputWriter(output)}
${getSegmentedMapFunction(segments.length)}

@compute @workgroup_size(${RANDOM_ACCESS_WORKGROUP_SIZE}) fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_id) localId: vec3<u32>
) {
  let rowIndex = ${getWebGPUDispatchRowIndex(dispatchLayout, RANDOM_ACCESS_WORKGROUP_SIZE)};
  if (rowIndex >= ${output.length}u) {
    return;
  }

  let result = segmented_map(rowIndex);
  write_result(rowIndex, result);
}
`;

  const kernel = new Kernel(target.device, {
    source,
    shaderLayout: {
      bindings: [
        ...bindings.map(({name, index}) => ({
          name,
          type: 'storage' as const,
          group: 0,
          location: index
        })),
        {name: 'result', type: 'storage' as const, group: 0, location: bindings.length}
      ]
    }
  });

  const computationBindings: Record<string, Buffer> = Object.fromEntries(
    bindings.map(({name, input}) => [name, input.buffer])
  );
  computationBindings['result'] = target;
  const kernelBindings = computationBindings;

  const computePass = target.device.beginComputePass({});
  kernel.dispatch(computePass, {
    bindings: kernelBindings,
    x: dispatchLayout.x,
    y: dispatchLayout.y,
    z: dispatchLayout.z
  });
  computePass.end();
  target.device.submit();
  kernel.destroy();
  return {success: true};
};

function getSegmentedMapFunction(segmentsLength: number): string {
  return `fn segmented_map(vertexIndex: u32) -> array<u32, 2> {
  var low = 0i;
  var high = ${segmentsLength}i;
  while (low < high) {
    let mid = low + (high - low) / 2i;
    let midStart = read_segments(u32(mid))[0];
    if (midStart <= vertexIndex) {
      low = mid + 1i;
    } else {
      high = mid;
    }
  }

  let segmentIndex = u32(max(low - 1i, 0i));
  let segmentStart = read_segments(segmentIndex)[0];
  return array<u32, 2>(segmentIndex, vertexIndex - segmentStart);
}`;
}
