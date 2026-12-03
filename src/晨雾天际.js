// The camera and the reflected camera see the same layered environment. The forest
// and both mountain ranges have their own depth in the landscape.
(() => {
  const {T,texture}=World;
  const composeBank=World.builders.lake;
  World.builders.lake=async w=>{
    const bank=composeBank(w).then(()=>LakePoint.build(w));
    const assets=WangyuanAssets.lakeHorizon;
    const textures=Promise.all([texture(assets.clouds),texture(assets.wisps,false),texture(assets.street)]);
    const [[clouds,wisps,street]]=await Promise.all([textures,bank]);
    const dome=w.scene.children.find(node=>node.geometry?.type==='SphereGeometry' && node.material?.isMeshBasicMaterial && node.material.map);
    if(!dome)return;
    dome.material.depthWrite=false;
    dome.renderOrder=-100;
    const clock={value:0};
    const lens=LakeMagnification.mount(w);
    const frame=w.scene.getObjectByName('近岸实测石组');
    const basin=frame.getObjectByName('后景 · 珍妮湖盆');
    await Promise.all([LakeMassif.mount(w,basin),WoodedBank.mount(w,basin,frame)]);
    const m=dome.material.clone();
    m.onBeforeCompile=s=>{
      Object.assign(s.uniforms,w.morning.uniforms,lens,{cloudLight:{value:clouds},highWisps:{value:wisps},cloudStreet:{value:street},horizonClock:clock});
      s.fragmentShader=LakeDaylight.glsl+LakeMagnification.glsl+`uniform sampler2D cloudLight, highWisps, cloudStreet;
        uniform float horizonClock;
        float photoBand(float y,float top,float bottom){return 1.-(y-top)/(bottom-top);}
        `+s.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        float az=vMapUv.x, y=1.-vMapUv.y;
        float arc=smoothstep(.33,.365,az)*(1.-smoothstep(.698,.73,az));
        float region=arc*(1.-smoothstep(.496,.516,y));
        if(region>0.){
          // Differential drift: small distant clouds move less in angular space.
          vec2 cloudUV=daylightUV(az,y,horizonClock);
          vec3 sky=texture2D(cloudLight,clamp(cloudUV,0.,1.)).rgb;
          sky=resolveLens(sky,lens_cloud,cloudUV);
          float openSky=smoothstep(.025,.17,sky.b-sky.r)*(1.-smoothstep(.43,.77,dot(sky,vec3(.23,.68,.09))));
          vec2 veilUV=vec2(.46+(az-.53)*2.9-horizonClock*.00020,.51+(.385-y)*3.9+horizonClock*.000056);
          float filaments=texture2D(highWisps,clamp(veilUV,0.,1.)).r;
          sky=mix(sky,vec3(.76,.82,.89),filaments*.23*openSky);
          // The distant bank sits below the high filaments and behind the white cumulus.
          float streetY=.449+(y-.425)*1.60;
          vec2 streetUV=vec2((.874+(.53-az)*.87+horizonClock*.00015-.76)/.226,photoBand(streetY,.399,.499));
          vec4 bank=texture2D(cloudStreet,clamp(streetUV,0.,1.));
          float inBank=smoothstep(.0,.045,streetUV.x)*(1.-smoothstep(.955,1.,streetUV.x))*smoothstep(.0,.045,streetUV.y)*(1.-smoothstep(.955,1.,streetUV.y));
          sky=mix(sky,bank.rgb,bank.a*inBank*openSky*.73);
          // Optically thin morning cloud lets a side light reach the high ridge.
          // The solar disk is outside the lake camera's view.
          float angle=max(0.,(.5-y)*3.14159265);
          vec3 air=mix(vec3(.775,.831,.854),vec3(.361,.594,.783),1.-exp(-angle*4.4));
          vec3 radiance=pow(max(sky,vec3(0.)),vec3(1./2.2));
          float cloud=smoothstep(.615,.96,dot(radiance,vec3(.23,.67,.10)));
          float veil=.31*cloud+.095*filaments*openSky;
          sky=pow(mix(air,vec3(.911,.919,.914),veil),vec3(2.2));
          diffuseColor.rgb=mix(diffuseColor.rgb,sky,region);
        }`);
    };
    m.customProgramCacheKey=()=>'lake-sky-over-terrain-v2';
    dome.material=m;
    w.tick.push(t=>{clock.value=t;});
  };
})();

// The fallback projects the same photographic strata once, then advects them at
// different speeds. The current composite is also the input to the lake reflection.
const LakeCloudLayers = (() => {
  const clamp=x=>Math.max(0,Math.min(1,x));
  function skyColour(out,i,angle,r,g,b){
    const h=1-Math.exp(-4.4*Math.max(0,angle));
    const l=(.23*r+.67*g+.10*b)/255,t=Math.min(1,Math.max(0,(l-.615)/.345)),veil=.31*t*t*(3-2*t);
    const blend=(a,z,white)=>255*((a+(z-a)*h)*(1-veil)+white*veil);
    out[i]=blend(.775,.361,.911);out[i+1]=blend(.831,.594,.919);out[i+2]=blend(.854,.783,.914);
  }
  function make(width,height){
    const high=Nature.layer(width,height),low=Nature.layer(width,height);
    const hc=high.getContext('2d'),lc=low.getContext('2d');
    let cirrus=hc.createImageData(width,height),bank=lc.createImageData(width,height);
    return {
      set(i,red,blue,veil,alpha,r,g,b){
        const clear=clamp((blue-red-5)/45);
        cirrus.data[i]=223;cirrus.data[i+1]=229;cirrus.data[i+2]=236;
        cirrus.data[i+3]=veil*.10*clear;
        bank.data[i]=r;bank.data[i+1]=g;bank.data[i+2]=b;bank.data[i+3]=alpha*.20*clear;
      },
      finish(){hc.putImageData(cirrus,0,0);lc.putImageData(bank,0,0);cirrus=bank=null;},
      paint(c,base,x,y,w,h,t){
        c.drawImage(base,x-24*Math.sin(t*.021),y,w,h);
        c.drawImage(high,x+9*Math.sin(t*.013),y,w,h);
        c.drawImage(low,x-10*Math.sin(t*.017),y,w,h);
      }
    };
  }
  return {make,skyColour};
})();

// Canvas-only preview: project the same offline samples once and move the cloud
// layer under a fixed, transparent ridgeline. Its current frame also feeds the water.
async function lakeHorizonCanvas() {
  const mats=WangyuanAssets.lakeHorizon;
  async function pixels(uri) {
    const image=await World.img(uri),surface=Nature.layer(image.width,image.height);
    const ctx=surface.getContext('2d');ctx.drawImage(image,0,0);
    return {data:ctx.getImageData(0,0,image.width,image.height).data,w:image.width,h:image.height};
  }
  const [shore,overview,waterView,clouds,veil,street]=await Promise.all([
    WoodedBank.projection().then(pixels),WoodedBank.projection().then(()=>pixels(WangyuanAssets.bankOverviewProjection)),
    WoodedBank.projection().then(()=>pixels(WangyuanAssets.bankWaterProjection)),
    pixels(mats.clouds),pixels(mats.wisps),pixels(mats.street)
  ]);
  const pad=40,width=1200+pad*2,height=429,sky=Nature.layer(width,height),land=Nature.layer(1200,height);
  const atmosphere=LakeCloudLayers.make(width,height);
  const sk=sky.getContext('2d'),lc=land.getContext('2d'),si=sk.createImageData(width,height),li=lc.createImageData(1200,height);
  const returned=Nature.layer(1200,height),rc=returned.getContext('2d'),ri=rc.createImageData(1200,height);
  const limit=Nature.clamp;
  function pixel(tex,u,v){return 4*(Math.round(limit(v)*(tex.h-1))*tex.w+Math.round(limit(u)*(tex.w-1)));}
  for(let x=0;x<width;x++){
    const dx=(x-pad-600)/LakeSpur.canvasFocal,az=.53-Math.atan(dx)/(2*Math.PI);
    const sx=(.61+(.53-az)*1.60-.39)/.45,peakX=(66+(.53-az)*360)/132;
    for(let j=0;j<height;j++){
      const y=.490-Math.atan2((403-j)/LakeSpur.canvasFocal,Math.sqrt(1+dx*dx))/Math.PI;
      const b=pixel(clouds,sx,(.50+(y-.50)*1.60-.23)/.275);
      const v=pixel(veil,.46+(az-.53)*2.9,1-(.51+(.385-y)*3.9));
      const bx=(.874+(.53-az)*.87-.76)/.226,by=(.449+(y-.425)*1.60-.399)/.10,k=pixel(street,bx,by);
      const i=4*(j*width+x);
      atmosphere.set(i,clouds.data[b],clouds.data[b+2],veil.data[v],bx>0&&bx<1&&by>0&&by<1?street.data[k+3]:0,
                     street.data[k],street.data[k+1],street.data[k+2]);
      LakeCloudLayers.skyColour(si.data,i,(.5-y)*Math.PI,clouds.data[b],clouds.data[b+1],clouds.data[b+2]);
      si.data[i+3]=255;
      if(x<pad||x>=width-pad)continue;
      const sv=(35-(.490-y)*180)/38,idx=4*(j*1200+x-pad);
      if(sv>=0&&sv<=1){
        const f=pixel(overview,peakX,sv);
        const r=pixel(waterView,peakX,sv);
        for(let ch=0;ch<4;ch++){
          li.data[idx+ch]=overview.data[f+ch];ri.data[idx+ch]=waterView.data[r+ch];
        }
      }
    }
  }
  sk.putImageData(si,0,0);lc.putImageData(li,0,0);rc.putImageData(ri,0,0);atmosphere.finish();
  const paint=(c,t,mirror=false)=>{atmosphere.paint(c,sky,-pad,0,width,height,t);c.drawImage(mirror?returned:land,0,0);};
  // Beyond the opposite shoreline, the water plane is occluded. Draw these
  // pixels over the software water pass; the alpha follows the actual inlets.
  paint.contact=c=>c.drawImage(land,0,402,1200,height-402,0,402,1200,height-402);
  const layers={shore,clouds,veil,street};
  for(const plane of Object.values(layers))plane.channels=4;
  const projectDetail=LakeMagnification.canvasProjection(layers);
  paint.drawZoom=(view,time)=>projectDetail(view,time,paint.redraw);
  return paint;
}
