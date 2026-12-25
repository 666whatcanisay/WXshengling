const { test }=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {matchesPassword,hash,publicUser,allowedActions}=require('../gateway/auth.cjs');
test('accepts all three existing password formats and rejects mismatches',async()=>{
  const salt='ab'.repeat(16), password='a-test-only-password';
  const stored='scrypt-v1:'+salt+':'+crypto.scryptSync(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024}).toString('hex');
  for(const value of [password,hash('forest_camp_salt_'+password),stored]) {
    assert.equal(await matchesPassword(password,value),true);
    assert.equal(await matchesPassword('wrong',value),false);
  }
  assert.equal(await matchesPassword(password,'scrypt-v1:broken'),false);
  assert.equal(await matchesPassword('x'.repeat(1025),stored),false);
});
test('mirror profile supports original pages but never returns password or private state',()=>{
  const result=publicUser({_id:'a',username:'u',nickname:'n',level:2,password:'secret',_openid:'owner',role:'admin',cleanup_pending:true});
  assert.equal(result.id,'a'); assert.equal(result.openid,'owner'); assert.equal(result.role,'admin');
  assert.equal(result.password,undefined); assert.equal(result.cleanup_pending,undefined);
  assert.equal(publicUser({_id:'x',role:'forged'}).role,'user');
  assert.equal(allowedActions.has('adminResetPassword'),true);
  assert.equal(allowedActions.has('saveApiKey'),true);
  assert.equal(allowedActions.has('eval'),false);
});
