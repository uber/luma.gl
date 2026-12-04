# Function: getScenegraphDepth()

> **getScenegraphDepth**(`bounds`, `worldMatrix`, `viewMatrix`): `number`

Defined in: [modules/engine/src/scenegraph/group-node.ts:227](https://github.com/visgl/luma.gl/blob/master/modules/engine/src/scenegraph/group-node.ts#L227)

Positive camera-space depth at the center of local bounds, or the node origin without bounds.

## Parameters[​](#parameters "Direct link to Parameters")

### bounds[​](#bounds "Direct link to bounds")

\[`number`\[], `number`\[]] | `null`

### worldMatrix[​](#worldmatrix "Direct link to worldMatrix")

`Matrix4`

### viewMatrix[​](#viewmatrix "Direct link to viewMatrix")

`Matrix4`

## Returns[​](#returns "Direct link to Returns")

`number`
