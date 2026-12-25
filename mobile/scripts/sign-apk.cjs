const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),{randomBytes}=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const jdk=process.env.JAVA_HOME;
if(!jdk)throw new Error('Set JAVA_HOME to the full JDK used for the Android build');
const sdk=process.env.ANDROID_HOME || 'D:/Temp/forest-android-sdk';
const keys=path.join(root,'.migration/android-signing');
fs.mkdirSync(keys,{recursive:true});
const store=path.join(keys,'forest-release.p12'),password=path.join(keys,'store-password.txt');
function run(command,args){
  const result=spawnSync(command,args,{encoding:'utf8'});
  if(result.status!==0)throw new Error(result.stderr || result.stdout || 'Signing command failed');
  return result.stdout+result.stderr;
}
if(!fs.existsSync(store)){
  if(!fs.existsSync(password))fs.writeFileSync(password,randomBytes(32).toString('hex')+'\n',{mode:0o600});
  run(path.join(jdk,'bin/keytool.exe'),['-genkeypair','-alias','forest','-keyalg','RSA','-keysize','3072','-validity','10000','-storetype','PKCS12','-keystore',store,'-storepass:file',password,'-keypass:file',password,'-dname','CN=AI Self Discipline Forest']);
}
if(!fs.existsSync(password))throw new Error('Existing signing key password file is missing; do not replace the key');
const tools=path.join(sdk,'build-tools/35.0.0');
const source=process.env.FOREST_UNSIGNED_APK || path.join(root,'mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk');
run(path.join(tools,'zipalign.exe'),['-c','-p','4',source]);
const version=JSON.parse(fs.readFileSync(path.join(root,'mobile/package.json'))).version;
if(!/^\d+\.\d+\.\d+$/.test(version))throw new Error('Invalid release version');
const output=path.join(root,'mobile/release/forest-'+version+'.apk');
fs.mkdirSync(path.dirname(output),{recursive:true});
run(path.join(jdk,'bin/java.exe'),['-jar',path.join(tools,'lib/apksigner.jar'),'sign','--ks',store,'--ks-key-alias','forest','--ks-pass','file:'+password,'--out',output,source]);
const verification=run(path.join(jdk,'bin/java.exe'),['-jar',path.join(tools,'lib/apksigner.jar'),'verify','--verbose','--print-certs',output]);
console.log(verification);
console.log(JSON.stringify({apk:output,size:fs.statSync(output).size,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(output)).digest('hex')}));
