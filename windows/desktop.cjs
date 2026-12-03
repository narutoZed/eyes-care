'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {setTimeout:sleep}=require('node:timers/promises');
const build=require('./build-native.cjs');
const version=require('./package.json').version;

module.exports=function desktopControls(userData,onLost){
  const directory=path.join(userData,'landscape',version);
  const exe=path.join(directory,'望远山湖.scr');
  let installation=null,wall=null,serial=0;
  async function install(){
    try{await Promise.all([exe,'lake.mp4','lake.jpg'].map(f=>fs.access(path.isAbsolute(f)?f:path.join(directory,f))));return exe;}
    catch{}
    const parent=path.dirname(directory);
    await fs.mkdir(parent,{recursive:true});
    const stage=await fs.mkdtemp(path.join(parent,'prepare-'));
    try{
      const resources=path.resolve(__dirname,'../src');
      await Promise.all(['lake.mp4','lake.jpg'].map(name=>fs.copyFile(path.join(resources,'桌面',name),path.join(stage,name))));
      await fs.copyFile(path.join(resources,'实景','来源.html'),path.join(stage,'来源.html'));
      const compiled=path.join(__dirname,'native','Wangyuan.scr'),dest=path.join(stage,path.basename(exe));
      try{await fs.copyFile(compiled,dest);}catch(e){if(e.code!=='ENOENT')throw e;await build(dest);}
      try{await fs.rename(stage,directory);}catch(e){await fs.access(exe);}
      return exe;
    }finally{await fs.rm(stage,{recursive:true,force:true});}
  }
  function prepare(){
    if(!installation)installation=install().finally(()=>{installation=null;});
    return installation;
  }
  function stop(){serial++;if(wall){const old=wall;wall=null;old.kill();}}
  async function wallpaper(){
    if(wall)return;
    const request=++serial;
    await prepare();
    const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'wangyuan-wall-')),report=path.join(tmp,'status');
    try{
      if(serial!==request)return;
      const proc=spawn(exe,['/wallpaper',String(process.pid),report],{stdio:'ignore',windowsHide:true});
      wall=proc;
      let failure;proc.once('error',e=>{failure=e;});
      proc.once('exit',()=>{if(wall===proc){wall=null;onLost();}});
      const limit=Date.now()+20000;
      while(Date.now()<limit){
        if(serial!==request)return;
        let status='';try{status=(await fs.readFile(report,'utf8')).replace(/^\uFEFF/,'');}catch{}
        if(status==='playing')return;
        if(failure||status.startsWith('error:')||proc.exitCode!==null)throw failure||Error(status||'系统未能播放壁纸');
        await sleep(150);
      }
      throw Error('壁纸播放器未能就绪，请检查系统媒体组件后重试');
    }catch(e){if(serial===request)stop();throw e;}
    finally{await fs.rm(tmp,{recursive:true,force:true});}
  }
  async function screensaver(){
    const installed=await prepare();
    // Windows registers the specific .scr for this user and opens its settings.
    const dll=path.join(process.env.SystemRoot,'System32','rundll32.exe');
    await new Promise((ok,fail)=>{
      const proc=spawn(dll,['desk.cpl,InstallScreenSaver',installed],{stdio:'ignore',windowsHide:false});
      proc.once('error',fail);proc.once('spawn',()=>{proc.unref();ok();});
    });
  }
  return {wallpaper,stop,screensaver,prepare};
};
