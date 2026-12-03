// Shrub 02 and 03 use their original stems, leaves, UVs and alpha masks. In
// small footprints the same leaves are integrated in three ordered depth slices.
const HillShrubs=(()=>{
  const {T}=World;
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  function geometry(form,id,detail){
    const g=new T.BufferGeometry();
    if(detail){
      g.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(new Int16Array(bytes(form.xyz).buffer),v=>v/12000),3));
      g.setAttribute('normal',new T.BufferAttribute(new Int8Array(bytes(form.normal).buffer),3,true));
      g.setAttribute('uv',new T.BufferAttribute(new Uint16Array(bytes(form.uv).buffer),2,true));
      g.setIndex(new T.BufferAttribute(new Uint16Array(bytes(form.indices).buffer),1));
    }else{
      const points=[],uv=[],faces=[];
      for(let z=0;z<3;z++){
        const a=points.length/3,depth=((z+.5)/3-.5)*form.width;
        for(const [u,v] of [[0,0],[1,0],[0,1],[1,1]]){
          points.push((u-.5)*form.width*96/92,(v*96-2)/92,depth);
          uv.push((u*.996+.002)/4,(id*3+z+1-(v*.996+.002))/12);
        }
        faces.push(a,a+1,a+2,a+1,a+3,a+2);
      }
      g.setAttribute('position',new T.Float32BufferAttribute(points,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(faces);
    }
    g.computeBoundingSphere();return g;
  }

  function material(w,clock,texture,normals,detail){
    return new T.ShaderMaterial({
      side:detail?T.DoubleSide:T.FrontSide,transparent:!detail,depthWrite:detail,
      defines:detail?{CLOSE_LEAVES:1}:{},
      uniforms:{...w.morning.uniforms,time:clock,leaf:{value:texture},leafNormals:{value:normals}},
      vertexShader:LivingBotany.wind+`
        uniform float time;varying vec2 st,angle;varying vec3 site,N;varying vec4 tint;
        void main(){
          vec3 p=position;float seed=instanceColor.r;float slot=floor(seed*4.);
          float yaw=slot*1.57079633,cs=cos(yaw),sn=sin(yaw);
          st=uv;vec3 n=vec3(0.,1.,0.);
          #ifdef CLOSE_LEAVES
            p.xz=mat2(cs,-sn,sn,cs)*p.xz;n=normal;n.xz=mat2(cs,-sn,sn,cs)*n.xz;
          #else
            st.x+=slot*.25;
          #endif
          vec3 root=instanceMatrix[3].xyz;
          float h=length(instanceMatrix[1].xyz);vec2 axes=normalize(instanceMatrix[0].xz);
          angle=axes;N=normalize(mat3(instanceMatrix)*n);
          vec4 q=instanceMatrix*vec4(p,1.);vec2 breeze=hillsideWind(root,time);
          q.xz+=h*breeze*.031*pow(max(0.,p.y),1.6);
          site=q.xyz;tint=vec4(seed,instanceColor.gb,clamp(p.y,0.,1.));
          gl_Position=projectionMatrix*modelViewMatrix*q;
        }`,
      fragmentShader:LakeDaylight.glsl+LakeDaylight.basin+`
        uniform sampler2D leaf,leafNormals;varying vec2 st,angle;varying vec3 site,N;varying vec4 tint;
        void main(){
          vec4 t=texture2D(leaf,st);vec3 n;
          #ifdef CLOSE_LEAVES
            if(t.a<.32)discard;
            n=normalize(N);float alpha=1.;
          #else
            if(t.a<.012)discard;
            n=texture2D(leafNormals,st).xyz*2.-1.;
            n.xz=mat2(angle.x,angle.y,-angle.y,angle.x)*n.xz;
            float alpha=t.a;
          #endif
          vec3 pigment=t.rgb/max(t.a,.012);
          float l=dot(pigment,vec3(.24,.64,.12));
          pigment=mix(vec3(l),pigment,.83)*mix(vec3(.88,.99,1.),vec3(1.09,1.035,.87),fract(tint.x*17.));
          float face=.12+.40*abs(dot(n,lakeSun))+.20*max(0.,dot(n,lakeSun))+.09*tint.w;
          float sky=.64+.30*tint.w+.10*max(n.y,0.);
          vec3 lit=pigment*sky*basinLight(face,tint.z*smoothstep(.005,.36,tint.y),lightAt(site));
          gl_FragColor=vec4(pow(max(vec3(.001),basinAir(lit,site,lakeSun)),vec3(2.2)),alpha);
          #include <colorspace_fragment>
        }`});
  }
  async function coverSurvey(){
    const a=WangyuanAssets.slopeCover;
    const [texture,lookup]=await Promise.all([World.texture(a.atlas,false),World.lookup('slopeCover')]);
    texture.flipY=false;texture.anisotropy=4;
    const w=920,h=Math.round(w*a.rows/texture.image.width);
    let data=lookup;
    if(data?.length!==w*h){
      const canvas=Nature.layer(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(texture.image,0,0,texture.image.width,a.rows,0,0,w,h);
      const rgba=ctx.getImageData(0,0,w,h).data;
      data=Uint8Array.from({length:w*h},(_,i)=>rgba[4*i+1]);canvas.width=canvas.height=1;
    }
    const [x0,d0,span,depth]=a.bounds;
    function brush(x,d,prior){
      const u=(x-x0)/span,v=(d-d0)/depth;
      const edge=Math.min(u,v,1-u,1-v);if(edge<=0)return prior;
      const k=Math.floor(u*w)+Math.floor(v*h)*w;
      const measured=data[k]/255,weight=Math.min(1,edge*30);
      return prior+weight*(measured-prior);
    }
    return {brush,uniforms:{grassSurvey:{value:texture},grassTile:{value:new T.Vector4(...a.tile)},
      growthBounds:{value:new T.Vector4(...a.bounds)},growthRows:{value:a.portion}}};
  }
  const coverGLSL=`
    uniform sampler2D grassSurvey;uniform vec4 grassTile,growthBounds;uniform float growthRows;
    vec3 grassBlades(vec2 uv){
      return textureGrad(grassSurvey,grassTile.xy+fract(uv)*grassTile.zw,dFdx(uv)*grassTile.zw,dFdy(uv)*grassTile.zw).rgb;
    }
    vec4 slopeCoverAt(vec3 p){
      vec2 coord=(vec2(p.x,-p.z)-growthBounds.xy)/growthBounds.zw;
      vec2 edge=min(coord,1.-coord);
      vec2 uv=vec2(clamp(coord.x,.0005,.9995),clamp(coord.y,.0005,.9995)*growthRows);
      return vec4(texture2D(grassSurvey,uv).rgb,smoothstep(0.,.03,min(edge.x,edge.y)));
    }
  `;
  async function create(w){
    const a=WangyuanAssets.shrubs,clock={value:0};w.tick.push(t=>{clock.value=t;});
    const [coarseMap,normals,...leaves]=await Promise.all([a.colour,a.light,...a.leaf].map(uri=>World.texture(uri,false)));
    for(const t of [coarseMap,normals,...leaves]){t.flipY=false;t.anisotropy=4;t.needsUpdate=true;}
    for(const t of [coarseMap,...leaves])t.premultiplyAlpha=true;
    const overview=material(w,clock,coarseMap,normals,false);
    const close=leaves.map(t=>material(w,clock,t,normals,true));
    const geometryPairs=a.forms.map((form,id)=>[geometry(form,id,false),geometry(form,id,true)]);
    const batches=new Map();
    function add(kind,x,d,y,height,width,seed,side,sun){
      const id=2*kind+Number(seed>.5),key=id+'/'+Math.floor(x/90)+'/'+Math.floor(d/90);
      let batch=batches.get(key);if(!batch){batch={id,sites:[]};batches.set(key,batch);}
      batch.sites.push([x,d,y,height,width,seed,side,sun]);
    }
    function put(group){
      const pose=new T.Object3D(),c=new T.Color(),lod=[];
      for(const {id,sites} of batches.values()){
        const [wide,fine]=geometryPairs[id];
        const mesh=new T.InstancedMesh(wide,overview,sites.length);mesh.name='山坡灌丛 · 实测枝叶';
        sites.sort((a,b)=>(b[0]**2+b[1]**2)-(a[0]**2+a[1]**2));
        sites.forEach(([x,d,y,h,width,seed,side,sun],i)=>{
          pose.position.set(x,y,-d);pose.rotation.y=-Math.atan2(x,d);
          pose.scale.set(h*width,h,h*width);pose.updateMatrix();mesh.setMatrixAt(i,pose.matrix);
          // Full azimuth coverage for each of the two source variants.
          mesh.setColorAt(i,c.setRGB((seed*2)%1,side,sun));
        });
        mesh.computeBoundingSphere();mesh.boundingSphere.radius+=2;group.add(mesh);
        lod.push({mesh,wide,fine,id});
      }
      let previous=-1;
      window.wangyuanViewport?.listenZoom(({zoom})=>{
        const level=zoom>=5?2:zoom>=3.6?1:0;if(previous===level)return;previous=level;
        for(const {mesh,wide,fine,id} of lod){
          const resolved=level>(id<2?0:1);mesh.geometry=resolved?fine:wide;
          mesh.material=resolved?close[id>>1]:overview;mesh.renderOrder=resolved?0:-1;
        }
      });
      batches.clear();
    }
    return {add,put};
  }
  return {create,coverSurvey,coverGLSL};
})();
