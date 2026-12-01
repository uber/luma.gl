// luma.gl
// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import {
  type GLTFMaterialPostprocessed,
  type GLTFMeshPostprocessed,
  type GLTFNodePostprocessed,
  type GLTFPostprocessed
} from '../types/gltf-postprocessed-schema';
import {Matrix4} from '@math.gl/core/matrix';
import {assert, Device, type FrontFace, type Texture, type Buffer} from '@luma.gl/core';
import {
  decodeMorphTargetAttribute,
  Geometry,
  GeometryAttribute,
  GroupNode,
  Material,
  MaterialFactory,
  ModelNode,
  type ModelProps,
  type MorphTargetAttributes
} from '@luma.gl/engine';
import {pbrMaterial, SKIN_MAX_JOINTS} from '@luma.gl/shaders';
import {createGLTFMaterial, createGLTFModel} from '../gltf/create-gltf-model';
import type {ScenegraphGPUAnimationModelOptions} from '../../animation/scenegraph-gpu-animation-layout';
import {type GLTFGPUInstancing, getGLTFNodeInstancing} from '../gltf/gltf-instancing';
import {
  type GLTFNodeLightmapExtension,
  type GLTFLightmapInstance,
  getGLTFLightmapInstances,
  resolveGLTFLightmapTransform,
  validateGLTFNodeLightmaps
} from '../gltf/gltf-lightmap';
import type {PrimitiveMaterialVariants} from '@luma.gl/engine';
import {type GLTFMorphTargetState, setGLTFMorphWeights} from '../gltf/morph-targets';
import {type PBRLightingEnvironment} from '../../lighting/pbr-environment';
import {type PBREnvironment} from '../pbr/pbr-environment';
import {resolveTextureCoordinateSet} from '../pbr/texture-transform';
import {
  normalizeGLTFTopology,
  type NormalizedGLTFTopology
} from '../webgl-to-webgpu/convert-webgl-topology';

import {parsePBRMaterial} from './parse-pbr-material';

/** Options that influence how a post-processed glTF is turned into a luma.gl scenegraph. */
export type ParseGLTFOptions = {
  /** Resolved host properties for animation pointers, such as physics motion and drives. */
  properties?: import('@luma.gl/engine').InteractivityPropertyAdapter | null;
  /** Borrowed rigid GPU matrices. The renderer selects a body and local transform per draw. */
  publishedTransforms?: Buffer | null;
  /** Compile skinned meshes for a storage palette, including small WebGPU rigs. */
  storageSkinPalettes?: boolean;
  /** Additional model props applied to each generated primitive model. */
  modelOptions?: Partial<ModelProps>;
  /** @internal Resolved atlas layout for ordinary scenegraph playback. */
  scenegraphGPUAnimation?: ScenegraphGPUAnimationModelOptions | null;
  /** Enables shader-level PBR debug output. */
  pbrDebug?: boolean;
  /**
   * Optional image-based lighting environment: a loaded `PBREnvironment`, or a
   * `PBRLightingEnvironment` such as the textures of `createPrefilteredEnvironment`.
   */
  imageBasedLightingEnvironment?: PBREnvironment | PBRLightingEnvironment;
  /** Enables punctual light extraction. */
  lights?: boolean;
  /** Enables tangent usage when available. */
  useTangents?: boolean;
  /** When true, parsed semantic light colors are converted into luma.gl's legacy byte-style range. */
  useByteColors?: boolean;
  /** Leave Gaussian primitives for a caller-managed splat renderer instead of creating mesh models. */
  excludeGaussianSplatPrimitives?: boolean;
  /** Resolve supported billboard attachments into an engine controller during scene creation. */
  billboards?: {allowLegacyYAxis?: boolean} | null;
  /** Reject documents whose required extensions have no complete runtime implementation. */
  strictExtensions?: boolean;
};

