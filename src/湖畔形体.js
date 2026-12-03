// Offline albedo strips wrap around closed anatomical sections; the back and both
// flanks meet on the same mesh. Coordinates are metres in the animal's frame.
const LakeAnatomy=(()=>{
  const {T,v}=World;
  const pi=Math.PI, tau=pi*2;
  const clamp=x=>Math.max(0,Math.min(1,x));
  const blend=(a,b,x)=>a+(b-a)*x;
  const smooth=(a,b,x)=>{const k=clamp((x-a)/(b-a));return k*k*(3-2*k);};
  const textures=new Map(),images=new Map(),materials=new Map();
  let loading;
  function prepare(){
    if(!loading)loading=Promise.all(Object.entries(WangyuanAssets.faunaSurvey.maps).map(async ([name,uri])=>{
      const bitmap=await World.img(uri),map=new T.Texture(bitmap);
      map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.needsUpdate=true;
      images.set(name,bitmap);textures.set(name,map);
    }));
    return loading;
  }
  function material(key,dorsal,fill) {
    const id=[key,dorsal,fill].join('/');
    if(materials.has(id))return materials.get(id);
    const map=textures.get(key);
    const m=new T.MeshStandardMaterial({map,roughness:.88,metalness:0,color:0xfbf9f2,emissive:0xffffff,emissiveMap:map,emissiveIntensity:fill,envMapIntensity:.36});
    if(key==='hawkerEye'){
      m.roughness=.33;m.envMapIntensity=.63;
      m.onBeforeCompile=s=>{
        s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
          float facing=max(0.,dot(normalize(vNormal),normalize(vViewPosition)));
          diffuseColor.rgb*=1.-.30*smoothstep(.95,.996,facing);
          diffuseColor.rgb*=vec3(.90,1.035,1.045);`);
      };
    }
    if(dorsal){
      m.onBeforeCompile=s=>{
        s.uniforms.dorsalAlbedo={value:textures.get(dorsal)};
        s.vertexShader='attribute vec2 backUV; varying vec2 backSection;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbackSection=backUV;');
        s.fragmentShader='uniform sampler2D dorsalAlbedo; varying vec2 backSection;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
          vec3 dorsal=texture2D(dorsalAlbedo,vec2(vMapUv.x,backSection.x)).rgb;
          diffuseColor.rgb=mix(diffuseColor.rgb,dorsal*diffuse,backSection.y);`);
      };m.customProgramCacheKey=()=>'registered-dorsal-v1';
    }
    materials.set(id,m);return m;
  }

  // [longitudinal position, height, depth, half-height, half-width]. The normal
  // plane follows the centreline so a bent neck retains volume around its bend.
  function section(parent,key,rings,options={}) {
    const curve=new T.CatmullRomCurve3(rings.map(r=>v(r[0],r[1],r[2])));
    const rows=options.rows??Math.max(20,rings.length*3),cols=options.sides??28;
    const xyz=[],uv=[],back=[],triangles=[];
    for(let i=0;i<=rows;i++){
      const t=i/rows,f=t*(rings.length-1),k=Math.min(rings.length-2,Math.floor(f)),s=f-k;
      const p=curve.getPoint(t),tangent=curve.getTangent(t).normalize();
      const up=v(-tangent.y,tangent.x,0).normalize(),side=tangent.clone().cross(up).normalize();
      const height=blend(rings[k][3],rings[k+1][3],s),width=blend(rings[k][4],rings[k+1][4],s);
      for(let j=0;j<=cols;j++){
        const a=tau*j/cols,c=Math.cos(a),d=Math.sin(a);
        const q=p.clone().addScaledVector(up,c*height).addScaledVector(side,d*width);
        xyz.push(q.x,q.y,q.z);uv.push(t,.5+.5*c);back.push(.5+.5*d,smooth(.24,.85,c));
        if(i&&j){const n=i*(cols+1)+j;triangles.push(n-cols-2,n-cols-1,n-1,n-cols-1,n,n-1);}
      }
    }
    // Close the polar ends with the existing rim vertices so they bend with the body.
    for(let j=1;j<cols-1;j++){
      triangles.push(0,j+1,j);
      const end=rows*(cols+1);triangles.push(end,end+j,end+j+1);
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));if(options.dorsal)g.setAttribute('backUV',new T.Float32BufferAttribute(back,2));
    g.setIndex(triangles);g.computeVertexNormals();g.computeBoundingSphere();
    const mesh=new T.Mesh(g,material(key,options.dorsal,options.fill??.16));parent.add(mesh);
    if(options.flex){
      const pos=g.attributes.position,norm=g.attributes.normal,neutral=pos.array.slice(),initialNormals=norm.array.slice();
      const turn=new T.Quaternion(),vertex=v(),normal=v();
      const {pivot,start,end}=options.flex;pos.setUsage(T.DynamicDrawUsage);norm.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;
      mesh.userData.bend=rotation=>{
        for(let i=0;i<=rows;i++){
          const weight=smooth(start,end,i/rows);if(weight===0)continue;
          turn.identity().slerp(rotation,weight);
          for(let j=0;j<=cols;j++){
            const n=i*(cols+1)+j;
            vertex.fromArray(neutral,3*n).sub(pivot).applyQuaternion(turn).add(pivot);normal.fromArray(initialNormals,3*n).applyQuaternion(turn);
            pos.setXYZ(n,vertex.x,vertex.y,vertex.z);norm.setXYZ(n,normal.x,normal.y,normal.z);
          }
        }pos.needsUpdate=true;norm.needsUpdate=true;
      };
    }
    return mesh;
  }

  const stations=[[0,.077,-.15],[.10,.105,-.198],[.25,.132,-.252],[.46,.146,-.258],
    [.60,.130,-.255],[.72,.093,-.248],[.82,.039,-.225],[.90,-.011,-.214],[.96,-.065,-.182],[1,-.126,-.133]];
  const span=.895, wingRows=112,wingCols=10;
  function wingSection(u) {
    let i=0;while(i<stations.length-2&&u>stations[i+1][0])i++;
    const a=stations[i],b=stations[i+1],k=(u-a[0])/(b[0]-a[0]);
    return [blend(a[1],b[1],k),blend(a[2],b[2],k)];
  }
  // Integrate the local span direction from shoulder to tip. Rotation at the wrist
  // travels into the primaries; adjacent rows remain welded throughout the stroke.
  function wingRowsAt(p,side,count) {
    const rows=[];let x=0,y=0,z=0;
    for(let i=0;i<=count;i++){
      const u=i/count,distal=smooth(.30,.95,u),hand=smooth(.39,.70,u);
      const angle=p.lift+p.tip*distal+(.038*side*Math.sin(p.beat*.47)*p.power)*u;
      const sweep=.035+hand*(.09+p.fold*.88);
      if(i){const step=span/count,r=step*Math.cos(angle);x-=r*Math.sin(sweep);y+=step*Math.sin(angle);z+=side*r*Math.cos(sweep);}
      const [lead,back]=wingSection(u);
      const scallop=(.009+.056*smooth(.5,.91,u))*(1-smooth(.965,1,u))*Math.pow(.5+.5*Math.cos(u*115+.65*Math.sin(u*17)),6);
      rows.push({x,y,z,lead,back:back+scallop,twist:.07+(.11*Math.sin(p.beat-.95)*p.power-.14)*distal});
    }return rows;
  }
  function wingPoint(row,q) {
    const c=blend(row.lead,row.back,q),camber=(row.lead-row.back)*.077*Math.sin(pi*q);
    return [row.x+c,row.y+camber+(c-row.lead)*row.twist,row.z];
  }
  let vanes;
  function heronWing(parent,side){
    const root=new T.Group();root.name='翼根';root.position.set(.047,.045,side*.066);parent.add(root);
    if(!vanes){
      vanes=new T.MeshStandardMaterial({map:textures.get('wingAbove'),side:T.DoubleSide,roughness:.90,envMapIntensity:.40,emissive:0x242828,emissiveIntensity:.13});
      vanes.onBeforeCompile=s=>{
        s.uniforms.underwing={value:textures.get('wingBelow')};
        s.fragmentShader='uniform sampler2D underwing;\n'+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
          if(!gl_FrontFacing) diffuseColor.rgb=texture2D(underwing,vMapUv).rgb*diffuse;`);
      };vanes.customProgramCacheKey=()=>'heron-dorsal-ventral-v1';
    }
    const n=(wingRows+1)*(wingCols+1),xyz=new Float32Array(n*3),uv=[],idx=[];
    for(let i=0;i<=wingRows;i++)for(let j=0;j<=wingCols;j++){
      uv.push(i/wingRows,1-j/wingCols);
      if(i&&j){
        const d=i*(wingCols+1)+j,a=d-wingCols-2,b=a+1,c=d-1;
        if(side>0)idx.push(a,b,c,b,d,c);else idx.push(a,c,b,b,c,d);
      }
    }
    const g=new T.BufferGeometry(),pos=new T.BufferAttribute(xyz,3);pos.setUsage(T.DynamicDrawUsage);
    g.setAttribute('position',pos);g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);
    g.boundingSphere=new T.Sphere(v(-.05,0,side*.36),.95);
    const mesh=new T.Mesh(g,vanes);root.add(mesh);
    return p=>{
      const rows=wingRowsAt(p,side,wingRows);
      for(let i=0;i<=wingRows;i++)for(let j=0;j<=wingCols;j++){
        const point=wingPoint(rows[i],j/wingCols);
        pos.setXYZ(i*(wingCols+1)+j,...point);
      }
      pos.needsUpdate=true;g.computeVertexNormals();
    };
  }

  function insectWing(body,side,hind) {
    const name=hind?'hindMembrane':'foreMembrane',profile=WangyuanAssets.faunaSurvey.wings[name];
    const length=hind?.050:.052,root=new T.Group();root.name=hind?'后翅基':'前翅基';
    root.position.set(hind?-.0002:.0068,.0066,side*.0048);body.add(root);
    const xyz=[],uv=[],idx=[];const last=profile.length-1;
    for(let i=0;i<=last;i++)for(let j=0;j<=6;j++){
      const u=i/last,q=j/6,camber=Math.sin(pi*u);
      const leading=hind?-.005*u:.007*u;
      xyz.push(leading+length*blend(profile[i][0],profile[i][1],q),.0019*camber-.0018*u*u+.0005*Math.sin(pi*q),side*length*u);
      uv.push(u,1-q);
      if(i&&j){const n=i*7+j;idx.push(n-8,n-7,n,n-8,n,n-1);}
    }
    const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geometry.setIndex(idx);geometry.computeVertexNormals();
    const glass=new T.MeshPhongMaterial({map:textures.get(name),side:T.DoubleSide,transparent:true,depthWrite:false,shininess:64,specular:0x92998b});
    glass.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        float film=1.-smoothstep(.40,.93,sampledDiffuseColor.a);
        float tilt=1.-abs(dot(normalize(vNormal),normalize(vViewPosition)));
        vec3 sheen=mix(vec3(.43,.55,.50),vec3(.64,.61,.49),tilt);
        diffuseColor.rgb=mix(diffuseColor.rgb,sheen,film*(.22+.22*tilt));
        diffuseColor.a=min(opacity,diffuseColor.a+opacity*.13*film*tilt);`);
    };
    // Integrate the four wingbeats over the exposure. A perched wing has one
    // crisp surface; in flight the strokes stay translucent at 30 or 60 Hz.
    const samples=Array.from({length:5},(_,i)=>{const m=i?glass.clone():glass;m.onBeforeCompile=glass.onBeforeCompile;const sheet=new T.Mesh(geometry,m);root.add(sheet);return sheet;});
    return (t,pose)=>{
      const base=hind?-.075:.11,phase=t*tau*29.6+.22*Math.sin(t*2.7)+(hind?1.58:0)+side*.055;
      samples.forEach((sheet,i)=>{
        sheet.visible=i===0||pose.air>.012;if(!sheet.visible)return;
        const a=phase+tau*i/samples.length,stroke=Math.sin(a);
        sheet.rotation.set(-side*(base+.018*Math.sin(t*.8)+pose.air*(.16+.72*stroke)),
          side*((hind?-.37:.17)+pose.air*.13*Math.cos(a)),pose.air*.30*Math.cos(a),'YXZ');
        sheet.material.opacity=i===0?1-.61*pose.air:.24*pose.air;
      });
    };
  }

  // Draw the same surveyed strips on a deforming Canvas mesh if WebGL is unavailable.
  // Each quadrilateral is split into two affine projections of the source rectangle.
  function patch(c,key,rows,cols,point){
    const img=images.get(key);if(!img)return;
    const uSize=img.width/rows,vSize=img.height/cols;
    function triangle(a,b,d,sx,sy,flip) {
      const bx=b[0]-a[0],by=b[1]-a[1],dx=d[0]-a[0],dy=d[1]-a[1];
      if(Math.abs(bx*dy-by*dx)<1e-12)return;
      c.save();c.beginPath();c.moveTo(...a);c.lineTo(...b);c.lineTo(...d);c.closePath();c.clip();
      const sign=flip?-1:1;c.transform(sign*bx/uSize,sign*by/uSize,sign*dx/vSize,sign*dy/vSize,a[0],a[1]);
      c.drawImage(img,sx,sy,uSize,vSize,flip?-uSize:0,flip?-vSize:0,uSize,vSize);c.restore();
    }
    let prev=Array.from({length:cols+1},(_,j)=>point(0,j/cols));
    for(let i=1;i<=rows;i++){
      const next=Array.from({length:cols+1},(_,j)=>point(i/rows,j/cols));
      for(let j=0;j<cols;j++){
        const sx=(i-1)*uSize,sy=j*vSize;
        triangle(prev[j],next[j],prev[j+1],sx,sy,false);
        triangle(next[j+1],prev[j+1],next[j],sx,sy,true);
      }prev=next;
    }
  }
  function profile(c,key,rows) {
    patch(c,key,rows.length-1,1,(u,s)=>{
      const [x,y,half]=rows[Math.round(u*(rows.length-1))];return [x,y+(1-2*s)*half];
    });
  }
  return {prepare,section,heronWing,insectWing,wingRowsAt,wingPoint,patch,profile};
})();
