# Material variants

Material variants switch authored surface appearances while preserving the scene hierarchy and model identities.

Material variants

InfoSource

[Open in Khronos glTF Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer-Release/?model=https%3A%2F%2Fraw.githubusercontent.com%2FKhronosGroup%2FglTF-Sample-Assets%2F723ffc6706725b618b8c14ceb82e3e6904b08a76%2FModels%2FMaterialsVariantsShoe%2FglTF%2FMaterialsVariantsShoe.gltf)

Mobile

[View on GitHub](https://github.com/visgl/luma.gl/tree/master/examples/tutorials/hello-gltf)

```
// Loading source…
```

0.0

<!-- -->

s

Scroll to move the page

Use the material variant selector to change the shoe’s appearance.

## API[​](#api "Direct link to API")

`MaterialVariants` from `@luma.gl/engine/scenegraph` accepts named variants and explicit per-model material/parameter mappings. See [scene controllers](https://luma.gl/next/docs/api-guide/engine/scene-controllers.md) for the source-independent construction API.

For imported assets, `createScenegraphsFromGLTF()` exposes a `variants` controller. Read `names` to discover choices, call `selectVariant(name)` to apply one, and `resetVariant()` to restore authored defaults. The controller updates materials and pipeline state on existing models.

## Configuration[​](#configuration "Direct link to Configuration")

```
import {MaterialVariants} from '@luma.gl/engine/scenegraph';



// modelNode is an existing ModelNode; paintedMaterial is a compatible Material.

const variants = new MaterialVariants({

  variants: [{name: 'paint', index: 0}],

  bindings: [{

    modelNode,

    defaultMaterial: modelNode.model.material,

    defaultParameters: {...modelNode.model.parameters},

    mappings: new Map([[0, {

      material: paintedMaterial,

      parameters: {...modelNode.model.parameters}

    }]])

  }]

});

variants.selectVariant('paint');

variants.resetVariant();
```

Alternate materials must remain compatible with the original shader feature layout. Selecting a variant does not rebuild the model shader to add previously absent texture or alpha-cutoff defines.

### Imported variants[​](#imported-variants "Direct link to Imported variants")

The importer supplies the same engine controller with source variant names and resolved primitive mappings:

```
import {createScenegraphsFromGLTF} from '@luma.gl/engine/gltf';



const scenegraphs = createScenegraphsFromGLTF(device, gltf);

const variantName = scenegraphs.variants.names[0];

if (variantName) {

  scenegraphs.variants.selectVariant(variantName);

}

// Restore the original appearance.

scenegraphs.variants.resetVariant();
```

## Remarks[​](#remarks "Direct link to Remarks")

* [`KHR_materials_variants`](https://luma.gl/next/docs/api-reference/gltf/gltf-extensions.md#KHR_materials_variants) maps primitives to named materials. Unmapped primitives return to their default material when switching variants.
