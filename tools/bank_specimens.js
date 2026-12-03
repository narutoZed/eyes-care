// Offline model construction for the wooded bank. Loaded by bake_bank_specimens.mjs.
const {THREE:T,GLTFLoader}=Wangyuan3D;
const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true});
const size=320;
renderer.setSize(size,size,false);renderer.setClearColor(0,0);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
const scene=new T.Scene();
const sun=new T.DirectionalLight(0xffe6be,2.7),sky=new T.HemisphereLight(0xe1eaf3,0x819062,1.65);
sun.position.set(-1.4,2.7,1.9);sun.target.position.y=.48;sun.castShadow=true;
Object.assign(sun.shadow.camera,{left:-1.1,right:1.1,bottom:-1.1,top:1.1,near:.15,far:8});
sun.shadow.camera.updateProjectionMatrix();sun.shadow.mapSize.set(1024,1024);
sun.shadow.bias=-.00018;sun.shadow.normalBias=.0008;scene.add(sun,sun.target,sky);
const camera=new T.OrthographicCamera(-1,1,1,0,.05,7);
const models={},pictures={};
const v=(x,y,z)=>new T.Vector3(x,y,z);
function random(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);}
async function texture(key){
  if(!pictures[key]){
    const raw=await new T.TextureLoader().loadAsync(mats[key]);
    const [x,y,width,height]=key==='leaf'?[49,178,389,342]:[313,404,339,401];
    const patch=document.createElement('canvas');patch.width=width;patch.height=height;
    patch.getContext('2d').drawImage(raw.image,x,y,width,height,0,0,width,height);
    const tex=new T.CanvasTexture(patch);tex.colorSpace=T.SRGBColorSpace;pictures[key]=tex;raw.dispose();
  }
  return pictures[key];
}
async function shrub(seed,habit){
  const R=random(seed),group=new T.Group(),verts=[],uv=[],color=[],idx=[],wood=[],woodIds=[];
  const broad=habit>=4;
  function limb(a,b,r1,r2){
    const axis=b.clone().sub(a).normalize(),cross=axis.clone().cross(Math.abs(axis.y)<.9?v(0,1,0):v(1,0,0)).normalize(),other=axis.clone().cross(cross);
    const off=wood.length/3;
    for(const [pt,rad] of [[a,r1],[b,r2]])for(let i=0;i<5;i++){
      const t=i*2*Math.PI/5;
      wood.push(...pt.clone().addScaledVector(cross,rad*Math.cos(t)).addScaledVector(other,rad*Math.sin(t)).toArray());
    }
    for(let i=0;i<5;i++){const j=(i+1)%5;woodIds.push(off+i,off+j,off+i+5,off+j,off+j+5,off+i+5);}
  }
  function fan(a,b,width,brightness,twist){
    const d=b.clone().sub(a),side=v(-d.z,0,d.x).normalize(),base=verts.length/3;
    side.y=twist;side.normalize();
    for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const t=j*.5,l=(i-1)*width*.5,p=a.clone().addScaledVector(d,t).addScaledVector(side,l);
      p.y-=Math.abs(l)*.34+.08*d.length()*Math.sin(t*Math.PI);
      verts.push(...p.toArray());uv.push(i*.5,t);
      const light=brightness*(.89+.16*t);color.push(light*(broad?1.01:.89),light,light*(broad?.72:.80));
      if(j&&i){const k=base+j*3+i;idx.push(k-4,k-1,k,k-4,k,k-3);}
    }
  }
  const h0=[.09,.17,.32,.22,.26,.35][habit],girth=[.30,.23,.37,.32,.41,.35][habit];
  const lean=(R()-.42)*.11,angle=R()*6.28;
  const trunk=y=>v(lean*y*y+.011*Math.sin(y*5+angle)*y,y,.025*Math.sin(y*6+angle)*y);
  for(let j=0;j<9;j++)limb(trunk(j/9),trunk((j+1)/9),.016*(1-j/9)+.001,.016*(1-(j+1)/9)+.001);
  if(broad){
    const branch=(start,dir,len,radius,depth)=>{
      const mid=start.clone().addScaledVector(dir,len*.44);
      const drift=v(dir.x+(R()-.5)*.39,dir.y+.1,dir.z+(R()-.5)*.39).normalize();
      const end=mid.clone().addScaledVector(drift,len*.56);
      limb(start,mid,radius,radius*.73);limb(mid,end,radius*.73,radius*.48);
      if(depth<3){
        const bend=v(-dir.z,0,dir.x);if(bend.lengthSq()<.01)bend.x=1;bend.normalize();
        for(let j=0;j<3;j++){
          const side=(j-1)*(.57+.35*R()),root=start.clone().lerp(end,.49+.23*j);
          const twig=dir.clone().multiplyScalar(.61).addScaledVector(bend,side).add(v((R()-.5)*.30,.15+.47*R(),(R()-.5)*.30)).normalize();
          branch(root,twig,len*(.49+.22*R()),radius*.51,depth+1);
        }
      }
      if(depth>=2){
        for(let j=0;j<9;j++){
          const at=start.clone().lerp(end,.16+.84*R()),az=R()*6.28,rr=(.022+.044*R())*(habit===4?1.16:.96);
          const dest=at.clone().add(v(rr*Math.cos(az),rr*(R()-.38),rr*Math.sin(az)));
          fan(at,dest,rr*(.66+.55*R()),1.12+.50*R(),(R()-.5)*1.06);
        }
      }
    };
    for(let i=0;i<14;i++){
      const y=.21+i*.045,phi=i*2.39+.42*R(),spread=.52+.65*R();
      const dir=v(Math.cos(phi)*spread,.61+.64*R(),Math.sin(phi)*spread).normalize();
      branch(trunk(y),dir,(.22+.12*R())*(1.16-.50*y),.010*(1-.58*y),0);
    }
  }
  const levels=broad?0:22+Math.floor(R()*8);
  for(let j=0;j<levels;j++){
    const tier=(j+.23*R())/levels,y=h0+tier*(.99-h0),phase=2.399*j+angle+.6*R();
    const whorl=broad?2+Math.floor(3*R()):5+Math.floor(3*R());
    for(let i=0;i<whorl;i++){
      const az=phase+6.28*i/whorl+(R()-.5)*.55,dir=v(Math.cos(az),0,Math.sin(az));
      const root=trunk(y+.018*(R()-.5));
      const env=broad?Math.max(.22,Math.sin(Math.PI*(tier*.86+.11)))**.63:
        Math.pow(1-tier,habit===2?.46:.78)*(.58+.42*Math.min(1,tier*5));
      const len=girth*env*(.63+.64*R())*(.93+.15*Math.cos(az+1.65));
      const lift=broad?.05+.53*R():(habit===0?-.40:habit===2?.02:-.17)+.26*(R()-.5);
      const tip=root.clone().addScaledVector(dir,len);tip.y+=len*lift;
      const mid=root.clone().lerp(tip,.54);mid.y-=len*(broad?.08:.19);
      limb(root,mid,.0013+len*.019,.0012+len*.008);limb(mid,tip,.0013+len*.008,.0007);
      if(!broad&&habit===2&&tier<.35&&R()<.30)continue;
      const sub=broad?7:7+Math.floor(4*R());
      for(let k=0;k<sub;k++)for(const sign of [-1,1]){
        const t=(k+.45)/sub,stem=t<.54?root.clone().lerp(mid,t/.54):mid.clone().lerp(tip,(t-.54)/.46);
        const a=az+sign*(.52+.48*R()),length=len*((broad?.78:.53)*(1-.70*t))*(.60+.70*R());
        const end=stem.clone().add(v(Math.cos(a)*length,(broad?.35:habit===3?-.93:-.40)*length+(R()-.5)*.64*length,Math.sin(a)*length));
        if(broad||k%3===0)limb(stem,end,.0006+len*.007,.00045);
        fan(stem,end,length*(broad?.86:.72),.76+.34*R(),(R()-.5)*1.0);
        for(let l=0;l<(broad?4:2);l++){
          const at=stem.clone().lerp(end,.23+.19*l),aa=a+(l%2?1:-1)*(.43+.46*R()),rr=length*(.40+.20*R());
          const end2=at.clone().add(v(rr*Math.cos(aa),rr*(broad?(.2+.6*R()):(-.37+.55*R())),rr*Math.sin(aa)));
          fan(at,end2,rr*(broad?1.02:.85),.84+.28*R(),(R()-.5)*1.25);
        }
      }
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('color',new T.Float32BufferAttribute(color,3));g.setIndex(idx);g.computeVertexNormals();
  const foliage=new T.Mesh(g,new T.MeshStandardMaterial({map:await texture(broad?'leaf':'spray'),side:T.DoubleSide,roughness:.85,alphaTest:.29,vertexColors:true}));
  const trunkGeo=new T.BufferGeometry();trunkGeo.setAttribute('position',new T.Float32BufferAttribute(wood,3));trunkGeo.setIndex(woodIds);trunkGeo.computeVertexNormals();
  group.add(foliage,new T.Mesh(trunkGeo,new T.MeshStandardMaterial({color:habit===5?0x9a9880:0x65513b,roughness:.96})));
  return group;
}
async function scan(id){
  let key=['grass_medium_01','flower_heliophila'][id];
  if(!models[key])models[key]=(await new GLTFLoader().loadAsync(WangyuanAssets[key])).scene;
  const objs=[];models[key].traverse(o=>{if(o.isMesh)objs.push(o);});return objs;
}
function meadowTips(group,index,R){
  const verts=[],colors=[],ix=[];
  function tri(a,b,c,tint){const n=verts.length/3;for(const q of [a,b,c]){verts.push(...q.toArray());colors.push(...tint);}ix.push(n,n+1,n+2);}
  function stem(a,b,rad){
    const side=v(rad,0,rad*.3),side2=v(-rad*.18,0,rad);
    for(const s of [side,side2]){
      const l=a.clone().sub(s),r=a.clone().add(s),p=b.clone().sub(s),q=b.clone().add(s);
      tri(l,r,p,[.145,.212,.050]);tri(r,q,p,[.125,.193,.043]);
    }
  }
  for(let shoot=0;shoot<26;shoot++){
    const angle=R()*6.28,rad=.32*Math.sqrt(R());
    const foot=v(Math.cos(angle)*rad,0,Math.sin(angle)*rad);
    const tip=foot.clone().add(v(.13*(R()-.5),.43+.43*R(),.13*(R()-.5)));
    const elbow=foot.clone().lerp(tip,.62);elbow.x-=.035;stem(foot,elbow,.005);stem(elbow,tip,.003);
    for(let j=0;j<2;j++){
      const at=foot.clone().lerp(tip,.22+.21*j),phi=angle+j*2.35,dir=v(Math.cos(phi),.36,Math.sin(phi)),side=v(-dir.z,0,dir.x);
      const mid=at.clone().addScaledVector(dir,.078),end=at.clone().addScaledVector(dir,.16);
      tri(at,mid.clone().addScaledVector(side,.018),end,[.105,.245,.055]);tri(at,end,mid.clone().addScaledVector(side,-.022),[.138,.29,.075]);
    }
    const cream=index===3,blue=index===4;
    for(let head=0;head<(cream?6:blue?4:3);head++){
      const phi=R()*6.28,spread=(cream?.073:.042)*Math.sqrt(R());
      const at=tip.clone().add(v(spread*Math.cos(phi),cream?.036-.27*spread:-.07*head,spread*Math.sin(phi)));
      stem(tip.clone().add(v(0,-.11,0)),at,.0025);
      const normal=v(.90*Math.cos(phi),.30+.7*R(),.90*Math.sin(phi)).normalize();
      const u=v(-normal.z,0,normal.x).normalize(),w=normal.clone().cross(u);
      const count=cream?6:blue?5:8,sz=(cream?.026:blue?.036:.041)*(.7+.5*R());
      const flower=cream?[.91,.84,.65]:blue?[.49,.49,.86]:[.93,.65,.19];
      for(let k=0;k<count;k++){
        const az=2*Math.PI*k/count,axis=u.clone().multiplyScalar(Math.cos(az)).addScaledVector(w,Math.sin(az));
        const side=normal.clone().cross(axis),mid=at.clone().addScaledVector(axis,.66*sz);
        const edge=mid.clone().addScaledVector(side,sz*.31),other=mid.clone().addScaledVector(side,-sz*.31);
        const end=at.clone().addScaledVector(axis,sz).addScaledVector(normal,blue?.34*sz:.08*sz);
        tri(at,edge,other,flower);tri(edge,end,other,flower);
        tri(at.clone().addScaledVector(normal,.004),at.clone().addScaledVector(axis,sz*.25),at.clone().addScaledVector(side,sz*.19),[.72,.46,.10]);
      }
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(ix);g.computeVertexNormals();
  group.add(new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.9,side:T.DoubleSide})));
}

