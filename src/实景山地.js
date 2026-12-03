(() => {
  const {T,v,sky,img,texture,pbr,mesh,points,softParticle,shadows}=World;
  async function alps(w,observer){
    const a=WangyuanAssets.alps;
    const [heights,ground,detail]=await Promise.all([img(a.height),texture(a.color),texture(WangyuanAssets.alpineDetail)]);
    const canvas=document.createElement('canvas');canvas.width=heights.width;canvas.height=heights.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(heights,0,0);
    const {data}=ctx.getImageData(0,0,canvas.width,canvas.height),n=canvas.width;
    function elevation(u,vv) {
      const x=Math.max(0,Math.min(n-1.001,u*n-.5)),y=Math.max(0,Math.min(n-1.001,vv*n-.5));
      const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
      function at(i,j){const k=(i+j*n)*4;return data[k]*256+data[k+1];}
      return (at(ix,iy)*(1-fx)+at(ix+1,iy)*fx)*(1-fy)+(at(ix,iy+1)*(1-fx)+at(ix+1,iy+1)*fx)*fy;
    }
    const base=elevation(...observer)+155;
    const ox=(observer[0]-.5)*a.meters,oz=(observer[1]-.5)*a.meters;
    const g=new T.PlaneGeometry(a.meters,a.meters,620,620);g.rotateX(-Math.PI/2);
    const pos=g.attributes.position;
    for(let i=0;i<pos.count;i++){
      const u=pos.getX(i)/a.meters+.5, vv=pos.getZ(i)/a.meters+.5;
      const height=elevation(u,vv);
      pos.setXYZ(i,pos.getX(i)-ox,height-base,pos.getZ(i)-oz);
    }
    g.computeVertexNormals();g.computeBoundingSphere();
    const mat=new T.MeshBasicMaterial({map:ground});
    mat.onBeforeCompile=s=>{
      s.uniforms.detailMap={value:detail};
      s.vertexShader='varying vec3 snowyNormal; varying float summit;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsnowyNormal=normal;summit=position.y;');
      s.fragmentShader='varying vec3 snowyNormal; varying float summit; uniform sampler2D detailMap;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec2 uvD=(vec2(vMapUv.x,1.-vMapUv.y)*48.-vec2(11.,12.))/vec2(12.,9.);
        float inside=smoothstep(0.,.012,min(min(uvD.x,1.-uvD.x),min(uvD.y,1.-uvD.y)));
        vec3 aerial=texture2D(detailMap,vec2(uvD.x,1.-uvD.y)).rgb;
        diffuseColor.rgb=mix(diffuseColor.rgb,aerial,inside);
        vec3 n=normalize(snowyNormal);
        float l=dot(diffuseColor.rgb,vec3(.24,.63,.13));
        float cover=smoothstep(.42,.98,n.y+.12*l+.00006*summit);
        float sun=max(dot(n,normalize(vec3(-.62,.49,-.48))),0.);
        vec3 powder=mix(vec3(.34,.44,.55),vec3(.93,.90,.84),sun)*(.71+.49*sqrt(max(l,0.)));
        diffuseColor.rgb=mix(diffuseColor.rgb,powder,cover*.94);`);
    };
    mesh(w,g,mat);w.scene.fog=new T.FogExp2(0xbacddd,.00013);
  }
  // Short bends in the marsh edge have real depth. From a grazing lens their feet
  // meet their own reflection at different distances, along with the exposed shingle.
  async function valleySpits(w,frame,rockSource){
    const map=await World.texture(WangyuanAssets.valleyRush);
    const rng=seededRandom(34112),blades=[],texcoords=[],triangles=[],stones=[];
    const patches=WangyuanAssets.woodBank.rushSites;
    for(const [u,range,length,height,kind] of patches){
      const az=.33+.4*u,mid=range*Math.tan((.523-az)*Math.PI*2);
      const sweep=rng()-.5,bend=rng()*6.28;
      for(let strip=0;strip<2;strip++){
        const n=26,first=blades.length/3,span=length*(strip===0?1:.66),atlas=(kind+strip)%4;
        for(let j=0;j<=n;j++){
          const s=j/n,x=(s-.5)*span;
          const shoulders=Math.min(1,s*6,(1-s)*4.5);
          const rise=shoulders*(.71+.19*Math.sin(6.28*s+bend)+.18*Math.sin(s*15.8-bend)+.09*Math.cos(s*26.+bend));
          const z=-range+x*sweep+1.2*Math.sin(s*4.8+bend)+strip*.77;
          const h=height*(strip===0?.84:1.12)*rise;
          blades.push(mid+x+strip*.61,-.067,z,mid+x+strip*.61+.14*h,h-.042,z-.09*h);
          const tu=(atlas+.012+.976*s)/4;texcoords.push(tu,.018,tu,.986);
          if(j){const k=first+2*j;triangles.push(k-2,k-1,k+1,k-2,k+1,k);}
        }
      }
      for(let j=0;j<(kind===1?4:1);j++){
        const x=(rng()-.48)*length*1.12,sz=.075+.25*Math.pow(rng(),2);
        stones.push([mid+x,-sz*.54,-range+x*sweep+1.28+2.05*rng(),sz,rng()*6.283]);
      }
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(blades,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(texcoords,2));g.setIndex(triangles);g.computeVertexNormals();
    const rush=new T.Mesh(g,new T.MeshBasicMaterial({map,color:0xe7e5d0,side:T.DoubleSide,alphaTest:.30,fog:false}));
    rush.material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.214,.17),.075);`);
    };
    rush.name='谷口临水草汀';frame.add(rush);
    const proto=World.specimen(rockSource,1);
    const fringe=World.instances(w,proto,stones);fringe.name='谷岸碎石';fringe.castShadow=false;
    frame.add(fringe);
  }

  World.builders.lake=async w=>{
    const [environment,stones]=await Promise.all([texture(WangyuanAssets.shudu_lake),World.model('rock_moss_set_01')]);
    const dome=new T.Mesh(new T.SphereGeometry(1200,160,80),new T.MeshBasicMaterial({map:environment,side:T.BackSide,fog:false}));
    dome.position.y=1.75;w.scene.add(dome);
    const u=.523,dir=v(-Math.cos(u*2*Math.PI),0,Math.sin(u*2*Math.PI));
    w.camera.fov=LakeSpur.fov;w.camera.near=.08;w.camera.far=3500;w.look(v(0,1.68,0),dir.clone().multiplyScalar(20).add(v(0,2.68,0)));
    w.scene.fog=new T.FogExp2(0xc6d1ca,.0016);
    dome.rotateOnWorldAxis(dir.clone().cross(v(0,1,0)).normalize(),-.031);
    const frame=new T.Group();frame.rotation.y=Math.atan2(-dir.x,-dir.z);w.scene.add(frame);
    frame.name='近岸实测石组';LakeDaylight.mount(w,frame,dome);
    await LakeWater.create(w,frame);
    // Shore placements have a stable seed independent of the wave spectrum.
    w.rng=seededRandom(3034673110);
    for(const [i,x,z,size] of [[0,2.65,-4.5,.70],[3,3.4,-5.4,.43],[1,-3.3,-5.2,.51]]){
      const rock=World.specimen(stones,i);rock.name='湖岸岩样';rock.scale.setScalar(size);rock.position.set(x,-size*.45,z);rock.rotation.y=i*1.77;frame.add(rock);
    }
    const opposite=new T.Group();opposite.name='后景 · 珍妮湖盆';opposite.position.z=-LakeSpur.setback;
    frame.add(opposite);await valleySpits(w,opposite,stones);
    // Two shelves break the waterline at different depths. Lower pieces expose
    // only their backs; the live surface clips and reflects those same meshes.
    const shelf=frame.children.filter(o=>o.name==='湖岸岩样');
    const gravelRandom=seededRandom(41702);
    for(const [cx,cz,reach,count] of [[-2.81,-5.39,.95,14],[2.90,-4.86,.69,10]]){
      for(let i=0;i<count;i++){
        const p=gravelRandom(),side=cx<0?1:-1,jitter=(gravelRandom()-.5)*.38;
        const size=.045+(.24*(1-p)+.09)*gravelRandom();
        const rock=shelf[i%shelf.length].clone();rock.name='浅滩露石';
        rock.scale.set(size*(1.28+.62*gravelRandom()),size*.83,size*(.87+.36*gravelRandom()));
        rock.position.set(cx+side*p*reach+jitter,-size*(.29+.35*gravelRandom()),cz-.58*p+.39*jitter);
        rock.rotation.set(.18*(gravelRandom()-.5),gravelRandom()*6.28,.28*(gravelRandom()-.5));frame.add(rock);
      }
    }
    // Thin, irregular bands of morning vapour sit between the viewer and the far shore.
    const tile=document.createElement('canvas');tile.width=400;tile.height=50;const c=tile.getContext('2d'),im=c.createImageData(400,50);
    for(let y=0;y<50;y++)for(let x=0;x<400;x++){
      const k=(y*400+x)*4,n=Nature.field(x*.023+2,y*.078);
      im.data[k]=218;im.data[k+1]=225;im.data[k+2]=213;im.data[k+3]=130*Math.sin(Math.PI*x/400)**2*Math.sin(Math.PI*y/50)**2*n;
    }
    c.putImageData(im,0,0);const picture=new T.CanvasTexture(tile);picture.colorSpace=T.SRGBColorSpace;
    for(const [xx,zz,ww,hh] of [[-55,-155,115,5],[47,-210,180,6.8]]){
      const fog=new T.Sprite(new T.SpriteMaterial({map:picture,transparent:true,depthWrite:false,opacity:.18}));fog.scale.set(ww,hh,1);frame.add(fog);
      w.tick.push(t=>fog.position.set(xx+Math.sin(t*.075)*6,hh*.52,zz));
    }
  };

  function hut(w,site,wood,snow){
    const group=new T.Group();site.add(group);group.position.set(7.5,-2.05,-28);group.rotation.y=.52;
    function part(geo,mat,x,y,z){
      const m=new T.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;group.add(m);return m;
    }
    const timber=new T.MeshStandardMaterial({color:0x533c2c,roughness:.93});
    const dark=new T.MeshStandardMaterial({color:0x342d2c,roughness:.87}),stone=new T.MeshStandardMaterial({color:0x737570,roughness:.97});
    part(new T.BoxGeometry(7.2,.79,5.55),stone,0,.03,0);
    part(new T.BoxGeometry(6.9,2.8,5.25),wood,0,1.73,0);
    const gable=new T.Shape();gable.moveTo(-3.45,0);gable.lineTo(3.45,0);gable.lineTo(0,2.05);gable.closePath();
    part(new T.ExtrudeGeometry(gable,{depth:5.25,bevelEnabled:false}),wood,0,3.12,-2.625);
    const slope=Math.atan2(2.05,3.45), roofLength=4.57;
    for(const sign of [-1,1]){
      const xx=sign*1.88;
      part(new T.BoxGeometry(roofLength,.21,6.19),timber,xx,4.08,0).rotation.z=-sign*slope;
      part(new T.BoxGeometry(roofLength+.04,.21,6.23),snow,xx,4.24,0).rotation.z=-sign*slope;
      for(let j=0;j<8;j++)part(new T.BoxGeometry(.24,.24,.48),timber,sign*3.42,2.94,-2.61+j*.75);
    }
    part(new T.BoxGeometry(.60,1.62,.65),stone,1.32,4.97,-1.16);
    part(new T.BoxGeometry(.77,.14,.81),dark,1.32,5.80,-1.16);
    part(new T.BoxGeometry(.74,.09,.78),snow,1.32,5.92,-1.16);
    const amber=new T.MeshStandardMaterial({color:0xc59455,emissive:0xffb457,emissiveIntensity:.70,roughness:.3});
    for(const [x,y,width,height] of [[-2.15,1.68,1.14,1.02],[1.72,1.70,1.2,1.06],[0,3.68,.70,.57]]){
      part(new T.BoxGeometry(width+.20,height+.22,.14),dark,x,y,2.64);
      part(new T.BoxGeometry(width,height,.11),amber,x,y,2.72);
      part(new T.BoxGeometry(.055,height,.11),timber,x,y,2.80);part(new T.BoxGeometry(width,.052,.11),timber,x,y,2.80);
      part(new T.BoxGeometry(width+.28,.10,.28),snow,x,y-height*.5-.10,2.72);
    }
    part(new T.BoxGeometry(.93,1.88,.16),wood,-.39,1.20,2.66);
    part(new T.BoxGeometry(.12,.034,.09),dark,-.05,1.23,2.79);
    for(let j=0;j<16;j++){
      const log=part(new T.CylinderGeometry(.108,.122,.70,11),timber,-3.61-(j%3)*.18,.43+Math.floor(j/3)*.18,-1.38+(j%2)*.04);
      log.rotation.x=Math.PI/2;
    }
    part(new T.BoxGeometry(1.51,.18,.79),timber,-.38,.34,2.98);
    part(new T.BoxGeometry(1.58,.10,.71),snow,-.39,.45,3.01);
    const mask=World.softParticle();
    for(let i=0;i<12;i++){
      const mist=new T.Sprite(new T.SpriteMaterial({map:mask,color:0xe1e5e7,transparent:true,depthWrite:false}));group.add(mist);
      w.tick.push(t=>{const p=(t*.12+i/12)%1;mist.position.set(1.32+p*p*2.8,5.95+p*3.7,-1.16-.24*p);mist.scale.setScalar(.28+p*1.55);mist.material.opacity=.16*Math.sin(Math.PI*p);});
    }
  }
  async function firs(w,site) {
    const map=await texture(WangyuanAssets.twigAtlas);
    const material=new T.MeshStandardMaterial({map,alphaTest:.29,side:T.DoubleSide,roughness:.91,vertexColors:true});
    const vertices=[],uv=[],colors=[],indices=[];
    function twig(origin,direction,width,sag,light) {
      const side=v(-direction.z,0,direction.x).normalize().multiplyScalar(width*.5);
      const n=vertices.length/3;
      for(let j=0;j<3;j++){
        const t=j*.5,center=origin.clone().addScaledVector(direction,t);
        center.y-=Math.sin(t*Math.PI)*sag;
        for(const sign of [-1,1]){
          const p=center.clone().addScaledVector(side,sign);
          vertices.push(p.x,p.y,p.z);uv.push(sign===-1?0:1,t);
          colors.push(light*.91,light*.97,light);
        }
      }
      indices.push(n,n+1,n+3,n,n+3,n+2,n+2,n+3,n+5,n+2,n+5,n+4);
    }
    for(let j=0;j<37;j++){
      const h=.055+j*.0255,spread=.225*Math.pow(1-h,.76);
      for(let k=0;k<6;k++){
        const a=k*Math.PI/3+j*2.399+w.rng()*.30,length=spread*(.70+.42*w.rng());
        const root=v(0,h,0),dir=v(Math.cos(a)*length,-.029-length*.15,Math.sin(a)*length);
        twig(root,dir,length*.64,.025,.73+.27*w.rng());
        for(const s of [-1,1]){
          const d=v(Math.cos(a+s*.58)*length*.62,-.026,Math.sin(a+s*.58)*length*.62);
          twig(root.clone().addScaledVector(dir,.42),d,length*.36,.012,.78+.22*w.rng());
        }
      }
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();
    const trees=[[-6.2,-1.92,-9.7,6.8,.7],[-8.6,-1.95,-16.5,8.1,2.5],[-11.7,-1.96,-21,6.7,1.2],[12,-1.91,-13,7.9,1.5],[15,-1.92,-20,8.3,.3]];
    for(let i=0;i<80;i++){const z=-34-w.rng()*54,x=(w.rng()-.5)*100;if(x>1&&x<10&&z>-41)continue;trees.push([x,-2.15,z,2.6+w.rng()*5.4,w.rng()*6.28]);}
    site.add(World.instances(w,new T.Mesh(g,material),trees));
    const bark=new T.MeshStandardMaterial({color:0x554b3e,roughness:.95});
    const stem=new T.CylinderGeometry(.001,.015,.94,6);stem.translate(0,.47,0);
    site.add(World.instances(w,new T.Mesh(stem,bark),trees));
  }

  World.builders.snow=async w=>{
    const [,,snow,wood]=await Promise.all([alps(w,[.290,.330]),sky(w,'kloppenheim_06_puresky',1.6,.93),pbr('snow_02',1),pbr('brown_planks_03',1.3)]);
    w.camera.near=.15;w.camera.far=26000;w.camera.fov=52;const heading=v(1,.078,.48);w.look(v(0,0,0),heading);
    const site=new T.Group();site.rotation.y=Math.atan2(-heading.x,-heading.z);w.scene.add(site);
    const field=snow.clone();field.map=snow.map.clone();field.normalMap=snow.normalMap.clone();field.map.repeat.set(22,22);field.normalMap.repeat.set(22,22);field.color.setRGB(1.12,1.14,1.18);field.normalScale.set(.49,.49);
    const geom=new T.PlaneGeometry(210,180,85,85);geom.rotateX(-Math.PI/2);const pos=geom.attributes.position;
    for(let i=0;i<pos.count;i++){const x=pos.getX(i),z=pos.getZ(i);pos.setY(i,-1.95+.3*Math.sin(x*.066+z*.057)+.23*Math.cos(z*.14));}geom.computeVertexNormals();
    const floor=new T.Mesh(geom,field);floor.receiveShadow=true;site.add(floor);
    hut(w,site,wood,snow);await firs(w,site);
    w.sun.position.set(-12,15,8);w.sun.intensity=1.63;shadows(w,site.localToWorld(v(3,0,-18)),34);
    const particles=Array.from({length:520},()=>[w.rng()*34-17,w.rng()*15,w.rng()*26-25,w.rng()]);
    const flakes=points(w,particles.length,new T.PointsMaterial({color:0xf7faff,map:softParticle(),size:.059,transparent:true,opacity:.86,depthWrite:false}), (arr,t)=>{
      particles.forEach(([x,y,z,p],i)=>{arr.set([x+Math.sin(t*.7+p*5)*.24,12-((15-y+t*(.7+p))%15),z],i*3);});
    });site.add(flakes);
  };
})();
