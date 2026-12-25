import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type pg from 'pg';
import {buildApp} from '../server/app.js';
import type {Config} from '../server/config.js';

test('actual HTTP management routes reject anonymous, stale, cross-origin, service, and member credentials',async()=>{
 const calls:string[]=[];
 const synapse=createServer((req,res)=>{calls.push(req.url!);res.setHeader('content-type','application/json');if(req.headers.authorization==='Bearer member')res.end(JSON.stringify({user_id:'@employee:relay.test',device_id:'DEVICE'}));else if(req.headers.authorization==='Bearer admin')res.end(JSON.stringify({user_id:'@admin:relay.test',device_id:'ADMIN_DEV'}));else if(req.url==='/_matrix/client/versions')res.end(JSON.stringify({versions:['v1.11']}));else{res.statusCode=401;res.end('{}');}});
 await new Promise<void>(r=>synapse.listen(0,'127.0.0.1',r));
 const port=(synapse.address() as {port:number}).port;
 const config:Config={port:3000,host:'127.0.0.1',origin:'https://relay.test',synapse:`http://127.0.0.1:${port}`,serverName:'relay.test',databaseUrl:'unused',adminToken:'server-only',secret:'a'.repeat(64),trustProxy:[]};
 let status='active';
 const auditRows=[{id:1,actor:'@admin:relay.test',action:'role.admin',target:'@employee:relay.test',created_at:'2026-12-25T00:00:00.000Z'}];
 const pool={query:async(sql:string,params?:unknown[])=>{
  if(sql.startsWith('SELECT * FROM employees'))return {rows:[params?.[0]==='@admin:relay.test'?{user_id:'@admin:relay.test',role:'admin',status:'active'}:{user_id:'@employee:relay.test',role:'member',status}],rowCount:1};
  if(sql.startsWith('SELECT * FROM audit'))return {rows:auditRows,rowCount:auditRows.length};
  return {rows:[],rowCount:0};
 }} as unknown as pg.Pool;
 const app=await buildApp(config,pool,false);
 try{
  for(const path of ['/api/admin/employees','/api/admin/audit','/api/admin/health','/_matrix/client/v3/publicRooms','/_matrix/client/v1/media/download/relay.test/id'])assert.equal((await app.inject({method:'GET',url:path})).statusCode,401,path);
  assert.equal((await app.inject({method:'GET',url:'/api/admin/employees',headers:{authorization:'Bearer stale'}})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url:'/api/admin/employees',headers:{authorization:'Bearer server-only'}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url:'/api/admin/employees',headers:{authorization:'Bearer member'}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url:'/api/admin/health',headers:{authorization:'Bearer member'}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url:'/api/admin/audit',headers:{authorization:'Bearer member'}})).statusCode,403);
  const adminHealth=await app.inject({method:'GET',url:'/api/admin/health',headers:{authorization:'Bearer admin'}});
  assert.equal(adminHealth.statusCode,200);
  assert.deepEqual(adminHealth.json(),{database:'up',homeserver:'up'});
  const adminAudit=await app.inject({method:'GET',url:'/api/admin/audit',headers:{authorization:'Bearer admin'}});
  assert.equal(adminAudit.statusCode,200);
  assert.deepEqual(adminAudit.json(),auditRows);
  assert.equal((await app.inject({method:'GET',url:'/api/me',headers:{authorization:'Bearer member'}})).statusCode,200);
  status='offboarding';assert.equal((await app.inject({method:'GET',url:'/api/me',headers:{authorization:'Bearer member'}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/_matrix/client/v3/login',headers:{origin:'https://evil.test'},payload:{password:'must-not-log'}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url:'/_matrix/client/v3/sync?access_token=secret'})).statusCode,403);
  assert.ok(calls.every(path=>path==='/_matrix/client/v3/account/whoami' || path==='/_matrix/client/versions'));
  const health=await app.inject({method:'GET',url:'/api/health/live'});assert.equal(health.statusCode,200);assert.match(health.headers['content-security-policy'] as string,/object-src 'none'/);assert.equal(health.headers['cache-control'],'no-store');
  assert.equal((await app.inject({method:'POST',url:'/internal/registration/allowed',payload:{secret:'incorrect',token:'x'}})).statusCode,403);
 }finally{await app.close();await new Promise<void>(r=>synapse.close(()=>r()));}
});
