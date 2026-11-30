// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

export type {
  GPUStepVolumetricFireProps,
  GPUStepVolumetricFireResult,
  VolumetricFireEmitter,
  VolumetricFireSimulationBindings,
  VolumetricFireSimulationProps,
  VolumetricFireSimulationStepOptions
} from './volumetric-fire-simulation';
export {
  DEFAULT_VOLUMETRIC_FIRE_DIMENSIONS,
  DEFAULT_VOLUMETRIC_FIRE_PRESSURE_ITERATIONS,
  gpuStepVolumetricFire,
  makeVolumetricFireSimulationUniformData,
  MAX_VOLUMETRIC_FIRE_EMITTERS,
  VolumetricFireSimulation
} from './volumetric-fire-simulation';
export {
  getSpectralOceanSimulationSupport,
  gpuStepSpectralOcean,
  makeSpectralOceanSimulationStats,
  SPECTRAL_OCEAN_MAX_RESOLUTION,
  SPECTRAL_OCEAN_MIN_RESOLUTION,
  SpectralOceanSimulation
} from './spectral-ocean-simulation';
export type {
  GPUStepSpectralOceanProps,
  GPUStepSpectralOceanResult,
  SpectralOceanSimulationEncodeOptions,
  SpectralOceanSimulationOutputs,
  SpectralOceanSimulationProps,
  SpectralOceanSimulationStats,
  SpectralOceanSimulationSupport
} from './spectral-ocean-simulation';

export {
  FlowParticleSimulation,
  isFlowParticleSimulationSupported,
  MAX_FLOW_PARTICLES,
  FLOW_PARTICLE_TIME_STEP,
  FlowFieldAtlas,
  MAX_FLOW_FIELD_SAMPLES,
  ScientificFlowField,
  ScientificFlowGraph,
  ScientificFlowCompute,
  gpuAdvectParticles,
  ScientificFlowTracer,
  FlowTrajectoryHistory,
  ScientificParticleStatus,
  DEFAULT_MLS_MPM_FLUID_GRID_SIZE,
  DEFAULT_MLS_MPM_FLUID_PARTICLE_COUNT,
  getMLSMPMFluidFixedPointBounds,
  getMLSMPMFluidStableDeltaTime,
  getMLSMPMFluidSimulationSupport,
  MAX_MLS_MPM_FLUID_PARTICLE_COUNT,
  MAX_MLS_MPM_FLUID_SUBSTEPS_PER_ENCODE,
  MLS_MPM_FLUID_STAGE_ORDER,
  MLSMPMFluidSimulation
} from '../experimental/simulation/index';

export type {
  FlowGraphStep,
  FlowParticleField,
  FlowParticleSimulationProps,
  FlowParticleStepResult,
  FlowFieldAtlasProps,
  ScientificVectorFieldInput,
  ScientificFlowInput,
  StaggeredVectorFieldInput,
  ScientificFlowFieldProps,
  ScientificFlowGraphProps,
  GPUAdvectParticlesProps,
  ScientificFlowTracerProps,
  ScientificFlowTraceResult,
  FlowTrajectoryFrame,
  FlowTrajectorySnapshot,
  MLSMPMFluidFixedPointBounds,
  MLSMPMFluidForce,
  MLSMPMFluidSimulationProps,
  MLSMPMFluidSimulationStats,
  MLSMPMFluidSimulationStepOptions,
  MLSMPMFluidSimulationSupport,
  MLSMPMFluidStabilityOptions,
  MLSMPMParticle
} from '../experimental/simulation/index';

export {
  SphericalFlowField,
  SphericalFlowGraph,
  SphericalFlowTracer
} from '../experimental/simulation/index';

export type {
  SphericalVectorFieldInput,
  SphericalFlowGraphProps,
  SphericalFlowTracerProps
} from '../experimental/simulation/index';
