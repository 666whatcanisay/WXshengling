const fs=require('fs'),path=require('path');
const adapt=require('../mirror/native-component.cjs');
const test=require('node:test'),assert=require('node:assert/strict');
test('native component preserves original defaults, observers and detached cleanup',()=>{
 const calls=[];const options=adapt({properties:{species:{type:String,value:'lynx'},active:{type:Boolean,value:false,observer:v=>calls.push(['active',v])}},observers:{'species, active'(species,active){calls.push([species,active]);this.setData({layout:species})}},lifetimes:{detached(){calls.push('detached')}},data:{}});
 function instance(){return {props:{...options.props},data:{},setData(value){Object.assign(this.data,value)}}}
 const a=instance(),b=instance();options.onInit.call(a);options.onInit.call(b);assert.equal(a.data.species,'lynx');assert.equal(a.data.active,false);assert.equal(a.data.layout,'lynx');
 options.deriveDataFromProps.call(a,{species:'black_cat',active:true});assert.equal(a.data.layout,'black_cat');assert.equal(b.data.layout,'lynx');assert.equal(a.data.active,true);
 const count=calls.length;options.deriveDataFromProps.call(a,{species:'black_cat',active:true});assert.equal(calls.length,count);options.didUnmount.call(a);assert.equal(calls.at(-1),'detached');
});
test('WeChat component events reach the parent with detail and properties follow updates',()=>{
 const calls=[];const options=adapt({properties:{value:{type:String,value:''}},data:{}});
 const instance={props:{value:'初始',onInput:e=>calls.push(e)},data:{},setData(v){Object.assign(this.data,v)}};
 options.onInit.call(instance); assert.equal(instance.properties.value,'初始');
 instance.triggerEvent('input',{value:'多行\n文字'}); assert.equal(calls[0].detail.value,'多行\n文字');
 options.deriveDataFromProps.call(instance,{value:'更新'}); assert.equal(instance.properties.value,'更新');
});
