'use strict';
const crypto = require('node:crypto');
const { INITIAL_HP, MAX_HP, INITIAL_GOLD, ABILITIES, SHOP, ROOMS, PHASES, TRIALS } = require('./public/rules');
const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
const active = r => r.players.filter(p=>p.status==='探索中');
const has = (p,key) => p.abilities.includes(key);
const mult = p => p.greed>=100?6:p.greed>=75?4:p.greed>=50?2.4:p.greed>=25?1.5:1;
const attackPower = (p,f) => 28+p.weapon*8+Math.floor(f/5)+(has(p,'blade')?10:0);
const supportHeal = (p,solo) => Math.floor((solo?40:32)*(has(p,'sage')?1.4:1));
function log(r,s) { r.log.unshift(s); r.log=r.log.slice(0,60); }
function addGreed(p,g) {
  p.greed=clamp(p.greed+(g>0&&has(p,'calm')?Math.ceil(g*.75):g),0,100);
}
function gain(p,n,g=0) {
  const amount=Math.floor(n*mult(p)*(has(p,'fortune')?115:100)/100+1e-9);
  p.gold+=amount; addGreed(p,g); return amount;
}
function heal(p,n) {
  if(p.status!=='探索中') return 0;
  const old=p.hp; p.hp=Math.min(p.maxHp,p.hp+n); return p.hp-old;
}
function raiseHp(p,n) {
  const inc=Math.min(n,MAX_HP-p.maxHp); p.maxHp+=inc; heal(p,inc); return inc;
}
function hurt(r,p,n) {
  if(p.status!=='探索中') return;
  p.hp=Math.max(0,p.hp-n);
  if(!p.hp) {
    if(p.ward>0) { p.ward--; p.hp=1; log(r,p.name+' の護符が発動！'); }
    else if(has(p,'phoenix')&&!p.phoenixUsed) {
      p.phoenixUsed=true; p.hp=Math.ceil(p.maxHp*.4); log(r,p.name+' の不死鳥の魂が発動！');
    } else { p.status='死亡'; p.gold=0; log(r,p.name+' は迷宮に倒れた。'); }
  }
}
function player(name) {
  return {id:crypto.randomUUID(),token:crypto.randomBytes(24).toString('hex'),name,hp:INITIAL_HP,maxHp:INITIAL_HP,
    gold:INITIAL_GOLD,bank:0,greed:0,weapon:0,ward:0,abilities:[],phoenixUsed:false,status:'探索中',ready:false};
}
function newRoom(id,p,practice=false) {
  return {id,host:p.id,players:[p],phase:'lobby',seq:0,floor:1,limit:15,seconds:45,choices:{},log:[],last:Date.now(),deadline:0,practice};
}
function nextTurn(r) { r.choices={}; r.seq++; r.deadline=Date.now()+r.seconds*1000; }
function sampleRoutes(random) {
  const arr=Object.entries(ROOMS).map(([k,v])=>[k,v.name]);
  for(let i=arr.length-1;i>0;i--) { const j=Math.floor(random()*(i+1)); [arr[i],arr[j]]=[arr[j],arr[i]]; }
  return arr.slice(0,3);
}
function phase(r,s,random=Math.random) {
  r.phase=s; nextTurn(r);
  if(s==='route') r.routes=r.floor%5===0?[['battle','ボスの間']]:sampleRoutes(random);
  if(s==='battle') {
    const boss=r.floor%5===0;
    const hp=active(r).length*(boss?48+Math.floor(r.floor*.7):29+Math.floor(r.floor*.45));
    r.enemy={hp,max:hp,turn:1,boss};
  } else r.enemy=null;
}
function finish(r) { r.phase='result'; r.deadline=0; r.choices={}; r.seq++; log(r,'探索終了！'); }
function after(r,random) { if(!active(r).length) return finish(r); phase(r,'escape',random); }
function optionsFor(r) { return r.phase==='route'?r.routes:PHASES[r.phase]?.options||[]; }
function shopCost(cart) { return Object.entries(SHOP).reduce((sum,[k,v])=>sum+(cart[k]||0)*v.price,0); }
function validateCart(p,cart) {
  if(!cart||typeof cart!=='object'||Array.isArray(cart)) throw Error('購入内容が不正です');
  const clean={};
  for(const key of Object.keys(cart)) if(!Object.hasOwn(SHOP,key)) throw Error('存在しない商品です');
  for(const [key,item] of Object.entries(SHOP)) {
    const count=Object.hasOwn(cart,key)?cart[key]:0;
    if(!Number.isSafeInteger(count)||count<0||count>item.stock) throw Error('購入個数が在庫の範囲外です');
    if(count) clean[key]=count;
  }
  if((clean.tonic||0)>Math.ceil((MAX_HP-p.maxHp)/15)) throw Error('最大HPの上限を超える購入です');
  if(shopCost(clean)>p.gold) throw Error('所持金が不足しています');
  return clean;
}
function choice(r,p,b) {
  if(p.status!=='探索中'||b.seq!==r.seq||!r.deadline||Date.now()>=r.deadline) throw Error('現在は選択できません');
  if(r.phase==='shop'&&b.choice==='purchase') r.choices[p.id]={cart:validateCart(p,b.cart)};
  else {
    if(!optionsFor(r).some(x=>x[0]===b.choice)) throw Error('現在は選択できません');
    r.choices[p.id]=b.choice;
  }
  if(active(r).every(x=>Object.hasOwn(r.choices,x.id))) resolve(r);
}
function shop(r,p,k) {
  if(k==='skip') return;
  const cart=validateCart(p,k.cart);
  const cost=shopCost(cart); p.gold-=cost;
  // Max-HP increases apply before recovery items to avoid unnecessary overflow.
  if(cart.tonic) raiseHp(p,cart.tonic*15);
  if(cart.potion) heal(p,cart.potion*55);
  p.weapon+=cart.sword||0; p.ward+=cart.ward||0;
  const purchased=Object.entries(cart).map(([key,count])=>SHOP[key].name+'×'+count).join('、');
  log(r,p.name+' は '+(purchased||'何も購入せず')+(cost?' を購入（'+cost+'G）':'。'));
}
function trial(r,p,k,random) {
  const t=TRIALS[r.phase]?.[k];
  if(!t) { if(r.phase==='mirror'&&k==='clean') addGreed(p,-15); return; }
  if(has(p,k)) {
    if(r.phase==='archive') addGreed(p,-10); else heal(p,15);
    log(r,p.name+' は既に '+ABILITIES[k].name+' を習得済み。'); return;
  }
  if(r.phase==='archive') addGreed(p,5);
  if(random()*100<t.chance) {
    p.abilities.push(k); log(r,p.name+' が特殊能力《'+ABILITIES[k].name+'》を習得！');
  } else {
    if(t.greed) addGreed(p,t.greed);
    if(t.hp) hurt(r,p,t.hp);
    log(r,p.name+' は試練に失敗した（'+t.chance+'%の成功率）。');
  }
}
function resolve(r,random=Math.random) {
  const a=active(r),c=r.choices,f=r.floor;
  if(!a.length) return finish(r);
  const pick=p=>c[p.id]??(r.phase==='route'?r.routes[0][0]:PHASES[r.phase]?.fallback);
  if(r.phase==='route') {
    const votes={}; a.forEach(p=>{const k=pick(p);votes[k]=(votes[k]||0)+1;});
    const win=r.routes.map(x=>x[0]).sort((x,y)=>(votes[y]||0)-(votes[x]||0))[0];
    log(r,'進路：'+r.routes.find(x=>x[0]===win)[1]); phase(r,win,random); return;
  }
  if(r.phase!=='shop') a.forEach(p=>log(r,p.name+'：'+(optionsFor(r).find(x=>x[0]===pick(p))||['','不明'])[1]));
  switch(r.phase) {
    case 'treasure': {
      const pool=180+f*90,guards=a.filter(p=>pick(p)==='guard'),alls=a.filter(p=>pick(p)==='all');
      if(alls.length===1&&!guards.length) { gain(alls[0],pool,25); log(r,'財宝が独占された！'); }
      else {
        const weights=a.map(p=>pick(p)==='steal'&&!guards.length?2:pick(p)==='all'?0:1);
        const sum=weights.reduce((x,y)=>x+y,0)||1;
        a.forEach((p,i)=>{gain(p,Math.floor(pool*weights[i]/sum),pick(p)==='steal'?12:pick(p)==='all'?20:4); if(pick(p)==='all') hurt(r,p,18);});
      }
      break;
    }
    case 'battle': {
      const e=r.enemy;
      let total=0;
      for(const p of a) {
        const k=pick(p),power=attackPower(p,f);
        if(k==='attack') total+=power;
        if(k==='heal') total+=Math.ceil(power*.5);
        if(k==='steal') gain(p,25+f*8,9);
      }
      e.hp-=total;
      if(total) log(r,'探索隊の攻撃：'+total+'ダメージ');
      // Resolve support before any retaliation, with target priority by remaining HP ratio.
      for(const p of a.filter(p=>pick(p)==='heal')) {
        const targets=[...active(r)].filter(x=>x.hp<x.maxHp).sort((x,y)=>x.hp/x.maxHp-y.hp/y.maxHp).slice(0,2);
        const amount=supportHeal(p,a.length===1);
        for(const t of targets) { const h=heal(t,amount); if(h) log(r,p.name+' の援護：'+t.name+' のHP +'+h); }
      }
      if(e.hp<=0) {
        a.forEach(p=>{gain(p,55+f*22,5);if(has(p,'vitality')) heal(p,18);});
        log(r,e.boss?'ボスを討伐！':'魔物を討伐！'); after(r,random); return;
      }
      for(const p of a) {
        const k=pick(p);
        let damage=(8+Math.floor(f*.32)+(e.boss?7+Math.floor(f*.1):0)+Math.floor(p.greed/25))
          *(k==='defend'?.3:k==='heal'?.75:1);
        if(has(p,'iron')) damage*=.8;
        if(has(p,'guardian')&&(k==='defend'||k==='heal')) damage*=.8;
        hurt(r,p,Math.max(1,Math.floor(damage)));
      }
      if(!active(r).length) return finish(r);
      e.turn++;
      if(e.turn>12) { log(r,'魔物から逃走した（討伐報酬なし）'); after(r,random); return; }
      nextTurn(r); return;
    }
    case 'trap':
      a.forEach(p=>{
        if(pick(p)==='risk') {
          gain(p,100+f*35,15);
          if(random()*100<45+p.greed/3) hurt(r,p,Math.max(1,Math.floor((22+Math.floor(f*.6))*(has(p,'shadow')?.5:1))));
        } else gain(p,25+f*8,2);
      }); break;
    case 'shop': a.forEach(p=>shop(r,p,pick(p))); break;
    case 'rest': a.forEach(p=>pick(p)==='heal'?heal(p,55):addGreed(p,-30)); break;
    case 'altar': a.forEach(p=>{
      if(pick(p)==='offer') { gain(p,160+f*45,20); hurt(r,p,20+Math.floor(f/2)); }
      if(pick(p)==='clean') addGreed(p,-45);
    }); break;
    case 'shrine': case 'archive': case 'mirror':
      a.forEach(p=>trial(r,p,pick(p),random)); break;
    case 'spring':
      a.forEach(p=>{const k=pick(p); if(k==='heal') heal(p,75); else if(k==='clean') addGreed(p,-35); else a.forEach(t=>heal(t,20));});
      break;
    case 'lab':
      a.forEach(p=>{
        const k=pick(p);
        if(k==='tonic') {
          if(p.gold<80||p.maxHp>=MAX_HP) { heal(p,25); log(r,p.name+' は肉体強化ができないため薬草を使用。'); }
          else {p.gold-=80;raiseHp(p,12);}
        } else if(k==='herb') heal(p,25);
        else if(random()<.6) {heal(p,45);log(r,p.name+' は実験薬に成功！');}
        else {hurt(r,p,20);log(r,p.name+' の実験薬は失敗した。');}
      }); break;
    case 'vault': {
      const count=a.filter(p=>pick(p)==='team').length;
      a.forEach(p=>{
        const k=pick(p);
        if(k==='safe') gain(p,45+f*12,3);
        else if(k==='team') gain(p,40+f*10+count*(25+f*3),5);
        else {
          if(random()<.5) {gain(p,160+f*48,12);log(r,p.name+' は大金庫の財宝を発見！');}
          else {addGreed(p,12);hurt(r,p,24+Math.floor(f*.5));log(r,p.name+' は崩壊に巻き込まれた！');}
        }
      }); break;
    }
    case 'escape':
      a.forEach(p=>{
        if(pick(p)==='leave'||f>=r.limit) {p.status='脱出';p.bank=p.gold;log(r,p.name+' が '+p.bank+'G を持ち帰った。');}
        else if(p.greed===100) {hurt(r,p,25+Math.floor(f*.3));log(r,p.name+' を欲望の化身が襲った！');}
      });
      if(!active(r).length) return finish(r);
      r.floor++; phase(r,'route',random); return;
  }
  after(r,random);
}
function view(r,p) {
  const players=r.players.map(({token,...x})=>({...x,chosen:Object.hasOwn(r.choices,x.id)}));
  return {id:r.id,host:r.host,me:p.id,phase:r.phase,seq:r.seq,floor:r.floor,limit:r.limit,deadline:r.deadline,seconds:r.seconds,
    players,options:optionsFor(r),enemy:r.phase==='battle'?r.enemy:null,log:r.log,choice:r.choices[p.id]??null,started:r.started,practice:r.practice};
}

module.exports={player,newRoom,active,phase,resolve,view,choice,validateCart,shopCost,attackPower,supportHeal,heal,hurt,gain,raiseHp};
