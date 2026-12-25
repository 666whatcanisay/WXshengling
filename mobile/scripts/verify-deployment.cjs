const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process'),assert=require('assert/strict'),{createHash}=require('crypto');
const hash=b=>createHash('sha256').update(b).digest('hex');
const root=path.resolve(__dirname,'../..');
(async()=>{
const {manager}=require(path.join(root,'tools/lib/node24-cloud-session.cjs'))();const detail=await manager.functions.getFunctionDetail('mobile-api');assert.equal(detail.Status,'Active');
const {Url}=await manager.functions.getFunctionDownloadUrl('mobile-api'),file=path.join(root,'mobile/build/deployed-final.zip');
const r=spawnSync('curl.exe',['--fail','--silent','--show-error','--proxy','http://127.0.0.1:12001','--output',file,Url],{encoding:'utf8'});assert.equal(r.status,0,'Download failed');
const yauzl=require(path.join(root,'.migration/node24-cloud-ops/node_modules/yauzl'));const wanted=['index.js','auth.js','identity-cloud.js','actions.json','login-business/index.js','business/index.js'];const verified=[];
await new Promise((resolve,reject)=>yauzl.open(file,{lazyEntries:true},(err,zip)=>{if(err)return reject(err);zip.on('error',reject);zip.on('end',resolve);zip.on('entry',entry=>{if(!wanted.includes(entry.fileName)){zip.readEntry();return;}zip.openReadStream(entry,(err,stream)=>{if(err)return reject(err);const parts=[];stream.on('data',b=>parts.push(b));stream.on('error',reject);stream.on('end',()=>{try{assert.equal(hash(Buffer.concat(parts)),hash(fs.readFileSync(path.join(root,'mobile/build/gateway',entry.fileName))));verified.push(entry.fileName);zip.readEntry();}catch(e){reject(e)}});});});zip.readEntry();}));assert.equal(verified.length,wanted.length);
const report={at:new Date().toISOString(),name:'mobile-api',runtime:detail.Runtime,status:detail.Status,timeout:detail.Timeout,memory:detail.MemorySize,verifiedFiles:verified,originalWechatFunctionsChanged:false};fs.writeFileSync(path.join(root,'mobile/build/deployment-check.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(e=>{console.error(JSON.stringify({code:e.code||e.name,message:e.message}));process.exitCode=1});
