// Spatially coherent fields for terrain, moisture, cloud density and surface roughness.
const Nature = (() => {
  const noiseTable = new Float32Array(256*256);
  const random = seededRandom(803129);
  for (let i=0; i<noiseTable.length; i++) noiseTable[i]=random();
  const mix=(a,b,t)=>a+(b-a)*t;
  const clamp=x=>Math.max(0,Math.min(1,x));
  function noise(x,y) {
    const ix=Math.floor(x), iy=Math.floor(y);
    let u=x-ix,v=y-iy;
    u=u*u*(3-2*u);v=v*v*(3-2*v);
    const row=(iy&255)*256, next=((iy+1)&255)*256, col=ix&255, right=(ix+1)&255;
    return mix(mix(noiseTable[row+col],noiseTable[row+right],u),mix(noiseTable[next+col],noiseTable[next+right],u),v);
  }
  function field(x,y) {
    let result=0,weight=.53333;
    for(let i=0;i<4;i++){
      result+=noise(x,y)*weight;
      const xx=x*1.82+y*.93+17.21;
      y=y*1.82-x*.93+9.12;x=xx;weight*=.5;
    }
    return result;
  }
  function layer(w=1200,h=675) {
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;
    return cv;
  }
  function sky(c,h,{top,edge,sun,cloud,seed=0,amount=.5}) {
    const cv=layer(1000,Math.ceil(h*5/6)), cc=cv.getContext('2d'), im=cc.createImageData(cv.width,cv.height);
    for(let y=0;y<cv.height;y++) {
      const v=y/(cv.height-1), altitude=1-v,depth=1/(.28+altitude*1.9);
      const base=1-Math.pow(altitude,.70), cy=depth*1.8+seed*3.17;
      for(let x=0;x<cv.width;x++) {
        const u=x/cv.width, cx=(u-.5)*depth*4.0+seed;
        const cloudBase=field(cx*1.7,cy);
        const plume=clamp((cloudBase-.42)*3.15)*amount*Math.min(1,altitude*8);
        const wisps=field(cx*5.5+7,cy*7.3-8);
        const opacity=clamp(plume*(.57+.86*wisps));
        const relief=noise(cx*5+11,cy*5)-noise(cx*5+10.78,cy*5-.16);
        const dx=u-sun[0],dy=(v-sun[1])*(h/1200);
        const halo=Math.exp(-(dx*dx+dy*dy)*22)*sun[2];
        const k=(y*cv.width+x)*4;
        for(let j=0;j<3;j++) {
          const ambient=mix(top[j],edge[j],base)+halo*[33,19,-1][j];
          im.data[k+j]=mix(ambient,cloud[j]+relief*33+(wisps-.5)*23,opacity);
        }
        im.data[k+3]=255;
      }
    }
    cc.putImageData(im,0,0);c.drawImage(cv,0,0,1200,h);
  }

  // Cast columns through a perspective height field and shade visible surfaces using
  // their world-space slopes. Re-use the depth samples when estimating cast shadows.
  function terrain(c,{horizon=375,bottom=410,seed=11,snow=false,relief=1,fog=[165,183,185],haze=.65}) {
    const cols=900, rows=580, near=165, step=Math.log(3370/near)/(rows-1);
    const heights=new Float32Array(cols*rows), distances=new Float32Array(rows);
    const eye=39, focal=835;
    for(let iz=0;iz<rows;iz++){
      const z=near*Math.exp(iz*step);distances[iz]=z;
      for(let ix=0;ix<cols;ix++) {
        const x=(ix/(cols-1)-.5)*1200*z/focal;
        const warp=(field(x*.0016+seed,z*.0014)-.5)*185;
        const a=x+warp;
        const ridge=(center,width)=>Math.exp(-Math.pow((z-center)/width,2));
        const close=ridge(735+90*Math.sin(a*.0038+seed),208)*(85+49*Math.sin(a*.0042+.9));
        const middle=ridge(1470+175*Math.sin(a*.0023+seed),345)*(262+108*Math.sin(a*.0041+1));
        const back=ridge(2470+205*Math.sin(a*.0017),448)*(585+186*Math.sin(a*.0031+seed));
        const coarse=field(a*.0015+seed,z*.0016+2);
        const crags=field(a*.0037+seed+4,z*.0057);
        const fine=field(a*.016,z*.014+7);
        heights[iz*cols+ix]=(close+middle+back)*relief*(.86+(coarse-.5)*.84+(crags-.5)*.23)+(fine-.5)*Math.min(25,(close+middle+back)*.09);
      }
    }
    const cv=layer(1200,bottom), cc=cv.getContext('2d'), im=cc.createImageData(1200,bottom);
    const range=new Float32Array(1200*bottom);
    const tint=[0,0,0],base=[0,0,0];
    for(let sx=0;sx<1200;sx++){
      const index=sx/1199*(cols-1),ix=Math.min(cols-2,Math.floor(index)),f=index-ix,ray=(sx-600)/focal;
      let ceiling=bottom, oldY=bottom+400,oldZ=near;
      for(let iz=1;iz<rows-1 && ceiling>0;iz++){
        const z=distances[iz],at=iz*cols+ix;
        const h=mix(heights[at],heights[at+1],f),screenY=horizon-(h-eye)*focal/z;
        if(screenY<ceiling){
          const end=Math.max(0,Math.ceil(screenY));
          const gx=(heights[at+1]-heights[at])/((1200/(cols-1))*z/focal);
          const dz=distances[iz+1]-distances[iz-1];
          const gz=(heights[at+cols]-heights[at-cols])/dz-gx*ray;
          const normal=1/Math.sqrt(1+gx*gx+gz*gz);
          const light=clamp((gx*.76+.49+gz*.44)*normal);
          const shadowZ=z-55,shadowX=ray*z-93;
          const si=Math.round(Math.log(shadowZ/near)/step);
          const sj=Math.round((shadowX/shadowZ*focal/1200+.5)*(cols-1));
          const inShade=si>=0 && sj>=0 && sj<cols ? clamp((heights[si*cols+sj]-h-38)/40):0;
          const lit=light*(1-.72*inShade);
          const air=.07+haze*(1-Math.exp(-z/1550));
          for(let sy=ceiling-1;sy>=end;sy--){
            const depth=mix(z,oldZ,clamp((sy-screenY)/Math.max(.001,oldY-screenY)));
            const wx=ray*depth,grain=field(wx*.15+seed,depth*.19);
            const strata=noise(wx*.044+depth*.027,depth*.065);
            const rock=clamp((1-normal)*2.7+(h-260)*.002+(strata-.5)*.77);
            const cover=snow?clamp((normal-.45)*1.75+(h-105)*.002+(grain-.5)*1.05):clamp((h-570)*.007+normal*.64-.85+(grain-.5)*.83);
            const variation=(grain-.5)*(snow?42:60)+(strata-.5)*17;
            base[0]=mix(48,96,rock);base[1]=mix(66,93,rock);base[2]=mix(61,90,rock);
            for(let j=0;j<3;j++) {
              const stone=base[j]*(.64+lit*1.16)+lit*[32,21,9][j]+variation;
              const powder=[137,156,177][j]+lit*[112,86,65][j]-inShade*16+variation*.38;
              tint[j]=mix(mix(stone,powder,cover),fog[j],air);
            }
            range[sy*1200+sx]=depth;
            const k=(sy*1200+sx)*4;im.data[k]=tint[0];im.data[k+1]=tint[1];im.data[k+2]=tint[2];im.data[k+3]=255;
          }
          ceiling=Math.min(ceiling,end);
        }
        oldY=screenY;oldZ=z;
      }
    }
    cc.putImageData(im,0,0);
    // Place each stand on the visible terrain below the local tree line.
    const rng=seededRandom(seed*117);
    for(let row=100;row<bottom;row++){
      for(let j=0;j<121;j++){
        const x=Math.floor(rng()*1200),y=row+rng(),i=row*1200+x,z=range[i];
        if(!z)continue;
        const elevation=eye+(horizon-y)*z/focal,wx=(x-600)*z/focal;
        const woods=field(wx*.012+seed,z*.015);
        if(elevation>110+woods*190 || woods<.29)continue;
        const height=(2.5+rng()*4.6)*focal/z,width=height*(.14+rng()*.12),k=i*4;
        const shade=(snow?.20:.42)+(.28*rng())+.23*clamp(z/1900);
        cc.fillStyle='rgba('+Math.round(im.data[k]*.50)+','+Math.round(im.data[k+1]*.60)+','+Math.round(im.data[k+2]*.57)+','+shade+')';
        cc.beginPath();cc.moveTo(x,y-height);cc.lineTo(x+width*.62,y-height*.42);
        cc.lineTo(x+width*.4,y-height*.45);cc.lineTo(x+width,y);cc.lineTo(x-width,y-.4);cc.closePath();cc.fill();
        if(snow || rng()>.55) {
          cc.fillStyle=snow?'rgba(224,234,236,.65)':'rgba(146,157,117,.38)';
          cc.fillRect(x-width*.56,y-height*.43,width*.61,Math.min(1,height*.14));
        }
      }
    }
    c.drawImage(cv,0,0);
  }

  // Painterly geometry supplies a mask; coherent structure supplies local material colour.
  function material(c,path,bounds,sample) {
    const [left,top,w,h]=bounds,cv=layer(Math.ceil(w),Math.ceil(h)), cc=cv.getContext('2d');
    const im=cc.createImageData(cv.width,cv.height);
    for(let y=0;y<cv.height;y++)for(let x=0;x<cv.width;x++){
      const color=sample(x+left,y+top,x/w,y/h),k=(y*cv.width+x)*4;
      im.data[k]=color[0];im.data[k+1]=color[1];im.data[k+2]=color[2];im.data[k+3]=color.length>3?color[3]:255;
    }
    cc.putImageData(im,0,0);c.save();c.clip(path);c.drawImage(cv,left,top,w,h);c.restore();
  }

  // Reflect the actual surrounding landscape. Each water scanline samples a different
  // elevation and azimuth; ripple wavelength grows towards the near bank.
  function reflection(c,source,level,t,depth=675-level,strength=1) {
    const sw=source.width/1200,sh=source.height/675;
    c.save();
    for(let y=0;y<depth;y+=1.5){
      const p=y/depth,far=1/(p+.12);
      const a=Math.sin(far*7.8+t*.94+1.3*Math.sin(far*2.9-t*.41));
      const b=Math.sin(far*16-t*1.1+p*15);
      const offset=(a*5.3+b*2.2)*(.08+p)*strength;
      const sy=Math.max(0,Math.min(674,level-y*.83+(a*9+b*4)*(.17+p)*strength));
      c.drawImage(source,3*sw,sy*sh,1194*sw,Math.max(1,1.9*sh),-12+offset,level+y,1224,1.65);
    }
    c.restore();
  }

  function snapshot(c) {
    const img=layer(1200,675);img.getContext('2d').drawImage(c.canvas,0,0,1200,675);return img;
  }
  return {noise,field,mix,clamp,layer,sky,terrain,material,reflection,snapshot};
})();

