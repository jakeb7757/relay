export const MEMBER_INVITATION_LIMIT = 3;

export interface InvitationRow {
  id: string;
  creator: string;
  state: string;
  expires_at: string;
  created_at?: string;
}

export interface AuditRecord {
  id: number | string;
  actor: string;
  action: string;
  target: string | null;
  created_at: string;
}

export type AuditCategory = 'all' | 'auth' | 'invitations' | 'employees' | 'policy';

export interface InvitationCreditSummary {
  role: string;
  used: number;
  reserved: number;
  redeemed: number;
  remaining: number | null;
  limit: number;
  activeOrgCount: number;
}

export function invitationCreditSummary(
  rows: InvitationRow[],
  actorUserId: string,
  role: string,
): InvitationCreditSummary {
  const own = rows.filter(r => r.creator === actorUserId);
  const reserved = own.filter(r => r.state === 'creating' || r.state === 'active' || r.state === 'revoking').length;
  const redeemed = own.filter(r => r.state === 'redeemed').length;
  const used = reserved + redeemed;
  const activeOrgCount = rows.filter(r => r.state === 'creating' || r.state === 'active').length;
  return {
    role,
    used,
    reserved,
    redeemed,
    remaining: role === 'admin' ? null : Math.max(0, MEMBER_INVITATION_LIMIT - used),
    limit: MEMBER_INVITATION_LIMIT,
    activeOrgCount,
  };
}

const AUDIT_LABELS: Record<string, string> = {
  'authentication.succeeded': 'Sign-in succeeded',
  'authentication.failed': 'Sign-in failed',
  'admin.reauthenticated': 'Admin re-authenticated',
  'admin.sso.reauthenticated': 'Admin SSO re-authenticated',
  'invitation.created': 'Invitation created',
  'invitation.revoked': 'Invitation revoked',
  'invitation.policy.changed': 'Invitation policy changed',
  'employee.registered': 'Employee registered',
  'employee.reactivated': 'Employee reactivated',
  'role.admin': 'Role changed to administrator',
  'role.member': 'Role changed to member',
  'offboarding.started': 'Offboarding started',
  'offboarding.completed': 'Offboarding completed',
  'password.recovery.issued': 'Password recovery link issued',
  'password.recovery.completed': 'Password recovery completed',
  'storage.quota.changed': 'Storage quota changed',
  'device.revoked': 'Device revoked',
};

export function formatAuditAction(action: string): string {
  return AUDIT_LABELS[action] || action;
}

export function auditCategoryFor(action: string): Exclude<AuditCategory, 'all'> {
  if (
    action.startsWith('authentication.') ||
    (action.startsWith('admin.') && action.endsWith('reauthenticated')) ||
    action === 'device.revoked'
  ) {
    return 'auth';
  }
  if (action === 'invitation.created' || action === 'invitation.revoked') {
    return 'invitations';
  }
  if (
    action.startsWith('employee.') ||
    action.startsWith('role.') ||
    action.startsWith('offboarding.') ||
    action.startsWith('password.recovery.')
  ) {
    return 'employees';
  }
  return 'policy';
}

export function filterAuditRecords(
  records: AuditRecord[],
  opts: {search: string; category: AuditCategory},
): AuditRecord[] {
  const q = opts.search.trim().toLocaleLowerCase();
  return records.filter(record => {
    if (opts.category !== 'all' && auditCategoryFor(record.action) !== opts.category) return false;
    if (!q) return true;
    const label = formatAuditAction(record.action).toLocaleLowerCase();
    return (
      record.actor.toLocaleLowerCase().includes(q) ||
      record.action.toLocaleLowerCase().includes(q) ||
      label.includes(q) ||
      (record.target || '').toLocaleLowerCase().includes(q)
    );
  });
}

export function storageSummary(maxBytes: number | string, reservedBytes: number | string) {
  const max = Math.max(0, Number(maxBytes) || 0);
  const reserved = Math.max(0, Number(reservedBytes) || 0);
  const maxGiB = max / 1073741824;
  const reservedGiB = reserved / 1073741824;
  const rawPercent = max > 0 ? (reserved / max) * 100 : 0;
  const percentUsed = Math.min(100, Math.max(0, Math.round(rawPercent * 10) / 10));
  return {maxGiB, reservedGiB, percentUsed};
}

export function reauthRemainingSeconds(expiresAtMs: number | null, nowMs: number = Date.now()): number {
  if (!expiresAtMs) return 0;
  return Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
}
