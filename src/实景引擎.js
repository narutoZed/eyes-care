// The JPEG/WebP surveys are materials and radiance probes. All distances, bodies of
// water, foreground objects, precipitation and animals are rendered in world space.
window.WangyuanAssets = Object.create(null);
const World = (() => {
  const {THREE:T,GLTFLoader,Water}=window.Wangyuan3D;
  const v=(x,y,z)=>new T.Vector3(x,y,z);
  const root='实景/';
  const packs={
    lake:['shudu_lake','rock_moss_set_01','晨光岬岸','grass_medium_01','snow_02'],
    snow:['alps','alps-detail','kloppenheim_06_puresky','snow_02','brown_planks_03','fir-twigs'],
    coast:['qwantani_sunset_puresky','coastal_cliff_02','damp_beach_sand','rock_face_03','rock_moss_set_01'],
    bamboo:['rainforest_trail','fern_02','rock_moss_set_01'],
    meadow:['sunset_meadow_path','grass_medium_01'],
    reef:['coral_ground_02','coastal_cliff_02','rock_moss_set_01','turtle']
  };
  function script(key) {
    return new Promise((resolve,reject)=>{
      const node=document.createElement('script');node.src=root+key+'.js';
      node.onload=resolve;node.onerror=()=>reject(Error('Could not load '+key));document.head.append(node);
    });
  }
  const pendingImages=new Map(),decodedImages=new Map(),textureSources=new WeakMap();
  function img(uri) {
    const image=decodedImages.get(uri)?.deref();
    if(image)return Promise.resolve(image);
    if(!pendingImages.has(uri)){
      const request=new Promise((resolve,reject)=>{
        const bitmap=new Image();bitmap.onload=()=>resolve(bitmap);bitmap.onerror=reject;bitmap.src=uri;
      }).then(bitmap=>{decodedImages.set(uri,new WeakRef(bitmap));return bitmap;}).finally(()=>pendingImages.delete(uri));
      pendingImages.set(uri,request);
    }
    return pendingImages.get(uri);
  }
  async function texture(uri,srgb=true,repeat=false) {
    const bitmap=await img(uri),t=new T.Texture();
    // Materials keep their independent UV and sampler settings. Identical
    // settings can share a single driver upload of the original decoded image.
    if(!textureSources.has(bitmap))textureSources.set(bitmap,new T.Source(bitmap));
    t.source=textureSources.get(bitmap);t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
    if(repeat)t.wrapS=t.wrapT=T.RepeatWrapping;
    t.anisotropy=4;t.needsUpdate=true;return t;
  }
  let plantTables;
  async function lookup(key){
    if(typeof DecompressionStream!=='function')return null;
    // The original high-quality canvas resampler differs between WebKit and Chromium.
    // Use the table measured in the same engine, retaining the inline sampling path for others.
    const engine=/Chrom(?:e|ium)\//.test(navigator.userAgent)?'铬':/AppleWebKit\//.test(navigator.userAgent)?'苹果':null;
    if(!engine)return null;
    try{
      plantTables??=script('植被采样-'+engine).then(()=>WangyuanAssets.plantLookup);
      const packed=(await plantTables)[key],a=WangyuanAssets[key];
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(a.field||a.atlas));
      if(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')!==packed[3])return null;
      const bytes=await fetch('data:application/octet-stream;base64,'+packed[2]).then(r=>r.blob());
      return new Uint8Array(await new Response(bytes.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    }catch{return null;}
  }
  async function gltf(key) {
    const uri=WangyuanAssets[key],base64=uri.slice(uri.indexOf(',')+1);
    let bytes;
    if(typeof Uint8Array.fromBase64==='function') bytes=Uint8Array.fromBase64(base64);
    else {
      const str=atob(base64);bytes=new Uint8Array(str.length);
      for(let i=0;i<str.length;i++)bytes[i]=str.charCodeAt(i);
    }
    return new GLTFLoader().parseAsync(bytes.buffer,'');
  }
  async function model(key) {
    return (await gltf(key)).scene;
  }
  async function pbr(key,tiles=1) {
    const data=WangyuanAssets[key];
    const [map,normalMap]=await Promise.all([texture(data.color,true,true),texture(data.normal,false,true)]);
    map.repeat.set(tiles,tiles);normalMap.repeat.set(tiles,tiles);
    return new T.MeshStandardMaterial({map,normalMap,roughness:.84,metalness:0,envMapIntensity:.30});
  }
  function context(canvas) {
    const windows=/^Win/.test(navigator.platform);
    const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power',
      failIfMajorPerformanceCaveat:windows});
    // Software D3D adapters can take longer than the break to draw the full GPU scene.
    // The existing canvas renderer also skins the mammals using their original UV maps.
    if(windows){
      const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
      if(info&&/swiftshader|llvmpipe|basic render driver|\bwarp\b/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))){
        renderer.dispose();renderer.forceContextLoss();throw Error('Using the software landscape on this adapter');
      }
    }
    renderer.outputColorSpace=T.SRGBColorSpace;
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=T.PCFSoftShadowMap;
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(47,1,.05,40000);
    const tick=[],rng=seededRandom(28413);
    const sun=new T.DirectionalLight(0xffe5c1,2.2);
    scene.add(sun,new T.HemisphereLight(0xd4e5ef,0x879779,1.02));
    sun.position.set(-16,24,-7);
    const look=(from,to)=>{camera.position.copy(from);camera.lookAt(to);camera.updateMatrixWorld();};
    return {renderer,scene,camera,sun,tick,rng,look};
  }
  async function sky(w,key,rotation=0,brightness=1) {
    const t=await texture(WangyuanAssets[key]);t.mapping=T.EquirectangularReflectionMapping;
    w.scene.background=t;w.scene.environment=t;
    w.scene.backgroundRotation.y=w.scene.environmentRotation.y=rotation;
    w.scene.backgroundIntensity=brightness;w.scene.environmentIntensity=.58;
    return t;
  }
  function shadows(w,center,radius) {
    const light=w.sun;
    const dir=light.position.clone().normalize();
    light.position.copy(center).addScaledVector(dir,radius*2.8);light.target.position.copy(center);w.scene.add(light.target);
    light.castShadow=true;const sc=light.shadow.camera;
    sc.left=sc.bottom=-radius;sc.right=sc.top=radius;sc.near=.1;sc.far=radius*6;sc.updateProjectionMatrix();
    light.shadow.mapSize.set(1024,1024);light.shadow.normalBias=radius*.0006;light.shadow.bias=-.00025;
    light.shadow.autoUpdate=false;light.shadow.needsUpdate=true;
  }
  function mesh(w,geometry,material,x=0,y=0,z=0){
    const obj=new T.Mesh(geometry,material);obj.position.set(x,y,z);obj.receiveShadow=true;w.scene.add(obj);return obj;
  }
  // For a single rock/plant use its original mesh UVs, normalized to a bottom-centred box.
  function specimen(object,variant=0) {
    const meshes=[];object.updateMatrixWorld(true);object.traverse(o=>{if(o.isMesh)meshes.push(o);});
    const source=meshes[variant%meshes.length],copy=new T.Mesh(source.geometry.clone(),source.material);
    // Decode normalized vertex positions before baking the glTF node transform.
    // Writing metre coordinates into normalized shorts would clip them at +/-1.
    for(const name of ['position','normal','tangent']){
      const old=copy.geometry.getAttribute(name);if(!old)continue;
      const data=new Float32Array(old.count*old.itemSize);
      for(let i=0;i<old.count;i++)for(let j=0;j<old.itemSize;j++)data[i*old.itemSize+j]=old.getComponent(i,j);
      copy.geometry.setAttribute(name,new T.BufferAttribute(data,old.itemSize));
    }
    copy.geometry.applyMatrix4(source.matrixWorld);copy.geometry.computeBoundingBox();
    const box=copy.geometry.boundingBox,center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
    copy.geometry.translate(-center.x,-box.min.y,-center.z);copy.geometry.scale(1/size.y,1/size.y,1/size.y);
    copy.castShadow=true;copy.receiveShadow=true;return copy;
  }
  function instances(w,prototype,placements) {
    const obj=new T.InstancedMesh(prototype.geometry,prototype.material,placements.length),temp=new T.Object3D();
    placements.forEach(([x,y,z,s,a],i)=>{temp.position.set(x,y,z);temp.rotation.set(0,a,0);temp.scale.setScalar(s);temp.updateMatrix();obj.setMatrixAt(i,temp.matrix);});
    obj.castShadow=true;obj.receiveShadow=true;obj.computeBoundingSphere();w.scene.add(obj);return obj;
  }
  function windMaterial(material,amplitude) {
    const m=material.clone(), clock={value:0};
    m.onBeforeCompile=shader=>{
      shader.uniforms.windTime=clock;shader.vertexShader='uniform float windTime;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        vec2 windPos=(instanceMatrix*vec4(position,1.)).xz;
        float bend=pow(clamp(position.y,0.,1.2),2.)*${amplitude.toFixed(4)};
        transformed.x+=bend*(sin(windTime*1.35+windPos.x*.55)+.42*sin(windTime*2.2+windPos.y*.8));`);
    };m.customProgramCacheKey=()=>String(amplitude);return [m,clock];
  }
  function softParticle(){
    const tile=document.createElement('canvas');tile.width=tile.height=48;const c=tile.getContext('2d');
    const grad=c.createRadialGradient(24,24,0,24,24,24);
    grad.addColorStop(0,'#fff');grad.addColorStop(.18,'rgba(255,255,255,.92)');grad.addColorStop(.52,'rgba(255,255,255,.32)');grad.addColorStop(1,'rgba(255,255,255,0)');
    c.fillStyle=grad;c.fillRect(0,0,48,48);return new T.CanvasTexture(tile);
  }
  function points(w,count,material,update) {
    const pos=new Float32Array(count*3),geo=new T.BufferGeometry();
    const attr=new T.BufferAttribute(pos,3);attr.setUsage(T.DynamicDrawUsage);geo.setAttribute('position',attr);
    const pts=new T.Points(geo,material);pts.frustumCulled=false;w.scene.add(pts);
    w.tick.push(time=>{update(pos,time);attr.needsUpdate=true;});return pts;
  }
  function sea(w,width,length,x,y,z,color,scale,sunDirection) {
    const n=256,bytes=new Uint8Array(n*n*4),bands=[];
    for(let i=0;i<21;i++)bands.push([Math.round((w.rng()-.5)*16),Math.round(2+w.rng()*19),w.rng()*6.283,.55/(1+i*.37)]);
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      let a=0,b=0;for(const [fx,fy,phase,amp] of bands){
        const d=Math.cos((fx*i+fy*j)*Math.PI*2/n+phase);
        a+=d*fx*amp*.032;b+=d*fy*amp*.031;
      }
      const inv=1/Math.hypot(1,a,b),k=(j*n+i)*4;
      bytes[k]=128+127*a*inv;bytes[k+1]=128+127*b*inv;bytes[k+2]=128+127*inv;bytes[k+3]=255;
    }
    const normal=new T.DataTexture(bytes,n,n);normal.wrapS=normal.wrapT=T.RepeatWrapping;normal.magFilter=T.LinearFilter;normal.minFilter=T.LinearMipmapLinearFilter;normal.generateMipmaps=true;normal.needsUpdate=true;
    const ocean=width>5000;
    const grid=new T.PlaneGeometry(2,2,220,140),coords=grid.attributes.position;
    for(let i=0;i<coords.count;i++){
      const u=coords.getX(i),v=coords.getY(i);
      coords.setXY(i,Math.sinh(u*4.9)*7.5,v<0?Math.sinh(v*2.6)*9.5:4.3*Math.expm1(v*5.8));
    }
    grid.computeBoundingSphere();
    const water=new Water(grid,{textureWidth:840,textureHeight:512,waterNormals:normal,
      sunDirection:sunDirection.clone().normalize(),sunColor:0xffce93,waterColor:color,distortionScale:.75,fog:!!w.scene.fog,clipBias:.001});
    const waveAmplitude=ocean?.13:.022;
    water.material.vertexShader=water.material.vertexShader.replace('void main() {',`void main() {
      vec3 wavePosition=position;
      vec2 waterXZ=(modelMatrix*vec4(position,1.)).xz;
      float crest=waterXZ.y*.87+waterXZ.x*.13-time*1.42+.52*sin(waterXZ.x*.42+time*.22);
      wavePosition.z+=${waveAmplitude.toFixed(3)}*(sin(crest)+.29*sin(waterXZ.y*1.8-waterXZ.x*.54-time*1.87));`)
      .replaceAll('vec4( position, 1.0 )','vec4( wavePosition, 1.0 )');
    water.material.fragmentShader=water.material.fragmentShader
      .replace('vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );',`
          vec2 p=worldPosition.xz;float crest=p.y*.87+p.x*.13-time*1.42+.52*sin(p.x*.42+time*.22);
          vec2 slope=vec2(.15,.86)*cos(crest)*${waveAmplitude.toFixed(3)};
          slope+=vec2(-.54,1.8)*cos(p.y*1.8-p.x*.54-time*1.87)*${(waveAmplitude*.29).toFixed(3)};
          vec2 fine=vec2(.45,1.)*cos(p.x*11.+p.y*21.-time*3.+sin(p.x*6.))*.037;
          fine*=1.-smoothstep(.09,.8,fwidth(p.y));
          vec3 surfaceNormal=normalize(vec3(noise.x*.34-slope.x+fine.x,1.,noise.y*.40-slope.y+fine.y));`)
      .replace(/vec3 albedo = mix\([^;]+;/,`float f=.14+.41*pow(1.-theta,3.);
        vec3 body=waterColor*(.85+.18*surfaceNormal.z)+vec3(.006,.018,.017);
        float wind=sin(p.y*5.2+p.x*.75-time*1.8+2.*sin(p.x*.71+p.y*.38));
        float textureLight=(wind*.017+fine.y*.28)*(1.-smoothstep(.025,1.2,fwidth(p.y)));
        vec3 albedo=mix(body,reflectionSample,f)+textureLight*vec3(.67,.85,.86)+specularLight*sunColor*.40;`);
    water.material.uniforms.size.value=scale;water.rotation.x=-Math.PI/2;water.position.set(x,y,z);w.scene.add(water);
    w.tick.push(t=>water.material.uniforms.time.value=t*.62);return water;
  }
  function causticMaterial(m,clock,strength) {
    m.onBeforeCompile=shader=>{
      shader.uniforms.causticTime=clock;
      shader.vertexShader='varying vec3 causticPosition;\n'+shader.vertexShader.replace('#include <worldpos_vertex>','#include <worldpos_vertex>\ncausticPosition=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader='varying vec3 causticPosition; uniform float causticTime;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        vec2 p=causticPosition.xz*1.8+causticPosition.y*.24;float t=causticTime*.42;
        float a=sin(p.x*1.7+sin(p.y*1.4+t)*1.44+t)+cos(p.y*1.9+.9*cos(p.x+t*.7)-t);
        float b=sin(p.x*.8-p.y*1.4+t*.9)+cos(p.x*2.1+p.y*.5-t*.7);
        float line=exp(-abs(a+.54*b)*9.);
        diffuseColor.rgb*=.93+line*${strength.toFixed(2)};`);
    };m.customProgramCacheKey=()=>'caustic'+strength;
  }
  const builders={};
  async function run(key,fallback) {
    const canvas=document.querySelector('canvas');
    let w,frames;
    try {
      w=context(canvas);
      await Promise.all(packs[key].map(script));
      await builders[key](w);
      frames=sceneFrames(t=>{
        for(const fn of w.tick)fn(t);
        if(w.composite)w.composite(t);else w.renderer.render(w.scene,w.camera);
      },1.5,key==='lake');
      let configuredZoom,configuredWidth,configuredHeight;
      function frameView() {
        const width=Math.max(2,innerWidth),height=Math.max(2,innerHeight);
        const view=window.wangyuanViewport?.state;
        w.camera.aspect=width/height;
        if(view && view.zoom>1) {
          const cropWidth=width/view.zoom,cropHeight=height/view.zoom;
          w.camera.setViewOffset(width,height,width*view.x-cropWidth/2,height*view.y-cropHeight/2,cropWidth,cropHeight);
        }else w.camera.clearViewOffset();
        // setViewOffset and clearViewOffset already update the projection.
        const zoom=view?.zoom??1;
        if(zoom!==configuredZoom || width!==configuredWidth || height!==configuredHeight){
          w.configureViewport?.(width,height,view,frames.invalidate);
          configuredZoom=zoom;configuredWidth=width;configuredHeight=height;
        }
        frames.invalidate();
      }
      function resize() {
        const width=Math.max(2,innerWidth),height=Math.max(2,innerHeight);
        configuredWidth=undefined;
        if(!w.configureViewport)w.renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.8,Math.sqrt(3e6/(width*height))));
        w.renderer.setSize(width,height,false);frameView();
      }
      resize();frames.refresh();const unlisten=window.wangyuanViewport?.listen(frameView,false);document.documentElement.dataset.renderer='spatial';
      addEventListener('resize',resize);
      addEventListener('pagehide',e=>{if(!e.persisted){unlisten?.();removeEventListener('resize',resize);frames.dispose();w.renderer.dispose();}});
    }catch(err){
      console.warn('Spatial renderer fallback',err);document.documentElement.dataset.renderError=String(err);
      frames?.dispose();if(w)w.renderer.dispose();
      canvas.replaceWith(canvas.cloneNode(false));await fallback();document.documentElement.dataset.renderer='canvas';
    }
  }
  return {T,v,builders,run,sky,img,texture,lookup,gltf,model,pbr,mesh,instances,specimen,windMaterial,points,softParticle,shadows,sea,causticMaterial};
})();
