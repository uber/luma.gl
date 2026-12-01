# @luma.gl/engine/scenegraph

A scenegraph arranges objects in a hierarchy. A group applies its transform to its descendants. A model node places an Engine model in that hierarchy. Traverse the group to visit its leaves with their accumulated world transforms.

```
import {GroupNode, ModelNode} from '@luma.gl/engine/scenegraph';



const root = new GroupNode({children: [new ModelNode({model})]});
```

The subpath also provides node controllers for skins, material variants, billboards, lights, and audio. A scene can be built directly or populated by a loader. See the [scenegraph guide](https://luma.gl/next/docs/api-guide/engine/scenegraph.md) for traversal and the [glTF reference](https://luma.gl/next/docs/api-reference/gltf.md) for loading scenes.
