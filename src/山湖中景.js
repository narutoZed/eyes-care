// A secondary wooded spur frames the lake from the left. Its relief and
// orthophoto coordinates are sampled together from the surveyed bank; the
// taper and placement are composed for this view. All distances are lake-local.
const LakeSpur=(()=>{
  const {T}=World;
  const west=-495,east=-12,front=104,back=363;
  const setback=138,fov=52,canvasFocal=790*Math.tan(47*Math.PI/360)/Math.tan(fov*Math.PI/360);
  function smooth(a,b,x){const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);}
  function terrain(a,grid,solar,cols,rows,x,d){
    const inward=Math.max(0,east-x);
    const axis=205+.036*inward+9*Math.sin(inward*.021+.3)+3.7*Math.sin(inward*.062);
    const half=23+59*(1-Math.exp(-inward/89));
    const lateral=(d-axis)/half;
    const srcX=-112+(d-axis)*.85+9*Math.sin(inward*.024);
    const srcD=Math.min(552,246+inward*.91+6*Math.sin(inward*.069));
    const u=(srcX-a.xmin)/(a.xmax-a.xmin),v=(srcD-a.near)/(a.far-a.near);
    const fx=u*(cols-1),fz=v*(rows-1),i=Math.floor(fx),j=Math.floor(fz),k=i+j*cols;
    const dx=fx-i,dz=fz-j;
    const read=values=>(1-dz)*(values[k]*(1-dx)+values[k+1]*dx)+dz*(values[k+cols]*(1-dx)+values[k+cols+1]*dx);
    const original=read(grid);
    const taper=1-smooth(.13,1.03,Math.abs(lateral+.055*Math.sin(.071*inward)));
    const crest=Math.max(0,original)*.52+2.9+.019*inward;
    const h=-2.15+smooth(0,26,inward)*taper*(crest+1.9);
    return {x,d,h,u,v,solar:read(solar),lateral,srcX,srcD};
  }
  async function mount(w,parent,a,heights,solar,cols,rows,surface,field){
    const group=new T.Group();group.name='中景 · 林岬';parent.add(group);
    const ground=(x,d)=>terrain(a,heights,solar,cols,rows,x,d);
    const step=2,gridX=Math.ceil((east-west)/step)+1,gridZ=Math.ceil((back-front)/step)+1;
    const positions=[],uv=[],light=[],cover=[],indices=[],tint=[];
    const shadeCanvas=Nature.layer(768,384),shade=shadeCanvas.getContext('2d');
    shade.fillStyle='white';shade.fillRect(0,0,shadeCanvas.width,shadeCanvas.height);
    const shadeMap=new T.CanvasTexture(shadeCanvas);
    const crownMap=(p)=>{
      const f=field.at(p.srcX,p.srcD);
      // Group the stands along the ridgeline; leave rock on the steep nose and a
      // sinuous grass opening along the concave inner flank.
      const pocket=Nature.noise(p.x*.049+7,p.d*.047);
      const basin=Nature.noise(p.x*.014+14,p.d*.017);
      const inner=p.lateral+.43-.16*Math.sin(p.x*.037+.8);
      const glade=Math.exp(-Math.pow(inner/.26,2))*(.37+.63*basin);
      return Math.max(0,Math.min(1,.48+.31*f.cover+.37*pocket+.14*basin-.62*glade))*
        smooth(.32,4.8,p.h);
    };
    for(let j=0;j<gridZ;j++)for(let i=0;i<gridX;i++){
      const x=west+i*(east-west)/(gridX-1),d=front+j*(back-front)/(gridZ-1),p=ground(x,d);
      positions.push(x,p.h,-d);uv.push(p.u,1-p.v);light.push(p.solar);cover.push(crownMap(p));
      tint.push(Nature.noise(x*.058,d*.061));
      if(i&&j){const k=j*gridX+i;indices.push(k-gridX-1,k-gridX,k-1,k-gridX,k,k-1);}
    }
    const g=new T.BufferGeometry();
    for(const [name,val,size] of [['position',positions,3],['uv',uv,2],['solar',light,1],['wood',cover,1],['opening',tint,1]])
      g.setAttribute(name,new T.Float32BufferAttribute(val,size));
    g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();
    const material=new T.ShaderMaterial({uniforms:{survey:{value:surface},contactMap:{value:shadeMap},...field.uniforms,...w.morning.uniforms},
      vertexShader:`attribute float solar,wood,opening;varying vec3 P,N;varying vec2 st;varying vec3 habitat;
        void main(){P=position;N=normal;st=uv;habitat=vec3(wood,opening,solar);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(P,1.);}`,
      fragmentShader:LakeDaylight.glsl+LakeDaylight.basin+StandView.glsl+`uniform sampler2D survey,contactMap;
        varying vec3 P,N,habitat;varying vec2 st;
        void main(){if(P.y<-.025)discard;
          vec3 raw=texture2D(survey,st).rgb,n=normalize(N);
          float edge=smoothstep(.22,.77,habitat.x),leaf=standSample(standTiles[0],vec2(P.x/24.,(P.y-.30*P.z)/14.)).r;
          float warmth=.22+.46*habitat.y;
          vec3 foliage=crownMass(raw,vec4(habitat.x,.42,.50+.22*(habitat.y-.5),0.),warmth,P);
          vec3 meadow=standSample(standTiles[2],vec2((P.x+.23*P.z)/7.7,(P.y-.38*P.z)/4.6));
          vec3 grass=mix(vec3(.238,.294,.166),vec3(.513,.447,.271),habitat.y)*(.64+.69*meadow.r);
          foliage*=.88+.29*leaf;
          vec3 bank=mix(grass,foliage,edge);
          vec2 groundUV=vec2((P.x+495.)/483.,1.-(-P.z-104.)/259.);
          bank*=.62+.38*texture2D(contactMap,groundUV).r;
          float wet=1.-smoothstep(.05,1.20,P.y);
          bank=mix(bank,mix(vec3(.18,.185,.153),raw,.40),wet*.90);
          vec3 lit=bank*basinLight(max(0.,dot(n,lakeSun)),habitat.z,lightAt(P))*(.88+.11*n.y);
          gl_FragColor=vec4(pow(max(vec3(.001),basinAir(lit,P,lakeSun)),vec3(2.2)),1.);
          #include <colorspace_fragment>
        }`});
    const earth=new T.Mesh(g,material);earth.name='中景 · 林岬坡脚';group.add(earth);
    const trees=await BankBotany.create(w,true),rng=seededRandom(910317),sun=w.morning.uniforms.lakeSun.value;
    const cell=2.04,herbs=seededRandom(911633);
    const pixelX=shadeCanvas.width/(east-west),pixelD=shadeCanvas.height/(back-front);
    for(let d=front+2;d<back-2;d+=cell)for(let x=west+2;x<east-2;x+=cell){
      const px=x+rng()*cell,pd=d+rng()*cell;
      if(Math.abs(px)>pd*1.75)continue;
      const p=ground(px,pd);if(p.h<.38)continue;
      const c=crownMap(p);
      if(c>.11&&c<.66&&herbs()<.33){
        const clump=herbs()<.25?10:7;
        for(let j=0;j<3;j++){
          const q=ground(px+.96*(herbs()-.5),pd+.84*(herbs()-.5));
          if(q.h>.35)trees.add(clump,q.x,q.d,q.h-.023,.20+.21*herbs(),.89+.51*herbs(),herbs(),.30,q.solar);
        }
      }
      if(rng()>.035+.88*c*c)continue;
      const dx=(ground(px+1,pd).h-ground(px-1,pd).h)*.5;
      const dz=(ground(px,pd+1).h-ground(px,pd-1).h)*.5,up=1/Math.hypot(1,dx,dz);
      if(up<.53)continue;
      const face=Math.max(0,(-dx*sun.x+sun.y+dz*sun.z)*up);
      const stand=field.at(p.srcX,p.srcD),age=rng(),family=Nature.noise(px*.046+80,pd*.052);
      const leaf=rng()<.036+.36*smooth(.43,.82,family)*(1-.70*smooth(8,31,p.h));
      const kind=leaf?(family>.64?5:4):family<.34?1:family>.71?2:rng()<.58?0:3;
      const h=(1.1+2.55*age+.35*Math.min(2.8,stand.h))*(.68+.32*c)*(.73+.27*smooth(.4,4.,p.h));
      const span=.78+.42*rng();
      shade.save();shade.translate((px-west)*pixelX,(pd-front)*pixelD);
      shade.rotate(Math.atan2(sun.z,-sun.x));shade.fillStyle='rgba(0,0,0,.41)';shade.beginPath();
      shade.ellipse(h*.64,0,h*1.50,h*.39,0,0,Math.PI*2);shade.fill();shade.restore();
      trees.add(kind,px,pd,p.h-.048,h,span,rng(),face,p.solar,0,0,p.h-.048);
    }
    shadeMap.needsUpdate=true;trees.put(group);
    return group;
  }
  async function water(image){
    const a=WangyuanAssets.woodBank,dem=await World.img(a.dem);
    const c=Nature.layer(dem.width,dem.height).getContext('2d',{willReadFrequently:true});c.drawImage(dem,0,0);
    const raw=c.getImageData(0,0,dem.width,dem.height).data;
    const heights=new Float32Array(dem.width*dem.height),sun=new Float32Array(heights.length);
    for(let k=0;k<heights.length;k++)heights[k]=a.elevationOffset+(raw[4*k]*256+raw[4*k+1])*a.elevationUnit;
    const W=image.width,H=image.height,canvas=Nature.layer(W,H),ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0);const src=ctx.getImageData(0,0,W,H).data,out=ctx.createImageData(W,H);
    const distance=new Float32Array(W*H),land=new Float32Array(W*H);
    const step=1344/(W-1);
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){
      const x=-672+i*step,d=j*step,k=j*W+i,old=(d-setback)/step;
      const row=Math.max(0,Math.min(H-1,Math.round(old))),o=4*(row*W+i);
      const h=x>=west&&x<=east&&d>=front&&d<=back?terrain(a,heights,sun,dem.width,dem.height,x,d).h:-2;
      land[k]=h;
      const oldDistance=src[o]*120/255;
      distance[k]=h>0?0:old<0?Math.hypot(oldDistance,old*step):oldDistance;
      out.data[k*4+1]=src[o+1];out.data[k*4+3]=255;
    }
    // Recompute the sheltered-water distance using both shores on the same
    // chart. Two chamfer passes keep the base of the new point in calm water.
    for(const dir of [1,-1]){
      for(let z=0;z<H;z++)for(let x=0;x<W;x++){
        const j=dir===1?z:H-1-z,i=dir===1?x:W-1-x,k=j*W+i;
        if(x)distance[k]=Math.min(distance[k],step+distance[k-dir]);
        if(z)distance[k]=Math.min(distance[k],step+distance[k-dir*W]);
        if(x&&z)distance[k]=Math.min(distance[k],1.4142*step+distance[k-dir*(W+1)]);
        if(x<W-1&&z)distance[k]=Math.min(distance[k],1.4142*step+distance[k-dir*(W-1)]);
      }
    }
    const bearing=a.light.bearing*Math.PI/180,tangent=Math.tan(a.light.altitude*Math.PI/180);
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){
      const k=j*W+i;out.data[4*k]=Math.min(255,Math.round(distance[k]*255/120));
      if(distance[k]>180||land[k]>0)continue;
      let horizon=-1;
      for(let q=1;q<=54;q+=2){
        const u=Math.round(i+q*Math.sin(bearing)),v=Math.round(j+q*Math.cos(bearing));
        if(u<0||u>=W||v<0||v>=H)break;
        horizon=Math.max(horizon,land[u+W*v]/(q*step));
      }
      out.data[4*k+1]*=1-smooth(tangent-.04,tangent+.04,horizon);
    }
    ctx.putImageData(out,0,0);return canvas;
  }
  return {mount,water,setback,fov,canvasFocal};
})();
