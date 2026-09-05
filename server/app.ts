import Fastify, {type FastifyRequest} from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {Readable} from 'node:stream';
import {resolve} from 'node:path';
import type pg from 'pg';
import type {Config} from './config.js';
import {invitationService,invitationLock,digest} from './invitations.js';
import {permitted} from './gateway.js';
import {transaction} from './db.js';
import {ServiceError, synapseApi} from './synapse.js';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const textBody = {type:'object', additionalProperties:false,required:['password'],properties:{password:{type:'string',minLength:1,maxLength:1024}}};
export async function buildApp(config: Config, pool: pg.Pool, serveStatic = true, policyPool:pg.Pool=pool) {
  // Deliberately disable automatic request/error logging: Matrix paths and bodies contain secrets.
  const app = Fastify({logger:false,trustProxy:config.trustProxy.length ? config.trustProxy : false,bodyLimit:26_214_400,requestTimeout:90000});
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_req,body,done)=>done(null,body));
  const upstream = synapseApi(config);
  const invitations=invitationService(config,pool,policyPool);
  await app.register(helmet, {contentSecurityPolicy:{directives:{defaultSrc:["'self'"],scriptSrc:["'self'","'wasm-unsafe-eval'"],styleSrc:["'self'"],imgSrc:["'self'",'blob:','data:'],connectSrc:["'self'"],workerSrc:["'self'"],objectSrc:["'none'"],frameAncestors:["'none'"],baseUri:["'none'"],formAction:["'self'"]}},referrerPolicy:{policy:'no-referrer'}});
  await app.register(rateLimit,{max:600,timeWindow:60_000,keyGenerator:req=>req.headers.authorization?.startsWith('Bearer ')?hash(req.headers.authorization):req.ip});
  let activeUploads=0;const uploading=new WeakSet<FastifyRequest>();
  const releaseUpload=(req:FastifyRequest)=>{if(uploading.delete(req))activeUploads--;};
  app.addHook('onResponse',async req=>releaseUpload(req));
  app.addHook('onError',async req=>releaseUpload(req));
  app.addHook('onRequestAbort',async req=>releaseUpload(req));
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control','no-store');
    if(req.method==='POST' && req.url.split('?')[0]==='/_matrix/media/v3/upload'){
      if(activeUploads>=4){reply.header('Retry-After','2');throw new ServiceError(429,'Upload capacity reached; retry shortly');}
      activeUploads++;uploading.add(req);
    }
    if (req.headers.origin && req.headers.origin !== config.origin && !(req.url.startsWith('/_synapse/client/oidc/') && req.headers.origin===config.oidcOrigin)) throw new ServiceError(403,'Origin is not allowed');
    if (req.headers['sec-fetch-site'] === 'cross-site' && !req.url.startsWith('/_synapse/client/oidc/') && !req.url.startsWith('/?loginToken=')) throw new ServiceError(403,'Cross-site requests are not allowed');
  });
  app.setErrorHandler((err, _req, reply) => {
    const code = err instanceof ServiceError ? err.status : (err as {statusCode?:number}).statusCode || 500;
    reply.code(code).send({errcode:code === 401 ? 'M_UNKNOWN_TOKEN' : 'M_RELAY_ERROR',error:code >= 500 ? 'Service unavailable' : err instanceof ServiceError ? err.message : 'Request rejected'});
  });
  async function identity(req: FastifyRequest) {
    const bearer = req.headers.authorization;
    if (!bearer?.startsWith('Bearer ') || bearer.length > 8192) throw new ServiceError(401,'Sign in required');
    const token = bearer.slice(7);
    if (hash(token) === hash(config.adminToken)) throw new ServiceError(403,'Service accounts cannot access Relay');
    const who = await upstream('/_matrix/client/v3/account/whoami','GET',undefined,token);
    if (typeof who.user_id !== 'string' || who.user_id.split(':').slice(1).join(':') !== config.serverName || who.is_guest) throw new ServiceError(403,'Employee account required');
    // Native Synapse provisioned local users become members; tombstones are never reactivated here.
    await pool.query('INSERT INTO employees(user_id) VALUES($1) ON CONFLICT DO NOTHING',[who.user_id]);
    const {rows:[employee]} = await pool.query('SELECT * FROM employees WHERE user_id=$1',[who.user_id]);
    if (employee.status !== 'active') throw new ServiceError(403,'Employee access revoked');
    return {...employee,token,device_id:who.device_id};
  }
  async function administrator(req: FastifyRequest, fresh = false) {
    const user = await identity(req);
    if (user.role !== 'admin') throw new ServiceError(403,'Administrator role required');
    if (fresh) {
      const proof = req.headers['x-relay-reauth'];
      const {rowCount} = await pool.query('SELECT 1 FROM fresh_auth WHERE token_hash=$1 AND user_id=$2 AND expires_at>now()',[hash(typeof proof === 'string' ? proof : ''),user.user_id]);
      if (!rowCount) throw new ServiceError(401,'Fresh authentication required');
    }
    return user;
  }
  app.get('/api/health/live',async()=>({status:'up'}));
  app.get('/api/config',async()=>({serverName:config.serverName,maxFileBytes:26_214_400,registrationEnabled:true,ssoEnabled:!!config.oidcOrigin}));
  app.get('/api/me',async req=>{const u = await identity(req); return {userId:u.user_id,role:u.role,deviceId:u.device_id};});
  app.get('/api/invitations',async req=>{
    const actor=await identity(req);
    return transaction(pool,async db=>{await invitationLock(db);await invitations.reconcile(db);return (await db.query('SELECT id,creator,state,expires_at,created_at FROM invitations WHERE creator=$1 OR $2 ORDER BY created_at DESC LIMIT 200',[actor.user_id,actor.role==='admin'])).rows;});
  });
  app.post('/api/invitations',{schema:{body:{type:'object',additionalProperties:false,required:['requestKey'],properties:{requestKey:{type:'string',format:'uuid'}}}}},async req=>invitations.create(await identity(req),(req.body as {requestKey:string}).requestKey));
  app.delete('/api/invitations/:id',{schema:{params:{type:'object',required:['id'],properties:{id:{type:'string',format:'uuid'}}}}},async req=>invitations.revoke(await identity(req),(req.params as {id:string}).id));
  app.get('/api/admin/policy',async req=>{await administrator(req);return (await pool.query('SELECT invitations_paused,member_invitations FROM policy WHERE id=true')).rows[0];});
  app.put('/api/admin/policy',{schema:{body:{type:'object',additionalProperties:false,required:['invitationsPaused','memberInvitations'],properties:{invitationsPaused:{type:'boolean'},memberInvitations:{type:'boolean'}}}}},async req=>{
    const actor=await administrator(req,true),body=req.body as {invitationsPaused:boolean;memberInvitations:boolean};
    await transaction(pool,async db=>{await invitationLock(db);await db.query('UPDATE policy SET invitations_paused=$1,member_invitations=$2 WHERE id=true',[body.invitationsPaused,body.memberInvitations]);await db.query('INSERT INTO audit(actor,action) VALUES($1,$2)',[actor.user_id,'invitation.policy.changed']);});return {ok:true};
  });
  // Synapse checks the ledger again after UI authentication, including alternate clients.
  app.post('/internal/registration/allowed',async req=>{
    const body=req.body as {secret?:string;token?:string};
    if(!body || typeof body.secret!=='string' || !timingSafeEqual(Buffer.from(digest(body.secret),'hex'),Buffer.from(digest(config.secret),'hex')))throw new ServiceError(403,'Forbidden');
    return {allowed:typeof body.token==='string' && await invitations.allowed(body.token)};
  });
  app.post('/_matrix/client/v3/register',{config:{rateLimit:{max:10,timeWindow:60000}},bodyLimit:16384},async(req,reply)=>{
    // Serialize the public registration transaction with revocation, pause, and offboarding.
    return transaction(pool,async db=>{
      await invitationLock(db);
      const {rows:[policy]}=await db.query('SELECT invitations_paused FROM policy WHERE id=true');
      if(policy.invitations_paused)throw new ServiceError(403,'Organization invitations are paused');
      const body=req.body as Record<string,unknown>;
      if(!body || typeof body!=='object' || Array.isArray(body) || body.kind==='guest')throw new ServiceError(400,'Invalid registration');
      const response=await fetch(config.synapse+'/_matrix/client/v3/register',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':req.ip,'X-Forwarded-Proto':new URL(config.origin).protocol.slice(0,-1)},body:JSON.stringify(body),signal:AbortSignal.timeout(15000),redirect:'error'});
      const result=await response.json();
      if(response.ok)await db.query("INSERT INTO audit(actor,action,target) VALUES('registration','employee.registered',$1)",[result.user_id]);
      return reply.code(response.status).send(result);
    });
  });
  app.post('/api/admin/employees/:userId/recovery',async req=>{
    const actor=await administrator(req,true),target=(req.params as {userId:string}).userId;
    const token=randomBytes(32).toString('base64url');
    await transaction(pool,async db=>{
      const {rows:[user]}=await db.query("SELECT * FROM employees WHERE user_id=$1 AND status='active' FOR UPDATE",[target]);
      if(!user)throw new ServiceError(404,'Active employee not found');
      if(user.auth_provider!=='local')throw new ServiceError(403,'Recover SSO sign-in with the identity provider');
      await db.query('DELETE FROM password_recovery WHERE user_id=$1',[target]);
      await db.query("INSERT INTO password_recovery(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '30 minutes')",[hash(token),target]);
      await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,'password.recovery.issued',target]);
    });return {link:config.origin+'/#recovery='+token};
  });
  app.post('/api/recovery/complete',{config:{rateLimit:{max:5,timeWindow:60000}},schema:{body:{type:'object',additionalProperties:false,required:['token','password'],properties:{token:{type:'string',minLength:40,maxLength:100},password:{type:'string',minLength:12,maxLength:1024}}}}},async req=>{
    const body=req.body as {token:string;password:string};
    const user=await transaction(pool,async db=>{
      const {rows:[row]}=await db.query('UPDATE password_recovery SET consumed_at=now() WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() RETURNING user_id',[hash(body.token)]);
      if(!row)throw new ServiceError(403,'Recovery link is invalid or expired');
      return row.user_id;
    });
    // Consumed before upstream mutation: ambiguous failures require a new administrator-issued link.
    await transaction(pool,async db=>{
      await invitationLock(db);
      const {rows:[employee]}=await db.query("SELECT status,auth_provider,auth_subject FROM employees WHERE user_id=$1 FOR UPDATE",[user]);
      if(employee?.status!=='active' || employee.auth_provider!=='local')throw new ServiceError(403,'Local employee account required');
      await upstream('/_synapse/admin/v1/reset_password/'+encodeURIComponent(user),'POST',{new_password:body.password,logout_devices:true});
      await db.query('DELETE FROM fresh_auth WHERE user_id=$1',[user]);
      await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$1)',[user,'password.recovery.completed']);
    });return {ok:true};
  });
  app.post('/api/admin/reauth/sso',{config:{rateLimit:{max:5,timeWindow:60000}},schema:{body:{type:'object',additionalProperties:false,properties:{session:{type:'string',maxLength:200}}}}},async(req,reply)=>{
    if(!config.oidcOrigin)throw new ServiceError(403,'SSO is not enabled');
    const actor=await administrator(req),session=(req.body as {session?:string}).session;
    const response=await fetch(config.synapse+'/_matrix/client/v1/login/get_token',{method:'POST',headers:{Authorization:'Bearer '+actor.token,'Content-Type':'application/json'},body:JSON.stringify({auth:session?{session}:{}}),signal:AbortSignal.timeout(15000)});
    const data=await response.json();
    if(response.status===401)return reply.code(401).send({session:data.session,flows:data.flows});
    if(!response.ok || !data.login_token)throw new ServiceError(403,'Fresh provider authentication required');
    const login=await upstream('/_matrix/client/v3/login','POST',{type:'m.login.token',token:data.login_token,initial_device_display_name:'Relay administration authentication'},'');
    try{
      if(login.user_id!==actor.user_id)throw new ServiceError(403,'Identity mismatch');
      const proof=randomBytes(32).toString('base64url');
      await pool.query("INSERT INTO fresh_auth(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '5 minutes')",[hash(proof),actor.user_id]);
      await pool.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$1)',[actor.user_id,'admin.sso.reauthenticated']);
      return {proof};
    }finally{await upstream('/_matrix/client/v3/logout','POST',{},login.access_token);}
  });
  // Only native SSO callbacks and UIA fallback pages; no general Synapse proxy.
  for(const path of ['/_matrix/client/v3/login/sso/redirect','/_matrix/client/v3/login/sso/redirect/oidc-workplace','/_matrix/client/v3/auth/m.login.sso/fallback/web','/_synapse/client/oidc/callback','/_synapse/client/oidc/backchannel_logout']) {
    app.route({method:['GET','POST'],url:path,handler:async(req,reply)=>{
      if(!config.oidcOrigin)throw new ServiceError(403,'SSO is not enabled');
      const url=new URL(req.raw.url!,config.origin);
      if(path.includes('/redirect') && url.searchParams.get('redirectUrl')!==config.origin+'/')throw new ServiceError(403,'Invalid SSO return location');
      const headers:Record<string,string>={'x-forwarded-for':req.ip,'x-forwarded-proto':new URL(config.origin).protocol.slice(0,-1)};
      if(req.headers.cookie)headers.cookie=req.headers.cookie;
      if(req.headers['content-type'])headers['content-type']=req.headers['content-type'];
      const response=await fetch(config.synapse+req.raw.url,{method:req.method,headers,body:req.method==='POST'?(typeof req.body==='string'?req.body:JSON.stringify(req.body)):undefined,redirect:'manual',signal:AbortSignal.timeout(15000)});
      const location=response.headers.get('location');
      if(location){const target=new URL(location,config.origin);if(![config.origin,config.oidcOrigin].includes(target.origin))throw new ServiceError(502,'Unexpected SSO destination');reply.header('location',target.href);}
      const cookies=response.headers.getSetCookie();if(cookies.length)reply.header('set-cookie',cookies);
      reply.code(response.status).header('content-type',response.headers.get('content-type')||'text/plain');
      if(response.headers.get('content-type')?.includes('text/html')){
        const nonce=randomBytes(18).toString('base64');
        reply.header('content-security-policy',`default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' ${config.oidcOrigin}`);
        const html=await response.text();return reply.send(html.replace(/<(script|style)(?=[\s>])/g,`<$1 nonce="${nonce}"`));
      }
      return reply.send(response.body?Readable.fromWeb(response.body as never):null);
    }});
  }
  app.get('/api/admin/storage',async req=>{
    await administrator(req);const {rows:[data]}=await pool.query("SELECT max_storage_bytes,(SELECT COALESCE(sum(bytes),0) FROM uploads) reserved_bytes FROM policy WHERE id=true");return data;
  });
  app.put('/api/admin/storage',{schema:{body:{type:'object',additionalProperties:false,required:['maxBytes'],properties:{maxBytes:{type:'integer',minimum:26214400,maximum:10995116277760}}}}},async req=>{
    const actor=await administrator(req,true),max=(req.body as {maxBytes:number}).maxBytes;
    await transaction(pool,async db=>{await db.query('SELECT pg_advisory_xact_lock(71003)');const {rows:[used]}=await db.query('SELECT COALESCE(sum(bytes),0)::text n FROM uploads');if(BigInt(used.n)>BigInt(max))throw new ServiceError(409,'Quota cannot be lower than reserved storage');await db.query('UPDATE policy SET max_storage_bytes=$1 WHERE id=true',[max]);await db.query('INSERT INTO audit(actor,action) VALUES($1,$2)',[actor.user_id,'storage.quota.changed']);});return {ok:true};
  });
  app.post('/api/admin/employees/:userId/reactivate',async req=>{
    const actor=await administrator(req,true),target=(req.params as {userId:string}).userId;
    await transaction(pool,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(71001)');await invitationLock(db);
      const {rows:[employee]}=await db.query('SELECT status,auth_provider,auth_subject FROM employees WHERE user_id=$1 FOR UPDATE',[target]);
      if(employee?.status!=='inactive')throw new ServiceError(409,'Employee must finish offboarding first');
      // A fresh random local password prevents old credentials becoming usable again.
      if(employee.auth_provider==='oidc' && !employee.auth_subject)throw new ServiceError(409,'SSO subject mapping requires operator recovery');
      await upstream('/_synapse/admin/v2/users/'+encodeURIComponent(target),'PUT',employee.auth_provider==='oidc'?{deactivated:false,password:null,external_ids:[{auth_provider:'oidc-workplace',external_id:employee.auth_subject}]}:{deactivated:false,password:randomBytes(48).toString('base64url')});
      await db.query("UPDATE employees SET status='active',role='member' WHERE user_id=$1",[target]);
      await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,'employee.reactivated',target]);
    });return {ok:true};
  });
  app.get('/api/admin/health',async req=>{await administrator(req); await pool.query('SELECT 1'); await upstream('/_matrix/client/versions'); return {database:'up',homeserver:'up'};});
  app.get('/api/admin/employees',async req=>{await administrator(req);return (await pool.query('SELECT user_id,role,status,created_at FROM employees ORDER BY user_id')).rows;});
  app.get('/api/admin/audit',async req=>{await administrator(req);return (await pool.query('SELECT * FROM audit ORDER BY id DESC LIMIT 200')).rows;});
  app.post('/api/admin/reauth',{schema:{body:textBody},config:{rateLimit:{max:5,timeWindow:60000}}},async req=>{
    const u = await administrator(req);
    const {password} = req.body as {password:string};
    const login = await upstream('/_matrix/client/v3/login','POST',{type:'m.login.password',identifier:{type:'m.id.user',user:u.user_id},password,initial_device_display_name:'Relay administration authentication'},'');
    try {
      if(login.user_id !== u.user_id) throw new ServiceError(403,'Identity mismatch');
      const proof = randomBytes(32).toString('base64url');
      await pool.query('INSERT INTO fresh_auth(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'5 minutes\')',[hash(proof),u.user_id]);
      await pool.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$1)',[u.user_id,'admin.reauthenticated']);
      return {proof,expiresIn:300};
    } finally { await upstream('/_matrix/client/v3/logout','POST',{},login.access_token); }
  });
  app.put('/api/admin/employees/:userId/role',{schema:{body:{type:'object',additionalProperties:false,required:['role'],properties:{role:{enum:['admin','member']}}}}},async req=>{
    const actor = await administrator(req,true), target = (req.params as {userId:string}).userId;
    await transaction(pool,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(71001)');
      await invitationLock(db);
      const {rows:[user]} = await db.query('SELECT * FROM employees WHERE user_id=$1 FOR UPDATE',[target]);
      if(!user || user.status !== 'active') throw new ServiceError(404,'Active employee not found');
      const role = (req.body as {role:string}).role;
      if(user.role === 'admin' && role === 'member') {
        const {rows:[count]} = await db.query("SELECT count(*)::int n FROM employees WHERE role='admin' AND status='active'");
        if(count.n <= 1) throw new ServiceError(409,'The last active administrator must remain');
      }
      await db.query('UPDATE employees SET role=$2 WHERE user_id=$1',[target,role]);
      await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,`role.${role}`,target]);
    }); return {ok:true};
  });
  app.post('/api/admin/employees/:userId/offboard',async req=>{
    const actor = await administrator(req,true), target = (req.params as {userId:string}).userId;
    await transaction(pool,async db=>{
      await db.query('SELECT pg_advisory_xact_lock(71001)');
      await invitationLock(db);
      const {rows:[user]} = await db.query('SELECT * FROM employees WHERE user_id=$1 FOR UPDATE',[target]);
      if(!user) throw new ServiceError(404,'Employee not found');
      if(user.role === 'admin' && user.status === 'active') {
        const {rows:[count]} = await db.query("SELECT count(*)::int n FROM employees WHERE role='admin' AND status='active'");
        if(count.n <= 1) throw new ServiceError(409,'The last active administrator must remain');
      }
      await db.query("UPDATE employees SET status='offboarding' WHERE user_id=$1",[target]);
      await db.query("UPDATE invitations SET state='revoking' WHERE creator=$1 AND state IN ('creating','active')",[target]);
      await db.query('DELETE FROM fresh_auth WHERE user_id=$1',[target]);
      await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,'offboarding.started',target]);
    });
    await transaction(pool,async db=>{await invitationLock(db);await invitations.reconcile(db);});
    // Durable deny-first state survives an upstream failure. Retrying completes deactivation.
    await upstream(`/_synapse/admin/v1/deactivate/${encodeURIComponent(target)}`,'POST',{erase:false});
    await transaction(pool,async db=>{
      await db.query("UPDATE employees SET status='inactive' WHERE user_id=$1",[target]);
      await db.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,'offboarding.completed',target]);
    }); return {ok:true};
  });
  await app.register(async gateway=>{
    gateway.removeAllContentTypeParsers();
    gateway.addContentTypeParser('*',{parseAs:'buffer'},(_req,body,done)=>done(null,body));
    gateway.all('/_matrix/*',async (req,reply)=>{
      const route = permitted(req.method,req.raw.url || '');
      if(!route) throw new ServiceError(403,'Matrix route is disabled by organization policy');
      const actor=route.anonymous?undefined:await identity(req);
      if(req.method==='POST' && req.url.split('?')[0]==='/_matrix/client/v3/account/password' && actor?.auth_provider!=='local')throw new ServiceError(403,'Manage SSO credentials with your identity provider');
      let uploadId:string|undefined;
      if(req.method==='POST' && req.url.split('?')[0]==='/_matrix/media/v3/upload'){
        const bytes=(req.body as Buffer)?.byteLength;
        if(!bytes || !actor)throw new ServiceError(400,'Empty upload');
        uploadId=randomUUID();
        await transaction(pool,async db=>{
          await db.query('SELECT pg_advisory_xact_lock(71003)');
          const {rows:[quota]}=await db.query('SELECT max_storage_bytes,(SELECT COALESCE(sum(bytes),0) FROM uploads) used FROM policy WHERE id=true');
          if(BigInt(quota.used)+BigInt(bytes)>BigInt(quota.max_storage_bytes))throw new ServiceError(413,'Organization storage quota exceeded');
          await db.query("INSERT INTO uploads(id,user_id,bytes,state) VALUES($1,$2,$3,'reserved')",[uploadId,actor.user_id,bytes]);
        });
      }
      const headers: Record<string,string> = {'x-forwarded-for':req.ip,'x-forwarded-proto':new URL(config.origin).protocol.slice(0,-1)};
      for(const key of ['authorization','content-type','accept']) if(typeof req.headers[key] === 'string') headers[key] = req.headers[key];
      const response = await fetch(config.synapse + req.raw.url,{method:req.method,headers,body:['GET','HEAD'].includes(req.method) ? undefined : new Uint8Array(req.body as Buffer),
        redirect:'manual',signal:AbortSignal.timeout(75000)});
      if(response.status >= 300 && response.status < 400) throw new ServiceError(502,'Unexpected upstream redirect');
      if(uploadId && response.ok)await pool.query("UPDATE uploads SET state='complete' WHERE id=$1",[uploadId]);
      if(req.method==='DELETE' && req.url.startsWith('/_matrix/client/v3/devices/') && response.ok && actor)await pool.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[actor.user_id,'device.revoked',decodeURIComponent(req.url.split('?')[0].split('/').at(-1)!)]);
      if(req.method==='POST' && req.url.split('?')[0]==='/_matrix/client/v3/login'){
        const data=await response.json();
        await pool.query('INSERT INTO audit(actor,action,target) VALUES($1,$2,$3)',[response.ok?data.user_id:'anonymous',response.ok?'authentication.succeeded':'authentication.failed',response.ok?data.user_id:null]);
        return reply.code(response.status).send(data);
      }
      reply.code(response.status);
      for(const key of ['content-type','retry-after']) {const value=response.headers.get(key); if(value) reply.header(key,value);}
      if(req.url.includes('/media/')) { reply.header('Content-Disposition','attachment'); reply.header('X-Content-Type-Options','nosniff'); }
      return reply.send(response.body ? Readable.fromWeb(response.body as never) : null);
    });
  });
  if(serveStatic) {
    await app.register(staticFiles,{root:resolve('dist/client'),index:'index.html',wildcard:false});
    app.setNotFoundHandler((req,reply)=>req.method==='GET' && req.url==='/' ? reply.sendFile('index.html') : reply.code(404).send({error:'Not found'}));
  }
  return app;
}
