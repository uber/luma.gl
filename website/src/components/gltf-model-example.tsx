// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import React from 'react';
import type {LightingProps} from '@luma.gl/shaders/modules';
import {MaterialPanel} from '../../../examples/tutorials/hello-gltf/material-panel';
import {prepareMaterialViewer} from '../../../examples/tutorials/hello-gltf/material-viewer';
import {
  getGLTFModelOptions,
  selectGLTFModelOption,
  type GLTFModelSource
} from '../../../examples/tutorials/hello-gltf/model-options';
import {LumaExample} from '../react-luma';
import type {WebsiteExampleProps} from './website-example-props';

const exampleConfig = {};

type Props = WebsiteExampleProps &
  GLTFModelSource & {
    title?: string;
    animate?: boolean;
    materialVariant?: string;
    showVariants?: boolean;
    showEnvironmentLighting?: boolean;
    lighting?: LightingProps;
  };

type State = {url: string; viewer?: ReturnType<typeof prepareMaterialViewer>};

/** MDX adapter for the TypeScript example. The page owns the lifetime of the asset request. */
export class GLTFModelExample extends React.Component<Props, State> {
  state: State = {url: ''};
  private viewer?: ReturnType<typeof prepareMaterialViewer>;
  private readonly panel = new MaterialPanel(() => ({
    models: this.models,
    modelUrl: this.state.url,
    materialVariant: this.props.materialVariant,
    showVariants: this.props.showVariants,
    showEnvironmentLighting: this.props.showEnvironmentLighting,
    selectModel: url => this.openModel(url)
  }));

  private get models() {
    return getGLTFModelOptions(this.props.models, this.props.modelUrl);
  }

  componentDidMount(): void {
    this.openModel(this.models[0]?.url || '');
  }

  componentDidUpdate(previous: Props, previousState: State): void {
    if (previous === this.props && previousState.url === this.state.url) return;
    const url = selectGLTFModelOption(this.models, this.state.url)?.url || '';
    if (
      url !== this.state.url ||
      previous.embedded !== this.props.embedded ||
      previous.animate !== this.props.animate ||
      previous.showEnvironmentLighting !== this.props.showEnvironmentLighting
    ) {
      this.openModel(url);
    } else {
      this.panel.update(previous.materialVariant !== this.props.materialVariant);
    }
  }

  componentWillUnmount(): void {
    this.viewer?.close();
  }

  private openModel(url: string): void {
    this.viewer?.close();
    const page = this;
    this.viewer = url
      ? prepareMaterialViewer(
          url,
          {
            embedded: this.props.embedded,
            animate: this.props.animate ?? false,
            studioLighting: this.props.showEnvironmentLighting,
            get lighting() {
              return page.props.lighting;
            }
          },
          this.panel
        )
      : undefined;
    this.setState({url, viewer: this.viewer});
  }

  render(): React.ReactNode {
    const {
      modelUrl,
      models,
      animate,
      materialVariant,
      showVariants,
      showEnvironmentLighting,
      lighting,
      title = 'glTF model',
      ...display
    } = this.props;
    const {url, viewer} = this.state;
    if (!this.models.length) return null;
    return (
      <LumaExample
        {...display}
        id="hello-gltf"
        title={title}
        directory="tutorials"
        loadTemplate={viewer?.loadTemplate}
        config={exampleConfig}
        canvasContextProfile="high-dynamic-range"
      >
        <div ref={this.panel.mount} />
        {this.props.children}
        <GLTFSampleViewerLink modelUrl={url} />
      </LumaExample>
    );
  }
}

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
