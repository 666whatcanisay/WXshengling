// Incremental Android-only deployment. Existing WeChat functions and account records are untouched.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../..'),folder='E:/Forest-Operations/2026-12-24/android-reminders';
const baseline=path.join(folder,'baseline'),patch=path.join(folder,'patch/functions/mobile-api'),manifestFile=path.join(folder,'deployment.json');
const hash=b=>createHash('sha256').update(b).digest('hex');
const keys=['FunctionName','Runtime','Handler','Timeout','MemorySize','InstallDependency','Role','VpcConfig','Environment','Triggers','Type'];
const configHash=d=>hash(JSON.stringify(keys.map(k=>[k,d[k]])));
function hashes(dir) {const out={};function walk(current,prefix=''){for(const ent of fs.readdirSync(current,{withFileTypes:true})){assert(!ent.isSymbolicLink());const full=path.join(current,ent.name),name=prefix+ent.name;if(ent.isDirectory())walk(full,name+'/');else out[name]=hash(fs.readFileSync(full));}}walk(dir);return out;}
function replaceOnce(text,from,to) {assert.equal(text.split(from).length,2,'Expected unique patch anchor');return text.replace(from,to);}
async function main() {
 const command=process.argv[2];assert(['prepare','apply'].includes(command));
 const s=require(path.join(root,'tools/lib/node24-cloud-session.cjs'))(),detail=await s.manager.functions.getFunctionDetail('mobile-api');assert.equal(detail.Status,'Active');assert.equal(detail.Runtime,'Nodejs24.11');
 const before=JSON.parse(fs.readFileSync(path.join(folder,'live-config-private.json')));
 assert.equal(detail.ModTime,before.ModTime,'Online function changed since baseline');assert.equal(configHash(detail),configHash(before));
 let business=fs.readFileSync(path.join(baseline,'business/index.js'),'utf8');
 business=replaceOnce(business,"const taskRules = require('./lib/taskRules');","const taskRules = require('./lib/taskRules');\nconst taskTimeService = require('./lib/taskTimeService').createService(cloud);\nconst taskScheduleService = require('./lib/taskScheduleService').createService(cloud);");
 business=replaceOnce(business,'estimated_minutes: t.estimated_minutes, completed_at: t.completed_at }))','estimated_minutes: t.estimated_minutes, completed_at: t.completed_at,\n    start_time: t.start_time || \'\', reminder_repeat: t.reminder_repeat || \'none\',\n    reminder_end_date: t.reminder_end_date || \'\', schedule_version: t.schedule_version || 0 }))');
 const anchor='      case "createTaskOnce":    return await createTaskOnce(openid, accounts[0]._id, data || {});';
 business=replaceOnce(business,anchor,anchor+'\n      case "setTaskTime":       return await taskTimeService.setTaskTime(openid, accounts[0]._id, data || {});\n      case "listTaskSchedules": return await taskScheduleService.list(openid, accounts[0]._id);\n      case "saveTaskSchedule": return await taskScheduleService.save(openid, accounts[0]._id, data || {});\n      case "deleteTaskSchedule": return await taskScheduleService.remove(openid, accounts[0]._id, data || {});');
 const oldRoot=fs.readFileSync(path.join(baseline,'index.js'),'utf8'),newRoot=fs.readFileSync(path.join(root,'mobile/gateway/index.cjs'),'utf8');
 // Source review: the Android gateway baseline differs only by the reminder routes/import.
 assert.equal(oldRoot.replace("const sessions =", "const reminders = require('./reminders').createService({cloud,error:(status,message)=>Object.assign(new Error(message),{status}),rules:require('./reminder-rules')});\nconst sessions =")
   .replace("else if (action === 'mobileRegister') result = await register(data);", "else if (action === 'mobileRegister') result = await register(data);\n    else if (action === 'mobileReminderConnection') result={code:0,data:await reminders.connection(event.headers,data)};")
   .replace('await sessions.doc(id).remove(); result=', 'await sessions.doc(id).remove(); await reminders.logout({id,user}); result=')
   .replace("      else {\n        if (!allowedActions", "      else if (action === 'mobileReminderRegister') result={code:0,data:await reminders.register({id,user},data)};\n      else if (action === 'mobileReminderConfig') result={code:0,data:await reminders.register({id,user},data,{allowEnable:false})};\n      else if (action === 'mobileReminderDisable') result={code:0,data:await reminders.remove({id,user},data)};\n      else {\n        if (!allowedActions"),newRoot);
 const actions=JSON.parse(fs.readFileSync(path.join(baseline,'actions.json')));for(const action of ['setTaskTime','listTaskSchedules','saveTaskSchedule','deleteTaskSchedule'])if(!actions.includes(action))actions.push(action);
 const source={'index.js':newRoot,'business/index.js':business,'actions.json':JSON.stringify(actions,null,2)+'\n',
  'reminders.js':fs.readFileSync(path.join(root,'mobile/gateway/reminders.cjs')),'reminder-rules.js':fs.readFileSync(path.join(root,'mobile/reminders/rules.cjs')),
  'business/lib/taskTimeService.js':fs.readFileSync(path.join(root,'cloudfunctions/app/lib/taskTimeService.js')),
  'business/lib/taskScheduleService.js':fs.readFileSync(path.join(root,'cloudfunctions/app/lib/taskScheduleService.js'))};
 const files=Object.keys(source);for(const [file,value]of Object.entries(source)){const dest=path.join(patch,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,value);}
 const plan={name:'mobile-api',configHash:configHash(before),modified:before.ModTime,baselineFiles:hashes(baseline),patchFiles:hashes(patch),status:'prepared'};
 if(command==='apply') {
  const reviewed=JSON.parse(fs.readFileSync(manifestFile));assert.deepEqual(reviewed.patchFiles,plan.patchFiles);assert.deepEqual(reviewed.baselineFiles,plan.baselineFiles);
  await s.manager.database.createCollectionIfNotExists('mobile_push_devices');
  const api=(Action,Param)=>s.manager.commonService().call({Action,Param:{EnvId:s.journal.envId,...Param}});
  await api('ModifyDatabaseACL',{CollectionName:'mobile_push_devices',AclTag:'ADMINONLY'});assert.equal((await api('DescribeSafeRule',{CollectionName:'mobile_push_devices'})).AclTag,'ADMINONLY');
  await s.manager.functions.updateFunctionIncrementalCode({func:{name:'mobile-api',runtime:detail.Runtime},functionRootPath:path.join(folder,'patch/functions'),addFiles:'{'+files.join(',')+'}'});
  let after;for(let n=0;n<30;n++){after=await s.manager.functions.getFunctionDetail('mobile-api');if(after.Status==='Active')break;assert(!/Failed/.test(after.Status));await new Promise(r=>setTimeout(r,1500));}
  assert.equal(after.Status,'Active');assert.equal(configHash(after),plan.configHash);
  const dest=path.join(folder,'after-'+Date.now());fs.mkdirSync(dest);await s.manager.functions.downloadFunctionCode({envId:s.journal.envId,functionName:'mobile-api',destPath:dest});
  assert.deepEqual(hashes(dest),{...plan.baselineFiles,...plan.patchFiles},'Unexpected online files');plan.status='deployed-and-source-verified';plan.verifiedAt=new Date().toISOString();
 }
 fs.writeFileSync(manifestFile,JSON.stringify(plan,null,2));console.log(JSON.stringify({status:plan.status,changedFiles:files,preservedFiles:Object.keys(plan.baselineFiles).filter(f=>!files.includes(f)).length,database:'mobile_push_devices ADMINONLY (apply only)',existingBusinessRecordsChanged:false}));
}
main().catch(e=>{console.error(JSON.stringify({code:e.code||e.name,message:e.message}));process.exitCode=1;});
