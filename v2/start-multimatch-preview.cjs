'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {build}=require('esbuild');
const https=require('node:https');
const root=path.resolve(__dirname,'..');
const projectId='demo-milft-v2-94';
const namespace=projectId+'-default-rtdb';
const databaseURL='https://'+namespace+'.firebaseio.com';
const fixture=secure=>[
 "import {initializeApp} from 'firebase/app';",
 "import {getAuth as realAuth,connectAuthEmulator,signInAnonymously,onAuthStateChanged,signOut} from 'firebase/auth';",
 "import {getDatabase as realDb,connectDatabaseEmulator,forceWebSockets,ref,get,set,remove,onValue,runTransaction} from 'firebase/database';",
 "export {initializeApp,signInAnonymously,onAuthStateChanged,signOut,ref,get,set,remove,onValue,runTransaction};",
 "export class GoogleAuthProvider {}",
 secure ? "export function getAuth(app){const a=realAuth(app);connectAuthEmulator(a,location.origin,{disableWarnings:true});return a;}" :
 "export function getAuth(app){const a=realAuth(app);if(!a.__milftEmulated){connectAuthEmulator(a,'http://127.0.0.1:9099',{disableWarnings:true});a.__milftEmulated=true;}return a;}",
 secure ? "export function getDatabase(app){forceWebSockets();return realDb(app);}" :
 "export function getDatabase(app){const db=realDb(app);if(!db.__milftEmulated){connectDatabaseEmulator(db,'127.0.0.1',9000);db.__milftEmulated=true;}return db;}",
 "export function signInWithPopup(auth){return signInAnonymously(auth);}"
].join('\n');
const config={
 apiKey:'emulator-test-only',authDomain:projectId+'.firebaseapp.com',
 databaseURL,projectId,appId:'1:123:web:milft-emulator-only'
};
async function startMultimatchPreview(port=0,tls,lan){
 const {lanAccess}=require('./multimatch-lan-access.cjs');
 const access=lan?lanAccess(lan,tls):null;
 const host=lan?.pc||'127.0.0.1';
 const allowed=request=>!access||access(request,server.address().port);
 const bridge=tls?require('./multimatch-https-bridge.cjs'):null;
 const bundle=await build({stdin:{contents:fixture(Boolean(tls)),resolveDir:root,
   sourcefile:'multimatch-fixture.mjs'},bundle:true,write:false,
   platform:'browser',format:'esm',target:'chrome110',logLevel:'silent'});
 const routes=new Map([
  ['/v2/multimatch-emulator-sdk-test-only.mjs',bundle.outputFiles[0].text],
  ['/v2/multimatch-emulator-config-test-only.mjs',tls
   ? 'export const firebaseConfig={...'+JSON.stringify(config)+',databaseURL:location.origin+"?ns='+namespace+'",lanHost:'+JSON.stringify(lan?.pc??null)+'};'
   : 'export const firebaseConfig='+JSON.stringify(config)+';']
 ]);
 const allow=new Set(['/v2/mobile-multimatch-emulator.html',
  '/v2/mobile-multimatch-emulator.mjs','/v2/score-formats-emulator.mjs','/v2/draft-multimatch-emulator.mjs','/v2/outbox-multimatch-emulator.js']);
 const serve=(req,res)=>{
  if(!allowed(req)){res.writeHead(403).end();return;}
  const url=new URL(req.url,'http://127.0.0.1'),name=url.pathname;
  if(bridge?.relayAuth(req,res,url))return;
  if(req.method!=='GET'){res.writeHead(405).end();return;}
  if(routes.has(name)){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(routes.get(name));return;}
  if(!allow.has(name)){res.writeHead(404).end('Fixture only');return;}
  const bytes=fs.readFileSync(path.join(root,name.slice(1)));
  res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html':'text/javascript','Cache-Control':'no-store'}).end(bytes);
 };
 const server=tls?https.createServer(tls,serve):http.createServer(serve);
 if(bridge)bridge.relayDatabase(server,namespace,allowed);
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(port,host,resolve);
 });
 const origin=(tls?'https':'http')+'://'+host+':'+server.address().port;
 return {server,origin};
}
module.exports={projectId,databaseURL,startMultimatchPreview};

if(require.main===module){
 Promise.resolve().then(()=>{
  const args=process.argv.slice(2);
  if(!args.length)return startMultimatchPreview(8048);
  const [mode,cert,key,pc,samsung]=args;
  if((mode==='--https'&&args.length!==3)||(mode==='--lan'&&args.length!==5)||
     !['--https','--lan'].includes(mode)){
   throw Error('Usage : node v2/start-multimatch-preview.cjs [--https certificat.pem cle.pem | --lan certificat.pem cle.pem IP_PC IP_SAMSUNG]');
  }
  return startMultimatchPreview(8048,{cert:fs.readFileSync(cert),key:fs.readFileSync(key)},
   mode==='--lan'?{pc,samsung}:undefined);
 }).then(({origin})=>{
  console.log('MILFT Tournois V2 — essai fictif : '+origin+'/v2/mobile-multimatch-emulator.html');
 }).catch(error=>{console.error(error);process.exitCode=1;});
}
