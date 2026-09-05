import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import type pg from 'pg';
import type {Config} from './config.js';
import {transaction} from './db.js';
import {ServiceError,synapseApi} from './synapse.js';
export const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
export function seal(secret:string,value:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(secret,'hex'),iv);const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');}
export function unseal(secret:string,value:string){const raw=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',Buffer.from(secret,'hex'),raw.subarray(0,12));cipher.setAuthTag(raw.subarray(12,28));return Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]).toString('utf8');}
export const invitationLock=(db:pg.PoolClient)=>db.query('SELECT pg_advisory_xact_lock(71002)');
export function invitationService(config:Config,pool:pg.Pool,policyPool:pg.Pool=pool) {
 const api=synapseApi(config);
 async function reconcile(db:pg.PoolClient){
  const {rows}=await db.query("SELECT * FROM invitations WHERE state IN ('creating','active','revoking') FOR UPDATE");
  for(const invite of rows){
   const token=unseal(config.secret,invite.token_cipher),path=`/_synapse/admin/v1/registration_tokens/${encodeURIComponent(token)}`;
   let remote:any;
   try{remote=await api(path);}catch(e){if(!(e instanceof ServiceError) || e.status!==404)throw e;}
   if(invite.state==='revoking'){
    if(remote)await api(path,'DELETE');
    await db.query("UPDATE invitations SET state=$2 WHERE id=$1",[invite.id,remote?.completed>0?'redeemed':'revoked']);continue;
   }
   if(remote?.completed>0){await db.query("UPDATE invitations SET state='redeemed' WHERE id=$1",[invite.id]);continue;}
   if(new Date(invite.expires_at).getTime()<=Date.now()){
    if(remote)await api(path,'DELETE');
    await db.query("UPDATE invitations SET state='expired' WHERE id=$1",[invite.id]);continue;
   }
   if(!remote && invite.state==='creating')await api('/_synapse/admin/v1/registration_tokens/new','POST',{token,uses_allowed:1,expiry_time:new Date(invite.expires_at).getTime()});
   if(!remote && invite.state==='active')throw new ServiceError(503,'Invitation state requires operator reconciliation');
   await db.query("UPDATE invitations SET state='active' WHERE id=$1",[invite.id]);
  }
 }
 async function create(actor:{user_id:string;role:string},key:string){
  // Commit the stable token before any external mutation. A retry uses the same row and token.
  const id=await transaction(pool,async db=>{
   await invitationLock(db);await reconcile(db);
   const {rows:[prior]}=await db.query('SELECT id FROM invitations WHERE creator=$1 AND request_key=$2',[actor.user_id,key]);if(prior)return prior.id;
   const {rows:[policy]}=await db.query('SELECT * FROM policy WHERE id=true');
   const {rows:[employee]}=await db.query('SELECT status,role FROM employees WHERE user_id=$1',[actor.user_id]);if(employee?.status!=='active')throw new ServiceError(403,'Employee access revoked');
   if(policy.invitations_paused || (employee.role!=='admin'&&!policy.member_invitations))throw new ServiceError(403,'Invitations are paused or not permitted');
   if(employee.role!=='admin'){
    const {rows:[used]}=await db.query("SELECT count(*)::int n FROM invitations WHERE creator=$1 AND state IN ('creating','active','revoking','redeemed')",[actor.user_id]);
    if(used.n>=3)throw new ServiceError(409,'All three lifetime invitation credits are used or reserved');
   }
   const id=randomUUID(),token=randomBytes(32).toString('base64url');
   await db.query("INSERT INTO invitations(id,creator,token_cipher,token_hash,state,expires_at,request_key) VALUES($1,$2,$3,$4,'creating',now()+interval '7 days',$5)",[id,actor.user_id,seal(config.secret,token),digest(token),key]);
   await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,'invitation.created',id]);return id;
  });
  return transaction(pool,async db=>{await invitationLock(db);await reconcile(db);const {rows:[row]}=await db.query('SELECT * FROM invitations WHERE id=$1',[id]);return {id:row.id,state:row.state,expiresAt:row.expires_at,...(row.state==='active'?{link:`${config.origin}/#invite=${unseal(config.secret,row.token_cipher)}`}:{})};});
 }
 async function revoke(actor:{user_id:string;role:string},id:string){
  await transaction(pool,async db=>{
   await invitationLock(db);await reconcile(db);const {rows:[row]}=await db.query('SELECT * FROM invitations WHERE id=$1',[id]);
   if(!row || (actor.role!=='admin'&&row.creator!==actor.user_id))throw new ServiceError(404,'Invitation not found');
   if(['creating','active'].includes(row.state))await db.query("UPDATE invitations SET state='revoking' WHERE id=$1",[id]);
   await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,'invitation.revoked',id]);
  });
  await transaction(pool,async db=>{await invitationLock(db);await reconcile(db);});return {ok:true};
 }
 async function allowed(token:string){
  const {rows:[row]}=await policyPool.query("SELECT 1 FROM invitations i JOIN employees e ON e.user_id=i.creator CROSS JOIN policy p WHERE i.token_hash=$1 AND i.state='active' AND i.expires_at>now() AND e.status='active' AND NOT p.invitations_paused",[digest(token)]);
  return !!row;
 }
 return {create,revoke,reconcile,allowed};
}