type ParseGLTFInternalOptions = Required<ParseGLTFOptions> & {
  generatedTextures: Set<Texture>;
  materialInstances: Map<number, Material[]>;
  validateAttributes?: boolean;
  materialResourcesOnly?: boolean;
  validateLightmapAttributes?: boolean;
  /** Flips the front face of rigid primitives, for a node whose global determinant is negative. */
  mirrored?: boolean;
};

const defaultOptions: Required<ParseGLTFOptions> = {
  properties: null,
  billboards: null,
  publishedTransforms: null,
  storageSkinPalettes: false,
  modelOptions: {},
  scenegraphGPUAnimation: null,
  pbrDebug: false,
  imageBasedLightingEnvironment: undefined!,
  lights: true,
  useTangents: false,
  useByteColors: true,
  strictExtensions: false,
  excludeGaussianSplatPrimitives: false
};

/**
 * GLTF instantiator for luma.gl
 * Walks the parsed and resolved glTF structure and builds a luma.gl scenegraph
 */
export function parseGLTF(
  device: Device,
  gltf: GLTFPostprocessed,
  options: ParseGLTFOptions = {}
): {
  /** Scene roots generated from `gltf.scenes`. */
  scenes: GroupNode[];
  /** Materials aligned with the source `gltf.materials` array. */
  materials: Material[];
  /** Map from glTF mesh ids to generated mesh group nodes. */
  gltfMeshIdToNodeMap: Map<string, GroupNode>;
  /** Map from glTF node indices to generated scenegraph nodes. */
  gltfNodeIndexToNodeMap: Map<number, GroupNode>;
  /** Map from glTF node ids to generated scenegraph nodes. */
  gltfNodeIdToNodeMap: Map<string, GroupNode>;
  /** Textures generated while parsing source materials, primitives, and variants. */
  generatedTextures: Set<Texture>;
  materialInstances: Map<number, Material[]>;
} {
  const generatedTextures = new Set<Texture>();
  const materialInstances = new Map<number, Material[]>();
  const combinedOptions: ParseGLTFInternalOptions = {
    ...defaultOptions,
    ...options,
    generatedTextures,
    materialInstances
  };
  const materialFactory = new MaterialFactory(device, {modules: [pbrMaterial]});
  const materials = (gltf.materials || []).map((gltfMaterial, materialIndex) =>
    createGLTFMaterial(device, {
      id: getGLTFMaterialId(gltfMaterial, materialIndex),
      parsedPPBRMaterial: parseOwnedPBRMaterial(
        device,
        gltfMaterial as any,
        // Shared material resources must include secondary-UV textures before any primitive is visited.
        // The primitive pass below validates its actual texture-coordinate attributes.
        {TEXCOORD_1: true},
        {
          ...combinedOptions,
          gltf,
          validateAttributes: false,
          materialResourcesOnly: true
        }
      ),
      materialFactory
    })
  );
  const gltfMaterialIdToMaterialMap = new Map<string, Material>();
  (gltf.materials || []).forEach((gltfMaterial, materialIndex) => {
    gltfMaterialIdToMaterialMap.set(gltfMaterial.id, materials[materialIndex]);
  });

  // Resolved once, for the winding choice below and for the node pass.
  const nodeInstancings = gltf.nodes.map(gltfNode =>
    gltfNode.mesh ? getGLTFNodeInstancing(gltf, gltfNode) : null
  );
  // A model has one front face. Each prebuilt mesh takes the winding of the first node that can
  // draw it, one without instancing or a node lightmap; a node of the other winding gets its own
  // copy below.
  const mirroredNodeIds = getMirroredGLTFNodeIds(gltf);
  const prebuiltMeshMirrored = new Map<string, boolean>();
  gltf.nodes.forEach((gltfNode, idx) => {
    const meshId = gltfNode.mesh?.id;
    if (
      meshId !== undefined &&
      !prebuiltMeshMirrored.has(meshId) &&
      !nodeInstancings[idx] &&
      !gltfNode.extensions?.['KHR_lightmap']
    ) {
      prebuiltMeshMirrored.set(meshId, hasMirroredRigidPrimitives(gltfNode, mirroredNodeIds));
    }
  });

  const gltfMeshIdToNodeMap = new Map<string, GroupNode>();
  gltf.meshes.forEach((gltfMesh, idx) => {
    const newMesh = createNodeForGLTFMesh(device, gltfMesh, gltf, gltfMaterialIdToMaterialMap, {
      ...combinedOptions,
      mirrored: prebuiltMeshMirrored.get(gltfMesh.id),
      validateLightmapAttributes: false
    });
    gltfMeshIdToNodeMap.set(gltfMesh.id, newMesh);
  });

  const gltfNodeIndexToNodeMap = new Map<number, GroupNode>();
  const gltfNodeIdToNodeMap = new Map<string, GroupNode>();
  // Step 1/2: Generate a GroupNode for each gltf node. (1:1 mapping).
  // A mesh is claimed once a node attaches its prebuilt group from gltfMeshIdToNodeMap. Instanced
  // and lightmapped nodes take their own copies, so they leave the prebuilt group to a later node.
  const claimedMeshIds = new Set<string>();
  const independentlySkinnedMeshes = new Set<string>();
  gltf.nodes.forEach((gltfNode, idx) => {
    const newNode = createNodeForGLTFNode(device, gltfNode, combinedOptions);
    gltfNodeIndexToNodeMap.set(idx, newNode);
    gltfNodeIdToNodeMap.set(gltfNode.id, newNode);
  });

  // Step 2/2: Go though each gltf node and attach the children.
  // This guarantees that each gltf node will have exactly one luma GroupNode.
  gltf.nodes.forEach((gltfNode, idx) => {
    gltfNodeIndexToNodeMap.get(idx)!.add(
      (gltfNode.children ?? []).map(({id}) => {
        const child = gltfNodeIdToNodeMap.get(id);
        if (!child) throw new Error(`Cannot find child ${id} of node ${idx}`);
        return child;
      })
    );

    // Nodes can have children nodes and one optional child mesh at the same time.
    if (gltfNode.mesh) {
      const sourceMesh = gltfNode.mesh;
      const instancing = nodeInstancings[idx];
      const nodeLightmap = gltfNode.extensions?.['KHR_lightmap'] as
        | GLTFNodeLightmapExtension
        | undefined;
      if (nodeLightmap) validateGLTFNodeLightmaps(nodeLightmap, sourceMesh.primitives.length);
      for (const [primitiveIndex, primitive] of sourceMesh.primitives.entries()) {
        const binding =
          nodeLightmap?.lightmaps.find(lightmap => lightmap.primitive === primitiveIndex) ||
          primitive.material?.extensions?.['KHR_lightmap'];
        if (binding) {
          const coordinateSet = resolveTextureCoordinateSet(binding.lightmapTexture);
          // Validate the effective binding, after complete node overrides have been selected.
          assert(
            (coordinateSet === 0 || coordinateSet === 1) &&
              Boolean(primitive.attributes[`TEXCOORD_${coordinateSet}`])
          );
        }
      }
      const hasMorphTargets = sourceMesh.primitives.some(primitive =>
        Boolean(primitive.targets?.length)
      );
      const meshClaimed = claimedMeshIds.has(sourceMesh.id);
      const mirrored = hasMirroredRigidPrimitives(gltfNode, mirroredNodeIds);
      const meshOptions = {...combinedOptions, mirrored};
      // On WebGPU, uniform writes are queued ahead of the render pass, so every draw of one model
      // in a pass reads its last values. A mesh drawn from several nodes needs a model per node.
      // Published transforms are WebGPU only, so this also covers them. Morph weights live in the
      // models, so a morphed mesh needs a model per node on every device.
      const mesh =
        nodeLightmap ||
        instancing ||
        mirrored !== Boolean(prebuiltMeshMirrored.get(sourceMesh.id)) ||
        ((device.type === 'webgpu' || hasMorphTargets) && meshClaimed)
          ? createNodeForGLTFMesh(
              device,
              sourceMesh,
              gltf,
              gltfMaterialIdToMaterialMap,
              meshOptions,
              instancing || undefined,
              nodeLightmap
            )
          : gltfMeshIdToNodeMap.get(sourceMesh.id);
      if (!mesh) {
        throw new Error(`Cannot find mesh child ${gltfNode.mesh.id} of node ${idx}`);
      }
      const node = gltfNodeIndexToNodeMap.get(idx)!;
      const sharedMesh = gltfMeshIdToNodeMap.get(sourceMesh.id);
      const needsIndependentSkin =
        meshClaimed &&
        (combinedOptions.scenegraphGPUAnimation ||
          gltfNode.skin !== undefined ||
          independentlySkinnedMeshes.has(sourceMesh.id));
      const ownedMesh =
        needsIndependentSkin && mesh === sharedMesh
          ? createNodeForGLTFMesh(
              device,
              sourceMesh,
              gltf,
              gltfMaterialIdToMaterialMap,
              meshOptions
            )
          : mesh;
      node.add(ownedMesh);
      node.userData['gltfMesh'] = ownedMesh;
      if (ownedMesh === sharedMesh) {
        claimedMeshIds.add(sourceMesh.id);
      }
      if (gltfNode.skin !== undefined) {
        independentlySkinnedMeshes.add(sourceMesh.id);
      }
      if (hasMorphTargets) {
        const targetCount =
          sourceMesh.primitives.find(primitive => primitive.targets?.length)?.targets?.length || 0;
        const weights =
          gltfNode.weights || sourceMesh.weights || new Array<number>(targetCount).fill(0);
        node.userData['morphMeshes'] = [ownedMesh];
        if (
          combinedOptions.scenegraphGPUAnimation ||
          combinedOptions.modelOptions?.userData?.['gltfAnimatedCrowd']
        ) {
          node.userData['morphWeights'] = [...weights];
        } else {
          setGLTFMorphWeights(node, weights);
        }
      }
    }
  });

  const scenes = gltf.scenes.map(gltfScene => {
    const children = (gltfScene.nodes || []).map(({id}) => {
      const child = gltfNodeIdToNodeMap.get(id);
      if (!child)
        throw new Error(`Cannot find child ${id} of scene ${gltfScene.name || gltfScene.id}`);
      return child;
    });
    return new GroupNode({
      id: gltfScene.name || gltfScene.id,
      children
    });
  });

  return {
    scenes,
    materials,
    gltfMeshIdToNodeMap,
    gltfNodeIdToNodeMap,
    gltfNodeIndexToNodeMap,
    generatedTextures,
    materialInstances
  };
}

