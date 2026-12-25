const { randomBytes, timingSafeEqual } = require('node:crypto');
const DEVICE = /^[a-zA-Z0-9-]{16,64}$/;
function createService({cloud,error,rules}) {
  const db=cloud.database({throwOnNotFound:false}), collection='mobile_push_devices';
  const read=async(name,id)=>(await db.collection(name).doc(id).get()).data;
  const checkedDevice=data=>{if(!DEVICE.test(data?.device_id||''))throw error(400,'设备编号无效，请重新打开App');return data.device_id;};
  const bindingId=(user,device)=>'device_'+rules.hash(user._id+':'+device).slice(0,48);
  async function all(name,query) { const rows=[]; for(let skip=0;skip<10000;skip+=100) {const res=await db.collection(name).where(query).skip(skip).limit(100).get();rows.push(...res.data);if(res.data.length<100)return rows;}throw error(503,'资料过多，请稍后重试'); }
  async function validateSession(context) {
    const session=await read('ai_plans',context.id),user=await read('users',context.user._id);
    if(!session||session.kind!=='mobile_session'||session.expires_at<=Date.now()||session.account_id!==context.user._id||
      !user||user._openid!==session._openid||user.status==='banned'||user.cleanup_pending||rules.hash(user.password||'')!==session.password_tag)throw error(401,'登录状态已变化，请重新登录');
    return {user,session};
  }
  async function config(user,binding,session) {
    const [goals,tasks]=await Promise.all([all('goals',{_openid:user._openid}),all('tasks',{_openid:user._openid})]);
    const defs=rules.definitions(user,goals,tasks);
    return {accountId:user._id,bindingId:binding._id,bindingVersion:binding.version,sessionExpiresAt:session.expires_at,
      definitions:defs,configVersion:rules.version(defs),serverTime:Date.now(),wsUrl:'wss://47.112.222.105/reminders/connect'};
  }
  async function register(context,data,{allowEnable=true}={}) {
    const device=checkedDevice(data),id=bindingId(context.user,device);
    const {user,session}=await validateSession(context);
    const token=randomBytes(32).toString('hex'),expiresAt=Math.min(Date.now()+15*60000,session.expires_at);
    const binding=await db.runTransaction(async tx=>{
      const activeSession=(await tx.collection('ai_plans').doc(context.id).get()).data;
      const account=(await tx.collection('users').doc(user._id).get()).data;
      if(!activeSession||activeSession.kind!=='mobile_session'||activeSession.account_id!==user._id||activeSession._openid!==user._openid||activeSession.expires_at<=Date.now()||!account||account._openid!==user._openid||account.status==='banned'||account.cleanup_pending||rules.hash(account.password||'')!==activeSession.password_tag)throw error(401,'登录状态已变化，请重新登录');
      const old=(await tx.collection(collection).doc(id).get()).data;
      if(!allowEnable&&(!old?.enabled||old.session_id!==context.id))throw error(403,'提醒已关闭，请在App中重新开启');
      if(old?.session_id&&old.session_id!==context.id){const previous=(await tx.collection('ai_plans').doc(old.session_id).get()).data;if(previous&&previous.created_at>activeSession.created_at)throw error(401,'请使用最新登录状态');}
      const version=old?.enabled&&old.session_id===context.id?old.version:(old?.version||0)+1;
      const next={_id:id,_openid:user._openid,account_id:user._id,device_id:device,enabled:true,session_id:context.id,
        session_expires_at:session.expires_at,version,ticket_hash:rules.hash(token),ticket_expires_at:expiresAt,updated_at:Date.now()};
      const {_id,...stored}=next;
      await tx.collection(collection).doc(id).set({data:stored});return next;
    });
    return {...await config(user,binding,session),ticket:token,ticketExpiresAt:expiresAt};
  }
  async function remove(context,data) {
    const id=bindingId(context.user,checkedDevice(data));
    return db.runTransaction(async tx=>{
      const old=(await tx.collection(collection).doc(id).get()).data;
      if(!old||old._openid!==context.user._openid||old.account_id!==context.user._id)return {disabled:true};
      if(old.session_id!==context.id)return {disabled:true}; // An old session cannot revoke a newer login's binding.
      await tx.collection(collection).doc(id).update({data:{enabled:false,ticket_hash:'',ticket_expires_at:0,updated_at:Date.now()}});
      return {disabled:true};
    });
  }
  async function connection(headers,data) {
    const token=/^Bearer ([a-f0-9]{64})$/.exec(Object.entries(headers||{}).find(([key])=>key.toLowerCase()==='authorization')?.[1]||'')?.[1];
    if(!token||typeof data.binding_id!=='string'||!/^device_[a-f0-9]{48}$/.test(data.binding_id))throw error(401,'提醒连接已过期');
    const binding=await read(collection,data.binding_id);
    const actual=Buffer.from(rules.hash(token)),stored=Buffer.from(binding?.ticket_hash||'');
    if(!binding?.enabled||binding.ticket_expires_at<=Date.now()||stored.length!==actual.length||!timingSafeEqual(actual,stored))throw error(401,'提醒连接已过期');
    const context={id:binding.session_id,user:{_id:binding.account_id}};
    const {user,session}=await validateSession(context);
    if(user._openid!==binding._openid)throw error(401,'提醒设备归属已变化');
    return {...await config(user,binding,session),ticketExpiresAt:binding.ticket_expires_at};
  }
  async function logout(context) {
    const bindings=await all(collection,{session_id:context.id});
    for(const item of bindings)await remove(context,{device_id:item.device_id});
  }
  return {register,remove,connection,logout};
}
module.exports={createService};
