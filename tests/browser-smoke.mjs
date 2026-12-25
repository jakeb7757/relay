import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const cwd=process.cwd();
const server=spawn(process.execPath,[cwd+'/node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4173'],{cwd,stdio:'pipe'});
let browser;
try{
 await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{if(String(d).includes('4173'))resolve();});server.once('error',reject);});
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:960}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/config',route=>route.fulfill({json:{ssoEnabled:false}}));
 await page.goto('http://127.0.0.1:4173');await page.getByRole('heading',{name:'Welcome back.'}).waitFor();
 await page.screenshot({path:'/tmp/relay-workplace-desktop.png'});
 await page.getByLabel('Username or Matrix ID').fill('alice');await page.getByLabel('Password',{exact:true}).fill('fake-password-for-test');
 await page.route('**/_matrix/client/v3/login',route=>route.fulfill({status:403,json:{errcode:'M_FORBIDDEN',error:'Invalid password'}}));
 await page.getByRole('button',{name:'Sign in →'}).click();await page.getByRole('alert').filter({hasText:'Sign-in failed'}).waitFor();assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'');
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/relay-workplace-mobile.png'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const encryption=await page.evaluate(async()=>{
  const {sendFile}=await import('/client/matrix.ts');const uploads=[];let sent;let callArgs=[];
  const fake={getRoom:()=>({currentState:{getStateEvents:()=>({})}}),uploadContent:async(blob,options)=>{uploads.push({bytes:new Uint8Array(await blob.arrayBuffer()),options});return {content_uri:'mxc://local/'+uploads.length};},sendMessage:async(...args)=>{callArgs=args;sent=args.length===3?args[2]:args[1];}};
  const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;const context=canvas.getContext('2d');context.fillStyle='red';context.fillRect(0,0,4,4);const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));const original=new Uint8Array(await image.arrayBuffer());
  await sendFile(fake,'!room:local',new File([image],'private.png',{type:'image/png'}));
  const plainArity=callArgs.length;
  await sendFile(fake,'!room:local',new File([image],'reply.png',{type:'image/png'}),'$root');
  const threadCall={arity:callArgs.length,threadId:callArgs[1]};
  return {uploads:uploads.length,encrypted:uploads.every(u=>u.bytes.some((b,i)=>b!==original[i])),filenameHidden:uploads.every(u=>u.options.includeFilename===false),version:sent.file.v,thumbnailVersion:sent.info.thumbnail_file.v,plainArity,threadCall};
 });assert.deepEqual(encryption,{uploads:4,encrypted:true,filenameHidden:true,version:'v2',thumbnailVersion:'v2',plainArity:2,threadCall:{arity:3,threadId:'$root'}});
 await page.goto('http://127.0.0.1:4173/#invite=test-invitation');await page.getByRole('heading',{name:'Join your workplace.'}).waitFor();assert.ok(!page.url().includes('test-invitation'));
 await page.goto('http://127.0.0.1:4173/#recovery=test-recovery');await page.getByRole('heading',{name:'Recover your sign-in'}).waitFor();assert.ok(!page.url().includes('test-recovery'));
 assert.deepEqual(errors,[]);console.log('Browser smoke passed: desktop/mobile login, rejected sign-in, password clearing, invitation/recovery routing, secret fragments removed, browser attachment/thumbnail encryption, no page errors.');
}finally{await browser?.close();server.kill();}
