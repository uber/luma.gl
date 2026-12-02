// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {luma, type Device} from '@luma.gl/core/api';
import {cleanEvaluate, GPUDataEvaluator} from '@luma.gl/graph/gpu-simple-graph';
import {webgl2Adapter} from '@luma.gl/core/webgl';
import {webgpuAdapter} from '@luma.gl/core/webgpu';
import {makeShowcaseData} from './arrow-data';
import {evaluateExpression} from './expression';
import {
  makeEvaluatorTableColumn,
  makeSegmentedEvaluatorTableColumn,
  VirtualGPUTableRenderer,
  type TableColumn
} from './table-renderer';
import {
  getExpressionElements,
  getGPGPUShowcaseRoot,
  getRenderedTableElements,
  updateMetadata
} from './app-ui';

// Keep the default workload conservative for browsers while preserving the ten-million-row
// stress case through the rows query parameter.
const DEFAULT_ROW_COUNT = 5_000_000;
const MAXIMUM_ROW_COUNT = 10_000_000;
const EXPRESSION_QUERY_PARAMETER = 'expression';

export type GPGPUShowcaseHandle = {
  destroy: () => void;
};

export type GPGPUShowcaseProps = {
  /** Reuse a caller-owned device, such as the device selected by the website DeviceTabs. */
  device?: Device;
  /** Route expression evaluation through GPUSimpleGraph. */
  useSimpleGraph?: boolean;
};

