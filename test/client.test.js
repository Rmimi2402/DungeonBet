'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Dependency-free client logic check. This is not a real browser/layout test.
class Element {
  constructor(tag='div'){this.tagName=tag;this.children=[];this.className='';this.textContent='';this.attributes={};}
  set innerHTML(value){this.html=value;this.children=[];}
  get innerHTML(){return this.html||'';}
  append(el){this.children.push(el);}
  setAttribute(key,value){this.attributes[key]=value;}
}
function environment(){
  const els={},document={getElementById:id=>els[id]??=new Element(),createElement:tag=>new Element(tag)};
  const ctx=vm.createContext({document,setInterval(){},console});
  for(const file of ['rules.js','game.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../public',file),'utf8'),ctx);
  return {ctx,els,run:code=>vm.runInContext(code,ctx)};
}
function all(node){return [node,...node.children.flatMap(all)];}
test('client cart handles multiple items, affordability, repeated purchases, polling and phase change',()=>{
  const {run,els}=environment();
  run("let sample={seq:5,choice:null},buyer={gold:310,maxHp:160};const calls=[];api=(action,extra)=>calls.push({action,extra});renderShop(sample,buyer,$('actions'));");
  const root=els.actions;
  const find=label=>all(root).find(e=>e.attributes['aria-label']===label);
  find('武器強化を1個増やす').onclick();
  find('回復薬を1個増やす').onclick();
  find('回復薬を1個増やす').onclick();
  assert.equal(find('回復薬を1個増やす').disabled,true);
  assert.equal(find('護符を1個増やす').disabled,true);
  assert.match(all(root).find(e=>e.className==='shop-summary').innerHTML,/310 G/);
  run("renderShop(sample,buyer,$('actions'))");
  assert.equal(run("cart.potion"),2);assert.equal(run("cart.sword"),1);
  all(root).find(e=>e.textContent==='購入を確定').onclick();
  assert.deepEqual(JSON.parse(run('JSON.stringify(calls[0])')),{action:'choose',extra:{seq:5,choice:'purchase',cart:{sword:1,potion:2}}});
  run("sample.seq++;renderShop(sample,buyer,$('actions'))");
  assert.equal(run('Object.keys(cart).length'),0);
  assert.match(els.guidebody.innerHTML,/初期HP160/);assert.match(els.guidebody.innerHTML,/特殊能力（全9種）/);
});
