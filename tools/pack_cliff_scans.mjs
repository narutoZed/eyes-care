// Compile the original Poly Haven glTF scans to native WebGL buffers.
// node pack_cliff_scans.mjs <model folders> <meshoptimizer module> <src/实景>
// Each input folder contains its original scene.gltf and prepared colour.webp / normal.webp.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const [root,library,out]=process.argv.slice(2);
const {MeshoptSimplifier}=await import(pathToFileURL(path.resolve(library)));
await MeshoptSimplifier.ready;
const encode=array=>Buffer.from(array.buffer,array.byteOffset,array.byteLength).toString('base64');
const models=[];
for(const [key,highBudget,lowBudget] of [['mountainside',8500,900],['rock_face_01',4200,490],['rock_face_02',5600,630]]){
  const dir=path.join(root,key),g=JSON.parse(await fs.readFile(path.join(dir,'scene.gltf'),'utf8'));
  const file=await fs.readFile(path.join(dir,g.buffers[0].uri)),buf=file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength);
  function accessor(id){
    const a=g.accessors[id],v=g.bufferViews[a.bufferView],arity={SCALAR:1,VEC2:2,VEC3:3}[a.type];
    const ctor={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType];
    const start=(a.byteOffset||0)+(v.byteOffset||0);
    if(v.byteStride&&v.byteStride!==arity*ctor.BYTES_PER_ELEMENT)throw Error('Unexpected interleaved scan');
    return new ctor(buf,start,a.count*arity);
  }
  const primitive=g.meshes[0].primitives[0],position=accessor(primitive.attributes.POSITION),uv=accessor(primitive.attributes.TEXCOORD_0);
  const normal=accessor(primitive.attributes.NORMAL),indices=Uint32Array.from(accessor(primitive.indices));
  const [fine]=MeshoptSimplifier.simplify(indices,position,3,highBudget*3,.020);
  const [coarse]=MeshoptSimplifier.simplify(fine,position,3,lowBudget*3,.075);
  const vertices=Array.from(new Set([...fine,...coarse])),remap=new Map(vertices.map((id,i)=>[id,i]));
  const lo=g.accessors[primitive.attributes.POSITION].min,hi=g.accessors[primitive.attributes.POSITION].max;
  const scale=hi[1]-lo[1],center=[(hi[0]+lo[0])*.5,lo[1],(lo[2]+hi[2])*.5];
  const xyz=new Int16Array(vertices.length*3),norm=new Int8Array(vertices.length*3),st=new Uint16Array(vertices.length*2);
  for(const [o,i] of vertices.entries()){
    for(let k=0;k<3;k++){
      xyz[3*o+k]=Math.round((position[3*i+k]-center[k])/scale*20000);
      norm[3*o+k]=Math.round(127*Math.max(-1,Math.min(1,normal[3*i+k])));
    }
    for(let k=0;k<2;k++)st[2*o+k]=Math.round(Math.max(0,Math.min(1,uv[2*i+k]))*65535);
  }
  const packIndex=ids=>encode(Uint16Array.from(ids,i=>remap.get(i)));
  if(vertices.length>65535)throw Error('Scan exceeds 16-bit index budget');
  const texture=async name=>'data:image/webp;base64,'+(await fs.readFile(path.join(dir,name+'.webp'))).toString('base64');
  const rim=await fs.readFile(path.join(dir,'rim.u8'));
  if(rim.length!==position.length/3)throw Error('Invalid boundary weights');
  models.push({key,metres:scale,edge:encode(Uint8Array.from(vertices,id=>rim[id])),vertices:encode(xyz),normals:encode(norm),uv:encode(st),fine:packIndex(fine),coarse:packIndex(coarse),
    colour:await texture('colour'),normalMap:await texture('normal')});
  console.log(key,'source',indices.length/3,'fine',fine.length/3,'coarse',coarse.length/3,'vertices',vertices.length);
}
await fs.writeFile(path.join(out,'岩体扫描.js'),'WangyuanAssets.cliffScans='+JSON.stringify(models)+';\n');
