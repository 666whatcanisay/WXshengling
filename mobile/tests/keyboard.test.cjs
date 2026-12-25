const test=require('node:test'),assert=require('node:assert/strict');
const {install}=require('../mirror/keyboard-viewport.cjs');
test('IME-sized shrink only hides navigation while editing and recovers after dismissal',()=>{
  const handlers={},classes=new Set();
  const win={innerHeight:800,addEventListener:(n,f)=>handlers[n]=f,setTimeout:f=>f()};
  const doc={activeElement:null,addEventListener:(n,f)=>handlers[n]=f,documentElement:{classList:{toggle(n,on){on?classes.add(n):classes.delete(n)}}}};
  install(win,doc); doc.activeElement={tagName:'TIGA-TEXTAREA',shadowRoot:{activeElement:{tagName:'TEXTAREA'}}}; handlers.focusin();
  win.innerHeight=450; handlers.resize(); assert.ok(classes.has('forest-keyboard-open'));
  win.innerHeight=800; handlers.resize(); assert.equal(classes.size,0);
  doc.activeElement=null; win.innerHeight=450; handlers.resize(); assert.equal(classes.size,0);
});
test('composer line count tolerates fractional line-height instead of expanding one line to two',()=>{
  const fs=require('node:fs'),vm=require('node:vm'),loader=require('../scripts/textarea-loader.cjs');
  const patched=loader(fs.readFileSync(require.resolve('@morjs/runtime-web/lib/components/src/form/textarea.js'),'utf8'));
  const start=patched.indexOf('    _updateHeight() {'),end=patched.indexOf('    _updateCountWrapText()',start);
  const method=vm.runInNewContext('({' + patched.slice(start,end) + '})',{
    getComputedStyle:()=>({lineHeight:'22.88px'}),CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail}}});
  const seen=[],textarea={classList:{contains:()=>true},inputElement:{style:{height:'',minHeight:''},scrollHeight:23},dispatchEvent:e=>seen.push(e.detail.lineCount)};
  method._updateHeight.call(textarea); method._updateHeight.call(textarea); assert.deepEqual(seen,[1]);
  textarea.inputElement.scrollHeight=92; method._updateHeight.call(textarea); assert.deepEqual(seen,[1,4]);
});
