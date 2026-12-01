// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import type {ShaderInjectionTarget} from './shader-assembly/shader-injection-targets';
import {
  resolveShaderInjections,
  type ShaderInjection,
  type ResolvedShaderInjection
} from './shader-assembly/shader-injections';
import type {ShaderModule} from './shader-module/shader-module';
import {shaderTypeDecoder, type AttributeShaderType} from '../types/index';

/** Portable interpolation modes for ShaderPlugin inter-stage variables. */
export type ShaderPluginInterStageVariableInterpolation = 'smooth' | 'flat';

/** Cross-stage value contributed by a ShaderPlugin. */
export type ShaderPluginInterStageVariable = {
  /** Portable scalar or vector shader type. */
  type: AttributeShaderType;
  /** Defaults to smooth for floating-point types and flat for integer types. */
  interpolation?: ShaderPluginInterStageVariableInterpolation;
};

/** Fully normalized ShaderPlugin inter-stage variable declaration. */
export type ResolvedShaderPluginInterStageVariable = {
  type: AttributeShaderType;
  interpolation: ShaderPluginInterStageVariableInterpolation;
};

/** Reusable shader assembly descriptor with one portable interface and language-specific source. */
export type ShaderPlugin = {
  /** Stable plugin identifier. */
  name: string;
  /** Primary shader module. Supporting modules belong in its dependencies; omit for injection-only plugins. */
  module?: ShaderModule<any, any, any>;
  /** Boolean or numeric preprocessor defines added to shader assembly. */
  defines?: Record<string, boolean | number>;
  /** Named injections as explicit-stage objects or optionally language-qualified string keys. */
  injections?: ShaderInjection[] | Record<string, string>;
  /** Callable extension points with a shared name and language-specific source. */
  injectionTargets?: ShaderInjectionTarget[];
  /** Shader-facing vertex inputs added by this plugin. Buffer ownership remains with the caller. */
  vertexInputs?: Record<string, AttributeShaderType>;
  /** Values transported from the selected vertex entry point to the fragment entry point. */
  interStageVariables?: Record<string, ShaderPluginInterStageVariable>;
};

/** ShaderPlugin contributions resolved for one shader language. */
export type ResolvedShaderPlugins = {
  /** Resolved shader modules in plugin declaration order. */
  modules: ShaderModule[];
  /** Language-selected callable injection target declarations. */
  injectionTargets: ShaderInjectionTarget[];
  /** Resolved boolean or numeric preprocessor defines. */
  defines: Record<string, boolean | number>;
  /** Resolved named code injections grouped by target. */
  injections: Record<string, ResolvedShaderInjection[]>;
  /** Resolved shader-facing vertex inputs in plugin declaration order. */
  vertexInputs: Record<string, AttributeShaderType>;
  /** Resolved inter-stage variables in plugin declaration order. */
  interStageVariables: Record<string, ResolvedShaderPluginInterStageVariable>;
};

/** Resolve plugin interfaces and select injection source for one shader language. */
export function resolveShaderPlugins(
  plugins: readonly ShaderPlugin[] = [],
  shaderLanguage: 'glsl' | 'wgsl'
): ResolvedShaderPlugins {
  const resolved: ResolvedShaderPlugins = {
    modules: [],
    injectionTargets: [],
    defines: {},
    injections: {},
    vertexInputs: {},
    interStageVariables: {}
  };

  for (const plugin of plugins) {
    appendShaderPlugin(resolved, plugin, shaderLanguage);
  }
  const {vertexInputs, interStageVariables} = resolved;

  for (const name of Object.keys(interStageVariables)) {
    if (vertexInputs[name]) {
      throw new Error(`ShaderPlugin name "${name}" cannot be both a vertex input and a varying`);
    }
  }

  return resolved;
}

/**
 * Preserve explicit module inputs while appending plugin modules by first-seen name.
 * Optional diagnostics report distinct descriptors sharing a name, without changing selection.
 * Descriptor identity is checked; equivalent independently-created descriptors also report a conflict.
 */
export function mergeShaderPluginModules(
  modules: readonly ShaderModule[] = [],
  pluginModules: readonly ShaderModule[] = [],
  options: {onConflict?: (name: string, selected: ShaderModule, ignored: ShaderModule) => void} = {}
): ShaderModule[] {
  const mergedModules: ShaderModule[] = [...modules];
  const selectedModules = new Map<string, ShaderModule>();
  for (const module of mergedModules) {
    const selected = selectedModules.get(module.name);
    if (selected && selected !== module) options.onConflict?.(module.name, selected, module);
    if (!selected) selectedModules.set(module.name, module);
  }

  for (const pluginModule of pluginModules) {
    const selected = selectedModules.get(pluginModule.name);
    if (selected && selected !== pluginModule) {
      options.onConflict?.(pluginModule.name, selected, pluginModule);
    }
    if (!selected) {
      mergedModules.push(pluginModule);
      selectedModules.set(pluginModule.name, pluginModule);
    }
  }

  return mergedModules;
}

