'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {build}=require('esbuild');
const root=path.resolve(__dirname,'..');
const projectId='demo-milft-v2-94';
const databaseURL='https://'+projectId+'-default-rtdb.firebaseio.com';
const fixture=[
 "import {initializeApp} from 'firebase/app';",
 "import {getAuth as realAuth,connectAuthEmulator,signInAnonymously,onAuthStateChanged,signOut} from 'firebase/auth';",
 "import {getDatabase as realDb,connectDatabaseEmulator,ref,get,set,remove,onValue,runTransaction} from 'firebase/database';",
 "export {initializeApp,signInAnonymously,onAuthStateChanged,signOut,ref,get,set,remove,onValue,runTransaction};",
 "export class GoogleAuthProvider {}",
 "export function getAuth(app){const a=realAuth(app);if(!a.__milftEmulated){connectAuthEmulator(a,'http://127.0.0.1:9099',{disableWarnings:true});a.__milftEmulated=true;}return a;}",
 "export function getDatabase(app){const db=realDb(app);if(!db.__milftEmulated){connectDatabaseEmulator(db,'127.0.0.1',9000);db.__milftEmulated=true;}return db;}",
 "export function signInWithPopup(auth){return signInAnonymously(auth);}"
].join('\n');
const cfg='export const firebaseConfig='+JSON.stringify({
 apiKey:'emulator-test-only',authDomain:projectId+'.firebaseapp.com',
 databaseURL,projectId,appId:'1:123:web:milft-emulator-only'
})+';\n';
async function startMultimatchPreview(port=0){
 const bundle=await build({stdin:{contents:fixture,resolveDir:root,
   sourcefile:'multimatch-fixture.mjs'},bundle:true,write:false,
   platform:'browser',format:'esm',target:'chrome110',logLevel:'silent'});
 const routes=new Map([
  ['/v2/multimatch-emulator-sdk-test-only.mjs',bundle.outputFiles[0].text],
  ['/v2/multimatch-emulator-config-test-only.mjs',cfg]
 ]);
 const allow=new Set(['/v2/mobile-multimatch-emulator.html',
  '/v2/mobile-multimatch-emulator.mjs','/v2/score-formats-emulator.mjs','/v2/draft-multimatch-emulator.mjs','/v2/outbox-multimatch-emulator.js']);
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1'),name=url.pathname;
  if(routes.has(name)){res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(routes.get(name));return;}
  if(!allow.has(name)){res.writeHead(404).end('Fixture only');return;}
  const bytes=fs.readFileSync(path.join(root,name.slice(1)));
  res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html':'text/javascript','Cache-Control':'no-store'}).end(bytes);
 });
 await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(port,'127.0.0.1',resolve);
 });
 const origin='http://127.0.0.1:'+server.address().port;
 return {server,origin};
}
module.exports={projectId,databaseURL,startMultimatchPreview};

if(require.main===module){
 startMultimatchPreview(8048).then(({origin})=>{
  console.log('MILFT Tournois V2 — essai fictif : '+origin+'/v2/mobile-multimatch-emulator.html');
 }).catch(error=>{console.error(error);process.exitCode=1;});
}
