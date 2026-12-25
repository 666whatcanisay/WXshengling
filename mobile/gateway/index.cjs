const cloud = require('./identity-cloud');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const { randomBytes } = require('node:crypto');
const { hash, matchesPassword, publicUser, allowedActions } = require('./auth');
const business = require('./business');
const loginBusiness = require('./login-business');
const db = cloud.database({ throwOnNotFound: false });
const reminders = require('./reminders').createService({cloud,error:(status,message)=>Object.assign(new Error(message),{status}),rules:require('./reminder-rules')});
const sessions = db.collection('ai_plans');
const SESSION_AGE = 14 * 86400000;
const error = (status, message) => Object.assign(new Error(message), { status });
const read = async (collection, id) => (await db.collection(collection).doc(id).get()).data;
const header = (headers, name) => Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1];
async function limitLogin(username) {
  const id = 'mobile_login_' + hash(username);
  await db.runTransaction(async tx => {
    const table = tx.collection('ai_plans');
    const { data: previous } = await table.doc(id).get();
    const fresh = !previous || previous.until <= Date.now();
    if (!fresh && previous.attempts >= 8) throw error(429, '尝试次数较多，请15分钟后再试');
    await table.doc(id).set({ data: { kind:'mobile_login_limit', attempts:fresh ? 1 : previous.attempts + 1, until:fresh ? Date.now()+900000 : previous.until } });
  });
}
async function login(data) {
  if (typeof data.username !== 'string' || !data.username.trim() || data.username.length > 80 ||
      typeof data.password !== 'string' || !data.password || data.password.length > 1024) throw error(400,'请输入有效的账号和密码');
  const username = data.username.trim();
  await limitLogin(username);
  const { data: rows } = await db.collection('users').where({ username }).limit(2).get();
  const user = rows.length === 1 ? rows[0] : null;
  if (!user || !(await matchesPassword(data.password, user.password))) throw error(401,'账号或密码不正确');
  if (!user._openid || user.status === 'banned' || user.cleanup_pending) throw error(403,'此账号暂不可使用，请先在原小程序检查账号状态');
  const { data: owners } = await db.collection('users').where({ _openid:user._openid }).limit(2).get();
  if (owners.length !== 1 || owners[0]._id !== user._id) throw error(403,'账号绑定需要在原小程序中核对');
  const token = randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_AGE;
  await sessions.doc('mobile_session_' + hash(token)).set({ data: {
    kind:'mobile_session', _openid:user._openid, account_id:user._id,
    password_tag:hash(user.password), expires_at:expiresAt, created_at:Date.now(),
  } });
  return { code:0, data:{ token, expiresAt, user:publicUser(user) } };
}
async function authenticate(headers) {
  const bearer = /^Bearer ([a-f0-9]{64})$/.exec(header(headers,'authorization') || '');
  if (!bearer) throw error(401,'请重新登录');
  const id = 'mobile_session_' + hash(bearer[1]);
  const record = await read('ai_plans',id);
  if (!record || record.kind !== 'mobile_session' || record.expires_at <= Date.now()) throw error(401,'登录已过期，请重新登录');
  const user = await read('users',record.account_id);
  if (!user || user._openid !== record._openid || user.status === 'banned' || user.cleanup_pending || hash(user.password || '') !== record.password_tag) throw error(401,'账号状态已变化，请重新登录');
  return { id, user };
}
async function register(data) {
  if (typeof data.username !== 'string' || data.username.trim().length < 2 || data.username.length > 80 ||
      typeof data.password !== 'string' || data.password.length < 6 || data.password.length > 1024) throw error(400,'请设置有效的账号和至少6位密码');
  await limitLogin(data.username.trim());
  const result = await cloud.withIdentity({ OPENID:'native_'+randomBytes(24).toString('hex') },
    () => loginBusiness.main({ action:'accountRegister', data:{ ...data, username:data.username.trim() } }));
  if (result?.code === -1) throw error(400,result.message || '注册未完成，请先尝试登录');
  return login(data);
}
async function fileUrls(user, data) {
  const files = (Array.isArray(data.files) ? data.files : []).map(item => typeof item === 'string' ? item : item?.fileID);
  if (files.length > 80) throw error(400,'一次最多读取80个文件');
  const env = process.env.TCB_ENV || process.env.SCF_NAMESPACE || 'cloud1-d5gz9j6zh654f4b36';
  for (const id of files) {
    const location = typeof id === 'string' && id.split('/').slice(3).join('/');
    if (!id?.startsWith('cloud://'+env+'.')) throw error(403,'文件不在可访问范围');
    let permitted = location.startsWith('pets/') || location.startsWith('avatars/mobile/'+hash(user._openid)+'/') || id === user.avatar;
    if (!permitted && user.role === 'admin') {
      const { data: accounts } = await db.collection('users').where({ avatar:id }).limit(1).get();
      permitted = accounts.length === 1;
    }
    if (!permitted) throw error(403,'文件不在可访问范围');
  }
  return { code:0, data:await cloud.getTempFileURL({ fileList:files }) };
}
async function uploadAvatar(user, data) {
  if (typeof data.base64 !== 'string' || data.base64.length > 50000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data.base64)) throw error(400,'图片大小或格式不正确');
  const buffer = Buffer.from(data.base64,'base64');
  if (buffer.length < 4 || buffer[0] !== 255 || buffer[1] !== 216) throw error(400,'请上传JPEG图片');
  const cloudPath = 'avatars/mobile/'+hash(user._openid)+'/'+randomBytes(16).toString('hex')+'.jpg';
  return { code:0, data:await cloud.uploadFile({ cloudPath, fileContent:buffer }) };
}
exports.main = async (event = {}) => {
  let statusCode = 200, result;
  const origin = header(event.headers,'origin');
  const permittedOrigin = ['https://localhost','http://localhost','http://127.0.0.1:5173'].includes(origin) ? origin : 'https://localhost';
  const headers = {
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'Access-Control-Allow-Origin':permittedOrigin,'Vary':'Origin',
    'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS',
    'X-Content-Type-Options':'nosniff',
  };
  if ((event.httpMethod || event.requestContext?.httpMethod) === 'OPTIONS') return { statusCode:204,headers,body:'' };
  try {
    if (event.httpMethod && event.httpMethod !== 'POST') throw error(405,'请使用POST请求');
    let body = event.body;
    if (event.isBase64Encoded && typeof body === 'string') body=Buffer.from(body,'base64').toString('utf8');
    if (typeof body === 'string' && Buffer.byteLength(body) > 64000) throw error(413,'请求内容过长');
    try { body=typeof body === 'string' ? JSON.parse(body) : body; } catch { throw error(400,'请求格式不正确'); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string' ||
        (body.data !== undefined && (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)))) throw error(400,'请求格式不正确');
    const { action, data = {} } = body;
    if (action === 'mobileLogin') result = await login(data);
    else if (action === 'mobileRegister') result = await register(data);
    else if (action === 'mobileReminderConnection') result={code:0,data:await reminders.connection(event.headers,data)};
    else {
      const { id, user } = await authenticate(event.headers);
      if (action === 'mobileLogout') { await sessions.doc(id).remove(); await reminders.logout({id,user}); result={code:0,data:{loggedOut:true}}; }
      else if (action === 'mobileSession') result={code:0,data:publicUser(user)};
      else if (action === 'mobileGetFileUrls') result=await fileUrls(user,data);
      else if (action === 'mobileUploadAvatar') result=await uploadAvatar(user,data);
      else if (action === 'mobileReminderRegister') result={code:0,data:await reminders.register({id,user},data)};
      else if (action === 'mobileReminderConfig') result={code:0,data:await reminders.register({id,user},data,{allowEnable:false})};
      else if (action === 'mobileReminderDisable') result={code:0,data:await reminders.remove({id,user},data)};
      else {
        if (!allowedActions.has(action)) throw error(403,'此功能暂未在安卓体验版开放');
        if (action.startsWith('admin') && user.role !== 'admin') throw error(403,'需要管理员权限');
        // Ignore caller-supplied account IDs and OPENIDs. Business ownership is always derived server-side.
        result = await cloud.withIdentity({ OPENID:user._openid }, () => business.main({ action, data, accountId:user._id }));
      }
    }
  } catch (e) {
    statusCode = e.status || 503;
    result={code:-1,message:e.status ? e.message : '服务暂时不可用，请稍后重试'};
    if (!e.status) console.error('[mobile-api]', e.code || e.errCode || e.name || 'ERROR');
  }
  return { isBase64Encoded:false,statusCode,headers,body:JSON.stringify(result) };
};