// Boughs grow at different azimuths around the trunk. Light catches their outer needles.
function evergreen(c,x,y,h,seed,{snow=0,haze=0}={}) {
  const r=seededRandom(seed), width=h*(.14+r()*.075);
  const fog=[174,190,193];
  function color(rgb,light) {
    return 'rgb('+rgb.map((v,i)=>Math.round(Nature.mix(v*light,fog[i],haze))).join(',')+')';
  }
  c.save();c.translate(x,y);
  const lean=(r()-.5)*h*.075;
  const trunk=new Path2D();trunk.moveTo(-h*.012,0);trunk.quadraticCurveTo(0,-h*.59,lean,-h);trunk.lineTo(h*.011,0);
  fillPath(c,trunk,color([82,66,54],1));
  const tiers=Math.max(12,Math.min(39,Math.ceil(h*.31)));
  for(let j=0;j<tiers;j++){
    const p=(j+.35)/tiers, cy=-h+h*p*.93, cx=lean*(1-p);
    for(let side of [-1,1]) {
      const span=width*Math.pow(p,.75)*(.60+.40*r())*side;
      const dip=h*(.027+.035*r()+p*.023),light=.63+r()*.31+(side<0?.21:0);
      const branch=new Path2D();branch.moveTo(cx,cy);
      const marks=8;
      for(let i=1;i<=marks;i++){
        const u=i/marks; branch.lineTo(cx+span*u,cy+dip*Math.sin(u*1.93)-h*.011*r());
      }
      for(let i=marks;i>=0;i--){
        const u=i/marks;branch.lineTo(cx+span*u,cy+dip*Math.sin(u*1.93)+(1-u*.7)*h*(.025+r()*.046));
      }
      branch.closePath();fillPath(c,branch,color([46,72,59],light));
      for(let i=1;i<8;i++){
        const u=(i+r()*.8)/8,bx=cx+span*u,by=cy+dip*Math.sin(u*1.93);
        const twig=new Path2D();twig.moveTo(bx,by);
        twig.quadraticCurveTo(bx+span*.16,by-h*.01,bx+span*(.17+r()*.12),by+h*(.014+r()*.021));
        strokePath(c,twig,color([84,104,75],light*(.8+r()*.4)),Math.max(.48,h*.007));
        if(snow>.05 && r()<snow*(.86+(.12*(1-p)))){
          const cap=new Path2D();cap.moveTo(bx-h*.009,by+.2);cap.quadraticCurveTo(bx+span*.085,by-h*.014,bx+span*.21,by+h*.004);
          cap.quadraticCurveTo(bx+span*.09,by+h*.020,bx-h*.009,by+.2);fillPath(c,cap,color([204,216,224],.81+r()*.20));
        }
      }
    }
  }
  c.restore();
}