/**
 * Returns the ids of the nodes whose global transform has a negative determinant. glTF 2.0
 * (section 3.7.4): their triangles wind clockwise. Drawn as counter-clockwise, culling removes the
 * outside of a mirrored single-sided mesh and double-sided shading turns its normals inward.
 * glTF nodes form trees, so the sign of each local determinant is carried down from every root.
 */
function getMirroredGLTFNodeIds(gltf: GLTFPostprocessed): Set<string> {
  const nodesById = new Map(gltf.nodes.map(node => [node.id, node]));
  const childIds = new Set(gltf.nodes.flatMap(node => (node.children ?? []).map(({id}) => id)));
  const mirroredNodeIds = new Set<string>();
  const visitNode = (node: GLTFNodePostprocessed, parentMirrored: boolean): void => {
    const [scaleX = 1, scaleY = 1, scaleZ = 1] = node.scale ?? [];
    const determinant = node.matrix
      ? new Matrix4(node.matrix).determinant()
      : scaleX * scaleY * scaleZ;
    const mirrored = parentMirrored !== determinant < 0;
    if (mirrored) mirroredNodeIds.add(node.id);
    for (const {id} of node.children ?? []) visitNode(nodesById.get(id)!, mirrored);
  };
  for (const node of gltf.nodes) {
    if (!childIds.has(node.id)) visitNode(node, false);
  }
  return mirroredNodeIds;
}

