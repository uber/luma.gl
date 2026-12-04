import{t as e}from"./get-platform-info-Du6LGxGY.js";import{t}from"./wgsl-shader-assembler-lRmRy96W.js";import{t as n}from"./kernel-BPsJT07U.js";var r=65535;function i(e,t){let n=s(t),r=Math.max(1,Math.ceil(e)),i=Math.min(r,n),a=Math.min(Math.ceil(r/i),n),o=Math.ceil(r/i/a);if(o>n)throw Error(`WebGPU dispatch requires ${r} workgroups, exceeding the 3D dispatch limit of ${n} per dimension`);return{x:i,y:a,z:o}}function a(e,t=`workgroupId`){return`((${t}.z * ${e.y}u + ${t}.y) * ${e.x}u + ${t}.x)`}function o(e,t,n=`workgroupId`,r=`localId`){return`(${a(e,n)} * ${t}u + ${r}.x)`}function s(e){return Number.isFinite(e)&&e>0?Math.floor(e):r}function c(e,t){switch(e){case`u32`:return`${t}u`;case`f32`:return Number.isInteger(t)?`${t}.0`:`${t}`;default:return`${t}`}}function l(e,t){switch(e){case`uint32`:return c(`u32`,Math.trunc(t));case`sint32`:return`${Math.trunc(t)}`;case`float32`:return c(`f32`,t);default:throw Error(`WebGPU operations only support 32-bit output types, got ${e}`)}}function u(e){switch(e){case`uint32`:return`0u`;case`sint32`:return`0`;case`float32`:return`0.0`;default:throw Error(`WebGPU operations only support 32-bit output types, got ${e}`)}}function d(e){switch(e){case`uint32`:return`u32`;case`sint32`:return`i32`;case`float32`:return`f32`;default:throw Error(`WebGPU operations only support 32-bit storage types, got ${e}`)}}var f=64,p=`GPGPU Operation Counts`,m=`Computation Runs`,h=new t;function g(e){return!e.isConstant||!e.value}function _({scope:t,module:r,elementWise:a=!1,expression:s,inputs:c,output:l,operationType:u=l.type,outputBuffer:_}){if(!r.source)throw Error(`WebGPU kernel ${r.name} requires WGSL source`);let w=C(c),E=w.map(([e,t])=>({name:e,input:t})),D=E.filter(({input:e})=>g(e)).map((e,t)=>({...e,index:t})),O=d(u),k=d(l.type),A={TYPE:O,RESULT_LEN:l.size.toString()},j=i(Math.ceil(l.length/f),_.device.limits.maxComputeWorkgroupsPerDimension);for(let[e,t]of w)A[`${e.toUpperCase()}_LEN`]=t.size.toString();let M=`
${T(r.source,A)}
${D.map(({name:e,input:t,index:n})=>v(e,t,n)).join(`
`)}
${E.map(({name:e,input:t})=>y(e,t,u)).join(`
`)}
${b(l,D.length)}
${x(l)}

@compute @workgroup_size(${f}) fn main(
  @builtin(workgroup_id) workgroupId: vec3<u32>,
  @builtin(local_invocation_id) localId: vec3<u32>
) {
  let rowIndex = ${o(j,f)};
  if (rowIndex >= ${l.length}u) {
    return;
  }

${E.map(({name:e})=>`  let ${e} = read_${e}(rowIndex);`).join(`
`)}
  var result: array<${k}, ${l.size}>;
${S(r.name,w,l,a,s)}
  write_result(rowIndex, result);
}
`,N=h.assembleWGSLShader({platformInfo:e(_.device),source:M,modules:r.dependencies,shaderStage:`compute`,scanVertexAttributes:!1}),P=new n(_.device,{source:N.source,shaderLayout:{bindings:[...D.map(({name:e},t)=>({name:e,type:`storage`,group:0,location:t})),{name:`result`,type:`storage`,group:0,location:D.length}]}});t&&t.retain(()=>P.destroy());let F=Object.fromEntries(D.map(({name:e,input:t})=>[e,t.buffer]));F.result=_;let I=t?t.commandEncoder.beginComputePass({}):_.device.beginComputePass({});_.device.statsManager.getStats(p).get(m).incrementCount(),P.dispatch(I,{bindings:F,...j}),I.end(),t||(_.device.submit(),P.destroy())}function v(e,t,n){return`@group(0) @binding(${n}) var<storage, read> ${e}: array<${d(t.type)}>;`}function y(e,t,n){let r=d(n),i=t.type===n?``:r,a=t.stride/t.ValueType.BYTES_PER_ELEMENT,o=t.offset/t.ValueType.BYTES_PER_ELEMENT;return g(t)?`fn read_${e}(rowIndex: u32) -> array<${r}, ${t.size}> {
  var value: array<${r}, ${t.size}>;
  let rowOffset = ${o}u + ${t.isConstant?`0u`:`rowIndex`} * ${a}u;
${Array.from({length:t.size},(t,n)=>i?`  value[${n}] = ${i}(${e}[rowOffset + ${n}u]);`:`  value[${n}] = ${e}[rowOffset + ${n}u];`).join(`
`)}
  return value;
}`:`fn read_${e}(_rowIndex: u32) -> array<${r}, ${t.size}> {
  return array<${r}, ${t.size}>(${w(t,i)});
}`}function b(e,t){return`@group(0) @binding(${t}) var<storage, read_write> result: array<${d(e.type)}>;`}function x(e){let t=e.stride/e.ValueType.BYTES_PER_ELEMENT,n=e.offset/e.ValueType.BYTES_PER_ELEMENT;return`fn write_result(rowIndex: u32, value: array<${d(e.type)}, ${e.size}>) {
  let rowOffset = ${n}u + rowIndex * ${t}u;
${Array.from({length:e.size},(e,t)=>`  result[rowOffset + ${t}u] = value[${t}];`).join(`
`)}
}`}function S(e,t,n,r,i){let a=``;if(i)for(let e=0;e<n.size;e++)a+=`  result[${e}] = ${i(e)};\n`;else if(r){let r=u(n.type),i=d(n.type);for(let o=0;o<n.size;o++){let n=t.map(([e,t])=>o<t.size?d(t.type)===i?`${e}[${o}]`:`${i}(${e}[${o}])`:r);a+=`  result[${o}] = ${e}(${n.join(`, `)});\n`}}else a+=`result = ${e}(${t.map(([e])=>e).join(`, `)});`;return a.trimEnd()}function C(e){return Array.isArray(e)?e.map((e,t)=>[`x${t}`,e]):Object.entries(e)}function w(e,t){let n=e.value;if(!n)throw Error(`Constant input ${e} is missing CPU values`);return Array.from({length:e.size},(e,r)=>c(t,n[r]??0)).join(`, `)}function T(e,t){for(let n in t)e=e.replaceAll(`{${n}}`,t[n]);return e}var E=({inputs:e,output:t,target:n,scope:r})=>{let i=e.map((e,t)=>[`x${t}`,e]);D(n.device.limits,i);let a=i.map(([e,t])=>`${e}: array<{TYPE}, ${t.size}>`).join(`, `),o=0;return _({scope:r,module:{name:`interleave`,source:`\
fn interleave(${a}) -> array<{TYPE}, {RESULT_LEN}> {
  var out: array<{TYPE}, {RESULT_LEN}>;
${i.map(([e,t])=>{let n=Array.from({length:t.size},(t,n)=>`  out[${o+n}] = ${e}[${n}];`).join(`
`);return o+=t.size,n}).join(`
`)}
  return out;
}
`},inputs:e,output:t,outputBuffer:n}),{success:!0}};function D(e,t){let n=t.filter(([,e])=>g(e)).length+1;if(n>e.maxStorageBuffersPerShaderStage)throw Error(`interleave() requires ${n} storage buffers, exceeding device limit ${e.maxStorageBuffersPerShaderStage}`);if(n>e.maxBindingsPerBindGroup)throw Error(`interleave() requires ${n} bindings, exceeding bind group limit ${e.maxBindingsPerBindGroup}`)}E.supportsEvaluationScope=!0;export{d as a,o as c,c as i,a as l,_ as n,u as o,l as r,i as s,E as t};