const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function fixture(){
 const callbacks={},seen=[],store=new Map();
 const connection={session:null,saveSession(s){this.session=s},async call(action,data){seen.push({action,data});if(action==='mobileLogin')return {token:'new',user:{id:'a',openid:'owner-a'}};if(action==='mobileGetFileUrls')return {fileList:[{tempFileURL:'https://example.test/avatar.jpg'}]};return {value:1};}};
 const platform={getStorageSync:({key})=>({data:store.get(key)}),setStorageSync:({key,data})=>store.set(key,data),removeStorageSync:({key})=>store.delete(key),showToast:o=>seen.push(o),confirm:async()=>({confirm:false}),alert:async()=>{},showActionSheet:async()=>({index:2}),hideLoading:async()=>{},setClipboard:async o=>seen.push(o),previewImage:o=>seen.push(o)};
 const mor={},exports={};
 vm.runInNewContext(fs.readFileSync(require.resolve('../mirror/native-bridge.cjs'),'utf8'),{exports,require:name=>name==='./keyboard-viewport'?{install(){}}:name==='./native-api'?connection:name==='@morjs/runtime-web/lib/api'?{default:platform}:name==='@morjs/api'?{mor}:name==='@capacitor/core'?{Capacitor:{isNativePlatform:()=>false}}:(()=>{throw Error(name)})(),document:{createElement:()=>({}),head:{appendChild(){}},querySelector:()=>null},window:{addEventListener:(name,cb)=>callbacks[name]=cb},console});
 exports.install();return {exports,mor,platform,connection,seen,store};
}
test('native bridge keeps the new session through original login cache reset, then logs out',async()=>{
 const f=fixture();let callback;
 const result=await f.mor.cloud.callFunction({name:'login-node24',data:{action:'accountLogin',data:{username:'a',password:'test-only'}},success:r=>callback=r});
 assert.equal(result.result.data.openid,'owner-a');assert.equal(callback.result.data.id,'a');
 f.exports.clearSession();assert.equal(f.connection.session.token,'new');
 f.exports.clearSession();assert.equal(f.connection.session,null);assert.equal(f.seen.at(-1).action,'mobileLogout');
});
test('original storage and interactive APIs retain WeChat argument and result shapes',async()=>{
 const f=fixture();f.mor.setStorageSync('one',{id:1});assert.equal(f.mor.getStorageSync('one').id,1);f.mor.removeStorageSync('one');assert.equal(f.mor.getStorageSync('one'),undefined);
 assert.equal((await f.mor.showModal({})).cancel,true);assert.equal((await f.mor.showModal({showCancel:false})).confirm,true);assert.equal((await f.mor.showActionSheet({itemList:['a','b','c']})).tapIndex,2);
 f.mor.showToast({title:'失败',icon:'none'});assert.equal(f.seen.at(-1).content,'失败');
});
test('bridge reports unsupported WeChat auth and service errors without inventing an identity',async()=>{
 const f=fixture();let fail;
 await assert.rejects(f.mor.login({fail:e=>fail=e}),/原账号/);assert.match(fail.errMsg,/原账号/);assert.equal(f.connection.session,null);
 await assert.rejects(f.mor.cloud.callFunction({name:'unknown',data:{}}),/未开放/);
 assert.equal(await f.exports.imageUrl('cloud://env.bucket/avatars/own.jpg'),'https://example.test/avatar.jpg');
});
test('dataset compatibility parses values safely without eval, including absent boolean flags',()=>{
 const source=fs.readFileSync(require.resolve('@morjs/runtime-web/lib/runtime/dsl/attribute-value'),'utf8');
 const patched=require('../scripts/dataset-loader.cjs')(source),exports={};vm.runInNewContext(patched,{exports});
 assert.equal(exports.parseDatasetValue('$.undefined()'),undefined);assert.equal(exports.parseDatasetValue('$.value(false)'),false);
 assert.equal(exports.parseDatasetValue('$.value(12)'),12);assert.equal(exports.parseDatasetValue('plain'),'plain');
 assert.equal(exports.parseDatasetValue('$.value({"owner":"a"})').owner,'a');
 assert.equal(exports.parseDatasetValue('$.value(globalThis.steal())'),'$.value(globalThis.steal())');
});
