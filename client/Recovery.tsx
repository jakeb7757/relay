import {beginVerification} from './verification';
import {useEffect,useState} from 'react';
import type {MatrixClient} from 'matrix-js-sdk';
import type {GeneratedSecretStorageKey, VerificationRequest, ShowSasCallbacks, Verifier} from 'matrix-js-sdk/lib/crypto-api';
import {VerificationRequestEvent, VerificationPhase, VerifierEvent} from 'matrix-js-sdk/lib/crypto-api';
import {setupRecovery,restoreRecovery,encryptionReady} from './matrix';
import {ModalDialog} from './ModalDialog';
import {CopyButton} from './CopyButton';
export function Recovery({client,done}:{client:MatrixClient;done:()=>void}) {
 const [existing,setExisting]=useState<boolean>(),[key,setKey]=useState<GeneratedSecretStorageKey>(),[confirmation,setConfirmation]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[sso,setSso]=useState(false);
 useEffect(()=>{void fetch('/api/config').then(r=>r.json()).then(c=>setSso(c.ssoEnabled)).catch(()=>{});void client.secretStorage.getDefaultKeyId().then(id=>setExisting(!!id)).catch(()=>setError('Cannot inspect recovery settings. Reconnect and try again.'));},[client]);
 async function run(action:()=>Promise<void>) {setBusy(true);setError('');try{await action();}catch{setError('Recovery did not complete. Check your key or password and connection. Existing encryption keys have not been reset.');}finally{setBusy(false);setPassword('');}}
 return <section className="gate" aria-label="Encryption recovery"><div className="brand">relay<span className="brand-dot">.</span></div><h1>{existing?'Recover this device':'Protect your conversations'}</h1><p>Save a recovery key somewhere private. It restores your encrypted history if you lose your devices. Your password restores sign-in; it cannot recover messages.</p><p>Losing every verified device and your recovery key can make history unrecoverable.</p>
 {existing===false && !key && <button className="primary-button" disabled={busy} onClick={()=>void run(async()=>setKey(await client.getCrypto()!.createRecoveryKeyFromPassphrase()))}>Create recovery key</button>}
 {key && <><label className="modal-label">Save this key outside this browser</label><div className="copy-row copy-row-key"><output className="recovery-key">{key.encodedPrivateKey}</output><CopyButton value={key.encodedPrivateKey || ''} label="Copy recovery key"/></div><label className="modal-label" htmlFor="confirm-key">Re-enter the key you saved</label><input id="confirm-key" className="modal-input" autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/><label className="modal-label" htmlFor="recovery-password">Your account password (leave empty to authenticate with SSO)</label><input id="recovery-password" className="modal-input" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/><button className="primary-button" disabled={busy || (!password && !sso) || confirmation.replace(/\s/g,'')!==key.encodedPrivateKey?.replace(/\s/g,'')} onClick={()=>void run(async()=>{await setupRecovery(client,key,password);setKey(undefined);setConfirmation('');done();})}>Confirm and create encrypted backup</button></>}
 {existing && <><label className="modal-label" htmlFor="restore-key">Recovery key</label><input id="restore-key" className="modal-input" autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/><button className="primary-button" disabled={busy || !confirmation} onClick={()=>void run(async()=>{await restoreRecovery(client,confirmation);setConfirmation('');done();})}>Recover history</button><p>Or approve this device from an existing verified device.</p><button disabled={busy} onClick={()=>void run(async()=>{await beginVerification(client.getCrypto()!.requestOwnUserVerification());})}>Request device verification</button><button disabled={busy} onClick={()=>void run(async()=>{await client.getCrypto()!.checkKeyBackupAndEnable();if(await encryptionReady(client))done();else setError('Verification or encrypted backup setup is still incomplete.');})}>Check verification</button></>}
 {busy && <p role="status">Securing your device…</p>}<p role="alert">{error}</p></section>;
}
export function Verification({request,onClose}:{request:VerificationRequest;onClose:()=>void}) {
 const [,refresh]=useState(0),[sas,setSas]=useState<ShowSasCallbacks|null>(null),[error,setError]=useState('');
 useEffect(()=>{let attached:Verifier|undefined;
  const change=()=>{refresh(x=>x+1);if(request.verifier && attached!==request.verifier){attached=request.verifier;attached.on(VerifierEvent.ShowSas,setSas);setSas(attached.getShowSasCallbacks());void attached.verify().catch(()=>setError('Verification failed or was cancelled.'));}};
  request.on(VerificationRequestEvent.Change,change);change();return()=>{request.off(VerificationRequestEvent.Change,change);attached?.off(VerifierEvent.ShowSas,setSas);};
 },[request]);
 const act=async(fn:()=>Promise<unknown>)=>{try{await fn();}catch{setError('Verification failed. Retry from both devices.');}};
 return <ModalDialog title="Verify device" lightDismiss={false} onClose={()=>{if(request.pending)void request.cancel();onClose();}}><p>{request.otherUserId} · {request.otherDeviceId}</p><p>Compare these emoji or numbers on both devices before confirming.</p>
 {request.phase===VerificationPhase.Requested && !request.initiatedByMe && <button onClick={()=>void act(()=>request.accept())}>Accept request</button>}
 {request.phase===VerificationPhase.Ready && <button onClick={()=>void act(async()=>{const verifier=await request.startVerification('m.sas.v1');verifier.on(VerifierEvent.ShowSas,setSas);await verifier.verify();})}>Compare emoji</button>}
 {sas && <><p className="sas">{sas.sas.emoji?.map(([emoji,label])=><span key={label}>{emoji}<small>{label}</small></span>) || sas.sas.decimal?.join(' · ')}</p><button onClick={()=>void act(()=>sas.confirm())}>They match</button><button onClick={()=>sas.mismatch()}>They do not match</button></>}
 {request.phase===VerificationPhase.Done && <p role="status">Device verified.</p>}<p role="alert">{error}</p></ModalDialog>;
}
