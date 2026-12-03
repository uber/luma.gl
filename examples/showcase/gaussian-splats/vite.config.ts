import {resolve} from 'node:path';
import {defineConfig} from 'vite';

const workspaceRoot = resolve(__dirname, '../../..');
const localLoadersRoot = process.env.VITE_LOADERS_GL_ROOT;

const alias = {
  '@luma.gl/graph/arrow/adapters': `${workspaceRoot}/modules/graph/src/arrow/adapters.ts`,
  '@luma.gl/graph/arrow': `${workspaceRoot}/modules/graph/src/arrow`,
  '@luma.gl/engine/arrow': `${workspaceRoot}/modules/engine/src/arrow`,
  '@luma.gl/core': `${__dirname}/../../../modules/core/src`,
  '@luma.gl/engine/models': `${__dirname}/../../../modules/engine/src/models`,
  '@luma.gl/engine/physics': `${__dirname}/../../../modules/engine/src/graph/physics`,
  '@luma.gl/engine/tables': `${__dirname}/../../../modules/engine/src/graph/tables`,
  '@luma.gl/engine/text/fonts': `${__dirname}/../../../modules/engine/src/text/fonts`,
  '@luma.gl/engine/text/3d': `${__dirname}/../../../modules/engine/src/text/text-3d`,
  '@luma.gl/engine/text/experimental': `${__dirname}/../../../modules/engine/src/text/experimental.ts`,
  '@luma.gl/engine/text': `${__dirname}/../../../modules/engine/src/text`,
  '@luma.gl/engine/effects': `${__dirname}/../../../modules/engine/src/effects`,
  '@luma.gl/engine': `${__dirname}/../../../modules/engine/src`,
  '@luma.gl/shaders': `${__dirname}/../../../modules/shaders/src`,
  '@luma.gl/engine/splats': `${__dirname}/../../../modules/engine/src/splats`,
  '@luma.gl/graph/gpu-simple-graph/cpu': `${__dirname}/../../../modules/graph/src/gpu-simple-graph/operations/cpu`,
  '@luma.gl/graph/gpu-simple-graph/webgl': `${__dirname}/../../../modules/graph/src/gpu-simple-graph/operations/webgl`,
  '@luma.gl/graph/gpu-simple-graph/webgpu': `${__dirname}/../../../modules/graph/src/gpu-simple-graph/operations/webgpu`,
  '@luma.gl/graph/gpu-simple-graph': `${__dirname}/../../../modules/graph/src/gpu-simple-graph`,
  '@luma.gl/graph': `${__dirname}/../../../modules/graph/src`,
  '@luma.gl/core/webgl-constants': `${__dirname}/../../../modules/core/src/webgl-constants`,
  '@luma.gl/core/webgl': `${__dirname}/../../../modules/core/src/webgl`,
  '@luma.gl/core/webgpu': `${__dirname}/../../../modules/core/src/webgpu`
};

export default defineConfig(({mode}) => ({
  publicDir: process.env.BONSAI_PUBLIC_DIR ?? 'public',
  resolve: {alias},
  build: {
    rolldownOptions: {
      input: {
        ...(mode === 'reconstruction' ? {} : {showcase: resolve(__dirname, 'index.html')}),
        reconstruction: resolve(__dirname, 'reconstruction/index.html')
      }
    }
  },
  plugins: [
    {
      name: 'gaussian-splats-watch-workspace-source',
      configureServer(server) {
        server.watcher.add([
          resolve(workspaceRoot, 'modules/engine/src/splats'),
          resolve(workspaceRoot, 'modules/engine/src/arrow')
        ]);
        if (localLoadersRoot) {
          server.watcher.add([
            resolve(localLoadersRoot, 'modules/core/src'),
            resolve(localLoadersRoot, 'modules/ply/src'),
            resolve(localLoadersRoot, 'modules/splats/src')
          ]);
        }
      }
    }
  ],
  server: {
    open: true,
    ...(localLoadersRoot ? {fs: {allow: [workspaceRoot, resolve(localLoadersRoot)]}} : {})
  }
}));
