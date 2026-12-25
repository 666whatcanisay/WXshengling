const http=require('node:http');
const {WebSocketServer,WebSocket}=require('ws');
const rules=require('../reminders/rules.cjs');
function createServer({apiUrl='https://47.112.222.105/api',fetcher=fetch,clock=Date.now,interval=1000}={}) {
  const clients=new Map();let pending=0;
  const sockets=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false});
  const server=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    res.statusCode=req.url==='/reminders/health'?200:404;res.end(JSON.stringify(req.url==='/reminders/health'?{service:'forest-reminders',ok:true}:{error:'Not found'}));});
  async function configuration(ticket,bindingId) {
    const response=await fetcher(apiUrl,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+ticket},
      body:JSON.stringify({action:'mobileReminderConnection',data:{binding_id:bindingId}}),signal:AbortSignal.timeout(10000)});
    if(response.status!==200)throw Error('Authentication failed');
    const value=await response.json(),config=value.data;
    if(value.code!==0||!config||config.bindingId!==bindingId||typeof config.accountId!=='string'||!Array.isArray(config.definitions)||
      config.definitions.length>1000||config.definitions.some(d=>!rules.validDefinition(d))||config.ticketExpiresAt<=clock())throw Error('Invalid configuration');
    return config;
  }
  server.on('upgrade',async(req,socket,head)=>{
    socket.on('error',()=>{});
    const ticket=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1],bindingId=req.headers['x-forest-device'];
    if(req.url!=='/reminders/connect'||req.headers.origin||!ticket||!/^device_[a-f0-9]{48}$/.test(bindingId||'')||clients.size+pending>=128){socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');return;}pending++;
    try {const config=await configuration(ticket,bindingId);if(socket.destroyed)return;
      sockets.handleUpgrade(req,socket,head,ws=>{
        const old=clients.get(bindingId);if(old)old.ws.close(4000,'New connection');
        const state={ws,ticket,bindingId,config,lastSync:clock(),refreshing:false,seen:new Map(),alive:true};clients.set(bindingId,state);
        ws.on('pong',()=>{state.alive=true;});
        ws.on('message',bytes=>{try{const v=JSON.parse(bytes.toString());if(v.type==='ack'&&typeof v.id==='string'&&state.seen.has(v.id))state.seen.set(v.id,{...state.seen.get(v.id),acked:true});}catch{ws.close(1008,'Invalid message');}});
        ws.on('error',()=>{});ws.on('close',()=>{if(clients.get(bindingId)===state)clients.delete(bindingId);});
        ws.send(JSON.stringify({type:'config',...config}));
      });
    }catch{socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');}finally{pending--;}
  });
  async function tick(state) {
    if(state.refreshing||state.ws.readyState!==WebSocket.OPEN)return;
    const now=clock();
    if(state.config.ticketExpiresAt<=now){state.ws.close(4001,'Refresh session');return;}
    for(const [id,event]of state.seen)if(event.expiresAt<=now)state.seen.delete(id);
    const due=rules.dueEvents(state.config.definitions,now);
    const freshDue=due.some(event=>!state.seen.has(event.id));
    if(now-state.lastSync>=60000||freshDue){
      state.refreshing=true;
      try {const next=await configuration(state.ticket,state.bindingId);if(state.ws.readyState!==WebSocket.OPEN)return;
        if(next.accountId!==state.config.accountId||next.bindingVersion!==state.config.bindingVersion)throw Error('Binding changed');
        const changed=next.configVersion!==state.config.configVersion;state.config=next;state.lastSync=clock();if(changed)state.ws.send(JSON.stringify({type:'config',...next}));
      }catch{state.ws.close(4001,'Refresh session');return;}finally{state.refreshing=false;}
    }
    const definitionsById=new Map(state.config.definitions.map(d=>[d.id,d]));
    for(const event of rules.dueEvents(state.config.definitions,clock())) {
      if(!definitionsById.has(event.definitionId))continue;
      const previous=state.seen.get(event.id);if(previous?.acked||previous&&clock()-previous.sentAt<5000)continue;
      if(state.ws.readyState!==WebSocket.OPEN)return;
      state.ws.send(JSON.stringify({...event,accountId:state.config.accountId,bindingId:state.bindingId,bindingVersion:state.config.bindingVersion}));
      state.seen.set(event.id,{expiresAt:event.expiresAt,sentAt:clock(),acked:false});
    }
  }
  const timer=setInterval(()=>{for(const state of clients.values())tick(state).catch(()=>state.ws.close(1011,'Temporary error'));},interval);
  const heartbeat=setInterval(()=>{for(const state of clients.values()){if(!state.alive){state.ws.terminate();continue;}state.alive=false;state.ws.ping();}},30000);
  timer.unref();heartbeat.unref();
  return {server,clients,tick:()=>Promise.all([...clients.values()].map(tick)),close:async()=>{clearInterval(timer);clearInterval(heartbeat);for(const state of clients.values())state.ws.terminate();await new Promise(resolve=>sockets.close(resolve));await new Promise(resolve=>server.close(resolve));}};
}
if(require.main===module) {
  const instance=createServer({apiUrl:process.env.FOREST_API_URL||'https://47.112.222.105/api'});
  instance.server.listen(Number(process.env.PORT)||3081,'127.0.0.1',()=>console.log('Forest reminder relay listening on loopback'));
  const shutdown=()=>instance.close().then(()=>process.exit(0));process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
}
module.exports={createServer};
