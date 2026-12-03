(() => {
  const {T,v,sky,texture,pbr,model,mesh,specimen,instances,points,softParticle,shadows,sea}=World;
  // Map the sphere capture onto a ground plane and a depth-varying stand of vegetation.
  // The ground has a real distance from the observer, so plants receive the correct parallax.
  async function habitat(w,key,viewU,eye,twilight) {
    const tex=await texture(WangyuanAssets[key]),g=new T.SphereGeometry(1,320,160),p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),theta=Math.atan2(z,x);
      const treeDistance=twilight?155:11+8*(.5+.5*Math.sin(3*theta+1.3));
      const skyDepth=T.MathUtils.smoothstep(y,twilight?.12:.32,twilight?.22:.70);
      const shell=treeDistance+skyDepth*190;
      const dist=y<-.006?Math.min(shell,eye/-y):shell;
      p.setXYZ(i,x*dist,y*dist,z*dist);
    }
    p.needsUpdate=true;g.computeBoundingSphere();
    const mat=new T.MeshBasicMaterial({map:tex,side:T.BackSide,fog:false});
    const clock={value:0};
    mat.onBeforeCompile=s=>{
      s.uniforms.habitatTime=clock;
      s.vertexShader='uniform float habitatTime; varying vec3 habitatPosition;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
          habitatPosition=position;
          float canopy=smoothstep(1.,5.,position.y)*(1.-smoothstep(17.,40.,length(position)));
          transformed.x+=canopy*.026*sin(habitatTime*.83+position.z*.42);
          transformed.z+=canopy*.016*cos(habitatTime*.69+position.x*.74);`);
      s.fragmentShader='varying vec3 habitatPosition;\n'+s.fragmentShader.replace('#include <map_fragment>',twilight?`#include <map_fragment>
        float above=smoothstep(-.015,.13,normalize(habitatPosition).y);
        diffuseColor.rgb*=mix(vec3(.31,.40,.48),vec3(.54,.48,.56),above);
        float dusk=exp(-abs(normalize(habitatPosition).y)*7.);
        diffuseColor.rgb+=vec3(.080,.027,.010)*above*dusk;`:`#include <map_fragment>
        float l=dot(diffuseColor.rgb,vec3(.21,.71,.08));
        diffuseColor.rgb=mix(vec3(l),diffuseColor.rgb,.78)*vec3(.75,.86,.82);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.43,.54,.49),.08*smoothstep(3.,22.,length(habitatPosition)));`);
    };
    const dome=mesh(w,g,mat,0,eye,0);dome.frustumCulled=false;dome.renderOrder=-40;mat.depthWrite=false;
    const dir=v(-Math.cos(viewU*2*Math.PI),0,Math.sin(viewU*2*Math.PI));
    const site=new T.Group();site.rotation.y=Math.atan2(-dir.x,-dir.z);w.scene.add(site);
    w.camera.fov=twilight?50:49;w.look(v(0,eye,0),v(dir.x*20,eye-(twilight?1.0:.4),dir.z*20));
    w.tick.push(t=>{clock.value=t;});return site;
  }
  function bambooCulms(w,site){
    const r=w.rng;
    const bark=document.createElement('canvas');bark.width=176;bark.height=256;const c=bark.getContext('2d');
    const im=c.createImageData(176,256);
    for(let y=0;y<256;y++)for(let x=0;x<176;x++){
      const n=Nature.field(x*.16,y*.018),f=Nature.noise(x*.87,y*.087),node=Math.exp(-Math.pow((y-7)/4,2));
      const scuff=Nature.clamp((Nature.field(x*.11+5,y*.13)-.57)*4),k=(y*176+x)*4;
      im.data[k]=52+n*46+f*14+scuff*34+node*30;
      im.data[k+1]=80+n*45+f*10+scuff*20+node*15;im.data[k+2]=46+n*33+scuff*19;im.data[k+3]=255;
    }
    c.putImageData(im,0,0);const map=new T.CanvasTexture(bark);map.wrapT=map.wrapS=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;map.repeat.set(1,19);
    const mat=new T.MeshStandardMaterial({map,roughness:.45,metalness:0,envMapIntensity:.3});
    const rings=[];for(let j=0;j<19;j++){
      const y=j/19,rad=.077*(1-.68*y);
      rings.push(new T.Vector2(rad,y*8),new T.Vector2(rad*1.13,y*8+.013),new T.Vector2(rad*1.05,y*8+.027),new T.Vector2(rad,(j+1)/19*8-.013));
    }
    const geo=new T.LatheGeometry(rings,12),count=64,culms=new T.InstancedMesh(geo,mat,count),temp=new T.Object3D();
    for(let i=0;i<count;i++){
      const side=i%2?1:-1,z=1.6-r()*20,x=side*(1.55+r()*6+Math.max(0,-z)*.09);
      temp.position.set(x,-.18,z);temp.rotation.set((r()-.5)*.14,r()*6,(r()-.5)*.24);
      temp.scale.setScalar(.62+r()*.7);temp.updateMatrix();culms.setMatrixAt(i,temp.matrix);
    }
    culms.castShadow=true;site.add(culms);
    const vertices=[],leafColors=[],idx=[];
    const joints=[];
    for(let i=0;i<41;i++){
      const side=i%2?1:-1,base=v(side*(2.1+r()*2.4),2.4+r()*2.1,-1-r()*11);
      let prev=base;
      for(let j=1;j<9;j++){
        const t=j/8,tip=base.clone().add(v(-side*t*(.9+r()*.42),-.30*t*t+.14*Math.sin(t*3),t*.38));
        joints.push(prev.x,prev.y,prev.z,tip.x,tip.y,tip.z);
        for(let k=0;k<3;k++){
          const len=.17+r()*.18,lean=v((r()-.65)*.26,-len*.48,(r()-.5)*.31);
          lean.x-=side*.14;const end=tip.clone().add(lean),mid=tip.clone().lerp(end,.47);mid.y+=.028;
          const edge=v(.015+r()*.016,.004,.010+r()*.009),index=vertices.length/3;
          const col=new T.Color().setHSL(.245+r()*.045,.38,.19+r()*.15);
          for(const q of [tip,mid.clone().add(edge),mid.clone().add(v(0,.010,0)),mid.clone().sub(edge),end]){
            vertices.push(q.x,q.y,q.z);leafColors.push(col.r,col.g,col.b);
          }
          idx.push(index,index+1,index+2,index,index+2,index+3,index+1,index+4,index+2,index+2,index+4,index+3);
        }prev=tip;
      }
    }
    const foliage=new T.BufferGeometry();foliage.setAttribute('position',new T.Float32BufferAttribute(vertices,3));foliage.setAttribute('color',new T.Float32BufferAttribute(leafColors,3));foliage.setIndex(idx);foliage.computeVertexNormals();
    const cluster=new T.Group();cluster.add(new T.Mesh(foliage,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.49})));
    const stems=new T.BufferGeometry();stems.setAttribute('position',new T.Float32BufferAttribute(joints,3));cluster.add(new T.LineSegments(stems,new T.LineBasicMaterial({color:0x4b6141})));
    site.add(cluster);w.tick.push(t=>{cluster.rotation.z=.011*Math.sin(t*.88);cluster.position.x=.023*Math.sin(t*.73);});

  }
  World.builders.bamboo=async w=>{
    const [site,fern,stones]=await Promise.all([habitat(w,'rainforest_trail',.73,1.45,false),model('fern_02'),model('rock_moss_set_01')]);
    w.sun.position.set(-2.3,7,-4);w.sun.intensity=1.38;bambooCulms(w,site);
    for(let variant=0;variant<3;variant++){
      const plant=specimen(fern,variant),[m,clock]=World.windMaterial(plant.material,.21);plant.material=m;
      w.tick.push(t=>{clock.value=t;});
      const list=[];for(let i=0;i<23;i++){const z=1-w.rng()*17;list.push([(i%2?1:-1)*(1.05+w.rng()*3.8+Math.max(0,-z)*.15),-.035,z,.34+w.rng()*.58,w.rng()*6.28]);}
      site.add(instances(w,plant,list));
    }
    for(let i=0;i<4;i++){const rock=specimen(stones,i);site.add(rock);rock.position.set((i%2?1:-1)*(1.5+w.rng()*2),-.16,-1.4-i*2);rock.scale.setScalar(.35+w.rng()*.42);rock.rotation.y=w.rng()*6;}
    const n=290,data=new Float32Array(n*6),g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(data,3).setUsage(T.DynamicDrawUsage));
    const rain=new T.LineSegments(g,new T.LineBasicMaterial({color:0xd5e3dc,transparent:true,opacity:.32,depthWrite:false}));rain.frustumCulled=false;site.add(rain);
    const drops=Array.from({length:n},()=>[w.rng()*14-7,w.rng()*7,w.rng()*17-15,w.rng()]);
    w.tick.push(t=>{for(let i=0;i<n;i++){const [x,y,z,p]=drops[i],h=7-((y+t*(2.5+p*1.8))%7),xx=x-h*.10;data.set([xx,h,z,xx+.019,h-.13-p*.08,z],i*6);}g.attributes.position.needsUpdate=true;});
  };
  World.builders.meadow=async w=>{
    const [site,grass]=await Promise.all([habitat(w,'sunset_meadow_path',.57,1.04,true),model('grass_medium_01')]);
    site.updateMatrixWorld(true);
    w.sun.position.set(-9,3,-5);w.sun.color.set(0xffc69b);w.sun.intensity=.74;
    for(let variant=0;variant<3;variant++){
      const tuft=specimen(grass,variant),[m,clock]=World.windMaterial(tuft.material,.24);
      m.color.multiplyScalar(.85);m.transparent=false;m.alphaTest=.35;m.depthWrite=true;tuft.material=m;w.tick.push(t=>{clock.value=t;});
      const list=[];for(let i=0;i<110;i++){
        const z=3-w.rng()*19,x=(i%2?1:-1)*(1.4+w.rng()*6);
        if(Math.abs(v(x,0,z).applyMatrix4(site.matrixWorld).z)<1.15)continue;
        list.push([x,-.025,z,.12+w.rng()*.20,w.rng()*6.28]);
      }site.add(instances(w,tuft,list));
    }
    const n=40,ids=Array.from({length:n},()=>[w.rng()*13-6.5,.22+w.rng()*1.9,-1-w.rng()*12,w.rng()*6.28]);
    const mask=softParticle();
    for(let i=0;i<n;i++){
      const [x,y,z,p]=ids[i], m=new T.SpriteMaterial({map:mask,color:i%3?0xffde78:0xcce78c,blending:T.AdditiveBlending,transparent:true,depthWrite:false});
      const insect=new T.Sprite(m);site.add(insect);
      w.tick.push(t=>{insect.position.set(x+.38*Math.sin(.64*t+p),y+.22*Math.sin(.85*t+2*p),z+.13*Math.cos(t+p));const s=.027+.057*(.5+.5*Math.sin(t*1.3+p));insect.scale.setScalar(s);m.opacity=.53+.33*Math.sin(t*1.3+p);});
    }
  };

  async function headland(w){
    const stone=await pbr('rock_face_03',1);
    // An eroded limestone mass cut through by a meandering sea cave.
    // The contour is a closed isosurface, including the shaded underside of the arch.
    const N=58;
    const arch=new Wangyuan3D.MarchingCubes(N,stone,false,false,50000);
    arch.isolation=0;
    for(let z=0;z<N;z++)for(let y=0;y<N;y++)for(let x=0;x<N;x++){
      const a=2*x/N-1,b=2*y/N-1,c=2*z/N-1;
      const fold=Nature.field(a*4+c*2+10,b*4.1-c*.7);
      const grit=Nature.noise(a*24+b*5,b*18+c*11);
      const erosion=.24*(fold-.47)+.056*(grit-.5);
      const crest=.04-.26*a+.24*Math.sin(a*4.7+.68)+.12*c;
      const outer=1-Math.pow(Math.abs(a/.92),2.9)-Math.pow(Math.abs((b+.12-crest)/.88),2.4)-Math.pow(Math.abs(c/.70),2.7)+erosion*2.2;
      const dx=(a+.17+.073*Math.sin(c*3.1)+.048*Math.sin(b*8.))/.36,dy=(b+.67-.08*c)/.86;
      arch.field[x+N*(y+N*z)]=Math.min(outer,Math.sqrt(dx*dx+dy*dy)-1+erosion*.6);
    }
    arch.update();arch.scale.set(8.4,5.7,4.3);arch.position.set(7.5,3.02,-24);
    arch.castShadow=true;arch.receiveShadow=true;w.scene.add(arch);
    stone.color.set(0xe4c3a3);stone.normalScale.set(.64,.64);
    stone.onBeforeCompile=s=>{
      s.vertexShader='varying vec3 rockLocal;varying vec3 rockNormal;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrockLocal=position;rockNormal=normal;');
      s.fragmentShader='varying vec3 rockLocal;varying vec3 rockNormal;\n'+s.fragmentShader.replace('#include <map_fragment>',`
        vec3 axes=pow(abs(normalize(rockNormal)),vec3(5.));axes/=max(.0001,axes.x+axes.y+axes.z);
        vec3 p=rockLocal*vec3(3.5,2.4,1.8);
        vec3 albedo=texture2D(map,p.zy).rgb*axes.x+texture2D(map,p.xz).rgb*axes.y+texture2D(map,p.xy).rgb*axes.z;
        float damp=smoothstep(-.61,-.22,rockLocal.y);
        float bedding=.88+.15*smoothstep(-.25,.35,sin(rockLocal.y*61.+rockLocal.x*3.8+1.5*sin(rockLocal.x*5.+rockLocal.z*2.)));
        albedo=albedo*bedding+vec3(.042,.023,.009);
        diffuseColor.rgb*=albedo*mix(vec3(.58,.67,.64),vec3(1.08,.98,.85),damp);`);
    };
    // Tri-planar albedo has no UV seam at the cave. Use the geometric normal on its inner wall.
    stone.normalMap=null;
  }

  World.builders.coast=async w=>{
    const [,sand]=await Promise.all([sky(w,'qwantani_sunset_puresky',2.16,.96),pbr('damp_beach_sand',1)]);
    const cliff=await model('coastal_cliff_02');
    w.camera.fov=53;w.look(v(-1.2,2.85,12),v(1,.58,-20));w.camera.far=16000;
    w.sun.position.set(-16,9,4);w.sun.color.set(0xffc998);w.sun.intensity=1.7;w.scene.fog=new T.FogExp2(0xd9c0a3,.0024);
    const ground=new T.PlaneGeometry(125,90,120,97);ground.rotateX(-Math.PI/2);
    const pos=ground.attributes.position;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),z=pos.getZ(i);pos.setY(i,.072*(z-3.7)+.135*Math.sin(x*.31+z*.11)+.042*Math.sin(x*.88));
    }
    ground.computeVertexNormals();sand.map.repeat.set(48,35);sand.normalMap.repeat.copy(sand.map.repeat);sand.roughness=.57;
    const clock={value:0};sand.onBeforeCompile=shader=>{
      shader.uniforms.tideTime=clock;shader.vertexShader='varying vec3 beach;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbeach=position;');
      shader.fragmentShader='varying vec3 beach;uniform float tideTime;\n'+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        float edge=.065+.067*sin(tideTime*.73+beach.x*.27)+.025*sin(beach.x*1.4+tideTime*.62);
        float wet=1.-smoothstep(.10,.48,beach.y);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.67,.71,.75),wet);
        float lace=abs(sin(beach.x*6.+sin(beach.z*8.+tideTime))+cos(beach.z*10.-tideTime*.5));
        float rim=exp(-abs(beach.y-edge)*93.);float froth=exp(-abs(beach.y-edge+.03)*24.)*exp(-lace*8.);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.83,.71),clamp((rim*.58+froth*.62)*(.32+.66*abs(sin(beach.x*19.7+beach.z*24.6+sin(beach.z*11.)))),0.,.89));`);
    };w.tick.push(t=>{clock.value=t;});
    mesh(w,ground,sand);
    const surf=sea(w,13000,13000,0,0,-20,0x27565a,3.5,v(-.37,.16,-.9));surf.material.uniforms.distortionScale.value=1.45;
    const rock=specimen(cliff);instances(w,rock,[[-36,-2,-31,8.0,1.12],[-46,-1.4,-40,8.2,1.35],[42,-3.1,-52,7.0,1.93]]);
    const [stones]=await Promise.all([model('rock_moss_set_01'),headland(w)]);
    for(let i=0;i<4;i++){
      const piece=specimen(stones,i);piece.material=piece.material.clone();piece.material.color.set(0xc4b6a4);
      const rockList=[];for(let j=0;j<4;j++){const side=j%2?1:-1;rockList.push([side*(4.6+w.rng()*12),-.51+w.rng()*.12,4-w.rng()*18,.65+w.rng()*.85,w.rng()*6.28]);}
      instances(w,piece,rockList);
    }
    shadows(w,v(1,0,-12),48);
  };

  function underwaterAtmosphere(w) {
    // Integrate illuminated water along the actual visible ray, stopping at geometry.
    const target=new T.WebGLRenderTarget(1,1,{depthBuffer:true,type:T.HalfFloatType});
    target.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);
    const fs=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const u={frame:{value:target.texture},depthMap:{value:target.depthTexture},clock:{value:0},invProjection:{value:w.camera.projectionMatrixInverse},eyeToWorld:{value:w.camera.matrixWorld}};
    const mat=new T.ShaderMaterial({uniforms:u,depthTest:false,depthWrite:false,
      vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`varying vec2 st;uniform sampler2D frame,depthMap;uniform mat4 invProjection,eyeToWorld;uniform float clock;
      void main(){
        vec3 base=texture2D(frame,st).rgb;float depth=texture2D(depthMap,st).r;
        vec4 hit=invProjection*vec4(st*2.-1.,depth*2.-1.,1.);vec3 local=hit.xyz/hit.w;
        vec3 dir=normalize((eyeToWorld*vec4(normalize(local),0.)).xyz);vec3 eye=eyeToWorld[3].xyz;
        float dist=min(length(local),45.),stepLen=dist/14.,scatter=0.;
        for(int i=0;i<14;i++){
          vec3 p=eye+dir*((float(i)+.5)*stepLen);
          vec2 q=p.xz+vec2(.54,-.30)*(6.-p.y);
          float phase=sin(q.x*.68+sin(q.y*.38+clock*.12)*1.35)+.60*sin(q.y*.73+q.x*.3-clock*.19);
          float beam=exp(-phase*phase*5.)*(.7+.3*sin(q.x*.91-q.y*.53+clock*.16));
          scatter+=beam*exp(-.095*(float(i)+.5)*stepLen)*stepLen;
        }
        vec3 trans=exp(-vec3(.048,.022,.018)*dist);
        float skyLight=smoothstep(-.14,.65,dir.y);
        vec3 sea=mix(vec3(.023,.18,.20),vec3(.31,.65,.60),skyLight);
        vec3 color=base*trans+sea*(1.-trans)+vec3(.047,.068,.053)*scatter*.32;
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`});
    fs.add(new T.Mesh(new T.PlaneGeometry(2,2),mat));
    const sz=new T.Vector2();
    w.composite=t=>{
      w.renderer.getDrawingBufferSize(sz);
      if(target.width!==sz.x||target.height!==sz.y)target.setSize(sz.x,sz.y);
      u.clock.value=t;w.renderer.setRenderTarget(target);w.renderer.render(w.scene,w.camera);
      w.renderer.setRenderTarget(null);w.renderer.render(fs,ortho);
    };
  }
  function seaFans(w){
    const positions=[],normals=[],colors=[],r=w.rng;
    const up=v(0,1,0),axis=v(0,0,1);
    function stem(start,end,rad,tip,color){
      const dir=end.clone().sub(start).normalize(),a=new T.Vector3().crossVectors(dir,axis).normalize(),b=new T.Vector3().crossVectors(dir,a);
      const sides=5;
      for(let j=0;j<sides;j++){
        const angle=j*Math.PI*2/sides,ang2=(j+1)*Math.PI*2/sides;
        const n=a.clone().multiplyScalar(Math.cos(angle)).addScaledVector(b,Math.sin(angle));
        const m=a.clone().multiplyScalar(Math.cos(ang2)).addScaledVector(b,Math.sin(ang2));
        for(const [p,d,sz] of [[start,n,rad],[end,n,tip],[start,m,rad],[end,n,tip],[end,m,tip],[start,m,rad]]){
          positions.push(p.x+d.x*sz,p.y+d.y*sz,p.z+d.z*sz);normals.push(d.x,d.y,d.z);colors.push(color.r,color.g,color.b);
        }
      }
    }
    function branch(p,angle,len,level,color) {
      const end=p.clone().add(v(Math.cos(angle)*len,Math.sin(angle)*len,(r()-.5)*len*.50));
      stem(p,end,len*.11,len*.075,color);
      if(level>0){
        branch(end,angle-.20-r()*.29,len*(.70+r()*.12),level-1,color);
        branch(end,angle+.17+r()*.34,len*(.66+r()*.15),level-1,color);
      }
    }
    for(const [x,y,z,size,color] of [[-3.4,.05,1.4,.68,0xc68c6d],[3.35,.30,1.4,.66,0xb97565],[4.5,.57,-3,.67,0xbe8c78],[-5,.3,-2.2,.79,0xa67576],[-2.7,-.15,-4.2,.56,0xb98370]]){
      for(let i=0;i<4;i++)branch(v(x,y,z),.92+i*.4,size*(.65+r()*.25),5,new T.Color(color));
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));const mo=mesh(w,g,new T.MeshStandardMaterial({vertexColors:true,roughness:.79,side:T.DoubleSide}));mo.castShadow=true;
  }

  World.builders.reef=async w=>{
    const [turtle,reef,boulders,floorMat]=await Promise.all([model('turtle'),model('coastal_cliff_02'),model('rock_moss_set_01'),pbr('coral_ground_02',1)]);
    w.scene.background=new T.Color(0x4a9fae);w.scene.children.find(o=>o.isHemisphereLight).intensity=1.75;w.scene.fog=new T.FogExp2(0x4f9fa7,.025);
    w.sun.position.set(-6,13,-5);w.sun.color.set(0xd2eee7);w.sun.intensity=2.0;
    w.camera.far=147;w.camera.fov=47;w.look(v(0,3.5,6.0),v(.3,1.64,-5));
    const clock={value:0};w.tick.push(t=>{clock.value=t;});
    const bottom=new T.PlaneGeometry(132,145,96,98);bottom.rotateX(-Math.PI/2);const p=bottom.attributes.position;
    for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i);p.setY(i,-.32+.63*Math.sin(x*.21+z*.09)+.51*Math.cos(z*.24)+.19*Math.sin(x*.54+z*.48));}
    bottom.computeVertexNormals();floorMat.map.repeat.set(48,55);floorMat.normalMap.repeat.copy(floorMat.map.repeat);floorMat.color.set(0x9bbdad);World.causticMaterial(floorMat,clock,.70);mesh(w,bottom,floorMat);
    const stone=specimen(reef);stone.material=stone.material.clone();stone.material.color.set(0x8fa99a);World.causticMaterial(stone.material,clock,.56);
    const reefPieces=[];for(let i=0;i<14;i++){
      reefPieces.push([(i%2?1:-1)*(7+w.rng()*12),-.9,-12-w.rng()*26,1.0+w.rng()*1.6,w.rng()*6.28]);
    }
    instances(w,stone,reefPieces);
    for(let j=0;j<4;j++){
      const rock=specimen(boulders,j);rock.material=rock.material.clone();
      rock.material.color.set(0x92b4a2);World.causticMaterial(rock.material,clock,.64);
      const places=[];
      for(let k=0;k<6;k++)places.push([(k%2?1:-1)*(3.4+w.rng()*7),-.72,-w.rng()*16,.80+w.rng()*1.6,w.rng()*6.28]);
      instances(w,rock,places);
    }
    seaFans(w);underwaterAtmosphere(w);
    const animal=turtle.children.find(o=>o.isMesh)||turtle.getObjectByProperty('isMesh',true);
    const geo=animal.geometry=animal.geometry.clone();const pos=geo.attributes.position,normal=geo.attributes.normal;
    const positions=new Float32Array(pos.count*3),normals=new Float32Array(normal.count*3),joints=[];
    for(let i=0;i<pos.count;i++){
      positions.set([pos.getX(i),pos.getY(i),pos.getZ(i)],i*3);
      normals.set([normal.getX(i),normal.getY(i),normal.getZ(i)],i*3);
    }
    for(let i=0;i<pos.count;i++){
      const j=3*i,x=positions[j],z=positions[j+2];
      const weight=T.MathUtils.smoothstep(Math.abs(x),.36,.86)*T.MathUtils.smoothstep(z,.08,.32);
      if(weight>0)joints.push([i,x<0?-1:1,weight]);
    }
    animal.material=animal.material.clone();animal.material.metalness=0;animal.material.roughness=.66;animal.material.color.setRGB(1.05,1.06,.96);
    World.causticMaterial(animal.material,clock,.32);turtle.scale.setScalar(1.57);w.scene.add(turtle);animal.castShadow=true;
    w.tick.push(t=>{
      turtle.position.set(-1.35+2.15*Math.sin(t*.093),2.07+.18*Math.sin(t*.57),-1.55+.28*Math.cos(t*.24));
      turtle.rotation.set(-.08+.09*Math.sin(t*.78),1.15+.36*Math.sin(t*.13),.28+.12*Math.sin(t*.67));
      for(const [i,sign,weight] of joints){
        const j=3*i,angle=sign*weight*(.13+.54*Math.sin(t*1.7+.26*sign)),co=Math.cos(angle),si=Math.sin(angle),x=positions[j]-.34*sign,y=positions[j+1];
        pos.setXYZ(i,.34*sign+x*co-y*si,x*si+y*co,positions[j+2]);
        normal.setXYZ(i,normals[j]*co-normals[j+1]*si,normals[j]*si+normals[j+1]*co,normals[j+2]);
      }pos.needsUpdate=true;normal.needsUpdate=true;
    });
    const fish=new T.InstancedMesh(new T.SphereGeometry(1,12,8),new T.MeshStandardMaterial({color:0x9dbfbc,roughness:.49,metalness:.25}),30);
    const tails=new T.InstancedMesh(new T.ConeGeometry(1,1,3),fish.material,30);w.scene.add(fish,tails);
    const data=Array.from({length:30},()=>[w.rng()*4.1,w.rng()*1.4,w.rng()*3,w.rng()*.65+.55]),tmp=new T.Object3D();
    w.tick.push(t=>{data.forEach(([x,y,z,s],i)=>{
      const xx=6-((t*.30+4)%16)+x,yy=2.1+y+.10*Math.sin(t+i);
      tmp.position.set(xx,yy,-7-z);tmp.scale.set(.23*s,.07*s,.059*s);tmp.rotation.set(0,.12*Math.sin(t*4+i),0);tmp.updateMatrix();fish.setMatrixAt(i,tmp.matrix);
      tmp.position.x+=.23*s;tmp.rotation.z=Math.PI/2;tmp.scale.set(.10*s,.16*s,.02*s);tmp.updateMatrix();tails.setMatrixAt(i,tmp.matrix);
    });fish.instanceMatrix.needsUpdate=true;tails.instanceMatrix.needsUpdate=true;});
    fish.frustumCulled=tails.frustumCulled=false;
    const particles=Array.from({length:110},()=>[w.rng()*16-8,w.rng()*7,-w.rng()*19,w.rng()]);
    points(w,particles.length,new T.PointsMaterial({color:0xd1ece5,map:softParticle(),size:.035,opacity:.52,depthWrite:false,transparent:true}),(array,t)=>particles.forEach(([x,y,z,phase],i)=>array.set([x+.24*Math.sin(t*.25+phase*6),(y+t*.055)%7,z],i*3)));
    shadows(w,v(1,.4,-4),17);
  };
})();
