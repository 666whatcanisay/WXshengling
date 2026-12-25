const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), { createRequire } = require('node:module');
const { messageNodes, visibleRows } = require('../miniprogram/utils/chatUi');
test('AI emphasis is displayed as safe text nodes, including HTML-like content', () => {
  const nodes = messageNodes('## 小目标\n**每天**阅读\n<script>alert(1)</script>\n\n- 持续一周');
  assert.equal(nodes[1].children[0].name, 'strong');
  assert.equal(nodes[1].children[0].children[0].text, '每天');
  assert.equal(nodes[2].children[0].text, '<script>alert(1)</script>');
  assert.equal(nodes[3].children.length, 0);
  assert.equal(nodes[4].children[0].text, '• 持续一周');
  assert.equal(JSON.stringify(nodes).includes('"name":"script"'), false);
});
test('shared composer grows only to four lines and resets when cleared', () => {
  assert.deepEqual([0,1,3,7,NaN,Infinity].map(visibleRows), [1,1,3,4,1,1]);
  const f = fixture(); f.onLines({detail:{lineCount:7}}); assert.equal(f.data.rows,4);
  f.onInput({detail:{value:''}}); assert.equal(f.data.rows,1);
});
test('whitespace and locked input cannot send; queued pet text can send without new input', () => {
  const f=fixture(); f.data.sendable=true;
  f.onInput({detail:{value:'  \n '}}); f.onSend(); assert.equal(f.events.some(e=>e.name==='send'),false);
  f.onInput({detail:{value:'读书\n每天20分钟'}}); f.onSend(); assert.equal(f.events.at(-1).name,'send');
  const count=f.events.length; f.data.locked=true; f.onSend(); assert.equal(f.events.length,count);
  f.data.locked=false; f.data.allowempty=true; f.onInput({detail:{value:''}}); f.onSend(); assert.equal(f.events.at(-1).name,'send');
});
function fixture() {
  const file=require.resolve('../miniprogram/components/chat-composer/index.js'); let options;
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{require:createRequire(file),Component:o=>{options=o}});
  const instance={data:{...options.data,locked:false,sendable:false,allowempty:false},events:[],
    setData(value){Object.assign(this.data,value)},triggerEvent(name,detail){this.events.push({name,detail})}};
  Object.assign(instance,options.methods); return instance;
}
test('welcome animation starts after the message is committed and ignores a hidden planner', () => {
  const source=fs.readFileSync(require.resolve('../miniprogram/pages/ai/ai.js'),'utf8');
  const start=source.indexOf("  _appendReply(content, role = 'assistant') {");
  assert.ok(start>=0); const end=source.indexOf('\n  },',start)+5;
  const { _appendReply }=vm.runInNewContext('({' + source.slice(start,end) + '})');
  const updates=[], rendered=[];
  const page={data:{mode:'plan',planMessages:[]},_plannerGenerationId:1,_plannerUiVisible:true,
    setData(patch,callback){updates.push(()=>{Object.assign(this.data,patch);callback?.()})},
    typewriterRender(id,text){rendered.push({id,text})}};
  _appendReply.call(page,'你好'); assert.equal(rendered.length,0);
  updates.shift()(); assert.equal(rendered[0].text,'你好'); assert.equal(page.data.planMessages.length,1);
  _appendReply.call(page,'迟到的消息'); page._plannerUiVisible=false; updates.shift()(); assert.equal(rendered.length,1);
});
