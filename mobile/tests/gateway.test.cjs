const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
function fixture() {
  const records = { users:new Map([['account-a',{_id:'account-a',_openid:'owner-a',username:'alpha',password:'test-password'}],['account-b',{_id:'account-b',_openid:'owner-b',username:'beta',password:'other-password'}]]), ai_plans:new Map(), mobile_push_devices:new Map() };
  const db={ collection(name) {
    const rows=records[name];
    return { doc(id) {return {
      async get(){return {data:rows.get(id)};},
      async set({data}){rows.set(id,{...data,_id:id});return {stats:{updated:1}};},
      async remove(){rows.delete(id);},
    };}, where(query){const q={skip(){return q;},limit(){return q;},async get(){return {data:[...rows.values()].filter(row=>Object.entries(query).every(([key,value])=>row[key]===value))};}};return q;},
  };},async runTransaction(callback){return callback(db);} };
  const identities=new AsyncLocalStorage();
  const cloud={init(){},database(){return db;},withIdentity(identity,callback){return identities.run(identity,callback);}};
  const business={async main(event){await new Promise(resolve=>setTimeout(resolve,3));return {code:0,data:{owner:identities.getStore().OPENID,accountId:event.accountId}};}};
  const module={exports:{}};
  const loginBusiness={async main(event){const owner=identities.getStore().OPENID;const id='registered-'+event.data.username;if([...records.users.values()].some(u=>u.username===event.data.username))return {code:-1,message:'该用户名已被注册'};records.users.set(id,{_id:id,_openid:owner,username:event.data.username,password:event.data.password});return {code:0,data:{id}};}};
  const sandbox={module,exports:module.exports,Buffer,process:{env:{}},console:{error(){}},require(name){return name==='./identity-cloud'?cloud:name==='./business'?business:name==='./login-business'?loginBusiness:name==='./auth'?require('../gateway/auth.cjs'):name==='./reminders'?require('../gateway/reminders.cjs'):name==='./reminder-rules'?require('../reminders/rules.cjs'):require(name);}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../gateway/index.cjs'),'utf8'),sandbox);
  const request=async(action,data={},token)=>{
    const result=await module.exports.main({httpMethod:'POST',headers:token?{authorization:'Bearer '+token}:{},body:JSON.stringify({action,data})});
    return {status:result.statusCode,...JSON.parse(result.body)};
  };
  return {records,request};
}
test('native login preserves binding and sessions cannot forge account ownership',async()=>{
  const {request,records}=fixture();
  const before=JSON.stringify([...records.users]);
  const a=await request('mobileLogin',{username:'alpha',password:'test-password'});
  const b=await request('mobileLogin',{username:'beta',password:'other-password'});
  assert.equal(a.status,200);assert.equal(b.status,200);
  assert.equal(JSON.stringify([...records.users]),before);
  assert.equal(a.data.user.openid,'owner-a');
  assert.equal(JSON.stringify(a).includes('other-password'),false);
  assert.equal([...records.ai_plans.values()].some(r=>JSON.stringify(r).includes(a.data.token)),false);
  const [ra,rb]=await Promise.all([request('getDashboard',{accountId:'account-b',OPENID:'owner-b'},a.data.token),request('getDashboard',{},b.data.token)]);
  assert.deepEqual(ra.data,{owner:'owner-a',accountId:'account-a'});
  assert.deepEqual(rb.data,{owner:'owner-b',accountId:'account-b'});
  assert.equal((await request('adminResetPassword',{},a.data.token)).status,403);
  assert.equal((await request('getDashboard')).status,401);
  await request('mobileLogout',{},a.data.token);
  assert.equal((await request('getDashboard',{},a.data.token)).status,401);
});
test('mirrored administrator actions require the stored role on every request',async()=>{
  const {request,records}=fixture();
  const a=await request('mobileLogin',{username:'alpha',password:'test-password'});
  assert.equal((await request('adminDashboard',{role:'admin'},a.data.token)).status,403);
  records.users.get('account-a').role='admin';
  assert.equal((await request('adminDashboard',{},a.data.token)).status,200);
  records.users.get('account-a').role='user';
  assert.equal((await request('adminDashboard',{},a.data.token)).status,403);
  assert.equal((await request('mobileSession',{},a.data.token)).data.id,'account-a');
  assert.equal((await request('eval',{},a.data.token)).status,403);
});
test('native registration derives ownership independently of caller identity fields',async()=>{
  const {request,records}=fixture();
  const result=await request('mobileRegister',{username:'new-account',password:'new-password',_openid:'owner-a',role:'admin'});
  assert.equal(result.status,200);assert.equal(result.data.user.role,'user');
  const registered=records.users.get(result.data.user.id);
  assert.match(registered._openid,/^native_/);assert.notEqual(registered._openid,'owner-a');
  assert.equal((await request('getDashboard',{},result.data.token)).data.owner,registered._openid);
  assert.equal((await request('mobileRegister',{username:'new-account',password:'new-password'})).status,400);
});
test('storage URL requests reject foreign environments and unrelated private avatars',async()=>{
  const {request}=fixture();const a=await request('mobileLogin',{username:'alpha',password:'test-password'});
  for(const file of ['cloud://other.bucket/pets/x.png','cloud://cloud1-d5gz9j6zh654f4b36.bucket/avatars/private.jpg'])
    assert.equal((await request('mobileGetFileUrls',{files:[file]},a.data.token)).status,403);
  assert.equal((await request('mobileUploadAvatar',{base64:'bm90LWEtanBlZw=='},a.data.token)).status,400);
});
test('expired sessions and password changes revoke access; login failures are limited',async()=>{
  const {request,records}=fixture();
  const a=await request('mobileLogin',{username:'alpha',password:'test-password'});
  const stored=[...records.ai_plans.values()].find(r=>r.kind==='mobile_session');stored.expires_at=1;
  assert.equal((await request('getDashboard',{},a.data.token)).status,401);
  const b=await request('mobileLogin',{username:'beta',password:'other-password'});
  records.users.get('account-b').password='changed';
  assert.equal((await request('getDashboard',{},b.data.token)).status,401);
  for(let i=0;i<8;i++) assert.equal((await request('mobileLogin',{username:'missing',password:'wrong'})).status,401);
  assert.equal((await request('mobileLogin',{username:'missing',password:'wrong'})).status,429);
});