/** Returns whether a node draws primitives that are not skinned under a negative determinant. */
function hasMirroredRigidPrimitives(
  gltfNode: GLTFNodePostprocessed,
  mirroredNodeIds: Set<string>
): boolean {
  return (
    mirroredNodeIds.has(gltfNode.id) &&
    Boolean(gltfNode.mesh?.primitives.some(primitive => !isSkinnedGLTFPrimitive(primitive)))
  );
}

/**
 * Returns whether the skin shader deforms a primitive. The winding of its triangles follows the
 * joints rather than the mesh node: the joint palette includes the inverse world matrix of the mesh
 * node, so a reflection of the mesh node alone cancels.
 */
function isSkinnedGLTFPrimitive(gltfPrimitive: {attributes: Record<string, unknown>}): boolean {
  return Boolean(gltfPrimitive.attributes['JOINTS_0'] && gltfPrimitive.attributes['WEIGHTS_0']);
}

/** Returns model options with the caller's front face flipped; luma.gl defaults to 'ccw'. */
function getMirroredModelOptions(modelOptions: Partial<ModelProps> = {}): Partial<ModelProps> {
  const frontFace: FrontFace = modelOptions.parameters?.frontFace === 'cw' ? 'ccw' : 'cw';
  return {...modelOptions, parameters: {...modelOptions.parameters, frontFace}};
}

