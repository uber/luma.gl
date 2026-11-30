// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  ExamplePanelManager,
  makeExamplePanelHostHtml,
  makeHtmlCustomPanel
} from '../../example-panels';
import {VOLUME_LAB_DEFAULT_THRESHOLD, type VolumeLabDataset} from './volume-lab-data';
import type {VolumeLabAnalysisStatus} from './volume-lab-engine';
import type {VolumeLabDisplayMode, VolumeLabDisplaySettings} from './volume-lab-renderer';

export const VOLUME_LAB_INFO_HTML = makeExamplePanelHostHtml();

type VolumeLabEncodingStats = {
  nodeCount: number;
  computePassCount: number;
  cpuEncodeTimeMilliseconds: number;
};

type VolumeLabUserInterfaceProps = {
  dataset: VolumeLabDataset;
  residentByteLength: number;
  nodeCount: number;
  initialSettings: VolumeLabDisplaySettings;
  onThresholdChange: (threshold: number) => void;
  onSettingsChange: (settings: VolumeLabDisplaySettings) => void;
};

/** Owns the controls and compact readback status for the GPU Volume Algorithms volume lab. */
export class VolumeLabUserInterface {
  readonly panels: ExamplePanelManager;

  private readonly props: VolumeLabUserInterfaceProps;
  private settings: VolumeLabDisplaySettings;
  private statusElement: HTMLElement | null = null;
  private encodeElement: HTMLElement | null = null;
  private thresholdDebounce: ReturnType<typeof setTimeout> | null = null;

  constructor(props: VolumeLabUserInterfaceProps) {
    this.props = props;
    this.settings = props.initialSettings;
    this.panels = new ExamplePanelManager({
      panel: makeHtmlCustomPanel({
        id: 'lucim-volume-lab-controls',
        title: 'GPU Volume Algorithms Volume Lab',
        html: this.getControlsHtml(),
        onRender: root => this.attachControls(root)
      })
    });
  }

  mount(): void {
    this.panels.mount();
  }

  finalize(): void {
    if (this.thresholdDebounce) clearTimeout(this.thresholdDebounce);
    this.panels.finalize();
  }

  updateEncoding(stats: VolumeLabEncodingStats): void {
    if (!this.encodeElement) return;
    this.encodeElement.textContent =
      `${stats.nodeCount} nodes · ${stats.computePassCount} compute passes · ` +
      `${stats.cpuEncodeTimeMilliseconds.toFixed(2)} ms CPU encode`;
  }

  updateAnalysisStatus(status: VolumeLabAnalysisStatus): void {
    if (!this.statusElement) return;
    const convergence = status.converged ? 'converged' : 'failed closed';
    const overflow = status.regionOverflow ? 'capacity overflow' : 'capacity safe';
    this.statusElement.innerHTML =
      `<strong>${convergence}</strong> in ${status.iterationCount} rounds · ${overflow}<br />` +
      'Only convergence, iteration, and overflow scalars were read back.';
  }

  private attachControls(root: HTMLElement): void {
    this.statusElement = root.querySelector('[data-volume-status]');
    this.encodeElement = root.querySelector('[data-volume-encode]');
    const threshold = getInput(root, '[data-volume-threshold]');
    const thresholdValue = getElement(root, '[data-volume-threshold-value]');
    threshold.addEventListener('input', () => {
      thresholdValue.textContent = `${Number(threshold.value).toFixed(0)} HU`;
      if (this.thresholdDebounce) clearTimeout(this.thresholdDebounce);
      this.thresholdDebounce = setTimeout(() => {
        this.thresholdDebounce = null;
        this.props.onThresholdChange(Number(threshold.value));
      }, 90);
    });

    const mode = root.querySelector<HTMLSelectElement>('[data-volume-mode]');
    mode?.addEventListener('change', () => {
      this.updateSettings({mode: mode.value as VolumeLabDisplayMode});
    });
    this.attachNumberControl(root, 'window-center', value =>
      this.updateSettings({windowCenter: value})
    );
    this.attachNumberControl(root, 'window-width', value =>
      this.updateSettings({windowWidth: value})
    );
    this.attachNumberControl(root, 'overlay-opacity', value =>
      this.updateSettings({overlayOpacity: value})
    );
    this.attachNumberControl(root, 'minimum-region', value =>
      this.updateSettings({minimumRegionVoxels: value})
    );
    this.attachSliceControl(root, 'slice-x', 0);
    this.attachSliceControl(root, 'slice-y', 1);
    this.attachSliceControl(root, 'slice-z', 2);
    root.querySelector('[data-volume-reset-slices]')?.addEventListener('click', () => {
      const {width, height, depth} = this.props.dataset.metadata;
      const slices: [number, number, number] = [
        Math.floor(width / 2),
        Math.floor(height / 2),
        Math.floor(depth / 2)
      ];
      this.updateSettings({slices});
      for (const [index, axis] of (['x', 'y', 'z'] as const).entries()) {
        const value = slices[index]!;
        const input = getInput(root, `[data-volume-slice-${axis}]`);
        input.value = String(value);
        getElement(root, `[data-volume-slice-${axis}-value]`).textContent = String(value);
      }
    });
  }

  private updateSettings(settings: Partial<VolumeLabDisplaySettings>): void {
    this.settings = {...this.settings, ...settings};
    this.props.onSettingsChange(this.settings);
  }

