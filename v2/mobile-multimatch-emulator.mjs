// MILFT Tournois V2 — MAJ94 : dérivé ISOLÉ, testé uniquement sur Firebase Emulator.
// Ce fichier et sa page ne sont pas déployés sur GitHub Pages. Aucune configuration Firebase réelle.
import {firebaseConfig} from './multimatch-emulator-config-test-only.mjs';
import {validScore,formatLabels} from './score-formats-emulator.mjs';
import {readDraft,draftStorageKey,saveDraftIfCurrent,withDraftLock,discardDraftIfSame} from './draft-multimatch-emulator.mjs';
const $=id=>document.getElementById(id);
const valid=/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const uidValid=/^[A-Za-z0-9_-]{1,128}$/;
const state={api:null,auth:null,db:null,user:null,outbox:null,scope:null,trial:null,role:null,match:null,unsubscribe:null,unsubscribeMember:null,deviceId:null,sending:false,enqueuing:false,roomGeneration:0,recoveryTimer:null,draftDirty:false,draftBaseVersion:null,selectedMatch:'demo',matches:{},draftToken:null,unsavedDraft:false,draftRevision:0,draftSaving:false,draftStale:false};
function status(msg,tone=''){const e=$('status');e.textContent=msg;e.className=tone;}
function log(s){const e=$('log');e.textContent=(new Date().toLocaleTimeString('fr-FR')+' · '+s+'\n'+e.textContent).slice(0,3000)}
function errorText(e){return String(e?.code||e?.message||e||'Erreur').slice(0,200)}
function resetRoom(){state.roomGeneration++;clearTimeout(state.recoveryTimer);state.recoveryTimer=null;state.sending=false;state.enqueuing=false;state.unsubscribe?.();state.unsubscribe=null;state.unsubscribeMember?.();state.unsubscribeMember=null;state.trial=null;state.match=null;state.role=null;state.scope=null;state.outbox?.close();state.outbox=null;state.draftDirty=false;state.draftBaseVersion=null;state.draftToken=null;state.unsavedDraft=false;state.draftRevision=0;state.draftSaving=false;state.draftStale=false;state.selectedMatch='demo';state.matches={};$('draftNotice').textContent='';$('matchSelect').replaceChildren();$('matchQueue').textContent='';$('score').textContent='— : —';$('version').textContent='Version distante inconnue';$('matchFormat').textContent='Format inconnu';$('home').value=0;$('away').value=0;$('demo').hidden=true;$('sharing').hidden=true;$('roomNotice').textContent='';$('inviteNotice').textContent='';$('conflicts').textContent='';$('copyConflicts').disabled=true;$('conflictNotice').textContent='';$('conflictFallback').value='';$('conflictFallback').hidden=true;}
function updateUI(){
  $('rooms').hidden=!state.user;
  $('signIn').hidden=!!state.user;$('signOut').hidden=!state.user;
  $('who').value=state.user?.uid||'Non connecté';
  $('role').textContent=state.role==='admin'?'Propriétaire':state.role==='editor'?'Autorisé à saisir':state.role==='viewer'?'Lecture seule':'Non autorisé';
  $('send').disabled=!['admin','editor'].includes(state.role)||!state.match||state.match.status!=='playing'||!formatLabels[state.match.format]||!state.outbox||state.sending||state.enqueuing||state.draftSaving||state.draftStale;
  $('retry').disabled=!['admin','editor'].includes(state.role)||!state.outbox||state.sending;
  // Lecture seule : aucun score ne peut être édité même localement.
  $('home').readOnly=!['admin','editor'].includes(state.role);
  $('away').readOnly=!['admin','editor'].includes(state.role);
  $('invite').disabled=state.role!=='admin';$('revoke').disabled=state.role!=='admin';
  $('copyUid').disabled=!state.user;
  $('copyTrial').disabled=!state.trial;
  $('copyLink').disabled=!state.trial;
  $('copyConflicts').disabled=!state.user||!state.scope||!state.outbox||!$('conflicts').textContent.trim();
  $('createMatch').disabled=state.role!=='admin'||!state.trial;
  $('matchSelect').disabled=!state.trial||!Object.keys(state.matches).length;
  $('restoreDraft').hidden=!state.draftStale||!state.match;
}
function newId(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('');}
function trialLink(id){
 const url=new URL('./mobile-multimatch-emulator.html',window.location.href);
 url.searchParams.set('essai',id);
 return url.href;
}
async function copyText(value,label,field,noticeId){
 try{
  if(!navigator.clipboard?.writeText)throw Error('Presse-papiers indisponible');
  await navigator.clipboard.writeText(value);
  status(label+' copié.','good');
  if(noticeId){const e=$(noticeId);e.textContent=label+' copié.';e.className='inline-status good';}
 }catch(e){
  if(field){field.value=value;field.focus();field.select();}
  status('Copie automatique indisponible. Le texte est sélectionné : utiliser Copier.','error');
  if(noticeId){const e=$(noticeId);e.textContent='Copie automatique indisponible : utiliser Copier sur le texte sélectionné.';e.className='inline-status error';}
 }
}
function fingerprint(c){return JSON.stringify([c.tournamentId,c.matchId,c.actorId,c.deviceId,c.expectedVersion,c.setIndex,c.format,c.goals.a,c.goals.b]);}
// L'identifiant V2 doit survivre à la fermeture du navigateur : sessionStorage
// seul rendrait les brouillons IndexedDB inaccessibles à la réouverture.
const DEVICE_KEY='MILFT_V2_MULTI_EMULATOR_DEVICE_ID';
const LAST_TRIAL_KEY='MILFT_V2_MULTI_EMULATOR_LAST_TRIAL';
function persistentDeviceId(){
  let value=localStorage.getItem(DEVICE_KEY);
  if(!value||!valid.test(value)){
    value='device'+newId();
    localStorage.setItem(DEVICE_KEY,value);
  }
  if(localStorage.getItem(DEVICE_KEY)!==value)throw Error('Stockage local V2 non fiable');
  return value;
}
// Chaque frappe marque immédiatement une saisie à protéger. Les écritures
// entre deux onglets sont sérialisées sous Web Locks avec contrôle du jeton
// antérieur. Une version concurrente est JAMAIS écrasée automatiquement.
function showDraftNotice(){
 const el=$('draftNotice');
 if(!state.draftDirty||!state.match){el.textContent='';el.className='inline-status';return;}
 if(state.draftStale){
  el.textContent='Conflit entre onglets : un brouillon plus récent a été enregistré ailleurs. Votre saisie reste affichée, non envoyée. Copier les valeurs avant de choisir « Charger le dernier brouillon ».';
  el.className='inline-status error';return;
 }
 const stale=Number.isSafeInteger(state.draftBaseVersion)&&state.match.version!==state.draftBaseVersion;
 if(state.unsavedDraft){
  el.textContent='ATTENTION : saisie non sauvegardée localement sur cet appareil. Rester sur ce match ou réessayer après rétablissement du stockage.';
  el.className='inline-status error';return;
 }
 el.textContent='Brouillon non envoyé conservé sur cet appareil · match '+state.selectedMatch+
  ' · version de départ '+state.draftBaseVersion+
  (stale?' · ATTENTION : le score distant a changé. Votre brouillon n’a pas été écrasé.':'');
 el.className='inline-status'+(stale?' error':'');
}
async function persistDraftChanges(){
 if(state.draftSaving||state.draftStale||!state.scope||!state.match)return;
 const scope=state.scope,mid=state.selectedMatch,generation=state.roomGeneration;
 const same=()=>state.roomGeneration===generation&&state.scope===scope&&state.selectedMatch===mid;
 state.draftSaving=true;updateUI();
 try{
  while(same()&&state.unsavedDraft&&!state.draftStale){
   const revision=state.draftRevision;
   const expected=state.draftToken;
   const data={a:$('home').value,b:$('away').value,format:state.match.format,
    baseVersion:state.draftBaseVersion,token:'draft'+newId()};
   const result=await saveDraftIfCurrent(localStorage,navigator.locks,scope,mid,expected,data);
   if(!same())return;
   if(result.status==='stale'){
    state.draftStale=true;state.unsavedDraft=true;
    showDraftNotice();
    status('Brouillon plus récent trouvé dans un autre onglet : votre saisie n’a pas été écrasée.','error');
    return;
   }
   state.draftToken=data.token;
   if(state.draftRevision===revision){
    state.unsavedDraft=false;showDraftNotice();return;
   }
   // Nouvelle frappe pendant la sauvegarde : enregistrer la PLUS RECENTE
   // avec comme version attendue celle que notre onglet vient de créer.
  }
 }catch(err){
  if(same()){
   state.unsavedDraft=true;showDraftNotice();
   status('Attention : saisie NON sauvegardée localement : '+errorText(err)+'. Ne pas quitter cette page.','error');
  }
 }finally{
  if(same()){state.draftSaving=false;updateUI();}
 }
}
function persistInputDraft(){
 if(!state.scope||!state.match||!['admin','editor'].includes(state.role))return;
 if(!state.draftDirty){state.draftDirty=true;state.draftBaseVersion=state.match.version;}
 state.draftRevision++;
 state.unsavedDraft=true;
 showDraftNotice();updateUI();
 if(!state.draftStale)void persistDraftChanges();
}
// Un onglet mis en veille peut manquer ou recevoir tardivement l'événement
// storage. À la reprise, recontrôler le token avant toute reprise du réseau.
function verifyDraftAfterForeground(){
 if(!state.scope||!state.match||!state.draftDirty||state.draftStale||state.draftSaving)return;
 try{
  const saved=readDraft(localStorage,state.scope,state.selectedMatch,state.match.format);
  if((saved?.token??null)===state.draftToken)return;
 }catch(e){
  status('Contrôle du brouillon après reprise impossible : '+errorText(e),'error');
 }
 state.draftStale=true;state.unsavedDraft=true;
 showDraftNotice();updateUI();
}
function restoreLatestDraft(){
 if(!state.draftStale||!state.scope||!state.match||state.draftSaving)return;
 try{
  const draft=readDraft(localStorage,state.scope,state.selectedMatch,state.match.format);
  state.draftRevision++;state.draftStale=false;state.unsavedDraft=false;
  state.draftDirty=!!draft;state.draftToken=draft?.token??null;
  state.draftBaseVersion=draft?.baseVersion??null;
  if(draft){$('home').value=draft.a;$('away').value=draft.b;}
  else{const latest=state.match.sets?.['0'];$('home').value=latest?.a??0;$('away').value=latest?.b??0;}
  showDraftNotice();updateUI();
  status('Dernier brouillon enregistré sur cet appareil rechargé. Aucune transmission automatique.','good');
 }catch(err){status('Restauration non confirmée, saisie inchangée : '+errorText(err),'error');}
}
function switchMatch(mid){
 if(mid!==state.selectedMatch&&state.unsavedDraft){
  $('matchSelect').value=state.selectedMatch||'';
  status('Changement de match bloqué : saisie non sauvegardée localement. Réessayer ou enregistrer cette saisie dans la file.','error');
  return false;
 }
 state.draftRevision++;
 state.selectedMatch=mid;
 state.draftDirty=false;state.draftBaseVersion=null;state.draftToken=null;state.unsavedDraft=false;state.draftStale=false;
 state.match=state.matches[mid]||null;
 syncScore();
 if(state.match&&state.scope){
  try{
   const draft=readDraft(localStorage,state.scope,mid,state.match.format);
   if(draft){
    $('home').value=draft.a;$('away').value=draft.b;
    state.draftDirty=true;state.draftBaseVersion=draft.baseVersion;
    state.draftToken=draft.token;
    state.unsavedDraft=false;state.draftStale=false;
   }
  }catch(e){
   status(errorText(e)+' ; aucune suppression automatique.','error');
  }
 }
 $('matchSelect').value=mid||'';
 showDraftNotice();
 updateUI();
 return true;
}
function renderMatches(){
 const ids=Object.keys(state.matches).sort();
 const old=state.selectedMatch;
 const next=state.matches[old]?old:state.matches.demo?'demo':ids[0]||null;
 $('matchSelect').replaceChildren(...ids.map(mid=>{
  const option=document.createElement('option');option.value=mid;option.textContent=mid;return option;
 }));
 if(next!==old)switchMatch(next);
 else {state.match=state.matches[next]||null;syncScore();$('matchSelect').value=next||'';updateUI();}
}
function syncScore(){
 if(!state.match){$('score').textContent='— : —';$('version').textContent='Version distante inconnue';$('matchFormat').textContent='Format inconnu';return;}
 const x=state.match.sets?.['0'];
 $('score').textContent=(x?.a??'—')+' : '+(x?.b??'—');
 $('version').textContent='Version distante '+state.match.version+' · Dernier événement '+(state.match.lastEventId||'inconnu');
 $('matchFormat').textContent=formatLabels[state.match.format]||'Format non configuré';
 if(!state.draftDirty){
   $('home').value=x?.a??0;$('away').value=x?.b??0;state.draftBaseVersion=null;
 }
 showDraftNotice();
}
// Les premières opérations de chaque match peuvent avoir des délais distincts.
 // Le blocage d'un match n'empêche pas la reprise indépendante d'un autre.
