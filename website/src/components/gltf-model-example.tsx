// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {AnimationProps} from '@luma.gl/engine/api';
import type {GLTFScenegraphs, GLTFWithBuffers} from '@luma.gl/engine/gltf';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import {LumaExample} from '../react-luma';
import type {WebsiteExampleProps} from './website-example-props';
import {
  getGLTFModelOptions,
  selectGLTFModelOption,
  type GLTFModelSource
} from './gltf-model-options';

const exampleConfig = {};

/** Start the selected model during page hydration and retain its CPU data across device changes. */
function useModelAsset(modelUrl: string, embedded?: boolean) {
  const [request, setRequest] = useState<{url: string; data: Promise<GLTFWithBuffers>; signal: AbortSignal}>();
  useEffect(() => {
    if (!modelUrl) return;
    const controller = new AbortController();
    const mobile = embedded && window.matchMedia('(pointer: coarse)').matches;
    const asset = import('../../../examples/tutorials/hello-gltf/load-gltf-asset').then(
      ({loadGLTFAsset}) =>
        loadGLTFAsset(modelUrl, {
          signal: controller.signal,
          gltf: {
            excludeExtensions: ['KHR_texture_transform'],
            ...(mobile ? {streamGLB: true, maxTextureDimension: 1024} : {})
          }
        })
    );
    // A load can fail before a device is ready to display the original rejection.
    void asset.catch(() => {});
    setRequest({url: modelUrl, data: asset, signal: controller.signal});
    return () => controller.abort();
  }, [modelUrl, embedded]);
  return request?.url === modelUrl ? request : undefined;
}

/** Focused viewer: pass an explicit asset URL or a curated subset of Khronos sample names. */
export const GLTFModelExample: React.FC<
  WebsiteExampleProps &
    GLTFModelSource & {
      title?: string;
      animate?: boolean;
      materialVariant?: string;
      showVariants?: boolean;
      showEnvironmentLighting?: boolean;
      lighting?: import('@luma.gl/shaders/modules').LightingProps;
    }
> = ({
  modelUrl: sourceModelUrl,
  models,
  title = 'glTF model',
  animate = false,
  materialVariant,
  showVariants,
  showEnvironmentLighting = false,
  lighting,
  ...props
}) => {
  const [environmentLighting, setEnvironmentLighting] = useState(true);
  const lightingRef = useRef(lighting);
  useEffect(() => {
    lightingRef.current = lighting;
  }, [lighting]);
  const embedded = props.embedded;
  const modelOptions = useMemo(
    () => getGLTFModelOptions(models, sourceModelUrl),
    [models, sourceModelUrl]
  );
  const [selectedModelUrl, setSelectedModelUrl] = useState('');
  const selectedModel = selectGLTFModelOption(modelOptions, selectedModelUrl);
  const modelUrl = selectedModel?.url || '';
  const asset = useModelAsset(modelUrl, embedded);
  const [loadedModel, setLoadedModel] = useState<{
    modelUrl: string;
    scenegraphs: GLTFScenegraphs;
  } | null>(null);
  const [selectedVariant, setSelectedVariant] = useState(materialVariant || '');
  const scenegraphs = loadedModel?.modelUrl === modelUrl ? loadedModel.scenegraphs : null;

  useEffect(() => {
    if (!scenegraphs) {
      return;
    }
    if (materialVariant) {
      scenegraphs.variants.selectVariant(materialVariant);
    } else {
      scenegraphs.variants.resetVariant();
    }
    setSelectedVariant(materialVariant || '');
  }, [materialVariant, scenegraphs]);

  useEffect(() => {
    if (!showEnvironmentLighting || !scenegraphs) return;
    const materials = new Set(scenegraphs.materials);
    for (const scene of scenegraphs.scenes) {
      scene.traverse(node => {
        if (node instanceof ModelNode && node.model.material) materials.add(node.model.material);
      });
    }
    for (const material of materials) {
      material.setProps({pbrMaterial: {IBLenabled: environmentLighting}});
    }
  }, [scenegraphs, showEnvironmentLighting, environmentLighting, selectedVariant, materialVariant]);

  const loadModelTemplate = useMemo(
    () => async () => {
      const [{default: GLTFViewer}, Spinner] = await Promise.all([
        import('../../../examples/tutorials/hello-gltf/app'),
        embedded
          ? import('@luma.gl/engine/models').then(module => module.Spinner3DModel)
          : undefined
      ]);
      return {
        default: class extends GLTFViewer {
          constructor(animationProps: AnimationProps) {
            super(animationProps, {
              modelUrl,
              animate,
              comparisonView: embedded,
              studioLighting: showEnvironmentLighting,
              get lighting() {
                return lightingRef.current;
              },
              createLoadingModel: Spinner ? device => new Spinner(device) : undefined,
              asset,
              onLoad: loadedScenegraphs =>
                setLoadedModel({modelUrl, scenegraphs: loadedScenegraphs}),
              onUnload: unloadedScenegraphs =>
                setLoadedModel(current =>
                  current?.scenegraphs === unloadedScenegraphs ? null : current
                )
            });
          }
        }
      };
    },
    [asset, modelUrl, animate, embedded, showEnvironmentLighting]
  );

  if (!selectedModel) {
    return null;
  }

  return (
    <>
      {showEnvironmentLighting && (
        <label className="margin-bottom--sm">
          <input
            type="checkbox"
            checked={environmentLighting}
            onChange={event => setEnvironmentLighting(event.target.checked)}
          />{' '}
          Environment lighting
        </label>
      )}
      {modelOptions.length > 1 ? (
        <div className="margin-bottom--sm">
          <label>
            Sample model{' '}
            <select value={modelUrl} onChange={event => setSelectedModelUrl(event.target.value)}>
              {modelOptions.map(model => (
                <option key={model.url} value={model.url}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      {showVariants && scenegraphs && scenegraphs.variants.names.length > 0 ? (
        <div className="margin-bottom--sm">
          <label>
            Material variant{' '}
            <select
              value={selectedVariant}
              onChange={event => {
                const variantName = event.target.value;
                if (variantName) {
                  scenegraphs.variants.selectVariant(variantName);
                } else {
                  scenegraphs.variants.resetVariant();
                }
                setSelectedVariant(variantName);
              }}
            >
              <option value="">Original</option>
              {scenegraphs.variants.names.map(variantName => (
                <option key={variantName} value={variantName}>
                  {variantName}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
      <LumaExample
        key={modelUrl}
        id="hello-gltf"
        title={title}
        directory="tutorials"
        loadTemplate={asset ? loadModelTemplate : undefined}
        config={exampleConfig}
        canvasContextProfile="high-dynamic-range"
        {...props}
      >
        {props.children}
        <GLTFSampleViewerLink modelUrl={modelUrl} />
      </LumaExample>
    </>
  );
};

export function GLTFSampleViewerLink({modelUrl}: {modelUrl: string}): React.ReactNode {
  if (!modelUrl.startsWith('https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/')) {
    return null;
  }
  const viewer = new URL('https://github.khronos.org/glTF-Sample-Viewer-Release/');
  viewer.searchParams.set('model', modelUrl);
  return (
    <p>
      <a href={viewer.href} target="_blank" rel="noopener noreferrer">
        Open in Khronos glTF Sample Viewer
      </a>
    </p>
  );
}
