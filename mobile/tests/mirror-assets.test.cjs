const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('all 20 routes and all 60 static pet forms ship with the mirrored APK assets',()=>{
 const root=path.resolve(__dirname,'..'),manifest=JSON.parse(fs.readFileSync(path.join(root,'dist/mirror-manifest.json')));
 assert.equal(manifest.pages.length,20);assert.equal(new Set(manifest.pages).size,20);
 const source=path.join(root,'build/mirror'),assets=require(path.join(source,'utils/pet_assets_config.js')),species=require(path.join(source,'utils/speciesConfig.js'));
 let count=0;for(const animal of species.list)for(const stage of ['BABY','YOUTH','ADULT','PERFECT']){const file=assets.getPetImage(animal.id,stage,'normal');assert.ok(file.startsWith('/pet-art/portrait/art/'));assert.ok(fs.statSync(path.join(root,'dist',file)).size>0);count++;}assert.equal(count,60);
 for(const file of manifest.files){const bytes=fs.readFileSync(path.join(root,'../miniprogram',file.path));assert.equal(require('crypto').createHash('sha256').update(bytes).digest('hex'),file.sha256,'Original source changed during build: '+file.path);}
});
