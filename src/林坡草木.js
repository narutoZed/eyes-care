// Each specimen is sampled from a lit 3D plant in three depth intervals.
// Vertices retain measured canopy depth; dead space between leaves stays open.
const BankBotany=(()=>{
  const {T}=World;
  function shape(id,form,shrub=false){
    const position=[],uv=[],lobe=[],indices=[],far=[];
    const cols=4,rows=5,pitch=cols+1;
    for(let layer=0;layer<3;layer++){
      const base=position.length/3;
      for(let y=0;y<=rows;y++)for(let x=0;x<=cols;x++){
        const u=x/cols,v=y/rows;
        const z=form.relief[base+y*pitch+x];
        position.push((u-.5)*form.width*(shrub?1.24:1),shrub?Math.max(-.04,(v-.25)/.75):v*1.024-.012,z*form.depth);
        const tileX=id%6,tileY=Math.floor(id/6)*3+layer;
        uv.push((tileX+(2+284*u)/288)/6,1-(tileY+(2+284*(1-v))/288)/6);
        lobe.push(u, v,layer*.5);
        if(x&&y){const k=base+y*pitch+x;indices.push(k-pitch-1,k-pitch,k,k-pitch-1,k,k-1);}
      }
      for(const [x,X] of [[0,2],[2,4]])for(const [y,Y] of [[0,2],[2,5]]){
        const a=base+y*pitch+x,b=base+y*pitch+X,c=base+Y*pitch+x,d=base+Y*pitch+X;
        far.push(a,b,d,a,d,c);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(position,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setAttribute('habit',new T.Float32BufferAttribute(lobe,3));
    const overview=new T.Uint16BufferAttribute(far,1),close=new T.Uint16BufferAttribute(indices,1);
    g.setIndex(overview);
    window.wangyuanViewport?.listenZoom(view=>g.setIndex(view.zoom>2.25?close:overview));
    return g;
  }

  function plantMaterial(atlas,herb,time,w,overview){
    const sun=w.morning.uniforms.lakeSun.value;
    return new T.ShaderMaterial({side:T.FrontSide,transparent:overview,depthWrite:!overview,
      uniforms:{...w.morning.uniforms,atlas:{value:atlas},herb:{value:herb?1:0},time,bankSun:{value:sun},wide:{value:overview?1:0}},
      vertexShader:LivingBotany.wind+`attribute vec3 habit;uniform float herb,time;uniform vec3 bankSun;varying vec2 st;
        varying vec4 canopy;varying vec3 treePlace;
        void main(){
          float seed=instanceColor.r;
          vec3 p=position;float y=max(0.,p.y);
          p.x+=y*y*.045*sin(17.*seed)+.018*sin(7.*y+seed*11.)*y;
          p.z+=y*y*.036*cos(seed*9.);
          vec3 root=instanceMatrix[3].xyz;
          vec2 flow=hillsideWind(root,time);float seedSwing=sin(1.82*time+seed*9.+habit.x*2.5);
          vec3 localFlow=inverse(mat3(instanceMatrix))*vec3(flow.x,0.,flow.y)*length(instanceMatrix[1].xyz);
          float flex=y*y*mix(.016,.11,herb);
          p.xz+=localFlow.xz*flex;
          p.x+=y*y*seedSwing*mix(.003,.013,herb)*(habit.z+.25);
          vec4 local=instanceMatrix*vec4(p,1.);
          st=uv;treePlace=local.xyz;
          vec3 radial=normalize(vec3(position.x*2.8,.19+.52*habit.y,position.z*2.4+.14));
          vec3 face=normalize(mat3(instanceMatrix)*radial);
          float sunSide=.20+.80*max(0.,dot(face,bankSun));
          canopy=vec4(mix(instanceColor.g,mix(instanceColor.g,sunSide,.61),1.-herb),instanceColor.b,seed,
            .68+.19*habit.y+.13*habit.z);
          gl_Position=projectionMatrix*modelViewMatrix*local;
        }`,
      fragmentShader:LakeDaylight.glsl+LakeDaylight.basin+`uniform vec3 bankSun;uniform sampler2D atlas;uniform float herb,wide;varying vec2 st;varying vec4 canopy;varying vec3 treePlace;
        void main(){
          vec4 sampleLeaf=texture2D(atlas,st);
          // Premultiplied mipmaps integrate the colour and the area of the
          // surviving foliage together. A small twig no longer changes a
          // whole distant pixel from empty to opaque as it moves.
          vec2 footprint=fwidth(st)*1728.;
          float unresolved=smoothstep(3.0,24.,max(footprint.x,footprint.y))*wide;
          float alpha=mix(step(.25,sampleLeaf.a),sampleLeaf.a,unresolved);
          if(alpha<.012)discard;
          vec3 leaf=clamp(sampleLeaf.rgb/max(sampleLeaf.a,.004),0.,1.);
          vec3 base=pow(leaf,vec3(mix(.91,.94,herb)));
          base+=mix(vec3(.015,.024,.022),vec3(.022,.036,.012),herb);
          float luma=dot(base,vec3(.23,.65,.12));
          float beam=lightAt(treePlace);
          float plantSun=canopy.y*mix(1.,smoothstep(.0,.30,canopy.x),herb);
          vec3 light=basinLight(canopy.x,plantSun,beam);
          // Light transmitted through open leaf tips differs from the shaded
          // centre of the same crown, particularly across the backlit bank.
          float edge=smoothstep(.22,.84,1.-sampleLeaf.a)*canopy.w;
          float back=smoothstep(.62,.98,dot(normalize(treePlace),bankSun))*beam;
          light+=vec3(.20,.16,.062)*edge*back;
          vec3 tint=mix(vec3(.91,.98,1.00),vec3(1.09,1.035,.89),canopy.z);
          vec3 surface=mix(vec3(luma),base,.87)*tint*light*(.90+.20*canopy.w);
          float chlorophyll=smoothstep(.012,.23,base.g-base.b);
          surface*=mix(vec3(1.),vec3(.64,.79,.66),herb*(.48+.52*chlorophyll));
          vec3 result=basinAir(surface,treePlace,bankSun);
          gl_FragColor=vec4(pow(max(vec3(0.),result),vec3(2.2)),alpha);
          #include <colorspace_fragment>
        }`});
  }

  const worlds=new WeakMap();
  async function resources(w){
    const asset=WangyuanAssets.bankPlants,atlas=await World.texture(asset.atlas,false);
    atlas.anisotropy=4;atlas.premultiplyAlpha=true;atlas.needsUpdate=true;
    const time={value:0};w.tick.push(t=>{time.value=t;});
    const broad=[false,true].map(herb=>plantMaterial(atlas,herb,time,w,true));
    const close=[false,true].map(herb=>plantMaterial(atlas,herb,time,w,false));
    const shapes=asset.forms.map((form,id)=>shape(id,form));
    shapes.push(shape(4,asset.forms[4],true),shape(5,asset.forms[5],true));
    const batches=[];let wide=true,fraction=.38;
    function herbCount(batch,amount){return batch.thin?Math.ceil(batch.total*amount):batch.total;}
    window.wangyuanViewport?.listenZoom(view=>{
      const t=Math.max(0,Math.min(1,(view.zoom-1.25)/1.10));
      const blend=1-t*t*(3-2*t);
      for(const material of broad)material.uniforms.wide.value=blend;
      const next=blend>0;
      fraction=1-.62*blend;
      for(const item of batches){
        if(wide!==next){item.mesh.material=(next?broad:close)[item.kind];item.mesh.renderOrder=next?-1:0;}
        item.mesh.count=herbCount(item,fraction);
      }
      wide=next;
    });
    function batch(id,count,thin){
      const kind=id<6||id>=12?0:1,mesh=new T.InstancedMesh(shapes[id],(wide?broad:close)[kind],count);
      mesh.renderOrder=wide?-1:0;
      const item={mesh,kind,thin,total:count};batches.push(item);
      // Compute bounds over the entire planting before applying this draw limit.
      return {mesh,finish(){mesh.computeBoundingSphere();mesh.count=herbCount(item,fraction);}};
    }
    return {batch,stamps:shadowStamps(atlas.image)};
  }

  async function create(w, distant=false){
    if(!worlds.has(w))worlds.set(w,resources(w));
    const [{batch,stamps},specimens]=await Promise.all([worlds.get(w),distant?null:LivingBotany.create(w)]);
    const cells=new Map();
    function add(id,x,d,y,h,span,seed,side,sun,slopeX=0,slopeZ=0,closeY=y){
      if(specimens?.select(id,x,d,y,h,span,seed,side,sun))return;
      const key=id+'/'+Math.floor(x/145)+'/'+Math.floor(d/145);
      let cell=cells.get(key);
      if(!cell){cell={id,sites:[]};cells.set(key,cell);}
      cell.sites.push([x,d,y,h,span,seed,side,sun,slopeX,slopeZ,closeY]);
    }
    function put(group){
      const pose=new T.Object3D(),color=new T.Color();
      for(const {id,sites} of cells.values()){
        const thin=id>=6&&id<12&&sites[0][1]>120;
        const draw=batch(id,sites.length,thin),leaves=draw.mesh;
        sites.sort((a,b)=>(thin?Math.floor(a[5]*16)-Math.floor(b[5]*16):0)||
          (b[0]*b[0]+b[1]*b[1])-(a[0]*a[0]+a[1]*a[1]));
        leaves.name=id>=12?'林缘 · 灌丛':id<6?'混交林 · 树冠与枝干':id<9?'林坡草丛 · 草穗与叶片':'林间花丛 · 花序与细茎';
        sites.forEach(([x,d,y,h,span,seed,side,sun,slopeX,slopeZ],i)=>{
          pose.position.set(x,y,-d);
          // Both the direct view and the reflection share the tree's horizontal bearing.
          pose.rotation.set((seed-.5)*.07,-Math.atan2(x,d)+(seed-.5)*.28,(.5-seed)*.085);
          pose.scale.set(h*span,h,h*span);pose.updateMatrix();
          if(id>=6&&id<12){
            const m=pose.matrix.elements;
            const floorTilt=Math.min(.55,.42/Math.max(.01,Math.hypot(slopeX,slopeZ)));
            m[1]+=floorTilt*(slopeX*m[0]+slopeZ*m[2]);m[9]+=floorTilt*(slopeX*m[8]+slopeZ*m[10]);
          }
          leaves.setMatrixAt(i,pose.matrix);leaves.setColorAt(i,color.setRGB(seed,side,sun));
        });
        if(distant){
          leaves.name='远坡林线 · 针叶树梢';
          let resolved=null;
          window.wangyuanViewport?.listenZoom(({zoom})=>{
            const high=zoom>=2.5;if(high===resolved)return;resolved=high;
            const matrices=leaves.instanceMatrix;
            sites.forEach((site,i)=>{matrices.array[16*i+13]=high?site[10]:site[2];});
            matrices.needsUpdate=true;leaves.computeBoundingSphere();
          });
        }
        draw.finish();group.add(leaves);
      }
      specimens?.put(group);cells.clear();
    }
    return {add,put,stamps};
  }

  // Stamps follow the solar azimuth. The length is solved against the local
  // slope so the shadow meets its trunk even where the hillside tilts.
  function shadowStamps(atlas){
    return Array.from({length:6},(_,id)=>{
      const stamp=Nature.layer(72,150),ctx=stamp.getContext('2d');
      // Composite the same three layers as the crown. Keep breaks between
      // branches and add a soft penumbra around the distal silhouette.
      const silhouette=Nature.layer(72,150),s=silhouette.getContext('2d');
      for(let j=0;j<3;j++){
        const offset=(j-1)*2.1;
        s.drawImage(atlas,id*288+2,j*288+2,284,284,4+offset,5+offset,64,141);
      }
      s.globalCompositeOperation='source-in';s.fillStyle='#141a16';s.fillRect(0,0,72,150);
      ctx.filter='blur(2.6px)';ctx.globalAlpha=.55;ctx.drawImage(silhouette,0,0);
      ctx.filter='none';ctx.globalAlpha=.66;ctx.drawImage(silhouette,0,0);
      return stamp;
    });
  }
  return {create};
})();
