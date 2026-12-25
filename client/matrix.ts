import {ssoUia} from './uia';
import {createClient, IndexedDBStore, MsgType, Method, type MatrixClient, type LoginResponse} from 'matrix-js-sdk';
import {logger, type Logger} from 'matrix-js-sdk/lib/logger';
import {decodeRecoveryKey} from 'matrix-js-sdk/lib/crypto-api/recovery-key';
import {OnlySignedDevicesIsolationMode} from 'matrix-js-sdk/lib/crypto-api';
import type {GeneratedSecretStorageKey} from 'matrix-js-sdk/lib/crypto-api';
import type {RoomMessageEventContent} from 'matrix-js-sdk/lib/@types/events';
import {encryptAttachment, decryptAttachment, type IEncryptedFile} from 'matrix-encrypt-attachment';
const noop = () => {};
const quiet: Logger = {trace:noop,debug:noop,info:noop,warn:noop,error:noop,getChild:()=>quiet};
Object.assign(logger, quiet, {log:noop});
export type Session = Pick<LoginResponse,'user_id'|'device_id'|'access_token'|'refresh_token'>;
const SESSION='relay.matrix.session';
export function savedSession(): Session | null {
  try { const value=JSON.parse(localStorage.getItem(SESSION) || 'null'); return value?.device_id && value?.access_token && value?.user_id ? value : null; } catch { return null; }
}
export function forgetSession() {localStorage.removeItem(SESSION);}
export async function login(user: string, password: string): Promise<Session> {
  const temporary=createClient({baseUrl:location.origin,logger:quiet});
  const data=await temporary.login('m.login.password',{identifier:{type:'m.id.user',user},password,refresh_token:true,initial_device_display_name:'Relay browser'});
  const session={user_id:data.user_id,device_id:data.device_id,access_token:data.access_token,refresh_token:data.refresh_token};
  localStorage.setItem(SESSION,JSON.stringify(session));
  return session;
}
export async function loginWithToken(token:string):Promise<Session>{
 const temporary=createClient({baseUrl:location.origin,logger:quiet});
 const data=await temporary.login('m.login.token',{token,refresh_token:true,initial_device_display_name:'Relay browser'});
 const session={user_id:data.user_id,device_id:data.device_id,access_token:data.access_token,refresh_token:data.refresh_token};
 localStorage.setItem(SESSION,JSON.stringify(session));return session;
}
export async function acquireDevice(user: string): Promise<() => void> {
  if(!navigator.locks || !globalThis.BroadcastChannel) throw new Error('This browser needs Web Locks and BroadcastChannel. Use a current browser over HTTPS.');
  return new Promise((resolve,reject)=>{
    void navigator.locks.request(`relay.crypto.${user}`,{ifAvailable:true},async lock=>{
      if(!lock) {reject(new Error('Relay is open in another tab. Close that tab, then retry here.'));return;}
      const channel=new BroadcastChannel('relay.device');
      channel.postMessage({type:'active'}); // Never transmit credentials or decrypted content.
      await new Promise<void>(release=>resolve(()=>{channel.postMessage({type:'released'});channel.close();release();}));
    }).catch(reject);
  });
}
let secretKey: Uint8Array<ArrayBuffer> | undefined;
let clearTimer: ReturnType<typeof setTimeout> | undefined;
export function clearRecoveryKey() {secretKey?.fill(0);secretKey=undefined;clearTimeout(clearTimer);}
export function useRecoveryKey(encoded: string) {
  clearRecoveryKey(); secretKey=decodeRecoveryKey(encoded);
  clearTimer=setTimeout(clearRecoveryKey,5*60*1000);
}
export async function connect(session: Session): Promise<MatrixClient> {
  const store=new IndexedDBStore({indexedDB:window.indexedDB,localStorage:window.localStorage,dbName:`relay.timeline.${session.user_id}.${session.device_id}`});
  await store.startup();
  const client=createClient({baseUrl:location.origin,accessToken:session.access_token,userId:session.user_id,deviceId:session.device_id,
    refreshToken:session.refresh_token,store,logger:quiet,
    tokenRefreshFunction:async refreshToken=>{
      const response=await fetch('/_matrix/client/v3/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:refreshToken})});
      if(!response.ok) throw new Error('Sign in again to renew your session');
      const data=await response.json();
      session.access_token=data.access_token;session.refresh_token=data.refresh_token;
      localStorage.setItem(SESSION,JSON.stringify(session));
      return {accessToken:data.access_token,refreshToken:data.refresh_token};
    },
    cryptoCallbacks:{getSecretStorageKey:async({keys})=>{
      const keyId=await client.secretStorage.getDefaultKeyId();
      if(!secretKey || !keyId || !keys[keyId]) return null;
      if(!await client.secretStorage.checkKey(secretKey,keys[keyId])) throw new Error('Recovery key does not match this account');
      return [keyId,secretKey];
    },cacheSecretStorageKey:(_id,_info,key)=>{secretKey=key;}},
  });
  try { await client.initRustCrypto({cryptoDatabasePrefix:`relay.crypto.${session.user_id}.${session.device_id}`}); }
  catch {client.stopClient();throw new Error('Encryption storage could not open. Keep your browser data and recover this device; do not reset your identity.');}
  client.getCrypto()!.setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());
  return client;
}
export async function encryptionReady(client: MatrixClient) {
  const crypto=client.getCrypto()!;
  return await crypto.isCrossSigningReady() && await crypto.isSecretStorageReady() && !!await crypto.getActiveSessionBackupVersion();
}
export async function setupRecovery(client: MatrixClient, key: GeneratedSecretStorageKey, password: string) {
  const crypto=client.getCrypto()!;
  if(await client.secretStorage.getDefaultKeyId()) throw new Error('Recovery already exists. Restore it instead of resetting.');
  const published=await client.http.authedRequest<{master_keys?:Record<string,unknown>}>(Method.Post,'/keys/query',undefined,{device_keys:{[client.getUserId()!]:[]}});
  if(published.master_keys?.[client.getUserId()!] && !await crypto.getCrossSigningKeyId())throw new Error('An encryption identity already exists. Recover its keys or verify this device before continuing.');
  await crypto.bootstrapCrossSigning({authUploadDeviceSigningKeys:async makeRequest=>{
    try {await makeRequest({});} catch(error) {
      const challenge=error as {data?:{session?:string;flows?:{stages:string[]}[]}};
      if(!challenge.data?.session) throw error;
      if(challenge.data.flows?.some(f=>f.stages.includes('m.login.sso')) && !password){await ssoUia(client,challenge.data.session);await makeRequest({session:challenge.data.session});return;}
      await makeRequest({type:'m.login.password',identifier:{type:'m.id.user',user:client.getUserId()!},password,session:challenge.data.session});
    }
  }});
  await crypto.bootstrapSecretStorage({createSecretStorageKey:async()=>key,setupNewKeyBackup:true});
  await crypto.checkKeyBackupAndEnable();
  if(!await encryptionReady(client)) throw new Error('Recovery setup is incomplete. Keep the saved key and retry recovery.');
  clearRecoveryKey();
}
export async function restoreRecovery(client: MatrixClient, encoded: string) {
  useRecoveryKey(encoded);
  try {
    const crypto=client.getCrypto()!;
    for(const name of ['m.cross_signing.master','m.cross_signing.self_signing','m.cross_signing.user_signing'])if(!await client.secretStorage.get(name))throw new Error('Missing cross-signing recovery material; verify an existing device.');
    await crypto.bootstrapCrossSigning({});
    await crypto.loadSessionBackupPrivateKeyFromSecretStorage();
    await crypto.checkKeyBackupAndEnable();
    await crypto.restoreKeyBackup();
    if(!await encryptionReady(client)) throw new Error('Recovery is incomplete; verify this device from an existing device.');
  } finally {clearRecoveryKey();}
}
const rasterTypes=new Set(['image/png','image/jpeg','image/webp','image/gif']);
async function uploadEncrypted(client:MatrixClient,data:ArrayBuffer){
 const encrypted=await encryptAttachment(data);
 const upload=await client.uploadContent(new Blob([encrypted.data],{type:'application/octet-stream'}),{includeFilename:false,type:'application/octet-stream'});
 return {...encrypted.info,v:'v2',hashes:{sha256:encrypted.info.hashes!.sha256!},url:upload.content_uri};
}
export async function sendFile(client: MatrixClient, roomId: string, file: File, threadId?: string) {
 if(file.size>26_214_400)throw new Error('Files must be 25 MiB or smaller');
 if(!client.getRoom(roomId)?.currentState.getStateEvents('m.room.encryption',''))throw new Error('Encrypted conversation required');
 const post=(content: RoomMessageEventContent)=>threadId?client.sendMessage(roomId,threadId,content):client.sendMessage(roomId,content);
 const original=await uploadEncrypted(client,await file.arrayBuffer());
 if(rasterTypes.has(file.type)){
  const bitmap=await createImageBitmap(file);
  try{
   if(bitmap.width*bitmap.height>16_000_000)throw new Error('Image dimensions exceed preview limit');
   const scale=Math.min(1,480/Math.max(bitmap.width,bitmap.height));
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const thumbnail=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Thumbnail failed')),'image/png'));
   const thumbnailFile=await uploadEncrypted(client,await thumbnail.arrayBuffer());
   await post({msgtype:MsgType.Image,body:file.name,file:original,info:{size:file.size,mimetype:file.type,w:bitmap.width,h:bitmap.height,thumbnail_file:thumbnailFile,thumbnail_info:{w:canvas.width,h:canvas.height,mimetype:'image/png',size:thumbnail.size}}});
  }finally{bitmap.close();}
 }else await post({msgtype:MsgType.File,body:file.name,file:original,info:{size:file.size,mimetype:file.type || 'application/octet-stream'}});
}
async function fetchAttachment(client: MatrixClient, file: IEncryptedFile & {url:string}) {
  const url=client.mxcUrlToHttp(file.url,undefined,undefined,undefined,false,false,true);
  if(!url || new URL(url).origin!==location.origin) throw new Error('Invalid attachment location');
  const response=await fetch(url,{headers:{Authorization:`Bearer ${client.getAccessToken()}`},redirect:'error'});
  if(!response.ok) throw new Error('Attachment unavailable');
  const reader=response.body?.getReader();if(!reader) throw new Error('Attachment unavailable');
  const chunks:Uint8Array<ArrayBuffer>[]=[];let size=0;
  for(;;) {const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>26_214_400){await reader.cancel();throw new Error('Attachment exceeds the file limit');}chunks.push(new Uint8Array(value));}
  const data=await new Blob(chunks).arrayBuffer();
  return decryptAttachment(data,file);
}
export async function downloadFile(client:MatrixClient,file:IEncryptedFile & {url:string},name:string){
  const plain=await fetchAttachment(client,file);
  const blob=URL.createObjectURL(new Blob([plain],{type:'application/octet-stream'}));
  const anchor=document.createElement('a');anchor.href=blob;anchor.download=name.replace(/[\\/\x00-\x1f]/g,'_');anchor.click();setTimeout(()=>URL.revokeObjectURL(blob),1000);
}

export async function imagePreview(client:MatrixClient,file:IEncryptedFile & {url:string}){
 const plain=await fetchAttachment(client,file);
 const bitmap=await createImageBitmap(new Blob([plain],{type:'image/png'}));
 try{
  if(bitmap.width*bitmap.height>16_000_000)throw new Error('Image exceeds preview limits');
  const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d')!.drawImage(bitmap,0,0);
  const safe=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Preview failed')),'image/png'));
  return URL.createObjectURL(safe);
 }finally{bitmap.close();}
}