async function herb(index){
  const group=new T.Group(),R=random(index*107+441);
  const plants=await scan(index<3?0:1);
  const types=index<3?[0,1,3,6,7,8]:[0,1,2];
  const count=index===1?9: index===4?6:4;
  for(let j=0;j<count;j++){
    const proto=plants[types[(j+index)%types.length]],obj=proto.clone();
    proto.updateWorldMatrix(true,false);obj.geometry=proto.geometry.clone();
    for(const attr of ['position','normal']){
      const v=obj.geometry.getAttribute(attr);if(!v||!v.normalized)continue;
      const xyz=new Float32Array(v.count*3);
      for(let i=0;i<v.count;i++){xyz[3*i]=v.getX(i);xyz[3*i+1]=v.getY(i);xyz[3*i+2]=v.getZ(i);}
      obj.geometry.setAttribute(attr,new T.BufferAttribute(xyz,3));
    }
    obj.geometry.applyMatrix4(proto.matrixWorld);obj.quaternion.identity();obj.geometry.computeBoundingBox();const box=obj.geometry.boundingBox,center=box.getCenter(v(0,0,0));
    obj.geometry.translate(-center.x,-box.min.y,-center.z);const sz=box.max.y-box.min.y;
    const ht=(.49+.40*R())*(j===0?1.18:1);obj.scale.setScalar(ht/Math.max(.003,sz));
    obj.rotation.set(0,R()*6.28,(R()-.5)*.25);
    obj.position.set((R()-.5)*.83,0,(R()-.5)*.56);
    obj.material=obj.material.clone();obj.material.side=T.DoubleSide;obj.material.roughness=.92;if(index<3){obj.material.color.multiplyScalar(1.48);obj.material.emissive.setRGB(.030,.043,.013);}obj.material.transparent=false;obj.material.alphaTest=.32;obj.material.depthWrite=true;
    group.add(obj);
  }
  if(index>=3&&index<6)meadowTips(group,index,R);
  return group;
}
window.bake=async function(index){
  const object=index<6?await shrub(36721+1801*index,index):await herb(index-6);
  const box=new T.Box3().setFromObject(object),origin=box.getCenter(v(0,0,0)),ext=box.getSize(v(0,0,0));
  object.position.set(-origin.x,-box.min.y,-origin.z);const model=new T.Group();model.add(object);model.scale.setScalar(1/ext.y);
  const width=ext.x/ext.y*1.04, depth=ext.z/ext.y*1.02;
  camera.left=-width/2;camera.right=width/2;camera.bottom=-.012;camera.top=1.012;
  camera.position.set(0,0,3);camera.lookAt(0,0,0);camera.updateProjectionMatrix();
  const limits={value:new T.Vector2(-1e4,1e4)},depthPass={value:0};
  model.traverse(o=>{if(!o.isMesh)return;o.castShadow=true;o.receiveShadow=true;
    const m=o.material;m.onBeforeCompile=sh=>{
      sh.uniforms.layerRange=limits;sh.uniforms.depthPass=depthPass;
      sh.vertexShader='varying float sampleZ;\n'+sh.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nsampleZ=(modelMatrix*vec4(transformed,1.)).z;');
      sh.fragmentShader='varying float sampleZ;uniform vec2 layerRange;uniform float depthPass;\n'+sh.fragmentShader.replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(sampleZ<layerRange.x||sampleZ>=layerRange.y)discard;');
      sh.fragmentShader=sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif(depthPass>.0)gl_FragColor=vec4(vec3(.5+sampleZ*depthPass),1.);');
    };m.needsUpdate=true;
  });
  scene.add(model);renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
  const images=[],relief=[],depthCanvas=document.createElement('canvas');depthCanvas.width=depthCanvas.height=size;
  const dc=depthCanvas.getContext('2d',{willReadFrequently:true});
  for(let layer=0;layer<3;layer++){
    limits.value.set(depth*(layer/3-.5),depth*((layer+1)/3-.5));
    depthPass.value=0;renderer.render(scene,camera);images.push(canvas.toDataURL('image/png').split(',')[1]);
    depthPass.value=1/depth;renderer.render(scene,camera);
    dc.clearRect(0,0,size,size);dc.drawImage(canvas,0,0);
    const pixels=dc.getImageData(0,0,size,size).data;
    for(let row=0;row<=5;row++)for(let col=0;col<=4;col++){
      const cx=col*size/4,cy=(1-row/5)*size;let sum=0,weight=0;
      for(let y=Math.max(0,Math.floor(cy-size*.10));y<Math.min(size,cy+size*.10);y+=2)
        for(let x=Math.max(0,Math.floor(cx-size*.125));x<Math.min(size,cx+size*.125);x+=2){
          const i=4*(y*size+x),a=pixels[i+3]/255;sum+=a*(pixels[i]/255-.5);weight+=a;
        }
      relief.push(Math.round(1000*(weight>1?sum/weight:((layer+.5)/3-.5)))/1000);
    }
  }
  scene.remove(model);
  model.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
  return {width,depth,images,relief};
};
