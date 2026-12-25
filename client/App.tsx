import {ssoUia} from './uia';
import {beginVerification} from './verification';
import {useEffect,useMemo,useRef,useState,type ClipboardEvent,type DragEvent,type FormEvent,type KeyboardEvent} from 'react';
import {
  ClientEvent,Method,RoomEvent,RoomMemberEvent,MatrixEventEvent,EventType,MsgType,
  Visibility,Preset,JoinRule,HistoryVisibility,RelationType,NotificationCountType,KnownMembership,
  type MatrixClient,type MatrixEvent,type Room,
} from 'matrix-js-sdk';
import {CryptoEvent} from 'matrix-js-sdk/lib/crypto-api/CryptoEvent';
import type {VerificationRequest} from 'matrix-js-sdk/lib/crypto-api';
import {
  acquireDevice,connect,login,loginWithToken,savedSession,forgetSession,clearRecoveryKey,
  encryptionReady,sendFile,downloadFile,imagePreview,type Session,
} from './matrix';
import {Recovery,Verification} from './Recovery';
import {Invitations,Signup,PasswordRecovery,initialFragment,ssoLoginToken} from './Invitations';
import {Admin} from './Admin';
import {ModalDialog} from './ModalDialog';
import {
  avatarColor,classifyRoom,displayNameForUser,getUserPowerLevel,highlightMatch,
  localpart,parseMentionQuery,renderSegments,userCan,type RoomCategory,
} from './room-helpers';
import type {SearchEntry,SearchStats} from './search-core';

const QUICK_EMOJIS = ['👍','❤️','😂','🎉','👀','🙏','✅','🚀','🤔','🔥','👏','😮'];

export function App() {
  const [session,setSession]=useState<Session|null>(savedSession),
        [client,setClient]=useState<MatrixClient>(),
        [ready,setReady]=useState(false),
        [error,setError]=useState(''),
        [sync,setSync]=useState('Connecting…'),
        [verification,setVerification]=useState<VerificationRequest>(),
        [retry,setRetry]=useState(0);

  useEffect(()=>{const incoming=(event:Event)=>setVerification((event as CustomEvent<VerificationRequest>).detail);window.addEventListener('relay-verification',incoming);return()=>window.removeEventListener('relay-verification',incoming);},[]);
  useEffect(()=>{const changed=()=>{const params=new URLSearchParams(location.hash.slice(1));for(const key of [...initialFragment.keys()])initialFragment.delete(key);params.forEach((value,key)=>initialFragment.set(key,value));history.replaceState(null,'',location.pathname);setRetry(x=>x+1);};window.addEventListener('hashchange',changed);return()=>window.removeEventListener('hashchange',changed);},[]);
  useEffect(()=>{if(ssoLoginToken && !savedSession())void loginWithToken(ssoLoginToken).then(setSession).catch(()=>setError('SSO sign-in failed. Try signing in again.'));},[]);

  useEffect(()=>{
    if(!session)return;
    let disposed=false,current:MatrixClient|undefined,release:(()=>void)|undefined;
    void (async()=>{
      release=await acquireDevice(session.user_id);
      if(disposed){release();return;}
      current=await connect(session);
      if(disposed){current.stopClient();release();return;}
      current.on(ClientEvent.Sync,state=>{setSync(state==='PREPARED'||state==='SYNCING'?'Connected':state==='ERROR'?'Reconnecting…':state);if(state==='PREPARED')void current!.getCrypto()!.checkKeyBackupAndEnable().then(()=>encryptionReady(current!)).then(setReady).catch(()=>setReady(false));});
      current.on(CryptoEvent.VerificationRequestReceived,setVerification);
      setClient(current);
      await current.startClient({initialSyncLimit:50,lazyLoadMembers:true,threadSupport:true});
    })().catch(e=>{setError(e instanceof Error && e.message.startsWith('Relay is open')?e.message:'Could not connect securely. Check the server and your session. No encryption data was reset.');current?.stopClient();release?.();});
    const pagehide=()=>{current?.stopClient();clearRecoveryKey();};
    const pageshow=(event:PageTransitionEvent)=>{if(event.persisted)location.reload();};
    window.addEventListener('pagehide',pagehide);
    window.addEventListener('pageshow',pageshow);
    return()=>{disposed=true;window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageshow);current?.stopClient();clearRecoveryKey();release?.();setClient(undefined);};
  },[session,retry]);

  async function signOut(all=false){
    if(client){
      if(all)await client.http.authedRequest(Method.Post,'/logout/all',undefined,{});
      else await client.logout();
      client.stopClient();
    }
    forgetSession();setReady(false);setSession(null);setError('');
  }

  if(!session && initialFragment.has('recovery'))return <PasswordRecovery/>;
  if(!session && initialFragment.has('invite'))return <Signup done={setSession}/>;
  if(!session)return <><p role="alert" className="login-error">{error}</p><Login onLogin={s=>{setError('');setSession(s);}}/></>;
  return (
    <>
      {error ? (
        <section className="gate">
          <h1>Connection needs attention</h1>
          <p role="alert">{error}</p>
          <button onClick={()=>{setError('');setRetry(x=>x+1);}}>Retry</button>
          <button onClick={()=>{forgetSession();setSession(null);setError('');}}>Return to sign in</button>
        </section>
      ) : !client ? (
        <section className="gate"><h1>Opening your secure workspace…</h1></section>
      ) : !ready ? (
        <Recovery client={client} done={()=>setReady(true)}/>
      ) : (
        <Workspace client={client} sync={sync} logout={signOut}/>
      )}
      {verification && <Verification request={verification} onClose={()=>setVerification(undefined)}/>}
    </>
  );
}

function Login({onLogin}:{onLogin:(s:Session)=>void}){
  const [user,setUser]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[sso,setSso]=useState(false);
  useEffect(()=>{void fetch('/api/config').then(r=>r.json()).then(c=>setSso(c.ssoEnabled)).catch(()=>{});},[]);
  const submit=async(e:FormEvent)=>{e.preventDefault();setBusy(true);try{onLogin(await login(user,password));}catch{setError('Sign-in failed. Check your account details and server connection.');}finally{setPassword('');setBusy(false);}};
  return (
    <main className="login-layout">
      <section className="login-story">
        <div className="brand"><span className="brand-mark">r<span>↗</span></span>relay<span className="brand-dot">.</span></div>
        <div><span className="note-star">✳</span><h1>Your people.<br/>A little closer.</h1><p>A quieter place for your team to stay connected.</p></div>
        <small>Self-hosted. Open source. Built for your workplace.</small>
      </section>
      <section className="gate">
        <span className="eyebrow">YOUR WORKPLACE, CONNECTED</span>
        <h1>Welcome back<span className="brand-dot">.</span></h1>
        <p>Sign in with your employee account. Your conversations are encrypted on your devices.</p>
        <form onSubmit={submit}>
          <label className="modal-label" htmlFor="user">Username or Matrix ID</label>
          <input id="user" className="modal-input" autoComplete="username" required value={user} onChange={e=>setUser(e.target.value)}/>
          <label className="modal-label" htmlFor="password">Password</label>
          <input id="password" className="modal-input" type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/>
          <button className="primary-button" disabled={busy}>{busy?'Signing in…':'Sign in →'}</button>
          <p role="alert">{error}</p>
        </form>
        {sso && <button className="primary-button" onClick={()=>{location.href='/_matrix/client/v3/login/sso/redirect/oidc-workplace?redirectUrl='+encodeURIComponent(location.origin+'/');}}>Sign in with your organization</button>}
        <p className="small-copy">Need an account? Contact your organization administrator. Password recovery does not recover encryption keys.</p>
      </section>
    </main>
  );
}

