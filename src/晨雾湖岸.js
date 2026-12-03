const LakeReeds=(()=>{
  const {T,v}=World;
  let loading;
  function materials(){
    if(!loading)loading=Promise.all([World.texture(WangyuanAssets.reedSurvey.sprays),World.texture(WangyuanAssets.reedSurvey.leaf)]).then(([sprays,blade])=>({
      blade,flowers:new T.MeshBasicMaterial({map:sprays,vertexColors:true,side:T.DoubleSide,alphaTest:.2,alphaToCoverage:true})
    }));
    return loading;
  }
  // Bend each photographed lateral spray along its own 3D branch. Six source
  // shapes share an atlas and a draw call, including in the reflected view.
  function addSpray(data,start,end,kind,bow,yaw) {
    const axis=end.clone().sub(start),length=axis.length();
    const horizontal=v(Math.cos(yaw),0,Math.sin(yaw));
    horizontal.addScaledVector(axis,-horizontal.dot(axis)/axis.lengthSq()).normalize();
    const width=length*WangyuanAssets.reedSurvey.aspects[kind];
    const first=data.pos.length/3;
    for(let j=0;j<=7;j++)for(let k=0;k<=2;k++){
      const f=j/7,s=k*.5,offset=(s-.5)*width,centre=start.clone().addScaledVector(axis,f);
      centre.y+=bow*Math.sin(Math.PI*f)+(.5-Math.abs(s-.5))*.045*width;
      centre.addScaledVector(horizontal,offset*(.87+.13*f));
      data.pos.push(centre.x,centre.y,centre.z);
      data.uv.push((kind%3+.006+.988*s)/3,1-(Math.floor(kind/3)+.994-.988*f)/2);
      const lit=.77+.21*f+.10*(s-.5);
      data.color.push(lit*1.08,lit*1.02,lit*.90);
      if(j&&k){const n=first+3*j+k;data.idx.push(n-4,n-3,n,n-4,n,n-1);}
    }
  }

  function mesh(sprays,material){
    const feathers=new T.BufferGeometry();
    feathers.setAttribute('position',new T.Float32BufferAttribute(sprays.pos,3));
    feathers.setAttribute('uv',new T.Float32BufferAttribute(sprays.uv,2));
    feathers.setAttribute('color',new T.Float32BufferAttribute(sprays.color,3));feathers.setIndex(sprays.idx);
    return new T.Mesh(feathers,material);
  }
  async function bank(w,frame,ground){
    const random=seededRandom(651019),straw={pos:[],uv:[],color:[],idx:[]},blade=[],colour=[],index=[];
    // Colonies are confined to moist microdepressions. Exposed gravel remains
    // visible between them, and the plants rise from the same ground as the rocks.
    for(let i=0;i<34;i++){
      const u=.045+.92*random(),l=.63+.32*random(),height=.18+.44*random();
      for(let j=0;j<15+Math.floor(height*25);j++){
        const root=ground(u+(random()-.5)*.023,l+(random()-.5)*.18),h=height*(.42+.83*random());
        const angle=6.283*random(),dx=Math.cos(angle),dz=Math.sin(angle);
        const dry=random(),tint=new T.Color().setHSL(.145+.058*random(),.27+random()*.11,.36+.13*dry);
        for(let leaf=0;leaf<3;leaf++){
          const a=angle+leaf*2.09+.25*random(),nx=Math.cos(a),nz=Math.sin(a),len=h*(.52+.53*random()),first=blade.length/3;
          for(let k=0;k<=6;k++){
            const f=k/6,width=.017*h*Math.sin(Math.PI*f)**.65,reach=len*f;
            for(const sign of [-1,1]){
              blade.push(root.x+nx*reach-nz*width*sign,root.y-.009+len*(.88*Math.sin(f*1.84)-.35*f*f)+width*(sign+.4),root.z+nz*reach+nx*width*sign);
              const light=.69+.36*f;colour.push(tint.r*light,tint.g*light,tint.b*light);
            }
            if(k){const n=first+2*k;index.push(n-2,n-1,n,n-1,n+1,n);}
          }
        }
        if(j%3===0){
          const foot=root.clone().add(v(dx*.05*h,.20*h,dz*.05*h)),top=root.clone().add(v(dx*.24*h,.94*h,dz*.24*h));
          const first=blade.length/3;
          for(const q of [foot,top]){
            blade.push(q.x-.004*h,q.y,q.z,q.x+.004*h,q.y,q.z);
            for(let side=0;side<2;side++)colour.push(.38,.33,.19);
          }
          index.push(first,first+1,first+2,first+1,first+3,first+2);
          for(let n=0;n<5;n++){
            const phi=angle+n*2.40,start=top.clone().add(v(0,n*.028*h,0)),end=start.clone().add(v(Math.cos(phi)*h*.10,(.11+.02*n)*h,Math.sin(phi)*h*.10));
            addSpray(straw,start,end,Math.floor(random()*6),h*.024,phi+.5);
          }
        }
      }
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(blade,3));g.setAttribute('color',new T.Float32BufferAttribute(colour,3));g.setIndex(index);g.computeVertexNormals();
    const blades=new T.Mesh(g,new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.87}));
    blades.receiveShadow=true;frame.add(blades);
    const heads=mesh(straw,(await materials()).flowers);frame.add(heads);
  }
  return {materials,addSpray,mesh,bank};
})();

