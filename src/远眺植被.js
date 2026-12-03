// Stand-scale optics for the Jenny Lake basin. One geographic lookup is
// shared by the inner bank, the adjoining mountain tiles and their reflections.
const StandView=(()=>{
  const {T}=World;
  let loaded;
  async function field(){
    if(!loaded)loaded=Promise.all([World.img(WangyuanAssets.stands.field),World.lookup('stands')]).then(([image,lookup])=>{
      const rawRows=WangyuanAssets.stands.rows;
      const width=Math.ceil(image.width/2),height=Math.ceil(rawRows/2);
      let data=lookup;
      if(data?.length!==width*height*8){
        const canvas=Nature.layer(width,2*height),ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,0,0,image.width,rawRows*2,0,0,width,height*2);
        data=ctx.getImageData(0,0,width,height*2).data;canvas.width=canvas.height=1;
      }
      const tex=new T.Texture(image);tex.colorSpace=T.NoColorSpace;tex.anisotropy=4;tex.needsUpdate=true;
      const bounds=WangyuanAssets.stands.bounds;
      const [west,east,near,far]=bounds;
      // Land and water views look up identical points in the lake frame.
      const rect=new T.Vector4(west,near,east-west,far-near);
      function at(x,d){
        const i=Math.round((x-west)/(east-west)*(width-1)),j=Math.round((d-near)/(far-near)*(height-1));
        if(i<0||j<0||i>=width||j>=height)return {cover:0,h:0,light:.5,meadow:0};
        const k=4*(i+j*width);
        return {cover:data[k]/255,h:data[k+1]*42/255*.128,light:data[k+2]/255,
          meadow:Math.max(0,(data[k+3]/255-.51)/.49)};
      }
      const tiles=WangyuanAssets.stands.windows.map(rect=>new T.Vector4(...rect));
      function opening(x,d){
        const i=Math.round((x-west)/(east-west)*(width-1)),j=Math.round((d-near)/(far-near)*(height-1));
        if(i<0||j<0||i>=width||j>=height)return {scrub:0,dry:0,bloom:0};
        const k=4*(i+(height+j)*width);
        return {scrub:data[k]/255,dry:data[k+1]/255,bloom:data[k+2]/255};
      }
      return {at,opening,uniforms:{standMap:{value:tex},standRect:{value:rect},
        standRows:{value:rawRows/image.height},standTiles:{value:tiles}}};
    });
    return loaded;
  }
  const glsl=`
    uniform sampler2D standMap;
    uniform vec4 standRect,standTiles[4];uniform float standRows;
    vec4 standAt(vec3 place){
      vec2 uv=(vec2(place.x,-place.z)-standRect.xy)/standRect.zw;
      vec2 edge=min(uv,1.-uv);
      vec4 s=texture2D(standMap,vec2(uv.x,1.-clamp(uv.y,.001,.999)*standRows));
      float region=smoothstep(.0,.012,min(edge.x,edge.y));
      return vec4(s.r*region,s.g*region,s.b,clamp((s.a-.51)/.49,0.,1.)*region);
    }
    vec3 pastureAt(vec3 p){
      vec2 uv=clamp((vec2(p.x,-p.z)-standRect.xy)/standRect.zw,.001,.999);
      return texture2D(standMap,vec2(uv.x,1.-(1.+uv.y)*standRows)).rgb;
    }
    float crownPixels(vec3 place,float metres){
      vec3 ray=(modelMatrix*vec4(place,1.)).xyz-cameraPosition;
      vec3 dir=normalize(ray);
      float footprint=max(length(dFdx(dir)),length(dFdy(dir)))*length(ray);
      return metres/max(.018,footprint);
    }
    vec3 standSample(vec4 tile,vec2 q){
      return textureGrad(standMap,tile.xy+fract(q)*tile.zw,dFdx(q)*tile.zw,dFdy(q)*tile.zw).rgb;
    }
    vec3 crownMass(vec3 survey,vec4 stand,float warmth,vec3 place){
      float d=-place.z,l=dot(survey,vec3(.24,.65,.11));
      // Upright photographic crown texture is anchored to surface height
      // and horizontal position on the slopes; the water sees the same stand.
      vec2 q=vec2((place.x+.19*d)/24.,(place.y+.32*d)/12.7);
      vec2 q2=vec2((place.x-.27*d)/34.3,(place.y+.49*d)/17.6);
      vec2 warp=.105*sin(place.xz*.065+place.y*.036);
      vec3 fir=standSample(standTiles[0],q+warp),mixed=standSample(standTiles[1],q2-warp);
      float communities=smoothstep(.16,.80,warmth+.16*sin(.031*place.x+.023*d));
      vec3 sampleCrown=mix(fir,mixed,.20+.55*communities);
      float facets=smoothstep(.055,.935,.42*stand.b+.57*sampleCrown.r+.28*(l-.20));
      float yellow=clamp(.30*communities+.40*sampleCrown.b,0.,1.);
      vec3 shade=mix(vec3(.065,.110,.116),vec3(.115,.127,.088),yellow);
      vec3 light=mix(vec3(.326,.402,.290),vec3(.456,.442,.244),yellow);
      return mix(shade,light,facets)*(.93+.18*smoothstep(.11,.40,l));
    }
    vec3 meadowMass(vec3 place,vec4 s,vec3 observed,float flowerArea,float warm){
      float d=-place.z;
      vec3 m=pastureAt(place);
      vec2 q=vec2((place.x+.17*d)/22.5,(place.y+.40*d)/9.);
      vec3 stalk=standSample(standTiles[2],q),flower=standSample(standTiles[3],q*1.34+.062*sin(place.zx*.13));
      float seedheads=clamp(.08+.78*m.g+.30*(stalk.r-.50)+.18*warm,0.,1.);
      vec3 green=mix(vec3(.205,.281,.176),vec3(.316,.372,.212),.52+.33*stalk.r);
      vec3 straw=mix(vec3(.404,.389,.235),vec3(.572,.509,.298),seedheads);
      float ribbon=.5+.5*sin(.15*place.y+.053*place.x+.034*d+2.6*sin(.021*place.x-.029*d));
      vec3 field=mix(green,straw,smoothstep(.25,.81,seedheads+.23*(ribbon-.5)));
      field=mix(field,vec3(.176,.253,.189)*(.65+.73*stalk.r),m.r*.79);
      vec3 petals=mix(vec3(.71,.654,.478),vec3(.544,.492,.559),smoothstep(.45,.71,flower.b));
      // Resolve continuous flowering colonies at landscape scale. The source
      // sward supplies fine scatter within each wider ribbon of growth.
      float hollow=smoothstep(.22,.79,.64*ribbon+.36*m.g);
      float flowering=m.b*(.23+.62*flowerArea)*(.50+.50*hollow);
      float inflorescence=flowering*(.52+.48*smoothstep(.28,.74,flower.r));
      field=mix(field,petals,inflorescence);
      float observedLight=dot(observed,vec3(.24,.65,.11));
      return field*(.89+.27*clamp(observedLight,0.,.60));
    }
    vec3 standGround(vec3 pigment,vec3 survey,vec3 place,vec4 stand,float warmth){
      float pixels=crownPixels(place,max(.35,stand.g*42.*.128*.52));
      float ensemble=1.-smoothstep(2.8,8.,pixels);
      float wood=smoothstep(.06,.86,stand.r);
      vec3 timber=crownMass(survey,stand,warmth,place);
      // The measured gaps and shadows remain between the large individual
      // trees at zoom. In a wide view their area-weighted canopy colour dominates.
      return mix(pigment,timber,wood*(.33+.51*ensemble));
    }
  `;
  function peaks(){
    return new Uint16Array(Uint8Array.from(atob(WangyuanAssets.stands.sites),c=>c.charCodeAt(0)).buffer);
  }

  // The crown envelope is used only where many surveyed tops overlap.
  // Real gaps go through to the slope. Individual trees supply the irregular
  // outline and take over continuously as the crowns subtend more pixels.
  function canopy(w,parent,a,field,groundAt,photo){
    const points=[],uv=[],sun=[],tri=[];
    const step=1.5,nx=Math.round((a.xmax-a.xmin)/step),nz=Math.round((a.far-a.near)/step);
    const col=new Int32Array((nx+1)*(nz+1));col.fill(-1);
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      const x=a.xmin+i*step,d=a.near+j*step;
      if(Math.abs(x)>2.43*d||i===0||j===0||i===nx||j===nz)continue;
      const s=field.at(x,d);
      if(s.cover<.19||s.h<.48)continue;
      const g=groundAt(x,d);if(!g||g.y<.18||g.ny<.40)continue;
      const rise=s.h*(.47+.30*s.light)*Math.min(1,(s.cover-.15)*2.5);
      col[j*(nx+1)+i]=points.length/3;
      points.push(x,g.y+rise,-d);sun.push(g.sun);
      uv.push((x-a.xmin)/(a.xmax-a.xmin),1-(d-a.near)/(a.far-a.near));
    }
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const k=j*(nx+1)+i,A=col[k],B=col[k+1],C=col[k+nx+1],D=col[k+nx+2];
      if(Math.min(A,B,C)>=0)tri.push(A,B,C);
      if(Math.min(B,D,C)>=0)tri.push(B,D,C);
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('solar',new T.Float32BufferAttribute(sun,1));
    g.setIndex(tri);g.computeVertexNormals();g.computeBoundingSphere();
    const mat=new T.ShaderMaterial({uniforms:{...field.uniforms,...w.morning.uniforms,survey:{value:photo}},
      transparent:true,depthWrite:false,
      vertexShader:`attribute float solar;varying vec3 P,N;varying float vis;varying vec2 st;
        void main(){P=position;N=normal;vis=solar;st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(P,1.);}`,
      fragmentShader:LakeDaylight.glsl+LakeDaylight.basin+glsl+`uniform sampler2D survey;
        varying vec3 P,N;varying float vis;varying vec2 st;
        void main(){
          vec4 s=standAt(P);
          float pixels=crownPixels(P,max(.38,s.g*42.*.128*.52));
          float area=smoothstep(.22,.79,s.r)*(1.-smoothstep(3.3,8.5,pixels));
          if(area<.018)discard;
          vec3 col=texture2D(survey,st).rgb;
          float warm=clamp(.08+1.55*(col.r-col.b)+.35*(1.-s.g),0.,1.);
          vec3 canopy=crownMass(col,s,warm,P)*basinLight(max(0.,dot(normalize(N),lakeSun)),vis,lightAt(P));
          gl_FragColor=vec4(pow(basinAir(canopy,P,lakeSun),vec3(2.2)),area*.71);
          #include <colorspace_fragment>
        }`});
    const mesh=new T.Mesh(g,mat);mesh.name='远眺林带 · 连续冠层';mesh.renderOrder=-2;parent.add(mesh);
  }
  return {field,glsl,peaks,canopy};
})();
