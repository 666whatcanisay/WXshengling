const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{createHash}=require('crypto');
const root=path.resolve(__dirname,'../..');
(async()=>{
 const version=JSON.parse(fs.readFileSync(path.join(root,'mobile/package.json'))).version;
 assert.match(version,/^\d+\.\d+\.\d+$/);const apk=path.join(root,'mobile/release/forest-'+version+'.apk');assert.ok(fs.statSync(apk).size>1000000);
 const origin='https://cloud1-d5gz9j6zh654f4b36-1442834549.tcloudbaseapp.com';const prefix='android-runtime/forest-'+version;
 const url=origin+'/'+prefix+'.html';const qr=path.join(root,'mobile/release/forest-'+version+'-qr.png');
 await require(path.join(root,'mobile/build/qr/node_modules/qrcode')).toFile(qr,url,{width:320,margin:4,color:{dark:'#203b31',light:'#ffffff'},errorCorrectionLevel:'M'});
 const {manager}=require(path.join(root,'tools/lib/node24-cloud-session.cjs'))();
 await manager.hosting.uploadFiles({files:[{localPath:apk,cloudPath:prefix+'.apk'},{localPath:path.join(root,'mobile/deploy/forest-'+version+'.html'),cloudPath:prefix+'.html'},{localPath:qr,cloudPath:prefix+'-qr.png'}],parallel:1,prune:false});
 const response=await fetch(origin+'/'+prefix+'.apk',{signal:AbortSignal.timeout(60000)});assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer());
 const hash=b=>createHash('sha256').update(b).digest('hex');assert.equal(hash(bytes),hash(fs.readFileSync(apk)));
 const report={at:new Date().toISOString(),version,url,apkUrl:origin+'/'+prefix+'.apk',size:bytes.length,sha256:hash(bytes),publicDownloadVerified:true};
 fs.writeFileSync(path.join(root,'mobile/release/release-'+version+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(e=>{console.error(JSON.stringify({code:e.code||e.name,message:e.message}));process.exitCode=1});