// This module is loaded by the lake page only. The other five resting scenes use their original builders.
(() => {
  const {T,v}=World;

  function wetStone(material) {
    const m=material.clone();
    m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 bankPos; varying vec3 bankNormal;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvec4 localRock=vec4(transformed,1.);vec3 rockN=normal;\n#ifdef USE_INSTANCING\nlocalRock=instanceMatrix*localRock;rockN=mat3(instanceMatrix)*rockN;\n#endif\nbankPos=(modelMatrix*localRock).xyz;bankNormal=normalize(mat3(modelMatrix)*rockN);');
      shader.fragmentShader='varying vec3 bankPos; varying vec3 bankNormal;\n'+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        float shoreTrace=.074+.018*sin(13.*bankPos.x+3.2*sin(7.*bankPos.z))+.007*sin(bankPos.z*29.);
        float dry=smoothstep(shoreTrace-.021,shoreTrace+.034,bankPos.y);
        float grain=dot(diffuseColor.rgb,vec3(.22,.66,.12));
        float moss=smoothstep(.12,.68,bankNormal.y)*smoothstep(.018,.135,grain)*dry;
        diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.53,.63,.63),diffuseColor.rgb,dry);
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.87,1.25,.78)+vec3(.006,.014,.004),moss*.73);`)
        .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(.22,roughnessFactor,dry);');
    };
    m.customProgramCacheKey=()=>'lake-wet-stone-v1';return m;
  }

  function floatingLeaves(w,frame) {
    const water=w.scene.children.find(node=>node.isWater);
    const centres=[[1.70,-4.03],[2.04,-4.23],[1.58,-4.51],[-2.48,-5.01],[-2.35,-5.87],[.78,-6.9]];
    const paper=document.createElement('canvas');paper.width=192;paper.height=320;
    const c=paper.getContext('2d'),rng=seededRandom(41576),pigment=c.createImageData(192,320);
    for(let y=0;y<320;y++)for(let x=0;x<192;x++){
      const i=4*(x+y*192),u=x/191,t=y/319;
      const value=18*(Nature.field(x*.054,y*.048)-.49)+22*(Nature.field(x*.014+18,y*.017)-.49)+(rng()-.5)*9;
      const rim=Math.pow(Math.abs(u*2-1),3)*12;
      pigment.data.set([157+value-rim+5*t,118+value-rim,64+value*.60-rim*.37,255],i);
    }
    c.putImageData(pigment,0,0);
    function vein(points,ink,width){
      c.strokeStyle=ink;c.lineWidth=width;c.beginPath();c.moveTo(...points[0]);
      c.quadraticCurveTo(...points[1],...points[2]);c.stroke();
    }
    vein([[95,320],[100,185],[97,0]],'#c5aa70',1.8);
    for(const sign of [-1,1])for(let k=0;k<11;k++){
      const y=64+k*23+sign*4,reach=78+12*rng();
      vein([[96,y],[96+sign*42,y-11],[96+sign*reach,y-41]],'rgba(199,176,117,.76)',1.05);
      for(let j=1;j<=3;j++){const x=96+sign*(j*17);
        vein([[x,y-j*4.8],[x+sign*12,y-j*4.8-6],[x+sign*21,y-j*4.8-17]],'rgba(105,90,52,.42)',.6);
      }
    }
    const map=new T.CanvasTexture(paper);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
    const xyz=[],uv=[],index=[];
    for(let i=0;i<=33;i++)for(let j=0;j<=10;j++){
      const t=i/33,s=j/5-1,span=.020*Math.pow(Math.max(.0001,Math.sin(Math.PI*Math.pow(t,.90))),.82);
      const width=span*(1+.078*Math.sin(t*101+2*s)+.062*s);
      const curl=.00055*s*s+.0033*Math.pow(t,6)-.0005*Math.sin(Math.PI*t);
      xyz.push(.0024*Math.sin(t*4.2)+s*width,curl,.044-.097*t);uv.push((s+1)/2,t);
      if(i&&j){const n=i*11+j;index.push(n-12,n-11,n,n-12,n,n-1);}
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();
    const flat=v(0,1,0),surface=v(),spin=new T.Quaternion();
    const colours=[0xf0eee2,0xe2d6b2,0xd7c09a,0xd2ccab];
    centres.forEach(([x,z],i)=>{
      const mat=new T.MeshStandardMaterial({map,color:colours[i%4],side:T.DoubleSide,roughness:.79,envMapIntensity:.27});
      const leaf=new T.Mesh(g,mat);frame.add(leaf);const phase=w.rng()*6.283;
      w.tick.push(t=>{
        const px=x+.065*Math.sin(t*.34+phase),pz=z+.038*Math.cos(t*.41+phase),yaw=phase+.12*Math.sin(t*.46+phase);
        const [h,sx,sy]=LakeWater.attachment(px,-pz,t);leaf.position.set(px,h+.0008,pz);
        surface.set(-sx,1,sy).normalize();spin.setFromAxisAngle(flat,yaw);
        leaf.quaternion.setFromUnitVectors(flat,surface).multiply(spin);
        water.material.uniforms.floaters.value[i].set(px,-pz,Math.cos(yaw),Math.sin(yaw));
      });
    });
  }

  function instanced(geo,material,poses) {
    const result=new T.InstancedMesh(geo,material,poses.length),obj=new T.Object3D();
    poses.forEach(([x,y,z,sx,sy,sz,angle],i)=>{
      obj.position.set(x,y,z);obj.scale.set(sx,sy,sz);obj.rotation.z=angle;
      obj.updateMatrix();result.setMatrixAt(i,obj.matrix);
    });
    result.computeBoundingSphere();return result;
  }

  // A panicle has a bent rachis, fine lateral sprays and narrow, pointed spikelets.
  function reedClump(w,frame,x,z,spread,count,hero,materials) {
    const sprays={pos:[],uv:[],color:[],idx:[]};
    const r=w.rng,clump=new T.Group();
    clump.position.set(x,-.11,z);frame.add(clump);
    const shoots=[],hairs=[],vertices=[],colors=[],uv=[],indices=[];
    let perch;
    for(let i=0;i<count;i++){
      const anchor=hero&&i===0;
      const bx=anchor?-.23:(r()-.5)*spread,bz=anchor?.16:(r()-.5)*spread*.9;
      const h=anchor?1.15:.56+r()*.88;
      const lean=(r()-.56)*.35;
      const at=t=>v(bx+lean*t*t,h*t,bz+.10*t*t);
      for(let j=1;j<=5;j++)shoots.push(...at((j-1)/5).toArray(),...at(j/5).toArray());
      for(let j=0;j<3;j++){
        const root=at(.23+.19*j+r()*.06),yaw=r()*Math.PI*2,len=.23+r()*.32,base=vertices.length/3;
        const dx=Math.cos(yaw),dz=Math.sin(yaw),color=new T.Color().setHSL(.16+r()*.06,.14,.66+r()*.16);
        for(let k=0;k<=8;k++){
          const u=k/8,half=.0135*Math.pow(Math.sin(Math.PI*u),.72),twist=.18+u*(.68+.42*Math.sin(i+j));
          const mid=root.clone().add(v(dx*len*u,len*(.76*Math.sin(2.6*u)-.64*u*u),dz*len*u));
          for(const sign of [-1,0,1]){
            vertices.push(mid.x-dz*half*sign*Math.cos(twist),mid.y+half*sign*Math.sin(twist)+(sign===0?half*.34:0),mid.z+dx*half*sign*Math.cos(twist));
            const light=sign===0?1.18:sign<0?.81:1;colors.push(color.r*light,color.g*light,color.b*light);
            uv.push(.5+.49*sign,.01+.98*u);
          }
          if(k){const n=base+k*3;indices.push(n-3,n,n+1,n-3,n+1,n-2,n-2,n+1,n+2,n-2,n+2,n-1);}
        }
      }
      if(!anchor && i%3===0)continue;
      const tip=at(1),height=.14+r()*.112,arc=.044+r()*.073;
      const crown=t=>tip.clone().add(v(arc*t*t,height*t-.032*t*t,.016*t));
      if(anchor){
        // Keep the contact point and the flexible side spray in one local frame.
        const branch=new T.Group();branch.position.copy(crown(.78));clump.add(branch);
        const support=t=>v(-.171*t,.124*Math.sin(t*1.72),.149*t);
        const stem=[],awns=[],seeds=[];
        for(let j=1;j<=13;j++){
          const a=support((j-1)/13),b=support(j/13);stem.push(...a.toArray(),...b.toArray());
          if(j<3)continue;
          const side=j%2?1:-1,angle=2.399*j,len=.009+.009*(.5+.5*Math.sin(j*2.14));
          const end=b.clone().add(v(side*.007+.004*Math.cos(angle),len,.006*Math.sin(angle)));
          stem.push(...b.toArray(),...end.toArray());
          seeds.push([end.x,end.y+.002,end.z,.00085,.0048,.0010,-side*.60]);
          for(let k=-1;k<=1;k++)awns.push(end.x,end.y+.002,end.z,end.x+.005*side+.002*k,end.y+.011+.001*k,end.z+.002*k);
        }
        const tip=support(1);
        stem.push(tip.x-.006,tip.y-.001,tip.z-.003,tip.x+.012,tip.y+.001,tip.z+.005);
        seeds.push([tip.x+.001,tip.y-.0006,tip.z,.0014,.0052,.0012,-1.30]);
        branch.add(segments(stem,0xaf9d72,.90),segments(awns,0xd3c39d,.70));
        branch.add(instanced(new T.SphereGeometry(1,7,6),new T.MeshStandardMaterial({color:0xb49b70,roughness:.88}),seeds));
        perch={branch,tip};
        w.tick.push(t=>{
          const p=LakeWildlife.dragonPose(t),clock=t%23;
          const ring=age=>age>0?Math.exp(-6*age)*Math.sin(19*age):0;
          branch.rotation.z=.030*(1-p.air)+.018*ring(clock-3.45)-.012*ring(clock-13.04);
        });
      }
      const local=seededRandom(16381+Math.round((bx+3)*10000)+i*31);
      for(let j=1;j<=8;j++){
        const u=(j-.35)/9;hairs.push(...crown(Math.max(0,u-1/9)).toArray(),...crown(u).toArray());
        for(let k=0;k<3;k++){
          const a=j*2.40+k*2.07+.36*local(),base=crown(u),rad=(.028+.049*(1-u))*(.73+.53*local());
          const mid=base.clone().add(v(Math.cos(a)*rad*.50,.016+.024*u,Math.sin(a)*rad*.52));
          const end=mid.clone().add(v(Math.cos(a+.19)*rad*.86,.079*u-.073*(1-u)+.021*(local()-.5),Math.sin(a+.19)*rad*.75));
          hairs.push(...base.toArray(),...mid.toArray());
          const variant=Math.floor(local()*6);
          LakeReeds.addSpray(sprays,mid,end,variant,.013+.022*(1-u),a*.63+.71*local());
          if(j<7 && (k+j)%3!==0){
            const fork=mid.clone().lerp(end,.31),tip=fork.clone().add(v(.027*Math.cos(a+.8),.021*u-.036*(1-u),.034*Math.sin(a+.8)));
            LakeReeds.addSpray(sprays,fork,tip,(variant+2)%6,.010,a+1.34);
          }
        }
      }
    }
    function segments(points,color,opacity) {
      const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(points,3));
      return new T.LineSegments(g,new T.LineBasicMaterial({color,transparent:opacity<1,opacity}));
    }
    const stems=new T.InstancedMesh(new T.CylinderGeometry(.80,1,1,6,1,true),
      new T.MeshStandardMaterial({color:0xb0a477,roughness:.79}),shoots.length/6);
    const transform=new T.Object3D(),vertical=v(0,1,0),a=v(),b=v(),axis=v();
    for(let i=0;i<stems.count;i++){
      a.fromArray(shoots,i*6);b.fromArray(shoots,i*6+3);axis.subVectors(b,a);
      const width=.0027*(1-.13*(i%5));
      transform.position.copy(a).lerp(b,.5);transform.scale.set(width,axis.length(),width);
      transform.quaternion.setFromUnitVectors(vertical,axis.normalize());transform.updateMatrix();stems.setMatrixAt(i,transform.matrix);
    }
    clump.add(stems,segments(hairs,0xb5a782,.50));
    clump.add(LakeReeds.mesh(sprays,materials.flowers));
    const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();
    const leaf=new T.MeshStandardMaterial({map:materials.blade,vertexColors:true,side:T.DoubleSide,roughness:.72,envMapIntensity:.50});
    leaf.onBeforeCompile=s=>{
      s.vertexShader='varying vec2 bladeUV;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbladeUV=uv;');
      s.fragmentShader='varying vec2 bladeUV;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float mid=abs(bladeUV.x-.5);float veins=.5+.5*cos(6.283185*(mid*7.+.40*bladeUV.x));
        diffuseColor.rgb*=.91+.09*veins;diffuseColor.rgb+=vec3(.035,.046,.012)*exp(-mid*56.);`);
      s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`float alongBlade=sin(3.14159*bladeUV.y);
        outgoingLight+=diffuseColor.rgb*vec3(.23,.26,.14)*(.42+.58*alongBlade);
        #include <opaque_fragment>`);
    };clump.add(new T.Mesh(geo,leaf));
    const phase=r()*6.28;
    w.tick.push(t=>{clump.rotation.z=.026*Math.sin(t*.82+phase)+.009*Math.sin(t*1.67+phase);clump.rotation.x=.008*Math.cos(t*.77+phase);});
    return {clump,perch};
  }

  const buildLake=World.builders.lake;
  World.builders.lake=async w=>{
    await Promise.all([buildLake(w),LakeAnatomy.prepare(),ForestAnimals.prepare(),LakeWater.prepare()]);
    const skyDome=w.scene.children.find(obj=>obj.geometry?.type==='SphereGeometry' && obj.material?.map);
    if(skyDome){
      const radiance=skyDome.material.map.clone();
      radiance.mapping=T.EquirectangularReflectionMapping;radiance.needsUpdate=true;
      w.scene.environment=radiance;w.scene.environmentIntensity=.33;
    }
    w.scene.traverse(obj=>{
      if(obj.isMesh && obj.material?.isMeshStandardMaterial)obj.material=wetStone(obj.material);
    });
    const direction=w.camera.getWorldDirection(new T.Vector3()),frame=new T.Group();
    frame.rotation.y=Math.atan2(-direction.x,-direction.z);w.scene.add(frame);
    floatingLeaves(w,frame);
    const materials=await LakeReeds.materials();
    reedClump(w,frame,-2.68,-4.2,.58,11,false,materials);
    reedClump(w,frame,3.40,-5.47,.66,17,false,materials);
    const {perch}=reedClump(w,frame,1.91,-3.43,.42,15,true,materials);
    LakeWildlife.herons(w,frame);
    LakeWildlife.dragonfly(w,perch.branch,perch.tip);
  };
})();
