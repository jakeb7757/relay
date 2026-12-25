import {ssoUia} from './uia';
import {useEffect,useId,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import type {MatrixClient} from 'matrix-js-sdk';
import {ModalDialog} from './ModalDialog';
import {CopyButton} from './CopyButton';
import {
  filterAuditRecords,formatAuditAction,reauthRemainingSeconds,storageSummary,
  type AuditCategory,type AuditRecord,
} from './admin-helpers';

type AdminTab = 'overview' | 'employees' | 'audit';
interface EmployeeRow {user_id:string;role:string;status:string;created_at?:string;}
interface HealthState {database:string;homeserver:string;checkedAt:string;}

const TAB_ORDER: {id:AdminTab;label:string}[] = [
  {id:'overview',label:'Overview & Health'},
  {id:'employees',label:'Employees'},
  {id:'audit',label:'Audit log'},
];

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2,'0')}s`;
}

export function Admin({client,close}:{client:MatrixClient;close:()=>void}) {
  const baseId = useId();
  const auditCaptionId = `${baseId}-audit-caption`;
  const tabRefs = useRef<Record<AdminTab, HTMLButtonElement | null>>({overview:null,employees:null,audit:null});

  const [activeTab,setActiveTab] = useState<AdminTab>('overview');
  const [employees,setEmployees] = useState<EmployeeRow[]>([]);
  const [auditRows,setAuditRows] = useState<AuditRecord[]>([]);
  const [health,setHealth] = useState<HealthState | null>(null);
  const [healthError,setHealthError] = useState('');
  const [password,setPassword] = useState('');
  const [proof,setProof] = useState('');
  const [proofExpiresAt,setProofExpiresAt] = useState<number | null>(null);
  const [nowMs,setNowMs] = useState(() => Date.now());
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const [recovery,setRecovery] = useState('');
  const [paused,setPaused] = useState(true);
  const [memberInvites,setMemberInvites] = useState(false);
  const [sso,setSso] = useState(false);
  const [quota,setQuota] = useState('80');
  const [storageRaw,setStorageRaw] = useState<{max:number|string;reserved:number|string}>({max:85899345920,reserved:0});

  const [employeeQuery,setEmployeeQuery] = useState('');
  const [employeeStatus,setEmployeeStatus] = useState<'all'|'active'|'offboarding'|'inactive'>('all');
  const [auditQuery,setAuditQuery] = useState('');
  const [auditCategory,setAuditCategory] = useState<AuditCategory>('all');

  const remaining = reauthRemainingSeconds(proofExpiresAt, nowMs);

  useEffect(() => {
    if (!proofExpiresAt) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (reauthRemainingSeconds(proofExpiresAt, current) === 0) {
        setProof('');
        setProofExpiresAt(null);
        setStatus('Fresh authentication expired. Authenticate again for sensitive actions.');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [proofExpiresAt]);

  async function api(path:string, method='GET', body?:unknown) {
    const r = await fetch('/api/admin/'+path, {
      method,
      headers:{Authorization:`Bearer ${client.getAccessToken()}`,'Content-Type':'application/json','X-Relay-Reauth':proof},
      body:body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error('Administration request rejected. Check your role, fresh authentication, and service health.');
    return r.json();
  }

  async function loadHealth() {
    setHealthError('');
    try {
      const data = await api('health');
      setHealth({
        database:data.database === 'up' ? 'up' : 'down',
        homeserver:data.homeserver === 'up' ? 'up' : 'down',
        checkedAt:new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}),
      });
    } catch {
      setHealth({
        database:'down',
        homeserver:'down',
        checkedAt:new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}),
      });
      setHealthError('Service health check failed. Database or homeserver may be unavailable.');
    }
  }

  async function loadAudit() {
    const rows = await api('audit');
    setAuditRows(Array.isArray(rows) ? rows : []);
  }

  async function loadCore() {
    const [empRows, policy, storage] = await Promise.all([
      api('employees'),
      api('policy'),
      api('storage'),
    ]);
    setEmployees(Array.isArray(empRows) ? empRows : []);
    setPaused(policy.invitations_paused);
    setMemberInvites(policy.member_invitations);
    setStorageRaw({max:storage.max_storage_bytes,reserved:storage.reserved_bytes});
    setQuota(String(Number(storage.max_storage_bytes) / 1073741824));
  }

  useEffect(() => {
    void fetch('/api/config').then(r => r.json()).then(c => setSso(c.ssoEnabled)).catch(() => {});
    void loadCore().catch(() => setStatus('Could not load organization data.'));
    void loadHealth();
    void loadAudit().catch(() => setStatus('Could not load audit log.'));
  }, []);

  async function run(action:() => Promise<void>) {
    setBusy(true);
    setStatus('');
    try {
      await action();
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function applyReauth(nextProof:string, expiresIn?:number) {
    const ttlSeconds = typeof expiresIn === 'number' && expiresIn > 0 ? expiresIn : 300;
    const now = Date.now();
    setProof(nextProof);
    setNowMs(now);
    setProofExpiresAt(now + ttlSeconds * 1000);
    setPassword('');
    setStatus('Authenticated for five minutes.');
  }

  function onTabKeyDown(e:KeyboardEvent<HTMLButtonElement>, index:number) {
    let nextIndex:number | null = null;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % TAB_ORDER.length;
    if (e.key === 'ArrowLeft') nextIndex = (index - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    if (e.key === 'Home') nextIndex = 0;
    if (e.key === 'End') nextIndex = TAB_ORDER.length - 1;
    if (nextIndex === null) return;
    e.preventDefault();
    const nextTab = TAB_ORDER[nextIndex].id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  const storage = storageSummary(storageRaw.max, storageRaw.reserved);
  const activeCount = employees.filter(e => e.status === 'active').length;
  const adminCount = employees.filter(e => e.status === 'active' && e.role === 'admin').length;
  const inactiveCount = employees.filter(e => e.status !== 'active').length;

  const filteredEmployees = useMemo(() => {
    const q = employeeQuery.trim().toLocaleLowerCase();
    return employees.filter(e => {
      if (employeeStatus !== 'all' && e.status !== employeeStatus) return false;
      if (!q) return true;
      return e.user_id.toLocaleLowerCase().includes(q) || e.role.toLocaleLowerCase().includes(q);
    });
  }, [employees, employeeQuery, employeeStatus]);

  const filteredAudit = useMemo(
    () => filterAuditRecords(auditRows, {search:auditQuery,category:auditCategory}),
    [auditRows, auditQuery, auditCategory],
  );

  return (
    <ModalDialog title="Organization" onClose={close}>
      <p>Organization roles do not grant conversation membership or encryption keys.</p>

      <div className={`reauth-bar ${proof ? 'active' : ''}`}>
        {proof && remaining > 0 ? (
          <div className="reauth-active-row">
            <span className="status-badge ok" role="status">Authenticated · {formatCountdown(remaining)} left</span>
            <button type="button" onClick={() => {setProof('');setProofExpiresAt(null);setStatus('Fresh authentication cleared.');}}>Lock</button>
          </div>
        ) : (
          <div className="reauth-controls">
            <form onSubmit={e => {
              e.preventDefault();
              void run(async () => {
                const result = await api('reauth','POST',{password});
                applyReauth(result.proof, result.expiresIn);
              });
            }}>
              <label htmlFor="admin-password">Confirm password for sensitive actions</label>
              <div className="copy-row">
                <input id="admin-password" className="modal-input" type="password" value={password} autoComplete="current-password" onChange={e => setPassword(e.target.value)}/>
                <button className="primary-button reauth-submit" disabled={busy || !password}>Authenticate</button>
              </div>
            </form>
            {sso && (
              <button type="button" disabled={busy} onClick={() => void run(async () => {
                async function request(session?:string) {
                  return fetch('/api/admin/reauth/sso',{
                    method:'POST',
                    headers:{Authorization:`Bearer ${client.getAccessToken()}`,'Content-Type':'application/json'},
                    body:JSON.stringify(session ? {session} : {}),
                  });
                }
                let response = await request();
                let data = await response.json();
                if (response.status === 401 && data.session) {
                  await ssoUia(client, data.session);
                  response = await request(data.session);
                  data = await response.json();
                }
                if (!response.ok || !data.proof) throw new Error('Provider authentication failed');
                applyReauth(data.proof, data.expiresIn);
              })}>Authenticate with your provider</button>
            )}
          </div>
        )}
      </div>

      <p role="status" className="admin-status">{status}</p>

      <div className="admin-tabs" role="tablist" aria-label="Organization sections">
        {TAB_ORDER.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          const badge = tab.id === 'employees' ? employees.length : tab.id === 'audit' ? auditRows.length : null;
          return (
            <button
              key={tab.id}
              ref={el => {tabRefs.current[tab.id] = el;}}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={e => onTabKeyDown(e, index)}
            >
              {tab.label}{badge !== null ? ` (${badge})` : ''}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" aria-labelledby={`${baseId}-tab-overview`} hidden={activeTab !== 'overview'}>
        <div className="admin-panel-body">
          <div className="section-heading-row">
            <h2>Service health</h2>
            <button type="button" disabled={busy} onClick={() => void run(loadHealth)}>Refresh health</button>
          </div>
          <div className="health-grid">
            <div className="health-card">
              <strong>PostgreSQL database</strong>
              <span className={`status-badge ${health?.database === 'up' ? 'ok' : health ? 'down' : 'warn'}`}>
                {health ? (health.database === 'up' ? 'Up' : 'Unavailable') : 'Checking…'}
              </span>
            </div>
            <div className="health-card">
              <strong>Matrix Synapse</strong>
              <span className={`status-badge ${health?.homeserver === 'up' ? 'ok' : health ? 'down' : 'warn'}`}>
                {health ? (health.homeserver === 'up' ? 'Up' : 'Unavailable') : 'Checking…'}
              </span>
            </div>
          </div>
          {health?.checkedAt && <small className="muted-meta">Last checked at {health.checkedAt}</small>}
          {healthError && <p role="alert">{healthError}</p>}

          <div className="summary-grid" aria-label="Organization summary">
            <div className="summary-stat"><strong>{activeCount}</strong><span>Active</span></div>
            <div className="summary-stat"><strong>{adminCount}</strong><span>Admins</span></div>
            <div className="summary-stat"><strong>{inactiveCount}</strong><span>Offboarding / Inactive</span></div>
          </div>

          <fieldset>
            <legend>Invitation policy</legend>
            <label><input type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)}/> Pause all invitations</label>
            <label><input type="checkbox" checked={memberInvites} onChange={e => setMemberInvites(e.target.checked)}/> Allow three lifetime invitations per member</label>
            <button disabled={busy || !proof} onClick={() => void run(async () => {
              await api('policy','PUT',{invitationsPaused:paused,memberInvitations:memberInvites});
              setStatus('Invitation policy saved.');
              await loadAudit().catch(() => {});
            })}>Save policy</button>
          </fieldset>

          <fieldset>
            <legend>Encrypted media storage</legend>
            <p>{storage.reservedGiB.toFixed(2)} GiB / {storage.maxGiB.toFixed(0)} GiB uploaded or reserved ({storage.percentUsed}%), including interrupted uploads.</p>
            <progress className="storage-progress" value={storage.percentUsed} max={100} aria-label="Encrypted media storage used"/>
            <label className="modal-label" htmlFor={`${baseId}-quota`}>Quota in GiB</label>
            <div className="copy-row">
              <input id={`${baseId}-quota`} className="modal-input" type="number" min="1" max="10240" value={quota} onChange={e => setQuota(e.target.value)}/>
              <button disabled={busy || !proof} onClick={() => void run(async () => {
                await api('storage','PUT',{maxBytes:Math.floor(Number(quota)*1073741824)});
                await loadCore();
                await loadAudit().catch(() => {});
                setStatus('Storage quota updated.');
              })}>Save quota</button>
            </div>
          </fieldset>
        </div>
      </div>

      <div role="tabpanel" aria-labelledby={`${baseId}-tab-employees`} hidden={activeTab !== 'employees'}>
        <div className="admin-panel-body">
          <div className="filter-row">
            <input
              aria-label="Find employee by Matrix ID"
              placeholder="Find employee by Matrix ID…"
              value={employeeQuery}
              onChange={e => setEmployeeQuery(e.target.value)}
            />
            <select
              aria-label="Filter employees by status"
              value={employeeStatus}
              onChange={e => setEmployeeStatus(e.target.value as 'all'|'active'|'offboarding'|'inactive')}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="offboarding">Offboarding</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          {recovery && (
            <div className="recovery-output">
              <label className="modal-label" htmlFor="recovery-link">Private password-recovery link · expires in 30 minutes</label>
              <div className="copy-row">
                <input id="recovery-link" className="modal-input" readOnly value={recovery}/>
                <CopyButton value={recovery} label="Copy recovery link"/>
              </div>
            </div>
          )}

          {filteredEmployees.length === 0 ? (
            <p className="empty-inline">No employees match the current filter.</p>
          ) : (
            <ul className="employee-list">
              {filteredEmployees.map(user => (
                <li key={user.user_id}>
                  <strong>{user.user_id}</strong>
                  <span className="employee-meta">
                    <span className={`state-badge ${user.status === 'active' ? 'state-active' : user.status === 'offboarding' ? 'state-warn' : 'state-revoked'}`}>
                      {user.status}
                    </span>
                    <span>{user.role}</span>
                    {user.created_at && <small>Added {new Date(user.created_at).toLocaleDateString()}</small>}
                  </span>
                  <button disabled={busy || !proof || user.status !== 'active'} onClick={() => void run(async () => {
                    await api(`employees/${encodeURIComponent(user.user_id)}/role`,'PUT',{role:user.role === 'admin' ? 'member' : 'admin'});
                    await loadCore();
                    await loadAudit().catch(() => {});
                  })}>Make {user.role === 'admin' ? 'member' : 'administrator'}</button>
                  {user.status === 'inactive' && (
                    <button disabled={busy || !proof} onClick={() => void run(async () => {
                      await api(`employees/${encodeURIComponent(user.user_id)}/reactivate`,'POST',{});
                      setStatus('Reactivated as a member. Issue a new password recovery link; restore SSO subject mapping explicitly if needed.');
                      await loadCore();
                      await loadAudit().catch(() => {});
                    })}>Reactivate</button>
                  )}
                  <button disabled={busy || !proof || user.status !== 'active'} onClick={() => void run(async () => {
                    const result = await api(`employees/${encodeURIComponent(user.user_id)}/recovery`,'POST',{});
                    setRecovery(result.link);
                    await loadAudit().catch(() => {});
                  })}>Password recovery</button>
                  <button className="danger-link" disabled={busy || !proof || user.status === 'inactive'} onClick={() => {
                    if (window.confirm(`Revoke ${user.user_id}'s access and all sessions? Downloaded messages and keys cannot be erased.`)) {
                      void run(async () => {
                        await api(`employees/${encodeURIComponent(user.user_id)}/offboard`,'POST',{});
                        await loadCore();
                        await loadAudit().catch(() => {});
                      });
                    }
                  }}>Offboard</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div role="tabpanel" aria-labelledby={`${baseId}-tab-audit`} hidden={activeTab !== 'audit'}>
        <div className="admin-panel-body">
          <div className="section-heading-row">
            <p className="audit-note">Shows the latest 200 gateway authentication outcomes, device revocations, and management actions. Synapse-internal console changes are not recorded here.</p>
            <button type="button" disabled={busy} onClick={() => void run(loadAudit)}>Refresh log</button>
          </div>
          <div className="filter-row">
            <input
              aria-label="Filter audit log"
              placeholder="Filter by actor, action, or target…"
              value={auditQuery}
              onChange={e => setAuditQuery(e.target.value)}
            />
            <select
              aria-label="Filter audit log by category"
              value={auditCategory}
              onChange={e => setAuditCategory(e.target.value as AuditCategory)}
            >
              <option value="all">All events</option>
              <option value="auth">Authentication</option>
              <option value="invitations">Invitations</option>
              <option value="employees">Employees & roles</option>
              <option value="policy">Policy & storage</option>
            </select>
          </div>
          <div tabIndex={0} role="region" aria-labelledby={auditCaptionId} className="table-wrapper">
            <table className="audit-table">
              <caption id={auditCaptionId} className="visually-hidden">Organization audit log</caption>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Action</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Target</th>
                </tr>
              </thead>
              <tbody>
                {filteredAudit.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-inline">No audit entries match the current filter.</td>
                  </tr>
                ) : (
                  filteredAudit.map(entry => (
                    <tr key={String(entry.id)}>
                      <th scope="row">{new Date(entry.created_at).toLocaleString()}</th>
                      <td>
                        <span className="audit-action-label">{formatAuditAction(entry.action)}</span>
                        <small className="audit-action-raw">{entry.action}</small>
                      </td>
                      <td>{entry.actor}</td>
                      <td>{entry.target || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
