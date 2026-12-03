# Index of refraction

Index of refraction controls the optical contrast at a dielectric boundary and influences reflection and transmitted light.

Both spheres transmit light. The left sphere is thin. The right sphere has IOR 2.42 and a volume thickness of 1. Follow a checkerboard edge through each sphere to see the difference.

### Index of Refraction

[GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)Info

InfoSource

Mobile

```
// Loading source…
```

0.0

<!-- -->

s

Scroll page · Ctrl/⌘ + scroll to interact

## Material properties[​](#material-properties "Direct link to Material properties")

| Field | Type     | Default | Description                                     |
| ----- | -------- | ------- | ----------------------------------------------- |
| `ior` | `number` | `1.5`   | Index of refraction of the dielectric material. |

Enable `USE_MATERIAL_EXTENSIONS` on custom models. The glTF importer enables it automatically.

See [Using PBR materials](https://luma.gl/next/docs/api-guide/engine/materials.md#using-pbr-materials) for material setup.

## Usage[​](#usage "Direct link to Usage")

```
import {Model} from '@luma.gl/engine/api';

import {createPBRMaterial, type PBRMaterial} from '@luma.gl/engine/materials';



const material: PBRMaterial = createPBRMaterial(device, {

  uniforms: {

    ior: 1.5,

    metallicRoughnessValues: [0, 0.1]

  }

});



// modelProps contains your existing shaders, geometry, and buffer layout.

const model = new Model(device, {

  ...modelProps,

  material,

  defines: {...modelProps.defines, USE_MATERIAL_EXTENSIONS: true}

});
```

## glTF support[​](#gltf-support "Direct link to glTF support")

`KHR_materials_ior` maps the authored index into `ior`. It composes with specular reflection and transmission; declaring an IOR does not itself enable transmission.

[All material properties](https://luma.gl/next/docs/api-reference/engine/materials.md)
