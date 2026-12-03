// Each body is a closed, articulated volume. Its two silhouettes and coat markings
// are registered in the same reference coordinates; joints use those coordinates too.
const ForestAnimals=(()=>{
  const {T,v}=World,pi=Math.PI,tau=2*pi;
  const sat=x=>Math.min(1,Math.max(0,x));
  const smooth=x=>{const u=sat(x);return u*u*(3-2*u);};
  const ramp=(a,b,x)=>smooth((x-a)/(b-a));
  const pulse=(t,a,b,c,d)=>ramp(a,b,t)*(1-ramp(c,d,t));
  const lerp=(a,b,t)=>a+(b-a)*t;
  const art=WangyuanAssets.forestAnatomy,photos=new Map(),materials=new Map(),lockMaterials=new Map();
  let ready;
  function prepare(){
    if(ready)return ready;
    const coverage=World.img(art.lockMask).then(image=>{
      const mask=new T.Texture(image);mask.channel=1;mask.anisotropy=4;mask.needsUpdate=true;return mask;
    });
    return ready=Promise.all(Object.entries(art.maps).map(async([name,uri])=>{
      const [image,height]=await Promise.all([World.img(uri),art.relief?.[name]?World.img(art.relief[name]):null]);
      const map=new T.Texture(image);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.needsUpdate=true;
      const fur=name.startsWith('doe-')||name.startsWith('hare-');
      const material=new T.MeshStandardMaterial({map,vertexColors:true,roughness:fur?.93:.81,side:T.DoubleSide,
        envMapIntensity:fur?.35:.46,emissiveMap:map,emissive:0xfff9ee,emissiveIntensity:fur?.15:.18});
      if(height){
        material.bumpMap=new T.Texture(height);material.bumpMap.anisotropy=4;material.bumpMap.needsUpdate=true;
        material.bumpScale=fur?(name.endsWith('main')?.0024:.00062):.00027;
      }
      if(fur){
        const locks=material.clone();locks.bumpMap=null;locks.alphaMap=await coverage;
        locks.alphaTest=.16;locks.alphaToCoverage=true;
        locks.onBeforeCompile=shader=>{
          // The interpolated normal points out of the coat even if the back of
          // a thin strand is visible. This keeps backlit tips from turning black.
          shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
            if(!gl_FrontFacing)normal=-normal;`).replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
            float edge=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.);
            reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.20,.18,.15)*edge;`);
        };
        lockMaterials.set(name,locks);
      }
      photos.set(name,image);materials.set(name,material);
    }));
  }
  function skinWeights(keys,u,indices){
    let i=0;while(i+1<keys.length&&u>=keys[i+1][0])i++;
    const [a,first]=keys[i],[b,last]=keys[Math.min(i+1,keys.length-1)];
    const w=b===a?0:ramp(a,b,u);
    return [[indices[first],indices[last],0,0],[1-w,w,0,0]];
  }
  // A lock grows from a barycentric point on a real skin triangle. Its roots,
  // tangents and morph deltas follow that triangle as the animal changes posture.
  function growCoat(desc,kind,cols,buffers,ids){
    const {xyz,colors,uv,indices,weights,idx}=buffers,count=desc.rows.length;
    const main=desc.map.endsWith('main'),ear=desc.map.includes('ear'),limb=/^[fh][LR]$/.test(desc.name);
    const deer=kind==='doe',base=xyz.length/3,coords=new Array(base*2).fill(-1),locks=[];
    const population=main?(deer?1650:1380):ear?140:limb?150:100;
    const seed=Array.from(desc.name).reduce((a,c)=>(Math.imul(a,33)+c.charCodeAt(0))>>>0,419);
    const random=seededRandom(seed),axis=v(),normal=v(),lay=v(),across=v(),delta=v();
    const root=v(),tip=v(),mid=v(),cross=v();
    function value(n){return v().fromArray(xyz,n*3);}
    for(let k=0;k<population;k++){
      const u=.025+random()*(main?.735:limb?.814:.92);
      const a=(k%3 ? random()*tau : (k%8?0:pi)+(random()-.5)*.40+tau)%tau;
      const ri=u*(count-1),ci=a*cols/tau,i=Math.floor(ri),j=Math.floor(ci),f=ri-i,g=ci-j;
      const n=i*(cols+1)+j,n1=n+cols+1;
      const corners=f+g<=1?[n,n1,n+1]:[n1+1,n+1,n1];
      const mix=f+g<=1?[1-f-g,f,g]:[f+g-1,1-f,1-g];
      const p0=value(corners[0]),p1=value(corners[1]),p2=value(corners[2]);
      root.copy(p0).multiplyScalar(mix[0]).addScaledVector(p1,mix[1]).addScaledVector(p2,mix[2]);
      const row=desc.rows[i],next=desc.rows[i+1];
      axis.set((next[0]+next[2])-(row[0]+row[2]),(row[1]+row[3])-(next[1]+next[3]),0).normalize();
      normal.crossVectors(p1.sub(p0),p2.sub(p0)).normalize();
      const radial=v((row[0]-row[2])*Math.cos(a),(row[3]-row[1])*Math.cos(a),2*row[4]*Math.sin(a));
      if(normal.dot(radial)<0)normal.negate();
      let strength=1;
      if(main){
        const throat=ramp(.34,.56,u)*(1-ramp(.65,.78,u)),q=(1-Math.cos(a))*.5;
        const angle=(deer?2.64:2.56)-throat*.80+.28*Math.sin(q*4.5+u*6);
        lay.set(Math.cos(angle),-Math.sin(angle),.09*Math.sin(a+u*9));
        strength=(.74+.26*throat+.29*q)*(1-.50*ramp(.64,.78,u));
      }else{
        lay.copy(axis);lay.y-=ear?.04:.20;strength=ear?.40:limb?.48:.73;
      }
      lay.addScaledVector(normal,-lay.dot(normal));
      if(lay.lengthSq()<.01)lay.copy(axis).addScaledVector(normal,-axis.dot(normal));
      lay.normalize();across.crossVectors(normal,lay).normalize();
      const length=(deer?.028:.015)*strength*(.55+1.05*random());
      const width=length*(.11+.075*random()),loft=length*(.18+.24*random());
      const curl=(random()-.5)*.31*length,lateral=(random()-.5)*width*.70;
      const tint=.96+random()*.12,lightTip=deer?1.17+.18*random():1.20+.24*random();
      root.addScaledVector(normal,-Math.min(.0008,length*.035));
      mid.copy(root).addScaledVector(lay,length*.54).addScaledVector(normal,loft*.61).addScaledVector(across,lateral);
      tip.copy(root).addScaledVector(lay,length).addScaledVector(normal,loft).addScaledVector(across,curl);
      const [boneIds,boneWeights]=skinWeights(desc.weights,u,ids),at=xyz.length/3;
      const texV=.5+.5*Math.cos(a);
      const rowStart=value(n),du=value(n1).sub(rowStart),dv=value(n+1).sub(rowStart);
      const alongU=lay.dot(du)*length/Math.max(.0000001,du.lengthSq())/(count-1);
      const alongV=lay.dot(dv)*length/Math.max(.0000001,dv.lengthSq())*(-.5*Math.sin(a)*tau/cols);
      for(const [p,w,h,bright] of [[root,-1,0,.78],[root,1,0,.80],[mid,-.76,.54,.99],[mid,.76,.54,1.05],[tip,0,1,lightTip]]){
        delta.copy(p).addScaledVector(across,width*w);
        xyz.push(delta.x,delta.y,delta.z);uv.push(sat(u+alongU*h),sat(texV+alongV*h));
        const l=tint*bright;colors.push(l*(deer?1.045:1.025),l,l*.968);
        coords.push(.5+.5*w,h);indices.push(...boneIds);weights.push(...boneWeights);
      }
      cross.crossVectors(value(at+1).sub(value(at)),value(at+2).sub(value(at)));
      if(cross.dot(normal)>0)idx.push(at,at+1,at+2,at+1,at+3,at+2,at+2,at+3,at+4);
      else idx.push(at,at+2,at+1,at+1,at+2,at+3,at+2,at+4,at+3);
      locks.push({at,corners,mix,normal:normal.clone()});
    }
    return {coords,locks};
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
    // Posed bounds in the animal's own coordinates, including the hoof/toe reach
    // and extended wings. The root carries the whole bound along the trail.
    const extents={doe:[.62,1.44],hare:[.22,.69],jay:[.09,.40],tit:[.045,.23]};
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
          const limb=/^[fh][LR]$/.test(desc.name),seat=limb?.22+.78*ramp(.06,.51,u):1;
          const x=lerp(ax,bx,q)+dx,y=lerp(ay,by,q),z=desc.z*seat+thick*Math.sin(angle);
          const light=near*(1-.085*q*q)*(limb&&kind==='doe'?1-.59*ramp(.91,.99,u):1);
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
      const shellIndices=idx.length;
      const fur=kind==='doe'||kind==='hare'
        ? growCoat(desc,kind,cols,{xyz,colors,uv,idx,weights,indices},ids) : null;
      const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
      geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
      if(fur){
        geo.setAttribute('uv1',new T.Float32BufferAttribute(fur.coords,2));
        geo.addGroup(0,shellIndices,0);geo.addGroup(shellIndices,idx.length-shellIndices,1);
      }
      if(desc.map==='hare-main' || desc.map==='doe-main'){
        const morph=[];
        for(let i=0;i<count;i++)for(let j=0;j<=cols;j++){
          const n=(i*(cols+1)+j)*3,u=i/(count-1),q=(1-Math.cos(tau*j/cols))*.5;
          if(kind==='hare'){
            const belly=(1-ramp(.31,.67,u))*q;
            morph.push(-.045*(1-ramp(.08,.54,u)),.068*belly,.008*Math.sin(tau*j/cols)*belly);
          }else{
            const flank=pulse(u,.10,.25,.41,.55);
            morph.push(-.007*flank,.007*flank*(1-q),xyz[n+2]*.075*flank);
          }
        }
        for(const {corners,mix} of fur.locks){
          const delta=[0,1,2].map(k=>corners.reduce((sum,n,j)=>sum+mix[j]*morph[n*3+k],0));
          for(let j=0;j<5;j++)morph.push(...delta);
        }
        geo.morphTargetsRelative=true;geo.morphAttributes.position=[new T.Float32BufferAttribute(morph,3)];
      }
      geo.setIndex(idx);geo.computeVertexNormals();
      if(fur){
        // Tiny ribbons inherit the surface normal for consistent lighting at grazing angles.
        for(const {at,normal} of fur.locks)for(let j=0;j<5;j++)geo.attributes.normal.setXYZ(at+j,normal.x,normal.y,normal.z);
      }
      const coat=materials.get(desc.map);
      const mesh=new T.SkinnedMesh(geo,fur?[coat,lockMaterials.get(desc.map)]:coat);
      mesh.name=desc.name;mesh.boundingSphere=posedBounds;mesh.castShadow=true;root.add(mesh);mesh.bind(skeleton,new T.Matrix4());
      const wisps=fur?fur.locks.filter((_,i)=>i%21===0).map(lock=>lock.at):[];
      parts.push({mesh,desc,cols,count,wisps});
    }
    return {root,bones,rest,parts,point};
  }
  function dot(parent,name,p,scale,colour,roughness=.85){
    const mesh=new T.Mesh(new T.SphereGeometry(1,12,8),new T.MeshStandardMaterial({color:colour,roughness}));
    mesh.name=name;mesh.position.copy(p);mesh.scale.copy(scale);parent.add(mesh);return mesh;
  }
  // Follow a closed browse trail. Advance in bouts; the unwrapped stride coordinate
  // determines the last and the next planting point, even when a leg is paused.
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
  function hermite(u,y0,y1,m0,m1){
    return lerp(y0,y1,smooth(u))+u*(1-u)*((1-u)*m0-u*m1);
  }
  function shortAngle(a,b,u){return a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*u;}
  function doePose(t){
    const cycle=Math.floor(t/30),s=t-cycle*30;
    const first=sat((s-1.29)/3.48),second=sat((s-18.5)/3.25);
    const walk=advance(first,0,2)+advance(second,0,2);
    const pace=pulse(first,0,.22,.74,1)+pulse(second,0,.22,.74,1);
    const stride=cycle*4+walk;
    const browse=pulse(s,4.65,7.15,12.85,14.3)+.94*pulse(s,22.0,24.45,27.9,29.65);
    const bite=pulse(s,7.25,7.55,7.72,8.0)+.78*pulse(s,10.15,10.39,10.61,10.96)+.84*pulse(s,25.35,25.60,25.86,26.18);
    const chewing=pulse(s,7.55,7.96,9.63,10.02)+pulse(s,10.6,11.06,15.0,15.53)+pulse(s,25.84,26.20,29.1,29.60);
    const chew=chewing*(.53+.47*Math.sin(7.3*t+.48*Math.sin(1.67*t)));
    const listen=pulse(s,14.0,14.7,16.5,17.1);
    return {stride,browse,chew,listen,pace,bite,neck:.08-1.29*browse+.12*listen-.074*bite,
      look:.26*listen-.13*browse+.046*Math.sin(t*1.07),
      pitch:-.025-.11*browse+.020*chew,
      earL:.22+.28*pulse(s,13.66,13.82,16.08,16.50)+.32*pulse(s,8.0,8.1,8.22,8.47),
      earR:-.17-.31*pulse(s,14.05,14.26,15.63,16.14)-.25*pulse(s,26.1,26.23,26.47,26.70)};
  }
  function trail(c){
    const a=c*tau/22;
    return {x:1.42*Math.sin(a),z:.76*(1-Math.cos(a)),
      yaw:-Math.atan2(.76*Math.sin(a),1.42*Math.cos(a))};
  }
  function planted(stride,phase,foot){
    const gait=stride+phase,step=Math.floor(gait),f=gait-step,stance=.72;
    function spot(n){
      const p=trail(n-phase+stance*.5),cs=Math.cos(p.yaw),sn=Math.sin(p.yaw);
      return [p.x+foot.x*cs+foot.z*sn,p.z-foot.x*sn+foot.z*cs];
    }
    const a=spot(step);
    if(f<=stance)return {x:a[0],z:a[1],lift:0,roll:0};
    const b=spot(step+1),u=(f-stance)/(1-stance),k=ease5(u);
    return {x:lerp(a[0],b[0],k),z:lerp(a[1],b[1],k),lift:.073*arc(u)*(1.22-.44*u),roll:.22*Math.sin(tau*u)*Math.sin(pi*u)**2};
  }
  // Planar two-link solve. The ankle target is terrain-relative. The only
  // out-of-plane rotation is the small lateral correction toward the planted hoof.
  function placeLeg(rig,key,target,bend,roll) {
    const {bones,rest}=rig,upper=bones[key],lower=bones[key+'k'],hoof=bones[key+'p'];
    const a=rest[key],b=rest[key+'k'],c=rest[key+'p'];
    const body=bones.body;
    const hip=a.clone().sub(rest.body).applyQuaternion(body.quaternion).add(body.position);
    const dx=target.x-hip.x,dy=target.y-hip.y,dz=target.z-hip.z;
    const vertical=Math.hypot(dy,dz),dist=Math.max(.001,Math.hypot(dx,vertical));
    const l1=a.distanceTo(b),l2=b.distanceTo(c),margin=.043*(l1+l2),straight=l1+l2-margin;
    // Approach full extension asymptotically to avoid a snapping knee at the reach limit.
    const reach=dist<=straight?dist:straight+margin*(-Math.expm1(-(dist-straight)/margin));
    const proj=Math.min(l1,Math.max(-l1,(l1*l1-l2*l2+reach*reach)/(2*reach)));
    const off=bend*Math.sqrt(Math.max(0,l1*l1-proj*proj)),kx=(dx*proj+vertical*off)/dist,ky=(-vertical*proj+dx*off)/dist;
    const invV=1/Math.max(.0001,vertical),knee=v(hip.x+kx,hip.y-ky*dy*invV,hip.z-ky*dz*invV);
    const first=new T.Quaternion().setFromUnitVectors(b.clone().sub(a).normalize(),knee.clone().sub(hip).normalize());
    const second=new T.Quaternion().setFromUnitVectors(c.clone().sub(b).normalize(),target.clone().sub(knee).normalize());
    upper.quaternion.copy(body.quaternion).invert().multiply(first);
    lower.position.copy(knee).sub(hip).applyQuaternion(first.clone().invert());
    lower.quaternion.copy(first).invert().multiply(second);
    hoof.position.copy(target).sub(knee).applyQuaternion(second.clone().invert());
    hoof.quaternion.copy(second).invert().multiply(new T.Quaternion().setFromAxisAngle(v(0,0,1),roll));
  }
  function deer(heightAt){
    const rig=makeRig('doe','林缘母鹿'),{root,bones:b,rest}=rig;
    for(const key of ['fL','fR','hL','hR']){
      for(const s of [-1,1]){
        const hoof=dot(b[key+'p'],'分趾蹄',v(.005,.011,s*.009),v(.024,.014,.0095),0x51483c);
        hoof.rotation.z=-.18;
      }
    }
    const nose=dot(b.poll,'鼻镜',rig.point(398,138,0).sub(rest.poll),v(.023,.015,.023),0x453a31,.49);
    nose.rotation.z=-.3;
    for(const side of [-1,1]){
      const eye=dot(b.poll,'眼',rig.point(371.4,109.2,side*15).sub(rest.poll),v(.011,.0075,.0045),0x2f2721,.28);
      const glint=dot(eye,'角膜反光',v(.18,.22,side*.85),v(.14,.12,.12),0xb6b8a6);
      glint.castShadow=false;
    }
    function update(t){
      const p=doePose(t),track=trail(p.stride),cs=Math.cos(track.yaw),sn=Math.sin(track.yaw);
      const ground=heightAt(track.x,track.z);
      root.position.set(track.x,ground,track.z);
      const slope=(dx,dz)=>Math.atan((heightAt(track.x+dx,track.z+dz)-heightAt(track.x-dx,track.z-dz))/(2*Math.hypot(dx,dz)));
      root.rotation.set(-slope(.16*sn,.16*cs),track.yaw,slope(.38*cs,-.38*sn),'YXZ');
      
      const weight=p.browse;
      b.body.position.copy(rest.body);b.body.position.x+=.039*weight;b.body.position.y-=.012+.040*weight;
      const gait=p.stride*tau,shift=p.pace*Math.sin(gait-.36);
      b.body.position.y+=.009*p.pace*Math.cos(2*gait+.31)+.0023*Math.sin(t*1.54);
      b.body.position.z+=.020*shift;
      b.body.rotation.set(.026*shift,.016*p.pace*Math.sin(gait+.41),-.053*weight+.015*shift,'YXZ');
      rig.parts[0].mesh.morphTargetInfluences[0]=.5+.5*Math.sin(t*1.63);
      b.neck.rotation.set(-.016*shift,p.look,p.neck-.026*p.pace*Math.cos(2*gait-.60),'YZX');
      b.poll.rotation.set(0,-.20*p.look,-.14-.25*weight+.035*p.chew+.019*p.pace*Math.cos(2*gait-.87));
      b.jaw.rotation.set(0,.023*p.chew*Math.cos(t*7.3),-.058*p.chew-.069*p.bite);
      b.earL.rotation.set(.12,p.earL,.15*weight-.095*p.listen);
      b.earR.rotation.set(-.11,p.earR,.27*weight-.11*p.listen);
      b.tail.rotation.x=.24*pulse(t%30,11.80,11.94,12.0,12.30);
      for(const [key,phase,sign] of [['hL',.20,-1],['fL',.03,1],['hR',.70,-1],['fR',.53,1]]){
        // At rest centre each stance on its own step; no foot is suspended.
        const foot=rest[key+'p'];
        const contact=planted(p.stride,phase,foot);
        const rx=contact.x-track.x,rz=contact.z-track.z;
        placeLeg(rig,key,v(rx,heightAt(contact.x,contact.z)-ground+foot.y+contact.lift,rz).applyQuaternion(root.quaternion.clone().invert()),sign,contact.roll);
      }
      return p;
    }
    return {...rig,update};
  }

  // Ground positions and timing of a short foraging circuit. A run of consecutive
  // bounds carries momentum through the landing. Isolated bounds start from rest.
  const hops=[
    [3.22,.69,.145,0,0],[3.91,.72,.175,.49,.008],[4.63,.71,.135,1.08,-.06],
    [10.42,.64,.105,1.48,-.19],[11.06,.68,.115,1.68,-.47],
    [14.55,.74,.155,1.49,-.75],[15.29,.78,.18,.98,-.89],[16.07,.70,.13,.38,-.83],
    [20.72,.69,.12,-.09,-.68],[21.41,.65,.10,-.36,-.45],[22.06,.65,.11,-.32,-.18]
  ];
  const harePlaces=hops.map(([,duration,,x,z],i)=>{
    const prev=hops[(i+hops.length-1)%hops.length],next=hops[(i+1)%hops.length];
    const ax=x-prev[3],az=z-prev[4],bx=next[3]-x,bz=next[4]-z;
    const l0=Math.hypot(ax,az),l1=Math.hypot(bx,bz);
    const heading=-Math.atan2(az/l0+bz/l1,ax/l0+bx/l1);
    const joined=Math.abs(hops[i][0]-prev[0]-prev[1])<.001;
    const speed=joined ? .48*Math.min(l0/prev[1],l1/duration) : 0;
    return {x,z,yaw:heading,vx:speed*Math.cos(heading),vz:-speed*Math.sin(heading)};
  });
  function hareTrack(step){return harePlaces[step%harePlaces.length];}
  function harePose(t){
    const clock=t%27;
    let n=0;while(n+1<hops.length&&clock>=hops[n+1][0])n++;
    const [start,duration,h]=hops[n],s=sat((clock-start)/duration);
    const a=hareTrack(n),b=hareTrack(n+1),toeOff=.24,landing=.75;
    const x=advance(s,a.x,b.x,a.vx*duration,b.vx*duration,toeOff,landing);
    const z=advance(s,a.z,b.z,a.vz*duration,b.vz*duration,toeOff,landing);
    const heading=-Math.atan2(b.z-a.z,b.x-a.x);
    const yaw=shortAngle(shortAngle(a.yaw,heading,ease5(s/.39)),b.yaw,ease5((s-.58)/.42));
    const flight=landing-toeOff,speed=4*h/flight;
    let up=0;
    if(s<.115)up=-.029*ease5(s/.115);
    else if(s<toeOff)up=hermite((s-.115)/(toeOff-.115),-.029,0,0,speed*(toeOff-.115));
    else if(s<landing){const air=(s-toeOff)/flight;up=4*h*air*(1-air);}
    else if(s<.85)up=hermite((s-landing)/(.85-landing),0,-.036,-speed*(.85-landing),0);
    else up=-.036*(1-ease5((s-.85)/.15));
    const push=pulse(s,.08,.27,.33,.53),reach=pulse(s,.43,.66,.77,.95);
    const gather=pulse(s,0,.115,.14,.27)+.84*pulse(s,.71,.85,.88,1);
    const upright=pulse(clock,6.3,7.35,9.1,10.0)+.75*pulse(clock,17.3,18.2,19.5,20.34);
    const earSweep=pulse(s,.13,.39,.49,.73)+.65*pulse(s,.71,.85,.88,1);
    return {x,z,yaw,step:n,s,up,gather,push,reach,upright,earSweep,airBlend:arc((s-toeOff)/flight),
      tuck:pulse(s,.30,.51,.62,.84),head:.077*Math.sin(.65*t)+upright*.24};
  }

  function hare(heightAt){
    const rig=makeRig('hare','林间野兔'),{root,bones:b,rest}=rig;
    for(const side of [-1,1]){
      const eye=dot(b.poll,'兔眼',rig.point(485,201,side*22).sub(rest.poll),v(.0082,.0085,.004),0x403229,.30);
      dot(eye,'眼部高光',v(.16,.26,side*.9),v(.12,.10,.10),0xadaca2);
    }
    for(const key of ['fL','fR','hL','hR']){
      const toe=b[key+'p'],fore=key[0]==='f';
      const paw=dot(toe,'覆毛的足',v(-.012,.007,0),v(fore?.022:.030,.010,.011),0x9d8a71);
      paw.rotation.z=-.10;
    }
    const whisk=new SurfaceLines(0x918671,.22);
    for(const side of [-1,1])for(let i=0;i<3;i++){
      const from=rig.point(505-i,225+i*.8,side*13).sub(rest.nose);
      whisk.add(from,from.clone().add(v(.012,-.001,side*.012)),from.clone().add(v(.035-i*.003,.005-i*.003,side*(.026+i*.002))));
    }whisk.finish(b.nose);
    function update(t){
      const p=harePose(t),start=hareTrack(p.step),end=hareTrack(p.step+1),cs=Math.cos(p.yaw),sn=Math.sin(p.yaw);
      const chord=lerp(heightAt(start.x,start.z),heightAt(end.x,end.z),p.s);
      const ground=lerp(heightAt(p.x,p.z),chord,p.airBlend);
      root.position.set(p.x,ground+p.up,p.z);root.rotation.y=p.yaw;
      b.body.position.copy(rest.body);b.body.position.y+=-.011*p.gather+.008*p.push-.024*p.reach+.002*Math.sin(t*2.15);
      b.body.rotation.z=.16*p.push-.29*p.tuck-.19*p.reach+.065*p.upright;
      rig.parts[0].mesh.morphTargetInfluences[0]=.83*p.tuck+.38*p.push+.22*p.reach;
      b.chest.rotation.z=-.50*p.push-.24*p.tuck-.21*p.reach+.18*p.upright;
      b.poll.rotation.set(0,p.head,.13*p.push+.16*p.tuck-.18*p.upright);
      // Ear tips yield after the spine extends, and recover after impact.
      const ears=harePose(t-.055),farEar=harePose(t-.084);
      const sniff=pulse(t%6.7,.57,.76,2.41,2.76);
      b.nose.position.y=rest.nose.y-rest.poll.y+.0019*sniff*Math.sin(t*19.4);
      b.earL.rotation.set(.11,-.22+.31*pulse(t%8.7,2.1,2.36,3.06,3.5),.29+1.13*ears.earSweep-.26*p.upright);
      b.earR.rotation.set(-.17,.10-.56*pulse(t%9.6,1.23,1.46,2.42,2.92),.52+1.01*farEar.earSweep-.47*p.upright);
      b.tail.rotation.z=-.18-.72*p.push+.24*p.reach;
      for(const key of ['fL','fR','hL','hR']){
        const front=key[0]==='f',lag=key[1]==='L'?0:.032,s=p.s-lag;
        const foot=rest[key+'p'];
        const launch=front?.045:.18,land=front?.82:.93;
        const free=ease5((s-launch)/.13)*(1-ease5((s-land+.12)/.12));
        const support=s<(launch+land)*.5?start:end;
        const fx=support.x+foot.x*Math.cos(support.yaw)+foot.z*Math.sin(support.yaw),
              fz=support.z-foot.x*Math.sin(support.yaw)+foot.z*Math.cos(support.yaw);
        const dx=fx-p.x,dz=fz-p.z;
        const planted=v(dx*cs-dz*sn,heightAt(fx,fz)-ground+foot.y-p.up,dx*sn+dz*cs);
        const arc=sat((s-launch)/(land-launch));
        const swing=v(foot.x+(front?-.046*p.push+.065*p.reach:-.112*p.push+.047*p.tuck),
          foot.y+(.050+.064*p.tuck)*Math.sin(pi*arc),foot.z);
        const target=planted.lerp(swing,free);
        if(free>0){
          const hip=rest[key].clone().sub(rest.body).applyQuaternion(b.body.quaternion).add(b.body.position);
          const reach=rest[key].distanceTo(rest[key+'k'])+rest[key+'k'].distanceTo(foot);
          const fromHip=target.clone().sub(hip);
          const length=fromHip.length(),limit=reach*1.03,soft=.06*reach;
          if(length>limit-soft){
            const desired=limit-soft*Math.exp(-(length-limit+soft)/soft);
            target.addScaledVector(fromHip,(desired/length-1)*free);
          }
        }
        placeLeg(rig,key,target,-1,front?-.28*p.reach+.12*p.gather:-.59*p.push+.22*p.tuck);
      }
      return p;
    }
    return {...rig,update};
  }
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
    return {u,height,open,load,brake,power,phase,turn,glance,legs,ring,unfurl,footTurn,contact,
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
    for(const [build,u,l,yaw] of [[deer,.236,.35,-.19],[hare,.284,.69,-.12]]){
      const site=terrain(ground,u,l,yaw),anchor=new T.Group();anchor.position.copy(site.centre);anchor.rotation.y=yaw;frame.add(anchor);
      const animal=build(site.heightAt);anchor.add(animal.root);
      const shadow=contacts(anchor,animal,site,build===deer);
      const metres=anchor.getWorldPosition(v()).distanceTo(w.camera.position);
      let previousScale=-1;
      w.tick.push(t=>{
        const scale=.5*w.renderer.domElement.height*w.camera.projectionMatrix.elements[5]/metres;
        if(scale!==previousScale){
          // Keep the baked coat at every scale. Individual guard hairs are added
          // progressively as the lens resolves them, in their fixed seeded order.
          const fraction=ramp(7,43,scale*(build===deer?1:.72));
          for(const {mesh} of animal.parts){
            const [skin,locks]=mesh.geometry.groups;
            mesh.geometry.setDrawRange(0,skin.count+9*Math.round(fraction*locks.count/9));
          }
          previousScale=scale;
        }
        animal.update(t);shadow();
      });
    }
    const birds=[smallBird('jay'),smallBird('tit')];
    for(const bird of birds)frame.add(bird.root);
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
    for(const {mesh,desc,cols,count,wisps} of rig.parts){
      const im=photos.get(desc.map),attr=mesh.geometry.attributes.position,order=mesh.geometry.index.array;
      const swap=order[1]===cols+1;
      const vertices=[];
      for(let i=0;i<=bands;i++){
        const row=Math.round((count-1)*i/bands);
        for(let j=0;j<=sides;j++){
          const col=Math.round(cols*j/sides),index=row*(cols+1)+col;
          vtx.fromBufferAttribute(attr,index);
          const morph=mesh.geometry.morphAttributes.position?.[0];
          if(morph)vtx.addScaledVector(v().fromBufferAttribute(morph,index),mesh.morphTargetInfluences[0]);
          mesh.applyBoneTransform(index,vtx).applyMatrix4(mesh.matrixWorld);
          vertices.push([vtx.x,vtx.y-.022*vtx.z,vtx.z+.022*vtx.y,row/(count-1)*im.width,
            (.5-.5*Math.cos(tau*col/cols))*im.height]);
        }
      }
      if(zoom>2 && wisps.length){
        const mq=mesh.geometry.morphAttributes.position?.[0],tmp=v();
        const project=n=>{
          vtx.fromBufferAttribute(attr,n);
          if(mq)vtx.addScaledVector(tmp.fromBufferAttribute(mq,n),mesh.morphTargetInfluences[0]);
          mesh.applyBoneTransform(n,vtx).applyMatrix4(mesh.matrixWorld);
          return [vtx.x,vtx.y-.022*vtx.z,vtx.z+.022*vtx.y];
        };
        for(const n of wisps){
          const strand=[project(n),project(n+2),project(n+4)];
          triangles.push({strand,depth:strand[1][2],colour:desc.map.startsWith('hare')?'rgba(186,164,134,.52)':'rgba(157,125,88,.47)'});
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
    for(const {a,b,d,im,strand,colour} of triangles){
      if(strand){c.beginPath();c.moveTo(strand[0][0],strand[0][1]);c.quadraticCurveTo(strand[1][0],strand[1][1],strand[2][0],strand[2][1]);c.lineWidth=.0009;c.strokeStyle=colour;c.stroke();continue;}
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
    if(!canvasRigs)canvasRigs={doe:deer(()=>0),hare:hare(()=>0),birds:[smallBird('jay'),smallBird('tit')]};
    const rigs=canvasRigs;
    for(const [rig,x] of [[rigs.doe,894],[rigs.hare,959]]){
      rig.update(t);drawRig(c,rig,x,ground(x),12,visible);
    }
    const twigs=[[815,368],[842,363],[872,356]];
    for(let i=0;i<2;i++){
      const rig=rigs.birds[i],p=perchPose(t,i),a=twigs[i],b=twigs[i+1];
      const sag=p.contact*(1+.18*p.load)*(i?.13:.27)-12*p.ring;
      const x=lerp(a[0],b[0],p.u),y=lerp(a[1],b[1],p.u)-12*(p.height+p.footTurn)+sag;
      rig.root.rotation.y=p.turn;rig.animate(t,p);drawRig(c,rig,x,y,12,visible);
    }
  }
  return {prepare,mount,drawCanvas,doePose,harePose,perchPose};
})();
