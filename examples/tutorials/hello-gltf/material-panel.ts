// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {GLTFScenegraphs} from '@luma.gl/engine/gltf';
import {ModelNode} from '@luma.gl/engine/scenegraph';
import type {GLTFModelOption} from './model-options';

/** Controls mounted in the material viewer's Info pane. */
export class MaterialPanel {
  private host: HTMLElement | null = null;
  private scene?: GLTFScenegraphs;
  private environmentLighting = true;
  private variant = '';

  constructor(
    private readonly getOptions: () => {
      models: readonly GLTFModelOption[];
      modelUrl: string;
      selectModel: (url: string) => void;
      showEnvironmentLighting?: boolean;
      showVariants?: boolean;
      materialVariant?: string;
    }
  ) {}

  /** A closed or remounted infobox can detach independently of the scene. */
  mount = (host: HTMLElement | null): void => {
    this.host?.replaceChildren();
    this.host = host;
    host?.classList.add('control-card', 'material-settings');
    this.render();
  };

  attachScene = (scene: GLTFScenegraphs): void => {
    this.scene = scene;
    this.variant = this.getOptions().materialVariant || '';
    this.selectVariant(this.variant);
    this.render();
  };

  detachScene = (scene: GLTFScenegraphs): void => {
    if (this.scene === scene) {
      this.scene = undefined;
      this.render();
    }
  };

  /** Refresh controls after the host changes the available models or initial variant. */
  update(resetVariant: boolean): void {
    if (resetVariant) this.selectVariant(this.getOptions().materialVariant || '');
    this.render();
  }

  private selectVariant(name: string): void {
    this.variant = name;
    if (name) this.scene?.variants.selectVariant(name);
    else this.scene?.variants.resetVariant();
    this.applyLighting();
  }

  private applyLighting(): void {
    if (!this.getOptions().showEnvironmentLighting || !this.scene) return;
    const materials = new Set(this.scene.materials);
    for (const scene of this.scene.scenes) {
      scene.traverse(node => {
        if (node instanceof ModelNode && node.model.material) materials.add(node.model.material);
      });
    }
    for (const material of materials) {
      material.setProps({pbrMaterial: {IBLenabled: this.environmentLighting}});
    }
  }

  private render(): void {
    const host = this.host;
    if (!host) return;
    host.replaceChildren();
    const {models, modelUrl, selectModel, showEnvironmentLighting, showVariants} =
      this.getOptions();
    if (models.length > 1) {
      addSelect(
        host,
        'Sample model',
        models.map(model => [model.name, model.url]),
        modelUrl,
        selectModel
      );
    }
    if (showEnvironmentLighting) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = this.environmentLighting;
      input.onchange = () => {
        this.environmentLighting = input.checked;
        this.applyLighting();
      };
      const label = document.createElement('label');
      label.className = 'toggle';
      label.append('Environment lighting', input);
      host.append(label);
    }
    const names = this.scene?.variants.names;
    if (showVariants && names?.length) {
      addSelect(
        host,
        'Material variant',
        [['Original', ''], ...names.map((name): [string, string] => [name, name])],
        this.variant,
        name => this.selectVariant(name)
      );
    }
  }
}

function addSelect(
  host: HTMLElement,
  title: string,
  choices: [string, string][],
  value: string,
  change: (value: string) => void
): void {
  const label = document.createElement('label');
  const select = document.createElement('select');
  for (const [name, id] of choices) select.add(new Option(name, id));
  select.value = value;
  select.onchange = () => change(select.value);
  label.append(title + ' ', select);
  host.append(label);
}
