// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {CommandEncoder, Device, Texture} from '@luma.gl/core/api';
import type {WebGPUDevice} from '@luma.gl/core/webgpu';
import {GPUTextureHistory} from './gpu-texture-history';

const dispose: typeof Symbol.dispose = Symbol.dispose ?? Symbol.for('Symbol.dispose');
const claimedEncoders = new WeakSet<CommandEncoder>();

/** Identifiers for the read and write roles of one borrowed texture pair. */
export type GPUGraphFrameHistoryTexture = {
  /** Borrowed texture history that supplies the read and write textures. */
  readonly history: GPUTextureHistory;
  /** Frame binding ID mapped to the prior accepted texture. */
  readonly previous: string;
  /** Frame binding ID mapped to the texture written by the pending frame. */
  readonly current: string;
};

/** A stable view of history for one proposed frame. */
export type GPUGraphFrameHistoryBindings<State> = {
  /** Textures keyed by frame binding ID, including each history's read and write roles. */
  readonly textures: Readonly<Record<string, Texture>>;
  /** CPU-side state accompanying the last accepted history. */
  readonly previousState: Readonly<State>;
  /** Whether the previous textures and state represent an accepted frame. */
  readonly valid: boolean;
};

/** One caller-owned submission decision shared by any number of history groups. */
export class GPUGraphFrame {
  /** Device that owns the frame's command encoder and receives its submission. */
  readonly device: Device;
  private status: 'recording' | 'validating' | 'failed' | 'submitted' | 'complete' = 'recording';
  private readonly histories: ((submitted: boolean) => void)[] = [];

  /** Takes ownership of an explicit encoder. All commands on it are submitted or abandoned together. */
  constructor(
    /** Explicit encoder owned by this frame until submission or abandonment. */
    readonly commandEncoder: CommandEncoder
  ) {
    this.device = commandEncoder.device;
    if (
      this.device.type !== 'webgpu' ||
      commandEncoder === this.device.commandEncoder ||
      commandEncoder.destroyed ||
      claimedEncoders.has(commandEncoder)
    ) {
      throw new Error('A graph frame requires an unclaimed, live WebGPU command encoder');
    }
    claimedEncoders.add(commandEncoder);
  }

  /** Finishes and submits this frame once. History becomes visible when complete() closes it. */
  submit(): void {
    this.assertRecording();
    this.status = 'failed';
    const commands = this.finishRecording();
    try {
      this.device.submit(commands);
      this.status = 'submitted';
    } catch (error) {
      commands.destroy();
      throw error;
    }
  }

  /**
   * Submits this frame once and publishes its history after WebGPU accepts the submission.
   * Resolves after validation without waiting for GPU execution to finish.
   * Rejects and discards the frame if submission fails.
   */
  async submitChecked(): Promise<void> {
    this.assertRecording();
    this.status = 'validating';
    try {
      const commands = this.finishRecording() as Parameters<WebGPUDevice['submitChecked']>[0];
      try {
        await (this.device as WebGPUDevice).submitChecked(commands);
      } catch (error) {
        commands.destroy();
        throw error;
      }
      this.status = 'submitted';
    } catch (error) {
      this.status = 'failed';
      throw error;
    } finally {
      this.complete();
    }
  }

  /** Publishes or discards the frame. A pending checked submission settles itself. */
  complete(): void {
    if (this.status === 'complete' || this.status === 'validating') return;
    const submitted = this.status === 'submitted';
    this.status = 'complete';
    if (!submitted) {
      try {
        this.commandEncoder.destroy();
      } catch (error) {
        this.reportCompletionError(error);
      }
    }
    // Release texture reservations before a renderer retires its candidate resources.
    for (let index = this.histories.length - 1; index >= 0; index--) {
      try {
        this.histories[index](submitted);
      } catch (error) {
        this.reportCompletionError(error);
      }
    }
    this.histories.length = 0;
  }

  /** Closes the frame at scope exit and settles every pending history with its submission result. */
  [dispose](): void {
    this.complete();
  }

  /** @internal Attach a prevalidated, synchronous history settlement. */
  attachHistory(settle: (submitted: boolean) => void): void {
    this.assertRecording();
    this.histories.push(settle);
  }

  /** @internal Prevent submission after an integrated encoder encountered an exception. */
  fail(): void {
    if (this.status === 'recording') this.status = 'failed';
  }

  private reportCompletionError(error: unknown): void {
    try {
      this.device.reportError(error instanceof Error ? error : new Error(String(error)), this)();
    } catch {
      // A user error handler must not mask the original exception in a finally block.
    }
  }

  /** Finishes the frame encoder after checking that it and its device are still live. */
  private finishRecording() {
    if (this.device.isLost) throw new Error('Cannot submit a graph frame on a lost device');
    if (this.commandEncoder.destroyed) throw new Error('Graph frame encoder is already closed');
    return this.commandEncoder.finish();
  }

  /** @internal Validate the frame before recording graph commands. */
  assertRecording(): void {
    if (this.status !== 'recording') throw new Error('Graph frame is no longer recording');
  }
}

/** Borrows texture pairs and publishes them together with one caller-prepared CPU snapshot. */
export class GPUGraphFrameHistory<State> {
  private readonly textures: readonly GPUGraphFrameHistoryTexture[];
  private state: Readonly<State>;
  private pending = false;
  private valid = false;

  /**
   * Registers borrowed texture histories with their unique frame roles and sets the initial CPU
   * snapshot.
   */
  constructor(
    /** Device shared by the borrowed histories and their frame submissions. */
    readonly device: Device,
    textures: readonly GPUGraphFrameHistoryTexture[],
    initialState: Readonly<State>
  ) {
    const identifiers = new Set<string>();
    const histories = new Set<GPUTextureHistory>();
    for (const {history, previous, current} of textures) {
      if (
        history.device !== device ||
        histories.has(history) ||
        !previous ||
        !current ||
        previous === current ||
        identifiers.has(previous) ||
        identifiers.has(current)
      ) {
        throw new Error('Invalid graph frame history texture roles');
      }
      identifiers.add(previous);
      identifiers.add(current);
      histories.add(history);
    }
    this.textures = textures.map(texture => ({...texture}));
    this.state = initialState;
  }

  /** CPU metadata from the last submitted frame, or the initial snapshot. */
  get previousState(): Readonly<State> {
    return this.state;
  }

  /** Invalidates the current history until a replacement frame is submitted. */
  invalidate(): void {
    if (this.pending) throw new Error('Cannot invalidate a pending graph frame history');
    this.valid = false;
  }

  /** Reserves this group's current slots. Supply an immutable snapshot for the candidate frame. */
  beginFrame(
    frame: GPUGraphFrame,
    nextState: Readonly<State>
  ): GPUGraphFrameHistoryBindings<State> {
    if (this.pending || frame.device !== this.device) {
      throw new Error('Graph frame history is pending or belongs to another device');
    }
    const bindings: Record<string, Texture> = Object.create(null);
    const settleTextures: ((submitted: boolean) => void)[] = [];
    try {
      for (const {history, previous, current} of this.textures) {
        settleTextures.push(history.reserveFrame());
        Object.assign(bindings, history.getBindings(previous, current));
      }
      frame.attachHistory(submitted => {
        for (const settle of settleTextures) settle(submitted);
        if (submitted) {
          this.state = nextState;
          this.valid = true;
        }
        this.pending = false;
      });
    } catch (error) {
      for (const settle of settleTextures) settle(false);
      throw error;
    }
    this.pending = true;
    return {textures: bindings, previousState: this.state, valid: this.valid};
  }
}
