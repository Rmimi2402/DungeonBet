'use strict';
const $=id=>document.getElementById(id);
const {INITIAL_HP,MAX_HP,INITIAL_GOLD,ABILITIES,SHOP,PHASES,ROOMS,TRIALS}=DungeonRules;
let state,token,room,inFlight=null,sound=false,ctx,cart={},cartSeq=-1;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const titles=Object.fromEntries(Object.entries(PHASES).map(([k,v])=>[k,v.title]));
const abilityText=(key,p)=>ABILITIES[key].name+(key==='phoenix'&&p.phoenixUsed?'（使用済）':'');
$('guidebody').innerHTML=
  '<p>2〜6人で探索し、脱出時の財宝が最多の人が勝利。死亡すると所持金はゼロ。初期HP'+INITIAL_HP+'、'+INITIAL_GOLD+'G。全員が脱出・死亡すると終了。</p>'+
  '<h3>欲望値</h3><p>獲得時の欲望に応じて財宝倍率が変化：0〜24 ×1、25〜49 ×1.5、50〜74 ×2.4、75〜99 ×4、100 ×6。欲望が高いほど戦闘被害・罠の危険が増加。原則として財宝獲得後に欲望が増えます。</p>'+
  Object.entries(PHASES).filter(([,v])=>v.description).map(([k,v])=>'<h3>'+esc(v.title)+'</h3><p>'+esc(v.description)+'</p>').join('')+
  '<h3>闇商人の商品</h3><ul>'+Object.values(SHOP).map(v=>'<li>'+esc(v.name)+'：'+v.price+'G（1回の訪問で最大'+v.stock+'個） — '+esc(v.description)+'</li>').join('')+'</ul>'+
  '<h3>特殊能力（全'+Object.keys(ABILITIES).length+'種）</h3><p>古代の祠・封印書庫・鏡映の間で、選んだ能力ごとの確率で習得します。1人につき複数習得可能。同じ能力の重複習得や、不死鳥の魂の再使用はできません。</p><ul>'+
  Object.values(ABILITIES).map(v=>'<li><strong>'+esc(v.name)+'</strong>：'+esc(v.description)+'</li>').join('')+'</ul>'+
  '<h3>財宝の詳細</h3><p>宝箱は180＋階層×90G。監視がいない場合、単独の独占は全額獲得、強奪は公平の2倍の分配比率。独占失敗は18ダメージ。監視は公平と同じ取り分。欲望倍率は分配後に適用されます。</p>'+
  '<h3>時間切れ・観戦</h3><p>時間切れは安全寄りの行動（戦闘は防御、買い物は未確定なら購入なし、脱出は帰還）。脱出後も観戦できます。最終階層では自動帰還。通信切断後は同じページを開いたまま待つと復帰します。ページ更新・サーバー再起動では復帰できません。</p>';
