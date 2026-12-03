// Surveyed rock models have native UVs, side faces and recesses. Seasonal
// snow is a second, clipped mesh on shelves and gully floors.
const AlpineRock=(()=>{
  const {T}=World;
  const bytes=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  function samples(image){
    const canvas=Nature.layer(image.width,image.height),ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0);return ctx.getImageData(0,0,image.width,image.height).data;
  }
  const seatRim=`
    void seatRim(inout vec4 p,mat4 m,float rim,vec2 gradient){
      float size=length(m[1].xyz);
      float ground=m[3].y+.63*size+dot(gradient,vec2(p.x-m[3].x,m[3].z-p.z));
      p.y-=rim*max(0.,p.y-ground+.10*size);
    }`;
  let snowMaterialPromise;
  function snowMaterial(w){
    if(!snowMaterialPromise)snowMaterialPromise=Promise.all([
      World.texture(WangyuanAssets.snow_02.color,false,true),World.texture(WangyuanAssets.snow_02.normal,false,true)
    ]).then(([albedo,normalMap])=>new T.ShaderMaterial({
      uniforms:{...w.morning.uniforms,crust:{value:albedo},crustNormal:{value:normalMap}},
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      vertexShader:seatRim+`attribute float rim;attribute float solar;attribute float pack;varying vec3 site,n;varying float sun,accumulation;
        void main(){
          vec4 point=vec4(position,1.);n=normal;sun=solar;
          #ifdef USE_INSTANCING
            point=instanceMatrix*point;seatRim(point,instanceMatrix,rim,instanceColor.gb);
            n=normalize(transpose(inverse(mat3(instanceMatrix)))*normal);sun=instanceColor.r;
          #endif
          site=point.xyz;accumulation=pack;gl_Position=projectionMatrix*modelViewMatrix*point;
        }`,
      fragmentShader:LakeDaylight.glsl+LakeDaylight.basin+`uniform sampler2D crust,crustNormal;
        varying vec3 site,n;varying float sun,accumulation;
        void main(){
          vec2 uv=vec2(site.x-.37*site.z,site.y-.53*site.z)/8.9;
          vec3 measured=texture2D(crust,uv).rgb,bump=texture2D(crustNormal,uv*1.48).rgb*2.-1.;
          float breaks=dot(measured,vec3(.27,.62,.11))-.63;
          float uneven=.064*sin(dot(site,vec3(.67,-.21,.31))+.83*sin(site.z*.72))+.19*breaks;
          float alpha=smoothstep(.17,.44,accumulation+uneven);
          if(alpha<.012)discard;
          vec3 normal=normalize(n+vec3(bump.r*.11,0.,bump.g*.11));
          float face=max(0.,dot(normal,lakeSun));
          vec3 snow=min(vec3(.992,.974,.941),vec3(.83,.855,.882)*basinLight(face,sun,lightAt(site)));
          snow*=.85+.12*max(0.,normal.y)+.08*smoothstep(.25,.80,accumulation)+.14*breaks;
          snow+=vec3(.033,.028,.019)*max(0.,dot(normal,normalize(vec3(-.40,.60,.69))));
          gl_FragColor=vec4(pow(basinAir(snow,site,lakeSun),vec3(2.2)),alpha*.96);
          #include <colorspace_fragment>
        }`}));
    return snowMaterialPromise;
  }
  function snowMesh(geometry,coverage,material,scale=.36){
    if(!coverage.some(x=>x>.37))return null;
    const src=geometry.index.array,xyz=geometry.attributes.position,n=geometry.attributes.normal,solar=geometry.attributes.solar;
    const indices=[],positions=[],light=[],mass=[],normals=[],rims=[],lookup=new Map();
    const threshold=.37;
    function vertex(a,b){
      const crossing=b!==undefined;
      if(crossing&&b<a)[a,b]=[b,a];
      const key=crossing?a+'/'+b:a;
      if(lookup.has(key))return lookup.get(key);
      const t=crossing?(threshold-coverage[a])/(coverage[b]-coverage[a]):0;
      if(!crossing)b=a;
      const mix=(x,y)=>x+(y-x)*t;
      const x=mix(xyz.getX(a),xyz.getX(b)),h=mix(xyz.getY(a),xyz.getY(b)),z=mix(xyz.getZ(a),xyz.getZ(b));
      const fill=crossing?0:Math.max(0,(coverage[a]-threshold)/(1-threshold));
      const thick=scale*.026+scale*fill**.8*(.78+.22*Math.sin(x*.13+z*.085));
      positions.push(x,h+thick,z);mass.push(fill);
      const rim=geometry.attributes.rim;rims.push(rim?mix(rim.getX(a),rim.getX(b)):0);light.push(solar?mix(solar.getX(a),solar.getX(b)):1);
      normals.push(mix(n.getX(a),n.getX(b)),mix(n.getY(a),n.getY(b)),mix(n.getZ(a),n.getZ(b)));
      const result=mass.length-1;lookup.set(key,result);return result;
    }
    for(let k=0;k<src.length;k+=3){
      const a=src[k],b=src[k+1],c=src[k+2];
      if(Math.max(coverage[a],coverage[b],coverage[c])<=threshold)continue;
      const poly=[];
      for(const [l,r] of [[a,b],[b,c],[c,a]]){
        const inside=coverage[l]>threshold;
        if(inside)poly.push(vertex(l));
        if(inside!==(coverage[r]>threshold))poly.push(vertex(l,r));
      }
      for(let j=2;j<poly.length;j++)indices.push(poly[0],poly[j-1],poly[j]);
    }
    if(!indices.length)return null;
    const g=new T.BufferGeometry();
    for(const [name,data,size] of [['position',positions,3],['normal',normals,3],['solar',light,1],['pack',mass,1],['rim',rims,1]])
      g.setAttribute(name,new T.Float32BufferAttribute(data,size));
    g.setIndex(indices);g.computeBoundingSphere();
    const obj=new T.Mesh(g,material);obj.name='沟槽与岩棚 · 立体残雪';return obj;
  }

  async function alpinePlants(w,parent,sites,groundAt){
    const flower=WangyuanAssets.alpineFlower,geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(new Int16Array(bytes(flower.vertices).buffer),v=>v/12000),3));
    geo.setAttribute('normal',new T.BufferAttribute(new Int8Array(bytes(flower.normals).buffer),3,true));
    geo.setAttribute('uv',new T.BufferAttribute(new Uint16Array(bytes(flower.uv).buffer),2,true));
    geo.setIndex(new T.Uint16BufferAttribute(new Uint16Array(bytes(flower.indices).buffer),1));
    const [flowerMap,grass]=await Promise.all([World.texture(flower.colour,false),World.model('grass_medium_01')]);
    flowerMap.flipY=false;flowerMap.needsUpdate=true;
    const tuft=World.specimen(grass,3);
    const geometries=[geo,tuft.geometry],grassMap=tuft.material.map.clone();grassMap.colorSpace=T.NoColorSpace;grassMap.needsUpdate=true;
    const textures=[flowerMap,grassMap],patches=new Map(),rng=seededRandom(38147);
    for(const site of sites){
      const [,x,d,h,yaw,size]=site;
      if(h<2||h>82||rng()>.38||site[9]>.44)continue;
      for(let j=0;j<7;j++){
        const across=(rng()-.5)*size*2.2,along=size*(.36+.72*rng());
        const px=x+along*Math.sin(yaw)+across*Math.cos(yaw),pd=d-along*Math.cos(yaw)+across*Math.sin(yaw);
        const root=groundAt(px,pd);if(!root||root.y<.25||root.ny<.56||root.stone>.92)continue;
        const id=j%4===0?0:1,key=id+'/'+Math.floor(px/140)+'/'+Math.floor(pd/140);
        if(!patches.has(key))patches.set(key,{id,sites:[]});
        patches.get(key).sites.push([px,pd,root.y,.17+.31*rng(),rng()*6.283,root.sun]);
      }
    }
    const materials=textures.map(tex=>new T.ShaderMaterial({uniforms:{...w.morning.uniforms,leaf:{value:tex}},side:T.DoubleSide,
      vertexShader:`varying vec2 st;varying vec3 at,n;varying float solar;
        void main(){vec4 p=instanceMatrix*vec4(position,1.);at=p.xyz;n=normalize(mat3(instanceMatrix)*normal);
          solar=instanceColor.r;st=uv;gl_Position=projectionMatrix*modelViewMatrix*p;}`,
      fragmentShader:LakeDaylight.glsl+LakeDaylight.basin+`uniform sampler2D leaf;varying vec2 st;varying vec3 at,n;varying float solar;
        void main(){vec4 leafColour=texture2D(leaf,st);if(leafColour.a<.30)discard;
          float facing=.21+.72*abs(dot(normalize(n),lakeSun));
          vec3 surface=leafColour.rgb*basinLight(facing,solar,lightAt(at));
          gl_FragColor=vec4(pow(basinAir(surface,at,lakeSun),vec3(2.2)),1.);
          #include <colorspace_fragment>
        }`}));
    const pose=new T.Object3D(),shade=new T.Color();
    for(const group of patches.values()){
      const mesh=new T.InstancedMesh(geometries[group.id],materials[group.id],group.sites.length);
      mesh.name=group.id?'岩脚实模 · 草丛':'岩脚实模 · 花株';
      group.sites.forEach(([x,d,h,size,yaw,sun],i)=>{
        pose.position.set(x,h-.025,-d);pose.rotation.y=yaw;pose.scale.setScalar(size);pose.updateMatrix();
        mesh.setMatrixAt(i,pose.matrix);mesh.setColorAt(i,shade.setRGB(sun,1,1));
      });
      mesh.computeBoundingSphere();parent.add(mesh);
    }
  }
  // Widen the exposed members of the surveyed outcrop clusters on the
  // principal spur. Their measured foot, rim seating and dip stay shared
  // with the host terrain at both lens settings.
  function spurExposure(x,d,height,snow){
    const {smoothstep}=T.MathUtils;
    const radius=Math.hypot((x-211)/91,(d-367)/99);
    return (1-smoothstep(radius,.35,1))*smoothstep(height,78,110)*(1-smoothstep(snow,.18,.38));
  }
  async function mount(w,frame,sites,groundAt){
    const bank=new T.Group();bank.name='摄影测量岩壁';frame.add(bank);
    const snow=await snowMaterial(w);
    const stonePose=new T.Object3D(),tint=new T.Color();
    for(const [kind,asset] of WangyuanAssets.cliffScans.entries()){
      const [colour,detail]=await Promise.all([World.texture(asset.colour,false),World.texture(asset.normalMap,false)]);
      // glTF's UV origin is at the top of the decoded image.
      colour.flipY=detail.flipY=false;colour.needsUpdate=detail.needsUpdate=true;
      const g=new T.BufferGeometry(),packed=new Int16Array(bytes(asset.vertices).buffer);
      g.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(packed,x=>x/20000),3));
      g.setAttribute('normal',new T.BufferAttribute(new Int8Array(bytes(asset.normals).buffer),3,true));
      g.setAttribute('rim',new T.BufferAttribute(bytes(asset.edge),1,true));
      g.setAttribute('uv',new T.BufferAttribute(new Uint16Array(bytes(asset.uv).buffer),2,true));
      const fine=new T.Uint16BufferAttribute(new Uint16Array(bytes(asset.fine).buffer),1);
      const coarse=new T.Uint16BufferAttribute(new Uint16Array(bytes(asset.coarse).buffer),1);
      g.setIndex(fine);
      const shelfCoverage=Array.from({length:packed.length/3},(_,i)=>{
        const normal=g.attributes.normal.getY(i),y=g.attributes.position.getY(i),x=g.attributes.position.getX(i);
        return Math.max(0,Math.min(1,(normal-.34)*1.62+.12*Math.sin(x*11.+y*7.)+.08*y));
      });
      const ledges=snowMesh(g,shelfCoverage,snow,.029);
      g.setIndex(coarse);g.computeBoundingSphere();
      const material=new T.ShaderMaterial({uniforms:{...w.morning.uniforms,stoneColour:{value:colour},stoneNormal:{value:detail}},
        vertexShader:seatRim+`attribute float rim;varying vec2 st;varying vec3 site,surfaceNormal;varying float sun;
          void main(){vec4 pt=instanceMatrix*vec4(position,1.);seatRim(pt,instanceMatrix,rim,instanceColor.gb);site=pt.xyz;st=uv;
            surfaceNormal=normalize(transpose(inverse(mat3(instanceMatrix)))*normal);sun=instanceColor.r;
            gl_Position=projectionMatrix*modelViewMatrix*pt;}`,
        fragmentShader:LakeDaylight.glsl+LakeDaylight.basin+`uniform sampler2D stoneColour,stoneNormal;
          varying vec2 st;varying vec3 site,surfaceNormal;varying float sun;
          void main(){
            vec3 scan=texture2D(stoneColour,st).rgb,normal=normalize(surfaceNormal);
            vec3 x=dFdx(site),y=dFdy(site);vec2 u=dFdx(st),v=dFdy(st);
            vec3 tx=cross(y,normal)*u.x+cross(normal,x)*v.x;
            vec3 ty=cross(y,normal)*u.y+cross(normal,x)*v.y;
            float inv=inversesqrt(max(1.e-10,max(dot(tx,tx),dot(ty,ty))));
            vec3 bump=texture2D(stoneNormal,st).rgb*2.-1.;
            vec3 facet=normalize(normal*max(.24,bump.z)+(tx*bump.x+ty*bump.y)*inv);
            float tone=dot(scan,vec3(.25,.62,.13));
            vec3 rock=mix(vec3(tone),scan,.48)*vec3(.88,.88,.87)+vec3(.027,.033,.037);
            rock*=basinLight(max(0.,dot(facet,lakeSun)),sun,lightAt(site))*(.81+.19*max(0.,normal.y))*fractureSky(facet,normal);
            gl_FragColor=vec4(pow(basinAir(stoneHighlights(rock,.95),site,lakeSun),vec3(2.2)),1.);
            #include <colorspace_fragment>
          }`});
      const groups=new Map();
      for(const s of sites){
        if(s[0]!==kind)continue;
        const key=Math.floor(s[1]/140)+'/'+Math.floor(s[2]/140);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(s);
      }
      for(const items of groups.values()){
        const mesh=new T.InstancedMesh(g,material,items.length);mesh.name='实测岩壁 · '+asset.key;
        items.forEach((s,i)=>{
          const [,x,d,h,angle,scanSize,width,depth,solar,snowCover,slopeX,slopeD]=s;
          const ledge=groundAt&&asset.key==='rock_face_01'?spurExposure(x,d,h,snowCover):0;
          const size=scanSize*(1.+2.3*ledge);
          // Only the weathered front and shoulders emerge from the host slope.
          stonePose.position.set(x,h-.63*size,-d);stonePose.rotation.set(-.08,angle+(asset.key==='rock_face_02'?.133:0),0,'YXZ');
          stonePose.scale.set(size*width*(1.+.42*ledge),size,size*depth);stonePose.updateMatrix();
          mesh.setMatrixAt(i,stonePose.matrix);mesh.setColorAt(i,tint.setRGB(solar,slopeX,slopeD));
        });
        mesh.computeBoundingSphere();bank.add(mesh);
        const cold=items.map((s,i)=>s[9]>.42&&s[3]>76?i:-1).filter(i=>i>=0);
        if(ledges&&cold.length){
          const caps=new T.InstancedMesh(ledges.geometry,snow,cold.length);caps.name='扫描岩棚 · 薄雪';
          const matrix=new T.Matrix4();
          cold.forEach((i,k)=>{
            mesh.getMatrixAt(i,matrix);caps.setMatrixAt(k,matrix);
            mesh.getColorAt(i,tint);caps.setColorAt(k,tint);
          });
          caps.computeBoundingSphere();bank.add(caps);
        }
      }
      window.wangyuanViewport?.listenZoom(view=>g.setIndex(view.zoom>=2.75?fine:coarse));
    }
    if(groundAt)await alpinePlants(w,bank,sites,groundAt);
    return bank;
  }
  return {mount,samples,snowMaterial,snowMesh};
})();
