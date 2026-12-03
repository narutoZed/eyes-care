// node compact_shrubs.mjs <meshoptimizer module> <model data from slope_shrubs.py>
// Simplify each leaf mesh with the original UVs, retaining the full crown in the overview atlas.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [library,file]=process.argv.slice(2);
const {MeshoptSimplifier}=await import(pathToFileURL(path.resolve(library)));
await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures=true;
const prefix='WangyuanAssets.shrubs=';
const asset=JSON.parse((await fs.readFile(file,'utf8')).trim().slice(prefix.length,-1));
const read=(s,Type)=>new Type(Uint8Array.from(Buffer.from(s,'base64')).buffer);
const pack=v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength).toString('base64');
for(const [id,form] of asset.forms.entries()){
  const points=read(form.xyz,Int16Array),uv=read(form.uv,Uint16Array),normal=read(form.normal,Int8Array);
  const indices=Uint32Array.from(read(form.indices,Uint16Array));
  const positions=Float32Array.from(points,x=>x/12000),coords=Float32Array.from(uv,x=>x/65535);
  const [reduced]=MeshoptSimplifier.simplifyWithAttributes(indices,positions,3,coords,2,[.18,.18],null,3*(id<2?860:460),.064);
  const vertices=Array.from(new Set(reduced)),remap=new Map(vertices.map((v,i)=>[v,i]));
  function gather(array,stride){
    const data=new array.constructor(vertices.length*stride);
    vertices.forEach((v,i)=>data.set(array.subarray(v*stride,(v+1)*stride),i*stride));
    return pack(data);
  }
  form.xyz=gather(points,3);form.normal=gather(normal,3);form.uv=gather(uv,2);
  form.indices=pack(Uint16Array.from(reduced,v=>remap.get(v)));
  console.log(id,indices.length/3,reduced.length/3);
}
await fs.writeFile(file,prefix+JSON.stringify(asset)+';\n');