$('help').onclick=()=>$('guide').showModal();
$('close').onclick=()=>$('guide').close();
$('sound').onclick=()=>{sound=!sound;$('sound').textContent='音 '+(sound?'ON':'OFF');if(sound)beep();};
function beep(){
  if(!sound)return;
  try{ctx??=new AudioContext();let o=ctx.createOscillator(),g=ctx.createGain();o.connect(g);g.connect(ctx.destination);
    o.frequency.value=440;g.gain.value=.05;o.start();o.stop(ctx.currentTime+.12);}catch{}
}
async function api(action,extra={}){
  // Polling never blocks a real action: queue it behind the existing request.
  if(inFlight&&action==='state')return;
  while(inFlight)await inFlight;
  const work=(async()=>{
    try{
      const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,room,token,...extra})});
      const d=await response.json();
      if(d.error)throw Error(d.error);
      if(!d.state)throw Error('サーバーの応答が不正です');
      if(d.token)token=d.token;
      const changed=state?.seq!==d.state.seq;
      const updated=JSON.stringify(state)!==JSON.stringify(d.state);
      state=d.state;room=state.id;$('error').textContent='';
      if(changed)beep();
      if(updated||action!=='state')render();
    }catch(e){$('error').textContent=e.message+'（通信が切れた場合はそのままお待ちください）';}
  })();
  inFlight=work;
  await work;
  if(inFlight===work)inFlight=null;
}
$('create').onclick=()=>api('create',{name:$('name').value});
$('join').onclick=()=>api('join',{name:$('name').value,room:$('room').value});
$('practice').onclick=()=>api('create',{name:$('name').value||'練習者',practice:true});
function makeButton(container,label,fn,disabled=false,cls=''){
  const b=document.createElement('button'); b.textContent=label;b.onclick=fn;b.disabled=disabled;
  if(cls)b.className=cls;container.append(b);return b;
}
function selectedLabel(s){
  if(!s.choice)return '';
  if(typeof s.choice==='object'){
    const items=Object.entries(s.choice.cart||{}).map(([k,n])=>SHOP[k].name+'×'+n);
    return items.length?items.join('、'):'購入しない';
  }
  return s.options.find(x=>x[0]===s.choice)?.[1]||'';
}
function renderShop(s,p,actions){
  if(cartSeq!==s.seq){cartSeq=s.seq;cart={...(typeof s.choice==='object'&&s.choice?s.choice.cart:{})};}
  const total=Object.entries(SHOP).reduce((sum,[k,item])=>sum+(cart[k]||0)*item.price,0);
  actions.innerHTML='';
  const shopPanel=document.createElement('div');shopPanel.className='shop-panel';
  const grid=document.createElement('div');grid.className='shop-grid';
  for(const [key,item] of Object.entries(SHOP)){
    const quantity=cart[key]||0, max=key==='tonic'?Math.min(item.stock,Math.ceil((MAX_HP-p.maxHp)/15)):item.stock;
    const box=document.createElement('div');box.className='shop-item';
    box.innerHTML='<div class="shop-item-top"><strong>'+esc(item.name)+'</strong><b class="price">'+item.price+' G</b></div>'+
      '<div class="muted">'+esc(item.description)+'</div><small>購入上限 '+max+'個</small>';
    const controls=document.createElement('div');controls.className='quantity';
    makeButton(controls,'−',()=>{cart[key]=quantity-1;renderShop(s,p,actions);},quantity<=0,'quantity-btn').setAttribute('aria-label',item.name+'を1個減らす');
    const number=document.createElement('span');number.textContent=quantity;number.className='quantity-number';number.setAttribute('aria-live','polite');controls.append(number);
    makeButton(controls,'＋',()=>{cart[key]=quantity+1;renderShop(s,p,actions);},quantity>=max||total+item.price>p.gold,'quantity-btn').setAttribute('aria-label',item.name+'を1個増やす');
    box.append(controls);grid.append(box);
  }
  shopPanel.append(grid);
  const summary=document.createElement('div');summary.className='shop-summary';
  summary.innerHTML='<div><span class="muted">所持金 </span><b>'+p.gold+' G</b></div><div><span class="muted">合計 </span><b class="price">'+total+' G</b></div><div><span class="muted">精算後 </span><b>'+(p.gold-total)+' G</b></div>';
  shopPanel.append(summary);
  if(s.choice){
    const committed=typeof s.choice==='object'?(s.choice.cart||{}):{};
    const dirty=Object.keys(SHOP).some(k=>(cart[k]||0)!==(committed[k]||0));
    if(dirty){
      const note=document.createElement('p');note.className='muted cart-note';
      note.textContent='変更はまだ未確定です。前回の確定内容が有効になっています。';
      shopPanel.append(note);
    }
  }
  const buttons=document.createElement('div');buttons.className='shop-buttons';
  makeButton(buttons,s.choice?'購入内容を再確定':'購入を確定',()=>api('choose',{seq:s.seq,choice:'purchase',cart:{...cart}}),total<=0);
  makeButton(buttons,'購入しない',()=>{cart={};renderShop(s,p,actions);api('choose',{seq:s.seq,choice:'skip'});},false,'secondary');
  makeButton(buttons,'カートを空にする',()=>{cart={};renderShop(s,p,actions);},total<=0,'secondary');
  shopPanel.append(buttons);actions.append(shopPanel);
}
function render(){
  const savedLimit=$('limit')?.value,savedSeconds=$('seconds')?.value;
  const s=state,p=s.players.find(x=>x.id===s.me);
  $('entry').hidden=true;$('game').hidden=false;
  $('status').innerHTML='<b>ROOM '+s.id+'</b> <button id="copy">IDコピー</button> <span class="muted">第'+s.floor+'/'+s.limit+'階層</span> <span id="clock"></span>';
  $('copy').onclick=()=>navigator.clipboard?.writeText(s.id);
  $('players').innerHTML=s.players.map(x=>{
    const skills=x.abilities.map(k=>'<span class="ability-tag" title="'+esc(ABILITIES[k].description)+'">'+esc(abilityText(k,x))+'</span>').join('');
    return '<div class="player '+(x.id===s.me?'me':'')+'"><div class="player-name"><b>'+esc(x.name)+'</b><small>'+esc(x.status)+(x.chosen?' ✓':'')+'</small></div>'+
      '<div class="hp-label">HP <b>'+x.hp+'/'+x.maxHp+'</b></div><div class="bar"><i style="width:'+(100*x.hp/x.maxHp)+'%"></i></div>'+
      '<div class="hp-label">欲望 <b>'+x.greed+'</b></div><div class="bar greed"><i style="width:'+x.greed+'%"></i></div><b>'+x.gold+' G</b>'+
      '<div class="muted equipment">武器 +'+x.weapon+' / 護符 '+x.ward+'</div>'+(skills?'<div class="abilities">'+skills+'</div>':'')+'</div>';
  }).join('');
  const stage=$('stage'),actions=$('actions');
  stage.innerHTML='<h2>'+esc(titles[s.phase])+'</h2><p>'+esc(PHASES[s.phase]?.description||'')+'</p>';
  actions.innerHTML='';
  const button=(label,fn,disabled=false,cls='')=>makeButton(actions,label,fn,disabled,cls);
  if(s.phase==='lobby'){
    stage.innerHTML+='<p>'+s.players.map(x=>esc(x.name)+'：'+(x.id===s.host?'ホスト':x.ready?'準備完了':'準備中')).join(' / ')+'</p>';
    if(s.me===s.host){
      stage.innerHTML+='<label>難易度<select id="limit"><option value="15">通常 15階層</option><option value="25">困難 25階層</option><option value="50">地獄 50階層</option></select></label><label>行動時間<select id="seconds"><option>45</option><option>60</option><option>90</option></select></label>';
      if(savedLimit)$('limit').value=savedLimit;if(savedSeconds)$('seconds').value=savedSeconds;
      button('開始',()=>api('start',{limit:+$('limit').value,seconds:+$('seconds').value}));
    }else button(p.ready?'準備解除':'準備完了',()=>api('ready'));
  }else if(s.phase==='result'){
    stage.innerHTML+='<p>到達 '+s.floor+'階層 / '+Math.floor((Date.now()-s.started)/60000)+'分</p><div class="table-scroll"><table><tr><th>順位</th><th>冒険者</th><th>持帰り</th><th>結果</th></tr>'+
      [...s.players].sort((a,b)=>b.bank-a.bank).map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(x.name)+'</td><td>'+x.bank+' G</td><td>'+esc(x.status)+'</td></tr>').join('')+
      '</table></div><p>スクリーンショットで記録を共有！</p>';
    button('タイトルへ',()=>location.reload());
  }else{
    if(s.enemy){
      stage.innerHTML+='<div class="enemy"><h3>'+(s.enemy.boss?'深層の守護者':'迷宮の魔物')+'</h3><div class="enemy-stats"><span>ターン '+s.enemy.turn+'</span><b>HP '+Math.max(0,s.enemy.hp)+' / '+s.enemy.max+'</b></div><div class="bar enemy-bar"><i style="width:'+Math.max(0,100*s.enemy.hp/s.enemy.max)+'%"></i></div></div>';
      if(p.status==='探索中'){
        const power=28+p.weapon*8+Math.floor(s.floor/5)+(p.abilities.includes('blade')?10:0);
        const healing=Math.floor((s.players.filter(x=>x.status==='探索中').length===1?40:32)*(p.abilities.includes('sage')?1.4:1));
        stage.innerHTML+='<p class="muted">あなたの攻撃 '+power+' / 援護攻撃 '+Math.ceil(power*.5)+'・回復 '+healing+'</p>';
      }
    }
    if(p.status==='探索中'){
      if(s.choice)stage.innerHTML+='<p class="choice-state">✓ 選択済み：'+esc(selectedLabel(s))+'（全員の選択待ち）</p>';
      if(s.phase==='shop')renderShop(s,p,actions);
      else if(TRIALS[s.phase]){
        const cards=document.createElement('div');cards.className='trial-grid';
        s.options.forEach(([v,l])=>{
          const t=TRIALS[s.phase][v],owned=p.abilities.includes(v),card=document.createElement('div');card.className='trial-card'+(s.choice===v?' selected':'');
          if(t){
            card.innerHTML='<div class="trial-top"><b>'+esc(ABILITIES[v].name)+'</b><span class="chance">'+(owned?'習得済':t.chance+'%')+'</span></div>'+
              '<p>'+esc(ABILITIES[v].description)+'</p><small>'+esc(owned?'再挑戦時は補助効果のみ':l.slice(l.indexOf('（')+1,-1))+'</small>';
          }else card.innerHTML='<b>'+esc(l)+'</b><p class="muted">能力獲得には挑戦しない</p>';
          makeButton(card,owned?'代替効果を受ける':t?'挑戦する':'選択する',()=>api('choose',{seq:s.seq,choice:v}),false,s.choice===v?'selected-button':'');
          cards.append(card);
        });actions.append(cards);
      }else{
        s.options.forEach(([v,l])=>button(l,()=>api('choose',{seq:s.seq,choice:v}),false,s.choice===v?'selected-button':''));
      }
    }else stage.innerHTML+='<p>観戦中：仲間の探索を見守っています。</p>';
  }
  $('log').innerHTML=s.log.map(x=>'<div>'+esc(x)+'</div>').join('');
  renderClock();
}
function renderClock(){if(state&&$('clock'))$('clock').textContent=state.deadline?'残り '+Math.max(0,Math.ceil((state.deadline-Date.now())/1000))+'秒':'';}
setInterval(()=>{if(token&&state?.phase!=='result'){if(state.phase==='lobby'&&document.activeElement?.tagName==='SELECT')return;api('state');}},1200);
setInterval(renderClock,250);
