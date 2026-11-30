'use strict';

const http=require('node:http');
const {WebSocket,WebSocketServer}=require('ws');

const authRoutes=new Set([
 '/identitytoolkit.googleapis.com/v1/accounts:signUp',
 '/identitytoolkit.googleapis.com/v1/accounts:lookup',
 '/securetoken.googleapis.com/v1/token'
]);

function relayAuth(req,res,url){
 if(req.method!=='POST'||!authRoutes.has(url.pathname))return false;
 const upstream=http.request({
  hostname:'127.0.0.1',port:9099,method:'POST',
  path:url.pathname+url.search,
  headers:{'content-type':req.headers['content-type']||'application/json'}
 },response=>{
  res.writeHead(response.statusCode,{'Content-Type':'application/json','Cache-Control':'no-store'});
  response.pipe(res);
 });
 upstream.on('error',()=>{if(res.headersSent)res.destroy();else res.writeHead(502).end();});
 res.on('close',()=>upstream.destroy());
 req.pipe(upstream);
 return true;
}

function relayDatabase(server,projectId,allowed){
 const sockets=new WebSocketServer({noServer:true});
 server.on('upgrade',(req,socket,head)=>{
  const url=new URL(req.url,'https://127.0.0.1');
  if(!allowed(req)||url.pathname!=='/.ws'||url.searchParams.get('ns')!==projectId||
   req.headers.origin!=='https://'+req.headers.host){socket.destroy();return;}
  sockets.handleUpgrade(req,socket,head,client=>{
   client.pause();
   const upstream=new WebSocket('ws://127.0.0.1:9000'+url.pathname+url.search);
   upstream.on('open',()=>{
    if(client.readyState!==WebSocket.OPEN){upstream.close();return;}
    // The RTDB emulator advertises its own loopback port in the hello frame.
    // Keep subsequent browser reconnects on the same HTTPS origin.
    upstream.once('message',(data,binary)=>{
     let hello;
     try{hello=JSON.parse(data.toString());}catch{}
     if(!binary&&hello?.t==='c'&&hello.d?.t==='h'&&typeof hello.d.d?.h==='string'){
      hello.d.d.h=req.headers.host;
      client.send(JSON.stringify(hello));
     }else{
      client.send(data,{binary});
     }
     upstream.on('message',(frame,isBinary)=>client.send(frame,{binary:isBinary}));
    });
    client.on('message',(data,binary)=>upstream.send(data,{binary}));
    client.resume();
   });
   client.on('close',()=>upstream.terminate());
   upstream.on('close',()=>client.close());
   client.on('error',()=>upstream.terminate());
   upstream.on('error',()=>client.terminate());
  });
 });
}

module.exports={relayAuth,relayDatabase};
