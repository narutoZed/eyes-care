// Each body is a closed, articulated volume. Its two silhouettes and coat markings
// are registered in the same reference coordinates; joints use those coordinates too.
const ForestAnimals=(()=>{
  const {T,v}=World,pi=Math.PI,tau=2*pi;
  const sat=x=>Math.min(1,Math.max(0,x));
  const smooth=x=>{const u=sat(x);return u*u*(3-2*u);};
  const ramp=(a,b,x)=>smooth((x-a)/(b-a));
  const pulse=(t,a,b,c,d)=>ramp(a,b,t)*(1-ramp(c,d,t));
  const lerp=(a,b,t)=>a+(b-a)*t;
  const art=WangyuanAssets.forestAnatomy,photos=new Map(),materials=new Map();
  let ready;
  function prepare(){
    if(ready)return ready;
    const birds=Object.entries(art.maps).map(async ([name,uri])=>{
      const [image,height]=await Promise.all([World.img(uri),art.relief?.[name]?World.img(art.relief[name]):null]);
      const map=new T.Texture(image);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.needsUpdate=true;
      const material=new T.MeshStandardMaterial({map,vertexColors:true,roughness:.81,side:T.DoubleSide,
        envMapIntensity:.46,emissiveMap:map,emissive:0xfff9ee,emissiveIntensity:.18});
      if(height){
        material.bumpMap=new T.Texture(height);material.bumpMap.anisotropy=4;material.bumpMap.needsUpdate=true;
        material.bumpScale=.00027;
      }
      photos.set(name,image);materials.set(name,material);
    });
    return ready=Promise.all([...birds,WoodlandMammals.prepare()]);
  }
  function skinWeights(keys,u,indices){
    let i=0;while(i+1<keys.length&&u>=keys[i+1][0])i++;
    const [a,first]=keys[i],[b,last]=keys[Math.min(i+1,keys.length-1)];
    const w=b===a?0:ramp(a,b,u);
    return [[indices[first],indices[last],0,0],[1-w,w,0,0]];
  }
  // Contour feathers sit slightly proud of the folded wing. Sample the actual
  // ribbon of wing markings below each vane so the blue covert band stays aligned.
  function coverts(desc,cols,buffers,ids){
    const {xyz,uv,colors,idx,indices,weights}=buffers,count=desc.rows.length;
    const rnd=seededRandom(count*17+1849),size=desc.map.startsWith('jay')?1:.54;
    const outward=desc.z>0?1:-1;
    for(let row=0;row<3;row++)for(let k=0;k<6;k++){
      const start=.065+k*.105+(row%2)*.048+.011*rnd(),q0=.15+row*.215+.023*rnd();
      const reach=.13+.034*rnd(),breadth=.086+.023*rnd(),at=xyz.length/3;
      for(let j=0;j<=7;j++)for(let l=-1;l<=1;l++){
        const t=j/7,u=start+reach*t,q=q0+.070*t+l*breadth*Math.pow(Math.max(.0005,Math.sin(pi*t**.84)),.65);
        const uRow=u*(count-1),i=Math.floor(uRow),alpha=uRow-i;
        const angle=Math.acos(1-2*q),a=outward>0?angle:tau-angle,sector=a*cols/tau,n=Math.floor(sector),beta=sector-n;
        const n0=i*(cols+1)+n,n1=n0+cols+1;
        // Stay on the original skinned triangle at the root, curving up just at the exposed tip.
        const vi=alpha+beta<=1?[n0,n1,n0+1]:[n1+1,n0+1,n1];
        const wt=alpha+beta<=1?[1-alpha-beta,alpha,beta]:[alpha+beta-1,1-alpha,1-beta];
        const p=v();for(let h=0;h<3;h++)p.addScaledVector(v().fromArray(xyz,vi[h]*3),wt[h]);
        p.z+=outward*size*(.00012+.0018*t*t+.00048*(1-l*l)*Math.sin(t*pi));
        xyz.push(...p.toArray());uv.push(u,1-q);
        const value=(.93+.13*t+.035*(1-l*l))*(outward>0?1:.84);
        colors.push(value,value,value);const [bs,ws]=skinWeights(desc.weights,u,ids);indices.push(...bs);weights.push(...ws);
        if(j&&l>-1){const d=at+j*3+l+1;idx.push(d-4,d-3,d-1,d-3,d,d-1);}
      }
    }
  }

  function makeRig(kind,label){
    const form=art.forms[kind],root=new T.Group(),bones={},rest={},ids={},parts=[];
    root.name=label;const [ox,oy]=form.origin,unit=form.scale;
    const point=(x,y,z)=>v((x-ox)/unit,(oy-y)/unit,z/unit);
    for(const [i,[name,parent,x,y,z]] of form.bones.entries()){
      const b=new T.Bone();b.name=name;ids[name]=i;bones[name]=b;rest[name]=point(x,y,z);
      b.position.copy(rest[name]);if(parent)b.position.sub(rest[parent]);(bones[parent]||root).add(b);
    }
    root.updateMatrixWorld(true);const skeleton=new T.Skeleton(Object.values(bones));
    // Posed bounds travel with each perched or flying bird and include its wing tips.
    const extents={jay:[.09,.40],tit:[.045,.23]};
    const [midY,radius]=extents[kind];
    const posedBounds=new T.Sphere(v(0,midY,0),radius);
    for(const desc of form.parts){
      const count=desc.rows.length,cols=20,xyz=[],uv=[],colors=[],idx=[],weights=[],indices=[];
      const near=desc.z>=0?1:.84,dx=desc.dx||0;
      for(let i=0;i<count;i++){
        const [ax,ay,bx,by,thick]=desc.rows[i],u=i/(count-1);
        const [bonesAt,weightsAt]=skinWeights(desc.weights,u,ids);
        for(let j=0;j<=cols;j++){
          const angle=tau*j/cols,q=(1-Math.cos(angle))*.5;
          const x=lerp(ax,bx,q)+dx,y=lerp(ay,by,q),z=desc.z+thick*Math.sin(angle);
          const light=near*(1-.085*q*q);
          xyz.push(...point(x,y,z).toArray());uv.push(u,1-q);colors.push(light,light,light);
          indices.push(...bonesAt);weights.push(...weightsAt);
        }
      }
      // Orient each photographed section outward regardless of its sweep direction.
      const m=Math.floor(count/2),row=desc.rows[m],prior=desc.rows[m-1];
      const alongX=row[0]+row[2]-prior[0]-prior[2],alongY=row[1]+row[3]-prior[1]-prior[3];
      const reverse=alongX*(row[3]-row[1])-alongY*(row[2]-row[0])<0;
      for(let i=1;i<count;i++)for(let j=1;j<=cols;j++){
        const d=i*(cols+1)+j,a=d-cols-2,b=a+1,c=d-1;
        if(reverse)idx.push(a,c,b,b,c,d);else idx.push(a,b,c,b,d,c);
      }
      for(let j=1;j<cols-1;j++){const e=(count-1)*(cols+1);idx.push(0,j+1,j,e,e+j,e+j+1);}
      if(desc.map.endsWith('-wing'))coverts(desc,cols,{xyz,colors,uv,idx,weights,indices},ids);
      const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
      geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
      geo.setIndex(idx);geo.computeVertexNormals();
      const mesh=new T.SkinnedMesh(geo,materials.get(desc.map));
      mesh.name=desc.name;mesh.boundingSphere=posedBounds;mesh.castShadow=true;root.add(mesh);mesh.bind(skeleton,new T.Matrix4());
      parts.push({mesh,desc,cols,count});
    }
    return {root,bones,rest,parts,point};
  }
  // Integral of a smooth velocity ramp. Arrival and departure velocities can be
  // carried across adjacent bounds; airborne travel has a constant horizontal velocity.
  function advance(s,from,to,vin=0,vout=0,push=.22,brake=.74){
    const integrate=u=>u*u*u*(1-.5*u);
    const cruise=(to-from-.5*push*vin-.5*(1-brake)*vout)/(1-.5*(push+1-brake));
    if(s<=0)return from;
    if(s>=1)return to;
    if(s<push)return from+vin*s+(cruise-vin)*push*integrate(s/push);
    const launch=from+push*(vin+cruise)*.5;
    if(s<=brake)return launch+cruise*(s-push);
    const end=s-brake;
    return launch+cruise*(brake-push+end)+(vout-cruise)*(1-brake)*integrate(end/(1-brake));
  }
  function ease5(u){u=sat(u);return u*u*u*(10+u*(-15+6*u));}
  function arc(u){u=sat(u);return 16*u*u*(1-u)*(1-u);}
  function SurfaceLines(colour,opacity){
    const vertices=[];
    this.add=(...points)=>{for(let i=1;i<points.length;i++)vertices.push(...points[i-1].toArray(),...points[i].toArray());};
    this.finish=parent=>{const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
      parent.add(new T.LineSegments(g,new T.LineBasicMaterial({color:colour,transparent:true,opacity,depthWrite:false})));};
  }
  function perchPose(t,i){
    const period=i?22.2:25.8,clock=(t+(i?4.12:0))%period;
    const depart=i?5.72:5.18,returnAt=i?14.75:17.41,back=clock>=returnAt-.36;
    const duration=(i?.98:1.29)*(back?1.08:1),age=clock-(back?returnAt:depart),s=sat(age/duration);
    const travel=advance(s,0,1,0,0,.105,.73),u=back?1-travel:travel;
    const open=pulse(age,-.115,.115,duration+.045,duration+.36);
    const brake=pulse(s,.53,.88,.98,1.12)*(1-ramp(duration,duration+.24,age));
    const power=(.98-.79*pulse(s,.23,.43,.55,.81))*(1-ramp(.87,1,s));
    const phase=tau*((i?7.6:5.7)*age+.083*Math.sin(6.2*age))-.76;
    const beat=Math.sin(phase+.24*Math.cos(phase));
    const height=Math.sin(pi*travel)*((i?.69:.85)*(1.13-.26*travel)+.019*beat*power);
    const load=pulse(age,-.26,-.092,-.05,.072)+.87*pulse(age,duration-.036,duration+.09,duration+.125,duration+.33);
    // Feet pivot by two small hops. The head orients first, then the body catches up.
    const pivot=clock>=returnAt?clock-returnAt-(i?.98:1.29)*1.08-1.80:clock-depart-(i?.98:1.29)-2.15;
    const turnProgress=.48*ease5(pivot/.35)+.52*ease5((pivot-.47)/.39);
    const turn=pi*(clock>=returnAt?1-turnProgress:turnProgress);
    const footTurn=.025*arc(pivot/.35)+.027*arc((pivot-.47)/.39);
    const headLead=(clock>=returnAt?-1:1)*(.43*pulse(pivot,-.22,-.06,.03,.30)+.36*pulse(pivot,.34,.45,.55,.76));
    const glance=.52*pulse(clock,1.24,1.48,2.48,2.74)-.43*pulse(clock,10.7,11.02,11.76,12.04)+headLead;
    const legs=pulse(age,.025,.18,duration*.59,duration*.88);
    const unfurl=pulse(age,-.057,.053,.084,.18)+pulse(age,duration*.68,duration*.90,duration-.006,duration+.12);
    const contact=1-ease5((age+.035)/.12)*(1-ease5((age-duration+.009)/.128));
    const settle=age-duration,ring=settle>0?.066*Math.exp(-9.1*settle)*Math.sin(14.8*settle)**2*Math.cos(20*settle):0;
    const reaction=LakeEncounters.forAnimal(i?'tit':'jay'),flutter=reaction.response*(1-open);
    const hop=flutter ? arc(sat((reaction.elapsed-.09)/.66))*(1-open) : 0;
    return {u,height:height+.16*hop,open:open+.77*flutter,load,brake,power:power+.25*flutter,
      phase:phase+4*flutter,turn,glance:glance+reaction.attention*(.26+.69*reaction.side),legs:legs+.58*hop,ring,unfurl,footTurn,contact:contact*(1-hop),
      pitch:.23*brake-.13*open*(1-brake)-.036*open*power*beat,
      bank:(back?-1:1)*.23*Math.sin(tau*travel)*Math.sin(pi*travel),
      tail:.035+.031*Math.sin(.83*t+i)+.32*brake+.041*open*power*Math.cos(phase-.72),
      near:(back?-.14:.29)*Math.sin(pi*travel)};
  }
  // The dark primaries slide under the patterned coverts while perched. In flight
  // they spread behind the wrist, with slightly staggered tips and a flexible rachis.
  function flightFeathers(hand,side,jay){
    const fan=new T.Group(),quills=[];hand.add(fan);
    const length=jay?.129:.063,base=jay?.007:.0035;
    const material=materials.get(jay?'jay-primary':'tit-primary');
    for(let n=0;n<8;n++){
      const f=n/7,geo=new T.BufferGeometry(),xyz=[],uv=[],col=[],idx=[],l=length*(.73+.34*Math.sin(pi*(.19+.74*f)));
      for(let i=0;i<=18;i++){
        const u=i/18,half=base*Math.pow(Math.max(.00015,Math.sin(pi*u**.80)),.70);
        for(let j=0;j<5;j++){
          const k=(j-2)*.5,edge=Math.abs(k);
          const split=edge===1 && u>.45 ? 1-.075*Math.pow(.5+.5*Math.sin(67*u+n*1.7),5) : 1;
          const width=k*half*(k<0?.71:1.21)*split;
          uv.push(u,(k+1)*.5);
          const arch=half*.19*(1-k*k)+.00048*(1-edge)*(1-u);
          xyz.push(-l*u,arch+.0006*n,side*(width+.007*u*u));
          const luma=(.95+.07*u)*(n%2?.96:1);col.push(luma,luma,luma);
          if(i&&j){const d=i*5+j;idx.push(d-6,d-5,d,d-6,d,d-1);}
        }
      }
      geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));geo.setAttribute('color',new T.Float32BufferAttribute(col,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
      const plume=new T.Mesh(geo,material);plume.userData.vane=jay?'jay-primary':'tit-primary';plume.position.set(-.0025*n,0,-side*.0007*n);fan.add(plume);quills.push(plume);
    }
    return (p)=>{
      fan.visible=p.open>.0001;fan.scale.setScalar(smooth(p.open));
      for(let i=0;i<quills.length;i++){
        const f=i/7;
        quills[i].rotation.y=side*((f-.22)*.84*(p.open+.33*p.brake)-.10);
        quills[i].rotation.x=side*p.open*p.power*(.044+.119*f)*Math.cos(p.phase-.93-.22*f);
      }
    };
  }
  // Small tapered curved tubes keep legs and curled claws proportional to the
  // actual bird at both viewport extremes. Distal toes close after contact.
  function toeBundle(parent,curves,ink){
    const vertices=[],index=[],edges=[],axis=v(0,0,1);
    for(const line of curves){
      const curve=new T.CatmullRomCurve3(line.map(([x,y,z])=>v(x,y,z))),first=vertices.length/3;
      for(let i=0;i<=8;i++){
        const t=i/8,c=curve.getPoint(t),tangent=curve.getTangent(t).normalize();
        const top=v().crossVectors(axis,tangent).normalize(),side=tangent.clone().cross(top);
        const k=Math.min(line.length-2,Math.floor(t*(line.length-1))),r=lerp(line[k][3],line[k+1][3],t*(line.length-1)-k);
        edges.push(c.toArray());
        for(let j=0;j<6;j++){
          const a=tau*j/6;vertices.push(...c.clone().addScaledVector(top,r*Math.cos(a)).addScaledVector(side,r*Math.sin(a)).toArray());
          if(i){const n=first+i*6+j,m=first+i*6+(j+1)%6;index.push(n-6,m-6,n,m-6,m,n);}
        }
      }
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.setIndex(index);g.computeVertexNormals();
    const m=new T.Mesh(g,new T.MeshStandardMaterial({color:ink,side:T.DoubleSide,roughness:.90}));parent.add(m);
    m.userData.strokes=edges;
    return m;
  }
  function smallBird(kind){
    const jay=kind==='jay',rig=makeRig(kind,jay?'林间松鸦':'枝头山雀'),{bones:b,rest,root}=rig;
    const tipMesh=new SurfaceLines(0x444947,.76);
    const mouth=jay?rig.point(611,258,6):rig.point(624,202,6);
    tipMesh.add(mouth.sub(rest.bill),jay?v(.030,-.006,.002):v(.009,-.003,.001));
    tipMesh.finish(b.bill);
    const toes=[];
    for(const sign of [-1,1]){
      const leg=new T.Group(),foot=new T.Group();root.add(leg,foot);
      const size=jay?1:.54,ankle=v(sign*.011*size,0,sign*.016*size);
      toeBundle(leg,[[[0,.044,0,.0023],[.003,.028,0,.0018],[.001,.015,0,.0016],[0,.002,0,.0015]]],0x796f64);
      const digits=[];
      for(const n of [-1,0,1,2]){
        const rev=n===2?-1:1,spread=n===2?0:n*.005;
        const digit=new T.Group();foot.add(digit);
        toeBundle(digit,[[[0,.001,0,.0015],[rev*.005,.0015,spread*.45,.0014],
          [rev*.0095,-.001,spread*.85,.0012],[rev*.0115,-.0042,spread,.00105],[rev*.010,-.008,spread,.00072],[rev*.007,-.010,spread*.90,.00018]]],0x625e54);
        digits.push({digit,rev});
      }
      foot.scale.setScalar(size);toes.push({leg,foot,ankle,size,digits});
    }
    const wingPairs=['L','R'].map((key,i)=>{
      const side=i===0?1:-1,hand=b['hand'+key];
      return {arm:b['wing'+key],hand,side,spread:flightFeathers(hand,side,jay)};
    });
    function animate(t,p){
      b.body.position.copy(rest.body);b.body.position.y-=p.load*(jay?.020:.011);
      b.body.rotation.set(p.bank,0,p.pitch+.062*p.load);
      b.poll.rotation.set(0,p.glance+.045*Math.sin(1.18*t),-.73*b.body.rotation.z+.07*Math.sin(.74*t));
      b.tail.rotation.z=p.tail-.12*p.load;b.tail.scale.z=1+.78*p.brake+.09*p.open;
      for(const {arm,hand,side,spread} of wingPairs){
        spread(p);
        const stroke=Math.sin(p.phase+.24*Math.cos(p.phase)),lag=Math.sin(p.phase-.80+.24*Math.cos(p.phase-.80));
        // The folded primaries lie along the flank. Sweep them out first, then
        // bend the wrist out of phase with the inner wing on the recovery stroke.
        arm.rotation.set(-side*p.open*(.14+p.power*.92*stroke+.14*p.brake),side*p.open*(1.30-.22*p.power*Math.cos(p.phase)+.12*p.brake),0,'XYZ');
        hand.rotation.set(-side*p.open*(.44*p.power*(lag-stroke)-.10),side*p.open*(.24+.18*p.power*lag-.09*p.brake),0,'XYZ');
      }
      for(const {leg,foot,ankle,size,digits} of toes){
        foot.position.copy(ankle);foot.position.y+=(jay?.026:.015)*p.legs;
        foot.position.x-=.021*size*p.legs;foot.rotation.z=-.72*p.legs+.25*p.brake;
        leg.position.copy(foot.position);leg.scale.set(size,size*(1-.35*p.load-.53*p.legs),size);leg.rotation.z=-.31*p.legs;
        for(const {digit,rev} of digits)digit.rotation.z=rev*(.69*p.unfurl-.31*p.legs);
      }
    }
    return {...rig,animate};
  }

  // Raised ground is sampled in the same coordinates as the actual shoreline mesh.
  // Inverting its (u,lateral) map also places the shadow and each foot on that ground.
  function terrain(ground,u,l,yaw){
    const centre=ground(u,l),cs=Math.cos(yaw),sn=Math.sin(yaw);
    return {centre,yaw,heightAt(x,z){
      const wx=centre.x+x*cs+z*sn,wz=centre.z-x*sn+z*cs;
      const u0=(wx-17)/74;
      let a=l;
      for(let n=0;n<3;n++){const p=ground(u0,a),dz=ground(u0,a+.007).z-p.z;a+=(wz-p.z)*.007/dz;}
      return ground(u0,a).y-centre.y;
    }};
  }
  function contacts(anchor,rig,site,isDoe){
    const patches=[],geometry=new T.PlaneGeometry(2,2);geometry.rotateX(-pi/2);
    const material=new T.ShaderMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
      uniforms:{strength:{value:0}},vertexShader:'varying vec2 q;void main(){q=2.*uv-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying vec2 q;uniform float strength;void main(){float a=max(0.,1.-dot(q,q));gl_FragColor=vec4(.13,.12,.095,a*a*strength);}'}); 
    const loc=v();
    for(const key of ['body','fLp','fRp','hLp','hRp']){
      const m=new T.Mesh(geometry,key==='body'?material:material.clone());anchor.add(m);m.renderOrder=2;
      const body=key==='body';m.scale.set(body?(isDoe?.62:.24):(isDoe?.086:.058),1,body?(isDoe?.21:.104):.054);
      patches.push({bone:rig.bones[key],m,body});
    }
    return ()=>{
      for(const {bone,m,body} of patches){
        anchor.worldToLocal(bone.getWorldPosition(loc));const h=site.heightAt(loc.x,loc.z),gap=Math.max(0,loc.y-h);
        m.position.set(loc.x,h+.009,loc.z);
        const slopeX=(site.heightAt(loc.x+.05,loc.z)-site.heightAt(loc.x-.05,loc.z))/.10,slopeZ=(site.heightAt(loc.x,loc.z+.05)-site.heightAt(loc.x,loc.z-.05))/.10;
        m.rotation.set(-Math.atan(slopeZ),0,Math.atan(slopeX),'ZXY');
        m.material.uniforms.strength.value=body?(isDoe?.11:.20)*Math.exp(-2.8*Math.max(0,gap-(isDoe?.55:.11))):.37*Math.exp(-gap*30);
      }
    };
  }
  function mount(w,frame,ground,branches){
    for(const [species,u,l,yaw] of WoodlandMammals.sites){
      const site=terrain(ground,u,l,yaw),anchor=new T.Group();
      anchor.position.copy(site.centre);anchor.rotation.y=yaw;frame.add(anchor);
      const animal=WoodlandMammals.create(species,site.heightAt);
      anchor.add(animal.root);
      LakeEncounters.spatial(species,w,animal.root,species==='doe'?.88:.37,species==='doe'?.63:.22);
      const shadow=contacts(anchor,animal,site,species==='doe');
      const distance=anchor.getWorldPosition(v()).distanceTo(w.camera.position);
      w.tick.push(t=>{
        animal.update(t);
        animal.setDetail(.5*w.renderer.domElement.height*w.camera.projectionMatrix.elements[5]/distance);
        shadow();
      });
    }
    const birds=[smallBird('jay'),smallBird('tit')];
    for(const [i,bird] of birds.entries()){
      frame.add(bird.root);
      LakeEncounters.spatial(i?'tit':'jay',w,bird.root,i?.10:.21,i?.05:.08);
    }
    w.tick.push(t=>{
      const poses=[perchPose(t,0),perchPose(t,1)];
      const [left,right,inner]=branches;
      const weight=p=>p.contact*(1+.18*p.load);
      left.bend((1-poses[0].u)*weight(poses[0]),poses[0].ring*(1-poses[0].u));
      right.bend(poses[0].u*weight(poses[0])+.36*(1-poses[1].u)*weight(poses[1]),
        poses[0].ring*poses[0].u+.36*poses[1].ring*(1-poses[1].u));
      inner.bend(.36*poses[1].u*weight(poses[1]),.36*poses[1].ring*poses[1].u);
      for(let i=0;i<2;i++){
        const a=i?right.fork:left.tip,b=i?inner.fork:right.tip,rig=birds[i],p=poses[i];
        rig.root.position.lerpVectors(a,b,p.u);rig.root.position.y+=p.height+p.footTurn;rig.root.position.z+=p.near;
        rig.root.rotation.y=-Math.atan2(b.z-a.z,b.x-a.x)+p.turn;rig.animate(t,p);
      }
    });
  }

  // The software renderer projects the same bound meshes, bones and photographs.
  // Reduce strip density for tiny silhouettes; evaluate at display density when zoomed.
  let canvasRigs;
  function drawRig(c,rig,x,y,scale,visible){
    if(!visible(c,x,y,scale*3))return;
    rig.root.updateMatrixWorld(true);
    const triangles=[],vtx=v(),zoom=window.wangyuanViewport?.state.zoom??1;
    const sides=6,bands=zoom>2?12:5;
    for(const {mesh,desc,cols,count} of rig.parts){
      const im=photos.get(desc.map),attr=mesh.geometry.attributes.position,order=mesh.geometry.index.array;
      const swap=order[1]===cols+1;
      const vertices=[];
      for(let i=0;i<=bands;i++){
        const row=Math.round((count-1)*i/bands);
        for(let j=0;j<=sides;j++){
          const col=Math.round(cols*j/sides),index=row*(cols+1)+col;
          vtx.fromBufferAttribute(attr,index);
          mesh.applyBoneTransform(index,vtx).applyMatrix4(mesh.matrixWorld);
          vertices.push([vtx.x,vtx.y-.022*vtx.z,vtx.z+.022*vtx.y,row/(count-1)*im.width,
            (.5-.5*Math.cos(tau*col/cols))*im.height]);
        }
      }
      function add(a,b,d){
        const area=(b[0]-a[0])*(d[1]-a[1])-(b[1]-a[1])*(d[0]-a[0]);
        if((swap?-area:area)>.00000001)triangles.push({a,b,d,im,depth:(a[2]+b[2]+d[2])/3});
      }
      for(let i=0;i<bands;i++)for(let j=0;j<sides;j++){
        const n=i*(sides+1)+j,a=vertices[n],b=vertices[n+1],d=vertices[n+sides+1],e=vertices[n+sides+2];
        add(a,b,d);add(b,e,d);
      }
    }
    rig.root.traverseVisible(o=>{
      if(!o.userData.vane)return;
      const im=photos.get(o.userData.vane),pos=o.geometry.attributes.position,tex=o.geometry.attributes.uv;
      let previous;
      for(const row of [0,4,9,14,18]){
        const line=[0,2,4].map(col=>{
          const index=5*row+col;vtx.fromBufferAttribute(pos,index).applyMatrix4(o.matrixWorld);
          return [vtx.x,vtx.y-.022*vtx.z,vtx.z+.022*vtx.y,tex.getX(index)*im.width,(1-tex.getY(index))*im.height];
        });
        if(previous)for(let k=0;k<2;k++)for(const [a,b,d] of [[previous[k],line[k],previous[k+1]],[line[k+1],previous[k+1],line[k]]]){
          triangles.push({a,b,d,im,depth:(a[2]+b[2]+d[2])/3});
        }
        previous=line;
      }
    });
    c.save();c.translate(x,y);c.scale(scale,-scale);
    triangles.sort((a,b)=>a.depth-b.depth);
    for(const {a,b,d,im} of triangles){
      const ux=b[3]-a[3],uy=b[4]-a[4],vx=d[3]-a[3],vy=d[4]-a[4],det=ux*vy-uy*vx;
      if(Math.abs(det)<.0001)continue;
      const dx=b[0]-a[0],dy=b[1]-a[1],ex=d[0]-a[0],ey=d[1]-a[1];
      const A=(dx*vy-ex*uy)/det,B=(dy*vy-ey*uy)/det,C=(ex*ux-dx*vx)/det,D=(ey*ux-dy*vx)/det;
      c.save();c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.lineTo(d[0],d[1]);c.closePath();c.clip();
      c.transform(A,B,C,D,a[0]-A*a[3]-C*a[4],a[1]-B*a[3]-D*a[4]);c.drawImage(im,0,0);c.restore();
    }
    rig.root.traverse(o=>{
      if(o.userData.strokes){
        c.strokeStyle='#796f62';c.lineWidth=.002;c.beginPath();
        o.userData.strokes.forEach((pt,i)=>{vtx.fromArray(pt).applyMatrix4(o.matrixWorld);i%9?c.lineTo(vtx.x,vtx.y-.022*vtx.z):c.moveTo(vtx.x,vtx.y-.022*vtx.z);});c.stroke();return;
      }
      if(!o.isLineSegments)return;const pos=o.geometry.attributes.position;c.strokeStyle='#847b69';c.lineWidth=rig.root.name==='林间野兔'?.001:.0015;c.beginPath();
      for(let i=0;i<pos.count;i++){vtx.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);i%2?c.lineTo(vtx.x,vtx.y-.022*vtx.z):c.moveTo(vtx.x,vtx.y-.022*vtx.z);}
      c.stroke();
    });
    c.restore();
  }
  function drawCanvas(c,t,ground,visible){
    if(!canvasRigs)canvasRigs={birds:[smallBird('jay'),smallBird('tit')]};
    const rigs=canvasRigs;
    WoodlandMammals.drawCanvas(c,t,visible,terrain);
    const twigs=[[815,368],[842,363],[872,356]];
    for(let i=0;i<2;i++){
      const rig=rigs.birds[i],p=perchPose(t,i),a=twigs[i],b=twigs[i+1];
      const sag=p.contact*(1+.18*p.load)*(i?.13:.27)-12*p.ring;
      const x=lerp(a[0],b[0],p.u),y=lerp(a[1],b[1],p.u)-12*(p.height+p.footTurn)+sag;
      LakeEncounters.canvas(i?'tit':'jay',c,x,y-1,3);
      rig.root.rotation.y=p.turn;rig.animate(t,p);drawRig(c,rig,x,y,12,visible);
    }
  }
  return {prepare,mount,drawCanvas,perchPose};
})();
