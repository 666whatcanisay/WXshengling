const fs=require('fs');
(async()=>{const s=require('../../tools/lib/node24-cloud-session.cjs')();const report=[];for(const name of ['account_claims','feedbacks','capsules','announcements']){
 const result=await s.manager.database.createCollectionIfNotExists(name);
 if(result.IsCreated)await s.manager.permission.modifyResourcePermission({resourceType:'collection',resource:name,permission:'ADMINONLY'});
 const rule=await s.manager.permission.describeResourcePermission({resourceType:'collection',resources:[name]});
 report.push({name,created:!!result.IsCreated,rule});
}fs.writeFileSync('mobile/build/collections-created.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));})().catch(e=>{console.error(JSON.stringify({code:e.code,message:e.message}));process.exitCode=1});
