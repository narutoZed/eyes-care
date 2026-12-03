// Import one Poly Haven Flower Heliophila specimen without the unused siblings.
// node tools/pack_alpine_flower.mjs <unpacked 1k glTF folder> <meshoptimizer module> <src/实景>
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [dir,lib,dest]=process.argv.slice(2),{MeshoptSimplifier}=await import(pathToFileURL(path.resolve(lib)));
await MeshoptSimplifier.ready;
const gltf=JSON.parse(await fs.readFile(path.join(dir,'scene.gltf'),'utf8'));
const source=await fs.readFile(path.join(dir,gltf.buffers[0].uri));
const buf=source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength);
function read(id){
  const a=gltf.accessors[id],v=gltf.bufferViews[a.bufferView],T={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType];
  return new T(buf,(v.byteOffset||0)+(a.byteOffset||0),a.count*({SCALAR:1,VEC2:2,VEC3:3}[a.type]));
}
const p=gltf.meshes.at(-1).primitives[0],pos=read(p.attributes.POSITION),st=read(p.attributes.TEXCOORD_0),n=read(p.attributes.NORMAL);
const [index]=MeshoptSimplifier.simplify(Uint32Array.from(read(p.indices)),pos,3,1800*3,.028);
const ids=Array.from(new Set(index)),map=new Map(ids.map((id,i)=>[id,i]));
const bounds=gltf.accessors[p.attributes.POSITION],lo=bounds.min,hi=bounds.max,h=hi[1]-lo[1],mid=[(lo[0]+hi[0])/2,lo[1],(lo[2]+hi[2])/2];
const enc=data=>Buffer.from(data.buffer,data.byteOffset,data.byteLength).toString('base64');
const xyz=Int16Array.from(ids.flatMap(i=>mid.map((v,k)=>Math.round((pos[i*3+k]-v)/h*12000))));
const normals=Int8Array.from(ids.flatMap(i=>[0,1,2].map(k=>Math.round(127*n[i*3+k]))));
const uv=Uint16Array.from(ids.flatMap(i=>[0,1].map(k=>Math.round(65535*st[i*2+k]))));
const mat=gltf.materials[p.material].pbrMetallicRoughness,tex=gltf.images[gltf.textures[mat.baseColorTexture.index].source];
const data={vertices:enc(xyz),normals:enc(normals),uv:enc(uv),indices:enc(Uint16Array.from(index,i=>map.get(i))),
  colour:'data:image/jpeg;base64,'+(await fs.readFile(path.join(dir,tex.uri))).toString('base64')};
await fs.writeFile(path.join(dest,'岩脚花株.js'),'WangyuanAssets.alpineFlower='+JSON.stringify(data)+';\n');
console.log('Flower triangles',index.length/3);
