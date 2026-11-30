'use strict';

const {isIPv4}=require('node:net');
const {X509Certificate}=require('node:crypto');

function privateAddress(address){
 if(!isIPv4(address))return false;
 const [first,second]=address.split('.').map(Number);
 return first===10||(first===172&&second>=16&&second<=31)||(first===192&&second===168);
}

function lanAccess(lan,tls){
 const {pc,samsung}=lan;
 if(!privateAddress(pc)||!privateAddress(samsung)||pc===samsung){
  throw Error('Indiquer deux adresses IPv4 privées distinctes, PC puis Samsung.');
 }
 if(!tls?.cert||!tls.key)throw Error('Le mode réseau local exige un certificat HTTPS et sa clé.');
 if(!new X509Certificate(tls.cert).checkIP(pc)){
  throw Error('Le certificat HTTPS doit inclure l’adresse IP du PC dans ses SAN.');
 }
 return (request,port)=>
  [pc,samsung].includes(request.socket.remoteAddress)&&request.headers.host===pc+':'+port;
}

module.exports={lanAccess};
