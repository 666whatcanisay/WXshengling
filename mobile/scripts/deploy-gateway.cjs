const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../..');
(async()=>{
const {manager}=require(path.join(root,'tools/lib/node24-cloud-session.cjs'))();
const name='mobile-api',folder=path.join(root,'mobile/build/deploy-'+Date.now());fs.mkdirSync(folder,{recursive:true});
const before=await manager.functions.getFunctionDetail(name);assert.equal(before.Runtime,'Nodejs24.11');assert.equal(before.Status,'Active');
const {Url}=await manager.functions.getFunctionDownloadUrl(name);
const download=spawnSync('curl.exe',['--fail','--silent','--show-error','--proxy','http://127.0.0.1:12001','--output',path.join(folder,'before.zip'),Url],{encoding:'utf8'});assert.equal(download.status,0,'Backup download failed');
const addFiles=['index.js','auth.js','identity-cloud.js','actions.json','login-business/index.js','business/index.js','business/lib'];
const functions=path.join(folder,'functions');
for(const file of addFiles){const dest=path.join(functions,name,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.cpSync(path.join(root,'mobile/build/gateway',file),dest,{recursive:true});}
await manager.functions.updateFunctionCode({func:{name,runtime:'Nodejs24.11',installDependency:false},functionPath:path.join(root,'mobile/build/gateway'),deployMode:'cos'});
const after=await manager.functions.getFunctionDetail(name);
const report={function:name,before:{runtime:before.Runtime,status:before.Status},after:{runtime:after.Runtime,status:after.Status},backup:path.join(folder,'before.zip'),updatedFiles:addFiles};
fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(e=>{console.error(JSON.stringify({error:e.code||e.name,message:e.message}));process.exitCode=1});
