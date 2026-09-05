import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {database,migration} from '../server/db.js';
import {invitationService} from '../server/invitations.js';
import type {Config} from '../server/config.js';

// CI supplies an isolated disposable PostgreSQL database. Never point this at employee data.
test('PostgreSQL serializes invitation credit reservations and reuses tokens after ambiguous remote creation',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 const pool=database(process.env.TEST_DATABASE_URL!);
 const remote=new Map<string,{token:string;uses_allowed:number;completed:number;expiry_time:number}>();let ambiguous=false;
 const upstream=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;res.setHeader('content-type','application/json');
  if(req.url==='/_synapse/admin/v1/registration_tokens/new'){
   const value=JSON.parse(body);if(remote.has(value.token)){res.statusCode=400;res.end('{}');return;}
   remote.set(value.token,{...value,completed:0});if(ambiguous){ambiguous=false;res.statusCode=503;res.end('{}');return;}res.end(JSON.stringify(value));return;
  }
  const token=decodeURIComponent(req.url!.split('/').at(-1)!);
  if(!remote.has(token)){res.statusCode=404;res.end('{}');return;}
  if(req.method==='DELETE'){remote.delete(token);res.end('{}');return;}res.end(JSON.stringify(remote.get(token)));
 });
 await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));
 const port=(upstream.address() as {port:number}).port;
 const config:Config={port:3000,host:'127.0.0.1',origin:'https://relay.test',synapse:`http://127.0.0.1:${port}`,serverName:'relay.test',databaseUrl:process.env.TEST_DATABASE_URL!,adminToken:'test-only',secret:'ab'.repeat(32),trustProxy:[]};
 const actor={user_id:'@test_'+randomUUID()+':relay.test',role:'member'};
 try{
  await pool.query(migration);
  await pool.query('INSERT INTO employees(user_id) VALUES($1)',[actor.user_id]);
  await pool.query('UPDATE policy SET invitations_paused=false,member_invitations=true WHERE id=true');
  const service=invitationService(config,pool);
  const results=await Promise.allSettled(Array.from({length:8},()=>service.create(actor,randomUUID())));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,3);assert.equal(remote.size,3);
  const {rows}=await pool.query('SELECT id FROM invitations WHERE creator=$1',[actor.user_id]);
  await service.revoke(actor,rows[0].id);assert.equal(remote.size,2);
  const requestKey=randomUUID();ambiguous=true;
  await assert.rejects(service.create(actor,requestKey));assert.equal(remote.size,3);
  const recovered=await service.create(actor,requestKey);assert.equal(recovered.state,'active');assert.equal(remote.size,3);
  const repeated=await service.create(actor,requestKey);assert.equal(recovered.id,repeated.id);assert.equal(remote.size,3);
  await pool.query('UPDATE policy SET invitations_paused=true WHERE id=true');
  await assert.rejects(service.create(actor,randomUUID()));
 }finally{
  await pool.query('DELETE FROM invitations WHERE creator=$1',[actor.user_id]);await pool.query('DELETE FROM employees WHERE user_id=$1',[actor.user_id]);await pool.end();await new Promise<void>(resolve=>upstream.close(()=>resolve()));
 }
});
