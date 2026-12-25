// Read-only business checks through the real HTTPS gateway. The only write is a
// two-minute verification session, removed in finally. Credentials stay in memory.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {randomBytes,createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
async function main(){
  const root=path.resolve(__dirname,'../..');
  const session=require(path.join(root,'tools/lib/node24-cloud-session.cjs'))();
  const c=session.credentials;
  const sdk=require(path.join(root,'cloudfunctions/app/node_modules/@cloudbase/node-sdk'));
  const db=sdk.init({env:session.journal.envId,secretId:c.secretId,secretKey:c.secretKey,sessionToken:c.token,proxy:'http://127.0.0.1:12001'}).database();
  const {data:users}=await db.collection('users').where({username:'lzk'}).limit(2).get();
  assert.equal(users.length,1,'Known project owner must be unique');
  const user=users[0],before=hash(JSON.stringify(user));
  const token=randomBytes(32).toString('hex'),id='mobile_session_'+hash(token);
  const endpoint=process.env.FOREST_CHECK_URL || 'https://cloud1-d5gz9j6zh654f4b36.service.tcloudbase.com/mobile-api';
  const checks=[];
  try{
    await db.collection('ai_plans').doc(id).set({kind:'mobile_session',_openid:user._openid,account_id:user._id,password_tag:hash(user.password),created_at:Date.now(),expires_at:Date.now()+120000});
    for(const action of ['getDashboard','listGoals','listTasks','listPets','getGrowthPool','petChatPets']){
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,data:{}}),signal:AbortSignal.timeout(40000)});
      const result=await response.json();
      assert.equal(response.status,200,action+' HTTP failed');assert.notEqual(result.code,-1,action+' business failed');assert.notEqual(result.success,false,action+' rejected');
      const value=result.data===undefined?result:result.data;
      checks.push({action,ok:true,...(Array.isArray(value)?{count:value.length}:{})});
    }
    const {data:after}=await db.collection('users').doc(user._id).get();
    assert.equal(hash(JSON.stringify(after[0])),before,'Business profile changed during reads');
  }finally{
    await db.collection('ai_plans').doc(id).remove();
    const {data:remaining}=await db.collection('ai_plans').doc(id).get();
    assert.equal(remaining.length,0,'Verification session was not removed');
  }
  const report={at:new Date().toISOString(),endpoint,checks,userProfileUnchanged:true,verificationSessionRemoved:true,modelCalls:false,businessWrites:false};
  fs.writeFileSync(path.join(root,'mobile/build/live-check.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(JSON.stringify({error:e.code||e.name,message:e instanceof assert.AssertionError?e.message:'Live verification failed'}));process.exitCode=1;});
