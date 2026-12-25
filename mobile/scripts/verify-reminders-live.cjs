// Generates an isolated ordinary account. Never prints/persists login secrets or tickets.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {WebSocket}=require('ws'),rules=require('../reminders/rules.cjs'),{createServer}=require('../notify-server/server.cjs');
const root=path.resolve(__dirname,'../..'),folder='E:/Forest-Operations/2026-12-24/android-reminders';
async function main() {
 const s=require(path.join(root,'tools/lib/node24-cloud-session.cjs'))(),c=s.credentials;
 const db=require(path.join(root,'cloudfunctions/app/node_modules/@cloudbase/node-sdk')).init({env:s.journal.envId,secretId:c.secretId,secretKey:c.secretKey,sessionToken:c.token,proxy:'http://127.0.0.1:12001'}).database();
 const id='reminder_test_'+randomBytes(8).toString('hex'),owner='owner_'+id,username=id,password=randomBytes(24).toString('hex'),goal=id+'_goal',task=id+'_task',device='device-'+randomBytes(16).toString('hex');
 const report={startedAt:new Date().toISOString(),mode:process.argv.includes('--remote')?'ecs-real-time':'local-relay-live-api',checks:[],cleanup:false};
 let relay,ws;
 async function call(action,data={},token,status=200){let res;try{res=await fetch('https://47.112.222.105/api',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({action,data}),signal:AbortSignal.timeout(60000)});}catch(e){throw new Error('Network failure during '+action+' ('+(e.cause?.code||e.name)+')');}const value=await res.json();assert.equal(res.status,status,'Unexpected HTTP status for '+action);if(status===200){assert.notEqual(value.code,-1,action+': '+value.message);assert.notEqual(value.success,false,action);return value.data===undefined?value:value.data;}return value;}
 const check=name=>{report.checks.push(name);console.log(name);};
 fs.writeFileSync(path.join(folder,'temporary-verification-ids.json'),JSON.stringify({id,owner,username,goal,task}));
 try {
  await db.collection('users').doc(id).set({_openid:owner,username,password:rules.hash('forest_camp_salt_'+password),status:'active',role:'user',nickname:'提醒验证临时账号',created_at:Date.now()});
  await db.collection('goals').doc(goal).set({_openid:owner,title:'临时提醒验收目标',status:'active',start_date:rules.dateOf(Date.now()),target_days:7,created_at:Date.now()});
  const target=Math.ceil((Date.now()+10000)/60000)*60000,date=rules.dateOf(target),time=new Date(target+8*3600000).toISOString().slice(11,16);
  await db.collection('tasks').doc(task).set({_openid:owner,goal_id:goal,title:'临时起床',date,start_time:time,completed:false,xp_reward:10,created_at:Date.now()});
  const session=await call('mobileLogin',{username,password});assert.equal(session.user.id,id);check('generated ordinary account login');
  const saved=await call('saveTaskSchedule',{expected_version:0,rule:{id:'verify-'+id,title:'临时起床',goal_id:goal,source_task_id:task,start_date:date,end_date:rules.addDays(date,35),start_time:time,repeat_mode:'weekly',weekdays:[1,2,3,4,5,6,7]}},session.token);assert.equal(saved.rules.length,1);
  const read=await call('listTaskSchedules',{},session.token);assert.equal(read.rules[0].end_date,rules.addDays(date,35));check('cloud weekly schedule saved and read through Android gateway');
  await call('setTaskTime',{task_id:task,start_time:time,reminder_repeat:'none',reminder_end_date:'',expected_version:0},session.token);check('existing task time endpoint is available');
  const first=await call('mobileReminderRegister',{device_id:device},session.token);assert.equal(first.accountId,id);assert.equal(first.definitions.length,1);assert.equal(first.definitions[0].id,'schedule:verify-'+id);check('device configuration has only owned schedule, source task not duplicated');
  await call('getDashboard',{},first.ticket,401);await call('mobileReminderConnection',{binding_id:'device_'+'f'.repeat(48)},first.ticket,401);check('reminder ticket cannot access business APIs or another binding');
  const config=await call('mobileReminderConfig',{device_id:device},session.token);await call('mobileReminderConnection',{binding_id:first.bindingId},first.ticket,401);check('ticket rotation invalidates old ticket');
  const connection=await call('mobileReminderConnection',{binding_id:config.bindingId},config.ticket);assert.equal(connection.accountId,id);
  let url='wss://47.112.222.105/reminders/connect';
  if(!process.argv.includes('--remote')) {relay=createServer({clock:()=>target,interval:500});await new Promise(resolve=>relay.server.listen(0,'127.0.0.1',resolve));url='ws://127.0.0.1:'+relay.server.address().port+'/reminders/connect';}
  ws=new WebSocket(url,{headers:{Authorization:'Bearer '+config.ticket,'X-Forest-Device':config.bindingId}});
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Timed out waiting for scheduled reminder')),95000);ws.on('error',e=>{clearTimeout(timer);reject(Error('WebSocket connection failed'));});ws.on('message',bytes=>{try{const value=JSON.parse(bytes);if(value.type==='reminder'){assert.equal(value.accountId,id);assert.equal(value.bindingId,config.bindingId);assert.equal(value.date,date);assert.equal(value.at,target);report.scheduledAt=new Date(target).toISOString();report.receivedAt=new Date().toISOString();report.deliveryDelayMs=Date.now()-target;ws.send(JSON.stringify({type:'ack',id:value.id,outcome:'test_client_received'}));clearTimeout(timer);resolve();}}catch(e){clearTimeout(timer);reject(e);}});});
  check(process.argv.includes('--remote')?'ECS real-time WSS reminder received and acknowledged':'local relay + live CloudBase ticket/config/event verified');
  await call('mobileReminderDisable',{device_id:device},session.token);await call('mobileReminderConnection',{binding_id:config.bindingId},config.ticket,401);check('disabled device ticket rejected');
  await call('mobileLogout',{},session.token);await call('mobileSession',{},session.token,401);check('logout session revoked');
 } finally {
  if(ws)ws.terminate();if(relay)await relay.close();
  await db.collection('mobile_push_devices').where({account_id:id}).remove();await db.collection('ai_plans').where({account_id:id}).remove();await db.collection('ai_plans').doc('mobile_login_'+rules.hash(username)).remove();
  await db.collection('tasks').doc(task).remove();await db.collection('goals').doc(goal).remove();await db.collection('users').doc(id).remove();
  assert.equal((await db.collection('users').doc(id).get()).data.length,0);report.cleanup=true;report.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(folder,'live-verification-'+report.mode+'.json'),JSON.stringify(report,null,2));
 }
 console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(JSON.stringify({error:e.code||e.name,message:e.message}));process.exitCode=1;});
