// East/north metres are measured from the Jenny Lake viewpoint. Each survey
// vertex carries its original aerial UV, independent of the display camera.
const LakeMassif = (() => {
  const {T} = World;
  const assetLoads = new Map();
  function load(file) {
    if (!assetLoads.has(file)) assetLoads.set(file,new Promise((resolve,reject) => {
      const script=document.createElement('script');
      script.src='实景/'+file+'.js';
      script.onload=resolve;
      script.onerror=()=>{assetLoads.delete(file);reject(Error('无法读取 '+file));};
      document.head.append(script);
    }));
    return assetLoads.get(file);
  }
  const vertex=`
    attribute float solar,retainedSnow;
    varying vec2 aerialUV;
    varying vec3 place,landNormal;
    varying float seenSun,snowCover;
    void main(){
      aerialUV=uv;place=position;landNormal=normal;seenSun=solar;snowCover=retainedSnow;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`;
  const fragment=LakeDaylight.glsl+LakeDaylight.basin+LakeDaylight.oblique+StandView.glsl+`
    varying vec2 aerialUV;varying vec3 place,landNormal;varying float seenSun,snowCover;
    uniform sampler2D aerial,cliff;uniform vec2 surveySize,surveyOrigin;
    void main(){
      if(place.y<-.035)discard;
      vec3 raw=texture2D(aerial,aerialUV).rgb,n=normalize(landNormal);
      vec4 survey=surveyedFacet(place,n,seenSun);n=survey.xyz;
      vec2 en=surveyOrigin+aerialUV*surveySize;
      float height=place.y/.128;
      vec3 pigment=basinAlbedo(raw,n,height);
      float leaf=smoothstep(.010,.107,raw.g-.52*raw.r-.48*raw.b);
      float ledge=texture2D(cliff,vec2(dot(en,vec2(.88,.47))/488.,(height+dot(en,vec2(.24,-.19)))/318.)).g-.5;
      float grain=texture2D(cliff,vec2(dot(en,vec2(-.60,.80))/351.,(height-dot(en,vec2(.17,.21)))/248.)).b-.5;
      float wall=(1.-leaf)*smoothstep(.12,.82,1.-n.y);
      pigment+=wall*(.14*ledge+.07*grain);
      vec4 face=registeredFace(place,n);
      pigment=mix(pigment,face.rgb,.88*face.a);
      pigment=weatheredFace(pigment,place,n,wall);
      vec4 stand=standAt(place);
      pigment=standGround(pigment,raw,place,stand,clamp(.26+raw.r-raw.b,0.,1.));
      float rock=bedrockFraction(raw,n,place.y,stand.r,snowCover);
      pigment=geologicWall(pigment,place,survey.xyz,n,rock);
      float clouds=lightAt(place);
      vec3 lit=pigment*basinLight(dot(n,lakeSun),survey.w,clouds)*basinSkyView(n);
      gl_FragColor=vec4(pow(max(basinAir(stoneHighlights(lit,rock),place,lakeSun),vec3(0.)),vec3(2.2)),1.);
      #include <colorspace_fragment>
    }`;

  async function mount(w,frame) {
    await load('提顿地形');
    const a=WangyuanAssets.teton;
    const [height,snow,texture,cliff]=await Promise.all([World.img(a.dem),World.img(a.snow),World.texture(a.ortho,false),World.texture(a.cliff,false,true)]);
    texture.anisotropy=Math.min(8,w.renderer.capabilities.getMaxAnisotropy());
    const grid=Nature.layer(height.width,height.height),ctx=grid.getContext('2d');
    ctx.drawImage(height,0,0);
    const data=ctx.getImageData(0,0,grid.width,grid.height).data,nx=grid.width,ny=grid.height;
    const get=(x,j)=>{const k=4*(j*nx+x);return a.elevationOffset+(data[k]*256+data[k+1])*a.elevationUnit;};
    const bearing=a.heading*Math.PI/180,s=Math.sin(bearing),c=Math.cos(bearing);
    const uniforms={...(await StandView.field()).uniforms,...w.morning.uniforms,...await LakeDaylight.faces(),aerial:{value:texture},cliff:{value:cliff},
      surveySize:{value:new T.Vector2(a.width,a.height)},surveyOrigin:{value:new T.Vector2(a.west,a.north-a.height)}};
    const material=new T.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment});
    const snowMask=AlpineRock.samples(snow),snowMat=await AlpineRock.snowMaterial(w);
    const group=new T.Group();group.name='提顿山脉 · 实测地形';frame.add(group);
    // Cull terrain in small blocks; share index buffers for the two zoom levels.
    const indices=new Map();
    function topology(cols,rows,step) {
      const key=[cols,rows,step].join('/');
      if(indices.has(key))return indices.get(key);
      const faces=[],pitch=cols+1;
      for(let j=0;j<rows;j+=step)for(let i=0;i<cols;i+=step){
        const a=j*pitch+i,b=j*pitch+Math.min(cols,i+step),c=Math.min(rows,j+step)*pitch+i,d=c+b-a;
        faces.push(a,b,c,b,d,c);
      }
      const result=new T.Uint16BufferAttribute(faces,1);
      indices.set(key,result);return result;
    }
    const [left,right,near,far]=a.bank;
    const cuts=(end,edges)=>Array.from(new Set([...Array.from({length:Math.ceil(end/144)},(_,i)=>i*144),...edges,end])).sort((a,b)=>a-b);
    const cx=cuts(nx-1,[(left-a.xmin)/a.step,(right-a.xmin)/a.step]),cz=cuts(ny-1,[(near-a.near)/a.step,(far-a.near)/a.step]);
    for(let rz=0;rz<cz.length-1;rz++)for(let rx=0;rx<cx.length-1;rx++){
      const col=cx[rx],row=cz[rz],cols=cx[rx+1]-col,rows=cz[rz+1]-row;
      const x0=a.xmin+col*a.step,x1=x0+cols*a.step,d0=a.near+row*a.step,d1=d0+rows*a.step;
      // The inner, planted mesh owns these tiles. Both resolutions share
      // surveyed heights along their full perimeter, including the half-step vertices.
      if(x0>=left&&x1<=right&&d0>=near&&d1<=far)continue;
      if(x0>d1*2.50+16||x1< -d1*2.50-16)continue;
      const xyz=[],normals=[],uv=[],sun=[],pack=[];
      let highest=-Infinity;
      for(let j=row;j<=row+rows;j++)for(let i=col;i<=col+cols;i++){
        const x=a.xmin+i*a.step,d=a.near+j*a.step,h=get(i,j);
        highest=Math.max(highest,h);
        const e=a.eyeEast+(x*c+d*s)/a.scale,n=a.eyeNorth+(-x*s+d*c)/a.scale;
        const gx=(get(Math.min(nx-1,i+1),j)-get(Math.max(0,i-1),j))/(2*a.step);
        const gd=(get(i,Math.min(ny-1,j+1))-get(i,Math.max(0,j-1)))/(2*a.step);
        const norm=Math.hypot(1,gx,gd);
        xyz.push(x,h,-d);normals.push(-gx/norm,1/norm,gd/norm);
        uv.push((e-a.west)/a.width,1-(a.north-n)/a.height);sun.push(data[4*(j*nx+i)+2]/255);pack.push(snowMask[4*(j*nx+i)]/255);
      }
      if(highest<-.035)continue;
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
      g.setAttribute('solar',new T.Float32BufferAttribute(sun,1));
      g.setAttribute('retainedSnow',new T.Float32BufferAttribute(pack,1));
      g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      const coarse=topology(cols,rows,4),fine=topology(cols,rows,1);
      g.setIndex(coarse);g.computeBoundingSphere();
      const mesh=new T.Mesh(g,material);mesh.renderOrder=-8;group.add(mesh);
      RidgeLod.attach(mesh,fine,pack,snowMat,true,x0,d0,cols,rows,a.step);
    }
    const woods=await BankBotany.create(w,true),sceneSun=w.morning.uniforms.lakeSun.value;
    const field=WangyuanAssets.stands,crowns=new Uint16Array(Uint8Array.from(atob(field.rangeSites),c=>c.charCodeAt(0)).buffer);
    const rng=seededRandom(37417);
    function sampleGround(x,d,stride){
      const u=(x-a.xmin)/a.step,v=(d-a.near)/a.step;
      const i=Math.floor(u/stride)*stride,j=Math.floor(v/stride)*stride;
      const fx=(u-i)/stride,fz=(v-j)/stride;
      const A=get(i,j),B=get(i+stride,j),C=get(i,j+stride),D=get(i+stride,j+stride);
      return fx+fz<=1?A+fx*(B-A)+fz*(C-A):D+(1-fx)*(C-D)+(1-fz)*(B-D);
    }
    for(let i=0;i<crowns.length;i+=3){
      const x=field.bounds[0]+crowns[i]/16,d=field.bounds[2]+crowns[i+1]/16,h=crowns[i+2]*.00128;
      const u=Math.round((x-a.xmin)/a.step),v=Math.round((d-a.near)/a.step),k=4*(v*nx+u);
      const dx=(get(u+1,v)-get(u-1,v))/(2*a.step),dd=(get(u,v+1)-get(u,v-1))/(2*a.step);
      const up=1/Math.hypot(1,dx,dd);
      if(up<.44||snowMask[k]>148)continue;
      const facing=Math.max(0,up*(sceneSun.y-sceneSun.x*dx+sceneSun.z*dd));
      const seed=rng(),kind=h<1.1?2:(seed>.56?0:1);
      woods.add(kind,x,d,sampleGround(x,d,4)-.045,h,.77+.33*rng(),seed,facing,data[k+2]/255,0,0,sampleGround(x,d,1)-.045);
    }
    woods.put(group);
    await AlpineRock.mount(w,group,a.outcrops,null);
    grid.width=grid.height=1;
    return group;
  }
  return {mount};
})();
