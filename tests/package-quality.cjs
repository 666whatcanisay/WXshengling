const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..'), mini = path.join(root, 'miniprogram');
const { pathsFor, loadAssets } = require('../miniprogram/pet-art/portrait/assets');
const selection = { species:'lynx',form:'perfect',theme:'base',still:false };
function files(folder, prefix='') { return fs.readdirSync(folder,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()
  ? entry.name==='node_modules'?[]:files(path.join(folder,entry.name),prefix+entry.name+'/')
  : [{path:prefix+entry.name,size:fs.statSync(path.join(folder,entry.name)).size}]); }
test('20个旧页面路径保留，首页Tab留主包，森林管家独占脚本位于自身分包',()=>{
  const app=require('../miniprogram/app.json'), packs=app.subPackages||[], routes=[...app.pages,...packs.flatMap(pack=>pack.pages.map(page=>pack.root+'/'+page))];
  assert.equal(routes.length,20); assert.equal(new Set(routes).size,20);
  for(const tab of app.tabBar.list)assert(app.pages.includes(tab.pagePath));
  for(const route of routes) for(const ext of ['.js','.wxml','.json'])assert(fs.existsSync(path.join(mini,route+ext)),route+ext);
  for(const name of ['adjustmentWorkspace','adjustmentPresentation','stewardWorkspace']) {
    assert(!fs.existsSync(path.join(mini,'utils',name+'.js')));
    assert(fs.existsSync(path.join(mini,'pages/forest-steward/lib',name+'.js')));
  }
  const all=files(mini), main=all.filter(file=>!packs.some(pack=>file.path.startsWith(pack.root+'/')));
  assert(main.reduce((n,file)=>n+file.size,0)<1500000,'Source main package should stay below the scan recommendation');
  const media=all.filter(file=>/\.(png|jpe?g|webp|gif|mp3|wav|m4a|ogg|aac)$/i.test(file.path));
  assert(media.reduce((n,file)=>n+file.size,0)<=200*1024,'Bundled media total should stay below 200KiB');
});
test('原144张素材保留在源码外层，60种物种阶段组合及透明通道仍在',()=>{
  const source=path.join(root,'assets/pet-portraits-v1'), all=files(source);
  assert.equal(all.length,144); assert(!fs.existsSync(path.join(mini,'pet-art/portrait/art')));
  const species=require('../miniprogram/utils/speciesConfig').list;
  for(const animal of species)for(const form of ['baby','youth','adult','perfect']) {
    const required=pathsFor({species:animal.id,form,theme:'base'});
    for(const name of Object.values(required)) {
      const bytes=fs.readFileSync(path.join(source,name));assert.equal(bytes.subarray(1,4).toString(),'PNG');
      assert(bytes[25]===6 || bytes[25]===3 && bytes.includes(Buffer.from('tRNS')),name+' preserves transparency');
    }
  }
});
test('云端图片批量解析、并发去重与缓存，不向模板写入cloud文件ID',async()=>{
  let calls=0;
  const wx={cloud:{async getTempFileURL({fileList}){calls++;return {fileList:fileList.map(fileID=>({fileID,tempFileURL:'https://images.test/'+encodeURIComponent(fileID),errMsg:'ok'}))};}}};
  const urls=await Promise.all([loadAssets(wx,selection,'cloud://test/cache/'),loadAssets(wx,selection,'cloud://test/cache/')]);
  assert.equal(calls,1); assert.deepEqual(urls[0],urls[1]); assert(urls[0].body.startsWith('https://'));
  await loadAssets(wx,selection,'cloud://test/cache/');assert.equal(calls,1);
  assert.equal(Object.keys(pathsFor({...selection,still:true})).length,1);
  const local=await loadAssets(wx,selection,'/pet-art/portrait/art/');assert.equal(calls,1);
  assert.equal(local.still,'/pet-art/portrait/art/lynx/perfect/still.png');
});
test('资源解析失败不缓存虚假成功，可重试，非法路径不发起网络读取',async()=>{
  let calls=0, fail=true;
  const wx={cloud:{async getTempFileURL({fileList}){calls++;return {fileList:fail?[]:fileList.map(fileID=>({fileID,tempFileURL:'https://images.test/'+encodeURIComponent(fileID)}))};}}};
  await assert.rejects(()=>loadAssets(wx,selection,'cloud://test/retry/'),/未能读取/);
  fail=false; assert((await loadAssets(wx,selection,'cloud://test/retry/')).still);assert.equal(calls,2);
  await assert.rejects(()=>loadAssets(wx,{...selection,species:'../../other'},'cloud://test/retry/'),/不正确/);assert.equal(calls,2);
});
test('组件切换形态和销毁后忽略旧图片回执，失败时保留重试入口',async()=>{
  const file=path.join(mini,'pet-art/portrait/index.js');let definition;
  const resolves=[];
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{Component:value=>{definition=value;},require:name=>name==='./assets'?{loadAssets:()=>new Promise((resolve,reject)=>resolves.push({resolve,reject}))}:createRequire(file)(name),wx:{},clearTimeout,setTimeout});
  const c={...definition.methods,data:{...structuredClone(definition.data),species:'lynx',form:'adult',theme:'base',still:false},setData(value){Object.assign(this.data,value);}};
  definition.lifetimes.attached.call(c); c.data.form='perfect';definition.observers['species, form, theme, still'].call(c,'lynx','perfect');
  resolves[1].resolve({body:'new'});await Promise.resolve();await Promise.resolve();
  resolves[0].resolve({body:'old'});await Promise.resolve();await Promise.resolve();assert.equal(c.data.assetUrls.body,'new');
  const failed=c.loadAssetUrls();resolves[2].reject(Error('network'));await failed;assert.equal(c.data.assetsError,true);
  const retried=c.react();resolves[3].resolve({body:'retry'});await retried;assert.equal(c.data.assetsReady,true);
  const pending=c.loadAssetUrls();definition.lifetimes.detached.call(c);resolves[4].resolve({body:'detached'});await pending;
  assert.equal(c.data.assetUrls.body,'retry');
});