/** Records every uploaded source texture without taking ownership of borrowed IBL textures. */
function parseOwnedPBRMaterial(
  device: Device,
  material: Parameters<typeof parsePBRMaterial>[1],
  attributes: Record<string, any>,
  options: ParseGLTFInternalOptions & {gltf: GLTFPostprocessed; validateAttributes?: boolean}
): ReturnType<typeof parsePBRMaterial> {
  const parsedMaterial = parsePBRMaterial(device, material, attributes, options);
  for (const texture of parsedMaterial.generatedTextures) {
    options.generatedTextures.add(texture);
  }
  return parsedMaterial;
}

/** Creates a `GroupNode` for one glTF node transform. */
function createNodeForGLTFNode(
  device: Device,
  gltfNode: GLTFNodePostprocessed,
  options: ParseGLTFInternalOptions
): GroupNode {
  return new GroupNode({
    id: gltfNode.name || gltfNode.id,
    children: [],
    matrix: gltfNode.matrix,
    display: gltfNode.extensions?.['KHR_node_visibility']?.visible !== false,
    selectable: gltfNode.extensions?.['KHR_node_selectability']?.selectable !== false,
    hoverable: gltfNode.extensions?.['KHR_node_hoverability']?.hoverable !== false,
    position: gltfNode.translation,
    rotation: gltfNode.rotation,
    scale: gltfNode.scale
  });
}

/** Creates a mesh group node containing one model node per glTF primitive. */
function createNodeForGLTFMesh(
  device: Device,
  gltfMesh: GLTFMeshPostprocessed,
  gltf: GLTFPostprocessed,
  gltfMaterialIdToMaterialMap: Map<string, Material>,
  options: ParseGLTFInternalOptions,
  instancing?: GLTFGPUInstancing,
  nodeLightmap?: GLTFNodeLightmapExtension,
  lightmapInstance?: GLTFLightmapInstance
): GroupNode {
  const gltfPrimitives = gltfMesh.primitives || [];
  const lightmapInstances = instancing && getGLTFLightmapInstances(instancing);
  if (lightmapInstances) {
    // Atlas batches currently use individual draws to preserve arbitrary I * B transforms on both backends.
    assert(
      Boolean(nodeLightmap?.lightmaps.length) ||
        gltfPrimitives.some(primitive => primitive.material?.extensions?.['KHR_lightmap'])
    );
    return new GroupNode({
      id: gltfMesh.name || gltfMesh.id,
      children: lightmapInstances.map(
        (instance, instanceIndex) =>
          new GroupNode({
            matrix: instancing.matrices[instanceIndex],
            children: [
              createNodeForGLTFMesh(
                device,
                gltfMesh,
                gltf,
                gltfMaterialIdToMaterialMap,
                options,
                undefined,
                nodeLightmap,
                instance
              )
            ]
          })
      )
    });
  }
  const primitives = gltfPrimitives.flatMap((gltfPrimitive, i) =>
    options.excludeGaussianSplatPrimitives && gltfPrimitive.extensions?.KHR_gaussian_splatting
      ? []
      : [
          createNodeForGLTFPrimitive({
            device,
            gltfPrimitive,
            primitiveIndex: i,
            gltfMesh,
            gltf,
            gltfMaterialIdToMaterialMap,
            options,
            instancing,
            nodeLightmap,
            lightmapInstance
          })
        ]
  );
  const mesh = new GroupNode({
    id: gltfMesh.name || gltfMesh.id,
    children: primitives
  });

  return mesh;
}

