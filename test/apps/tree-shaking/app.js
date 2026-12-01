/* eslint-disable no-var, max-statements */
import {glsl} from '@luma.gl/core/api';
import {GL} from '@luma.gl/core/webgl-constants';
// eslint-disable-next-line
import {AnimationLoop, Cube} from '@luma.gl/engine/api';
import {createTestContext} from '@luma.gl/core/test-utils';
import {Matrix4, radians} from '@math.gl/core/matrix';

const SIDE = 256;

const animationFrame = new AnimationLoop()
  .context(() => createTestContext({canvas: 'render-canvas'}))
  .init(({gl}) => {
    gl.clearColor(1, 1, 1, 1);
    gl.clearDepth(1);
    gl.enable(GL.DEPTH_TEST);
    gl.depthFunc(GL.LEQUAL);

    return {cube: makeInstancedCube(gl)};
  })
  .frame(({gl, tick, aspect, cube}) => {
    gl.clear(GL.COLOR_BUFFER_BIT | GL.DEPTH_BUFFER_BIT);

    cube
      .setUniforms({
        uTime: tick * 0.1,
        uModel: new Matrix4().rotateX(tick * 0.01).rotateY(tick * 0.013),
        uView: new Matrix4().lookAt({
          center: [0, 0, 0],
          eye: [
            (Math.cos(tick * 0.005) * SIDE) / 2,
            (Math.sin(tick * 0.006) * SIDE) / 2,
            ((Math.sin(tick * 0.0035) + 1) * SIDE) / 4 + 32
          ]
        }),
        uProjection: new Matrix4().perspective({fovy: radians(60), aspect, near: 1, far: 2048.0})
      })
      .draw();
  });

function makeInstancedCube(gl) {
  let offsets = [];
  for (let i = 0; i < SIDE; i++) {
    const x = ((-SIDE + 1) * 3) / 2 + i * 3;
    for (let j = 0; j < SIDE; j++) {
      const y = ((-SIDE + 1) * 3) / 2 + j * 3;
      offsets.push(x, y);
    }
  }
  offsets = new Float32Array(offsets);

  const colors = new Float32Array(SIDE * SIDE * 3).map(() => Math.random() * 0.75 + 0.25);

  return new Cube(gl, {
    isInstanced: true,
    instanceCount: SIDE * SIDE,
    attributes: {
      instanceOffsets: {value: offsets, size: 2, divisor: 1},
      instanceColors: {value: colors, size: 3, divisor: 1}
    },
    vs: /* glsl */ `\
in vec3 positions;
in vec3 normals;
in vec2 instanceOffsets;
in vec3 instanceColors;

uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProjection;
uniform float uTime;

out vec3 color;
out vec3 normal;

void main(void) {
  float d = length(instanceOffsets);
  vec4 offset = vec4(instanceOffsets, sin((uTime + d) * 0.1) * 16.0, 0);
  gl_Position = uProjection * uView * (uModel * vec4(positions, 1.0) + offset);

  normal = vec3(uModel * vec4(normals, 1.0));
  color = instanceColors;
}
`,
    fs: /* glsl */ `\
precision highp float;

in vec3 color;
in vec3 normal;

void main(void) {
  float d = abs(dot(normalize(normal), normalize(vec3(1,1,2))));
  gl_FragColor = vec4(d * color,1);
}
`
  });
}

export default animationFrame;

if (typeof window !== 'undefined') {
  window.app = animationFrame;
}
