// The opposite bank occupies its own metres in the lake frame. Both cameras
// depth-test the same terrain, and all crowns are rooted in that terrain.
const WoodedBank = (() => {
  const {T}=World;
  const shared = LakeDaylight.basin+`
    uniform vec3 bankSun;
    varying vec3 localPoint;
    varying float exposure, daylight;
    vec3 inAir(vec3 pigment){
      return basinAir(pigment,localPoint,bankSun);
    }
  `;
  function pixels(image) {
    const canvas=Nature.layer(image.width,image.height);
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    return ctx.getImageData(0,0,image.width,image.height).data;
  }

  function landGeometry(a,cols,rows,heights,solar) {
    const geometry=new T.PlaneGeometry(a.xmax-a.xmin,a.far-a.near,cols-1,rows-1);
    geometry.rotateX(-Math.PI/2);
    const p=geometry.attributes.position, uv=geometry.attributes.uv;
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const k=j*cols+i,u=i/(cols-1),v=j/(rows-1);
      p.setXYZ(k,a.xmin+(a.xmax-a.xmin)*u,heights[k],-(a.near+(a.far-a.near)*v));
      uv.setXY(k,u,1-v);
    }
    // Rows now run away from the eye, opposite the original PlaneGeometry.
    const tri=geometry.index.array;
    for(let i=0;i<tri.length;i+=3)[tri[i+1],tri[i+2]]=[tri[i+2],tri[i+1]];
    geometry.computeVertexNormals();geometry.computeBoundingSphere();
    geometry.setAttribute('solar',new T.BufferAttribute(solar,1));
    return geometry;
  }

  async function mount(w,frame,nearFrame) {
    const a=WangyuanAssets.woodBank;
    const floor=WangyuanAssets.bankFloor;
    const [dem,snow,habitat,surface,soil,turf,litter,thin,micro,shelves,stands,clover,growth,plants,shrubs]=await Promise.all([
      World.img(a.dem),World.img(a.snow),World.img(a.habitat),World.texture(a.surface,false),World.texture(a.groundScan,false,true),
      World.texture(floor.grass_ground,false,true),World.texture(floor.forrest_ground_03,false,true),
      World.texture(floor.sparse_grass,false,true),World.texture(floor.relief,false,true),World.texture(floor.shelves,false,true),StandView.field(),World.texture(floor.clover,false,true),HillShrubs.coverSurvey(),BankBotany.create(w),HillShrubs.create(w)
    ]);
    const cols=dem.width,rows=dem.height,raw=pixels(dem),hab=pixels(habitat);
    const heights=new Float32Array(cols*rows),solar=new Float32Array(heights.length);
    for(let i=0;i<heights.length;i++){
      heights[i]=a.elevationOffset+(raw[4*i]*256+raw[4*i+1])*a.elevationUnit;solar[i]=raw[4*i+2]/255;
    }
    const geom=landGeometry(a,cols,rows,heights,solar);
    const normal=geom.attributes.normal;
    // The app zooms the lens about a fixed eye. Cull forest hidden behind
    // intervening terrain for both the eye and its lower water reflection.
    // A raised eye, lowered occluders and neighbouring rays keep the test conservative.
    const rays=800,steps=126,span=5.0,depthStep=(a.far-a.near)/(steps-1);
    const horizon=new Float32Array(rays*steps);
    for(let r=0;r<rays;r++){
      let crest=-10;
      for(let j=0;j<steps;j++){
        const d=a.near+j*depthStep,x=d*((r+.5)*span/rays-span*.5);
        horizon[r*steps+j]=crest;
        const i=Math.round((x-a.xmin)/(a.xmax-a.xmin)*(cols-1));
        if(i<1||i>=cols-1)continue;
        const k=Math.round(j*(rows-1)/(steps-1))*cols+i;
        crest=Math.max(crest,(Math.min(heights[k-1],heights[k],heights[k+1])-6)/d);
      }
    }
    function hidden(x,d,top){
      const r=Math.floor((x/d+span*.5)*rays/span),j=Math.max(0,Math.floor((d-a.near)/depthStep)-2);
      if(r<1||r>=rays-1)return false;
      const n=r*steps+j;
      return (top+1.0)/d<Math.min(horizon[n-steps],horizon[n],horizon[n+steps]);
    }
    const occlusion=Nature.layer(2296,838),oc=occlusion.getContext('2d',{willReadFrequently:true});
    const stamps=plants.stamps;
    const footShade=Nature.layer(36,36),fs=footShade.getContext('2d');
    const soft=fs.createRadialGradient(18,18,1,18,18,18);
    soft.addColorStop(0,'rgba(0,0,0,.68)');soft.addColorStop(.50,'rgba(0,0,0,.32)');soft.addColorStop(1,'rgba(0,0,0,0)');
    fs.fillStyle=soft;fs.fillRect(0,0,36,36);
    oc.fillStyle='white';oc.fillRect(0,0,occlusion.width,occlusion.height);
    const parent=new T.Group();parent.name='对岸林岬 · 三维地形';frame.add(parent);
    const rng=seededRandom(728391);
    const sun=w.morning.uniforms.lakeSun.value;
    const planar=Math.hypot(sun.x,sun.z),castX=-sun.x/planar,castD=sun.z/planar;
    const toU=x=>(x-a.xmin)/(a.xmax-a.xmin);
    const toV=d=>(d-a.near)/(a.far-a.near);
    const sw=occlusion.width/(a.xmax-a.xmin),sh=occlusion.height/(a.far-a.near);
    function groundAt(x,d){
      const px=toU(x)*(cols-1),py=toV(d)*(rows-1),i=Math.floor(px),j=Math.floor(py);
      if(i<0||i>=cols-1||j<0||j>=rows-1)return null;
      const k=j*cols+i,jx=px-i,jy=py-j;
      const a0=heights[k],b=heights[k+1],c=heights[k+cols],e=heights[k+cols+1];
      // Match the actual diagonal used to triangulate each cell. Low plants
      // remain on the surface even at the lip of a gully.
      const y=jx+jy<=1?a0+(b-a0)*jx+(c-a0)*jy:e+(c-e)*(1-jx)+(b-e)*(1-jy);
      const nx=normal.getX(k),ny=normal.getY(k),nz=normal.getZ(k);
      return {y,nx,ny,nz,side:Math.max(0,nx*sun.x+ny*sun.y+nz*sun.z),sun:solar[k],
        cover:hab[4*k]/255,stone:hab[4*k+1]/255,warm:hab[4*k+2]/255};
    }
    const crowns=StandView.peaks();
    // Canopy-height maxima describe dominant trees, not an individual tree
    // inventory. Satellites reconstruct the multiple crowns of closed stands.
    function plantTree(x,d,h,seed,dominant){
      const g=groundAt(x,d);if(!g||g.y<.34||g.ny<.43||hidden(x,d,g.y+h))return;
      const stand=stands.at(x,d);if(stand.cover<.095||stand.h<.34)return;
      const family=Nature.noise(x*.026+35,d*.027);
      const riparian=1-Math.min(1,g.y/25);
      const leafy=seed<.045+.21*riparian+.17*g.warm*(1-family);
      const kind=leafy?(family<.52?4:5):family>.72?2:family<.31?1:seed>.62?3:0;
      const span=(leafy?1.13:.98)*(.84+.36*rng());
      plants.add(kind,x,d,g.y-.022,h,span,rng(),g.side,g.sun);
      // The canopy layer supplies interior shade; outer stems cast individual
      // shadows across the grass and banks in the sun direction.
      if(!dominant&&stand.cover>.70)return;
      const gradient=(-g.nx*castX+g.nz*castD)/Math.max(.22,g.ny);
      const length=Math.min(h*4.7,h/Math.max(.19,sun.y/planar+gradient));
      const width=h*(leafy?.70:.49)*span;
      oc.setTransform(-castD*width*sw/72,castX*width*sh/72,-castX*length*sw/146,-castD*length*sh/146,toU(x)*occlusion.width,toV(d)*occlusion.height);
      oc.globalAlpha=.13+.81*g.side*g.sun;oc.drawImage(stamps[kind],-36,-147);
      oc.setTransform(1,0,0,1,toU(x)*occlusion.width,toV(d)*occlusion.height);oc.globalAlpha=.61;
      oc.drawImage(footShade,-width*.63*sw,-width*.52*sh,width*1.26*sw,width*1.04*sh);
    }
    for(let i=0;i<crowns.length;i+=3){
      const x=a.xmin+crowns[i]/65535*(a.xmax-a.xmin),d=a.near+crowns[i+1]/65535*(a.far-a.near);
      const h=crowns[i+2]*.00128,stand=stands.at(x,d),seed=rng();
      if(Math.abs(x)>2.43*d+5)continue;
      plantTree(x,d,h,seed,true);
      const satellites=Math.floor(.38+3.7*stand.cover*stand.cover+.95*rng());
      for(let j=0;j<satellites;j++){
        const angle=rng()*2*Math.PI,r=(.39+.62*rng())*Math.max(.9,h);
        const px=x+r*Math.cos(angle),pd=d+r*Math.sin(angle),next=stands.at(px,pd);
        if(next.h<.35||next.cover<.21)continue;
        plantTree(px,pd,Math.min(h*.91,next.h)*(.62+.36*rng()),(seed+.25*rng())%1,false);
      }
    }
    oc.resetTransform();oc.globalAlpha=1;
    // Different colonies colonise sunlit gaps, damp margins and rocky toes.
    // Spawn a clump around a parent site, then re-sample the ground at every root.
    const meadowStamp=new Float32Array(occlusion.width*occlusion.height*2);
    function meadowFootprint(x,d,radius,flowering,energy){
      const px=toU(x)*occlusion.width,pz=toV(d)*occlusion.height;
      const rx=Math.max(1,radius*sw*1.50),rz=Math.max(1,radius*sh*.78);
      for(let j=Math.max(0,Math.floor(pz-rz));j<Math.min(occlusion.height,pz+rz);j++){
        for(let i=Math.max(0,Math.floor(px-rx));i<Math.min(occlusion.width,px+rx);i++){
          const q=((i+.5-px)/rx)**2+((j+.5-pz)/rz)**2;
          if(q>=1)continue;
          const k=2*(j*occlusion.width+i),weight=energy*(1-q)**2;
          meadowStamp[k]+=weight;
          if(flowering)meadowStamp[k+1]+=weight;
        }
      }
    }
    // Patchy subalpine scrub follows sheltered drainage and alder along
    // grassy benches. Keep the exposed crest, avalanche runout and snow open.
    const beltPigment=new Uint8Array(occlusion.width*occlusion.height);
    const scrubRng=seededRandom(461903);
    let newStems=0,companions=0;
    for(let z=a.near+5;z<a.far-5;z+=5.6)for(let xx=a.xmin+5;xx<a.xmax-5;xx+=5.6){
      const x=xx+4.8*scrubRng(),d=z+4.8*scrubRng();
      if(Math.abs(x)>d*1.35)continue;
      const g=groundAt(x,d);
      if(!g||g.y<3.5||g.y>138||g.ny<.56||g.stone>.77||hidden(x,d,g.y+2.4))continue;
      const canopy=stands.at(x,d),open=stands.opening(x,d);
      if(canopy.cover>.59)continue;
      const evidence=growth.brush(x,d,open.scrub);
      const left=groundAt(x-5,d),right=groundAt(x+5,d),above=groundAt(x,d+6),below=groundAt(x,d-6);
      if(!left||!right||!above||!below)continue;
      const hollow=Math.max(0,Math.min(1,.37+(left.y+right.y+above.y+below.y-4*g.y)*.35));
      const strip=Nature.noise(x*.043+d*.030,d*.106-x*.021);
      const protection=(.26+.74*hollow)*(.29+.71*strip);
      const living=Math.max(.76*canopy.cover,Math.max(evidence*.89,canopy.meadow*.69));
      if(living<.10||scrubRng()>Math.min(.78,protection*(.25+living)))continue;
      const cs=-g.nz,sn=-g.nx,den=Math.max(.24,Math.hypot(cs,sn));
      const spread=1.9+2.9*protection;
      // Where low scrub meets existing woods, plant small groups of stunted
      // conifers among the bushes. Keep the open upper rock and snow above.
      if(g.y<87&&g.ny>.66&&g.stone<.50&&canopy.cover>.065&&living>.23&&scrubRng()<.48){
        const kind=strip>.6?2:1,stems=2+Math.floor(4*scrubRng());
        for(let j=0;j<stems;j++){
          const px=x+(scrubRng()-.5)*spread*2.25,pd=d+(scrubRng()-.5)*spread*.94,q=groundAt(px,pd);
          if(!q||q.y<2||q.ny<.59||q.stone>.60)continue;
          const ht=(.60+1.47*scrubRng())*(.72+.41*protection);
          plants.add(kind,px,pd,q.y-.043,ht,.88+.35*scrubRng(),scrubRng(),q.side,q.sun);companions++;
        }
      }
      for(let j=0;j<4+8*protection;j++){
        const along=(scrubRng()-.5)*spread*2.8,cross=(scrubRng()-.5)*spread*1.05;
        const px=x+(along*cs-cross*sn)/den,pd=d+(along*sn+cross*cs)/den,root=groundAt(px,pd);
        if(!root||root.stone>.80||root.ny<.53)continue;
        const ht=(.33+.77*scrubRng())*(.68+.50*protection);
        const span=1.12+.74*scrubRng();
        shrubs.add(scrubRng()<.54?0:1,px,pd,root.y-.07,ht,span,scrubRng(),root.side,root.sun);
        newStems++;
        const cx=toU(px)*occlusion.width,cz=toV(pd)*occlusion.height;
        const rx=Math.max(1.25,ht*span*sw*1.15),rz=Math.max(1.25,ht*span*sh*.92);
        for(let jz=Math.max(0,Math.floor(cz-rz));jz<Math.min(occlusion.height,cz+rz);jz++)
          for(let ix=Math.max(0,Math.floor(cx-rx));ix<Math.min(occlusion.width,cx+rx);ix++){
            const q=((jz+.5-cz)/rz)**2+((ix+.5-cx)/rx)**2;
            if(q<1){const k=jz*occlusion.width+ix;beltPigment[k]=Math.min(255,beltPigment[k]+180*(1-q));}
          }
      }
    }
    parent.userData.subalpineStems=newStems;parent.userData.ecotoneTrees=companions;
    const herbs=seededRandom(853911);
    for(let z=a.near+3;z<a.far-4;z+=4.15)for(let xx=a.xmin+3;xx<a.xmax-4;xx+=4.15){
      const x=xx+herbs()*4.15,d=z+herbs()*4.15;
      if(Math.abs(x)>2.4*d||d>435)continue;
      const g=groundAt(x,d);if(!g||g.y<.42||g.stone>.88||hidden(x,d,g.y+1.1))continue;
      const opening=stands.opening(x,d);
      const patch=Nature.noise(x*.062+d*.021,d*.078-11),drift=Nature.noise(x*.034-17,d*.032+9);
      const habitat=stands.at(x,d),clearing=(1-habitat.cover)*(.66+.34*habitat.meadow),open=Math.min(1,.20+1.24*clearing+.32*g.side);
      if(herbs()>(.26+.69*open)*(.37+.82*patch))continue;
      const flowering=habitat.cover<.46&&habitat.meadow>.16&&drift>.29&&herbs()<.12+.88*opening.bloom;
      const observed=growth.brush(x,d,opening.scrub);
      const shrubChance=(.23*opening.scrub+.77*observed)*(.66+.47*habitat.meadow);
      if(shrubChance>.16&&herbs()<Math.min(.78,.09+shrubChance*.89)){
        // Colonies follow the contour, with occasional stems on the downslope toe.
        const across=Math.atan2(g.nx,g.nz),cs=Math.cos(across),sn=Math.sin(across);
        const large=observed>.24&&herbs()<.44+.46*observed;
        const extent=1.05+3.32*opening.scrub,thicket=Math.round(2+5*observed+2*herbs());
        for(let j=0;j<thicket;j++){
          const angle=6.283*herbs(),rad=extent*Math.sqrt(herbs());
          const along=1.50*rad*Math.cos(angle),normal=.55*rad*Math.sin(angle);
          const px=x+along*cs-normal*sn,pd=d+along*sn+normal*cs,foot=groundAt(px,pd);
          if(!foot||foot.y<.46||foot.stone>.78||foot.ny<.53)continue;
          if(growth.brush(px,pd,observed)<.12)continue;
          const kind=large&&herbs()>.17?0:1;
          const h=(kind===0?.22+.38*herbs():.10+.15*herbs())*(.80+.34*opening.scrub);
          const width=(kind===0?1.13:1.30)+.42*herbs();
          shrubs.add(kind,px,pd,foot.y-.012,h,width,herbs(),foot.side,foot.sun);
          const r=h*width,shadow=h*(1.4+2.1*foot.side)*foot.sun;
          const u=toU(px+.5*shadow*castX)*occlusion.width,v=toV(pd+.5*shadow*castD)*occlusion.height;
          oc.setTransform(-castD*r*sw/25,castX*r*sh/25,castX*(r+shadow)*sw/36,castD*(r+shadow)*sh/36,u,v);
          oc.globalAlpha=.35+.34*foot.sun;oc.drawImage(footShade,-18,-18);oc.resetTransform();oc.globalAlpha=1;
        }
      }
      const species=flowering?(drift>.68?9:patch>.62?10:11):6+Math.floor(herbs()*3);
      const spread=1.1+2.35*patch,count=Math.round(4+11*open+13*patch);
      let planted=0;
      for(let k=0;k<count;k++){
        const angle=herbs()*6.283,rad=spread*Math.sqrt(herbs());
        const px=x+Math.cos(angle)*rad*1.48,pd=d+Math.sin(angle)*rad*.70;
        const root=groundAt(px,pd);if(!root||root.y<.20||root.stone>.9||root.ny<.49)continue;
        const id=flowering&&herbs()>.28?species:6+Math.floor(herbs()*3);
        const height=(id>=9?.15+.29*herbs():.115+.28*herbs())*(.80+.38*patch);
        planted++;
        plants.add(id,px,pd,root.y-.030,height,(id>=9?.54:.75)+.39*herbs(),herbs(),root.side,root.sun,-root.nx/Math.max(.32,root.ny),-root.nz/Math.max(.32,root.ny));
      }
      if(planted)meadowFootprint(x,d,spread,flowering,planted/count*(.47+.47*patch));
    }
    const densities=oc.getImageData(0,0,occlusion.width,occlusion.height);
    for(let i=0;i<meadowStamp.length/2;i++){
      densities.data[4*i+1]=255*(1-Math.exp(-meadowStamp[2*i]));
      densities.data[4*i+2]=255*(1-Math.exp(-meadowStamp[2*i+1]));
      densities.data[4*i+3]=140+Math.round(beltPigment[i]*115/255);
    }
    oc.putImageData(densities,0,0);
    const shadows=new T.CanvasTexture(occlusion);
    const ground=new T.ShaderMaterial({
      uniforms:{...await LakeDaylight.faces(),surface:{value:surface},soil:{value:soil},turfMap:{value:turf},duffMap:{value:litter},thinMap:{value:thin},reliefMap:{value:micro},shelves:{value:shelves},...stands.uniforms,cloverMap:{value:clover},...growth.uniforms,zones:{value:new T.DataTexture(hab,cols,rows,T.RGBAFormat)},treeShade:{value:shadows},sun:{value:sun},bankSun:{value:sun},...w.morning.uniforms},
      vertexShader:`attribute float solar,retainedSnow;uniform vec3 sun;varying float snowCover;varying vec2 landUV;varying vec3 localPoint,landN;varying float exposure,daylight;
        void main(){localPoint=position;landUV=uv;snowCover=retainedSnow;landN=normal;exposure=max(0.,dot(normal,sun));daylight=solar;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:LakeDaylight.glsl+LakeDaylight.oblique+shared+StandView.glsl+HillShrubs.coverGLSL+`varying vec2 landUV;varying vec3 landN;varying float snowCover;
        uniform sampler2D surface,soil,treeShade,turfMap,duffMap,thinMap,reliefMap,shelves,cloverMap,zones;
        float grainNoise(vec2 p){
          vec2 cell=floor(p),u=fract(p);u=u*u*(3.-2.*u);
          vec4 h=fract(sin(dot(cell,vec2(91.17,27.31))+vec4(0.,91.17,27.31,118.48))*17403.52);
          return mix(mix(h.x,h.y,u.x),mix(h.z,h.w,u.x),u.y);
        }
        void main(){
          if(localPoint.y<-.035)discard;
          vec3 macro=texture2D(surface,landUV).rgb;
          vec3 zone=texture2D(zones,vec2(landUV.x,1.-landUV.y)).rgb;
          vec3 p=localPoint;float d=-p.z;
          vec4 facet=surveyedFacet(p,normalize(landN),daylight);vec3 n=facet.xyz;

          vec4 groundCover=texture2D(treeShade,landUV);vec3 plantsAt=groundCover.rgb;
          float shade=1.-plantsAt.r;
          float spread=grainNoise(vec2(p.x*.12+d*.028,d*.13));
          float small=grainNoise(p.xz*.48+.18*p.y);
          vec2 plan=vec2(p.x+.19*d,d*.81+p.y*.70);
          // The maps have their own metre scale and aspect. Offsets change
          // gradually over the ground; no UV seam crosses a clearing.
          vec2 grassUV=plan/4.7+vec2(.33*spread,.14*small);
          vec2 duffUV=mat2(.89,.46,-.46,.89)*plan/3.5;
          vec2 dryUV=mat2(.79,-.61,.61,.79)*plan/5.6+.24*spread;
          vec2 stoneUV=vec2(p.x+.35*d,p.y+.48*d)/8.3;
          vec3 blades=texture2D(turfMap,grassUV).rgb;
          vec3 soilGrass=texture2D(thinMap,dryUV).rgb;
          vec3 litter=texture2D(duffMap,duffUV).rgb;
          vec3 scree=texture2D(soil,stoneUV).rgb;
          float turfN=texture2D(reliefMap,grassUV).r;
          float litterN=texture2D(reliefMap,duffUV).g;
          float dryN=texture2D(reliefMap,dryUV).b;
          vec2 foldUV=vec2(p.x+.26*d,.76*d+.55*p.y)/32.;
          vec3 outcrop=texture2D(shelves,foldUV+.075*vec2(spread,small)).rgb;
          float mineral=smoothstep(.014,.10,outcrop.r-.78*outcrop.g-.12*outcrop.b);
          vec2 coverUV=vec2((p.x+.21*d)/8.3,(p.y+.36*d)/4.1);
          vec3 grassy=grassBlades(coverUV+.13*vec2(spread,small));
          float dry=smoothstep(.36,.85,.35*spread+.23*small+.35*exposure+.42*zone.g+.14*zone.b);
          float grove=clamp(.70*zone.r+.43*shade-.14*exposure,0.,1.);
          float duff=smoothstep(.48,.93,grove+.16*(small-.5));
          float stone=smoothstep(.29,.86,zone.g+.22*(small-.46)+.28*(1.-n.y));
          vec3 green=blades*vec3(.97,1.05,.83)+vec3(.028,.043,.021);
          vec3 straw=soilGrass*vec3(1.03,1.035,.88)+vec3(.036,.045,.019);
          vec3 cover=mix(green,straw,dry);
          cover=mix(cover,litter*vec3(.85,.84,.71)+vec3(.020,.037,.018),duff);
          vec3 stems=grassy*mix(vec3(.91,1.06,.90),vec3(1.16,1.04,.80),dry);
          float fringe=clamp(.78-.64*duff-.38*stone+.20*(spread-.5),.15,.83);
          cover=mix(cover,stems,fringe);
          // Surveyed leaves and seed heads form the continuous low sward below
          // the taller specimens. Geographic patches cross mesh boundaries.
          vec3 bloom=texture2D(cloverMap,vec2(p.x*.117+d*.023,d*.142+p.y*.087)+.17*vec2(small,spread)).rgb*vec3(1.18,1.045,.81);
          vec3 wildGrass=texture2D(grassSurvey,vec2(.176*p.x-.041*d,.137*d+.122*p.y)+.11*spread).rgb;
          float glade=smoothstep(.25,.73,spread*.43+.25*small+.24*zone.b+.36*(1.-zone.r));
          vec3 survey=mix(wildGrass*vec3(1.15,1.025,.83),bloom,glade);
          cover=mix(cover,survey,clamp(.76-.53*duff-.29*stone,.22,.79));
          float shelfMask=min(.92,mineral*(.18+.75*stone+.28*dry+.16*(1.-n.y))*(1.-.68*duff));
          vec3 slab=outcrop*vec3(.81,.87,.94)+vec3(.076,.092,.088);
          cover=mix(cover,mix(slab,scree*vec3(.91,.94,.94),.21),shelfMask);
          cover=mix(cover,scree,stone*.28);
          float relief=mix(mix(turfN,dryN,dry),litterN,duff)-.47;
          float coarseLuma=dot(macro,vec3(.24,.62,.14));
          cover*=.76+.55*coarseLuma+.22*spread+.63*relief;
          float cloud=lightAt(p);
          vec3 base=basinAlbedo(macro,n,p.y/.128);
          // Retain the measured colour of each forested spur and talus fan.
          // The micro-material takes over inside the planted domain and fades
          // to the same survey albedo used on the adjoining mountain mesh.
          vec2 groundEdge=min(landUV,1.-landUV)*vec2(1152.,480.);
          float interior=smoothstep(0.,26.,min(groundEdge.x,groundEdge.y));
          vec4 face=registeredFace(p,n);
          float faceL=dot(face.rgb,vec3(.26,.61,.13));
          vec3 corrected=mix(face.rgb,vec3(faceL)*mix(vec3(1.00,.995,1.01),vec3(.85,.99,.89),zone.r),.33);
          base=mix(base,corrected,.94*face.a);
          float steep=smoothstep(.27,.84,1.-n.y);
          float microWeight=(.50-.19*zone.r)*interior*(1.-.82*steep)*(1.-.66*face.a);
          microWeight*=1.-.87*smoothstep(85.,165.,p.y);
          vec3 pigment=mix(base,cover,microWeight);
          vec4 stand=standAt(p);
          float meadow=smoothstep(.07,.66,stand.a)*(1.-smoothstep(.20,.66,stand.r))*(1.-.84*stone);
          float unresolved=1.-smoothstep(.8,4.,crownPixels(p,.18));
          vec3 fieldColour=meadowMass(p,stand,macro,plantsAt.b,dry);
          // Flower area is integrated over the actual colonies that supplied
          // the blossom instances. A distant opening reads as a broad sward.
          float groupWeight=meadow*(.72+.28*plantsAt.g)*(.34+.66*unresolved)*interior;
          pigment=mix(pigment,fieldColour,clamp(groupWeight,0.,.90));
          vec4 growth=slopeCoverAt(p);
          // Reconstruct low vegetation on the measured patches and their edges.
          // Spectral greenness and relative texture retain gaps between colonies;
          // grass blades and litter supply relief inside one aerial sample.
          float bank=growth.a*interior*smoothstep(.6,3.2,p.y)*(1.-smoothstep(96.,150.,p.y));
          float growing=bank*growth.r*(1.-smoothstep(.55,.90,stone))*(1.-.72*stand.r);
          vec3 leafbed=mix(vec3(.217,.294,.166),vec3(.351,.371,.213),dry*.72+.18*zone.b);
          float grain=dot(grassy,vec3(.26,.62,.12))-.36;
          vec3 understory=mix(leafbed,vec3(.115,.196,.135),smoothstep(.12,.91,growth.g));
          understory*=clamp(.82+.42*growth.b+.68*grain+.28*(small-.5),.44,1.28);
          pigment=mix(pigment,understory,.79*growing);
          float brushCover=clamp((groundCover.a*255.-140.)/115.,0.,1.);
          vec3 alpineShrub=mix(vec3(.109,.187,.128),vec3(.277,.342,.194),clamp(.56*growth.b+.42*small,0.,1.));
          pigment=mix(pigment,alpineShrub,brushCover*interior*(.40+.39*unresolved));
          pigment=standGround(pigment,macro,p,stand,zone.b);
          float flecks=(growth.b-.49)*(.65+.27*growth.g);
          pigment*=1.+bank*(.20+.72*growth.r)*flecks;

          pigment=weatheredFace(pigment,p,n,steep*(1.-zone.r));
          float rock=bedrockFraction(macro,n,p.y,max(stand.r,growing*.75),snowCover);
          pigment=geologicWall(pigment,p,facet.xyz,n,rock);
          // Short vegetation shadows follow the same low sun as the mountain.
          // Offsets are in ground coordinates so the mirror preserves their direction.
          vec3 toward=p+vec3(bankSun.x,0.,bankSun.z)*.54;
          vec4 neighbour=slopeCoverAt(toward);
          float shelter=bank*growth.r*max(0.,neighbour.g-growth.g);
          float side=growing*(growth.g-neighbour.g);
          float terrainFace=max(0.,dot(n,bankSun));
          vec3 shaded=pigment*basinLight(clamp(terrainFace+.17*side,0.,1.),facet.w*(1.-.68*shelter),cloud)*basinSkyView(n)*(1.-shade*(.23+.28*daylight));
          float wet=1.-smoothstep(-.02,1.15,p.y);
          shaded=mix(shaded,shaded*vec3(.71,.78,.81)+.025*scree,wet*.82);
          gl_FragColor=vec4(pow(inAir(stoneHighlights(shaded,rock)),vec3(2.2)),1.);
          #include <colorspace_fragment>
        }`
    });
    const zones=ground.uniforms.zones.value;
    zones.magFilter=T.LinearFilter;zones.minFilter=T.LinearFilter;zones.needsUpdate=true;
    const terrain=new T.Mesh(geom,ground);terrain.name='林岬坡面与沟谷';parent.add(terrain);
    const mask=AlpineRock.samples(snow);
    const pack=Float32Array.from(heights,(_,i)=>mask[4*i]/255);
    geom.setAttribute('retainedSnow',new T.BufferAttribute(pack,1));
    RidgeLod.attach(terrain,geom.index,pack,await AlpineRock.snowMaterial(w),false,a.xmin,a.near,cols-1,rows-1,a.step);
    await AlpineRock.mount(w,parent,a.outcrops,groundAt);
    StandView.canopy(w,parent,a,stands,groundAt,surface);
    plants.put(parent);
    await LakeSpur.mount(w,nearFrame,a,heights,solar,cols,rows,surface,stands);shrubs.put(parent);
    return parent;
  }
  let cachedView;
  function projection(){
    if(!cachedView)cachedView=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='实景/林岬投影.js';
      script.onload=()=>resolve(WangyuanAssets.bankProjection);
      script.onerror=()=>{cachedView=null;reject(Error('无法载入林岬投影'));};
      document.head.append(script);
    });
    return cachedView;
  }
  return {mount,projection};
})();