/** Input options for creating one renderable glTF primitive model node. */
type CreateNodeForGLTFPrimitiveOptions = {
  device: Device;
  gltfPrimitive: any;
  primitiveIndex: number;
  gltfMesh: GLTFMeshPostprocessed;
  gltf: GLTFPostprocessed;
  gltfMaterialIdToMaterialMap: Map<string, Material>;
  options: ParseGLTFInternalOptions;
  instancing?: GLTFGPUInstancing;
  nodeLightmap?: GLTFNodeLightmapExtension;
  lightmapInstance?: GLTFLightmapInstance;
};

/** Creates a renderable model node for one glTF primitive. */
function createNodeForGLTFPrimitive({
  device,
  gltfPrimitive,
  primitiveIndex,
  gltfMesh,
  gltf,
  gltfMaterialIdToMaterialMap,
  options,
  instancing,
  nodeLightmap,
  lightmapInstance
}: CreateNodeForGLTFPrimitiveOptions): ModelNode {
  const id = gltfPrimitive.name || `${gltfMesh.name || gltfMesh.id}-primitive-${primitiveIndex}`;
  const sourceVertexCount = getVertexCount(gltfPrimitive.attributes);
  const normalizedTopology = normalizeGLTFTopology(
    gltfPrimitive.mode ?? 4,
    gltfPrimitive.indices?.value,
    sourceVertexCount
  );

  const geometry = createGeometry(id, gltfPrimitive, normalizedTopology);
  const vertexCount = geometry.vertexCount;
  const morphTargetState = createGLTFMorphTargetState(gltfPrimitive, gltf, geometry);

  const lightmapOverride = nodeLightmap?.lightmaps.find(
    binding => binding.primitive === primitiveIndex
  );
  const sourceMaterial = lightmapOverride
    ? {
        ...gltfPrimitive.material,
        extensions: {...gltfPrimitive.material?.extensions, KHR_lightmap: lightmapOverride}
      }
    : gltfPrimitive.material;
  const parsedPPBRMaterial = parseOwnedPBRMaterial(device, sourceMaterial, geometry.attributes, {
    ...options,
    gltf
  });

  if (lightmapInstance && sourceMaterial?.extensions?.KHR_lightmap) {
    const binding = resolveGLTFLightmapTransform(
      sourceMaterial.extensions.KHR_lightmap,
      lightmapInstance
    );
    parsedPPBRMaterial.uniforms.lightmapUVTransform = binding.transform;
    parsedPPBRMaterial.uniforms.lightmapIntensity = binding.intensity;
  }

  // glTF 2.0, section 3.7.4: under a negative determinant, triangles wind clockwise. A mirrored
  // node flips the front face that the caller set for ordinary nodes.
  const modelOptions =
    options.mirrored && !isSkinnedGLTFPrimitive(gltfPrimitive)
      ? getMirroredModelOptions(options.modelOptions)
      : options.modelOptions;
  const modelNode = createGLTFModel(device, {
    id,
    geometry,
    material:
      !sourceMaterial?.extensions?.KHR_lightmap && gltfPrimitive.material
        ? gltfMaterialIdToMaterialMap.get(gltfPrimitive.material.id) || null
        : null,
    parsedPPBRMaterial,
    modelOptions,
    scenegraphGPUAnimation: options.scenegraphGPUAnimation ?? undefined,
    publishedTransforms: options.publishedTransforms ?? undefined,
    vertexCount,
    bounds: [gltfPrimitive.attributes.POSITION.min, gltfPrimitive.attributes.POSITION.max],
    instanceMatrices: instancing?.matrices,
    usesLargeSkinPalette:
      (options.storageSkinPalettes && device.type === 'webgpu') ||
      usesLargeSkinPalette(gltfPrimitive.attributes.JOINTS_0, gltfPrimitive.attributes.JOINTS_1),
    morphTargets: morphTargetState?.targets
  });

  if (gltfPrimitive.material && modelNode.model.material) {
    const sourceIndex = gltf.materials.findIndex(
      material => material.id === gltfPrimitive.material.id
    );
    registerMaterialInstance(options.materialInstances, sourceIndex, modelNode.model.material);
  }

  if (instancing) {
    modelNode.userData['gltfInstancing'] = instancing;
  }

  const sourceVariantMappings =
    gltfPrimitive.extensions?.['KHR_materials_variants']?.mappings || [];
  if (sourceVariantMappings.length) {
    const mappings = new Map<
      number,
      {material: Material; parameters: PrimitiveMaterialVariants['defaultParameters']}
    >();
    for (const mapping of sourceVariantMappings) {
      const mappedSourceMaterial =
        typeof mapping.material === 'number' ? gltf.materials[mapping.material] : mapping.material;
      const sourceMaterial = lightmapOverride
        ? {
            ...mappedSourceMaterial,
            extensions: {...mappedSourceMaterial?.extensions, KHR_lightmap: lightmapOverride}
          }
        : mappedSourceMaterial;
      let material = sourceMaterial && gltfMaterialIdToMaterialMap.get(sourceMaterial.id);
      if (!material) {
        continue;
      }
      const variantMaterial = parseOwnedPBRMaterial(
        device,
        sourceMaterial as any,
        geometry.attributes,
        {...options, gltf}
      );
      if (sourceMaterial.extensions?.KHR_lightmap) {
        if (lightmapInstance) {
          const binding = resolveGLTFLightmapTransform(
            sourceMaterial.extensions.KHR_lightmap,
            lightmapInstance
          );
          variantMaterial.uniforms.lightmapUVTransform = binding.transform;
          variantMaterial.uniforms.lightmapIntensity = binding.intensity;
        }
        material = createGLTFMaterial(device, {parsedPPBRMaterial: variantMaterial});
      }
      registerMaterialInstance(
        options.materialInstances,
        gltf.materials.indexOf(mappedSourceMaterial),
        material
      );
      for (const variantIndex of mapping.variants || []) {
        mappings.set(variantIndex, {
          material,
          parameters: {
            ...modelNode.model.parameters,
            ...variantMaterial.parameters,
            depthWriteEnabled: sourceMaterial.alphaMode !== 'BLEND',
            cullMode: sourceMaterial.doubleSided ? 'none' : 'back'
          }
        });
      }
    }
    modelNode.userData['gltfMaterialVariants'] = {
      defaultMaterial: modelNode.model.material,
      defaultParameters: {...modelNode.model.parameters},
      mappings
    } satisfies PrimitiveMaterialVariants;
  }

  if (morphTargetState) {
    modelNode.userData['morphTargets'] = morphTargetState;
  }

  // TODO this holds on to all the CPU side texture and attribute data
  // modelNode.material =  gltfPrimitive.material;

  return modelNode;
}

