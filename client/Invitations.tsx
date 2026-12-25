import {useEffect,useRef,useState} from 'react';
import type {MatrixClient} from 'matrix-js-sdk';
import type {Session} from './matrix';
import {ModalDialog} from './ModalDialog';
import {CopyButton} from './CopyButton';
import {invitationCreditSummary,type InvitationRow} from './admin-helpers';
export const initialFragment=new URLSearchParams(location.hash.slice(1));
export const ssoLoginToken=new URLSearchParams(location.search).get('loginToken');
if(location.hash || ssoLoginToken)history.replaceState(null,'',location.pathname);
export function Signup({done}:{done:(session:Session)=>void}) {
 const [user,setUser]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function submit(){setBusy(true);setError('');try{
  const token=initialFragment.get('invite');if(!token)throw new Error();
  const body={username:user,password,refresh_token:true,initial_device_display_name:'Relay browser'};
  async function request(auth?:unknown){const response=await fetch('/_matrix/client/v3/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,...(auth?{auth}:{})})});return {status:response.status,data:await response.json()};}
  let result=await request();
  if(result.status===401)result=await request({type:'m.login.registration_token',token,session:result.data.session});
  if(result.status===401 && result.data.flows?.some((flow:{stages:string[]})=>flow.stages.includes('m.login.dummy')))result=await request({type:'m.login.dummy',session:result.data.session});
  if(result.status!==200 || !result.data.access_token)throw new Error();
  const session:Session={user_id:result.data.user_id,device_id:result.data.device_id,access_token:result.data.access_token,refresh_token:result.data.refresh_token};
  localStorage.setItem('relay.matrix.session',JSON.stringify(session));initialFragment.delete('invite');done(session);
 }catch{setError('Registration could not complete. The invitation may be expired, paused, revoked, or already used. Contact your administrator if sign-in works but this link does not.');}finally{setBusy(false);setPassword('');}}
 return <main className="gate"><div className="brand">relay<span className="brand-dot">.</span></div><h1>Join your workplace.</h1><p>Your invitation is single-use and expires after seven days. You will set up message recovery after signing in.</p><form onSubmit={e=>{e.preventDefault();void submit();}}><label className="modal-label" htmlFor="signup-name">Choose a username</label><input id="signup-name" className="modal-input" autoComplete="username" value={user} onChange={e=>setUser(e.target.value)} required pattern="[a-z0-9._=-]+"/><label className="modal-label" htmlFor="signup-password">Choose a password (at least 12 characters)</label><input id="signup-password" className="modal-input" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={e=>setPassword(e.target.value)}/><button className="primary-button" disabled={busy}>Create employee account</button><p role="alert">{error}</p></form><a href="/">Return to sign in</a></main>;
}
export function Invitations({client,role='member',close}:{client:MatrixClient;role?:string;close:()=>void}){
 const [rows,setRows]=useState<InvitationRow[]>([]),[stateFilter,setStateFilter]=useState<'all'|'active'|'redeemed'|'closed'>('all'),[link,setLink]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),key=useRef(crypto.randomUUID());
 async function api(path='',method='GET',body?:unknown){const response=await fetch('/api/invitations'+path,{method,headers:{Authorization:`Bearer ${client.getAccessToken()}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(!response.ok)throw new Error();return response.json();}
 async function load(){setRows(await api());}
 useEffect(()=>{void load().catch(()=>setError('Invitations are unavailable.'));},[]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();await load();}catch{setError('Invitation request failed. Check organization policy and available credits. Retrying creation uses the same request.');}finally{setBusy(false);}}
 const credits=invitationCreditSummary(rows,client.getUserId()||'',role);
 const isAdmin=role==='admin';
 const filtered=rows.filter(row=>{
  if(stateFilter==='active')return ['creating','active','revoking'].includes(row.state);
  if(stateFilter==='redeemed')return row.state==='redeemed';
  if(stateFilter==='closed')return ['revoked','expired'].includes(row.state);
  return true;
 });
 const badgeClass=(state:string)=>{
  if(state==='active'||state==='creating')return 'state-active';
  if(state==='redeemed')return 'state-redeemed';
  if(state==='revoking')return 'state-warn';
  if(state==='expired')return 'state-expired';
  return 'state-revoked';
 };
 return <ModalDialog title="Invite an employee" onClose={close}><p>Share links privately. When member invitations are enabled, each member has three lifetime credits. Outstanding invitations reserve credits.</p><div className="credit-banner" role="status">{isAdmin?<><strong>Administrator · unlimited invitations</strong><span>{credits.activeOrgCount} active organization {credits.activeOrgCount===1?'invitation':'invitations'}</span></>:<><strong>{credits.remaining} of {credits.limit} lifetime credits remaining</strong><span>{credits.reserved} reserved · {credits.redeemed} redeemed</span></>}</div><button className="primary-button" disabled={busy || credits.remaining===0} onClick={()=>void run(async()=>{const result=await api('','POST',{requestKey:key.current});setLink(result.link||'');key.current=crypto.randomUUID();})}>Create seven-day invitation</button>{link && <><label className="modal-label" htmlFor="invitation-link">Private invitation link</label><div className="copy-row"><input id="invitation-link" className="modal-input" readOnly value={link}/><CopyButton value={link} label="Copy invitation link"/></div></>}<div className="filter-row"><select aria-label="Filter invitations by state" value={stateFilter} onChange={e=>setStateFilter(e.target.value as 'all'|'active'|'redeemed'|'closed')}><option value="all">All invitations ({rows.length})</option><option value="active">Active / pending</option><option value="redeemed">Redeemed</option><option value="closed">Revoked / expired</option></select></div>{filtered.length===0?<p className="empty-inline">No invitations match the current filter.</p>:filtered.map(row=><div className="device" key={row.id}><div className="invite-row-head"><span className={`state-badge ${badgeClass(row.state)}`}>{row.state}</span><small>Expires {new Date(row.expires_at).toLocaleString()}</small></div>{isAdmin && <small className="invite-creator">Created by {row.creator}</small>}<button disabled={busy || !['creating','active'].includes(row.state)} onClick={()=>void run(async()=>{await api('/'+row.id,'DELETE');setLink('');})}>Revoke</button></div>)}<p role="alert">{error}</p></ModalDialog>;
}
export function PasswordRecovery(){
 const [password,setPassword]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 return <main className="gate"><h1>Recover your sign-in</h1><p>This resets your password and signs out your devices. It does not reset or reveal your encryption keys. You need a recovery key or verified device to decrypt existing history.</p><form onSubmit={e=>{e.preventDefault();setBusy(true);void fetch('/api/recovery/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:initialFragment.get('recovery'),password})}).then(r=>{setMessage(r.ok?'Password changed. Return to sign in with your recovery key ready.':'Recovery failed. Ask your administrator for a new link.');if(r.ok)initialFragment.delete('recovery');}).catch(()=>setMessage('Connection failed. Ask your administrator to check recovery status.')).finally(()=>{setBusy(false);setPassword('');});}}><label className="modal-label" htmlFor="reset-password">New password</label><input id="reset-password" className="modal-input" type="password" minLength={12} value={password} autoComplete="new-password" onChange={e=>setPassword(e.target.value)} required/><button className="primary-button" disabled={busy}>Reset password</button></form><p role="status">{message}</p><a href="/">Return to sign in</a></main>;
}
