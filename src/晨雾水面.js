// A quiet freshwater surface. Coordinates are metres to the right and away from
// the near bank. The reflected scene, the submerged bed and the waves share it.
const LakeWater=(()=>{
  const {T,v}=World;
  const tau=2*Math.PI,side=128,mask=side-1;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  let data,loading;

  // Each texel stores two quadratures of the slope, so a wave actually oscillates
  // through a wind patch. Independent bands supply decimetre and capillary ripples.
  function spectrum(seed,lo,hi) {
    const random=seededRandom(seed),sum=new Float32Array(side*side*4);
    const sin=new Float32Array(side),cos=new Float32Array(side);
    for(let i=0;i<side;i++){sin[i]=Math.sin(tau*i/side);cos[i]=Math.cos(tau*i/side);}
    for(let n=0;n<84;n++){
      const angle=(n%4===0?.58:1.68)+(random()+random()+random()-1.5)*.91;
      const frequency=lo*(hi/lo)**random();
      const kx=Math.round(Math.cos(angle)*frequency),ky=Math.round(Math.sin(angle)*frequency);
      const amp=(.42+.58*random())/Math.hypot(kx,ky),ax=amp*kx,ay=amp*ky;
      const start=Math.floor(random()*side);
      for(let y=0;y<side;y++){
        let phase=start+ky*y;
        for(let x=0;x<side;x++,phase+=kx){const j=phase&mask,k=(y*side+x)*4;
          sum[k]+=ax*cos[j];sum[k+1]+=ay*cos[j];sum[k+2]+=ax*sin[j];sum[k+3]+=ay*sin[j];
        }
      }
    }
    let energy=0;
    for(let i=0;i<sum.length;i+=4)energy+=sum[i]*sum[i]+sum[i+1]*sum[i+1];
    const gain=43/Math.sqrt(energy/(side*side));
    return Uint8Array.from(sum,a=>clamp(Math.round(128+gain*a),1,255));
  }
  function prepare(){
    if(!loading)loading=Promise.all([World.img(WangyuanAssets.lakeBed.stone),World.img(WangyuanAssets.lakeBed.relief),World.img(WangyuanAssets.woodBank.waterSurvey).then(LakeSpur.water)]).then(([stone,relief,basin])=>{
      data={stone,relief,basin,wind:spectrum(87433,3.4,15.7),capillary:spectrum(18703,5.2,24.6),side};
      return data;
    });
    return loading;
  }
  function height(x,y,t){
    return .0046*Math.sin(.64*x+1.83*y-1.84*t+.48*Math.sin(.54*x-.17*t))+
           .0028*Math.sin(2.12*x-.91*y-2.29*t+.30*Math.sin(.70*y+.25*t));
  }
  const xSegments=178,ySegments=146;
  const gridX=u=>7.6*Math.sinh(u*5.04);
  const gridY=v=>v<0?3.5*Math.sinh(v*2.7):4.25*Math.expm1(v*5.90);
  // A floating object rests on the same triangle that is rasterized below it.
  function attachment(x,y,t){
    const i=Math.floor((Math.asinh(x/7.6)/5.04+1)*xSegments*.5);
    const j=Math.floor((1-Math.log1p(y/4.25)/5.90)*ySegments*.5);
    const x0=gridX(2*i/xSegments-1),x1=gridX(2*(i+1)/xSegments-1);
    const y0=gridY(1-2*j/ySegments),y1=gridY(1-2*(j+1)/ySegments);
    const a=(x-x0)/(x1-x0),b=(y-y0)/(y1-y0);
    const h10=height(x1,y0,t),h01=height(x0,y1,t);
    if(a+b<=1){const h=height(x0,y0,t);return [h+(h10-h)*a+(h01-h)*b,(h10-h)/(x1-x0),(h01-h)/(y1-y0)];}
    const h=height(x1,y1,t);return [h+(h01-h)*(1-a)+(h10-h)*(1-b),(h-h01)/(x1-x0),(h-h10)/(y1-y0)];
  }
  const heightGLSL=`
    float waterHeight(vec2 p,float t){
      return .0046*sin(.64*p.x+1.83*p.y-1.84*t+.48*sin(.54*p.x-.17*t))+
             .0028*sin(2.12*p.x-.91*p.y-2.29*t+.30*sin(.70*p.y+.25*t));
    }`;
  function texture(image,srgb) {
    const t=new T.Texture(image);t.wrapS=t.wrapT=T.RepeatWrapping;
    t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;t.anisotropy=6;t.needsUpdate=true;return t;
  }
  function waveTexture(bytes){
    const t=new T.DataTexture(bytes,side,side,T.RGBAFormat);t.wrapS=t.wrapT=T.RepeatWrapping;
    t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;return t;
  }

  const vertex=`
    uniform float clock;
    varying vec2 lake;
    varying vec3 surfacePoint;
    ${heightGLSL}
    void main(){
      lake=vec2(position.x,-position.z);
      vec3 p=position;p.y=waterHeight(lake,clock);
      surfacePoint=(modelMatrix*vec4(p,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(surfacePoint,1.);
    }`;
  const fragment=LakeDaylight.glsl+`
    uniform sampler2D mirrorColour,mirrorDepth,windBand,shortBand,bedColour,bedRelief,waterSurvey;
    uniform mat4 mirrorVP,inverseMirrorVP;
    uniform vec3 eye,mirrorEye,lakeRight,lakeForward,sunDirection;
    uniform vec2 mirrorSize,mirrorScale,windPhase,shortPhase,crossPhase;
    uniform float clock;
    uniform vec4 floaters[6];
    varying vec2 lake;
    varying vec3 surfacePoint;

    float gustCorner(ivec2 cell){
      uvec2 p=uvec2(cell);uint h=p.x*1597334677u+p.y*3812015801u;
      h=(h^(h>>16u))*2246822519u;h^=h>>13u;return float(h>>8u)/16777216.;
    }
    float noise2(vec2 p){
      ivec2 cell=ivec2(floor(p));vec2 f=fract(p);f=f*f*(3.-2.*f);
      vec4 h=vec4(gustCorner(cell),gustCorner(cell+ivec2(1,0)),gustCorner(cell+ivec2(0,1)),gustCorner(cell+ivec2(1,1)));
      return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
    }
    vec2 band(sampler2D map,vec2 uv,vec2 phase) {
      vec4 q=(texture2D(map,uv)*255.-128.)/127.;
      return q.xy*phase.x+q.zw*phase.y;
    }
    vec2 ring(vec2 p,vec2 origin,float age,float speed){
      vec2 delta=p-origin;float r=max(.012,length(delta));
      float front=r-age*speed;
      float packet=exp(-front*front/.021)*smoothstep(.0,.17,age)*(1.-smoothstep(1.55,2.85,age));
      return delta/r*.029*packet*cos(front*53.)/(.62+r);
    }
    vec2 shorelineRipple(vec2 p,vec2 centre,float radius){
      vec2 delta=p-centre;float r=max(.015,length(delta)),d=r-radius;
      vec2 dir=delta/r;
      float exposure=.34+.66*smoothstep(-.54,.73,dot(dir,vec2(-.32,.95)));
      float trace=exp(-2.7*max(d,0.))*smoothstep(-.05,.10,d)*exposure;
      return dir*trace*.029*cos(d*20.3-2.4*clock+.45*sin(dot(dir,vec2(2.1,3.8))));
    }
    vec2 longSlope(vec2 p){
      float a=cos(.64*p.x+1.83*p.y-1.84*clock+.48*sin(.54*p.x-.17*clock));
      float b=cos(2.12*p.x-.91*p.y-2.29*clock+.30*sin(.70*p.y+.25*clock));
      return .0046*a*vec2(.64+.2592*cos(.54*p.x-.17*clock),1.83)+
        .0028*b*vec2(2.12,-.91+.21*cos(.70*p.y+.25*clock));
    }
    vec2 slowWarp(vec2 p){
      return vec2(.42*sin(.34*p.y+.16*p.x-clock*.14)+.18*cos(.7*p.x+.085*clock),
                  .56*sin(.31*p.x-.12*p.y+.12*clock)+.20*sin(.55*p.y-.17*clock));
    }
    float shelfDepth(vec2 p) {
      float lip=3.89+.36*sin(p.x*.93+.56)+.29*sin(1.52*p.x-.84)+.52*smoothstep(.5,3.7,abs(p.x));
      float d=max(0.,p.y-lip);
      float channel=.46*exp(-.26*p.x*p.x);
      float hollow=.19+channel+.10*noise2(p*.53)+.16*d+.058*d*d;
      float stone=min(length(p-vec2(2.65,4.5))-.48,length(p-vec2(-3.3,5.2))-.42);
      return max(.065,hollow-.13*exp(-max(stone,0.)*1.45));
    }
    vec2 bedUV(vec2 p) {
      // Work at the physical scale of the survey. A slow, continuous domain warp
      // prevents repeating rows of stones without blending two conflicting edges.
      return mat2(.948,-.318,.318,.948)*p/1.67 + vec2(.047*sin(.70*p.y+.32*p.x),.04*sin(.75*p.x-.27*p.y));
    }
    vec2 solarSlope(vec2 p){
      vec2 uv=(p+slowWarp(p)*.36)/3.6+vec2(-.012,.026)*clock;
      return longSlope(p)+.099*band(windBand,uv,windPhase);
    }
    float focusLight(vec2 p,float depth){
      vec2 a=solarSlope(p);
      vec2 bx=(solarSlope(p+vec2(.027,0.))-a)/.027;
      vec2 by=(solarSlope(p+vec2(0.,.027))-a)/.027;
      float spread=min(depth,1.35)*.47;
      float jac=(1.+spread*bx.x)*(1.+spread*by.y)-spread*spread*by.x*bx.y;
      return clamp(1./max(.49,jac)-1.,-.30,1.03);
    }
    vec2 projectReflection(vec4 point){
      vec4 h=mirrorVP*point;return .5+.5*h.xy/h.w;
    }
    void main(){
      vec2 p=lake,warp=slowWarp(p);
      vec3 viewDir=normalize(eye-surfacePoint);
      float dist=length(eye-surfacePoint);
      float pixel=max(length(dFdx(p)),length(dFdy(p)));
      float gust=noise2(p*vec2(.116,.078)+vec2(-.019,.011)*clock+.24*warp);
      float flow=smoothstep(.25,.77,.71*gust+.29*noise2(p*.29+vec2(.018,.012)*clock));
      vec2 shore=texture2D(waterSurvey,clamp(vec2(.5+p.x/1344.,1.-p.y/672.),0.,1.)).rg;
      float openWater=smoothstep(.025,.73,shore.r);
      float wind=(.10+.76*flow*flow)*mix(.55,.95,openWater);
      vec2 uv=(p+.40*warp)/3.6+clock*vec2(-.012,.026);
      mat2 crossWind=mat2(.815,-.579,.579,.815);
      vec2 primary=band(windBand,uv,windPhase);
      vec2 crossing=transpose(crossWind)*band(windBand,crossWind*(p-.22*warp)/5.17+vec2(.38,.17)+clock*vec2(.013,-.008),crossPhase);
      vec2 fine=band(shortBand,(p+.19*warp)*1.39+clock*vec2(.031,-.044),shortPhase);
      vec2 slope=longSlope(p)*(1.-smoothstep(.38,1.82,pixel))+
          wind*((primary*.078+crossing*.044)*(1.-smoothstep(.18,.91,pixel))+fine*.035*(1.-smoothstep(.038,.21,pixel)));
      if(p.y<9.3){
        slope+=shorelineRipple(p,vec2(-3.30,5.20),.31)+shorelineRipple(p,vec2(2.65,4.50),.39);
        for(int i=0;i<6;i++){
          vec4 leaf=floaters[i];vec2 delta=p-leaf.xy;
          vec2 rel=vec2(dot(delta,leaf.zw),dot(delta,vec2(-leaf.w,leaf.z)))/vec2(.019,.047);
          float r=length(rel),rim=r-1.;
          if(abs(rim)<1.2)slope+=delta/max(.001,length(delta))*.019*exp(-10.*rim*rim);
        }
      }
      if(p.y<14.){
        slope+=ring(p,vec2(-2.14,5.70),mod(clock+1.2,13.7),.43);
        slope+=ring(p,vec2(1.22,5.90),mod(clock+8.5,18.1),.48);
      }
      vec3 N=normalize(vec3(0.,1.,0.)-lakeRight*slope.x-lakeForward*slope.y);
      vec3 flatRay=reflect(-viewDir,vec3(0.,1.,0.)),bent=reflect(-viewDir,N);
      vec2 baseUV=projectReflection(vec4(surfacePoint,1.));
      vec2 stepUV=projectReflection(vec4(bent,0.))-projectReflection(vec4(flatRay,0.));
      float depthSample=texture2D(mirrorDepth,baseUV).r;
      float travel=1.;
      if(depthSample<.99999){
        vec4 hit=inverseMirrorVP*vec4(baseUV*2.-1.,depthSample*2.-1.,1.);
        float range=length(hit.xyz/hit.w-mirrorEye);
        travel=clamp(1.-dist/max(.01,range),0.,1.);
      }
      // At a rock's waterline its reflection stays attached. Distant sky and
      // mountains see the full angular change of a tilted facet.
      vec2 mirrorUV=baseUV+stepUV*travel*mix(.43,.59,openWater);
      vec2 rim=1.5/mirrorSize;
      mirrorUV=clamp(mirrorUV,rim,1.-rim);
      vec2 dx=dFdx(mirrorUV),dy=dFdy(mirrorUV);
      vec2 blur=mirrorScale*(.0008+.0026*wind+.0016*smoothstep(.05,.8,pixel))*travel;
      // At a distant sheltered inlet the normal-field derivatives can select very coarse
      // mip levels. Limit the extra warp footprint, retaining the pixel footprint of
      // the mirror camera and the undistorted registration at a grass/water contact.
      float inlet=(1.-openWater)*smoothstep(22.,85.,p.y);
      vec2 baseDx=dFdx(baseUV),baseDy=dFdy(baseUV);
      vec2 rippleDx=dx-baseDx,rippleDy=dy-baseDy;
      float maxWarp=1.8+.62*max(length(baseDx*mirrorSize),length(baseDy*mirrorSize));
      dx=baseDx+rippleDx*mix(1.,min(1.,maxWarp/max(.001,length(rippleDx*mirrorSize))),inlet);
      dy=baseDy+rippleDy*mix(1.,min(1.,maxWarp/max(.001,length(rippleDy*mirrorSize))),inlet);
      // Keep the residual reconstruction blur below a few mirror texels at the bank.
      blur=mix(blur,min(blur,vec2(1.35)/mirrorSize),inlet);
      // At the far bank a mirror texel can straddle the reflection clip plane.
      // Resolve coverage before Fresnel so an uncovered texel never paints a
      // bright horizontal seam between the bank and its reflection.
      vec4 reflection=textureGrad(mirrorColour,mirrorUV,dx+vec2(blur.x,0.),dy+vec2(0.,blur.y));
      vec3 reflected=reflection.rgb;
      if(reflection.a<.997 || (dist>125. && abs(viewDir.y)<.016)){
        vec2 gap=vec2(0.,3.0/mirrorSize.y);
        vec4 sideA=textureLod(mirrorColour,clamp(mirrorUV-gap,rim,1.-rim),0.);
        vec4 sideB=textureLod(mirrorColour,clamp(mirrorUV+gap,rim,1.-rim),0.);
        vec3 adjacent=(sideA.rgb+sideB.rgb)/max(.001,sideA.a+sideB.a);
        if(sideA.a+sideB.a<.03)adjacent=vec3(.058,.081,.079);
        reflected+=adjacent*(1.-reflection.a);
        // In the mirror's inverted view the shore-facing tap looks down
        // through the clip plane. Reconstruct its contribution from the
        // upward-facing terrain tap, not from the unclipped sky or a coarse mip.
        if(dist>125. && abs(viewDir.y)<.016 && sideA.a>.94){
          float bankDepth=texture2D(mirrorDepth,clamp(mirrorUV-gap,rim,1.-rim)).r;
          float skyDepth=texture2D(mirrorDepth,clamp(mirrorUV+gap,rim,1.-rim)).r;
          if(bankDepth<.9999 && skyDepth>.99999){
            vec3 bank=sideA.rgb/sideA.a;
            float excess=dot(reflected-bank,vec3(.23,.65,.12));
            reflected=mix(reflected,bank,smoothstep(.008,.035,excess)*smoothstep(8.,32.,pixel));
          }
        }
      }
      float ndv=clamp(dot(N,viewDir),.008,1.);
      float fresnel=.022+.978*pow(1.-ndv,5.);
      vec3 waterBody=vec3(.009,.040,.048)*(.94+.10*wind);
      float directLight=lightAt(worldToLake*surfacePoint)*shore.g;
      float depth=shelfDepth(p);
      if(depth<5.3){
        vec3 ray=refract(-viewDir,N,.7502);
        vec2 travelBed=vec2(dot(ray,lakeRight),dot(ray,lakeForward))/max(.55,-ray.y);
        vec2 bottom=p+travelBed*depth;
        vec2 tex=bedUV(bottom);
        vec3 relief=texture2D(bedRelief,tex).rgb;
        tex-=travelBed*(relief.b-.50)*.027;
        vec3 gravel=texture2D(bedColour,tex).rgb;
        vec3 grain=normalize(vec3((relief.rg*2.-1.)*.74,1.));
        vec3 lamp=normalize(vec3(dot(sunDirection,lakeRight)*.75,dot(sunDirection,lakeForward)*.75,.72));
        float modelling=.67+.44*max(dot(grain,lamp),0.);
        float pattern=focusLight(bottom+lamp.xy*depth,depth)*(1.-smoothstep(.9,2.4,depth));
        vec3 litBed=gravel*(modelling*(.85+.43*relief.b))*(1.+.45*directLight*pattern)*vec3(.96,.99,.95)*morningLight(directLight);
        vec3 transmission=exp(-depth*(1./max(.53,-ray.y)+1.08)*vec3(.75,.41,.54));
        waterBody+=transmission*(litBed-waterBody);
      }
      // Sun glitter comes from facets oriented toward the actual disk. Integrate
      // unresolved slopes at the horizon to avoid high-frequency sparkling.
      vec3 H=normalize(sunDirection+viewDir);
      vec2 target=-vec2(dot(H,lakeRight),dot(H,lakeForward))/max(.12,H.y);
      float spread=.012+.017*wind+.018*smoothstep(.035,.5,pixel);
      vec2 residual=(slope-target)/vec2(spread*.88,spread*1.12);
      float gleam=exp(-.5*dot(residual,residual));
      float flecks=mix(.24+.76*smoothstep(-.32,.43,.68*primary.y+.39*fine.y),.54,smoothstep(.06,.55,pixel));
      vec3 colour=mix(waterBody,reflected*vec3(.967,.980,.987),fresnel)+vec3(.45,.287,.124)*gleam*flecks*(.48+.52*wind)*directLight;
      // Only the returning path is additional: the reflected landscape already carries aerial perspective.
      float air=.040*smoothstep(120.,730.,dist);
      gl_FragColor=vec4(mix(colour,vec3(.295,.361,.413),air),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;

  function createMirror(w,water,u,owned){
    const renderer=w.renderer,virtual=new T.PerspectiveCamera(),size=new T.Vector2();
    const buffer=new T.WebGLRenderTarget(2,2,{type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType,
      minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:true,depthBuffer:true,stencilBuffer:false});
    buffer.texture.name='晨雾湖面倒影';buffer.texture.anisotropy=4;
    buffer.depthTexture=new T.DepthTexture(2,2,T.UnsignedIntType);
    buffer.depthTexture.minFilter=buffer.depthTexture.magFilter=T.NearestFilter;
    owned.push(buffer);
    u.mirrorColour.value=buffer.texture;u.mirrorDepth.value=buffer.depthTexture;
    const up=v(0,1,0),clipOrigin=v(0,-.014,0),look=v(),floorRay=v(),clip=new T.Vector4(),q=new T.Vector4(),plane=new T.Plane(),clear=new T.Color();
    water.onBeforeRender=(r,scene,camera)=>{
      if(camera!==w.camera)return;
      floorRay.set(0,-1,.4).unproject(camera).sub(camera.position);
      if(floorRay.y>.003)return;
      const e=camera.projectionMatrix.elements;
      const guardX=1.06+.101*Math.abs(e[0]),guardY=1.06+.109*Math.abs(e[5]);
      virtual.position.copy(camera.position);virtual.position.y*=-1;
      camera.getWorldDirection(look);look.y*=-1;look.add(virtual.position);
      virtual.up.setFromMatrixColumn(camera.matrixWorld,1);virtual.up.y*=-1;
      virtual.lookAt(look);virtual.near=camera.near;virtual.far=camera.far;virtual.updateMatrixWorld();
      virtual.projectionMatrix.copy(camera.projectionMatrix);
      const m=virtual.projectionMatrix.elements;
      // Reflection reverses the horizontal camera basis. An off-axis photo zoom
      // therefore needs the opposite horizontal projection offset.
      m[0]/=guardX;m[8]/=-guardX;m[5]/=guardY;m[9]/=guardY;
      u.mirrorScale.value.set(.5*m[0],.5*m[5]);
      plane.setFromNormalAndCoplanarPoint(up,clipOrigin).applyMatrix4(virtual.matrixWorldInverse);
      clip.set(plane.normal.x,plane.normal.y,plane.normal.z,plane.constant);
      q.set((Math.sign(clip.x)+m[8])/m[0],(Math.sign(clip.y)+m[9])/m[5],-1,(1+m[10])/m[14]);
      clip.multiplyScalar(2/clip.dot(q));
      m[2]=clip.x;m[6]=clip.y;m[10]=clip.z+1-.0004;m[14]=clip.w;
      virtual.projectionMatrixInverse.copy(virtual.projectionMatrix).invert();
      u.mirrorVP.value.multiplyMatrices(virtual.projectionMatrix,virtual.matrixWorldInverse);
      u.inverseMirrorVP.value.copy(u.mirrorVP.value).invert();
      u.eye.value.copy(camera.position);u.mirrorEye.value.copy(virtual.position);
      r.getDrawingBufferSize(size);
      const width=size.x*guardX,height=size.y*guardY;
      const budget=window.wangyuanViewport?.state.zoom>1.4?2400000:1600000;
      const scale=Math.min(1,Math.sqrt(budget/(width*height)),r.capabilities.maxTextureSize/Math.max(width,height));
      // Quantize sizes: pinching should not reallocate a render target each frame.
      const rw=Math.max(64,Math.round(width*scale/64)*64),rh=Math.max(64,Math.round(height*scale/64)*64);
      if(buffer.width!==rw||buffer.height!==rh)buffer.setSize(rw,rh);
      u.mirrorSize.value.set(rw,rh);
      const previous=r.getRenderTarget(),xr=r.xr.enabled,shadows=r.shadowMap.autoUpdate;
      r.getClearColor(clear);const alpha=r.getClearAlpha();
      water.visible=false;
      try{
        r.xr.enabled=false;r.shadowMap.autoUpdate=false;r.setClearColor(0x000000,0);
        r.setRenderTarget(buffer);r.state.buffers.depth.setMask(true);if(!r.autoClear)r.clear();
        r.render(scene,virtual);
      }finally{
        water.visible=true;r.setRenderTarget(previous);r.setClearColor(clear,alpha);
        r.xr.enabled=xr;r.shadowMap.autoUpdate=shadows;
        if(camera.viewport)r.state.viewport(camera.viewport);
      }
    };
  }

  async function create(w,frame){
    const a=await prepare(),right=v(1,0,0).applyQuaternion(frame.quaternion),forward=v(0,0,-1).applyQuaternion(frame.quaternion);
    const wind=waveTexture(a.wind),short=waveTexture(a.capillary),colour=texture(a.stone,true),relief=texture(a.relief,false);
    const u={...w.morning.uniforms,clock:{value:0},windPhase:{value:new T.Vector2()},crossPhase:{value:new T.Vector2()},shortPhase:{value:new T.Vector2()},
      floaters:{value:Array.from({length:6},()=>new T.Vector4(1000,1000,1,0))},
      lakeRight:{value:right},lakeForward:{value:forward},sunDirection:{value:v(0,.2,-1).normalize()},eye:{value:v()},mirrorEye:{value:v()},
      waterSurvey:{value:texture(a.basin,false)},windBand:{value:wind},shortBand:{value:short},bedColour:{value:colour},bedRelief:{value:relief},
      mirrorColour:{value:null},mirrorDepth:{value:null},mirrorSize:{value:new T.Vector2()},mirrorScale:{value:new T.Vector2()},
      mirrorVP:{value:new T.Matrix4()},inverseMirrorVP:{value:new T.Matrix4()}};
    const grid=new T.PlaneGeometry(2,2,xSegments,ySegments),pos=grid.attributes.position;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i);
      pos.setXYZ(i,gridX(x),0,-gridY(y));
    }
    grid.computeBoundingSphere();
    const mat=new T.ShaderMaterial({name:'晨雾湖水',uniforms:u,vertexShader:vertex,fragmentShader:fragment,side:T.FrontSide});
    const water=new T.Mesh(grid,mat);water.isWater=true;water.name='晨雾湖水';water.rotation.y=frame.rotation.y;w.scene.add(water);
    const owned=[mat,grid,wind,short,colour,relief,u.waterSurvey.value];createMirror(w,water,u,owned);
    w.tick.push(t=>{
      u.clock.value=t;
      u.windPhase.value.set(Math.cos(t*3.83),Math.sin(t*3.83));
      u.crossPhase.value.set(Math.cos(t*2.67+.81),Math.sin(t*2.67+.81));
      u.shortPhase.value.set(Math.cos(t*7.52+.27),Math.sin(t*7.52+.27));
    });
    addEventListener('pagehide',e=>{if(!e.persisted)for(const resource of owned)resource.dispose();},{once:true});
    return water;
  }
  return {create,prepare,attachment};
})();