/** Selects a GPU palette only when this primitive can index past the uniform palette. */
function usesLargeSkinPalette(
  ...jointSets: ({max?: readonly number[]; value?: ArrayLike<number>} | undefined)[]
): boolean {
  for (const joints of jointSets) {
    if (!joints) {
      continue;
    }
    if (joints.max?.some(jointIndex => jointIndex >= SKIN_MAX_JOINTS)) {
      return true;
    }
    for (let jointIndex = 0; jointIndex < (joints.value?.length || 0); jointIndex++) {
      if (joints.value![jointIndex] >= SKIN_MAX_JOINTS) {
        return true;
      }
    }
  }
  return false;
}

function createGLTFMorphTargetState(
  gltfPrimitive: any,
  gltf: GLTFPostprocessed,
  geometry: Geometry
): GLTFMorphTargetState | undefined {
  if (!gltfPrimitive.targets?.length) {
    return undefined;
  }

  const baseAttributes: MorphTargetAttributes = {};
  for (const attributeName of ['POSITION', 'NORMAL', 'TANGENT'] as const) {
    const values = geometry.attributes[attributeName]?.value;
    if (values instanceof Float32Array) {
      baseAttributes[attributeName] = new Float32Array(values);
    }
  }

  const targets = gltfPrimitive.targets.map(
    (target: Record<string, number | {value?: Float32Array}>) => {
      const attributes: MorphTargetAttributes = {};
      for (const attributeName of ['POSITION', 'NORMAL', 'TANGENT'] as const) {
        const accessorReference = target[attributeName];
        const accessor =
          typeof accessorReference === 'number'
            ? gltf.accessors[accessorReference]
            : accessorReference;
        if (accessor?.value && ArrayBuffer.isView(accessor.value)) {
          attributes[attributeName] = decodeMorphTargetAttribute(accessor as GeometryAttribute);
        }
      }
      return attributes;
    }
  );

  return {geometry, baseAttributes, targets};
}