function matchQueueHeads(items){
 const visited=new Set(),heads=[];
 for(const item of items){
  if(!['pending','sending'].includes(item.state)||visited.has(item.command.matchId))continue;
  visited.add(item.command.matchId);heads.push(item);
 }
 return heads;
}
// Un bail « sending » ou une erreur réseau temporaire peut survivre à
// la fermeture du navigateur. La reprise n'anticipe jamais les délais.
function scheduleLeaseRecovery(items,context,{continueReady=false}={}){
 clearTimeout(state.recoveryTimer);state.recoveryTimer=null;
 if(state.roomGeneration!==context.generation||state.outbox!==context.outbox||
    !navigator.onLine||!['admin','editor'].includes(state.role)||state.sending)return;
 const deadlines=matchQueueHeads(items).filter(x=>x.retryPaused!==true).map(x=>
   x.state==='sending'?x.leaseUntil:
   x.retryAt>0?x.retryAt:continueReady?Date.now():0
 ).filter(n=>Number.isFinite(n)&&n>0);
 if(!deadlines.length)return;
 const ms=Math.max(250,Math.min(300000,Math.min(...deadlines)-Date.now()+150));
 state.recoveryTimer=setTimeout(()=>{
   state.recoveryTimer=null;
   if(state.roomGeneration!==context.generation||state.outbox!==context.outbox||
      state.scope!==context.scope||!navigator.onLine||!['admin','editor'].includes(state.role))return;
   void transmit();
 },ms);
}
// Afficher la saisie exacte d'un brouillon refusé sans le renvoyer.
// textContent (et jamais innerHTML) protège même si le motif contient du HTML.
function describeLocalConflict(item){
 const cmd=item.command||{};
 const score=cmd.type==='set.record'&&
   Number.isSafeInteger(cmd.goals?.a)&&Number.isSafeInteger(cmd.goals?.b)
   ? 'Score local A '+cmd.goals.a+' : B '+cmd.goals.b+
     ' · manche '+(Number.isSafeInteger(cmd.setIndex)?cmd.setIndex+1:'inconnue')
   : 'Opération '+(cmd.type||'inconnue');
 const version=Number.isSafeInteger(cmd.expectedVersion)?cmd.expectedVersion:'inconnue';
 return 'Match '+(cmd.matchId||'inconnu')+' · Brouillon '+(cmd.id||'sans identifiant')+
   ' · '+(item.state==='conflict'?'conflit':'accès refusé')+
   ' · '+score+' · version de départ '+version+
   (item.reason?' · motif : '+item.reason:'')+
   ' · conservé sur cet appareil ; aucune correction automatique';
}
async function refreshQueue({continueReady=false}={}){
 if(!state.outbox||!state.scope)return;
 const countsFromScope={outbox:state.outbox,scope:state.scope,generation:state.roomGeneration};
 const items=await countsFromScope.outbox.list(countsFromScope.scope);
 if(state.roomGeneration!==countsFromScope.generation||state.outbox!==countsFromScope.outbox)return;
 const counts={pending:0,sending:0,conflict:0,blocked:0};
 const perMatch={};
 for(const mid of Object.keys(state.matches))perMatch[mid]={pending:0,sending:0,conflict:0,blocked:0};
 for(const x of items){
  counts[x.state]=(counts[x.state]||0)+1;
  const mid=x.command.matchId;
  if(!perMatch[mid])perMatch[mid]={pending:0,sending:0,conflict:0,blocked:0};
  perMatch[mid][x.state]=(perMatch[mid][x.state]||0)+1;
 }
 $('matchQueue').textContent=Object.entries(perMatch).sort(([a],[b])=>a.localeCompare(b))
  .map(([mid,c])=>mid+' : '+c.pending+' en attente, '+c.sending+' en cours, '+c.conflict+' conflit(s)').join(' | ');
 const heads=matchQueueHeads(items);
 const scheduled=navigator.onLine&&['admin','editor'].includes(state.role)&&heads.some(head=>
   head.retryPaused!==true&&
   ((head.state==='sending'&&head.leaseUntil>Date.now())||
    (head.state==='pending'&&head.retryAt>Date.now())));
 const moreReady=continueReady&&heads.some(head=>head.state==='pending'&&
   head.retryPaused!==true&&!(head.retryAt>Date.now()));
 const paused=items.filter(x=>x.state==='pending'&&x.retryPaused===true).length;
 $('queue').textContent='File locale persistante : '+counts.pending+' en attente, '+counts.sending+' en cours, '+counts.conflict+' conflit(s), '+counts.blocked+' refusé(s)'+
   (scheduled&&!state.sending?' · Reprise automatique après le délai de sécurité':
    moreReady&&!state.sending?' · Suite des opérations automatique':'')+
   (paused?' · '+paused+' envoi(s) en pause après échecs répétés : utiliser Renvoyer pour réessayer':'');
 const rejected=items.filter(x=>x.state==='conflict'||x.state==='blocked');
 const newConflicts=rejected.length?
   'Brouillons locaux à vérifier (ne remplacent pas le score distant) :\n'+
   rejected.map(describeLocalConflict).join('\n'):
   '';
 if($('conflicts').textContent!==newConflicts){
   $('conflictFallback').hidden=true;$('conflictFallback').value='';
   $('conflictNotice').textContent='';
 }
 $('conflicts').textContent=newConflicts;
 $('copyConflicts').disabled=!state.user||!state.scope||!state.outbox||!rejected.length;
 scheduleLeaseRecovery(items,countsFromScope,{continueReady});
}
// Un Android peut revenir au premier plan sans nouvel événement « online ».
// Reprendre les opérations locales mûres ; respecter toujours les baux et retryAt.
async function resumeForeground(){
 if(document.visibilityState!=='visible'||!navigator.onLine||!state.user||
    !state.outbox||!state.scope||!['admin','editor'].includes(state.role)||state.sending)return;
 const context={generation:state.roomGeneration,outbox:state.outbox,scope:state.scope,uid:state.user.uid};
 const current=()=>state.roomGeneration===context.generation&&state.outbox===context.outbox&&
   state.scope===context.scope&&state.user?.uid===context.uid&&document.visibilityState==='visible'&&
   navigator.onLine&&['admin','editor'].includes(state.role);
 try{
  const items=await context.outbox.list(context.scope);
  if(!current()||state.sending)return;
  const heads=matchQueueHeads(items);
  if(!heads.length)return;
  const now=Date.now();
  if(heads.some(head=>head.state==='pending'&&head.retryPaused!==true&&
      !(head.retryAt>now)||head.state==='sending'&&!(head.leaseUntil>now))){
    void transmit(); // claimNext préserve le FIFO atomique par match
  }else{
    await refreshQueue(); // chaque match attend uniquement son propre délai
  }
 }catch(e){
  if(current())status('Vérification de la reprise au premier plan impossible : '+errorText(e),'error');
 }
}
async function prepareRoom(trialId){
 if(state.unsavedDraft){status('Changement de salle bloqué : saisie locale non sauvegardée. Enregistrer ou réessayer avant de partir.','error');return;}
 if(!state.user||!valid.test(trialId)){status('Code de salle invalide.','error');return;}
 resetRoom();
 const base='v2Trials/'+trialId,uid=state.user.uid,api=state.api,db=state.db,generation=state.roomGeneration;
 const isCurrent=()=>state.roomGeneration===generation&&state.user?.uid===uid;
 try{
   const owner=await api.get(api.ref(db,base+'/ownerUid'));
   if(!isCurrent())return;
   if(!owner.exists())throw Error('Salle introuvable ou non autorisée');
   let role=owner.val()===uid?'admin':null;
   if(!role){const membership=await api.get(api.ref(db,base+'/members/'+uid));if(!isCurrent())return;role=membership.val();}
   if(!['admin','editor','viewer'].includes(role))throw Error('Ce compte n’a pas été autorisé par le propriétaire');
   const dbName='MILFT_V2_MULTIMATCH_EMULATOR_20261123';
   const outbox=await window.MILFTV2Outbox.open({indexedDB:window.indexedDB,dbName});
   if(!isCurrent()){outbox.close();return;}
   state.trial=trialId;state.role=role;state.outbox=outbox;
   state.scope={tournamentId:trialId,actorId:uid,deviceId:state.deviceId};
   state.selectedMatch=null; // forcer la relecture du brouillon sur le premier snapshot
   $('trialId').value=trialId;
   $('demo').hidden=false;$('sharing').hidden=role!=='admin';updateUI();
   localStorage.setItem(LAST_TRIAL_KEY,trialId);
   state.unsubscribe=api.onValue(api.ref(db,base+'/matches'),snapshot=>{
      if(!isCurrent()||state.trial!==trialId)return;
      state.matches=snapshot.val()||{};
      renderMatches();$('net').textContent='Écoute Firebase multi-match active';
      void refreshQueue();
   },e=>{
      if(!isCurrent()||state.trial!==trialId)return;
      resetRoom();updateUI();
      status(errorText(e).toLowerCase().replaceAll('_','-').includes('permission-denied')?'Accès retiré ou refusé par Firebase. Le match est masqué et la file locale reste conservée.':'Lecture du match interrompue : '+errorText(e)+'. La file locale reste conservée.','error');
   });
   // L'écoute du score seule ne suffit pas pour retirer immédiatement le contenu
   // lorsqu'un propriétaire modifie les droits : suivre l'UID autorisé lui-même.
   if(role!=='admin'){
     state.unsubscribeMember=api.onValue(api.ref(db,base+'/members/'+uid),snapshot=>{
       if(!isCurrent()||state.trial!==trialId)return;
       const fresh=snapshot.val();
       if(fresh!=='editor'&&fresh!=='viewer'){
         resetRoom();updateUI();
         status('Accès retiré par le propriétaire. Les opérations en file locale sont conservées.','error');
         return;
       }
       if(fresh!==state.role){
         state.role=fresh;updateUI();
         status(fresh==='viewer'?'Accès passé en lecture seule. Saisie désactivée.':'Autorisation de saisie rétablie.','good');
         // Le retour à editor doit réveiller une file restée en attente
         // durant la lecture seule, sans attendre un nouvel événement online.
         // La reprise MAJ87 respecte visibilité, scope, baux et retryAt.
         if(fresh==='editor')void resumeForeground();
       }
     },e=>{
       if(!isCurrent()||state.trial!==trialId)return;
       resetRoom();updateUI();
       status('Contrôle des autorisations indisponible : '+errorText(e)+'. La file locale reste conservée.','error');
     });
   }
   await refreshQueue();
   if(!isCurrent())return;
   if(navigator.onLine&&state.role!=='viewer')void transmit();
   status('Essai '+trialId+' ouvert · '+(state.role==='viewer'?'lecture seule':state.role==='admin'?'propriétaire':'saisie autorisée'),'good');
 }catch(e){if(isCurrent()){resetRoom();updateUI();status('Accès à l’essai impossible : '+errorText(e),'error');}}
}
async function createRoom(){
 if(state.unsavedDraft){status('Nouvelle salle bloquée : saisie non sauvegardée.','error');return;}
 if(!state.user)return;
 const id='trial'+newId(),uid=state.user.uid;
 const match={version:0,status:'playing',format:$('initialFormat').value,sets:{'0':{a:0,b:0}},updatedBy:uid,lastEventId:'seed',lastEventFingerprint:'seed'};
 const trial={ownerUid:uid,demoOnly:true,createdAt:Date.now(),matches:{demo:match}};
 try{
  await state.api.set(state.api.ref(state.db,'v2Trials/'+id),trial);
  log('Création de la salle fictive validée par le serveur');
  if(state.user?.uid===uid)await prepareRoom(id);
 }catch(e){status('Création refusée par Firebase : '+errorText(e),'error');}
}
// Sous les règles candidates MAJ93, seul le propriétaire initialise un match.
async function createAdditionalMatch(){
 if(state.role!=='admin'||!state.trial||!state.user)return;
 const mid=$('newMatch').value.trim();
 if(!valid.test(mid)||state.matches[mid]){status('Match déjà existant ou identifiant invalide.','error');return;}
 const id=state.trial,uid=state.user.uid,generation=state.roomGeneration;
 const seed={version:0,status:'playing',format:$('newMatchFormat').value,sets:{'0':{a:0,b:0}},
   updatedBy:uid,lastEventId:'seed',lastEventFingerprint:'seed'};
 try{
  await state.api.set(state.api.ref(state.db,'v2Trials/'+id+'/matches/'+mid),seed);
  if(state.roomGeneration!==generation||state.trial!==id||state.user?.uid!==uid)return;
  // Attendre la notification RTDB si elle n'est pas encore arrivée.
  // Ne jamais écraser une sélection manuelle arrivée entre l'écriture
  // Firebase et son accusé de réception. L'écoute onValue actualise la liste.
  if(state.matches[mid])renderMatches();
  status('Match fictif '+mid+' créé sur Firebase Emulator.','good');
 }catch(e){if(state.trial===id)status('Création du match refusée : '+errorText(e),'error');}
}
async function execute(command){
 const api=state.api,db=state.db,uid=state.user?.uid;
 if(!uid||uid!==command.actorId)return {status:'forbidden'};
 if(command.setIndex!==0||!validScore(command.format,command.goals?.a,command.goals?.b))return {status:'invalid-transition'};
 const path='v2Trials/'+command.tournamentId+'/matches/'+command.matchId;
 const reference=api.ref(db,path),fp=fingerprint(command);
 let stateCode='conflict';
 let unsubscribe=()=>{};
 try{
  unsubscribe=api.onValue(reference,()=>{},()=>{});
  const initial=await api.get(reference);
  if(!initial.exists())return {status:'missing-match'};
  const result=await api.runTransaction(reference,match=>{
   if(!match||typeof match!=='object'){stateCode='missing-match';return;}
   if(match.lastEventId===command.id){stateCode=match.lastEventFingerprint===fp?'duplicate':'id-collision';return;}
   if(match.status!=='playing'){stateCode='closed-match';return;}
   if(match.format!==command.format){stateCode='invalid-transition';return;}
   if(match.version!==command.expectedVersion){
    // Deux appareils peuvent saisir le MÊME résultat pendant une coupure.
    // Le score distant est déjà identique : acquitter la copie locale sans
    // augmenter la version ni réécrire le match (aucun écrasement).
    const score=match.sets?.[String(command.setIndex)];
    stateCode=match.version>command.expectedVersion&&
      score?.a===command.goals.a&&score?.b===command.goals.b?
      'already-same-score':'conflict';
    return;
   }
   const updated={...match,sets:{...match.sets,[String(command.setIndex)]:command.goals},version:match.version+1,
     updatedBy:uid,lastEventId:command.id,lastEventFingerprint:fp};
   stateCode='proposed';return updated;
  },{applyLocally:false});
  const saved=result.snapshot?.val();
  if(result.committed&&saved?.lastEventId===command.id&&saved?.lastEventFingerprint===fp&&saved?.version===command.expectedVersion+1)return {status:'applied'};
  if(saved?.lastEventId===command.id)return {status:saved.lastEventFingerprint===fp?'duplicate':'id-collision'};
  return {status:stateCode==='proposed'?'conflict':stateCode};
 }catch(e){
  const msg=errorText(e).toLowerCase().replaceAll('_','-');
  return {status:msg.includes('permission-denied')?'forbidden':'unavailable'};
 }finally{unsubscribe();}
}
async function transmit({manual=false}={}){
 if(!state.scope||!state.outbox||!state.user||!['admin','editor'].includes(state.role)||state.sending)return;
 const scope=state.scope,outbox=state.outbox,uid=state.user.uid,generation=state.roomGeneration;
 const sameRoom=()=>state.roomGeneration===generation&&state.outbox===outbox&&state.scope===scope&&state.user?.uid===uid;
 state.sending=true;updateUI();
 let processed=0;
 try{
  for(let i=0;i<15;i++){
   if(!sameRoom()||!['admin','editor'].includes(state.role)||!navigator.onLine)break;
   const item=await outbox.claimNext(scope,{ignoreRetryAt:manual&&i===0});
   if(!item)break;
   processed++;
   if(!sameRoom()||!['admin','editor'].includes(state.role))break;
   const result=await execute(item.command);
   const outcome=result.status==='applied'||result.status==='duplicate'||result.status==='already-same-score'?
    result.status==='already-same-score'?'duplicate':result.status:
    ['conflict','closed-match','missing-match','invalid-transition'].includes(result.status)?'conflict':
    result.status==='forbidden'||result.status==='id-collision'?'forbidden':'temporary-error';
   const pauseRetry=outcome==='temporary-error'&&item.attempts>=8;
   const retryAfterMs=outcome==='temporary-error'&&!pauseRetry?Math.min(60000,2000*2**Math.min(item.attempts-1,5)):0;
   const saved=await outbox.finish(scope,item.command.id,item.leaseToken,outcome,
    {reason:result.status,retryAfterMs,pauseRetry});
   if(!sameRoom())break;
   if(outcome==='temporary-error'){
    status(pauseRetry?
      'Échecs réseau répétés (8 tentatives). Score conservé localement ; envoi automatique en pause. Utiliser Renvoyer lorsque la connexion est rétablie.':
      'Envoi non confirmé. Score conservé localement ; nouvelle tentative automatique après délai.','error');
    continue; // MAJ92 : un autre match prêt peut avancer malgré cette panne.
   }
   if(outcome==='conflict'){
    const message=result.status==='closed-match'?'Match fictif terminé : score local conservé, aucun renvoi automatique.':
     result.status==='missing-match'?'Match fictif introuvable : score local conservé, aucun renvoi automatique.':
     'Conflit : un autre appareil a modifié ce score. Brouillon conservé.';
    status(message,'error');
   }
   if(outcome==='forbidden'){status('Accès refusé. Brouillon conservé, aucune modification distante.','error');break;}
   if(saved.status==='confirmed')status(
    result.status==='already-same-score'?
      'Score déjà partagé par un autre appareil : brouillon local acquitté sans modifier Firebase.':
      'Score fictif confirmé par Firebase.','good');
  }
 }catch(e){if(sameRoom())status('Erreur de file locale : '+errorText(e)+' — aucune suppression automatique','error');}
 finally{
  if(sameRoom()){
   state.sending=false;updateUI();
   // Un lot de 15 ne peut pas bloquer à jamais les commandes suivantes.
   // Le rafraîchissement programme la continuation uniquement si la tête
   // est disponible ; il respecte les baux et les délais persistants.
   void refreshQueue({continueReady:processed===15});
  }
 }
}
async function sendScore(){
 if(!state.match||state.match.status!=='playing'||!state.outbox||!['admin','editor'].includes(state.role)||!state.user||state.enqueuing||state.sending)return;
 const rawA=$('home').value.trim(),rawB=$('away').value.trim();
 if(!/^\d{1,2}$/.test(rawA)||!/^\d{1,2}$/.test(rawB)){status('Buts invalides : saisir deux nombres entiers (0 à 8).','error');return;}
 const a=Number(rawA),b=Number(rawB);
 // Contrôle sportif avant toute conservation IndexedDB (le serveur recontrôle).
 if(!validScore(state.match.format,a,b)){
  status('Score impossible pour '+(formatLabels[state.match.format]||'ce format')+
    ' : vérifier points, nul autorisé et écart de la belle (plafond 8–7).','error');
  return;
 }
 // Le numéro de génération et la portée empêchent un acquittement tardif de
 // modifier l'interface d'une autre salle ou d'un autre compte Google.
 const outbox=state.outbox,scope=state.scope,uid=state.user.uid,generation=state.roomGeneration;
 const sameRoom=()=>state.roomGeneration===generation&&state.outbox===outbox&&state.scope===scope&&state.user?.uid===uid;
 const matchId=state.selectedMatch,draftTokenAtSend=state.draftToken,revisionAtSend=state.draftRevision;
 if(state.draftSaving||state.draftStale){status('Envoi bloqué : brouillon en cours de sauvegarde ou en conflit entre onglets.','error');return;}
 const command={...scope,id:'e'+newId(),matchId,type:'set.record',format:state.match.format,expectedVersion:state.draftDirty&&state.draftBaseVersion!==null?state.draftBaseVersion:state.match.version,setIndex:0,goals:{a,b}};
 state.enqueuing=true;updateUI();
 try{
  // Tenir le verrou pendant le contrôle du jeton ET la mise en file
  // IndexedDB : aucun autre onglet ne peut intercaler une écriture.
  let cleanupError=null;
  const result=await withDraftLock(navigator.locks,scope,matchId,async()=>{
   const current=readDraft(localStorage,scope,matchId,command.format);
   if(draftTokenAtSend?current?.token!==draftTokenAtSend:!!current)return {status:'stale'};
   const queued=await outbox.enqueue(scope,command,Date.now(),{chainLocalScore:true});
   if(['queued','duplicate'].includes(queued.status)&&draftTokenAtSend){
    try{discardDraftIfSame(localStorage,scope,matchId,draftTokenAtSend);}
    catch(e){cleanupError=e;}
   }
   return queued;
  });
  if(!sameRoom())return;
  if(result.status==='stale'){
   state.draftStale=true;state.unsavedDraft=true;showDraftNotice();updateUI();
   status('Brouillon modifié dans un autre onglet : envoi annulé et saisie conservée.','error');
   return;
  }
  if(result.status!=='queued'&&result.status!=='duplicate'){
   status('Ajout local non confirmé : '+result.status,'error');return;
  }
  if(cleanupError)status('Score en file IndexedDB, mais brouillon local non nettoyé : '+errorText(cleanupError),'error');
  if(state.selectedMatch===matchId&&state.draftToken===draftTokenAtSend&&state.draftRevision===revisionAtSend){
   state.draftDirty=false;state.draftBaseVersion=null;state.draftToken=null;state.unsavedDraft=false;state.draftStale=false;
   showDraftNotice();
  }
  await refreshQueue();
  if(!sameRoom())return;
  if(!['admin','editor'].includes(state.role)){
    status('Score fictif conservé dans la file locale. Droits de saisie retirés : aucun envoi.','error');
    return;
  }
  status('Score fictif enregistré localement. Envoi en cours…');
  if(navigator.onLine)await transmit();
  else status('Hors connexion : score conservé localement.','error');
 }catch(e){if(sameRoom())status('Sauvegarde locale impossible : ne pas quitter avant résolution. '+errorText(e),'error');}
 finally{if(sameRoom()){state.enqueuing=false;updateUI();}}
}
function inviteFeedback(message,tone){const e=$('inviteNotice');e.textContent=message;e.className='inline-status '+tone;status(message,tone);}
async function manageUser(revoke=false){
 if(state.role!=='admin'||!state.trial)return;
 const uid=$('invited').value.trim();
 if(!uidValid.test(uid)||uid===state.user.uid){inviteFeedback('UID du second compte invalide.','error');return;}
 try{
  const path='v2Trials/'+state.trial+'/members/'+uid;
  if(revoke)await state.api.remove(state.api.ref(state.db,path));
  else await state.api.set(state.api.ref(state.db,path),$('permission').value);
  inviteFeedback(revoke?'Accès révoqué.':'Utilisateur autorisé. Il peut ouvrir le code de salle sur son appareil.','good');
 }catch(e){inviteFeedback('Modification des droits refusée : '+errorText(e),'error');}
}
// Copie demandée explicitement, en lecture seule : aucun renvoi des scores.
async function copyConflictReport(){
 if(!state.user||!state.trial||!state.outbox||!state.scope||
    $('copyConflicts').disabled||!$('conflicts').textContent.trim())return;
 const gen=state.roomGeneration,scope=state.scope,outbox=state.outbox,
   trial=state.trial,uid=state.user.uid;
 const current=()=>state.roomGeneration===gen&&state.scope===scope&&
   state.outbox===outbox&&state.trial===trial&&state.user?.uid===uid;
 const report='MILFT Tournois V2 — relevé local de brouillons fictifs\n'+
   'Salle d’essai : '+trial+'\n'+
   'Score distant affiché : '+$('score').textContent+'\n'+
   $('version').textContent+'\n\n'+$('conflicts').textContent+
   '\n\nRelevé pour vérification humaine — aucune modification automatique.';
 try{
  // Pas d'attente avant l'écriture : conserve le geste utilisateur sur Safari.
  if(!navigator.clipboard?.writeText)throw Error('Presse-papiers indisponible');
  await navigator.clipboard.writeText(report);
  if(!current())return;
  $('conflictFallback').hidden=true;$('conflictFallback').value='';
  $('conflictNotice').textContent='Relevé des brouillons copié. Aucune modification des scores.';
  $('conflictNotice').className='inline-status good';
 }catch(e){
  if(!current())return;
  const area=$('conflictFallback');area.hidden=false;area.value=report;
  area.focus();area.select();
  $('conflictNotice').textContent='Copie automatique impossible : relevé sélectionné ci-dessous, utiliser Copier.';
  $('conflictNotice').className='inline-status error';
 }
}
async function initialize(){
 // Cette interface n'est JAMAIS autorisée à se connecter à Firebase réel.
 const lanPreview=isSecureContext&&location.protocol==='https:'&&
  firebaseConfig.projectId==='demo-milft-v2-94'&&firebaseConfig.lanHost===location.hostname;
 if(!['127.0.0.1','localhost','::1'].includes(location.hostname)&&!lanPreview){
  status('MAJ94 : accès réservé à Firebase Emulator en local.','error');return;
 }
 try{
  state.deviceId=persistentDeviceId();
  const linkTrial=new URLSearchParams(location.search).get('essai');
  const savedTrial=localStorage.getItem(LAST_TRIAL_KEY);
  if(linkTrial&&/^trial[a-f0-9]{24}$/.test(linkTrial))$('trialId').value=linkTrial;
  else if(savedTrial&&valid.test(savedTrial))$('trialId').value=savedTrial;
 }catch(e){status('Stockage local V2 indisponible : sauvegarde des scores impossible. '+errorText(e),'error');return;}
 window.addEventListener('online',()=>{if(state.user&&state.scope&&['admin','editor'].includes(state.role))void transmit();});
 window.addEventListener('offline',()=>{clearTimeout(state.recoveryTimer);state.recoveryTimer=null;});
 // Retour au premier plan après mise en veille / changement d'application.
 // Ne pas envoyer depuis un onglet masqué, ni contourner un délai retryAt.
 document.addEventListener('visibilitychange',()=>{
   if(document.visibilityState==='visible'){verifyDraftAfterForeground();void resumeForeground();}
 });
 window.addEventListener('pageshow',()=>{verifyDraftAfterForeground();void resumeForeground();});
 for(const id of ['home','away'])$(id).addEventListener('input',persistInputDraft);
 $('copyUid').onclick=()=>{if(state.user)void copyText(state.user.uid,'Identifiant',$('who'));};
 $('copyTrial').onclick=()=>{if(state.trial)void copyText(state.trial,'Code de salle',$('trialId'),'roomNotice');};
 $('copyLink').onclick=()=>{if(state.trial)void copyText(trialLink(state.trial),'Lien de partage',$('trialId'),'roomNotice');};
 $('copyConflicts').onclick=()=>{void copyConflictReport();};
 $('restoreDraft').onclick=restoreLatestDraft;
 window.addEventListener('storage',event=>{
  if(!state.scope||!state.match||!state.draftDirty||event.storageArea!==localStorage)return;
  if(event.key!==draftStorageKey(state.scope,state.selectedMatch))return;
  try{
   const current=readDraft(localStorage,state.scope,state.selectedMatch,state.match.format);
   if((current?.token??null)!==state.draftToken){
    state.draftStale=true;state.unsavedDraft=true;showDraftNotice();updateUI();
   }
  }catch(e){state.draftStale=true;state.unsavedDraft=true;showDraftNotice();updateUI();}
 });
 $('create').onclick=createRoom;
 $('createMatch').onclick=createAdditionalMatch;
 $('matchSelect').onchange=()=>{switchMatch($('matchSelect').value);void refreshQueue();};
 $('join').onclick=()=>prepareRoom($('trialId').value.trim());
 $('send').onclick=sendScore;
 $('retry').onclick=()=>transmit({manual:true});
 $('invite').onclick=()=>manageUser(false);
 $('revoke').onclick=()=>manageUser(true);
 $('signOut').onclick=async()=>{if(state.unsavedDraft){status('Déconnexion bloquée : saisie non sauvegardée sur cet appareil.','error');return;}if(state.api&&state.auth)await state.api.signOut(state.auth);};
 window.addEventListener('beforeunload',event=>{if(state.unsavedDraft){event.preventDefault();event.returnValue='';}});
 if(!firebaseConfig||!['apiKey','authDomain','databaseURL','projectId','appId'].every(key=>typeof firebaseConfig[key]==='string'&&firebaseConfig[key].length)){
    status('Projet Firebase non configuré — aucun partage réel actif.','error');
    log('Prototype prêt pour la configuration Firebase Spark. La V1.1 reste indépendante.');
    return;
 }
 try{
  // Le module test-only n'existe QUE dans le serveur du workflow Firebase Emulator.
  const [{initializeApp},{getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut},{getDatabase,ref,get,set,remove,onValue,runTransaction}]=await Promise.all([
   import('./multimatch-emulator-sdk-test-only.mjs'),
   import('./multimatch-emulator-sdk-test-only.mjs'),
   import('./multimatch-emulator-sdk-test-only.mjs')
  ]);
  const app=initializeApp(firebaseConfig,'milft-v2-demo');
  state.auth=getAuth(app);state.db=getDatabase(app);
  state.api={ref,get,set,remove,onValue,runTransaction,signOut};
  $('signIn').disabled=false;
  $('signIn').onclick=async()=>{
    try{await signInWithPopup(state.auth,new GoogleAuthProvider());}
    catch(e){status('Connexion Google impossible : '+errorText(e)+'. Vérifier les domaines autorisés et la fenêtre de connexion.','error');}
  };
  onAuthStateChanged(state.auth,user=>{
    resetRoom();state.user=user;updateUI();
    if(user)status('Connecté. Créer un match fictif ou saisir un code de salle.','good');
    else status('Connexion Google nécessaire pour démarrer le partage fictif.');
  },e=>status('Session Firebase indisponible : '+errorText(e),'error'));
 }catch(e){status('SDK Firebase inaccessible : '+errorText(e),'error');}
}
initialize();