export function initializeGPGPUShowcase(props: GPGPUShowcaseProps = {}): GPGPUShowcaseHandle {
  getGPGPUShowcaseRoot();

  const evaluationDevicePromise = props.device
    ? Promise.resolve(props.device)
    : createEvaluationDevice();
  const ownsEvaluationDevice = !props.device;
  const elements = getRenderedTableElements();
  const expressionElements = getExpressionElements();
  const requestedExpression = getRequestedExpression();
  let animationFrameId: number | null = null;
  let isDestroyed = false;
  let renderer: VirtualGPUTableRenderer | null = null;
  let submitHandler: ((event: SubmitEvent) => void) | null = null;
  let presetHandler: (() => void) | null = null;
  let beforeUnloadHandler: (() => void) | null = null;

  const destroy = (): void => {
    if (isDestroyed) {
      return;
    }

    isDestroyed = true;
    if (animationFrameId !== null) {
      window.cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
    if (submitHandler) {
      expressionElements.form.removeEventListener('submit', submitHandler);
      submitHandler = null;
    }
    if (presetHandler) {
      expressionElements.preset.removeEventListener('change', presetHandler);
      presetHandler = null;
    }
    if (beforeUnloadHandler) {
      window.removeEventListener('beforeunload', beforeUnloadHandler);
      beforeUnloadHandler = null;
    }
    renderer?.destroy();
    renderer = null;
    if (ownsEvaluationDevice) {
      void evaluationDevicePromise.then(device => device.destroy());
    }
  };

  if (requestedExpression !== null) {
    expressionElements.input.value = requestedExpression;
  }
  presetHandler = () => {
    if (expressionElements.preset.value) {
      expressionElements.input.value = expressionElements.preset.value;
      expressionElements.preset.value = '';
    }
  };
  expressionElements.preset.addEventListener('change', presetHandler);

  animationFrameId = window.requestAnimationFrame(() => {
    animationFrameId = null;
    if (isDestroyed) {
      return;
    }

    const rowCount = getRequestedRowCount(props.useSimpleGraph ? 100_000 : DEFAULT_ROW_COUNT);
    const startedAt = performance.now();
    const data = makeShowcaseData(rowCount);
    updateMetadata({
      rows: formatInteger(data.rowCount),
      columns: formatInteger(data.columns.length),
      metricValues: formatInteger(data.metricValueCount),
      arrowBatches: formatInteger(data.table.batches.length)
    });

    const tableRenderer = new VirtualGPUTableRenderer(elements, data.columns, data.rowCount);
    renderer = tableRenderer;
    tableRenderer.mount();
    expressionElements.runButton.disabled = false;
    submitHandler = event => {
      event.preventDefault();
      if (!renderer || isDestroyed) {
        return;
      }
      void runExpression({
        expression: expressionElements.input.value,
        messageElement: expressionElements.message,
        renderer,
        sourceColumns: data.columns,
        expressionInputs: data.expressionInputs,
        evaluationDevicePromise,
        useSimpleGraph: props.useSimpleGraph ?? false,
        persistExpression: true
      });
    };
    expressionElements.form.addEventListener('submit', submitHandler);

    if (requestedExpression !== null) {
      void runExpression({
        expression: requestedExpression,
        messageElement: expressionElements.message,
        renderer: tableRenderer,
        sourceColumns: data.columns,
        expressionInputs: data.expressionInputs,
        evaluationDevicePromise,
        useSimpleGraph: props.useSimpleGraph ?? false,
        persistExpression: false
      });
    }

    const elapsedMilliseconds = performance.now() - startedAt;
    elements.status.textContent = [
      `${formatInteger(data.rowCount)} Arrow rows`,
      `${formatInteger(data.metricValueCount)} sample metric values`,
      `generated in ${formatDuration(elapsedMilliseconds)}`
    ].join(' · ');

    beforeUnloadHandler = destroy;
    window.addEventListener('beforeunload', beforeUnloadHandler, {once: true});
  });

  return {destroy};
}

async function runExpression({
  expression,
  messageElement,
  renderer,
  sourceColumns,
  expressionInputs,
  evaluationDevicePromise,
  useSimpleGraph,
  persistExpression
}: {
  expression: string;
  messageElement: HTMLElement;
  renderer: VirtualGPUTableRenderer;
  sourceColumns: Parameters<VirtualGPUTableRenderer['setColumns']>[0];
  expressionInputs: Parameters<typeof evaluateExpression>[1];
  evaluationDevicePromise: Promise<Device>;
  useSimpleGraph: boolean;
  persistExpression: boolean;
}): Promise<void> {
  let evaluationStartedAt: number | null = null;
  try {
    const trimmedExpression = expression.trim();
    if (!trimmedExpression) {
      throw new Error('Enter an expression');
    }

    if (persistExpression) {
      setExpressionQueryParameter(trimmedExpression);
    }
    evaluationStartedAt = performance.now();
    messageElement.textContent = 'Evaluating expression...';
    const device = await evaluationDevicePromise;
    const graphResult = useSimpleGraph
      ? await (await import('./simple-graph-expression')).evaluateSimpleGraphExpression(
          device,
          trimmedExpression,
          expressionInputs
        )
      : null;
    const output = graphResult?.output ?? evaluateExpression(trimmedExpression, expressionInputs);
    const graphNodeCount = graphResult?.nodeCount ?? null;
    if (!useSimpleGraph) {
      await cleanEvaluate(device, {...expressionInputs, output});
    }

    try {
      const outputColumn = await makeOutputTableColumn(output, renderer.rowCount, sourceColumns);
      renderer.setColumns([...sourceColumns, outputColumn], graphResult?.destroy);
    } catch (error) {
      graphResult?.destroy();
      throw error;
    }
    renderer.scrollToLastColumn();
    messageElement.textContent = `output = ${output} · ${graphNodeCount === null ? '' : `${graphNodeCount} graph nodes · `}evaluated in ${formatDuration(performance.now() - evaluationStartedAt)}`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    messageElement.textContent =
      evaluationStartedAt === null
        ? message
        : `${message} · failed after ${formatDuration(performance.now() - evaluationStartedAt)}`;
  }
}

async function makeOutputTableColumn(
  output: GPUDataEvaluator,
  rowCount: number,
  sourceColumns: TableColumn[]
): Promise<TableColumn> {
  if (output.length === rowCount) {
    return makeEvaluatorTableColumn('output', formatEvaluatorType(output), output);
  }
  if (output.length > rowCount) {
    const metricStartIndices = getMetricStartIndicesEvaluator(sourceColumns);
    await validateMetricSegmentedOutput(output, metricStartIndices, rowCount);
    return makeSegmentedEvaluatorTableColumn(
      'output',
      `List<${formatEvaluatorType(output)}>`,
      output,
      metricStartIndices
    );
  }

  throw new Error(
    `Output length ${formatInteger(output.length)} is smaller than table row count ${formatInteger(rowCount)}`
  );
}

async function createEvaluationDevice(): Promise<Device> {
  return await luma.createDevice({
    adapters: [webgpuAdapter, webgl2Adapter],
    createCanvasContext: {
      canvas:
        typeof OffscreenCanvas === 'undefined'
          ? document.createElement('canvas')
          : new OffscreenCanvas(1, 1),
      width: 1,
      height: 1,
      autoResize: false,
      useDevicePixels: false
    }
  });
}

function getMetricStartIndicesEvaluator(sourceColumns: TableColumn[]): GPUDataEvaluator {
  const metricsColumn = sourceColumns.find(column => column.id === 'sampleMetrics');
  if (!metricsColumn || metricsColumn.kind !== 'segmented') {
    throw new Error('Cannot display longer output without sampleMetrics start indices');
  }
  return metricsColumn.startIndicesEvaluator;
}

async function validateMetricSegmentedOutput(
  output: GPUDataEvaluator,
  metricStartIndices: GPUDataEvaluator,
  rowCount: number
): Promise<void> {
  if (metricStartIndices.length !== rowCount + 1) {
    throw new Error(
      `sampleMetrics start indices length ${formatInteger(metricStartIndices.length)} does not match row count ${formatInteger(rowCount)}`
    );
  }

  const terminalStartIndex = await metricStartIndices.readValue(rowCount, rowCount + 1);
  const metricValueCount = Number(terminalStartIndex[0] ?? 0);
  if (metricValueCount > output.length) {
    throw new Error(
      `Output length ${formatInteger(output.length)} is smaller than sampleMetrics value count ${formatInteger(metricValueCount)}`
    );
  }
}

function formatEvaluatorType(evaluator: GPUDataEvaluator): string {
  return `${evaluator.type}${evaluator.size === 1 ? '' : `x${evaluator.size}`}`;
}

function formatInteger(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

function formatDuration(milliseconds: number): string {
  if (milliseconds < 1_000) {
    return `${milliseconds.toFixed(0)} ms`;
  }
  return `${(milliseconds / 1_000).toFixed(1)} s`;
}

function getRequestedRowCount(defaultRowCount: number): number {
  const params = new URLSearchParams(window.location.search);
  const requestedRows = Number(params.get('rows') ?? defaultRowCount);
  if (!Number.isFinite(requestedRows) || requestedRows <= 0) {
    return defaultRowCount;
  }
  return Math.min(MAXIMUM_ROW_COUNT, Math.floor(requestedRows));
}

function getRequestedExpression(): string | null {
  const encodedExpression = new URLSearchParams(window.location.search).get(
    EXPRESSION_QUERY_PARAMETER
  );
  if (encodedExpression === null) {
    return null;
  }
  return decodeBase64URL(encodedExpression);
}

function setExpressionQueryParameter(expression: string): void {
  const params = new URLSearchParams(window.location.search);
  params.set(EXPRESSION_QUERY_PARAMETER, encodeBase64URL(expression));
  const search = params.toString();
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`
  );
}

function encodeBase64URL(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binaryValue = '';
  for (const byte of bytes) {
    binaryValue += String.fromCharCode(byte);
  }
  return window.btoa(binaryValue).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decodeBase64URL(value: string): string {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binaryValue = window.atob(paddedBase64);
  const bytes = new Uint8Array(binaryValue.length);
  for (let index = 0; index < binaryValue.length; index++) {
    bytes[index] = binaryValue.charCodeAt(index);
  }
  return new TextDecoder().decode(bytes);
}
