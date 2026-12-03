// The low sun, its glitter path and the transmitted light on land all sample
// the same angular cloud exposure. Positions below are in the lake's local frame.
const LakeDaylight=(()=>{
  const {T,v}=World;
  function sunVector(){
    const {bearing,altitude}=WangyuanAssets.woodBank.light;
    const a=bearing*Math.PI/180,b=altitude*Math.PI/180;
    return v(Math.sin(a)*Math.cos(b),Math.sin(b),-Math.cos(a)*Math.cos(b));
  }
  let skyAngles;
  function sunlight(t){
    if(!skyAngles){
      const u=.523*2*Math.PI,forward=v(-Math.cos(u),0,Math.sin(u));
      const world=sunVector().applyAxisAngle(v(0,1,0),Math.atan2(-forward.x,-forward.z));
      world.applyAxisAngle(forward.clone().cross(v(0,1,0)).normalize(),.031);
      skyAngles=[(Math.atan2(world.z,-world.x)/(2*Math.PI)+1)%1,.5-Math.asin(world.y)/Math.PI];
    }
    return transmitted(skyAngles[0],skyAngles[1],t);
  }
  const tw=192,th=76;
  const bytes=Uint8Array.from(atob(WangyuanAssets.cloudTransmission),c=>c.charCodeAt(0));
  const glsl=`
    uniform sampler2D daylightMap;
    uniform mat3 lakeToSky,worldToLake;
    uniform vec3 lakeSun;
    uniform float dayTime;
    vec2 daylightUV(float az,float y,float t) {
      float h=clamp((.50-y)*5.,0.,1.);
      float wind=t*.00031*(.33+.67*h);
      float cell=az*51.+(y-.40)*23.;
      float curl=sin(cell+t*.052)-sin(cell);
      float stretch=sin(az*77.-y*29.-t*.033)-sin(az*77.-y*29.);
      return vec2((.61+(.53-az)*1.60+wind+.00072*stretch*h-.39)/.45,
                  1.-(.50+(y-.50)*1.60+.00095*curl*h-.23)/.275);
    }
    float lightAt(vec3 p){
      vec3 where=normalize(lakeToSky*(p+lakeSun*(max(20.,465.-p.y)/lakeSun.y)));
      float azimuth=fract(atan(where.z,-where.x)/6.2831853+1.);
      vec2 uv=daylightUV(azimuth,.5-asin(clamp(where.y,-1.,1.))/3.14159265,dayTime);
      vec2 margins=min(uv,1.-uv);
      float inSurvey=smoothstep(.0,.045,min(margins.x,margins.y));
      return mix(.97,.76+.24*texture2D(daylightMap,clamp(uv,0.,1.)).r,inSurvey);
    }
    float fractureSky(vec3 facet,vec3 surface){
      return clamp(1.+.42*(facet.y-surface.y),.74,1.18);
    }
    vec3 morningLight(float transmission){
      return mix(vec3(.71,.82,.93),vec3(1.23,1.095,.93),transmission);
    }
    float valleyMouth(float u){
      return smoothstep(.646,.667,u)*(1.-smoothstep(.728,.755,u));
    }
    vec3 aerialLight(vec3 colour,vec3 ray,float metres,float transmitted){
      float forward=pow(max(0.,dot(ray,lakeSun)),11.);
      float floorAir=exp(-max(.0,ray.y)*8.);
      float optical=metres*.000085*(.52+1.38*floorAir)*(1.+.34*forward);
      vec3 scatter=mix(vec3(.29,.39,.51),vec3(.77,.58,.365),forward*(.57+.30*transmitted));
      return mix(colour,scatter,1.-exp(-optical));
    }
`;
  // All inputs and output here are display-referred RGB. The mirror target
  // receives linear colour through the same output conversion as the main view.
  const basin=`
    uniform mat4 modelMatrix;
    vec3 basinLight(float face,float visibility,float cloud){
      // Add open-sky fill and low-angle direct irradiance in linear light.
      // Only facets seeing the sun gain the long-wavelength contribution.
      float beam=clamp(visibility*cloud,0.,1.)*max(0.,face);
      return pow(vec3(.235,.355,.545)+beam*vec3(5.35,3.02,1.19),vec3(1./2.2));
    }
    vec3 basinAir(vec3 surface,vec3 place,vec3 lightDir){
      vec3 ray=(modelMatrix*vec4(place,1.)).xyz-cameraPosition;
      float metres=length(ray);
      float toward=smoothstep(.42,.99,dot(normalize(ray+vec3(.0001)),normalize(mat3(modelMatrix)*lightDir)));
      // Integrate a low valley air layer along the ray. Nearby shoreline
      // trunks keep their darks; a long ray through a ravine receives more
      // cool skylight than an equally distant exposed crest.
      float climb=max(.001,(place.y-1.68)/88.);
      float valley=(1.-exp(-climb))/climb;
      float path=max(0.,metres-88.);
      float tau=path*(.00039+.00051*valley)*(1.+.13*toward);
      vec3 air=mix(vec3(.49,.597,.70),vec3(.70,.687,.634),toward*.36);
      return mix(surface,air,1.-exp(-tau));
    }
    vec3 stoneHighlights(vec3 lit,float rock){
      float l=dot(lit,vec3(.27,.62,.11)),shoulder=max(0.,l-.46);
      float limit=.46+shoulder/(1.+1.85*shoulder);
      return lit*mix(1.,min(1.,limit/max(.001,l)),rock);
    }
    vec3 basinAlbedo(vec3 raw,vec3 n,float altitude){
      float l=dot(raw,vec3(.26,.61,.13));
      float leaf=smoothstep(.010,.107,raw.g-.52*raw.r-.48*raw.b);
      // Separate cool, neutral snow from bright buff rock and green talus.
      float snow=smoothstep(.73,.935,min(raw.r,min(raw.g,raw.b)))
                *smoothstep(.38,.77,n.y)*smoothstep(710.,1350.,altitude);
      vec3 forest=mix(vec3(l),raw,.82)*vec3(.80,.83,.77)+vec3(.054,.070,.062);
      float rock=.19+.455*smoothstep(.04,.86,l);
      vec3 stone=rock*vec3(1.035,1.01,.985);
      vec3 terrain=mix(stone,forest,leaf);
      return mix(terrain,vec3(.80,.831,.86),snow);
    }
  `;
  const oblique=`
    uniform sampler2D slopePhoto,slopeDepth,rockSurface;
    uniform vec4 reliefDomain,cliffTile,gullyTile,fractureTile,stoneColourTile,stoneBumpTile;uniform float reliefRows;
    uniform vec3 photoEye[2];uniform mat3 photoAxes[2];uniform vec3 photoOffset[2];uniform vec2 photoLens[2],photoBandUV[2],photoEdges[2];
    vec4 faceSample(vec3 ray,vec2 lens,vec2 band,vec2 edges,float incidence){
      vec2 uv=.5+lens*ray.xy/ray.z;
      uv.y=uv.y*band.x+band.y;
      float border=min(min(uv.x,1.-uv.x),min(uv.y-edges.x,edges.y-uv.y));
      vec2 st=vec2(clamp(uv.x,0.,1.),clamp(uv.y,edges.x+.001,edges.y-.001));
      vec3 ref=texture2D(slopeDepth,st).rgb;
      float depth=(ref.r*65280.+ref.g*255.)*.5;
      float match=1.-smoothstep(175.,550.,abs(depth-ray.z));
      match*=smoothstep(.15,.55,incidence);
      vec3 coarse=textureLod(slopePhoto,st,3.1).rgb;
      vec3 detail=mix(coarse,texture2D(slopePhoto,st).rgb,smoothstep(.28,.74,incidence));
      return vec4(detail,ref.b*match*smoothstep(.001,.032,border)*step(1500.,ray.z));
    }
    vec4 registeredFace(vec3 p,vec3 n){
      vec4 flight=faceSample(photoAxes[0]*p+photoOffset[0],photoLens[0],photoBandUV[0],photoEdges[0],dot(n,normalize(photoEye[0]-p)));
      vec4 rock=faceSample(photoAxes[1]*p+photoOffset[1],photoLens[1],photoBandUV[1],photoEdges[1],dot(n,normalize(photoEye[1]-p)));
      float f=flight.a*(1.-.78*rock.a),r=rock.a;
      return vec4((flight.rgb*f+rock.rgb*r)/max(.0001,f+r),max(flight.a,rock.a));
    }
    vec3 rockSample(vec2 q){
      vec2 uv=cliffTile.xy+fract(q)*cliffTile.zw;
      return textureGrad(rockSurface,uv,dFdx(q)*cliffTile.zw,dFdy(q)*cliffTile.zw).rgb;
    }
    vec4 surveyedFacet(vec3 p,vec3 meshNormal,float vis){
      vec2 uv=(vec2(p.x,-p.z)-reliefDomain.xy)/reliefDomain.zw;
      vec2 edge=min(uv,1.-uv);
      float weight=smoothstep(.001,.020,min(edge.x,edge.y));
      vec3 g=texture2D(rockSurface,vec2(clamp(uv.x,.0005,.9995),1.-clamp(uv.y,.0005,.9995)*reliefRows)).rgb;
      vec2 xz=g.rg*2.-1.;
      vec3 resolved=normalize(vec3(xz.x,max(.0005,1.-abs(xz.x)-abs(xz.y)),xz.y));
      return vec4(normalize(mix(meshNormal,resolved,weight)),mix(vis,g.b,weight));
    }
    vec3 weatheredFace(vec3 pigment,vec3 p,inout vec3 n,float exposed){
      // The cliff scan has measured colour and gradients. Project onto the
      // vertical face with the smaller distortion, including at 10x.
      vec2 warp=.08*sin(p.xz*.12+p.y*.041);
      vec3 a=rockSample(vec2(p.x+.14*p.z,p.y+.17*p.x)/6.8+warp)-.5;
      vec3 b=rockSample(vec2(p.z-.17*p.x,p.y-.19*p.z)/7.7-warp)-.5;
      float facing=abs(n.x)/(abs(n.x)+abs(n.z)+.001);
      vec3 ledge=mix(a,b,smoothstep(.22,.76,facing));
      vec3 grit=rockSample(vec2(.82*p.x-.57*p.z,p.y+.20*p.z)/1.63+.42*warp)-.5;
      vec3 t=normalize(vec3(n.z+.00001,0.,-n.x));
      vec3 up=normalize(cross(n,t));
      n=normalize(n+exposed*(t*(.85*ledge.g+.20*grit.g)-up*(.84*ledge.b+.18*grit.b)));
      float crevice=ledge.r*.54+.16*grit.r+.18*(ledge.g-ledge.b);
      return max(vec3(.018),pigment*(1.+exposed*crevice));
    }
    float bedrockFraction(vec3 aerial,vec3 n,float height,float forest,float snow){
      float chlorophyll=smoothstep(.021,.115,aerial.g-.52*aerial.r-.48*aerial.b);
      float bare=(1.-.90*chlorophyll)*(1.-smoothstep(.16,.72,forest));
      float exposure=max(smoothstep(.06,.53,1.-n.y),smoothstep(50.,138.,height));
      float white=smoothstep(.77,.94,min(aerial.r,min(aerial.g,aerial.b)))*smoothstep(.43,.82,n.y);
      return bare*exposure*(1.-max(white,smoothstep(.48,.75,snow)));
    }
    vec3 stoneTile(vec4 rect,vec2 uv){
      return textureGrad(rockSurface,rect.xy+fract(uv)*rect.zw,dFdx(uv)*rect.zw,dFdy(uv)*rect.zw).rgb;
    }
    vec2 fractureSlope(vec3 sampleValue){
      vec2 xy=2.*sampleValue.rg-1.;
      // Decode slope rather than blending unit normals in unrelated frames.
      return xy/max(.17,1.-abs(xy.x)-abs(xy.y));
    }
    vec3 projectedSlope(vec2 yz,vec2 xz,vec2 xy,vec3 w){
      // Gradients of the three rotated projection coordinates, in lake space.
      return w.x*vec3(0.,yz.y+.23*yz.x,yz.x-.23*yz.y)
            +w.y*vec3(xz.x+.39*xz.y,0.,xz.y-.39*xz.x)
            +w.z*vec3(xy.x-.32*xy.y,xy.y+.32*xy.x,0.);
    }
    vec3 ridgeNormalAt(vec2 uv,float level){
      vec2 encoded=textureLod(rockSurface,vec2(uv.x,1.-uv.y*reliefRows),level).rg*2.-1.;
      return normalize(vec3(encoded.x,max(.001,1.-abs(encoded.x)-abs(encoded.y)),encoded.y));
    }
    vec2 ledgeSection(float offset,float breadth){
      // Rounded upper lip and a broader recessed face immediately beneath it.
      float h=offset/breadth;
      return 1.-smoothstep(vec2(.06,.12),vec2(.68,1.02),abs(h-vec2(.35,-.66)));
    }
    // Compare 25 m and 115 m survey footprints to resolve the flanks of
    // buttresses even where the entire mountain lies in cast shadow.
    float massifLedges(vec3 p,vec2 surveyUV,vec3 surface,vec3 relief,float rock,inout vec3 n){
      vec2 margin=min(surveyUV,1.-surveyUV);
      float high=smoothstep(45.,78.,p.y)*smoothstep(.012,.045,min(margin.x,margin.y));
      if(high<.001)return 1.;
      vec3 rib=ridgeNormalAt(surveyUV,2.7),hill=ridgeNormalAt(surveyUV,4.9);
      vec3 breakSlope=rib-hill;
      float aspect=dot(breakSlope,normalize(vec3(-.77,.53,.36)));
      float lip=clamp(1.65*aspect+.39*(.5-relief.r),-.50,.38);
      float steep=smoothstep(.10,.58,1.-surface.y);
      vec2 extent=(vec2(p.x,-p.z)-vec2(213.,356.))/vec2(177.,150.);
      float focus=1.-smoothstep(.52,1.20,length(extent));
      float strength=high*(.63+.37*steep)*mix(.43,1.,focus);
      vec3 turn=1.40*strength*breakSlope;
      float ledgeLight=1.+strength*lip;
      if(focus>.001){
        // Project a larger scanned rock face along the strike of this spur. Its
        // open joints and bevels stay attached to the rock in both camera views.
        vec3 across=vec3(.94,.32,.13),up=vec3(-.31,.88,.37);
        vec2 faceUV=vec2(dot(p,across),dot(p,up))/vec2(84.,64.);
        faceUV+=vec2(.21,-.12)+.048*sin(vec2(p.z*.038+p.y*.023,p.x*.036-p.z*.019));
        vec3 face=stoneTile(fractureTile,faceUV);
        vec2 slopes=fractureSlope(face);
        vec3 bevel=slopes.x*across+slopes.y*up;
        float structure=focus*high*(.63+.37*steep);
        // Two discontinuous joints intersect the summit at different dips.
        // Curvature and the scanned breaks interrupt the edges along their strike.
        vec2 flank=vec2(p.x-208.,-p.z-353.);
        float erosion=3.4*(relief.r-.5)+2.1*(face.b-.72)+1.7*sin(.064*flank.x+.035*flank.y);
        vec2 upper=ledgeSection(p.y-124.-dot(flank,vec2(.51,.05))+erosion,3.8);
        vec2 lower=ledgeSection(p.y-96.-dot(flank,vec2(-.21,.25))-.76*erosion,5.0);
        float upperEnd=1.-smoothstep(20.,87.,abs(flank.x-.19*flank.y-4.));
        float lowerEnd=1.-smoothstep(18.,72.,abs(flank.x+.27*flank.y+13.));
        vec2 shelf=(upper*upperEnd+lower*lowerEnd)*(.57+.43*smoothstep(.12,.87,relief.r));
        turn+=structure*(1.05*bevel+vec3(0.,.71*shelf.x-.57*shelf.y,0.));
        float bounce=dot(bevel,normalize(vec3(-.42,.76,.49)));
        ledgeLight+=structure*(.035+.22*clamp(bounce,-1.,1.)-.91*(1.-face.b)+.17*shelf.x-.43*shelf.y);
      }
      n=normalize(n+rock*(turn-surface*dot(surface,turn)));
      return clamp(ledgeLight,.39,1.38);
    }
    vec3 geologicWall(vec3 pigment,vec3 p,vec3 surveyNormal,inout vec3 n,float rock){
      if(rock<.002)return pigment;
      vec2 coord=(vec2(p.x,-p.z)-reliefDomain.xy)/reliefDomain.zw;
      vec2 margin=min(coord,1.-coord);
      vec3 relief=texture2D(rockSurface,gullyTile.xy+vec2(clamp(coord.x,0.,1.),1.-clamp(coord.y,0.,1.))*gullyTile.zw).rgb;
      relief=mix(vec3(.5,0.,.35),relief,smoothstep(.001,.024,min(margin.x,margin.y)));
      // Choose projection planes by the surface normal. On a vertical wall the
      // second coordinate is elevation; on shelving rock it is the ground plane.
      vec3 w=pow(abs(surveyNormal),vec3(5.));w/=max(.0001,w.x+w.y+w.z);
      vec2 yz=vec2(p.z+.23*p.y,p.y-.23*p.z);
      vec2 xz=vec2(p.x-.39*p.z,p.z+.39*p.x);
      vec2 xy=vec2(p.x+.32*p.y,p.y-.32*p.x);
      vec2 bend=.11*sin(p.xz*.035+p.y*.029);
      // Resolve rock plates at a scale that survives the overview. Each
      // projection reads slopes and sky visibility from the same fracture.
      vec3 plateX=stoneTile(fractureTile,yz/27.+bend+vec2(.17,.61));
      vec3 plateY=stoneTile(fractureTile,xz/34.-bend.yx);
      vec3 plateZ=stoneTile(fractureTile,xy/29.+bend.yx+vec2(.71,.24));
      vec3 plates=projectedSlope(fractureSlope(plateX),fractureSlope(plateY),fractureSlope(plateZ),w);
      float cavity=1.-dot(w,vec3(plateX.b,plateY.b,plateZ.b));
      float veins=relief.b-.5;
      // Smaller breaks cut across the slabs. Rotate both the sample and its
      // slope back into the same frame so their sunlit lips stay aligned.
      mat2 chipAxes=mat2(.819,.574,-.574,.819);
      vec2 u=chipAxes*yz/6.7+bend,v=chipAxes*xz/7.3-bend.yx,t=chipAxes*xy/6.1+bend.yx;
      vec3 tex=stoneTile(stoneColourTile,u)*w.x+stoneTile(stoneColourTile,v)*w.y+stoneTile(stoneColourTile,t)*w.z;
      vec3 bx=stoneTile(stoneBumpTile,u),by=stoneTile(stoneBumpTile,v),bz=stoneTile(stoneBumpTile,t);
      vec3 chips=projectedSlope(transpose(chipAxes)*fractureSlope(bx),
                                transpose(chipAxes)*fractureSlope(by),
                                transpose(chipAxes)*fractureSlope(bz),w);
      // Scanned roughness changes the slope distribution of the chipped face.
      // Project the perturbation onto the surveyed surface's tangent plane.
      vec3 slopes=1.16*plates+mix(.56,.94,tex.b)*chips;
      n=normalize(n+rock*(slopes-surveyNormal*dot(surveyNormal,slopes)));
      float ledgeLight=massifLedges(p,coord,surveyNormal,relief,rock,n);
      float trapped=1.-dot(w,vec3(bx.b,by.b,bz.b));
      float cut=smoothstep(.48,.92,relief.r),rib=1.-smoothstep(.15,.53,relief.r);
      float luma=dot(pigment,vec3(.27,.62,.11));
      // Fractured faces have a dark matrix and warm weathered edges. Keep
      // the observed low-frequency reflectance, especially in snow-free talus.
      vec3 mineral=mix(vec3(.222,.248,.267),vec3(.456,.399,.315),tex.g);
      mineral+=vec3(.68,.65,.62)*(luma-.36);
      vec3 base=mix(pigment,mineral,.72);
      float block=.89-.30*cut-.35*relief.g+.10*rib+.48*veins;
      float fissures=.63*(tex.r-.46)-.43*trapped;
      // Deep joints lose skylight even when the entire cliff is in shade.
      // Exposed lips see more of the bright upper sky than the inward faces.
      float incident=fractureSky(n,surveyNormal)*clamp(1.12-.87*cavity,.53,1.04);
      vec3 stain=mix(vec3(1.),vec3(.877,.927,.952),cut*relief.g);
      vec3 stone=base*max(.27,block+fissures)*incident*ledgeLight*stain;
      return mix(pigment,max(vec3(.024),stone),rock);
    }
    float basinSkyView(vec3 n){
      return .75+.18*max(0.,n.y)+.13*max(0.,dot(n,normalize(vec3(.18,.68,.71))));
    }
  `;
  async function rockAtlas(relief){
    // Keep the original surveyed normal/light pixels, and upload the new
    // mineral channels into unused texels of the same sampler.
    const [base,patch]=await Promise.all([World.img(relief.atlas),World.img(relief.bedrockPatch)]);
    const canvas=Nature.layer(base.width,base.height),ctx=canvas.getContext('2d');
    ctx.drawImage(base,0,0);ctx.drawImage(patch,...relief.bedrockOrigin);
    const texture=new T.CanvasTexture(canvas);
    texture.colorSpace=T.NoColorSpace;texture.anisotropy=4;
    return texture;
  }
  let faceMaps;
  function faces(){
    if(!faceMaps){
      const a=WangyuanAssets.basinFaces,relief=WangyuanAssets.ridgeSun;
      faceMaps=Promise.all([World.texture(a.colour,false),World.texture(a.visibility,false),rockAtlas(relief)]).then(([photo,depth,rock])=>{
        photo.anisotropy=4;depth.minFilter=T.LinearFilter;depth.generateMipmaps=false;
        const centers=a.views.map(v=>new T.Vector3(...v.translation).applyMatrix3(new T.Matrix3().set(...v.rows.flat()).invert()).negate());
        return {reliefDomain:{value:new T.Vector4(...relief.bounds)},cliffTile:{value:new T.Vector4(...relief.tile)},gullyTile:{value:new T.Vector4(...relief.gullies)},fractureTile:{value:new T.Vector4(...relief.fractures)},stoneColourTile:{value:new T.Vector4(...relief.stoneColour)},stoneBumpTile:{value:new T.Vector4(...relief.stoneBump)},reliefRows:{value:relief.rows},rockSurface:{value:rock},photoEye:{value:centers},slopePhoto:{value:photo},slopeDepth:{value:depth},photoAxes:{value:a.views.map(v=>new T.Matrix3().set(...v.rows.flat()))},
          photoOffset:{value:a.views.map(v=>new T.Vector3(...v.translation))},photoLens:{value:a.views.map(v=>new T.Vector2(...v.lens))},
          photoBandUV:{value:a.views.map(v=>new T.Vector2(...v.band))},photoEdges:{value:a.views.map(v=>new T.Vector2(...v.limits))}};
      });
    }
    return faceMaps;
  }
  function sampleOpacity(u,vv){
    const x=Math.max(0,Math.min(tw-1,u*tw-.5)),y=Math.max(0,Math.min(th-1,vv*th-.5));
    const i=Math.floor(x),j=Math.floor(y),X=Math.min(i+1,tw-1),Y=Math.min(j+1,th-1),fx=x-i,fy=y-j;
    return ((bytes[j*tw+i]*(1-fx)+bytes[j*tw+X]*fx)*(1-fy)+(bytes[Y*tw+i]*(1-fx)+bytes[Y*tw+X]*fx)*fy)/255;
  }
  function transmitted(azimuth,height,t){
    const h=Math.max(0,Math.min(1,(.50-height)*5)),cell=azimuth*51+(height-.4)*23;
    const wind=t*.00031*(.33+.67*h),curl=Math.sin(cell+t*.052)-Math.sin(cell);
    const stretch=Math.sin(azimuth*77-height*29-t*.033)-Math.sin(azimuth*77-height*29);
    const u=(.61+(.53-azimuth)*1.6+wind+.00072*stretch*h-.39)/.45;
    const v=(.50+(height-.50)*1.60+.00095*curl*h-.23)/.275;
    const edge=Math.max(0,Math.min(1,Math.min(u,v,1-u,1-v)/.045));
    return .97+edge*edge*(3-2*edge)*(.76+.24*sampleOpacity(u,v)-.97);
  }
  function mount(w,frame,dome){
    const worldSun=sunVector().applyQuaternion(frame.quaternion);
    const basis=new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(frame.quaternion));
    const inverseSky=new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(dome.quaternion.clone().invert()));
    const toLake=basis.clone().transpose(),toSky=inverseSky.multiply(basis);
    const map=new T.DataTexture(bytes,tw,th,T.RedFormat);map.flipY=true;map.unpackAlignment=1;
    map.minFilter=map.magFilter=T.LinearFilter;map.needsUpdate=true;
    const uniforms={daylightMap:{value:map},lakeToSky:{value:toSky},worldToLake:{value:toLake},
      lakeSun:{value:worldSun.clone().applyMatrix3(toLake)},dayTime:{value:0}};
    w.morning={uniforms,worldSun};w.tick.push(t=>{
      uniforms.dayTime.value=t;
      // Across the few metres of foreground the incident solar direction is effectively constant.
      const beam=sunlight(t);w.sun.intensity=.92+1.88*beam;
    });
    addEventListener('pagehide',e=>{if(!e.persisted)map.dispose();},{once:true});
  }
  return {mount,glsl,basin,oblique,faces,transmitted,sunVector,sunlight};
})();
