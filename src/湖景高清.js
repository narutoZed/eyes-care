// Local, single-channel gain maps carry the fine luminance measured in the larger
// source captures. Base colour, vegetation placement and the atmosphere remain
// in the ordinary scene. No detail resource is requested at the overview scale.
const LakeMagnification = (() => {
  const names = ['cloud'];
  const loads = new Map();
  WangyuanAssets.zoomDetail = Object.create(null);

  function load(name, limit = 16384) {
    if (loads.has(name)) return loads.get(name);
    const promise = new Promise((resolve,reject) => {
      const node = document.createElement('script');
      node.src='实景/放大纹理-'+name+'.js';
      node.onload=resolve;node.onerror=()=>reject(Error('Detail plate unavailable: '+name));
      document.head.append(node);
    }).then(async () => {
      const image=await World.img(WangyuanAssets.zoomDetail[name]);
      const ratio=Math.min(1,limit/Math.max(image.width,image.height));
      const width=Math.round(image.width*ratio), height=Math.round(image.height*ratio);
      const strip=Nature.layer(width,Math.min(128,height)),c=strip.getContext('2d',{willReadFrequently:true});
      const data=new Uint8Array(width*height);
      for(let y=0;y<height;y+=strip.height){
        const n=Math.min(strip.height,height-y);
        c.drawImage(image,0,y*image.height/height,image.width,n*image.height/height,0,0,width,n);
        const rgba=c.getImageData(0,0,width,n).data;
        for(let i=0;i<width*n;i++)data[y*width+i]=rgba[i*4];
      }
      strip.width=strip.height=1;
      delete WangyuanAssets.zoomDetail[name];
      return {width,height,data};
    }).catch(error=>{loads.delete(name);throw error;});
    loads.set(name,promise);return promise;
  }

  function mount(w) {
    const T=World.T, neutral=new T.DataTexture(new Uint8Array([128]),1,1,T.RedFormat);
    neutral.needsUpdate=true;
    const uniforms={lensAmount:{value:0}};
    const textures=[];
    for(const name of names)uniforms['lens_'+name]={value:neutral};
    let pending,complete=false,disposed=false;
    async function prepare(refresh) {
      for(const name of names){
        if(disposed)return;
        if(uniforms['lens_'+name].value!==neutral)continue;
        const plate=await load(name,w.renderer.capabilities.maxTextureSize);
        if(disposed)return;
        // DataTexture rows are stored top-first. Match the flipped HTML photographic texture.
        const t=new T.DataTexture(plate.data,plate.width,plate.height,T.RedFormat,T.UnsignedByteType);
        t.flipY=true;t.unpackAlignment=1;t.colorSpace=T.NoColorSpace;
        t.minFilter=T.LinearMipmapLinearFilter;t.magFilter=T.LinearFilter;t.generateMipmaps=true;
        t.anisotropy=Math.min(4,w.renderer.capabilities.getMaxAnisotropy());t.needsUpdate=true;
        uniforms['lens_'+name].value=t;textures.push(t);refresh();
      }
      if(!disposed){complete=true;document.documentElement.dataset.detailLod='ready';}
    }
    w.configureViewport=(width,height,view,refresh)=>{
      const zoom=view?.zoom??1;
      const weight=Math.max(0,Math.min(1,(zoom-1)/.75));
      uniforms.lensAmount.value=weight;
      const budget=3e6+(9e6-3e6)*weight, maxDpr=1.8+.2*weight;
      const desired=Math.min(devicePixelRatio||1,maxDpr,Math.sqrt(budget/(width*height)));
      if(Math.abs(w.renderer.getPixelRatio()-desired)>.001)w.renderer.setPixelRatio(desired);
      if(zoom>1.01 && !complete && !pending){
        document.documentElement.dataset.detailLod='loading';
        pending=prepare(refresh).catch(error=>{
          console.warn('Using available lake detail:',error.message);
          document.documentElement.dataset.detailLod='base';pending=null;
        });
        window.lakeBaseDetailReady=pending;
        window.lakeZoomReady=pending;
      }
    };
    addEventListener('pagehide',e=>{
      if(e.persisted)return;disposed=true;neutral.dispose();for(const t of textures)t.dispose();
    },{once:true});
    return uniforms;
  }
  const glsl=`
    uniform float lensAmount;
    uniform sampler2D lens_cloud;
    vec3 resolveLens(vec3 colour,sampler2D plate,vec2 uv){
      if(lensAmount<=0.)return colour;
      float stops=(texture2D(plate,clamp(uv,0.,1.)).r*255.-128.)/96.;
      return colour*exp2(stops*lensAmount);
    }`;
  // At high zoom a 1200-pixel reflection plate is not suitable for the direct view.
  // Project just the area above the water that is currently visible. Build it off
  // the event path, in short bands. Dragging invalidates unfinished work.
  function canvasProjection(images) {
    let sequence=0, requested='', cached=null;
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    const clamp=x=>Math.max(0,Math.min(1,x));
    function texel(tex,u,v,ch){
      const x=clamp(u)*(tex.w-1),y=clamp(v)*(tex.h-1),i=Math.floor(x),j=Math.floor(y);
      const k=(j*tex.w+i)*tex.channels+ch;
      const right=i+1<tex.w?tex.channels:0,down=j+1<tex.h?tex.w*tex.channels:0;
      const a=tex.data[k]+(tex.data[k+right]-tex.data[k])*(x-i);
      const b=tex.data[k+down]+(tex.data[k+down+right]-tex.data[k+down])*(x-i);
      return a+(b-a)*(y-j);
    }
    const neutral={data:new Uint8Array([128]),w:1,h:1,channels:1};
    async function build(bounds,token,strength){
      await delay(75);
      if(sequence!==token)return null;
      const gains={};
      for(const name of names){
        try {
          const p=await load(name);
          gains[name]={w:p.width,h:p.height,data:p.data,channels:1};
        }catch{gains[name]=neutral;}
        if(sequence!==token)return null;
      }
      const {x,y,width,height,density}=bounds,pad=32;
      const sky=Nature.layer(Math.ceil((width+2*pad)*density),Math.ceil(height*density));
      const atmosphere=LakeCloudLayers.make(sky.width,sky.height);
      const shore=Nature.layer(Math.ceil(width*density),sky.height);
      const sk=sky.getContext('2d'),sc=shore.getContext('2d'),skyData=sk.createImageData(sky.width,sky.height),ground=sc.createImageData(shore.width,shore.height);
      const shift=Math.round(pad*density),angle=[],slant=[];
      for(let i=0;i<sky.width;i++){
        const dx=(x-pad+(i+.5)/density-600)/LakeSpur.canvasFocal;
        angle[i]=.53-Math.atan(dx)/(2*Math.PI);slant[i]=Math.sqrt(1+dx*dx);
      }
      const lut=Array.from({length:256},(_,i)=>Math.pow(2,(i-128)/96*strength/2.2));
      let last=performance.now();
      for(let j=0;j<sky.height;j++){
        const row=(403-y-(j+.5)/density)/LakeSpur.canvasFocal;
        for(let i=0;i<sky.width;i++){
          const az=angle[i],v=.490-Math.atan2(row,slant[i])/Math.PI;
          const u=(.61+(.53-az)*1.60-.39)/.45,cy=(.50+(v-.50)*1.60-.23)/.275;
          const skyGain=lut[Math.round(texel(gains.cloud,u,cy,0))];
          const b=(.874+(.53-az)*.87-.76)/.226,by=(.449+(v-.425)*1.60-.399)/.10;
          const skyIdx=(j*sky.width+i)*4;
          LakeCloudLayers.skyColour(skyData.data,skyIdx,(.5-v)*Math.PI,
            texel(images.clouds,u,cy,0)*skyGain,texel(images.clouds,u,cy,1)*skyGain,texel(images.clouds,u,cy,2)*skyGain);
          atmosphere.set(skyIdx,skyData.data[skyIdx],skyData.data[skyIdx+2],
            texel(images.veil,.46+(az-.53)*2.9,1-(.51+(.385-v)*3.9),0),
            b>0&&b<1&&by>0&&by<1?texel(images.street,b,by,3):0,
            texel(images.street,b,by,0),texel(images.street,b,by,1),texel(images.street,b,by,2));
          skyData.data[skyIdx+3]=255;
          const ix=i-shift;
          if(ix<0||ix>=shore.width)continue;
          const ru=(66+(.53-az)*360)/132,sv=(35-(.490-v)*180)/38;
          if(sv<0||sv>1)continue;
          const k=(j*shore.width+ix)*4;
          for(let ch=0;ch<4;ch++)ground.data[k+ch]=texel(images.shore,ru,sv,ch);
        }
        if(performance.now()-last>6){await delay(0);if(sequence!==token)return null;last=performance.now();}
      }
      sk.putImageData(skyData,0,0);sc.putImageData(ground,0,0);atmosphere.finish();
      return {sky,shore,atmosphere,x,y,width,height,pad,strength};
    }
    return (ctx,time,refresh)=>{
      const z=window.wangyuanViewport?.state.zoom??1;
      if(z<=1.01){if(requested){sequence++;requested='';cached=null;}return;}
      const tr=ctx.getTransform(),x=Math.max(0,Math.floor(-tr.e/tr.a)),y=Math.max(0,Math.floor(-tr.f/tr.d));
      const width=Math.ceil(Math.min(1200,(ctx.canvas.width-tr.e)/tr.a))-x;
      const height=Math.ceil(Math.min(403,(ctx.canvas.height-tr.f)/tr.d))-y;
      if(width<=0||height<=0)return;
      const density=Math.min(tr.a,Math.sqrt(2600000/((width+64)*height)));
      const key=[x,y,width,height,density.toFixed(3),z.toFixed(3)].join(':');
      if(key!==requested){
        requested=key;const token=++sequence;
        window.lakeZoomReady=build({x,y,width,height,density},token,Math.min(1,(z-1)/.75)).then(result=>{
          if(result && token===sequence){cached=result;document.documentElement.dataset.detailLod='ready';refresh?.();}
        }).catch(error=>console.warn('Keeping standard lake projection:',error.message));
      }
      // While the next projection is being built, keep the registered part of
      // the last one at its original world position. Newly exposed pixels still
      // show the underlying landscape. A lens change can need a different gain.
      if(!cached || cached.strength!==Math.min(1,(z-1)/.75))return;
      const left=Math.max(x,cached.x),top=Math.max(y,cached.y);
      const right=Math.min(x+width,cached.x+cached.width),bottom=Math.min(y+height,cached.y+cached.height);
      if(right<=left || bottom<=top)return;
      ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
      cached.atmosphere.paint(ctx,cached.sky,cached.x-cached.pad,cached.y,cached.width+2*cached.pad,cached.height,time);
      ctx.drawImage(cached.shore,cached.x,cached.y,cached.width,cached.height);ctx.restore();
    };
  }

  return {mount,canvasProjection,glsl};
})();
