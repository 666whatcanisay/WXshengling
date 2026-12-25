const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{createHash}=require('crypto');
const root=path.resolve(__dirname,'../..'),yauzl=require(path.join(root,'.migration/node24-cloud-ops/node_modules/yauzl'));
const hash=b=>createHash('sha256').update(b).digest('hex');
(async()=>{const entries=[];let checked=0,manifest,plugins;await new Promise((resolve,reject)=>yauzl.open(path.join(root,'mobile/release/forest-0.2.0.apk'),{lazyEntries:true},(err,zip)=>{
 if(err)return reject(err);zip.on('error',reject);zip.on('end',resolve);zip.on('entry',e=>{entries.push(e.fileName);const prefix='assets/public/';
 if(e.fileName.startsWith(prefix)&&!e.fileName.endsWith('/')){const relative=e.fileName.slice(prefix.length),file=path.join(root,'mobile/dist',relative);if(fs.existsSync(file)){zip.openReadStream(e,(err,s)=>{if(err)return reject(err);const parts=[];s.on('data',b=>parts.push(b));s.on('end',()=>{try{assert.equal(hash(Buffer.concat(parts)),hash(fs.readFileSync(file)),relative);checked++;zip.readEntry();}catch(e){reject(e)}});});return;}}
 zip.readEntry();});zip.readEntry();}));
 const expected=JSON.parse(fs.readFileSync(path.join(root,'mobile/dist/mirror-manifest.json')));assert.equal(expected.pages.length,20);const images=entries.filter(p=>p.startsWith('assets/public/pet-art/portrait/art/')&&p.endsWith('.png'));assert.equal(images.length,144);assert.ok(entries.includes('assets/capacitor.plugins.json'));
 const report={version:'0.2.0',webFilesMatched:checked,routes:expected.pages.length,petImages:images.length,capacitorPluginManifestPresent:true};fs.writeFileSync(path.join(root,'mobile/build/apk-content-check.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(e=>{console.error(e.message);process.exitCode=1});