function extractRoomEvents(room: Room | null | undefined): MatrixEvent[] {
  if (!room) return [];
  const combined = [...room.getLiveTimeline().getEvents(), ...room.getThreads().flatMap(t => t.events)];
  return [...new Map(combined.map(e => [e.getId(), e])).values()].sort((a, b) => a.getTs() - b.getTs());
}

function roomIcon(category: RoomCategory) {
  if (category === 'direct') return '●';
  if (category === 'private') return '🔒';
  return '#';
}

function buildDirectRoomIds(client: MatrixClient): Set<string> {
  const ids = new Set<string>();
  const direct = client.getAccountData(EventType.Direct)?.getContent() as Record<string, unknown> | undefined;
  if (!direct) return ids;
  for (const list of Object.values(direct)) {
    if (Array.isArray(list)) for (const id of list) if (typeof id === 'string') ids.add(id);
  }
  return ids;
}

function Workspace({client,sync,logout}:{client:MatrixClient;sync:string;logout:(all?:boolean)=>Promise<void>}){
  const me = client.getUserId() || '';
  const [version,tick]=useState(0),
        [active,setActive]=useState(''),
        [filter,setFilter]=useState(''),
        [draft,setDraft]=useState(''),
        [error,setError]=useState(''),
        [busy,setBusy]=useState(false),
        [modal,setModal]=useState(''),
        [sidebar,setSidebar]=useState(false),
        [details,setDetails]=useState(window.innerWidth>950),
        [query,setQuery]=useState(''),
        [searchScope,setSearchScope]=useState<'this'|'all'>('this'),
        [results,setResults]=useState<SearchEntry[]>([]),
        [searchStats,setSearchStats]=useState<SearchStats>({count:0,earliestTimestamp:null}),
        [thread,setThread]=useState<string>(),
        [role,setRole]=useState('member'),
        [myDisplayName,setMyDisplayName]=useState(localpart(me)),
        [composerEmojiOpen,setComposerEmojiOpen]=useState(false),
        [mentionCursor,setMentionCursor]=useState(0),
        [mentionIndex,setMentionIndex]=useState(0),
        [mentionDismissed,setMentionDismissed]=useState(false),
        [dropActive,setDropActive]=useState(false),
        [jumpTarget,setJumpTarget]=useState<string|null>(null),
        [highlightedId,setHighlightedId]=useState<string|null>(null);

  const history=useRef<HTMLDivElement>(null),
        composerRef=useRef<HTMLTextAreaElement>(null),
        atBottom=useRef(true),
        worker=useRef<Worker>(null),
        sequence=useRef(0),
        drafts=useRef(new Map<string,string>()),
        notified=useRef(new Set<string>()),
        lastTypingSent=useRef(0),
        typingActiveRoom=useRef(''),
        dragDepth=useRef(0),
        highlightTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);

  const rooms = client.getRooms()
    .filter(r => r.getMyMembership() === KnownMembership.Join || r.getMyMembership() === KnownMembership.Invite)
    .sort((a, b) => a.name.localeCompare(b.name));
  const directRoomIds = buildDirectRoomIds(client);
  const filteredRooms = rooms.filter(r => r.name.toLowerCase().includes(filter.toLowerCase()));
  const companyRooms = filteredRooms.filter(r => classifyRoom(r, directRoomIds) === 'company');
  const privateRooms = filteredRooms.filter(r => classifyRoom(r, directRoomIds) === 'private');
  const directRooms = filteredRooms.filter(r => classifyRoom(r, directRoomIds) === 'direct');

  const room = client.getRoom(active);
  const activeCategory: RoomCategory = room ? classifyRoom(room, directRoomIds) : 'company';
  const events = extractRoomEvents(room);
  const messages = [...new Map(events.filter(e => e.getType() === EventType.RoomMessage || e.isDecryptionFailure()).map(e => [e.getId(), e])).values()];

  const threadCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of messages) {
      if (ev.isRedacted()) continue;
      const rel = ev.getContent()['m.relates_to'];
      if (rel?.rel_type === RelationType.Thread && typeof rel.event_id === 'string') {
        counts.set(rel.event_id, (counts.get(rel.event_id) || 0) + 1);
      }
    }
    return counts;
  }, [version, active]);

  const memberLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of room?.getMembers() || []) {
      map.set(m.userId, m.name?.trim() || localpart(m.userId));
    }
    return map;
  }, [version, active]);

  const typingUsers = room
    ? room.getJoinedMembers().filter(m => m.userId !== me && m.typing).map(m => m.name || localpart(m.userId))
    : [];

  const mentionMatch = !mentionDismissed && room ? parseMentionQuery(draft, mentionCursor) : null;
  const mentionCandidates = useMemo(() => {
    if (!mentionMatch || !room) return [];
    const q = mentionMatch.query.toLowerCase();
    return room.getJoinedMembers()
      .filter(m => m.userId !== me && (
        (m.name || '').toLowerCase().includes(q) ||
        m.userId.toLowerCase().includes(q)
      ))
      .slice(0, 6);
  }, [mentionMatch?.query, mentionMatch?.start, version, active, me]);

  useEffect(() => {
    if (mentionIndex >= mentionCandidates.length) setMentionIndex(0);
  }, [mentionCandidates.length, mentionIndex]);

  useEffect(() => {
    if (!me) return;
    void client.getProfileInfo(me)
      .then(profile => { if (profile.displayname) setMyDisplayName(profile.displayname); })
      .catch(() => {});
  }, [client, me]);

  useEffect(() => {
    const update = () => tick(x => x + 1);
    const timeline = (event: MatrixEvent, r: Room | undefined, toStart: boolean | undefined) => {
      update();
      const id = event.getId();
      if (!toStart && id && !notified.current.has(id) && event.getSender() !== client.getUserId() && r?.getMyMembership() === KnownMembership.Join && event.getTs() > Date.now() - 30000 && event.isEncrypted()) {
        notified.current.add(id);
        if (notified.current.size > 5000) notified.current.delete(notified.current.values().next().value!);
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('Relay', {body: 'You have a new encrypted message.', tag: r.roomId});
        }
      }
    };
    const membership = (r: Room) => {
      if (r.getMyMembership() !== KnownMembership.Join) {
        worker.current?.postMessage({type: 'replace', room: r.roomId, entries: []});
        drafts.current.delete(r.roomId);
      }
      update();
    };
    client.on(RoomEvent.Timeline, timeline);
    client.on(MatrixEventEvent.Decrypted, update);
    client.on(RoomEvent.MyMembership, membership);
    client.on(RoomEvent.Receipt, update);
    client.on(RoomEvent.Name, update);
    client.on(RoomMemberEvent.Typing, update);
    client.on(ClientEvent.AccountData, update);
    client.on(ClientEvent.Sync, update);
    void fetch('/api/me', {headers: {Authorization: `Bearer ${client.getAccessToken()}`}})
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(meData => setRole(meData.role))
      .catch(() => setError('Organization access could not be checked.'));
    return () => {
      client.off(RoomEvent.Timeline, timeline);
      client.off(MatrixEventEvent.Decrypted, update);
      client.off(RoomEvent.MyMembership, membership);
      client.off(RoomEvent.Receipt, update);
      client.off(RoomEvent.Name, update);
      client.off(RoomMemberEvent.Typing, update);
      client.off(ClientEvent.AccountData, update);
      client.off(ClientEvent.Sync, update);
    };
  }, [client]);

  useEffect(() => {
    worker.current = new Worker(new URL('./search.worker.ts', import.meta.url), {type: 'module'});
    worker.current.onmessage = ({data}) => {
      if (data.type === 'stats') {
        setSearchStats(data.stats);
      } else if (data.sequence === sequence.current) {
        setResults(data.entries);
        if (data.stats) setSearchStats(data.stats);
      }
    };
    return () => {
      worker.current?.terminate();
      clearTimeout(highlightTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!active && rooms.length) setActive(rooms[0].roomId);
    if (active && !rooms.some(r => r.roomId === active)) {
      worker.current?.postMessage({type: 'replace', room: active, entries: []});
      setActive('');
      setResults([]);
    }
  }, [version, active]);

  // Index decrypted messages for all joined rooms strictly in memory inside the worker.
  useEffect(() => {
    const scopeTarget = searchScope === 'all' ? null : active;
    const joined = client.getRooms().filter(r => r.getMyMembership() === KnownMembership.Join);
    for (const r of joined) {
      const rEvents = extractRoomEvents(r);
      const entries: SearchEntry[] = rEvents
        .filter(e => (e.getType() === EventType.RoomMessage) && !e.isDecryptionFailure() && !e.isRedacted() && e.getId())
        .map(e => {
          const content = e.getContent();
          const rel = content['m.relates_to'];
          return {
            id: e.getId()!,
            room: r.roomId,
            body: typeof content.body === 'string' ? content.body : '',
            timestamp: e.getTs(),
            sender: displayNameForUser(r, e.getSender() || ''),
            threadId: rel?.rel_type === RelationType.Thread && typeof rel.event_id === 'string' ? rel.event_id : undefined,
          };
        });
      worker.current?.postMessage({
        type: 'replace',
        room: r.roomId,
        entries,
        statsRoom: r.roomId === active ? scopeTarget : undefined,
      });
    }
    worker.current?.postMessage({
      type: 'search',
      sequence: ++sequence.current,
      room: searchScope === 'all' ? '*' : active,
      query,
    });
    if (atBottom.current && history.current && !query && !jumpTarget) {
      history.current.scrollTop = history.current.scrollHeight;
    }
    const latest = messages.at(-1);
    if (latest && !document.hidden && atBottom.current && latest.getId() && !latest.status) {
      void client.setRoomReadMarkers(active, latest.getId()!, latest).catch(() => {});
    }
  }, [version, active, query, searchScope]);

  // Scroll to and briefly highlight a message selected from search results.
  useEffect(() => {
    if (!jumpTarget || query) return;
    const frame = requestAnimationFrame(() => {
      const el = history.current?.querySelector(`[data-event-id="${CSS.escape(jumpTarget)}"]`);
      if (el) {
        el.scrollIntoView({block: 'center', behavior: 'smooth'});
        setHighlightedId(jumpTarget);
        clearTimeout(highlightTimer.current);
        highlightTimer.current = setTimeout(() => setHighlightedId(null), 2500);
        setJumpTarget(null);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [jumpTarget, query, active, thread, version]);

  // Clear typing status when switching rooms or unmounting.
  useEffect(() => {
    typingActiveRoom.current = active;
    lastTypingSent.current = 0;
    return () => {
      if (active) void client.sendTyping(active, false, 0).catch(() => {});
    };
  }, [client, active]);

  function select(id: string) {
    if (active && active !== id) void client.sendTyping(active, false, 0).catch(() => {});
    drafts.current.set(active, draft);
    setDraft(drafts.current.get(id) || '');
    setActive(id);
    setThread(undefined);
    setQuery('');
    setResults([]);
    setSidebar(false);
    setComposerEmojiOpen(false);
    setMentionDismissed(false);
    atBottom.current = true;
  }

  async function run(action: () => Promise<unknown>) {
    setError('');
    setBusy(true);
    try {
      await action();
      tick(x => x + 1);
    } catch {
      setError('Action could not complete. Check your connection, permissions, and device verification. Your draft is preserved.');
    } finally {
      setBusy(false);
    }
  }

  function handleDraftChange(nextValue: string, cursor: number) {
    setDraft(nextValue);
    setMentionCursor(cursor);
    setMentionDismissed(false);
    if (!active || !room || room.getMyMembership() !== KnownMembership.Join) return;
    if (!nextValue.trim()) {
      if (lastTypingSent.current) {
        lastTypingSent.current = 0;
        void client.sendTyping(active, false, 0).catch(() => {});
      }
      return;
    }
    const now = Date.now();
    if (now - lastTypingSent.current > 4000) {
      lastTypingSent.current = now;
      void client.sendTyping(active, true, 10000).catch(() => {});
    }
  }

  function insertMention(userId: string) {
    if (!mentionMatch) return;
    const before = draft.slice(0, mentionMatch.start);
    const after = draft.slice(mentionMatch.end);
    const inserted = `@${userId} `;
    const next = before + inserted + after;
    const nextPos = before.length + inserted.length;
    setDraft(next);
    setMentionCursor(nextPos);
    setMentionDismissed(true);
    requestAnimationFrame(() => {
      composerRef.current?.focus();
      composerRef.current?.setSelectionRange(nextPos, nextPos);
    });
  }

  function insertComposerEmoji(emoji: string) {
    const el = composerRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    const nextPos = start + emoji.length;
    setDraft(next);
    setComposerEmojiOpen(false);
    requestAnimationFrame(() => {
      composerRef.current?.focus();
      composerRef.current?.setSelectionRange(nextPos, nextPos);
    });
  }

  async function send() {
    if (!draft.trim() || !room || busy) return;
    await run(async () => {
      if (!client.getCrypto() || !room.currentState.getStateEvents(EventType.RoomEncryption, '')) throw new Error('Encryption required');
      const mentions = [...new Set(draft.match(/@[a-zA-Z0-9._=\-/]+:[a-zA-Z0-9.:-]+/g) || [])];
      await client.sendMessage(active, thread || null, {msgtype: MsgType.Text, body: draft, 'm.mentions': {user_ids: mentions}});
      setDraft('');
      drafts.current.delete(active);
      setMentionDismissed(false);
      lastTypingSent.current = 0;
      void client.sendTyping(active, false, 0).catch(() => {});
      atBottom.current = true;
    });
  }

  async function older() {
    if (!room) return;
    const pane = history.current, oldHeight = pane?.scrollHeight || 0, oldTop = pane?.scrollTop || 0;
    atBottom.current = false;
    await run(() => client.scrollback(room, 50));
    requestAnimationFrame(() => {
      if (pane) pane.scrollTop = oldTop + pane.scrollHeight - oldHeight;
    });
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (mentionCandidates.length && mentionMatch) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex(i => (i + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex(i => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(mentionCandidates[mentionIndex].userId);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMentionDismissed(true);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  function uploadFile(file: File) {
    if (!room || room.getMyMembership() !== KnownMembership.Join || busy) return;
    void run(() => sendFile(client, active, file, thread));
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const file = e.clipboardData?.files?.[0];
    if (file) {
      e.preventDefault();
      uploadFile(file);
    }
  }

  function handleDragOver(e: DragEvent<HTMLElement>) {
    if (!room || room.getMyMembership() !== KnownMembership.Join) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    if (!dropActive) setDropActive(true);
  }

  function handleDragEnter(e: DragEvent<HTMLElement>) {
    if (!room || room.getMyMembership() !== KnownMembership.Join) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepth.current++;
    setDropActive(true);
  }

  function handleDragLeave(e: DragEvent<HTMLElement>) {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropActive(false);
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    dragDepth.current = 0;
    setDropActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) uploadFile(file);
  }

  function jumpToResult(entry: SearchEntry) {
    atBottom.current = false;
    if (entry.room !== active) {
      drafts.current.set(active, draft);
      setDraft(drafts.current.get(entry.room) || '');
      setActive(entry.room);
    }
    setThread(entry.threadId);
    setQuery('');
    setResults([]);
    setJumpTarget(entry.id);
  }

  function renderRoomLink(r: Room, category: RoomCategory) {
    const unread = r.getUnreadNotificationCount(NotificationCountType.Total) > 0;
    const isDm = category === 'direct';
    return (
      <button
        className={`channel-link ${isDm ? 'dm-link' : ''} ${r.roomId === active ? 'active' : ''}`}
        key={r.roomId}
        onClick={() => select(r.roomId)}
      >
        {isDm ? (
          <span className={`mini-avatar ${avatarColor(r.roomId)}`} aria-hidden="true">
            {r.name.slice(0, 1).toUpperCase()}
          </span>
        ) : (
          <span className={category === 'private' ? 'lock-icon' : 'hash'} aria-hidden="true">
            {roomIcon(category)}
          </span>
        )}
        <span className="room-name">{r.name}</span>
        {r.getMyMembership() === KnownMembership.Invite ? (
          <small>Invite</small>
        ) : unread ? (
          <span className="unread-dot" aria-label="Unread messages"/>
        ) : null}
      </button>
    );
  }

  const visible = messages.filter(e =>
    thread
      ? e.getId() === thread || e.getContent()['m.relates_to']?.event_id === thread
      : !e.getContent()['m.relates_to'] || e.getContent()['m.relates_to']?.rel_type !== RelationType.Thread
  );

  const coverageText = searchStats.count > 0 && searchStats.earliestTimestamp
    ? `${searchStats.count} indexed · since ${new Date(searchStats.earliestTimestamp).toLocaleDateString([], {month: 'short', day: 'numeric'})}`
    : `${searchStats.count} indexed`;

  const roomTopic = room?.currentState.getStateEvents(EventType.RoomTopic, '')?.getContent().topic as string | undefined;
  const canEditRoom = !!room && (userCan(room, me, 'name') || userCan(room, me, 'topic'));
  const canBan = !!room && userCan(room, me, 'ban');
  const bannedMembers = canBan && room ? room.getMembersWithMembership(KnownMembership.Ban) : [];

  return (
    <div className={`app ${sidebar ? 'show-sidebar' : ''} ${details ? 'show-details' : 'hide-details'}`}>
      <aside className="sidebar">
        <button className="mobile-menu icon-button" aria-label="Close conversations" onClick={() => setSidebar(false)}>×</button>
        <a href="/" className="brand"><span className="brand-mark">r<span>↗</span></span>relay<span className="brand-dot">.</span></a>
        <div className="workspace"><span className="workspace-icon">r✳</span><span><strong>Your workplace</strong><small><i className="status-dot"/> Encrypted conversations</small></span></div>
        <div className="sidebar-search"><input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Find a conversation" aria-label="Find a conversation"/></div>
        <nav className="channel-navigation" aria-label="Conversations">
          <div className="nav-heading"><span>COMPANY CHANNELS</span><button aria-label="Create conversation" onClick={() => setModal('create')}>＋</button></div>
          {companyRooms.map(r => renderRoomLink(r, 'company'))}
          {privateRooms.length > 0 && (
            <>
              <div className="category-label">PRIVATE CHANNELS</div>
              {privateRooms.map(r => renderRoomLink(r, 'private'))}
            </>
          )}
          {directRooms.length > 0 && (
            <>
              <div className="category-label dm-heading">DIRECT MESSAGES</div>
              {directRooms.map(r => renderRoomLink(r, 'direct'))}
            </>
          )}
          <button className="browse-button" onClick={() => setModal('browse')}>Browse company channels</button>
        </nav>
        <div className="sidebar-bottom">
          <button className="admin-link" onClick={() => setModal('invitations')}>Invite employees</button>
          <div className="community-note"><span className="note-star">✳</span><strong>Good people. Great conversations.</strong><p>A quieter place to stay connected.</p></div>
          <button className="profile" onClick={() => setModal('devices')}>
            <span className={`avatar ${avatarColor(me)}`}>{myDisplayName.slice(0, 1).toUpperCase()}</span>
            <span className="profile-label"><strong>{myDisplayName}</strong><small>Devices & account</small></span>
          </button>
          {role === 'admin' && <button className="admin-link" onClick={() => setModal('admin')}>Organization administration</button>}
        </div>
      </aside>

      <main
        className={`main ${dropActive ? 'drop-active' : ''}`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {dropActive && <div className="drop-overlay" aria-live="polite">Drop file to encrypt and send</div>}
        <header className="channel-header">
          <button className="mobile-menu icon-button" onClick={() => setSidebar(!sidebar)} aria-label="Open conversations">☰</button>
          <div className="header-name">
            <span className={activeCategory === 'private' ? 'header-lock' : 'header-hash'} aria-hidden="true">
              {room ? roomIcon(activeCategory) : '#'}
            </span>
            <strong>{room?.name || 'Your workplace'}</strong>
            <span className="header-topic">{roomTopic || 'End-to-end encrypted'}</span>
          </div>
          <div className="header-actions">
            <button onClick={() => setModal('invite')} disabled={!room || !userCan(room, me, 'invite')}>Add people</button>
            <button onClick={() => setDetails(!details)} aria-label="Toggle conversation details">ⓘ</button>
          </div>
        </header>

        <div className="search-bar">
          <input
            aria-label="Search local history"
            placeholder={searchScope === 'all' ? 'Search all decrypted conversations on this device…' : 'Search decrypted history on this device…'}
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <select
            className="search-scope"
            aria-label="Search scope"
            value={searchScope}
            onChange={e => setSearchScope(e.target.value as 'this' | 'all')}
          >
            <option value="this">This conversation</option>
            <option value="all">All conversations</option>
          </select>
          <span>{coverageText}</span>
        </div>

        <div
          className="conversation"
          ref={history}
          tabIndex={0}
          aria-label="Conversation history"
          onScroll={() => {
            const p = history.current!;
            atBottom.current = p.scrollHeight - p.scrollTop - p.clientHeight < 60;
          }}
        >
          {!room ? (
            <section className="welcome">
              <div className="welcome-symbol">#<span>✳</span></div>
              <div className="eyebrow">ROOM FOR SOMETHING GOOD</div>
              <h1>Your team starts here<span>.</span></h1>
              <p>Create a conversation or browse your company’s channels.</p>
            </section>
          ) : room.getMyMembership() === KnownMembership.Invite ? (
            <section className="welcome">
              <h1>You’re invited to {room.name}</h1>
              <button className="primary-button" onClick={() => void run(() => client.joinRoom(active))}>Join encrypted conversation</button>
            </section>
          ) : (
            <>
              <section className="welcome">
                <div className="welcome-symbol">{activeCategory === 'private' ? '🔒' : '#'}<span>✳</span></div>
                <div className="eyebrow">LESS NOISE. MORE CONNECTION.</div>
                <h1>{thread ? 'Thread' : activeCategory === 'direct' ? room.name : `Welcome to #${room.name}`}<span>.</span></h1>
                <p>History is available from when you joined. Only locally loaded messages are searchable.</p>
              </section>
              <button className="load-older" disabled={busy || !room.oldState.paginationToken} onClick={() => void older()}>Load and search 50 older messages</button>
              {thread && <button className="back-thread" onClick={() => setThread(undefined)}>← Back to conversation</button>}
              {query ? (
                <>
                  <p role="status">{results.length} {results.length === 1 ? 'result' : 'results'} in locally available history. Search stays on this device.</p>
                  {results.map(e => {
                    const targetRoom = client.getRoom(e.room);
                    return (
                      <button type="button" className="search-result" key={e.id} onClick={() => jumpToResult(e)}>
                        <span className="search-result-meta">
                          {searchScope === 'all' && <strong>{targetRoom?.name || e.room}</strong>}
                          {e.sender && <span>{e.sender}</span>}
                          <time>{new Date(e.timestamp).toLocaleString()}</time>
                          {e.threadId && <small>In thread</small>}
                        </span>
                        <p>
                          {highlightMatch(e.body, query).map((part, i) =>
                            part.match ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>
                          )}
                        </p>
                      </button>
                    );
                  })}
                </>
              ) : (
                <div aria-live="polite" aria-relevant="additions">
                  {visible.map(event => {
                    const id = event.getId() || '';
                    return (
                      <Message
                        key={id}
                        event={event}
                        client={client}
                        events={events}
                        memberLabels={memberLabels}
                        replyCount={thread ? 0 : (threadCounts.get(id) || 0)}
                        highlighted={highlightedId === id}
                        thread={() => setThread(id)}
                        run={run}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <div className="composer-area">
          {error && <p role="alert" className="error">{error}</p>}
          {thread && <p className="thread-reply-banner">Replying in thread <button onClick={() => setThread(undefined)}>Cancel</button></p>}
          <div className="composer">
            {mentionCandidates.length > 0 && mentionMatch && (
              <div className="mention-picker" role="listbox" aria-label="Mention a member">
                {mentionCandidates.map((m, idx) => (
                  <button
                    key={m.userId}
                    type="button"
                    role="option"
                    aria-selected={idx === mentionIndex}
                    className={idx === mentionIndex ? 'selected' : ''}
                    onMouseDown={e => {
                      e.preventDefault();
                      insertMention(m.userId);
                    }}
                  >
                    <span className={`mini-avatar ${avatarColor(m.userId)}`}>{m.name.slice(0, 1).toUpperCase()}</span>
                    <strong>{m.name}</strong>
                    <small>{m.userId}</small>
                  </button>
                ))}
              </div>
            )}
            {composerEmojiOpen && (
              <div className="emoji-picker" role="group" aria-label="Insert emoji">
                {QUICK_EMOJIS.map(emoji => (
                  <button key={emoji} type="button" onClick={() => insertComposerEmoji(emoji)}>{emoji}</button>
                ))}
              </div>
            )}
            <textarea
              ref={composerRef}
              value={draft}
              onChange={e => handleDraftChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
              onClick={e => setMentionCursor(e.currentTarget.selectionStart ?? draft.length)}
              onKeyUp={e => setMentionCursor(e.currentTarget.selectionStart ?? draft.length)}
              onKeyDown={handleComposerKeyDown}
              onPaste={handlePaste}
              aria-label="Message"
              placeholder={room ? `Message ${activeCategory === 'direct' ? room.name : '#' + room.name}` : 'Choose a conversation'}
              disabled={!room || room.getMyMembership() !== KnownMembership.Join}
              rows={2}
              maxLength={16000}
            />
            <div className="composer-toolbar">
              <div>
                <label className="attachment-button">
                  Attach file
                  <input
                    type="file"
                    disabled={busy || !room || room.getMyMembership() !== KnownMembership.Join}
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) uploadFile(file);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  aria-label="Insert emoji"
                  aria-expanded={composerEmojiOpen}
                  onClick={() => setComposerEmojiOpen(open => !open)}
                >
                  ☺
                </button>
              </div>
              <button className="send-button" disabled={busy || !draft.trim()} onClick={() => void send()} aria-label="Send message">↑</button>
            </div>
          </div>
          <div className="composer-footer">
            <span>
              {typingUsers.length > 0 ? (
                <span className="typing-indicator" aria-live="polite">
                  {typingUsers.length === 1
                    ? `${typingUsers[0]} is typing…`
                    : `${typingUsers.slice(0, 2).join(', ')} ${typingUsers.length > 2 ? 'and others ' : ''}are typing…`}
                </span>
              ) : (
                'Enter to send · Shift + Enter for a new line · @ to mention · Drop or paste files'
              )}
            </span>
            <span className="connection"><i className="status-dot"/>{sync}</span>
          </div>
        </div>
      </main>

      <aside className="details">
        <div className="details-heading">
          <strong>Conversation details</strong>
          <button className="icon-button" aria-label="Close conversation details" onClick={() => setDetails(false)}>×</button>
        </div>
        <div className="details-body">
          <div className="channel-card">
            <span className="card-hash">{room ? roomIcon(activeCategory) : '#'}</span>
            <h2>{room?.name || 'Relay'}</h2>
            <span className="public-tag">
              {activeCategory === 'company' ? 'Company channel' : activeCategory === 'private' ? 'Private channel' : 'Direct message'} · encrypted
            </span>
            {canEditRoom && (
              <button type="button" className="details-action" onClick={() => setModal('settings')}>Room settings</button>
            )}
          </div>
          <section className="detail-section">
            <h3>ABOUT</h3>
            <p>{roomTopic || 'A place for your team to stay connected.'}</p>
          </section>
          <section className="detail-section">
            <h3>MEMBERS · {room?.getJoinedMemberCount() || 0}</h3>
            {room?.getJoinedMembers().map(m => {
              const level = getUserPowerLevel(room, m.userId);
              const badge = level >= 100 ? 'Owner' : level >= 50 ? 'Mod' : '';
              const canKick = userCan(room, me, 'kick', m.userId);
              const canBanMember = userCan(room, me, 'ban', m.userId);
              return (
                <div className="member" key={m.userId}>
                  <span className={`mini-avatar ${avatarColor(m.userId)}`}>{m.name.slice(0, 1).toUpperCase()}</span>
                  <span className="member-info">
                    <span className="member-name">{m.name}{m.userId === me ? <small className="member-you"> (you)</small> : null}</span>
                    {badge && <span className="role-badge">{badge}</span>}
                  </span>
                  <span className="member-actions">
                    {m.userId !== me && (
                      <button onClick={() => void run(() => beginVerification(client.getCrypto()!.requestVerificationDM(m.userId, active)))}>Verify</button>
                    )}
                    {canKick && (
                      <button
                        className="danger-link"
                        onClick={() => {
                          if (window.confirm(`Remove ${m.name} from ${room.name}?`)) {
                            void run(() => client.kick(room.roomId, m.userId));
                          }
                        }}
                      >
                        Remove
                      </button>
                    )}
                    {canBanMember && (
                      <button
                        className="danger-link"
                        onClick={() => {
                          if (window.confirm(`Ban ${m.name} from ${room.name}?`)) {
                            void run(() => client.ban(room.roomId, m.userId));
                          }
                        }}
                      >
                        Ban
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </section>
          {bannedMembers.length > 0 && room && (
            <section className="detail-section">
              <h3>BANNED · {bannedMembers.length}</h3>
              {bannedMembers.map(m => (
                <div className="member" key={m.userId}>
                  <span className="mini-avatar">{m.name.slice(0, 1).toUpperCase()}</span>
                  <span className="member-name">{m.name}</span>
                  <span className="member-actions">
                    <button onClick={() => void run(() => client.unban(room.roomId, m.userId))}>Unban</button>
                  </span>
                </div>
              ))}
            </section>
          )}
          <div className="guidelines">
            <strong>Your conversations belong to your team.</strong>
            <p>Your server sees membership and timing. Trusted devices see messages. Recipients can retain copies after leaving.</p>
          </div>
          {room && room.getMyMembership() === KnownMembership.Join && (
            <button
              type="button"
              className="danger-button"
              onClick={() => {
                if (window.confirm(`Leave ${room.name}?`)) {
                  void run(() => client.leave(room.roomId));
                }
              }}
            >
              Leave conversation
            </button>
          )}
        </div>
        <div className="details-footer">r↗ Less noise. More connection.</div>
      </aside>

      {modal === 'invitations' && <Invitations client={client} role={role} close={() => setModal('')}/>}
      {modal === 'create' && <CreateRoom client={client} close={() => setModal('')} created={id => { select(id); setModal(''); }}/>}
      {modal === 'browse' && <Browse client={client} close={() => setModal('')} joined={id => { select(id); setModal(''); }}/>}
      {modal === 'devices' && <Devices client={client} displayName={myDisplayName} onDisplayNameChange={setMyDisplayName} close={() => setModal('')} logout={logout}/>}
      {modal === 'invite' && room && <Invite client={client} room={room} close={() => setModal('')}/>}
      {modal === 'settings' && room && <RoomSettings client={client} room={room} me={me} close={() => setModal('')} saved={() => { tick(x => x + 1); setModal(''); }}/>}
      {modal === 'admin' && <Admin client={client} close={() => setModal('')}/>}
    </div>
  );
}

function Message({
  event,client,events,memberLabels,replyCount,highlighted,thread,run,
}:{
  event: MatrixEvent;
  client: MatrixClient;
  events: MatrixEvent[];
  memberLabels: Map<string, string>;
  replyCount: number;
  highlighted: boolean;
  thread: () => void;
  run: (f: () => Promise<unknown>) => Promise<void>;
}) {
  const content = event.getContent();
  const [shield, setShield] = useState('Checking device verification…');
  const [preview, setPreview] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    let live = true;
    void client.getCrypto()!.getEncryptionInfoForEvent(event)
      .then(info => { if (live) setShield(info && info.shieldColour !== 0 ? 'Device verification needs attention' : 'Encrypted'); })
      .catch(() => { if (live) setShield('Device verification unavailable'); });
    return () => { live = false; };
  }, [event, event.getType()]);

  if (event.isRedacted()) return <p className="redacted" data-event-id={event.getId()}>Message deleted</p>;

  const sender = event.getSender() || '';
  const authorName = memberLabels.get(sender) || localpart(sender);
  const reactions = events.filter(e => e.getType() === EventType.Reaction && e.getContent()['m.relates_to']?.event_id === event.getId() && !e.isRedacted());
  const keys = [...new Set(reactions.map(e => e.getContent()['m.relates_to']?.key as string))];

  function toggleReaction(key: string) {
    setPickerOpen(false);
    void run(async () => {
      const own = reactions.find(e => e.getSender() === client.getUserId() && e.getContent()['m.relates_to']?.key === key);
      if (own) await client.redactEvent(event.getRoomId()!, own.getId()!);
      else await client.sendEvent(event.getRoomId()!, EventType.Reaction, {'m.relates_to': {rel_type: RelationType.Annotation, event_id: event.getId()!, key}});
    });
  }

  return (
    <article className={`message ${highlighted ? 'highlighted' : ''}`} data-event-id={event.getId()}>
      <span className={`avatar ${avatarColor(sender)}`}>{authorName.slice(0, 1).toUpperCase()}</span>
      <div className="message-content">
        <div className="message-heading">
          <strong className="message-author">{authorName}</strong>
          <time>{new Date(event.getTs()).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}</time>
        </div>
        <small className="encryption-status">{shield}{event.status ? ` · ${event.status}` : ''}</small>
        <p className="message-text">
          {event.isDecryptionFailure()
            ? 'Unable to decrypt. Recover keys or verify this device.'
            : typeof content.body === 'string'
              ? renderSegments(content.body, memberLabels).map((seg, i) =>
                  seg.type === 'mention'
                    ? <span className="mention" key={i} title={seg.userId}>{seg.text}</span>
                    : <span key={i}>{seg.text}</span>
                )
              : 'Unsupported message'}
        </p>
        {content.msgtype === MsgType.Image && content.info?.thumbnail_file && (
          <button className="file-download" onClick={() => void run(async () => { setPreview(await imagePreview(client, content.info!.thumbnail_file!)); })}>
            Preview image
          </button>
        )}
        {preview && <img className="safe-preview" src={preview} alt={content.body || 'Encrypted image preview'}/>}
        {content.file && (
          <button className="file-download" onClick={() => void run(() => downloadFile(client, content.file, content.body || 'attachment'))}>
            ↓ Decrypt and download file
          </button>
        )}
        <div className="message-controls">
          {keys.map(key => {
            const reactedByMe = reactions.some(e => e.getSender() === client.getUserId() && e.getContent()['m.relates_to']?.key === key);
            return (
              <button className={`reaction ${reactedByMe ? 'reacted' : ''}`} key={key} onClick={() => toggleReaction(key)}>
                {key} <span>{reactions.filter(e => e.getContent()['m.relates_to']?.key === key).length}</span>
              </button>
            );
          })}
          <span className="reaction-picker-wrap">
            <button
              type="button"
              aria-label="Add reaction"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen(o => !o)}
              onKeyDown={e => { if (e.key === 'Escape' && pickerOpen) { e.stopPropagation(); setPickerOpen(false); } }}
            >
              ＋☺
            </button>
            {pickerOpen && (
              <div
                className="emoji-picker message-emoji-picker"
                role="group"
                aria-label="Choose reaction"
                onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setPickerOpen(false); } }}
              >
                {QUICK_EMOJIS.map(emoji => (
                  <button key={emoji} type="button" onClick={() => toggleReaction(emoji)}>{emoji}</button>
                ))}
              </div>
            )}
          </span>
          <button className={replyCount > 0 ? 'thread-badge' : ''} onClick={thread}>
            {replyCount > 0 ? `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}` : 'Reply in thread'}
          </button>
          {event.getSender() === client.getUserId() && (
            <button onClick={() => void run(() => client.redactEvent(event.getRoomId()!, event.getId()!))}>Delete</button>
          )}
        </div>
      </div>
    </article>
  );
}

function CreateRoom({client,close,created}:{client:MatrixClient;close:()=>void;created:(id:string)=>void}){
  const [name,setName]=useState(''),[topic,setTopic]=useState(''),[kind,setKind]=useState('company'),[people,setPeople]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const invite = people.split(/[\s,]+/).filter(Boolean);
      const result = await client.createRoom({
        name,
        ...(topic.trim() ? {topic: topic.trim()} : {}),
        visibility: kind === 'company' ? Visibility.Public : Visibility.Private,
        preset: Preset.PrivateChat,
        is_direct: kind === 'direct',
        invite,
        creation_content: {'m.federate': false},
        initial_state: [
          {type: EventType.RoomEncryption, state_key: '', content: {algorithm: 'm.megolm.v1.aes-sha2'}},
          {type: EventType.RoomHistoryVisibility, state_key: '', content: {history_visibility: HistoryVisibility.Joined}},
          {type: EventType.RoomJoinRules, state_key: '', content: {join_rule: kind === 'company' ? JoinRule.Public : JoinRule.Invite}},
        ],
      });
      created(result.room_id);
    } catch {
      setError('Could not create conversation. Use local employee Matrix IDs.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalDialog title="Make room for a conversation." onClose={close}>
      <form onSubmit={submit}>
        <label className="modal-label" htmlFor="room-name">Name</label>
        <input id="room-name" className="modal-input" value={name} onChange={e => setName(e.target.value)} required maxLength={100}/>
        <label className="modal-label" htmlFor="room-topic">Topic (optional)</label>
        <input id="room-topic" className="modal-input" value={topic} onChange={e => setTopic(e.target.value)} maxLength={250}/>
        <label className="modal-label" htmlFor="room-kind">Conversation type</label>
        <select id="room-kind" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="company">Company channel · all employees can join</option>
          <option value="private">Private channel · invited employees</option>
          <option value="direct">Direct or group message</option>
        </select>
        <label className="modal-label" htmlFor="room-people">Invite employee Matrix IDs, separated by commas</label>
        <input id="room-people" className="modal-input" value={people} onChange={e => setPeople(e.target.value)} required={kind === 'direct'}/>
        <p>Encrypted from the first message. History begins when each person joins.</p>
        <p role="alert">{error}</p>
        <button className="primary-button" disabled={busy}>Create conversation</button>
      </form>
    </ModalDialog>
  );
}

function RoomSettings({client,room,me,close,saved}:{client:MatrixClient;room:Room;me:string;close:()=>void;saved:()=>void}){
  const canName = userCan(room, me, 'name');
  const canTopic = userCan(room, me, 'topic');
  const initialName = (room.currentState.getStateEvents(EventType.RoomName, '')?.getContent().name as string) || '';
  const initialTopic = (room.currentState.getStateEvents(EventType.RoomTopic, '')?.getContent().topic as string) || '';
  const [name, setName] = useState(initialName);
  const [topic, setTopic] = useState(initialTopic);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (canName && name.trim() !== initialName) await client.setRoomName(room.roomId, name.trim());
      if (canTopic && topic.trim() !== initialTopic) await client.setRoomTopic(room.roomId, topic.trim());
      saved();
    } catch {
      setError('Could not update room settings. Check your permissions.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog title="Channel settings" onClose={close}>
      <form onSubmit={submit}>
        <label className="modal-label" htmlFor="settings-name">Channel name</label>
        <input id="settings-name" className="modal-input" value={name} onChange={e => setName(e.target.value)} disabled={!canName} maxLength={100}/>
        <label className="modal-label" htmlFor="settings-topic">Topic</label>
        <input id="settings-topic" className="modal-input" value={topic} onChange={e => setTopic(e.target.value)} disabled={!canTopic} maxLength={250}/>
        <p role="alert">{error}</p>
        <button className="primary-button" disabled={busy}>Save settings</button>
      </form>
    </ModalDialog>
  );
}

function Browse({client,close,joined}:{client:MatrixClient;close:()=>void;joined:(id:string)=>void}){
  const [rooms,setRooms]=useState<{room_id:string;name?:string;num_joined_members:number}[]>([]),[next,setNext]=useState<string>(),[error,setError]=useState('');
  async function load(since?:string){try{const page=await client.publicRooms({limit:50,since});setRooms(r=>[...new Map([...r,...page.chunk].map(v=>[v.room_id,v])).values()]);setNext(page.next_batch);}catch{setError('Company directory is unavailable.');}}
  useEffect(()=>{void load();},[]);
  return (
    <ModalDialog title="Company channels" onClose={close}>
      <p>Available to signed-in employees.</p>
      {rooms.map(r => (
        <button className="modal-channel" key={r.room_id} onClick={() => { void client.joinRoom(r.room_id).then(() => joined(r.room_id)).catch(() => setError('Could not join this channel.')); }}>
          <strong># {r.name || r.room_id}</strong>
          <small>{r.num_joined_members} members</small>
        </button>
      ))}
      {next && <button onClick={() => void load(next)}>Load more channels</button>}
      <p role="alert">{error}</p>
    </ModalDialog>
  );
}

function Invite({client,room,close}:{client:MatrixClient;room:Room;close:()=>void}){
  const [user,setUser]=useState(''),[error,setError]=useState('');
  return (
    <ModalDialog title="Add an employee" onClose={close}>
      <form onSubmit={e => { e.preventDefault(); void client.invite(room.roomId, user).then(close).catch(() => setError('Invitation rejected. Check the employee ID and your room permissions.')); }}>
        <label className="modal-label" htmlFor="invite-user">Employee Matrix ID</label>
        <input id="invite-user" className="modal-input" value={user} onChange={e => setUser(e.target.value)} required/>
        <button className="primary-button">Invite</button>
        <p role="alert">{error}</p>
      </form>
    </ModalDialog>
  );
}

function Devices({
  client,displayName,onDisplayNameChange,close,logout,
}:{
  client: MatrixClient;
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  close: () => void;
  logout: (all?: boolean) => Promise<void>;
}){
  const [devices,setDevices]=useState<{device_id:string;display_name?:string;last_seen_ts?:number}[]>([]),
        [nameDraft,setNameDraft]=useState(displayName),
        [nameStatus,setNameStatus]=useState(''),
        [password,setPassword]=useState(''),
        [newPassword,setNewPassword]=useState(''),
        [error,setError]=useState(''),
        [sso,setSso]=useState(false);

  const auth = {type: 'm.login.password', identifier: {type: 'm.id.user', user: client.getUserId()!}, password};
  const load = () => client.getDevices().then(r => setDevices(r.devices));
  useEffect(() => {
    void fetch('/api/config').then(r => r.json()).then(c => setSso(c.ssoEnabled)).catch(() => {});
    void load().catch(() => setError('Could not load devices.'));
  }, []);

  async function run(f: () => Promise<unknown>) {
    try { setError(''); await f(); await load(); }
    catch { setError('Action failed. Check authentication and your connection.'); }
    finally { setPassword(''); setNewPassword(''); }
  }

  async function saveDisplayName(e: FormEvent) {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    setNameStatus('');
    try {
      await client.setDisplayName(trimmed);
      onDisplayNameChange(trimmed);
      setNameStatus('Display name updated.');
    } catch {
      setError('Could not update display name.');
    }
  }

  return (
    <ModalDialog title="Devices & account" onClose={close}>
      <p>{client.getUserId()}</p>
      <form onSubmit={saveDisplayName} className="display-name-form">
        <label className="modal-label" htmlFor="profile-display-name">Display name</label>
        <div className="copy-row">
          <input id="profile-display-name" className="modal-input" value={nameDraft} onChange={e => setNameDraft(e.target.value)} maxLength={100}/>
          <button type="submit" disabled={!nameDraft.trim()}>Save</button>
        </div>
        {nameStatus && <small role="status">{nameStatus}</small>}
      </form>
      <p>Verify each new device. Revoking a device prevents future access; previously downloaded messages and keys cannot be erased.</p>
      {devices.map(d => (
        <div className="device" key={d.device_id}>
          <strong>{d.display_name || d.device_id}</strong>
          <small>{d.device_id}{d.device_id === client.getDeviceId() ? ' · This device' : ''}</small>
          {d.device_id !== client.getDeviceId() && (
            <>
              <button onClick={() => void run(() => beginVerification(client.getCrypto()!.requestDeviceVerification(client.getUserId()!, d.device_id)))}>Verify</button>
              <button disabled={!password && !sso} onClick={() => void run(async () => {
                try { await client.deleteDevice(d.device_id, auth); }
                catch (e) {
                  const session = (e as {data?: {session?: string}}).data?.session;
                  if (!session) throw e;
                  if (!password && sso) { await ssoUia(client, session); await client.deleteDevice(d.device_id, {session}); }
                  else await client.deleteDevice(d.device_id, {...auth, session});
                }
              })}>Revoke</button>
            </>
          )}
        </div>
      ))}
      <label className="modal-label" htmlFor="current-password">Current password for device revocation or password change</label>
      <input id="current-password" className="modal-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}/>
      <label className="modal-label" htmlFor="new-password">New password</label>
      <input id="new-password" className="modal-input" type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)}/>
      <button disabled={!password || newPassword.length < 12} onClick={() => void run(async () => {
        try { await client.setPassword(auth, newPassword, false); }
        catch (e) {
          const session = (e as {data?: {session?: string}}).data?.session;
          if (!session) throw e;
          await client.setPassword({...auth, session}, newPassword, false);
        }
      })}>Change password</button>
      <button onClick={() => void run(async () => { if ('Notification' in window) await Notification.requestPermission(); })}>Enable generic notifications</button>
      <p>Notifications work while Relay is running.</p>
      <div className="account-actions">
        <button onClick={() => void run(() => logout())}>Sign out this device</button>
        <button onClick={() => { if (confirm('Sign out all devices? Keep your recovery key to restore history.')) void run(() => logout(true)); }}>Sign out all devices</button>
      </div>
      <p role="alert">{error}</p>
    </ModalDialog>
  );
}