/** Computes the vertex count for a primitive without indices. */
function getVertexCount(attributes: any) {
  let vertexCount = Infinity;
  for (const attribute of Object.values(attributes)) {
    if (attribute) {
      const {value, size, components} = attribute as any;
      const attributeSize = size ?? components;
      if (value?.length !== undefined && attributeSize >= 1) {
        vertexCount = Math.min(vertexCount, value.length / attributeSize);
      }
    }
  }
  if (!Number.isFinite(vertexCount)) {
    throw new Error('Could not determine vertex count from attributes');
  }
  return vertexCount;
}

/** Converts glTF primitive attributes and indices into a luma.gl `Geometry`. */
function createGeometry(
  id: string,
  gltfPrimitive: any,
  normalizedTopology: NormalizedGLTFTopology
): Geometry {
  const attributes: Record<string, GeometryAttribute> = {};
  for (const [attributeName, attribute] of Object.entries(gltfPrimitive.attributes)) {
    const {components, size, value, normalized} = attribute as GeometryAttribute & {
      components?: number;
    };

    const isMorphAttribute =
      attributeName === 'POSITION' || attributeName === 'NORMAL' || attributeName === 'TANGENT';
    const shouldDecode = Boolean(gltfPrimitive.targets?.length && isMorphAttribute);
    attributes[attributeName] = {
      size: size ?? components,
      value: shouldDecode
        ? decodeMorphTargetAttribute({value, normalized} as GeometryAttribute)
        : value,
      normalized: shouldDecode ? false : normalized
    };
  }

  return new Geometry({
    id,
    topology: normalizedTopology.topology,
    indices: normalizedTopology.indices ?? gltfPrimitive.indices?.value,
    attributes
  });
}

function getGLTFMaterialId(gltfMaterial: GLTFMaterialPostprocessed, materialIndex: number): string {
  return gltfMaterial.name || gltfMaterial.id || `material-${materialIndex}`;
}

function registerMaterialInstance(
  instances: Map<number, Material[]>,
  sourceIndex: number,
  material: Material
): void {
  if (sourceIndex < 0) return;
  const materials = instances.get(sourceIndex) || [];
  if (!materials.includes(material)) materials.push(material);
  instances.set(sourceIndex, materials);
}