// A rounded depth profile derived from the outline gives sheltered faces and holes
// their own lighting. Rock bedding continues across the visible face of each outcrop.
function weatheredRock(c,path,bounds,kind,seed) {
  const [x0,y0,w,h]=bounds, W=Math.ceil(w), H=Math.ceil(h);
  const cv=Nature.layer(W,H), cc=cv.getContext('2d');
  cc.translate(-x0,-y0);cc.fill(path,'evenodd');
  const im=cc.getImageData(0,0,W,H),d=new Float32Array(W*H),surface=new Float32Array(W*H);
  for(let i=0;i<d.length;i++) d[i]=im.data[i*4+3]>85?1000:0;
  for(let y=1;y<H-1;y++) for(let x=1;x<W-1;x++) {
    const i=y*W+x;d[i]=Math.min(d[i],d[i-1]+1,d[i-W]+1,d[i-W-1]+1.414,d[i-W+1]+1.414);
  }
  for(let y=H-2;y>=1;y--) for(let x=W-2;x>=1;x--){
    const i=y*W+x;d[i]=Math.min(d[i],d[i+1]+1,d[i+W]+1,d[i+W+1]+1.414,d[i+W-1]+1.414);
  }
  const sandy=kind==='sandstone',wet=kind==='reef';
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=y*W+x;if(!d[i])continue;
    const wx=x0+x,wy=y0+y;
    const strata=Nature.field(wx*.039+seed,wy*.16);
    const channel=Nature.field(wx*.085+seed,wy*.026);
    surface[i]=Math.sqrt(Math.min(d[i],95))*3.2+strata*(sandy?11:5)+channel*(sandy?17:8);
  }
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++) {
    const i=y*W+x;if(!d[i])continue;
    const gx=(surface[i+1]-surface[i-1])*.5, gy=(surface[i+W]-surface[i-W])*.5;
    const sunlight=Nature.clamp((.93+gx*.76+gy*.64)/Math.sqrt(1+gx*gx+gy*gy));
    const n=Nature.field((x+x0)*.11+seed,(y+y0)*.08);
    const coarse=Nature.field(x*.036+seed,y*.055+3);
    const sand=[149+coarse*56,105+coarse*55,76+coarse*51];
    const moss=Nature.clamp((.57-y/H)*2.2+(coarse-.45)*2);
    const other=wet?[77+n*27,111+n*28,101+n*24]:[77+30*moss,88+39*moss,77+13*moss];
    const base=sandy?sand:other;
    for(let k=0;k<3;k++) im.data[i*4+k]=base[k]*(.66+sunlight*.49)+(n-.5)*39+sunlight*[9,5,0][k]+(wet?9:0);
  }
  cc.putImageData(im,0,0);c.drawImage(cv,x0,y0,w,h);
}

