// Canvas uses the same material samples, wing bending and behavioural clocks as the
// spatial renderer. Draw directly into the zoomed viewport and the reflection pass.
const LakeWildlifeCanvas=(()=>{
  const pi=Math.PI;
  const {patch,profile}=LakeAnatomy;
  const oval=(c,x,y,rx,ry,ink,angle=0)=>{
    c.fillStyle=ink;c.beginPath();c.ellipse(x,y,rx,ry,angle,0,2*pi);c.fill();
  };
  function stroke(c,points,ink,width){
    c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
    c.strokeStyle=ink;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.stroke();
  }
  function visible(c,x,y,radius) {
    const m=c.getTransform(),px=m.a*x+m.c*y+m.e,py=m.b*x+m.d*y+m.f;
    const r=radius*(Math.hypot(m.a,m.b)+Math.hypot(m.c,m.d));
    return px>=-r && py>=-r && px<=c.canvas.width+r && py<=c.canvas.height+r;
  }
  function skyBird(c,t,i){
    const p=LakeWildlife.heronFlight(t,i),depth=-p.z;if(depth<5)return;
    const size=826/depth,x=600+p.x*size,y=372-(p.y-1.68)*size;
    LakeEncounters.canvas(i?'heron1':'heron0',c,x,y,size*.95);
    if(!visible(c,x,y,size*1.2))return;
    const yaw=p.yaw+Math.atan2(p.x,depth),forward=Math.cos(yaw),lateral=Math.sin(yaw),elev=(p.y-1.68)/depth;
    function wing(side){
      const steps=window.wangyuanViewport.state.zoom>2?17:8,rows=LakeAnatomy.wingRowsAt(p,side,steps);
      function point(u,q){
        const [x,y,z]=LakeAnatomy.wingPoint(rows[Math.round(u*steps)],q);
        return [(.047+x)*forward+(z+side*.066)*lateral,.05+y+z*(elev+p.bank)];
      }
      c.beginPath();
      for(let i=0;i<=steps;i++){const a=point(i/steps,0);i?c.lineTo(...a):c.moveTo(...a);}
      for(let i=steps;i>=0;i--)c.lineTo(...point(i/steps,1));
      c.closePath();c.fillStyle='#666f75';c.fill();
      patch(c,side*(p.lift+p.bank)>elev?'wingBelow':'wingAbove',steps,2,point);
    }
    c.save();c.translate(x,y);c.scale(size,-size);c.rotate(p.pitch);
    wing(-1);c.save();c.scale(forward,1);
    for(const s of [-1,1]){
      stroke(c,[[-.16,-.035],[-.33,-.057+s*.015],[-.42,-.047+s*.014],[-.60+s*.028,-.085+s*.009]],'#817761',.008);
      stroke(c,[[-.55,-.076+s*.006],[-.64+s*.020,-.091+s*.013]],'#756b59',.004);
    }
    profile(c,'heronBody',[[-.36,.012,.008],[-.27,.018,.063],[-.12,.025,.099],[.01,.031,.110],[.123,.033,.095],[.19,.035,.049]]);
    profile(c,'heronThroat',[[.07,.045,.062],[.157,.008,.070],[.229,-.013,.049],[.268,.032,.044],[.303,.091,.040],[.344,.135,.033]]);
    profile(c,'heronHead',[[.295,.131,.020],[.328,.150,.037],[.367,.153,.044],[.403,.149,.033],[.429,.147,.020],[.485,.146,.014],[.581,.143,.001]]);
    stroke(c,[[.349,.180],[.308,.185],[.25,.161],[.201,.150]],'#4f555a',.004);
    c.restore();wing(1);c.restore();
  }
  const ground=x=>403-(x-714)*.099+4*Math.sin(x*.034);
  function distant(c,t){
    for(const [x,y,sign] of [[815,368,1],[842,363,-1],[872,356,1]])stroke(c,[[x-7*sign,y+9],[x-2,y+1],[x+1.8,y-.3]],'#75745b',.37);
    ForestAnimals.drawCanvas(c,t,ground,visible);
    skyBird(c,t,1);skyBird(c,t,0);
  }
  const reedTip=(reed,t)=>[reed.x+reed.lean+4*Math.sin(t*.79+reed.phase),685-reed.h];
  function dragon(c,t,reed) {
    const [rx,ry]=reedTip(reed,t),p=LakeWildlife.dragonPose(t),x=rx-13,y=ry-24+.72*(1-p.air);
    LakeEncounters.canvas('dragon',c,x+158*p.x,y-154*p.y,11);
    if(!visible(c,x+158*p.x,y-154*p.y,26)&&!visible(c,rx,ry,30))return;
    c.save();stroke(c,[[rx,ry-11],[rx-3,ry-16],[rx-9,ry-23],[x,y]],'#a89d7b',.54);
    for(let j=1;j<=7;j++){const u=j/8,px=rx+(x-rx)*u,py=ry-11+(y-ry+11)*Math.sin(u*1.57),s=j%2?1:-1;
      stroke(c,[[px,py],[px+1.2*s,py-1.9],[px+1.9*s,py-2.6]],'#c5b48b',.23);
    }
    c.translate(x+158*p.x,y-154*p.y);c.scale(174,-174);c.rotate(p.pitch);
    const sideX=Math.sin(p.yaw),front=Math.cos(p.yaw);
    c.translate(-.0078*front,.010);
    function wing(side,hind,ghost=0){
      const name=hind?'hindMembrane':'foreMembrane',coords=WangyuanAssets.faunaSurvey.wings[name],len=hind?.050:.052;
      const tilt=p.roll+ghost+side*(hind?-.08:.12);
      patch(c,name,8,1,(u,q)=>{
        const pair=coords[Math.round(u*(coords.length-1))],z=side*len*u;
        const chord=(hind?-.0002:.0068)+(hind?-.005:.007)*u+len*(pair[0]+(pair[1]-pair[0])*q);
        return [front*chord+sideX*z*Math.cos(tilt),.0066+z*(Math.sin(tilt)+.09)];
      });
    }
    for(const s of [-1,1])for(const hind of [false,true]){
      if(p.air>.015){c.save();c.globalAlpha=.27*p.air;wing(s,hind,-.48);wing(s,hind,.44);c.restore();}
      c.save();c.globalAlpha=1-.36*p.air;wing(s,hind);c.restore();
    }
    c.scale(front,1);
    profile(c,'hawkerAbdomen',[[-.056,.001,.0011],[-.047,.001,.0022],[-.034,0,.0020],[-.019,0,.0022],[-.010,0,.0028],[-.004,0,.0027]]);
    profile(c,'hawkerSide',[[-.007,.002,.0022],[-.004,.003,.005],[.002,.003,.0067],[.009,.004,.0057],[.013,.004,.0031]]);
    for(let n=0;n<3;n++)stroke(c,[[.006-n*.003,.001],[.009-n*.003,-.005],[.007-n*.002,-.009+.005*p.air],[.009-n*.002,-.010+.005*p.air]],'#625c48',.00055);
    const attention=LakeEncounters.forAnimal('dragon');
    c.rotate(.17*attention.attention);
    profile(c,'hawkerEye',[[.008,.006,.001],[.011,.007,.0039],[.015,.007,.0045],[.019,.006,.0021]]);
    c.restore();
  }
  return {distant,dragon,reedTip};
})();
