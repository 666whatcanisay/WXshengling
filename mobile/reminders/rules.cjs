// Shared by the authenticated gateway and the private Android notification relay.
const { createHash } = require('node:crypto');
const DAY = 86400000, TTL = 180000;
const dateOf = now => new Date(now + 8 * 3600000).toISOString().slice(0,10);
function validDate(value) { if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false; const d=new Date(value+'T00:00:00Z'); return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value; }
const validTime = value => typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const addDays = (date,n) => new Date(Date.parse(date+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const weekday = date => new Date(date+'T00:00:00Z').getUTCDay() || 7;
const hash = value => createHash('sha256').update(value).digest('hex');
function validDefinition(d) {
  return d && typeof d.id==='string' && /^(schedule|task):[\w:.-]{1,128}$/.test(d.id) && typeof d.title==='string' && d.title.trim().length>0 && d.title.length<=200 &&
    typeof d.goalId==='string' && d.goalId.length<=128 && validDate(d.startDate) && validDate(d.endDate) && d.endDate>=d.startDate && validTime(d.startTime) &&
    ['once','weekly'].includes(d.repeatMode) && Array.isArray(d.weekdays) && d.weekdays.length<=7 &&
    (d.repeatMode!=='weekly'||d.weekdays.length>0) && d.weekdays.every(day=>Number.isInteger(day)&&day>=1&&day<=7) &&
    Array.isArray(d.excludedDates) && d.excludedDates.length<=100 && d.excludedDates.every(validDate);
}
function definitions(user, goals, tasks) {
  const open=new Set(goals.filter(g=>g._openid===user._openid&&!['done','abandoned','deleted'].includes(g.status)).map(g=>g._id));
  const raw=user.task_schedule_state?.rules||[];
  if(!Array.isArray(raw)||raw.length>100)throw Error('排期数据需要刷新');
  const active=raw.filter(r=>!r.goal_id||open.has(r.goal_id));
  const source=new Set(active.map(r=>r.source_task_id).filter(Boolean));
  const result=active.map(r=>({id:'schedule:'+r.id,title:r.title,goalId:r.goal_id||'',startDate:r.start_date,endDate:r.end_date,startTime:r.start_time,
    repeatMode:r.repeat_mode,weekdays:r.weekdays,excludedDates:tasks.filter(t=>t._openid===user._openid&&t._id===r.source_task_id&&t.completed&&validDate(t.date)).map(t=>t.date)}));
  for(const t of tasks) if(t._openid===user._openid&&!t.completed&&!source.has(t._id)&&(!t.goal_id||open.has(t.goal_id))&&validTime(t.start_time)&&validDate(t.date))
    result.push({id:'task:'+t._id,title:t.title,goalId:t.goal_id||'',startDate:t.date,endDate:t.date,startTime:t.start_time,repeatMode:'once',weekdays:[],excludedDates:[]});
  if(result.length>1000||result.some(d=>!validDefinition(d)))throw Error('提醒排期内容无效，请重新保存计划');
  return result.sort((a,b)=>a.id.localeCompare(b.id));
}
function occurs(d,date) { return date>=d.startDate&&date<=d.endDate&&!d.excludedDates.includes(date)&&(d.repeatMode==='once'?date===d.startDate:d.weekdays.includes(weekday(date))); }
function eventFor(d,date) {
  const at=Date.parse(date+'T'+d.startTime+':00+08:00');
  return {type:'reminder',id:d.id+'|'+date+'|'+d.startTime,definitionId:d.id,goalId:d.goalId,date,at,expiresAt:at+TTL,
    title:d.title,body:/起床|早起/.test(d.title)?'是时候起床了，开始新的一天吧。':'你安排的「'+d.title+'」到时间了。'};
}
function dueEvents(defs, now=Date.now()) {
  const dates=[...new Set([dateOf(now-TTL),dateOf(now)])];
  return defs.flatMap(d=>dates.filter(date=>occurs(d,date)).map(date=>eventFor(d,date))).filter(e=>e.at<=now&&now<e.expiresAt).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
}
function version(defs) { return hash(JSON.stringify(defs)); }
module.exports={DAY,TTL,dateOf,validDate,validTime,validDefinition,addDays,weekday,definitions,occurs,eventFor,dueEvents,version,hash};
