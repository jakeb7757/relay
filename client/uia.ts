/** Complete native SSO UI authentication in a separate browser window. */
export async function ssoUia(client:{getFallbackAuthUrl:(type:string,session:string)=>string},session:string) {
 const popup=window.open(client.getFallbackAuthUrl('m.login.sso',session),'relay-reauth','popup,width=600,height=700');
 if(!popup)throw new Error('Allow the authentication popup, then retry.');
 await new Promise<void>((resolve,reject)=>{
  const timer=setTimeout(()=>finish(new Error('Authentication timed out')),5*60*1000);
  const listener=(event:MessageEvent)=>{if(event.origin===location.origin && event.source===popup && event.data==='authDone')finish();};
  function finish(error?:Error){clearTimeout(timer);window.removeEventListener('message',listener);popup?.close();if(error)reject(error);else resolve();}
  window.addEventListener('message',listener);
 });
}
