// A low, asymmetric wooded point separates foreground water from the far slopes.
// Its irregular shoreline intersects the same animated water used by the reflected camera.
const LakePoint = (() => {
  const {T,v,texture} = World;
  function position(u,lateral) {
    const width=7.8*Math.pow(u,.64)+.16;
    const spine=-92+u*21+2.1*Math.sin(u*5.5);
    const wavy=1+.15*Math.sin(7.2*u+.9*lateral)+.058*Math.sin(48*u+1.4*lateral);
    const x=17+74*u, z=spine+lateral*width*wavy, s=1-lateral*lateral;
    const rise=(.82+2.6*u)*Math.pow(Math.max(0,s),1.05)*Math.sin(Math.min(1,u*3.5)*Math.PI/2);
    const bumps=(Nature.field(x*.13,z*.26)-.50)*1.1+Math.sin(u*37)*.21;
    return v(x,-.24+rise+bumps*Math.max(0,s)*Math.min(1,u*10),z);
  }
  function islandSites(rng){
    const sites=[[.14,.05,0,4.45],[.180,-.16,1,2.9],[.27,-.45,2,3.4],[.32,.08,3,4.15]];
    for(let i=0;i<103;i++){
      const u=.29+rng()*.71;
      sites.push([u,rng()*1.30-.76,Math.floor(rng()*6),(1.1+rng()*4.4)*(.75+.34*u)]);
    }
    return sites;
  }
  function isletHerbs(add){
    const bankRng=seededRandom(8572);
    for(let j=0;j<145;j++){
      const u=.17+.80*bankRng(),l=(bankRng()-.5)*1.76;
      const root=position(u,l);
      if(root.y<.02||root.y>2.8)continue;
      const opening=Nature.noise(u*21,l*2);
      for(let k=0;k<4+7*opening;k++){
        const pos=position(u+.014*(bankRng()-.5),l+.10*(bankRng()-.5));
        if(pos.y<.015)continue;
        const id=opening>.64&&bankRng()<.36?9+Math.floor(3*bankRng()):6+Math.floor(3*bankRng());
        const height=.12+.19*bankRng();
        add(id,pos,height,.73+.31*bankRng(),bankRng(),.42+.28*opening);
      }
    }
  }
  async function build(w) {
    const frame=new T.Group(),view=w.camera.getWorldDirection(new T.Vector3());
    frame.rotation.y=Math.atan2(-view.x,-view.z);w.scene.add(frame);
    const rng=seededRandom(79717);
    const [grove,soil,grass]=await Promise.all([
      BankBotany.create(w),
      Promise.all(WangyuanAssets.pointSurface.map(source=>texture(source,true,true))),
      World.model('grass_medium_01')
    ]);
    const sites=islandSites(rng);
    const roots=sites.map(([u,l,kind,h])=>({p:position(u,l),h}));
    const verts=[],uv=[],indices=[],colour=[],rows=32,cols=200;
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=i/cols,l=j/rows*2-1,p=position(u,l),grain=Nature.field(p.x*.60,p.z*.51);
      verts.push(...p.toArray());uv.push(p.x*.22,p.z*.22);
      let shade=1;
      for(const tree of roots){
        const dx=p.x-tree.p.x-.13*tree.h,dz=p.z-tree.p.z-.10*tree.h;
        const dist=(dx*dx+1.7*dz*dz)/(tree.h*tree.h);
        if(dist<.16) shade=Math.min(shade,.63+.37*dist/.16);
      }
      const luma=(.90+.24*grain)*shade;
      colour.push(luma*1.12,luma*1.09,luma*.92);
      if(j&&i){const n=j*(cols+1)+i;indices.push(n-cols-2,n-1,n,n-cols-2,n,n-cols-1);}
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('color',new T.Float32BufferAttribute(colour,3));g.setIndex(indices);g.computeVertexNormals();
    const earth=new T.MeshBasicMaterial({map:soil[0],vertexColors:true,side:T.DoubleSide});
    earth.onBeforeCompile=s=>{
      const bed=w.scene.getObjectByName('晨雾湖水').material.uniforms;
      Object.assign(s.uniforms,w.morning.uniforms,{fineShore:{value:soil[1]},bankGravel:bed.bedColour,bankRelief:bed.bedRelief});
      s.vertexShader='varying vec3 bankWorld,bankNormal;varying float bankHeight;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbankHeight=position.y;bankWorld=(modelMatrix*vec4(position,1.)).xyz;bankNormal=normalize(mat3(modelMatrix)*normal);');
      s.fragmentShader=LakeDaylight.glsl+'varying vec3 bankWorld,bankNormal;uniform sampler2D fineShore,bankGravel,bankRelief;varying float bankHeight;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec3 sand=texture2D(fineShore,vMapUv*1.76).rgb;
        float cut=.085*sin(vMapUv.x*4.8+.9*sin(vMapUv.y*8.))+.060*sin(vMapUv.y*11.7);
        float edge=1.-smoothstep(.12,.56,bankHeight+cut);
        float groundLuma=dot(diffuseColor.rgb,vec3(.23,.66,.11));
        vec3 turf=mix(vec3(groundLuma),diffuseColor.rgb,.45)*vec3(.79,.95,.86);
        vec3 local=worldToLake*bankWorld;
        vec2 st=mat2(.948,-.318,.318,.948)*vec2(local.x,-local.z)/1.67;
        vec3 gravel=texture2D(bankGravel,st).rgb,rockData=texture2D(bankRelief,st).rgb;
        float embedded=smoothstep(.22,.69,rockData.b+cut*.53);
        float contact=mix(.67,1.04,rockData.b);
        vec3 beach=mix(sand*vec3(.94,.94,.87),gravel*vec3(1.03,1.,.93)*contact,.38+.55*embedded);
        diffuseColor.rgb=mix(turf,beach,edge);
        float dry=smoothstep(.014,.137,bankHeight+cut*.23);
        vec3 n=worldToLake*normalize(bankNormal);
        float grazing=max(0.,dot(n,lakeSun));
        float sunlit=lightAt(worldToLake*bankWorld);
        diffuseColor.rgb*=mix(vec3(.43,.49,.48),vec3(1.),dry)*morningLight(sunlit)*(.79+.62*grazing);`);
    };
    const land=new T.Mesh(g,earth);frame.add(land);
    const temp=new T.Object3D(),prototypes=w.scene.getObjectByName('近岸实测石组').children.filter(o=>o.name==='湖岸岩样');
    // Vary the bedding angle and bury the bases of actual scanned specimens.
    // Small gravel collects between outcrops and on the exposed tip of the point.
    const scatter=seededRandom(7629);
    prototypes.forEach((prototype,k)=>{
      const count=[129,104,114][k],rocks=new T.InstancedMesh(prototype.geometry,prototype.material,count);
      for(let i=0;i<count;i++){
        const u=.009+.975*scatter(),l=(scatter()>.44?1:-1)* (.62+.40*scatter());
        const anchor=position(u,l),size=.023+.29*Math.pow(scatter(),2.3);
        temp.position.copy(anchor);temp.position.y-=size*(.20+.22*scatter());
        temp.scale.set(size*(.91+.68*scatter()),size*(.64+.32*scatter()),size*(.71+.51*scatter()));
        temp.rotation.set((scatter()-.5)*.56,scatter()*Math.PI*2,(scatter()-.5)*.45);temp.updateMatrix();rocks.setMatrixAt(i,temp.matrix);
        const tint=.79+.26*scatter();rocks.setColorAt(i,new T.Color(tint*1.03,tint,tint*.91));
      }
      rocks.castShadow=true;rocks.receiveShadow=true;frame.add(rocks);
    });
    // The islet and the opposite shore share depth-layered crowns, the same
    // foliage coverage filter and the same incident light. The four landmark
    // trunks keep their original roots beside the woodland animals.
    const bankSun=w.morning.uniforms.lakeSun.value;
    for(const [u,l,kind,h] of sites){
      const p=position(u,l);
      const crown=kind<2?kind+4:kind===2?2:kind===3?0:kind===4?3:1;
      const aspect=.48+.36*Math.max(0.,bankSun.y-.32*l*bankSun.x);
      grove.add(crown,p.x,-p.z,p.y-.065,h,(kind<2?1.06:.90)*(.87+.24*rng()),rng(),aspect,.64);
    }
    // Low wet-bank colonies give the shore a grassy silhouette at overview
    // scale. Their taller stems grade into the alder grove inland.
    isletHerbs((id,pos,h,span,seed,side)=>grove.add(id,pos.x,-pos.z,pos.y-.016,h,span,seed,side,.7));
    grove.put(frame);
    const boulder=prototypes[1];
    if(boulder){
      const placements=[];
      for(let i=0;i<76;i++){
        const u=.015+rng()*.91,l=(i%3?-1:1)*(.64+rng()*.37),p=position(u,l);
        placements.push([p.x,p.y-.11,p.z,.18+rng()*.53,rng()*6.28]);
      }
      frame.add(World.instances(w,boulder,placements));
    }
    await LakeReeds.bank(w,frame,position);
    LakeWildlife.woodland(w,frame,position,grass);
    // Sun and its water glints share an angular position on the photographed sky.
    const sun=w.morning.worldSun;
    w.sun.color.set(0xffdfb4);
    const hemi=w.scene.children.find(o=>o.isHemisphereLight);
    if(hemi){hemi.color.set(0xd7e5f0);hemi.groundColor.set(0x81816a);hemi.intensity=.98;}
    // Restrict the shadow map to the occupied clearing. The receiver follows the
    // existing bank triangles, so a hoof, an airborne hare and their reflections
    // share the same ground and light direction.
    const focus=frame.localToWorld(position(.247,.47));
    w.sun.position.copy(focus).addScaledVector(sun,39);
    w.sun.target.position.copy(focus);w.scene.add(w.sun.target);
    w.sun.castShadow=true;
    const shadow=w.sun.shadow,cam=shadow.camera;
    cam.left=cam.bottom=-8.5;cam.right=cam.top=8.5;cam.near=.5;cam.far=62;cam.updateProjectionMatrix();
    shadow.mapSize.set(1024,1024);shadow.normalBias=.006;shadow.bias=-.00018;shadow.autoUpdate=false;
    const shade=new T.ShadowMaterial({color:0x35392d,opacity:.26,transparent:true,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
    const receiver=new T.Mesh(land.geometry,shade);receiver.receiveShadow=true;receiver.renderOrder=1;frame.add(receiver);
    for(const name of ['林缘母鹿','林间野兔','林间松鸦','枝头山雀']){
      frame.getObjectByName(name)?.traverse(o=>{if(o.isMesh)o.castShadow=true;});
    }
    let lastShadow=-1;
    w.tick.push(t=>{const frameNumber=Math.floor(t*20);if(frameNumber!==lastShadow){shadow.needsUpdate=true;lastShadow=frameNumber;}});
    const water=w.scene.children.find(o=>o.isWater);
    water.material.uniforms.sunDirection.value.copy(sun);
  }
  function canvasLight(c,t) {
    c.save();
    const beam=LakeDaylight.sunlight(t);c.globalAlpha=.62+.38*beam;
    c.globalCompositeOperation='soft-light';
    const light=c.createLinearGradient(120,184,1042,476);
    light.addColorStop(0,'rgba(254,197,135,.53)');
    light.addColorStop(.46,'rgba(231,211,172,.28)');
    light.addColorStop(1,'rgba(95,153,171,.34)');
    c.fillStyle=light;c.fillRect(0,0,1200,675);
    c.globalCompositeOperation='screen';
    glow(c,286,297,144,85,'rgba(255,210,145,.17)','rgba(247,211,159,0)');
    glow(c,296,519,98,98,'rgba(255,204,139,.12)','rgba(254,205,139,0)');
    c.restore();
  }
  function outline(){
    const top=new Float32Array(1200).fill(Infinity),bottom=new Float32Array(1200).fill(-Infinity);
    for(let row=0;row<=30;row++){
      let last;
      for(let i=0;i<=160;i++){
        const p=position(i/160,row/15-1);
        const x=600+LakeSpur.canvasFocal*p.x/(-p.z),y=403-LakeSpur.canvasFocal*(Math.max(0,p.y)-1.68)/(-p.z);
        if(last&&(p.y>0||last.h>0)){
          for(let col=Math.max(0,Math.ceil(last.x));col<=Math.min(1199,Math.floor(x));col++){
            const value=last.y+(y-last.y)*(col-last.x)/Math.max(.001,x-last.x);
            top[col]=Math.min(top[col],value);bottom[col]=Math.max(bottom[col],value);
          }
        }
        last={x,y,h:p.y};
      }
    }
    const path=new Path2D();let start=top.findIndex(Number.isFinite);if(start<0)return path;
    path.moveTo(start,top[start]);
    for(let i=start+1;i<1200;i++)if(Number.isFinite(top[i]))path.lineTo(i,top[i]);
    for(let i=1199;i>=start;i--)if(Number.isFinite(bottom[i]))path.lineTo(i,bottom[i]);
    path.closePath();return path;
  }
  function canvasGrove(c,image){
    const sites=islandSites(seededRandom(79717)).map(([u,l,k,h])=>({
      p:position(u,l),id:k<2?k+4:k===2?2:k===3?0:k===4?3:1,h,span:k<2?1.06:.90}));
    isletHerbs((id,p,h,span)=>sites.push({id,p,h,span}));
    sites.sort((a,b)=>a.p.z-b.p.z);
    for(const {p,id,h,span} of sites){
      const d=-p.z,x=600+LakeSpur.canvasFocal*p.x/d,y=403-LakeSpur.canvasFocal*(p.y-1.68)/d,height=h*LakeSpur.canvasFocal/d;
      const width=height*WangyuanAssets.bankPlants.forms[id].width*span;
      for(let layer=0;layer<3;layer++)
        c.drawImage(image,(id%6)*288+2,(Math.floor(id/6)*3+layer)*288+2,284,284,x-width/2,y-height,width,height);
    }
  }
  return {build,position,canvasLight,canvasGrove,outline};
})();
