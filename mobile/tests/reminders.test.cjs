const {test}=require('node:test'),assert=require('node:assert/strict');
const rules=require('../reminders/rules.cjs');
const {offlineCloudbase}=require('../../tests/helpers/offline-cloudbase.cjs');
const {createService}=require('../gateway/reminders.cjs');
const {createServer}=require('../notify-server/server.cjs');
const {WebSocket}=require('ws');
const definition=(patch={})=>({id:'schedule:morning',title:'按时起床',goalId:'g',startDate:'2026-12-24',endDate:'2027-03-31',startTime:'08:00',repeatMode:'weekly',weekdays:[1,2,3,4,5],excludedDates:[],...patch});
const at=(date,time='08:00')=>Date.parse(date+'T'+time+':00+08:00');
test('weekday repetition crosses weeks and months, includes deadline and excludes weekends/completed occurrence',()=>{
 const d=definition();assert(rules.validDefinition(d));
 for(const date of ['2026-12-24','2027-01-04','2027-03-31']) assert.equal(rules.dueEvents([d],at(date)).length,1);
 for(const date of ['2026-12-26','2026-12-27','2027-04-01'])assert.equal(rules.dueEvents([d],at(date)).length,0);
 assert.equal(rules.dueEvents([{...d,excludedDates:['2027-01-04']}],at('2027-01-04')).length,0);
 assert.equal(rules.dueEvents([d],at('2026-12-24')-1).length,0);assert.equal(rules.dueEvents([d],at('2026-12-24')+rules.TTL).length,0);
 const midnight=definition({startTime:'23:59'});assert.equal(rules.dueEvents([midnight],at('2026-12-25','00:00'))[0].date,'2026-12-24');
 assert.equal(rules.validDefinition(definition({startDate:'2026-02-30'})),false);
});
test('configuration derives only owned active tasks, suppresses source duplicates and keeps future repetition after source completion',()=>{
 const rule={id:'morning',title:'按时起床',goal_id:'g',source_task_id:'t',start_date:'2026-12-24',end_date:'2027-03-31',start_time:'08:00',repeat_mode:'weekly',weekdays:[1,2,3,4,5]};
 const user={_id:'u',_openid:'owner',task_schedule_state:{rules:[rule]}};
 const goals=[{_id:'g',_openid:'owner',status:'active'},{_id:'private',_openid:'other',status:'active'},{_id:'closed',_openid:'owner',status:'done'}];
 const tasks=[{_id:'t',_openid:'owner',goal_id:'g',title:'起床',date:'2026-12-24',start_time:'08:00',completed:true},
  {_id:'x',_openid:'other',title:'他人任务',date:'2026-12-24',start_time:'08:00'}, {_id:'z',_openid:'owner',goal_id:'closed',title:'关闭目标',date:'2026-12-24',start_time:'08:00'}];
 const before=JSON.stringify({user,goals,tasks}),defs=rules.definitions(user,goals,tasks);
 assert.equal(defs.length,1);assert.equal(rules.dueEvents(defs,at('2026-12-24')).length,0);assert.equal(rules.dueEvents(defs,at('2026-12-25')).length,1);
 assert.equal(JSON.stringify({user,goals,tasks}),before);
});
function serviceFixture(t) {
 const user={_id:'u',_openid:'owner',password:'test-only',status:'active'},other={_id:'v',_openid:'other',password:'other',status:'active'};
 const session={_id:'session',kind:'mobile_session',account_id:'u',_openid:'owner',password_tag:rules.hash(user.password),expires_at:Date.now()+3600000,created_at:Date.now()};
 const env=offlineCloudbase({users:[user,other],ai_plans:[session],goals:[],tasks:[],mobile_push_devices:[]},{serialTransactions:true,allowDocumentSet:true});t.after(env.close);
 return {env,session,user,service:createService({cloud:env.cloud,rules,error:(status,message)=>Object.assign(Error(message),{status})}),context:{id:'session',user}};
}
test('device ticket is hashed, limited to its account/binding, rotated on refresh and revoked by logout',async t=>{
 const f=serviceFixture(t),data={device_id:'test-device-12345678'};
 const config=await f.service.register(f.context,data);assert.equal(config.accountId,'u');assert(!JSON.stringify(f.env.rows).includes(config.ticket));
 const headers={Authorization:'Bearer '+config.ticket};assert.equal((await f.service.connection(headers,{binding_id:config.bindingId})).accountId,'u');
 await assert.rejects(f.service.connection(headers,{binding_id:'device_'+'a'.repeat(48)}),e=>e.status===401);
 const next=await f.service.register(f.context,data,{allowEnable:false});assert.notEqual(next.ticket,config.ticket);assert.equal(next.bindingVersion,config.bindingVersion);
 await assert.rejects(f.service.connection(headers,{binding_id:config.bindingId}),e=>e.status===401);
 await f.service.logout(f.context);await assert.rejects(f.service.connection({Authorization:'Bearer '+next.ticket},{binding_id:next.bindingId}),e=>e.status===401);
 await assert.rejects(f.service.register(f.context,data,{allowEnable:false}),e=>e.status===403);
 assert.equal(f.env.rows.tasks.length,0);
});
test('newer same-account login wins; previous session cannot override or disable the newer binding',async t=>{
 const f=serviceFixture(t),data={device_id:'test-device-12345678'}; await f.service.register(f.context,data);
 f.env.rows.ai_plans.push({...f.session,_id:'newer',created_at:f.session.created_at+1});
 const latest=await f.service.register({...f.context,id:'newer'},data);
 await assert.rejects(f.service.register(f.context,data),e=>e.status===401);
 await f.service.remove(f.context,data);
 assert.equal((await f.service.connection({Authorization:'Bearer '+latest.ticket},{binding_id:latest.bindingId})).bindingVersion,latest.bindingVersion);
 f.env.mutate('users','u',{status:'banned'});await assert.rejects(f.service.connection({Authorization:'Bearer '+latest.ticket},{binding_id:latest.bindingId}),e=>e.status===401);
});
async function relayFixture(t) {
 let now=at('2026-12-24')-1000,config={accountId:'u',bindingId:'device_'+'b'.repeat(48),bindingVersion:1,ticketExpiresAt:now+900000,definitions:[definition()],configVersion:'v1'};
 let allowed=true; const relay=createServer({clock:()=>now,interval:999999,fetcher:async(url,opt)=>{assert.equal(JSON.parse(opt.body).action,'mobileReminderConnection');return {status:allowed?200:401,json:async()=>({code:0,data:structuredClone(config)})};}});
 await new Promise(resolve=>relay.server.listen(0,'127.0.0.1',resolve));t.after(()=>relay.close());
 const messages=[],ws=new WebSocket('ws://127.0.0.1:'+relay.server.address().port+'/reminders/connect',{headers:{Authorization:'Bearer '+'a'.repeat(64),'X-Forest-Device':config.bindingId}});
 ws.on('message',bytes=>messages.push(JSON.parse(bytes)));await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});
 const settle=()=>new Promise(resolve=>setTimeout(resolve,20));await settle();
 return {relay,ws,messages,config,settle,setNow:value=>now=value,setAllowed:value=>allowed=value};
}
test('server rechecks authoritative config at due time, isolates owner, ACK stops retries and late events expire',async t=>{
 const f=await relayFixture(t);assert.equal(f.messages[0].type,'config');f.setNow(at('2026-12-24'));await f.relay.tick();await f.settle();
 const message=f.messages.find(v=>v.type==='reminder');assert.equal(message.accountId,'u');assert.equal(message.bindingId,f.config.bindingId);assert.equal(message.body,'是时候起床了，开始新的一天吧。');
 f.ws.send(JSON.stringify({type:'ack',id:message.id,outcome:'posted'}));await f.settle();f.setNow(at('2026-12-24')+6000);await f.relay.tick();await f.settle();assert.equal(f.messages.filter(v=>v.type==='reminder').length,1);
 f.setNow(at('2026-12-24')+rules.TTL);await f.relay.tick();assert.equal(f.relay.clients.values().next().value.seen.size,0);
});
test('completion before due removes the event before sending; revoked ticket closes connection',async t=>{
 const f=await relayFixture(t);f.config.definitions=[];f.config.configVersion='v2';f.setNow(at('2026-12-24'));await f.relay.tick();await f.settle();assert.equal(f.messages.filter(v=>v.type==='reminder').length,0);
 f.setAllowed(false);f.setNow(at('2026-12-24')+61000);const closed=new Promise(resolve=>f.ws.once('close',resolve));await f.relay.tick();await closed;
});
test('invalid upgrade paths, missing tickets and browser-origin requests are rejected before authentication',async t=>{
 let calls=0;const relay=createServer({fetcher:async()=>{calls++;throw Error('Not expected');}});
 await new Promise(resolve=>relay.server.listen(0,'127.0.0.1',resolve));t.after(()=>relay.close());
 const http=require('node:http');
 for(const [url,extra]of [['/reminders/connect',{}],['/reminders/connect?ticket=secret',{}],['http://[',{}],['/reminders/connect',{Origin:'https://example.test'}]]) {
  const code=await new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port:relay.server.address().port,path:url,headers:{Connection:'Upgrade',Upgrade:'websocket',Authorization:'Bearer '+'a'.repeat(64),'X-Forest-Device':'device_'+'b'.repeat(48),...extra,...(url==='/reminders/connect'&&!Object.keys(extra).length?{Authorization:''}:{})}},res=>{res.resume();res.once('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end();});
  assert.equal(code,401);
 }
 assert.equal(calls,0);assert.equal((await fetch('http://127.0.0.1:'+relay.server.address().port+'/reminders/health')).status,200);
});