// Reflection coordinates are perturbed in two dimensions by crossing wave trains.
// The row-sampled fallback uses the same live scenery source on machines without WebGL.
function waterSurface(source,level,{ocean=false,sunX=.30}={}) {
  const target=Nature.layer(1024,Math.ceil((675-level)*.85));
  const gl=target.getContext('webgl',{alpha:false,antialias:false,depth:false,preserveDrawingBuffer:true});
  const fallback=(c,t)=>Nature.reflection(c,source,level,t,675-level,.8);
  if(!gl)return fallback;
  try {
    return compileWater();
  } catch (error) {
    console.warn('Using the canvas water renderer:', error.message);
    return fallback;
  }
  function compileWater() {
    function shader(kind,body) {
      const s=gl.createShader(kind);gl.shaderSource(s,body);gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;
    }
    const prog=gl.createProgram();
    gl.attachShader(prog,shader(gl.VERTEX_SHADER,'attribute vec2 corner; varying vec2 uv; void main(){uv=vec2(corner.x,-corner.y)*.5+.5;gl_Position=vec4(corner,0.,1.);}'));
    gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,`precision highp float;
      varying vec2 uv;uniform sampler2D scene;uniform sampler2D noiseMap;
      uniform float time,line,sunX,ocean;
      float n(vec2 p){return texture2D(noiseMap,p/128.).r;}
      void main(){
        float p=uv.y;
        vec2 world=vec2((uv.x-.5)*21.,9.2)/(p+.21);
        float t=time*.64;
        float broad=n(world*.43+vec2(t*.12,-t*.05))-.5;
        float swell=sin(dot(world,vec2(.38,4.82))+t*1.7+2.2*broad);
        float choppy=sin(dot(world,vec2(-.52,13.4))-t*1.1+2.6*broad);
        float capillary=n(world*2.4+vec2(-t*.34,t*.26))-.5;
        float tilt=.39*swell+.29*choppy+.78*capillary;
        float reach=.11+.89*p;
        vec2 reflection=vec2(uv.x+(swell*.003+broad*.015)*reach,
          line-p*(1.-line)*.88+tilt*reach*mix(.064,.145,ocean));
        reflection=clamp(reflection,vec2(.001),vec2(.999,line-.001));
        vec3 reflected=texture2D(scene,reflection).rgb;
        vec3 deep=mix(vec3(.135,.258,.265),vec3(.15,.37,.39),ocean);
        float fresnel=.90-mix(.38,.56,ocean)*sqrt(p)+.075*tilt;
        vec3 color=mix(deep,reflected,clamp(fresnel,0.,.98));
        color+=(tilt*.035+broad*.027)*(.4+.6*p);
        float distanceX=abs(uv.x-sunX+.03*tilt);
        float shine=exp(-distanceX*distanceX/(.0009+.012*p*p))*pow(max(0.,tilt+.06),8.);
        color+=vec3(.80,.58,.28)*min(.75,shine)*mix(.13,1.,ocean);
        gl_FragColor=vec4(color,1.);
      }`));
    gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))return fallback;
    gl.useProgram(prog);
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const index=gl.getAttribLocation(prog,'corner');gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,2,gl.FLOAT,false,0,0);
    for(const [unit,name,repeat] of [[0,'scene',false],[1,'noiseMap',true]]){
      gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
      for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
      for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE);
      if(!repeat)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,source);
      else {
        const pixels=new Uint8Array(128*128),rng=seededRandom(426);
        for(let i=0;i<pixels.length;i++)pixels[i]=rng()*255;
        gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,128,128,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,pixels);
      }
      gl.uniform1i(gl.getUniformLocation(prog,name),unit);
    }
    gl.uniform1f(gl.getUniformLocation(prog,'line'),level/675);
    gl.uniform1f(gl.getUniformLocation(prog,'sunX'),sunX);
    gl.uniform1f(gl.getUniformLocation(prog,'ocean'),ocean?1:0);
    const clock=gl.getUniformLocation(prog,'time');
    return (c,t)=>{
      if(gl.isContextLost()){fallback(c,t);return;}
      gl.uniform1f(clock,t);gl.drawArrays(gl.TRIANGLES,0,3);
      c.drawImage(target,0,level,1200,675-level);
    };
  }
}
