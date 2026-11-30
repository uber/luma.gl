// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export {
  resolvePathStorageInputs,
  type PathStorageBatchInputs,
  type PathStorageInputs,
  createGpuPathExpansionInput,
  createGpuPathGeneratedState,
  createGpuPathRangeState,
  dispatchGpuPathExpansionCompute,
  type GpuPathExpansionInputProps,
  type GpuPathExpansionInputState,
  type GpuPathExpansionResourceOptions,
  type GpuPathGeneratedState,
  type GpuPathRangeState,
  POLYGON_GPU_INPUT_SCHEMA,
  type PolygonBatchProps,
  type PolygonGPUTypeMap,
  type PolygonGPUVectors,
  type GPUPathStorageInputProps,
  assertPolygonGPUVectorInputs
} from './models/index';
export {
  FlowParticleSimulation,
  isFlowParticleSimulationSupported,
  MAX_FLOW_PARTICLES,
  FLOW_PARTICLE_TIME_STEP,
  type FlowGraphStep,
  type FlowParticleField,
  type FlowParticleSimulationProps,
  type FlowParticleStepResult,
  FlowFieldAtlas,
  MAX_FLOW_FIELD_SAMPLES,
  type FlowFieldAtlasProps,
  ScientificFlowField,
  type ScientificVectorFieldInput,
  type ScientificFlowInput,
  type StaggeredVectorFieldInput,
  type ScientificFlowFieldProps,
  ScientificFlowGraph,
  ScientificFlowCompute,
  type ScientificFlowGraphProps,
  ScientificFlowTracer,
  FlowTrajectoryHistory,
  type FlowTrajectoryFrame,
  type FlowTrajectorySnapshot,
  ScientificParticleStatus,
  type ScientificFlowTracerProps,
  type ScientificFlowTraceResult,
  type MLSMPMFluidFixedPointBounds,
  type MLSMPMFluidForce,
  type MLSMPMFluidSimulationProps,
  type MLSMPMFluidSimulationStats,
  type MLSMPMFluidSimulationStepOptions,
  type MLSMPMFluidSimulationSupport,
  type MLSMPMFluidStabilityOptions,
  type MLSMPMParticle,
  DEFAULT_MLS_MPM_FLUID_GRID_SIZE,
  DEFAULT_MLS_MPM_FLUID_PARTICLE_COUNT,
  getMLSMPMFluidFixedPointBounds,
  getMLSMPMFluidStableDeltaTime,
  getMLSMPMFluidSimulationSupport,
  MAX_MLS_MPM_FLUID_PARTICLE_COUNT,
  MAX_MLS_MPM_FLUID_SUBSTEPS_PER_ENCODE,
  MLS_MPM_FLUID_STAGE_ORDER,
  MLSMPMFluidSimulation
} from './simulation/index';

export {SphericalFlowField, SphericalFlowGraph, SphericalFlowTracer} from './simulation/index';
export type {
  SphericalVectorFieldInput,
  SphericalFlowGraphProps,
  SphericalFlowTracerProps
} from './simulation/index';
export {gpuAdvectParticles, type GPUAdvectParticlesProps} from './simulation/gpu-advect-particles';
