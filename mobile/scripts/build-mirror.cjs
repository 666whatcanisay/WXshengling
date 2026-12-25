const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist');
if(path.resolve(dist)!==path.resolve(__dirname,'../dist')||!fs.existsSync(path.join(root,'capacitor.config.json')))throw Error('Unexpected build directory');
fs.rmSync(dist,{recursive:true,force:true});
function run(file,args,options={}){const r=spawnSync(process.execPath,[file,...args],{cwd:root,stdio:'inherit',...options});if(r.status!==0)process.exit(r.status||1);}
run('scripts/prepare-mirror.cjs',[]);
run('node_modules/@morjs/cli/bin/cli.js',['compile','--config','mor.config.cjs','--name','android','--production'],{env:{...process.env,DISABLE_V8_COMPILE_CACHE:'1'}});
require('./finalize-mirror.cjs')(dist);
console.log('All original pages and pet artwork packaged.');
