// Both native terrain meshes use the same 2 m scene grid. Replace whole base
// cells only where the optical error justifies lidar detail in a zoomed view.
const RidgeLod=(()=>{
  const {T}=World;
  function enrich(g,index,coverage,range,x0,d0,cols,rows,step){
    const side=32,res=65,unit=.5;
    const patches=WangyuanAssets.ridgeTiles.filter(t=>t.range===range&&t.x>=x0&&t.d>=d0&&
      t.x+side<=x0+cols*step+.01&&t.d+side<=d0+rows*step+.01);
    if(!patches.length)return {index,coverage};
    const base=g.attributes.position.count,extra=patches.length*res*res,pitch=cols+1;
    const attributes={};
    for(const [name,attr] of Object.entries(g.attributes)){
      const data=new Float32Array((base+extra)*attr.itemSize);data.set(attr.array);attributes[name]=data;
    }
    const snow=new Float32Array(base+extra);snow.set(coverage);
    const cut=new Uint8Array(cols*rows),tri=new Uint32Array(index.count+patches.length*(res-1)**2*6);
    let written=0;
    for(let s=0;s<patches.length;s++){
      const tile=patches[s],ox=Math.round((tile.x-x0)/step),oz=Math.round((tile.d-d0)/step);
      const count=Math.round(side/step),start=base+s*res*res;
      for(let j=oz;j<oz+count;j++)cut.fill(1,j*cols+ox,j*cols+ox+count);
      const offsets=new Int16Array(Uint8Array.from(atob(tile.offsets),c=>c.charCodeAt(0)).buffer);
      for(let j=0;j<res;j++)for(let i=0;i<res;i++){
        const id=start+j*res+i,u=ox+i*unit/step,v=oz+j*unit/step;
        const l=Math.min(cols-1,Math.floor(u)),t=Math.min(rows-1,Math.floor(v)),a=t*pitch+l;
        const fx=u-l,fy=v-t;
        const sample=(data,stride,ch=0)=>{
          const interpolate=k=>data[k*stride+ch]*(1-fx)+data[(k+1)*stride+ch]*fx;
          return (1-fy)*interpolate(a)+fy*interpolate(a+pitch);
        };
        attributes.position[id*3]=tile.x+i*unit;
        attributes.position[id*3+1]=sample(attributes.position,3,1)+offsets[j*res+i]/1536;
        attributes.position[id*3+2]=-(tile.d+j*unit);
        for(let k=0;k<2;k++)attributes.uv[id*2+k]=sample(attributes.uv,2,k);
        for(let k=0;k<3;k++)attributes.normal[id*3+k]=sample(attributes.normal,3,k);
        attributes.solar[id]=sample(attributes.solar,1);snow[id]=sample(coverage,1);attributes.retainedSnow[id]=snow[id];
        if(i&&j){
          tri[written++]=id-res-1;tri[written++]=id-res;tri[written++]=id-1;
          tri[written++]=id-res;tri[written++]=id;tri[written++]=id-1;
        }
      }
      for(let j=1;j<res-1;j++)for(let i=1;i<res-1;i++){
        const id=start+j*res+i,p=attributes.position;
        const gx=p[(id+1)*3+1]-p[(id-1)*3+1],gd=p[(id+res)*3+1]-p[(id-res)*3+1];
        const k=1/Math.hypot(gx,1,gd);
        attributes.normal[id*3]=-gx*k;attributes.normal[id*3+1]=k;attributes.normal[id*3+2]=gd*k;
      }
    }
    for(let k=0;k<index.count;k+=3){
      const a=index.array[k],b=index.array[k+1],c=index.array[k+2],first=Math.min(a,b,c);
      const row=Math.floor(first/pitch),col=Math.min(a%pitch,b%pitch,c%pitch);
      if(!cut[row*cols+col]){tri[written++]=a;tri[written++]=b;tri[written++]=c;}
    }
    for(const [name,data] of Object.entries(attributes))
      g.setAttribute(name,new T.BufferAttribute(data,g.attributes[name].itemSize));
    g.computeBoundingSphere();
    return {index:new T.BufferAttribute(tri.subarray(0,written),1),coverage:snow};
  }
  // Keep the opening frame on the coarse mesh. Build the close-up surface once,
  // on the first optical zoom, preserving the original GPU buffers for zoom-out.
  function attach(mesh,fineIndex,coverage,snowMaterial,range,x0,d0,cols,rows,step){
    const base=mesh.geometry,group=mesh.parent;
    const baseSnow=AlpineRock.snowMesh(base,coverage,snowMaterial);
    if(baseSnow)group.add(baseSnow);
    let fine,fineSnow;
    window.wangyuanViewport?.listenZoom(({zoom})=>{
      const close=zoom>=2.5;
      if(close&&!fine){
        fine=new T.BufferGeometry();
        for(const [key,attr] of Object.entries(base.attributes))fine.setAttribute(key,attr);
        const refined=enrich(fine,fineIndex,coverage,range,x0,d0,cols,rows,step);
        fine.setIndex(refined.index);fine.boundingSphere??=base.boundingSphere;
        fineSnow=AlpineRock.snowMesh(fine,refined.coverage,snowMaterial);
        if(fineSnow)group.add(fineSnow);
      }
      mesh.geometry=close?fine:base;
      if(baseSnow)baseSnow.visible=!close;
      if(fineSnow)fineSnow.visible=close;
    });
  }
  return {attach};
})();
