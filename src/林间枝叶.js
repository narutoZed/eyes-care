// Forest margins expose the spaces between boughs. A small set of specimens
// carries full 3D optical density sampled from the original textured glTFs.
const LivingBotany=(()=>{
  const {T}=World;
  const wind=`
    vec2 hillsideWind(vec3 root,float t){
      float a=dot(root.xz,vec2(.038,-.026));
      float b=dot(root.xz,vec2(.015,.049));
      float gust=.5+.5*sin(.48*t-a-.78*sin(b*.69+.21*t));
      return vec2(.82,-.54)*(.23+.77*gust*gust)*sin(.83*t-a)
        +vec2(.23,.31)*sin(1.29*t-b);
    }`;

  async function volumeTexture(uri,size){
    const image=await World.img(uri),[nx,ny,nz]=size;
    const canvas=Nature.layer(image.width,image.height),ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,image.width,image.height).data;
    const half=image.width/2,cols=half/nx,out=new Uint8Array(nx*ny*nz*4);
    for(let z=0;z<nz;z++)for(let y=0;y<ny;y++){
      const src=4*((Math.floor(z/cols)*ny+y)*image.width+(z%cols)*nx);
      let dest=4*(z*ny+y)*nx;
      for(let i=0;i<4*nx;i+=4,dest+=4){
        out[dest]=pixels[src+i];out[dest+1]=pixels[src+i+1];out[dest+2]=pixels[src+i+2];
        out[dest+3]=pixels[src+i+4*half];
      }
    }
    canvas.width=canvas.height=1;
    const texture=new T.Data3DTexture(out,nx,ny,nz);
    texture.format=T.RGBAFormat;texture.type=T.UnsignedByteType;texture.unpackAlignment=1;
    texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
    texture.generateMipmaps=true;texture.needsUpdate=true;
    return texture;
  }

  async function treeMaterial(w,form,clock){
    const [pigment,direction]=await Promise.all([volumeTexture(form.colour,form.size),volumeTexture(form.light,form.size)]);
    return new T.ShaderMaterial({side:T.FrontSide,transparent:true,depthWrite:false,
      uniforms:{pigment:{value:pigment},direction:{value:direction},box:{value:new T.Vector3(...form.extent)},
        base:{value:new T.Vector3(...form.origin)},cells:{value:form.size[1]/form.extent[1]},
        bankSun:w.morning.uniforms.lakeSun,time:clock},
      vertexShader:wind+`uniform vec3 box,base,bankSun;uniform float time;
        varying vec3 entry,eye,root,localSun,weather;varying vec2 bend;varying vec4 startClip,rayClip;
        void main(){
          mat4 mv=modelViewMatrix*instanceMatrix;
          // Add a little air around the crown, including the displaced leader.
          entry=base+position*box*1.09+box*.5;
          eye=(inverse(mv)*vec4(0.,0.,0.,1.)).xyz;
          root=instanceMatrix[3].xyz;
          vec2 breeze=hillsideWind(root,time);
          bend=(inverse(mat3(instanceMatrix))*vec3(breeze.x,0.,breeze.y)).xz*length(instanceMatrix[1].xyz);
          localSun=normalize(inverse(mat3(instanceMatrix))*bankSun);weather=instanceColor;
          startClip=projectionMatrix*mv*vec4(entry,1.);
          rayClip=projectionMatrix*mv*vec4(entry-eye,0.);gl_Position=startClip;
        }`,
      fragmentShader:LakeDaylight.basin+`precision highp sampler3D;
        uniform sampler3D pigment,direction;uniform vec3 box,base,bankSun;uniform float cells,time;
        varying vec3 entry,eye,root,localSun,weather;varying vec2 bend;varying vec4 startClip,rayClip;
        void main(){
          vec3 ray=entry-eye;float viewLength=length(ray);ray/=viewLength;
          vec3 signRay=mix(vec3(-1.),vec3(1.),greaterThanEqual(ray,vec3(0.)));
          vec3 boundary=base+box*(.5+.545*signRay);
          vec3 exits=(boundary-entry)/(signRay*max(abs(ray),vec3(.00001)));
          float lengthRay=min(exits.x,min(exits.y,exits.z));if(lengthRay<=.0001)discard;
          float pixel=max(length(dFdx(entry)),length(dFdy(entry)));
          float steps=clamp(lengthRay/max(.010,pixel*.60),12.,66.);
          float dt=lengthRay/ceil(steps),lod=clamp(log2(max(.9,cells*max(pixel*.72,dt*.24))),0.,4.);
          float transmit=1.,hit=-1.;vec3 ink=vec3(0.);
          for(int i=0;i<66;i++){
            if(float(i)>=ceil(steps)||transmit<.018)break;
            float dist=(float(i)+.5)*dt;vec3 at=entry+ray*dist;
            float flex=smoothstep(.18,1.,at.y);
            at.xz-=bend*flex*(.018+.006*sin(at.y*11.+weather.r*7.));
            vec3 uv=(at-base)/box;
            if(any(lessThan(uv,vec3(0.)))||any(greaterThan(uv,vec3(1.))))continue;
            vec4 v=textureLod(pigment,uv,lod);if(v.a<.009)continue;
            float absorption=clamp((v.a-.019)*1.65,0.,.982);
            float opacity=1.-pow(max(.002,1.-absorption),1.45*cells*dt);
            vec4 face=textureLod(direction,uv,lod)/v.a;
            vec3 n=face.rgb*2.-1.;float sky=clamp(face.a,.30,1.);
            vec3 rgb=pow(clamp(v.rgb/v.a,0.,1.),vec3(.95));
            rgb=mix(vec3(dot(rgb,vec3(.25,.62,.13))),rgb,.77);
            float beam=weather.b*(.30+.70*weather.g);
            float sunward=clamp(.43+.57*dot(n,localSun),0.,1.);
            float rim=max(0.,dot(normalize(localSun-ray),n));
            vec3 light=mix(vec3(.72,.82,.87),vec3(1.20,1.11,.93),beam*sunward);
            vec3 lit=(rgb*light*(.32+.73*sky)+vec3(.010,.016,.008)*rim*sky);
            ink+=transmit*opacity*pow(lit,vec3(2.2));transmit*=1.-opacity;
            if(hit<0.&&transmit<.82)hit=dist;
          }
          float alpha=1.-transmit;if(alpha<.065)discard;
          vec3 c=pow(ink/alpha,vec3(1./2.2));
          if(hit<0.)hit=.5*lengthRay;
          vec4 depth=startClip+rayClip*(hit/viewLength);
          gl_FragDepth=.5+.5*depth.z/depth.w;
          gl_FragColor=vec4(pow(basinAir(c,root,bankSun),vec3(2.2)),alpha);
          #include <colorspace_fragment>
        }`});
  }

  function tuft(kind){
    const rand=seededRandom(7317+kind*997),p=[],col=[],part=[],faces=[],far=[];
    const v=(x,y,z)=>new T.Vector3(x,y,z);
    function triangle(a,b,c,color,organ){
      const first=p.length/3;
      for(const pt of [a,b,c]){p.push(pt.x,pt.y,pt.z);col.push(...color);part.push(organ);}
      faces.push(first,first+1,first+2);
    }
    function stem(a,b,r,g){
      const axis=b.clone().sub(a).normalize(),u=v(axis.y,-axis.x,0).normalize(),z=axis.clone().cross(u);
      for(let k=0;k<3;k++){
        const side=t=>u.clone().multiplyScalar(Math.cos(t)*r).addScaledVector(z,r*Math.sin(t));
        const x=side(k*2.0944),y=side((k+1)*2.0944);
        triangle(a.clone().add(x),a.clone().add(y),b.clone().addScaledVector(y,.65),g,0);
        triangle(a.clone().add(x),b.clone().addScaledVector(y,.65),b.clone().addScaledVector(x,.65),g,0);
      }
    }
    function blade(a,dir,len,width){
      const tangent=v(-dir.z,0,dir.x).normalize(),mid=a.clone().addScaledVector(dir,len*.48);
      const end=a.clone().addScaledVector(dir,len);mid.y+=len*.18;end.y-=len*.13;
      const rib=mid.clone();rib.y+=width*.32;
      for(const side of [-1,1]){
        const edge=mid.clone().addScaledVector(tangent,side*width);
        const green=side>0?[.30,.385,.17]:[.21,.319,.135];
        triangle(a,edge,rib,green,1);triangle(rib,edge,end,green,1);
      }
    }
    for(let i=0;i<(kind===0?12:7);i++){
      const start=faces.length,phi=rand()*6.283,r=.31*Math.sqrt(rand());
      const foot=v(r*Math.cos(phi),0,r*Math.sin(phi));
      const elbow=foot.clone().add(v(.09*Math.cos(phi),.26+.17*rand(),.09*Math.sin(phi)));
      const tip=elbow.clone().add(v(.12*Math.cos(phi+.5),.30+.28*rand(),.12*Math.sin(phi+.5)));
      stem(foot,elbow,.012,[.28,.32,.16]);stem(elbow,tip,.007,[.37,.39,.20]);
      for(let j=0;j<3;j++){
        const dir=phi+j*2.42+.34*rand();
        blade(foot.clone().lerp(elbow,j*.24),v(Math.cos(dir),.52+.42*rand(),Math.sin(dir)),
          (kind===0?.44:.24)*(.70+.52*rand()),kind===0?.014:.035);
      }
      if(kind===0){
        for(let j=0;j<7;j++)for(const side of [-1,1]){
          const angle=phi+side*(.43+rand()*.71)+j*.74,len=.115*(1-j/10);
          const root=elbow.clone().lerp(tip,.59+j*.063);
          const end=root.clone().add(v(len*Math.cos(angle),len*(.38+rand()),len*Math.sin(angle)));
          const rim=end.clone().add(v(-.014*Math.sin(angle),.026,.014*Math.cos(angle)));
          triangle(root,end,rim,[.60,.555,.34],2);
        }
      }else for(let head=0;head<(kind===1?5:4);head++){
        const a=phi+head*2.4,branch=tip.clone().add(v(.085*Math.cos(a),.08-.016*head,.085*Math.sin(a)));
        stem(tip.clone().add(v(0,-.093,0)),branch,.0035,[.34,.39,.19]);
        const normal=v(.64*Math.cos(a),kind===1?.93:.34,.64*Math.sin(a)).normalize();
        const u=v(-normal.z,0,normal.x).normalize(),t=normal.clone().cross(u);
        const cream=kind===1,n=cream?7:5,rad=cream?.038:.051;
        for(let k=0;k<n;k++){
          const ang=k*2*Math.PI/n,axis=u.clone().multiplyScalar(Math.cos(ang)).addScaledVector(t,Math.sin(ang));
          const side=normal.clone().cross(axis),mid=branch.clone().addScaledVector(axis,.70*rad);
          const left=mid.clone().addScaledVector(side,.31*rad),right=mid.clone().addScaledVector(side,-.31*rad);
          const end=branch.clone().addScaledVector(axis,rad).addScaledVector(normal,(cream?.12:.45)*rad);
          const tone=cream?[.78,.745,.58]:[.46,.49,.70];
          triangle(branch,left,right,tone,2);triangle(left,end,right,tone,2);
          triangle(branch.clone().addScaledVector(normal,.005),branch.clone().addScaledVector(axis,.30*rad),branch.clone().addScaledVector(side,.24*rad),[.71,.52,.18],2);
        }
      }
      if(i%3===0)far.push(...faces.slice(start));
    }
    const g=new T.BufferGeometry();
    for(const [name,data,stride] of [['position',p,3],['color',col,3],['organ',part,1]])
      g.setAttribute(name,new T.Float32BufferAttribute(data,stride));
    const detailed=new T.Uint16BufferAttribute(faces,1),wide=new T.Uint16BufferAttribute(far,1);
    g.setIndex(detailed);g.computeVertexNormals();g.setIndex(wide);
    window.wangyuanViewport?.listenZoom(v=>g.setIndex(v.zoom>2.5?detailed:wide));return g;
  }
  function forbMaterial(w,clock){
    return new T.ShaderMaterial({uniforms:{bankSun:w.morning.uniforms.lakeSun,time:clock},side:T.DoubleSide,vertexColors:true,
      vertexShader:wind+`attribute float organ;uniform float time;varying vec3 leaf,pt,n;varying vec2 illum;varying float tip;
        void main(){vec3 p=position,root=instanceMatrix[3].xyz;vec2 force=hillsideWind(root,time);
          float y=max(p.y,0.),seed=instanceColor.r,flex=y*y*(.11+.09*seed);
          p.xz+=(inverse(mat3(instanceMatrix))*vec3(force.x,0.,force.y)).xz*length(instanceMatrix[1].xyz)*flex;
          p.x+=max(0.,organ-1.)*.02*y*sin(2.05*time+seed*12.+p.x*7.);
          vec4 q=instanceMatrix*vec4(p,1.);pt=q.xyz;n=normalize(transpose(inverse(mat3(instanceMatrix)))*normal);
          leaf=color;tip=organ;illum=instanceColor.gb;
          gl_Position=projectionMatrix*modelViewMatrix*q;}`,
      fragmentShader:LakeDaylight.basin+`uniform vec3 bankSun;varying vec3 leaf,pt,n;varying vec2 illum;varying float tip;
        void main(){vec3 face=normalize(n);float angle=abs(dot(face,bankSun));
          float beam=illum.y*smoothstep(.015,.41,illum.x)*(.42+.58*illum.x);
          vec3 lit=leaf*basinLight(.17+.69*angle,beam,.80)*mix(vec3(.75,.87,.76),vec3(.91,.94,.92),step(1.5,tip));
          lit+=leaf*vec3(.16,.13,.064)*smoothstep(.71,1.,dot(normalize(pt),bankSun))*clamp(tip,0.,1.);
          gl_FragColor=vec4(pow(basinAir(lit,pt,bankSun),vec3(2.2)),1.);
          #include <colorspace_fragment>
        }`});
  }
  function branchShape(data){
    const unpack=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
    const g=new T.BufferGeometry();
    const p=Float32Array.from(new Int16Array(unpack(data.p).buffer),x=>x/16000);
    g.setAttribute('position',new T.Float32BufferAttribute(p,3));
    g.setAttribute('normal',new T.BufferAttribute(new Int8Array(unpack(data.n).buffer),3,true));
    g.setAttribute('color',new T.BufferAttribute(unpack(data.rgb),3,true));
    g.setIndex(new T.Uint16BufferAttribute(new Uint16Array(unpack(data.idx).buffer),1));
    g.computeBoundingSphere();return g;
  }
  function barkMaterial(w,clock){
    return new T.ShaderMaterial({vertexColors:true,side:T.DoubleSide,uniforms:{time:clock,bankSun:w.morning.uniforms.lakeSun},
      vertexShader:wind+`uniform float time;varying vec3 baseC,site,N;varying vec2 light;
        void main(){vec3 p=position;
          vec2 flow=hillsideWind(instanceMatrix[3].xyz,time);
          vec3 dir=inverse(mat3(instanceMatrix))*vec3(flow.x,0.,flow.y)*length(instanceMatrix[1].xyz);
          p.xz+=dir.xz*smoothstep(.18,1.,p.y)*(.018+.006*sin(p.y*11.+instanceColor.r*7.));
          vec4 q=instanceMatrix*vec4(p,1.);site=q.xyz;N=normalize(transpose(inverse(mat3(instanceMatrix)))*normal);
          baseC=color;light=instanceColor.gb;gl_Position=projectionMatrix*modelViewMatrix*q;}`,
      fragmentShader:LakeDaylight.basin+`uniform vec3 bankSun;varying vec3 baseC,site,N;varying vec2 light;
        void main(){vec3 pigment=mix(vec3(dot(baseC,vec3(.26,.62,.12))),baseC,.85)*.84+vec3(.024,.023,.021);
          float facing=max(0.,dot(normalize(N),bankSun));vec3 lit=pigment*basinLight(facing,light.y,.69);
          gl_FragColor=vec4(pow(basinAir(lit,site,bankSun),vec3(2.2)),1.);
          #include <colorspace_fragment>
        }`});
  }
  async function outerSprays(w,form,kind,clock){
    const bytes=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
    const centres=new Int16Array(bytes(form.tips.centres).buffer),sky=bytes(form.tips.sky);
    const coords=[],uv=[],shade=[],indices=[],rng=seededRandom(8411+kind);
    for(let j=0;j<sky.length;j++){
      const x=centres[3*j]/16000,y=centres[3*j+1]/16000,z=centres[3*j+2]/16000;
      const angle=Math.atan2(z,x)+(rng()-.5)*1.7,c=Math.cos(angle),s=Math.sin(angle);
      const length=(kind===1?.044:.068)*(.57+.77*rng())*(1.16-.34*y);
      const width=length*(kind===1?.54:.64),bend=(kind===1?.34:-.33)+(rng()-.5)*.87;
      const base=coords.length/3;
      for(let row=0;row<3;row++)for(let col=0;col<2;col++){
        const t=row/2,r=(t-.34)*length,l=(col-.5)*width;
        coords.push(x+c*r-s*l,y+length*(bend*(t-.34)-.14*Math.sin(Math.PI*t)),z+s*r+c*l);
        uv.push(col,t);shade.push(sky[j]/255*(.86+.14*t));
      }
      indices.push(base,base+1,base+3,base,base+3,base+2,base+2,base+3,base+5,base+2,base+5,base+4);
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(coords,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('skyLight',new T.Float32BufferAttribute(shade,1));
    g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();
    const map=await World.texture(form.tips.map,false);map.anisotropy=4;
    const mat=new T.ShaderMaterial({side:T.DoubleSide,uniforms:{time:clock,tipMap:{value:map},bankSun:w.morning.uniforms.lakeSun},
      vertexShader:wind+`attribute float skyLight;uniform float time;varying vec2 st;varying vec3 N,site,light;
        void main(){vec3 p=position;vec2 flow=hillsideWind(instanceMatrix[3].xyz,time);
          vec3 dir=inverse(mat3(instanceMatrix))*vec3(flow.x,0.,flow.y)*length(instanceMatrix[1].xyz);
          p.xz+=dir.xz*smoothstep(.18,1.,p.y)*(.018+.006*sin(p.y*11.+instanceColor.r*7.));
          p.x+=.0016*uv.y*sin(2.3*time+p.x*21.+p.z*12.+instanceColor.r*9.);
          vec4 q=instanceMatrix*vec4(p,1.);site=q.xyz;st=uv;
          N=normalize(transpose(inverse(mat3(instanceMatrix)))*normal);
          light=vec3(instanceColor.gb,skyLight);gl_Position=projectionMatrix*modelViewMatrix*q;}`,
      fragmentShader:LakeDaylight.basin+`uniform sampler2D tipMap;uniform vec3 bankSun;varying vec2 st;varying vec3 N,site,light;
        void main(){vec4 t=texture2D(tipMap,st);if(t.a<.34)discard;
          float face=abs(dot(normalize(N),bankSun));float beam=light.y*(.27+.73*light.x);
          vec3 leaf=mix(vec3(dot(t.rgb,vec3(.25,.63,.12))),t.rgb,.76);
          vec3 c=(leaf+.012)*basinLight(face,beam,.77)*(.67+.43*light.z);
          gl_FragColor=vec4(pow(basinAir(c,site,bankSun),vec3(2.2)),1.);
          #include <colorspace_fragment>
        }`});
    return {g,mat};
  }

  const worlds=new WeakMap();
  async function prepare(w){
    const clock={value:0};w.tick.push(t=>{clock.value=t;});
    const forms=WangyuanAssets.liveTrees;
    const treeMats=await Promise.all(forms.map(f=>treeMaterial(w,f,clock)));
    const herbMat=forbMaterial(w,clock),wood=barkMaterial(w,clock);
    const branches=forms.map(form=>form.branches.map(branchShape)),trunks=[];
    const sprayForms=await Promise.all(forms.map((f,k)=>outerSprays(w,f,k,clock)));
    const edges=[];
    let level=0,showTips=false;
    window.wangyuanViewport?.listenZoom(v=>{
      const detail=v.zoom>=3.9;
      if(detail!==showTips){showTips=detail;for(const m of edges)m.visible=detail;}
      const next=v.zoom>2.7?1:0;if(level===next)return;level=next;
      for(const [mesh,k] of trunks)mesh.geometry=branches[k][level];
    });
    function trunk(k,sites){
      const mesh=new T.InstancedMesh(branches[k][level],wood,sites);
      mesh.name='林间实形 · 树干与分枝';trunks.push([mesh,k]);return mesh;
    }
    function outer(k,count){
      const model=sprayForms[k],mesh=new T.InstancedMesh(model.g,model.mat,count);
      mesh.name='林间实形 · 透光枝梢';mesh.visible=showTips;edges.push(mesh);return mesh;
    }
    return {geometry:[new T.BoxGeometry(),new T.BoxGeometry(),new T.BoxGeometry(),tuft(0),tuft(1),tuft(2)],
      mats:[...treeMats,herbMat,herbMat,herbMat],forms,trunk,outer};
  }
  async function create(w){
    if(!worlds.has(w))worlds.set(w,prepare(w));
    const {geometry,mats,forms,trunk,outer}=await worlds.get(w),tiles=new Map();
    function select(id,x,d,y,h,span,seed,side,sun){

      const pick=Nature.noise(x*2.7+seed*9,d*2.81-seed*6);
      const near=d<118;
      let k;
      if(id<6||id>=12){
        if(h<(id>=12?.48:1.20)||pick>(id>=12?.14:near?.66:.085))return false;
        k=id>=4?1:(id===2||id===3)?2:0;
      }else{
        if(pick>(near?.45:.13))return false;
        k=id<9?3:id===10?5:4;
      }
      const key=[k,Math.floor(x/154),Math.floor(d/140)].join('/');
      if(!tiles.has(key))tiles.set(key,{k,sites:[]});
      tiles.get(key).sites.push([x,d,y,h,span,seed,side,sun]);return true;
    }
    function put(parent){
      const pose=new T.Object3D(),tint=new T.Color();
      for(const {k,sites} of tiles.values()){
        const mesh=new T.InstancedMesh(geometry[k],mats[k],sites.length);
        mesh.name=k<3?'林间实形 · 枝叶体积':'林间实形 · 草穗与野花';
        sites.sort((a,b)=>Math.hypot(b[0],b[1])-Math.hypot(a[0],a[1]));
        sites.forEach(([x,d,y,h,span,seed,side,sun],i)=>{
          pose.position.set(x,y,-d);pose.rotation.set((seed-.5)*.045,seed*6.283,(seed-.5)*.039);
          pose.scale.set(h*span,h,h*span);pose.updateMatrix();mesh.setMatrixAt(i,pose.matrix);
          mesh.setColorAt(i,tint.setRGB(seed,side,sun));
        });
        mesh.computeBoundingSphere();
        if(k<3){
          const wood=trunk(k,sites.length);
          wood.instanceMatrix=mesh.instanceMatrix;wood.instanceColor=mesh.instanceColor;
          wood.computeBoundingSphere();parent.add(wood);
          const top=outer(k,sites.length);top.instanceMatrix=mesh.instanceMatrix;top.instanceColor=mesh.instanceColor;
          top.computeBoundingSphere();parent.add(top);
        }
        if(k<3){
          // Three's box here is just the ray entry surface. Compute the actual
          // cluster bounds because the real measured tree is not a unit cube.
          const bounds=new T.Box3(),b=new T.Box3(),m=new T.Matrix4(),f=forms[k];
          for(let i=0;i<sites.length;i++){
            b.min.fromArray(f.origin);b.max.copy(b.min).add(new T.Vector3(...f.extent));b.expandByScalar(.10);
            mesh.getMatrixAt(i,m);bounds.union(b.applyMatrix4(m));
          }
          mesh.boundingSphere=bounds.getBoundingSphere(new T.Sphere());mesh.renderOrder=-1;
        }
        parent.add(mesh);
      }
      tiles.clear();
    }
    return {select,put};
  }
  return {create,wind};
})();
