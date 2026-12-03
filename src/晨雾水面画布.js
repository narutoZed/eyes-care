// A software water rasterizer for machines without WebGL. Only the currently
// visible water rectangle is evaluated, at the current lens position.
const LakeWaterCanvas=(()=>{
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),tau=2*Math.PI;
  const smooth=(a,b,x)=>{const s=clamp((x-a)/(b-a),0,1);return s*s*(3-2*s);};
  const lin=new Float32Array(256),out=new Uint8Array(2049),sin=new Float32Array(2048);
  for(let i=0;i<256;i++){const q=i/255;lin[i]=q<=.04045?q/12.92:((q+.055)/1.055)**2.4;}
  for(let i=0;i<=2048;i++){const q=i/2048;out[i]=Math.round(255*(q<=.00313?12.92*q:1.055*q**(1/2.4)-.055));}
  for(let i=0;i<2048;i++)sin[i]=Math.sin(tau*i/2048);
  const sine=t=>sin[(t*(2048/tau))&2047];
  const srgb=x=>out[clamp(Math.round(x*2048),0,2048)];

  function pixels(img,side){
    const c=Nature.layer(side,side).getContext('2d',{willReadFrequently:true});
    c.drawImage(img,0,0,side,side);return c.getImageData(0,0,side,side).data;
  }
  function animated(bytes){
    const result=new Float32Array(bytes.length/2);
    return {field:result,update(t){const a=Math.cos(t)/127,b=Math.sin(t)/127;
      for(let i=0,k=0;i<bytes.length;i+=4,k+=2){
        result[k]=(bytes[i]-128)*a+(bytes[i+2]-128)*b;
        result[k+1]=(bytes[i+1]-128)*a+(bytes[i+3]-128)*b;
      }
    }};
  }
  function sampleSlope(field,x,y,output) {
    const a=Math.floor(x),b=Math.floor(y),f=x-a,g=y-b;
    const i=2*((a&127)+((b&127)<<7)),j=2*(((a+1)&127)+((b&127)<<7));
    const k=(i+256)&32767,l=(j+256)&32767;
    for(let n=0;n<2;n++)output[n]=(1-g)*((1-f)*field[i+n]+f*field[j+n])+g*((1-f)*field[k+n]+f*field[l+n]);
  }
  function shelf(x,y) {
    const lip=3.89+.36*Math.sin(x*.93+.56)+.29*Math.sin(1.52*x-.84)+.52*smooth(.5,3.7,Math.abs(x)),d=Math.max(0,y-lip);
    const rock=Math.min(Math.hypot(x-2.65,y-4.5)-.48,Math.hypot(x+3.3,y-5.2)-.42);
    return Math.max(.065,.23+.46*Math.exp(-.26*x*x)+.04*sine(x*2.1+sine(y))+.16*d+.058*d*d-.13*Math.exp(-Math.max(0,rock)*1.45));
  }
  function create(survey){
    const sun=LakeDaylight.sunVector();
    const bed=pixels(survey.stone,2048),relief=pixels(survey.relief,1024),basin=pixels(survey.basin,256);
    const large=animated(survey.wind),cross=animated(survey.wind),small=animated(survey.capillary);
    const tile=Nature.layer(2,2),paint=tile.getContext('2d',{alpha:false});
    const s1=[0,0],s2=[0,0],s3=[0,0];
    let previous='',fields,frame,w,h,cutLeft,cutTop,cutW,cutH;
    function layout(ctx,level){
      const a=ctx.getTransform(),x0=clamp(-a.e/a.a,0,1200),x1=clamp((ctx.canvas.width-a.e)/a.a,0,1200);
      const y0=clamp(-a.f/a.d,level,675),y1=clamp((ctx.canvas.height-a.f)/a.d,level,675);
      if(x1<=x0||y1<=y0)return false;
      const zoomScale=window.wangyuanViewport?.state.zoom||1;
      const density=Math.min(a.a,Math.sqrt((zoomScale>1.2?184000:121000)/((x1-x0)*(y1-y0))));
      const tw=Math.max(1,Math.ceil((x1-x0)*density)),th=Math.max(1,Math.ceil((y1-y0)*density));
      const key=[x0,x1,y0,y1,tw,th].join('/');
      if(key===previous)return true;
      previous=key;w=tile.width=tw;h=tile.height=th;cutLeft=x0;cutTop=y0;cutW=x1-x0;cutH=y1-y0;
      frame=paint.createImageData(w,h);fields=new Float32Array(w*h*14);
      for(let y=0,j=0;y<h;y++){
        const sy=y0+(y+.5)*cutH/h,below=Math.max(.9,sy-level),z=Math.min(990,1.68*LakeSpur.canvasFocal/below);
        const pixel=z*z*cutH/(h*1.68*LakeSpur.canvasFocal);
        for(let x=0;x<w;x++,j+=14){
          const sx=x0+(x+.5)*cutW/w,dx=(sx-600)/LakeSpur.canvasFocal,px=dx*z,d=shelf(px,z);
          const inv=1/Math.hypot(dx,1,below/LakeSpur.canvasFocal),vx=-dx*inv,vy=below/LakeSpur.canvasFocal*inv,vz=-inv;
          fields[j]=px;fields[j+1]=z;fields[j+2]=sx;fields[j+3]=sy;
          fields[j+4]=1-smooth(.16,.94,pixel);fields[j+5]=1-smooth(.035,.21,pixel);
          fields[j+6]=Math.min(d,8);fields[j+7]=vy;fields[j+8]=vx;fields[j+9]=vz;
          fields[j+10]=-(sun.x+vx)/(sun.y+vy);fields[j+11]=-(-sun.z+vz)/(sun.y+vy);
          const flow=smooth(-.80,.82,sine(px*.23+z*.082+1.3*sine(z*.13-px*.058)));const bi=4*(Math.round(clamp(.5+px/1344,0,1)*255)+256*Math.round(clamp(z/672,0,1)*255));
          fields[j+12]=(.10+.76*flow*flow)*(.55+.40*smooth(.025,.73,basin[bi]/255));
          fields[j+13]=basin[bi+1]/255;
        }
      }
      return true;
    }
    function ripple(x,y,age,speed){
      const r=Math.hypot(x,y),front=r-age*speed;
      if(Math.abs(front)>.43||r<.012)return 0;
      return .029*Math.exp(-front*front/.021)*smooth(0,.17,age)*(1-smooth(1.55,2.85,age))*sine(front*53+1.5708)/(r*(.62+r));
    }
    return function draw(ctx,source,level,t){
      if(!layout(ctx,level))return;
      large.update(t*3.83);cross.update(t*2.67+.81);small.update(t*7.52+.27);
      // Read the live reflection once, including any birds or woodland animals.
      const startX=Math.max(0,Math.floor(cutLeft)-152),endX=Math.min(1200,Math.ceil(cutLeft+cutW)+152);
      const startY=Math.max(0,Math.floor(2*level-cutTop-cutH)-158);
      const sw=endX-startX,sh=level+1-startY;
      const sky=source.getContext('2d').getImageData(startX,startY,sw,sh).data;
      const incident=LakeDaylight.sunlight(t);
      const dest=frame.data,ageA=(t+1.2)%13.7,ageB=(t+8.5)%18.1;
      for(let j=0,index=0;j<fields.length;j+=14,index+=4){
        const x=fields[j],z=fields[j+1],sx=fields[j+2],sy=fields[j+3];
        const direct=incident*fields[j+13];
        const mid=fields[j+4],fine=fields[j+5],d=fields[j+6],vy=fields[j+7],vx=fields[j+8],vz=fields[j+9],wind=fields[j+12];
        const warpX=.42*sine(.34*z+.16*x-t*.14),warpY=.56*sine(.31*x-.12*z+.12*t);
        sampleSlope(large.field,(x+.40*warpX)*(128/3.6)-t*1.536,(z+.40*warpY)*(128/3.6)+t*3.328,s1);
        sampleSlope(cross.field,(.815*x+.579*z)*(128/5.17)+48.64+t*1.664,(-.579*x+.815*z)*(128/5.17)+21.76-t*1.024,s2);
        sampleSlope(small.field,(x+.19*warpX)*177.92+t*3.968,(z+.19*warpY)*177.92-t*5.632,s3);
        const l1=.0046*sine(.64*x+1.83*z-1.84*t+.48*sine(.54*x-.17*t)+1.5708);
        const l2=.0028*sine(2.12*x-.91*z-2.29*t+.30*sine(.70*z+.25*t)+1.5708);
        let nx=mid*(.64*l1+2.12*l2+wind*(.078*s1[0]+.044*(.815*s2[0]-.579*s2[1])))+fine*wind*.035*s3[0];
        let nz=mid*(1.83*l1-.91*l2+wind*(.078*s1[1]+.044*(.579*s2[0]+.815*s2[1])))+fine*wind*.035*s3[1];
        if(z<10){
          if(ageA<2.85){const a=ripple(x+2.14,z-5.70,ageA,.43);nx+=a*(x+2.14);nz+=a*(z-5.70);}
          if(ageB<2.85){const b=ripple(x-1.22,z-5.90,ageB,.48);nx+=b*(x-1.22);nz+=b*(z-5.90);}
        }
        const contact=.12+.88*smooth(.1,27,sy-level),dx=(sx-600)/LakeSpur.canvasFocal;
        const ax=clamp(sx+1090*contact*vy*(nx+dx*nz)-startX,0,sw-1.001);
        const ay=clamp(2*level-sy+1090*contact*(nz+dx*nx)-startY,0,sh-1.001);
        const ix=Math.floor(ax),iy=Math.floor(ay),fx=ax-ix,fy=ay-iy,k=(ix+iy*sw)*4;
        const w0=(1-fx)*(1-fy),w1=fx*(1-fy),w2=(1-fx)*fy,w3=fx*fy;
        const ndv=clamp(vy-vx*nx-vz*nz,.008,1),f=.022+.978*(1-ndv)**5;
        const spread=.012+.017*wind+.013*(1-fine),hx=(nx-fields[j+10])/(spread*.88),hz=(nz-fields[j+11])/(spread*1.12);
        const flecks=.24+.76*smooth(-.32,.43,.68*s1[1]+.39*s3[1]);
        const gleam=hx*hx+hz*hz<17?Math.exp(-.5*(hx*hx+hz*hz))*(.48+.52*wind)*(.54+fine*(flecks-.54))*direct:0;
        let br=.009,bg=.040,bb=.048;
        if(d<5.3){
          const rayY=Math.sqrt(1-.7502**2*(1-vy*vy)),length=d/rayY;
          const bx=x+(-.7502*vx+.34*nx)*length,bz=z+(-.7502*vz+.34*nz)*length;
          const u=(.948*bx+.318*bz)/1.67+.047*sine(.70*bz+.32*bx),v=(-.318*bx+.948*bz)/1.67+.04*sine(.75*bx-.27*bz);
          const ki=4*((Math.floor(u*1024)&1023)+((Math.floor(v*1024)&1023)<<10));
          const rock=4*((Math.floor(u*2048-13*(relief[ki+2]/255-.5))&2047)+((Math.floor(v*2048-20*(relief[ki+2]/255-.5))&2047)<<11));
          const sparkle=1+.18*(1-smooth(.85,2.4,d))*clamp((s1[1]-.25*s2[0])*.98,-.5,1);
          const lit=(.77+.30*relief[ki+2]/255+.15*(relief[ki+1]/255-.5))*sparkle;
          const path=d*(1/rayY+1.08);
          br+=Math.exp(-path*.75)*(lin[bed[rock]]*lit*.99*(.71+.52*direct)-br);
          bg+=Math.exp(-path*.41)*(lin[bed[rock+1]]*lit*.97*(.82+.275*direct)-bg);
          bb+=Math.exp(-path*.54)*(lin[bed[rock+2]]*lit*.86*.93-bb);
        }
        for(let ch=0;ch<3;ch++){
          const base=k+ch,refl=lin[Math.round(w0*sky[base]+w1*sky[base+4]+w2*sky[base+4*sw]+w3*sky[base+4*sw+4])];
          const body=ch===0?br:ch===1?bg:bb;
          const transmission=ch===0?.967:ch===1?.980:.987;
          dest[index+ch]=srgb(body+(refl*transmission-body)*f+gleam*(ch===0?.45:ch===1?.287:.124));
        }
        dest[index+3]=255;
      }
      paint.putImageData(frame,0,0);ctx.drawImage(tile,cutLeft,cutTop,cutW,cutH);
    };
  }
  return {create};
})();