function appendShaderPlugin(
  resolved: ResolvedShaderPlugins,
  plugin: ShaderPlugin,
  shaderLanguage: 'glsl' | 'wgsl'
): void {
  if (plugin.module) {
    resolved.modules.push(plugin.module);
  }
  if (plugin.defines) {
    Object.assign(resolved.defines, plugin.defines);
  }
  for (const [name, type] of Object.entries(plugin.vertexInputs || {})) {
    assertShaderPluginInterfaceName(name, 'vertex input');
    const existingType = resolved.vertexInputs[name];
    if (existingType && existingType !== type) {
      throw new Error(
        `ShaderPlugin vertex input "${name}" has conflicting types "${existingType}" and "${type}"`
      );
    }
    resolved.vertexInputs[name] = type;
  }
  for (const [name, varying] of Object.entries(plugin.interStageVariables || {})) {
    assertShaderPluginInterfaceName(name, 'varying');
    const normalizedVarying = normalizeShaderPluginInterStageVariable(name, varying);
    const existingVarying = resolved.interStageVariables[name];
    if (
      existingVarying &&
      (existingVarying.type !== normalizedVarying.type ||
        existingVarying.interpolation !== normalizedVarying.interpolation)
    ) {
      throw new Error(
        `ShaderPlugin varying "${name}" has conflicting declarations ` +
          `"${existingVarying.type}/${existingVarying.interpolation}" and ` +
          `"${normalizedVarying.type}/${normalizedVarying.interpolation}"`
      );
    }
    resolved.interStageVariables[name] = normalizedVarying;
  }

  for (const injectionTarget of plugin.injectionTargets || []) {
    const implementation = injectionTarget[shaderLanguage];
    if (!implementation) continue;
    const target = `${injectionTarget.stage === 'vertex' ? 'vs' : 'fs'}:${injectionTarget.name}`;
    if (!/^(vs|fs):[A-Za-z_][A-Za-z0-9_]*$/.test(target)) {
      throw new Error(`Invalid ShaderPlugin injection target ${target}`);
    }
    const existing = resolved.injectionTargets.find(
      value => value.stage === injectionTarget.stage && value.name === injectionTarget.name
    );
    const previous = existing?.[shaderLanguage];
    if (
      previous &&
      (previous.parameters !== implementation.parameters ||
        (previous.returnType || 'void') !== (implementation.returnType || 'void') ||
        previous.header !== implementation.header ||
        previous.footer !== implementation.footer)
    ) {
      throw new Error(`Conflicting ShaderPlugin injection target ${target}`);
    }
    if (!existing)
      resolved.injectionTargets.push({
        name: injectionTarget.name,
        stage: injectionTarget.stage,
        [shaderLanguage]: implementation
      });
  }
  const pluginInjections = Array.isArray(plugin.injections)
    ? plugin.injections
    : Object.entries(plugin.injections || {}).flatMap(([key, source]): ShaderInjection[] => {
        const target = selectShaderLanguage(key, shaderLanguage);
        if (target === undefined) return [];
        const [stage, ...name] = target.split(':');
        if (stage !== 'vs' && stage !== 'fs')
          throw new Error(`Invalid ShaderPlugin injection ${key}`);
        return [
          {
            stage: stage === 'vs' ? ('vertex' as const) : ('fragment' as const),
            target: name.join(':'),
            [shaderLanguage]: source
          }
        ];
      });
  const selectedInjections = resolveShaderInjections(pluginInjections, shaderLanguage, plugin.name);
  for (const [target, injections] of Object.entries(selectedInjections)) {
    resolved.injections[target] ||= [];
    resolved.injections[target].push(...injections);
  }
}

function assertShaderPluginInterfaceName(name: string, kind: 'vertex input' | 'varying'): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name.startsWith('_luma_')) {
    throw new Error(`ShaderPlugin ${kind} "${name}" must be a valid non-reserved identifier`);
  }
}

function normalizeShaderPluginInterStageVariable(
  name: string,
  varying: ShaderPluginInterStageVariable
): ResolvedShaderPluginInterStageVariable {
  const {primitiveType} = shaderTypeDecoder.getAttributeShaderTypeInfo(varying.type);
  const integerType = primitiveType === 'i32' || primitiveType === 'u32';
  const interpolation = varying.interpolation || (integerType ? 'flat' : 'smooth');
  if (integerType && interpolation === 'smooth') {
    throw new Error(`ShaderPlugin integer varying "${name}" must use flat interpolation`);
  }
  return {type: varying.type, interpolation};
}

function selectShaderLanguage(value: string, language: 'glsl' | 'wgsl'): string | undefined {
  const match = /^(glsl|wgsl):([\s\S]+)$/.exec(value);
  return match ? (match[1] === language ? match[2] : undefined) : value;
}
