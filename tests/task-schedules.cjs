const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { offlineCloudbase } = require('./helpers/offline-cloudbase.cjs');
const { createService } = require('../cloudfunctions/app/lib/taskScheduleService');
const client = require('../miniprogram/utils/cloudSchedules');
const { memoryScheduleApi } = require('./helpers/schedule-api.cjs');
const clone = value => value === undefined ? value : JSON.parse(JSON.stringify(value));
const rule = () => ({ id: 'plan-test', title: '起床', goal_id: 'g', source_task_id: '', start_date: '2026-12-24',
  end_date: '2027-03-31', start_time: '08:00', repeat_mode: 'weekly', weekdays: [1,2,3,4] });
function fixture(t, hooks = {}) {
  const env = offlineCloudbase({ users: [{ _id:'u', _openid:'owner', status:'active', total_xp: 12 }, { _id:'other', _openid:'other-owner' }],
    goals: [{ _id:'g', _openid:'owner', status:'active', start_date:'2026-12-01', end_date:'2027-01-21' }, { _id:'other-goal', _openid:'other-owner', status:'active' }],
    tasks: [{ _id:'t', _openid:'owner', goal_id:'g', date:'2026-12-24' }] }, { serialTransactions:true, snapshotIsolation:true, ...hooks });
  t.after(env.close); return { env, service:createService(env.cloud) };
}
const save = (service, value=rule(), version=0) => service.save('owner','u',{rule:value,expected_version:version});
test('排期规则保存到用户文档，跨月至截止日，不创建任务/奖励或改变目标周期', async t => {
  const {env,service}=fixture(t); const goals=clone(env.rows.goals), tasks=clone(env.rows.tasks);
  const result=await save(service,{...rule(),title:'  起床  ',_openid:'intruder',xp_reward:9999});
  assert.equal(result.success,true); assert.equal(result.rules[0].title,'起床'); assert.equal(result.rules[0].cloud,true);
  assert.equal(result.rules[0].end_date,'2027-03-31'); assert.equal(result.rules[0]._openid,undefined); assert.equal(result.rules[0].xp_reward,undefined);
  assert.deepEqual(env.rows.goals,goals); assert.deepEqual(env.rows.tasks,tasks); assert.equal(env.rows.users[0].total_xp,12);
  assert.deepEqual((await service.list('owner','u')).rules,result.rules);
});
test('排期接口拒绝其他账号/封禁/清理会话，规则和目标关联均校验归属', async t => {
  const {env,service}=fixture(t);
  assert.equal((await service.list('intruder','u')).code,-1);
  assert.equal((await service.save('owner','other',{rule:rule(),expected_version:0})).code,-1);
  assert.equal((await save(service,{...rule(),goal_id:'other-goal'})).code,-1);
  assert.equal((await save(service,{...rule(),source_task_id:'missing'})).code,-1);
  assert.equal((await save(service,{...rule(),source_task_id:'t'})).success,true);
  assert.equal((await service.list('other-owner','other')).rules.length,0);
  env.rows.users[0].status='banned'; assert.equal((await service.list('owner','u')).code,-1);
  env.rows.users[0].status='active'; env.rows.users[0].cleanup_pending=true; assert.equal((await save(service)).code,-1);
});
test('相同保存重试不重复，跨设备分别新增不丢数据，旧版本不能覆盖修改', async t => {
  const {service}=fixture(t);
  const results=await Promise.all([save(service),save(service),save(service,{...rule(),id:'second'})]);
  assert(results.every(result=>result.success));
  let state=await service.list('owner','u'); assert.equal(state.rules.length,2); assert.equal(state.rules[0].version,1);
  assert.equal((await save(service,{...rule(),start_time:'07:00'},1)).success,true);
  assert.equal((await save(service,{...rule(),start_time:'09:00'},1)).code,-1);
  state=await service.list('owner','u'); assert.equal(state.rules.find(item=>item.id==='plan-test').start_time,'07:00');
  assert.equal((await save(service,{...rule(),start_time:'07:00'},1)).rules.find(item=>item.id==='plan-test').version,2);
});
test('删除校验版本并可重复确认，不清理其他排期和业务记录', async t => {
  const {service,env}=fixture(t); await save(service); await save(service,{...rule(),id:'second'});
  assert.equal((await service.remove('owner','u',{id:'plan-test',expected_version:2})).code,-1);
  assert.equal((await service.remove('owner','u',{id:'plan-test',expected_version:1})).rules.length,1);
  assert.equal((await service.remove('owner','u',{id:'plan-test',expected_version:1})).rules.length,1);
  assert.equal(env.rows.tasks.length,1); assert.equal(env.rows.goals.length,2);
});
test('错误星期/时间/日期/关联和旧目标被拒绝，损坏状态不被覆盖', async t => {
  const {service,env}=fixture(t);
  for(const value of [{...rule(),weekdays:[]},{...rule(),weekdays:[8]},{...rule(),start_time:'25:00'},
    {...rule(),end_date:'2026-12-01'},{...rule(),start_date:'2026-02-30'}, {...rule(),id:'invalid/id'}, {...rule(),start_date:'2026-11-01'}])
    assert.equal((await save(service,value)).code,-1);
  env.rows.goals[0].status='done'; assert.equal((await save(service)).code,-1);
  env.rows.users[0].task_schedule_state={schema:9,revision:1,rules:[]};
  await assert.rejects(()=>save(service),/异常/); assert.equal(env.rows.users[0].task_schedule_state.schema,9);
});
test('事务写入失败完整回滚，规则不会伪报成功', async t => {
  const {service,env}=fixture(t,{beforeRequest(command,args){if(command==='database.modifyDocument' && args.collectionName==='users')throw Error('write failed');}});
  await assert.rejects(()=>save(service),/write failed/); assert.equal(env.rows.users[0].task_schedule_state,undefined);
});
function browser(api=memoryScheduleApi(), storage=new Map()) {
  const app={globalData:{currentOpenid:'owner',userInfo:{id:'u',openid:'owner'}}};
  const wx={getStorageSync:key=>clone(storage.get(key)),setStorageSync:(key,value)=>storage.set(key,clone(value))};
  const options={api,wx,getApp:()=>app}; return {app,wx,storage,store:client.createStore(options), options};
}
test('新设备读取同一云端排期，缓存只在确认后写入且不自动上传旧本机预览',async()=>{
  const api=memoryScheduleApi(), a=browser(api); assert.equal(a.store.read().length,0);
  const saved=await a.store.save(rule()); assert.equal(saved.cloud,true);
  const b=browser(api); await b.store.load(); assert.deepEqual(b.store.read(),a.store.read());
  await b.store.remove(saved); await a.store.load(); assert.equal(a.store.read().length,0);
});
test('网络失败/错误回执不假报保存，缓存写满不否定真实云端成功',async()=>{
  const a=browser({saveTaskSchedule:async()=>{throw Error('network');}});
  await assert.rejects(()=>a.store.save(rule()),/network/); assert.equal(a.storage.size,0);
  const b=browser({saveTaskSchedule:async()=>({success:true,revision:1,rules:[]})});
  await assert.rejects(()=>b.store.save(rule()),/未确认/); assert.equal(b.storage.size,0);
  const c=browser(); c.wx.setStorageSync=()=>{throw Error('full');};
  await c.store.save(rule()); assert.equal(c.store.read().length,1);
});
test('账号改变后迟到回执不能缓存或出现在新账号',async()=>{
  let resolve; const a=browser({saveTaskSchedule:()=>new Promise(done=>{resolve=done;})});
  const pending=a.store.save(rule()); a.app.globalData.userInfo={id:'other',openid:'owner'};
  resolve({success:true,revision:1,rules:[{...rule(),cloud:true,version:1}]});
  await assert.rejects(()=>pending,/账号/); assert.equal(a.storage.size,0); assert.equal(a.store.read().length,0);
});
test('旧读取不能覆盖较新的保存缓存',async()=>{
  const api=memoryScheduleApi(); let resolve;
  const a=browser({...api,taskSchedules:()=>new Promise(done=>{resolve=done;})});
  const pending=a.store.load(); await a.store.save(rule()); resolve({success:true,revision:0,rules:[]}); await pending;
  assert.equal(a.store.read().length,1);
});
test('增量部署构建只增加排期模块和三条路由，拒绝重复补丁',()=>{
  const {buildTaskSchedulePatch}=require('../tools/lib/task-schedule-patch.cjs');
  const baseline="const taskTimeService = require('./lib/taskTimeService').createService(cloud);\nasync function main(){switch(''){\n      case \"setTaskTime\":       return await taskTimeService.setTaskTime(openid, event.accountId, data || {});\n}}";
  const code=fs.readFileSync(require.resolve('../cloudfunctions/app/lib/taskScheduleService'),'utf8');
  const patched=buildTaskSchedulePatch(baseline,code); assert.equal(patched.changedFiles.length,2);
  assert(patched.indexCode.includes('listTaskSchedules')); assert.throws(()=>buildTaskSchedulePatch(patched.indexCode,code));
});
