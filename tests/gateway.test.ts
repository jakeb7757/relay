import test from 'node:test';
import assert from 'node:assert/strict';
import {permitted} from '../server/gateway.js';
import {configFromEnv} from '../server/config.js';
import {LocalIndex} from '../client/search-core.js';
import {seal,unseal} from '../server/invitations.js';
import {encryptAttachment,decryptAttachment} from 'matrix-encrypt-attachment';

test('gateway denies administrative, federation, guest, search, URL-preview, and token-leaking routes',()=>{
 for(const path of ['/_synapse/admin/v1/users','/_matrix/federation/v1/version','/_matrix/client/v3/register','/_matrix/client/v3/search','/_matrix/media/v3/download/server/id','/_matrix/media/v3/preview_url?url=https://example.com','/_matrix/client/v3/sync?access_token=secret','/_matrix/client/v3/publicRooms?server_name=remote','/_matrix/client/v3/rooms/%252e%252e/state/a','/_matrix/client/v3/rooms/a%2fb/state/a','/_matrix/client/v3/rooms/../state/a'])
  for(const method of ['GET','POST','PUT','DELETE'])assert.equal(permitted(method,path),null,`${method} ${path}`);
});
test('gateway permits necessary SDK endpoints with authentication',()=>{
 for(const [method,path] of [['GET','/_matrix/client/v3/sync?timeout=30000'],['POST','/_matrix/client/v3/user/@a:local/filter'],['GET','/_matrix/client/v1/rooms/!r:local/relations/$event/m.thread'],['POST','/_matrix/client/v3/keys/query'],['PUT','/_matrix/client/v3/room_keys/keys'],['GET','/_matrix/client/v3/rooms/!r:local/state/m.room.encryption/'],['PUT','/_matrix/client/v3/sendToDevice/m.key.verification.request/1'],['POST','/_matrix/media/v3/upload'],['GET','/_matrix/client/v1/media/download/local/id']])assert.deepEqual(permitted(method,path),{anonymous:false});
 assert.deepEqual(permitted('POST','/_matrix/client/v3/login'),{anonymous:true});
 assert.equal(permitted('DELETE','/_matrix/client/v3/login'),null);
});
test('configuration rejects remote HTTP and missing encryption secrets',()=>{
 const env={RELAY_ORIGIN:'https://relay.test',SYNAPSE_URL:'http://synapse:8008',MATRIX_SERVER_NAME:'relay.test',DATABASE_URL:'postgres://test',SYNAPSE_ADMIN_TOKEN:'secret',RELAY_SECRET:'a'.repeat(64)};
 assert.equal(configFromEnv(env).host,'127.0.0.1');
 assert.throws(()=>configFromEnv({...env,RELAY_ORIGIN:'http://relay.test'}));
 assert.throws(()=>configFromEnv({...env,RELAY_SECRET:'weak'}));
});
test('local search isolates rooms, deduplicates IDs, and forgets revoked or redacted history',()=>{
 const index=new LocalIndex();index.replace('a',[{id:'1',room:'a',body:'Private plan',timestamp:1},{id:'1',room:'a',body:'Private plan',timestamp:1}]);index.replace('b',[{id:'2',room:'b',body:'Private other',timestamp:2}]);
 assert.deepEqual(index.search('a','PRIVATE').map(e=>e.id),['1']);index.replace('a',[]);assert.deepEqual(index.search('a','private'),[]);index.clear();assert.deepEqual(index.search('b','private'),[]);
});
test('invitation ledger encryption detects tampering and wrong keys',()=>{
 const secret='ab'.repeat(32),token='private-invitation';const encrypted=seal(secret,token);assert.ok(!encrypted.includes(token));assert.equal(unseal(secret,encrypted),token);assert.throws(()=>unseal('cd'.repeat(32),encrypted));
 const changed=Buffer.from(encrypted,'base64');changed[changed.length-1]^=1;assert.throws(()=>unseal(secret,changed.toString('base64')));
});
test('Matrix attachment round trip stores ciphertext and rejects corrupted media',async()=>{
 const plain=new TextEncoder().encode('Confidential attachment contents 912378').buffer;
 const result=await encryptAttachment(plain);assert.notDeepEqual(new Uint8Array(result.data),new Uint8Array(plain));assert.equal(result.info.v,'v2');assert.deepEqual(new Uint8Array(await decryptAttachment(result.data,result.info)),new Uint8Array(plain));
 const corrupted=Buffer.from(result.data);corrupted[0]^=1;await assert.rejects(decryptAttachment(new Uint8Array(corrupted).buffer,result.info));
});