  private attachNumberControl(
    root: HTMLElement,
    name: string,
    update: (value: number) => void
  ): void {
    const input = getInput(root, `[data-volume-${name}]`);
    const output = getElement(root, `[data-volume-${name}-value]`);
    input.addEventListener('input', () => {
      const value = Number(input.value);
      output.textContent = name === 'overlay-opacity' ? value.toFixed(2) : value.toFixed(0);
      update(value);
    });
  }

  private attachSliceControl(root: HTMLElement, name: string, axis: 0 | 1 | 2): void {
    const input = getInput(root, `[data-volume-${name}]`);
    const output = getElement(root, `[data-volume-${name}-value]`);
    input.addEventListener('input', () => {
      const slices: [number, number, number] = [...this.settings.slices];
      slices[axis] = Number(input.value);
      output.textContent = input.value;
      this.updateSettings({slices});
    });
  }

  private getControlsHtml(): string {
    const {width, height, depth, spacing} = this.props.dataset.metadata;
    const [sliceX, sliceY, sliceZ] = this.settings.slices;
    return `
      <style>
        [data-lucim-volume-lab] { color: #d9eff5; font: 12px/1.4 system-ui, sans-serif; }
        [data-lucim-volume-lab] .volume-intro { color: #9fc4ce; margin: 0 0 12px; }
        [data-lucim-volume-lab] .volume-views { color: #71d8e8; font-size: 11px; letter-spacing: .04em; margin-bottom: 12px; text-transform: uppercase; }
        [data-lucim-volume-lab] label { display: grid; gap: 4px; margin: 9px 0; }
        [data-lucim-volume-lab] label span { display: flex; justify-content: space-between; }
        [data-lucim-volume-lab] input, [data-lucim-volume-lab] select, [data-lucim-volume-lab] button { width: 100%; }
        [data-lucim-volume-lab] select, [data-lucim-volume-lab] button { background: #102633; border: 1px solid #2c5662; border-radius: 4px; color: #d9eff5; padding: 6px; }
        [data-lucim-volume-lab] .volume-card { background: rgba(7, 24, 34, .78); border: 1px solid #214652; border-radius: 6px; margin-top: 10px; padding: 8px; }
        [data-lucim-volume-lab] .volume-card strong { color: #7fe7f2; }
      </style>
      <div data-lucim-volume-lab>
        <p class="volume-intro">Synthetic, non-diagnostic CT-like density. Persistent values, masks, labels, and region rows remain GPU-resident.</p>
        <div class="volume-views">Axial · Coronal · Sagittal</div>
        <label><span>Display</span><select data-volume-mode>
          <option value="anatomy">Anatomy</option>
          <option value="threshold">Threshold</option>
          <option value="components" selected>Components</option>
        </select></label>
        ${makeRangeControl('threshold', 'Density threshold', -900, 1200, 10, VOLUME_LAB_DEFAULT_THRESHOLD, `${VOLUME_LAB_DEFAULT_THRESHOLD} HU`)}
        ${makeRangeControl('window-center', 'Window center', -700, 600, 10, this.settings.windowCenter, String(this.settings.windowCenter))}
        ${makeRangeControl('window-width', 'Window width', 100, 2200, 25, this.settings.windowWidth, String(this.settings.windowWidth))}
        ${makeRangeControl('overlay-opacity', 'Overlay opacity', 0, 1, 0.02, this.settings.overlayOpacity, this.settings.overlayOpacity.toFixed(2))}
        ${makeRangeControl('minimum-region', 'Minimum component voxels', 1, Math.min(4096, width * height * depth), 1, this.settings.minimumRegionVoxels, String(this.settings.minimumRegionVoxels))}
        ${makeRangeControl('slice-x', 'Sagittal X', 0, width - 1, 1, sliceX, String(sliceX))}
        ${makeRangeControl('slice-y', 'Coronal Y', 0, height - 1, 1, sliceY, String(sliceY))}
        ${makeRangeControl('slice-z', 'Axial Z', 0, depth - 1, 1, sliceZ, String(sliceZ))}
        <button type="button" data-volume-reset-slices>Center all slices</button>
        <div class="volume-card"><strong>${width} × ${height} × ${depth}</strong> voxels · ${spacing.join(' × ')} mm<br />${formatBytes(this.props.residentByteLength)} GPU buffers and segmentation scratch · ${this.props.nodeCount} segmentation nodes</div>
        <div class="volume-card" data-volume-encode>Analysis queued</div>
        <div class="volume-card" data-volume-status>Waiting for compact GPU status</div>
      </div>`;
  }
}

function makeRangeControl(
  name: string,
  label: string,
  minimum: number,
  maximum: number,
  step: number,
  value: number,
  displayValue: string
): string {
  return `<label><span>${label}<output data-volume-${name}-value>${displayValue}</output></span><input data-volume-${name} type="range" min="${minimum}" max="${maximum}" step="${step}" value="${value}" /></label>`;
}

function getInput(root: HTMLElement, selector: string): HTMLInputElement {
  const element = root.querySelector<HTMLInputElement>(selector);
  if (!element) throw new Error(`Missing GPU Volume Algorithms Volume Lab input ${selector}`);
  return element;
}

function getElement(root: HTMLElement, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing GPU Volume Algorithms Volume Lab element ${selector}`);
  return element;
}

function formatBytes(byteLength: number): string {
  return `${(byteLength / 1024 ** 2).toFixed(1)} MiB`;
}
