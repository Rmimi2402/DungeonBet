'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {player,newRoom,phase,resolve,view,choice}=require('./game-engine');
const rooms=new Map();
const staticFiles={
  '/':['index.html','text/html; charset=utf-8'],
  '/game.js':['game.js','application/javascript; charset=utf-8'],
  '/rules.js':['rules.js','application/javascript; charset=utf-8'],
  '/style.css':['style.css','text/css; charset=utf-8']
};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const send=(code,obj)=>{
    res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(obj));
  };
  try {
    if(url.pathname==='/api') {
      if(req.method!=='POST') return send(405,{error:'POSTのみ'});
      let raw='';
      for await(const chunk of req) {raw+=chunk;if(raw.length>8192) return send(413,{error:'大きすぎます'});}
      const b=JSON.parse(raw);
      if(!b||typeof b!=='object'||Array.isArray(b)) throw Error('リクエストが不正です');
      let r=rooms.get(b.room),p=r?.players.find(x=>x.token===b.token);
      const name=String(b.name||'').trim().slice(0,20);
      if(b.action==='create') {
        if(!name) throw Error('名前を入力');
        if(rooms.size>=200) throw Error('満室');
        let id;do{id=String(crypto.randomInt(100000,1000000));}while(rooms.has(id));
        p=player(name);r=newRoom(id,p,b.practice===true);rooms.set(id,r);
        return send(200,{token:p.token,state:view(r,p)});
      }
      if(b.action==='join') {
        if(!r||r.phase!=='lobby'||r.players.length>=6||!name) throw Error('参加できません');
        p=player(name);r.players.push(p);r.last=Date.now();return send(200,{token:p.token,state:view(r,p)});
      }
      if(!r||!p) throw Error('ルームが見つかりません');
      r.last=Date.now();
      if(r.deadline&&Date.now()>=r.deadline) resolve(r);
      if(b.action==='ready'&&r.phase==='lobby') p.ready=!p.ready;
      else if(b.action==='start'&&r.phase==='lobby'&&p.id===r.host) {
        if((!r.practice&&r.players.length<2)||!r.players.every(x=>x.id===r.host||x.ready)) throw Error('2人以上・全員準備が必要');
        r.limit=[15,25,50].includes(+b.limit)?+b.limit:15;
        const seconds=Number(b.seconds);
        r.seconds=Number.isFinite(seconds)?Math.max(15,Math.min(120,Math.floor(seconds))):45;
        r.started=Date.now();phase(r,'route');
      } else if(b.action==='choose') choice(r,p,b);
      return send(200,{state:view(r,p)});
    }
    if(!Object.hasOwn(staticFiles,url.pathname)) {res.writeHead(404);return res.end();}
    const [file,type]=staticFiles[url.pathname];
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});res.end(fs.readFileSync(path.join(__dirname,'public',file)));
  } catch(e) {if(!res.headersSent) send(400,{error:e.message});else res.end();}
});
const timer=setInterval(()=>{
  for(const [id,r] of rooms) {
    if(Date.now()-r.last>3600000) {rooms.delete(id);continue;}
    if(r.deadline&&Date.now()>=r.deadline) resolve(r);
  }
},500);
server.on('close',()=>clearInterval(timer));
if(require.main===module) server.listen(process.env.PORT||3000,'0.0.0.0');
module.exports=server;
