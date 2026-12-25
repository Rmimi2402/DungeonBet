'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {player,newRoom,active,phase,resolve,view,choice,validateCart,shopCost,attackPower,supportHeal,heal,hurt,gain,raiseHp}=require('../game-engine');
const {INITIAL_HP,MAX_HP,SHOP,ROOMS,TRIALS}=require('../public/rules');
function setup(n=2,f=1,kind='battle'){
  const r=newRoom('123456',player('P1'),n===1);
  for(let i=2;i<=n;i++)r.players.push(player('P'+i));
  r.floor=f;phase(r,kind,()=>.25);return r;
}
function decide(r,...choices){r.players.forEach((p,i)=>{if(choices[i]!==undefined)r.choices[p.id]=choices[i];});}
test('initial HP, cap, and normal healing use maxHp',()=>{
  const p=player('one');assert.equal(p.hp,160);assert.equal(p.maxHp,INITIAL_HP);
  p.hp=90;assert.equal(raiseHp(p,15),15);assert.equal(p.maxHp,175);assert.equal(p.hp,105);
  heal(p,900);assert.equal(p.hp,175);raiseHp(p,999);assert.equal(p.maxHp,MAX_HP);assert.equal(p.hp,MAX_HP);
});
test('enemy scaling: lower HP and lower maximum retaliation for normal and boss enemies at every playable floor',()=>{
  for(let n=1;n<=6;n++)for(let f=1;f<=50;f++){
    const r=setup(n,f),boss=f%5===0,oldHp=n*(boss?65:35)+f*5,oldDamage=9+f*2+(boss?8:0)+Math.floor(99/15);
    assert.ok(r.enemy.hp<oldHp);
    r.players.forEach(p=>p.greed=99);
    decide(r,...r.players.map(()=> 'steal'));resolve(r);
    for(const p of r.players)assert.ok(INITIAL_HP-p.hp<oldDamage);
  }
});
test('all attackers beat all regular and boss floors in at most three turns without upgrades',()=>{
  for(const n of [1,2,6])for(let f=1;f<=50;f++){
    const r=setup(n,f);let turns=0;
    while(r.phase==='battle'&&turns<5){decide(r,...r.players.map(()=> 'attack'));resolve(r);turns++;}
    assert.equal(r.phase,'escape');assert.ok(turns<=3, f+'F '+turns);assert.equal(active(r).length,n);
  }
});
test('support damages enemy, heals two most injured allies and reduces own damage',()=>{
  const r=setup(3,5),[a,b,c]=r.players;a.hp=100;b.hp=55;c.hp=90;
  decide(r,'heal','defend','defend');const hp=r.enemy.hp;
  resolve(r);
  assert.equal(r.enemy.hp,hp-Math.ceil(attackPower(a,5)*.5));
  assert.equal(a.hp,100-12);assert.equal(b.hp,55+32-4);assert.equal(c.hp,90+32-4);
});
test('solo support and Sage strength',()=>{
  const r=setup(1,5),p=r.players[0];p.hp=60;p.abilities.push('sage');
  decide(r,'heal');resolve(r);assert.equal(supportHeal(p,true),56);assert.equal(p.hp,60+56-12);
});
test('a full cart purchases repeated and different items once, only on resolution',()=>{
  const r=setup(2,3,'shop'),[a,b]=r.players;a.gold=2000;a.hp=40;
  const cart={potion:2,sword:2,ward:2,tonic:1};const cost=shopCost(cart),seq=r.seq;
  choice(r,a,{seq,choice:'purchase',cart});assert.equal(a.gold,2000);assert.equal(a.hp,40);
  assert.equal(view(r,b).choice,null);assert.equal(view(r,b).players[0].chosen,true);
  assert.ok(!('token' in view(r,b).players[0]));
  choice(r,b,{seq,choice:'skip'});assert.equal(a.gold,2000-cost);assert.equal(a.maxHp,175);assert.equal(a.hp,165);
  assert.equal(a.weapon,2);assert.equal(a.ward,2);assert.equal(r.phase,'escape');
  assert.throws(()=>choice(r,a,{seq,choice:'purchase',cart}));assert.equal(a.gold,2000-cost);
});
test('shop validates stock, affordability, integer counts, unknown items and HP cap',()=>{
  const p=player('buyer');
  for(const c of [null,[],{potion:-1},{potion:1.5},{potion:'1'},{potion:5},{unknown:1},{sword:1},JSON.parse('{"__proto__":1}')])assert.throws(()=>validateCart(p,c));
  p.gold=5000;p.maxHp=235;assert.throws(()=>validateCart(p,{tonic:2}));assert.deepEqual(validateCart(p,{tonic:1,potion:0}),{tonic:1});
  p.maxHp=MAX_HP;assert.throws(()=>validateCart(p,{tonic:1}));
});
test('shop timeout skips unconfirmed carts; confirmed cart can be amended before resolution',()=>{
  const r=setup(2,2,'shop'),[a,b]=r.players;a.gold=500;b.gold=500;const seq=r.seq;
  choice(r,a,{seq,choice:'purchase',cart:{potion:2}});choice(r,a,{seq,choice:'purchase',cart:{sword:1}});
  resolve(r);assert.equal(a.gold,350);assert.equal(a.weapon,1);assert.equal(b.gold,500);assert.equal(b.weapon,0);
});
test('all nine abilities respect exact chance boundaries and cannot stack',()=>{
  for(const [room,trials] of Object.entries(TRIALS))for(const [key,t] of Object.entries(trials)){
    const r=setup(1,1,room),p=r.players[0];decide(r,key);resolve(r,()=>t.chance/100-.0001);assert.deepEqual(p.abilities,[key]);
    phase(r,room);decide(r,key);resolve(r,()=>0);assert.deepEqual(p.abilities,[key]);
    const failed=setup(1,1,room),q=failed.players[0];decide(failed,key);resolve(failed,()=>t.chance/100+.0001);assert.deepEqual(q.abilities,[]);
    if(t.hp)assert.equal(q.hp,INITIAL_HP-t.hp);if(t.greed)assert.equal(q.greed,t.greed+(room==='archive'?5:0));
  }
});
test('abilities change combat and reward functions; phoenix only revives once after wards',()=>{
  const r=setup(1,5),p=r.players[0];p.abilities.push('blade','iron','fortune','calm','phoenix','guardian','vitality');
  assert.equal(attackPower(p,5),39);gain(p,100,20);assert.equal(p.gold,215);
  assert.equal(p.greed,15);
  p.ward=1;hurt(r,p,1000);assert.equal(p.hp,1);assert.equal(p.phoenixUsed,false);
  hurt(r,p,1000);assert.equal(p.hp,64);assert.equal(p.phoenixUsed,true);
  hurt(r,p,1000);assert.equal(p.status,'死亡');assert.equal(p.gold,0);
});
test('combat defense passives, shadow trap, and victory heal have actual effects',()=>{
  const r=setup(1,5),p=r.players[0];p.abilities.push('iron','guardian');decide(r,'defend');resolve(r);
  assert.equal(p.hp,INITIAL_HP-3);
  const trap=setup(1,1,'trap'),q=trap.players[0];q.abilities.push('shadow');decide(trap,'risk');resolve(trap,()=>0);assert.equal(q.hp,149);
  const fight=setup(1,5),v=fight.players[0];v.hp=100;v.abilities.push('vitality');fight.enemy.hp=1;decide(fight,'attack');resolve(fight);assert.equal(v.hp,118);
});
test('new room outcomes: spring, lab and vault',()=>{
  const spring=setup(2,1,'spring');spring.players.forEach(p=>p.hp=30);decide(spring,'share','share');resolve(spring);assert.deepEqual(spring.players.map(p=>p.hp),[70,70]);
  const lab=setup(1,1,'lab'),p=lab.players[0];decide(lab,'tonic');resolve(lab);assert.equal(p.maxHp,172);assert.equal(p.gold,20);
  const fail=setup(1,1,'lab');decide(fail,'experiment');resolve(fail,()=>.99);assert.equal(fail.players[0].hp,140);
  const vault=setup(2,3,'vault');decide(vault,'team','team');resolve(vault);assert.deepEqual(vault.players.map(p=>p.gold),[238,238]);
});
test('12 distinct rooms, three unique sampled routes, and forced boss every fifth floor',()=>{
  assert.equal(Object.keys(ROOMS).length,12);
  let seed=123456;const rng=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
  const r=setup(2,1,'route'),seen=new Set();
  for(let i=0;i<100;i++){phase(r,'route',rng);assert.equal(new Set(r.routes.map(x=>x[0])).size,3);r.routes.forEach(x=>seen.add(x[0]));}
  assert.equal(seen.size,12);
  for(let f=5;f<=50;f+=5){r.floor=f;phase(r,'route',rng);assert.deepEqual(r.routes,[['battle','ボスの間']]);decide(r,'battle','battle');resolve(r,rng);assert.equal(r.enemy.boss,true);}
});
test('last floor extracts everyone and stores bank; timeout escape returns safely',()=>{
  const r=setup(2,15,'escape');r.limit=15;decide(r,'go','go');resolve(r);assert.equal(r.phase,'result');assert.equal(r.players[0].bank,100);
  const t=setup(1,1,'escape');resolve(t);assert.equal(t.phase,'result');assert.equal(t.players[0].status,'脱出');
});
