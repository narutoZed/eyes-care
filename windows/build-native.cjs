'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const {promisify} = require('node:util');
const execFile = promisify(require('node:child_process').execFile);

async function build(output) {
  if(process.platform !== 'win32') throw Error('Build the screen saver on Windows');
  const root = path.join(process.env.SystemRoot,'Microsoft.NET');
  const src = path.join(__dirname,'native');
  for(const dir of ['Framework64','Framework']) {
    const fx = path.join(root,dir,'v4.0.30319'), csc = path.join(fx,'csc.exe');
    try { await fs.access(csc); } catch { continue; }
    const references=[];
    for(const name of ['WindowsBase','PresentationCore','PresentationFramework','System.Xaml']){
      const candidates=[path.join(fx,'WPF',name+'.dll'),path.join(fx,name+'.dll')];
      let found;
      for(const file of candidates){try{await fs.access(file);found=file;break;}catch{}}
      references.push('/reference:'+(found||name+'.dll'));
    }
    await execFile(csc,['/nologo','/codepage:65001','/optimize+','/target:winexe','/platform:anycpu',
      '/win32manifest:'+path.join(src,'lake.manifest'),'/reference:System.dll',
      '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',...references,
      '/out:'+output,path.join(src,'LakeHost.cs')],{windowsHide:true});
    return;
  }
  throw Error('请启用 Windows 的 .NET Framework 4.x 组件后重试');
}
module.exports = build;
if(require.main===module) build(path.resolve(process.argv[2])).catch(e=>{console.error(e.stdout||e.message);process.exitCode=1;});
