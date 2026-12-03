// Lake-only wildlife. Model lengths are in metres. Birds and mammals face local +X.
const LakeWildlife = (() => {
  const {T,v}=World;
  const pi=Math.PI, tau=pi*2;
  const clamp=x=>Math.max(0,Math.min(1,x));
  const smooth=x=>{const t=clamp(x);return t*t*(3-2*t);};
  const ease=(from,to,t)=>smooth((t-from)/(to-from));
  const mix=(a,b,u)=>a+(b-a)*u;
  const palette=new Map();
  function color(hex) {
    if (!palette.has(hex)) palette.set(hex,new T.Color(hex));
    return palette.get(hex);
  }
  const hide=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.92,metalness:0});
  const plumage=hide.clone();
  plumage.onBeforeCompile=s=>{
    s.vertexShader='attribute vec3 featherUV;varying vec3 vane;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvane=featherUV;');
    s.fragmentShader='varying vec3 vane;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float edge=abs(vane.y*2.-1.);
      float track=34.*vane.x-4.1*edge-2.2*edge*edge;
      float barbs=sin(6.283185*track)*(1.-smoothstep(.14,.52,fwidth(track)));
      float rachis=exp(-edge*39.)*sin(3.14159*vane.x);
      diffuseColor.rgb*=1.+vane.z*(.064*barbs+.10*rachis-.042*edge);`);
  };
  function joint(parent,name,x=0,y=0,z=0) {
    const part=new T.Group();part.name=name;part.position.set(x,y,z);parent.add(part);return part;
  }

  // A rigid anatomical section shares one geometry. Joints alone need a separate mesh.
  class Surface {
    constructor(){this.xyz=[];this.rgb=[];this.index=[];}
    grid(rows,cols,sample,top,under=top,feather=false) {
      const first=this.xyz.length/3,light=color(top),belly=color(under);
      if(feather&&!this.vanes)this.vanes=new Array(first*3).fill(0);
      for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
        const [x,y,z,shade=0,value=1]=sample(i/rows,j/cols);
        this.xyz.push(x,y,z);
        this.rgb.push(mix(light.r,belly.r,shade)*value,mix(light.g,belly.g,shade)*value,mix(light.b,belly.b,shade)*value);
        if(this.vanes)this.vanes.push(i/rows,j/cols,feather?1:0);
        if(i&&j){
          const d=first+i*(cols+1)+j,a=d-cols-2,b=a+1,c=d-1;
          this.index.push(a,b,c,b,d,c);
        }
      }
    }
    // Cross-sections along the length: x, centre height, centre depth, vertical and lateral radii.
    loft(rings,top,under=top,sides=16) {
      this.grid(rings.length-1,sides,(u,s)=>{
        const [x,y,z,ry,rz]=rings[Math.round(u*(rings.length-1))],a=s*tau,dy=Math.cos(a),dz=Math.sin(a);
        return [x,y+ry*dy,z+rz*dz,smooth((.22-dy)/1.08),1+.028*Math.cos(3*a+u*7)];
      },top,under);
    }
    oval(x,y,z,rx,ry,rz,top,under=top,sides=12) {
      const rings=[];
      for(let i=0;i<=8;i++){
        const a=pi*i/8,r=Math.max(.012,Math.sin(a));
        rings.push([x-Math.cos(a)*rx,y,z,ry*r,rz*r]);
      }
      this.loft(rings,top,under,sides);
    }
    // Cross-sections normal to a curved spine, including tapered toes, nibs and ear cartilage.
    tube(points,top,under=top,sides=9) {
      const sections=points.map(([x,y,z,r,depth=r],i)=>{
        const p=points[Math.max(0,i-1)],n=points[Math.min(points.length-1,i+1)];
        const along=v(n[0]-p[0],n[1]-p[1],n[2]-p[2]).normalize();
        const axis=Math.abs(along.z)>.94?v(0,1,0):v(0,0,1);
        const up=axis.clone().cross(along).normalize(),across=along.clone().cross(up).normalize();
        return {x,y,z,r,depth,up,across};
      });
      this.grid(points.length-1,sides,(u,s)=>{
        const p=sections[Math.round(u*(sections.length-1))],a=s*tau,c=Math.cos(a)*p.r,d=Math.sin(a)*p.depth;
        return [p.x+c*p.up.x+d*p.across.x,p.y+c*p.up.y+d*p.across.y,p.z+c*p.up.z+d*p.across.z,clamp(.38-.62*Math.cos(a)),1];
      },top,under);
    }
    curve(points,top,under=top,sides=12) {
      const spine=new T.CatmullRomCurve3(points.map(p=>v(p[0],p[1],p[2])));
      const samples=3*(points.length-1);
      const rings=Array.from({length:samples+1},(_,i)=>{
        const t=i/samples,k=Math.min(points.length-2,Math.floor(i/3)),f=i/3-k,a=points[k],b=points[k+1];
        return [...spine.getPoint(t).toArray(),mix(a[3],b[3],f),mix(a[4]??a[3],b[4]??b[3],f)];
      });
      this.tube(rings,top,under,sides);
    }
    feather(root,tip,width,ink,shaft=ink) {
      const dx=tip[0]-root[0],dz=tip[2]-root[2],len=Math.hypot(dx,dz)||1;
      this.grid(8,4,(u,s)=>{
        const k=(s-.5)*2,profile=Math.pow(Math.max(.003,Math.sin(pi*Math.pow(u,.82))),.68);
        const edge=width*k*profile;
        return [mix(root[0],tip[0],u)-dz/len*edge,mix(root[1],tip[1],u)+width*.18*profile*(1-Math.abs(k)),
                mix(root[2],tip[2],u)+dx/len*edge,Math.exp(-Math.abs(k)*7)*.52,.92+.08*(1-Math.abs(k))];
      },ink,shaft,true);
    }
    mesh(parent,material=hide) {
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3));
      g.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3));g.setIndex(this.index);g.computeVertexNormals();g.computeBoundingSphere();
      if(this.vanes)g.setAttribute('featherUV',new T.Float32BufferAttribute(this.vanes,3));
      const mesh=new T.Mesh(g,this.vanes&&material===hide?plumage:material);parent.add(mesh);return mesh;
    }
  }

  function heronFlight(t,i) {
    const time=(t+(i?8.0:10.6))%(i?38:35),speed=i?5.65:5.2,offset=i*1.73;
    const x=(i?-78:-70)+time*speed;
    const z=(i?-85:-60)+1.12*time-6.8*Math.sin(time*.22+offset);
    const dz=1.12-1.496*Math.cos(time*.22+offset);
    const y=(i?16.2:10.8)+1.45*Math.sin(time*.29+offset)+.56*Math.cos(time*.64+offset);
    const climb=.42*Math.cos(time*.29+offset)-.36*Math.sin(time*.64+offset);
    const block=(t+offset+.54)%(i?14.9:15.7);
    const burst=(a,b)=>ease(a,a+.38,block)*(1-ease(b-.46,b,block));
    const interest=LakeEncounters.forAnimal(i?'heron1':'heron0');
    const power=Math.max(.92*interest.response,burst(0,2.65)+.81*burst(5.8,7.41)+burst(10.05,12.95));
    const beat=t*tau*(i?2.02:2.12)+offset+.53*Math.sin(t*.68+offset);
    // A shorter power stroke and a longer, folded recovery. Wrist and primaries
    // trail the shoulder on the downstroke, then turn edge-on during recovery.
    const stroke=a=>Math.sin(a+.19*Math.sin(a+.25)),wing=stroke(beat);
    const bank=.18*Math.sin(time*.28+offset)+.07*Math.sin(time*.73+offset)+.26*interest.attention*interest.side;
    return {x,y:y+.65*interest.response+.033*power*Math.sin(beat-.94),z,yaw:-Math.atan2(dz,speed),
      pitch:.82*Math.atan2(climb,speed)+.026*power*Math.sin(beat-.77),bank,power,beat,
      lift:.070+power*(.045+.82*wing),
      tip:-.10+power*(.83*(stroke(beat-.88)-wing)-.055),
      fold:power*(.23+.22*Math.cos(beat-.17)),tail:.052*Math.sin(time*.74+offset)};
  }
  function herons(w,frame) {
    for(let i=0;i<2;i++){
      const bird=joint(frame,'飞鹭'+(i+1));bird.rotation.order='YXZ';
      LakeEncounters.spatial(i?'heron1':'heron0',w,bird,.95);
      LakeAnatomy.section(bird,'heronBody',[
        [-.36,.013,0,.008,.009],[-.30,.018,0,.042,.053],[-.21,.019,0,.078,.083],
        [-.115,.026,0,.100,.113],[.000,.031,0,.115,.118],[.090,.032,0,.111,.097],
        [.154,.037,0,.086,.074],[.193,.040,0,.047,.047]],{fill:.22});
      const neck=joint(bird,'折颈',.075,.029);
      LakeAnatomy.section(neck,'heronThroat',[
        [0,.017,0,.083,.075],[.077,-.024,0,.079,.060],[.141,-.047,0,.059,.051],
        [.184,-.035,0,.051,.043],[.217,.007,0,.044,.039],[.235,.055,0,.037,.034],
        [.254,.092,0,.035,.032],[.281,.110,0,.034,.035]]);
      LakeAnatomy.section(neck,'heronHead',[
        [.223,.092,0,.017,.021],[.251,.111,0,.036,.038],[.282,.123,0,.045,.046],
        [.310,.124,0,.041,.042],[.334,.119,0,.028,.031],[.356,.117,0,.022,.020],
        [.390,.116,0,.016,.014],[.443,.116,0,.010,.008],[.509,.115,0,.001,.001]],{fill:.22});
      const extremities=new Surface();
      for(const s of [-1,1]){
        const lag=s*.024,drop=s*.008;
        extremities.curve([[-.177,-.031,s*.050,.018],[-.285,-.060+drop,s*.044,.012],
          [-.386+lag,-.053+drop,s*.033,.007],[-.516+lag,-.082+drop,s*.045,.0047]],0x8b8165,0x786e55,9);
        for(const toe of [-1,0,1])extremities.curve([[-.512+lag,-.081+drop,s*.045,.0048],
          [-.569+lag,-.09+drop,s*.043+toe*.013,.0035],[-.64+lag+.018*Math.abs(toe),-.090+drop,s*.046+toe*.024,.00075]],0x867561,0x645d52,7);
      }
      extremities.mesh(bird);
      const streamers=new Surface();
      for(const s of [-1,1]){
        streamers.curve([[.278,.156,s*.025,.006],[.237,.151,s*.030,.006],[.183,.135,s*.037,.0035],[.131,.116,s*.042,.0007]],0x414b54,0x58606a,8);
        for(let n=0;n<8;n++)streamers.curve([[.166,-.004+n*.002,s*(.041+.001*n),.0037],[.112,-.036+n*.002,s*(.049+.001*n),.004],
          [.050-n*.007,-.061+n*.002,s*(.054+.0015*n),.0019],[-.018-n*.007,-.066+n*.002,s*.068,.00035]],n%2?0xc4c2b3:0xb3b4ad,0xa5aaa4,5);
      }streamers.mesh(neck);
      const tail=joint(bird,'尾羽',-.21,.016),fan=new Surface();
      for(let n=-4;n<=4;n++)fan.feather([.035,.007,0],[-.223+.010*Math.abs(n),-.011,n*.0145],.023,n%2?0x82909a:0x737f89,0xbac1c0);
      fan.mesh(tail);
      const wings=[LakeAnatomy.heronWing(bird,-1),LakeAnatomy.heronWing(bird,1)];
      w.tick.push(t=>{
        const p=heronFlight(t,i);bird.position.set(p.x,p.y,p.z);bird.rotation.set(p.bank,p.yaw,p.pitch,'YXZ');
        if(Math.abs(p.x)<-p.z*2.25)for(const pose of wings)pose(p);
        // The head remains steadier than the shoulders during a powered stroke.
        neck.rotation.z=-p.pitch*.40-.014*p.power*Math.sin(p.beat-.50);
        tail.rotation.set(.16*p.bank,p.tail,-.25*p.pitch);tail.scale.z=1+.12*p.power;
      });
    }
  }

  // Darts are separated by hover and perch intervals. The launch and final approach
  // use different paths and headings, and both routes meet the moving reed tip.
  const insectRoute=[
    [0,0,0,0,-1.44],[3.35,0,0,0,-1.44],[3.85,-.18,.155,-.115,-2.44],
    [5.4,-.205,.169,-.135,-2.61],[5.89,-.51,.21,-.025,-2.3],
    [8.05,-.535,.227,-.044,-2.57],[8.55,-.615,.175,.09,-1.68],
    [10.02,-.61,.18,.08,-.48],[10.70,-.31,.115,.075,-.19],
    [11.76,-.26,.13,.018,-.25],[12.55,-.07,.055,-.015,-1.23],
    [13.15,0,0,0,-1.44],[23,0,0,0,-1.44]
  ];
  function dragonPose(t) {
    const clock=t%23,alternate=Math.floor(t/23)%2;
    let n=0;while(n<insectRoute.length-2 && clock>insectRoute[n+1][0])n++;
    const a=insectRoute[n],b=insectRoute[n+1],duration=b[0]-a[0],k=clamp((clock-a[0])/duration),s=smooth(k);
    const previous=insectRoute[Math.max(0,n-1)],next=insectRoute[Math.min(insectRoute.length-1,n+2)];
    function position(axis){
      if(a[axis]===b[axis])return a[axis];
      const slope=(l,c,r)=>l[axis]===c[axis]||c[axis]===r[axis]?0:(r[axis]-l[axis])/(r[0]-l[0]);
      const m0=slope(previous,a,b)*duration,m1=slope(a,b,next)*duration;
      return mix(a[axis],b[axis],s)+k*(1-k)*((1-k)*m0-k*m1);
    }
    const air=ease(3.35,3.78,clock)*(1-ease(12.70,13.15,clock));
    const reaction=LakeEncounters.forAnimal('dragon');
    const lift=reaction.response,flight=air+(1-air)*lift;
    return {x:.14*reaction.originSide*lift+position(1)*(alternate ? .81 : 1)+.007*air*Math.sin(t*3.3),
            y:.105*lift+position(2)*(alternate ? 1.18 : 1)+.008*air*Math.sin(t*3.68+.8),
            z:position(3)+.008*air*Math.sin(t*2.31),
            yaw:mix(a[4],b[4],s)+.35*lift*reaction.originSide,
            pitch:mix(.86,.035+.11*Math.sin(t*1.65),flight),roll:mix(.16,.32+.20*Math.sin(t*2.10),flight),
            air:flight};
  }
  function dragonfly(w,clump,perch) {
    const insect=joint(clump,'蜻蜓'),head=joint(insect,'复眼与头部',.0125,.0047);
    insect.rotation.order='YXZ';
    LakeAnatomy.section(insect,'hawkerSide',[
      [-.007,.002,0,.0022,.0026],[-.0048,.0024,0,.0042,.0040],
      [-.002,.0030,0,.0061,.0051],[.0024,.0032,0,.0066,.0059],[.0060,.0036,0,.0067,.0056],
      [.0096,.0040,0,.0057,.0049],[.0125,.0041,0,.0038,.0037]],{dorsal:'hawkerBack',fill:.24});
    // The abdomen has a narrow waist, a broader eighth segment and short terminal appendages.
    const abdomen=[];
    for(let i=0;i<=36;i++){
      const u=i/36,r=.00148+.00078*Math.sin(pi*u)**.8+.00110*Math.exp(-((u-.90)**2)/.008)+.00063*Math.exp(-((u-.23)**2)/.016);
      abdomen.push([-.0562+.052*u,.00104*(1-u)**2+.00046*Math.sin(pi*u),0,r*.99,r]);
    }
    LakeAnatomy.section(insect,'hawkerAbdomen',abdomen,{rows:54,sides:24,fill:.21});
    const shell=new Surface();
    for(const s of [-1,1]){
      shell.curve([[-.0555,.0010,s*.00085,.00062],[-.058,.0014,s*.0012,.00055],[-.0600,.0018,s*.0011,.00013]],0x594f45);
    }shell.mesh(insect);
    LakeAnatomy.section(head,'hawkerFace',[[-.0025,-.0010,0,.0018,.0035],[.0008,-.0006,0,.0036,.0050],[.0035,-.0010,0,.0030,.0046],[.0056,-.0015,0,.0020,.0033],[.0060,-.0015,0,.0008,.0016]],{fill:.19});
    for(const s of [-1,1]){
      // Compound eyes abut along the crown and taper into the mask at the front.
      const eye=joint(head,'复眼',0,0,s*.0034);
      LakeAnatomy.section(eye,'hawkerEye',[[-.0045,.0019,0,.0014,.0013],[-.0032,.0023,s*.0003,.0036,.0037],[-.0003,.0028,s*.0005,.0045,.00415],[.0020,.0030,s*.00025,.0044,.00375],[.0041,.0027,0,.00325,.0027],[.0051,.0019,0,.00125,.0011]],{fill:.20});
    }
    const legs=joint(insect,'足'),limbs=new Surface();
    for(const s of [-1,1])for(let j=0;j<3;j++){
      const x=.0081-j*.0042,z=s*(.0065+j*.0008),foot=.008-(j-1)*.0023;
      limbs.curve([[x,-.0007,s*.0029,.00067],[x+.0023,-.0039,z,.00062],[foot-.0024,-.0084,z*.72,.00046],
        [foot-.001,-.0100,z*.44,.00030],[foot+.0008,-.01035,z*.25,.00026],[foot+.0017,-.00985,z*.16,.00013]],0x58533c,0x827850,7);
      for(let n=0;n<4;n++)limbs.tube([[x+.001-n*.0002,-.0039-n*.0010,z*(1-n*.09),.00017],
        [x+.00235-n*.00014,-.0047-n*.0010,z*(1.03-n*.08),.000035]],0x5c5843,0x635e43,4);
    }limbs.mesh(legs);
    const wings=[];
    for(const side of [-1,1])for(const hind of [false,true])wings.push(LakeAnatomy.insectWing(insect,side,hind));
    LakeEncounters.spatial('dragon',w,insect,.059);
    w.tick.unshift(LakeEncounters.frame);
    const grip=v(.0078,-.0100,0),offset=v();
    w.tick.push(t=>{
      const p=dragonPose(t);insect.rotation.set(p.roll,p.yaw,p.pitch,'YXZ');
      offset.copy(grip).applyQuaternion(insect.quaternion);
      insect.position.set(perch.x+p.x-offset.x,perch.y+p.y-offset.y,perch.z+p.z-offset.z);
      head.rotation.set(-p.roll*.16,.065*Math.sin(t*.71)+.08*p.air*Math.sin(t*1.41),-.085*p.air);
      const attention=LakeEncounters.forAnimal('dragon');
      head.rotation.y+=attention.attention*(.24+.52*attention.side);
      head.rotation.z+=.19*attention.attention;
      legs.rotation.z=p.air*.92;legs.scale.z=1-.23*p.air;
      for(const pose of wings)pose(t,p);
    });
  }

  function branch(frame,ground,u,l,height,sign) {
    const foot=ground(u,l),tree=joint(frame,'栖枝',foot.x,foot.y,foot.z),wood=new Surface();
    const end=[sign*1.16,height+.21,.56],fork=[sign*.67,height+.25,.48];
    wood.tube([[sign*.012,.02,.015,.052],[sign*.028,height*.37,.037,.043],[sign*.10,height*.66,.054,.035],[sign*.17,height-.24,.082,.028],[sign*.27,height-.10,.11,.024],[sign*.60,height+.05,.24,.016],[...end,.006],[sign*1.32,height+.30,.58,.0018]],0x817563,0x65634e,9);
    wood.tube([[sign*.27,height-.10,.11,.017],[sign*.36,height+.06,.23,.013],[...fork,.007],[sign*.82,height+.39,.50,.002]],0x7c725b,0x66674e,8);
    for(let i=0;i<7;i++){
      const a=i%2?end:fork;
      const x=a[0]+sign*(.045+i*.017),y=a[1]+.018+i*.017,z=a[2]+.028*Math.sin(i);
      wood.feather([x,y,z],[x+sign*(.032+.01*(i%3)),y+.026,z+(i%2?.018:-.020)],.016,i%2?0x777c46:0x687949,0x82885d);
    }wood.mesh(tree);
    const tipBase=foot.clone().add(v(...end)),forkBase=foot.clone().add(v(...fork));
    const tip=tipBase.clone(),forkTip=forkBase.clone(),axis=v(0,0,1);
    return {tip,fork:forkTip,bend(load,rebound){
      tree.rotation.z=sign*(-.013*load+rebound);
      tip.copy(tipBase).sub(foot).applyAxisAngle(axis,tree.rotation.z).add(foot);
      forkTip.copy(forkBase).sub(foot).applyAxisAngle(axis,tree.rotation.z).add(foot);
    }};
  }
  function woodland(w,frame,ground,grass) {
    const r=seededRandom(64581);
    const clusters=Array.from({length:30},()=>[.176+r()*.166,.13+r()*.64]);
    // Bent blades use three specimen shapes. Clusters grow around the clearings,
    // with shorter blades at the feeding point and longer cover near the trees.
    for(const [variant,count] of [[12,225],[0,58],[3,46]]){
      const tuft=World.specimen(grass,variant);
      tuft.material=tuft.material.clone();tuft.material.side=T.DoubleSide;tuft.material.color.set(0xbcb89b);
      tuft.material.onBeforeCompile=s=>{
        s.vertexShader='varying float bladeLength;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbladeLength=clamp(position.y,0.,1.);');
        s.fragmentShader='varying float bladeLength;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
          float straw=dot(diffuseColor.rgb,vec3(.23,.63,.14));
          vec3 fresh=mix(vec3(.095,.114,.042),vec3(.29,.31,.12),smoothstep(.02,.83,bladeLength));
          diffuseColor.rgb=mix(fresh*(.79+.36*sqrt(straw)),diffuseColor.rgb,.22);`);
      };
      const poses=[];
      for(let j=0;j<count;j++){
        const [u,l]=clusters[Math.floor(r()*clusters.length)],at=ground(u+(r()-.5)*.021,l+(r()-.5)*.18);
        const h=(variant===12?.075:.132)+r()*(variant===3?.19:.118);
        poses.push([at.x,at.y-.014,at.z,h,r()*tau]);
      }
      const plants=World.instances(w,tuft,poses);plants.castShadow=false;frame.add(plants);
    }
    const left=branch(frame,ground,.14,.05,2.25,-1),right=branch(frame,ground,.18,-.16,1.83,1);
    const inner=branch(frame,ground,.27,-.45,2.14,-1);
    ForestAnimals.mount(w,frame,ground,[left,right,inner]);
  }
  return {herons,dragonfly,woodland,heronFlight,dragonPose};
})();
