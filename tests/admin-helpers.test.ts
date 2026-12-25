import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditCategoryFor,
  filterAuditRecords,
  formatAuditAction,
  invitationCreditSummary,
  MEMBER_INVITATION_LIMIT,
  reauthRemainingSeconds,
  storageSummary,
  type AuditRecord,
  type InvitationRow,
} from '../client/admin-helpers.js';

const invite = (id: string, creator: string, state: string): InvitationRow => ({
  id,
  creator,
  state,
  expires_at: '2026-12-31T00:00:00.000Z',
});

test('invitationCreditSummary calculates member credits and admin totals accurately', () => {
  assert.deepEqual(invitationCreditSummary([], '@alice:local', 'member'), {
    role: 'member',
    used: 0,
    reserved: 0,
    redeemed: 0,
    remaining: MEMBER_INVITATION_LIMIT,
    limit: MEMBER_INVITATION_LIMIT,
    activeOrgCount: 0,
  });

  const rows: InvitationRow[] = [
    invite('1', '@alice:local', 'active'),
    invite('2', '@alice:local', 'creating'),
    invite('3', '@alice:local', 'redeemed'),
    invite('4', '@alice:local', 'revoked'),
    invite('5', '@alice:local', 'expired'),
    invite('6', '@bob:local', 'active'),
    invite('7', '@bob:local', 'revoking'),
  ];

  // Alice has 2 reserved (active, creating) + 1 redeemed = 3 used (0 remaining); revoked/expired do not consume credits.
  assert.deepEqual(invitationCreditSummary(rows, '@alice:local', 'member'), {
    role: 'member',
    used: 3,
    reserved: 2,
    redeemed: 1,
    remaining: 0,
    limit: 3,
    activeOrgCount: 3, // ids 1, 2, 6
  });

  // Bob has 1 reserved (revoking) + 1 active = 2 used (1 remaining).
  assert.deepEqual(invitationCreditSummary(rows, '@bob:local', 'member'), {
    role: 'member',
    used: 2,
    reserved: 2,
    redeemed: 0,
    remaining: 1,
    limit: 3,
    activeOrgCount: 3,
  });

  // Admin has unlimited invitations (remaining: null).
  assert.deepEqual(invitationCreditSummary(rows, '@alice:local', 'admin'), {
    role: 'admin',
    used: 3,
    reserved: 2,
    redeemed: 1,
    remaining: null,
    limit: 3,
    activeOrgCount: 3,
  });
});

test('audit formatting, categorization, and filtering work across fields', () => {
  assert.equal(formatAuditAction('authentication.succeeded'), 'Sign-in succeeded');
  assert.equal(formatAuditAction('custom.unknown'), 'custom.unknown');

  assert.equal(auditCategoryFor('authentication.failed'), 'auth');
  assert.equal(auditCategoryFor('admin.sso.reauthenticated'), 'auth');
  assert.equal(auditCategoryFor('device.revoked'), 'auth');
  assert.equal(auditCategoryFor('invitation.created'), 'invitations');
  assert.equal(auditCategoryFor('role.admin'), 'employees');
  assert.equal(auditCategoryFor('offboarding.started'), 'employees');
  assert.equal(auditCategoryFor('password.recovery.issued'), 'employees');
  assert.equal(auditCategoryFor('storage.quota.changed'), 'policy');
  assert.equal(auditCategoryFor('invitation.policy.changed'), 'policy');

  const records: AuditRecord[] = [
    {id: 1, actor: '@admin:local', action: 'role.admin', target: '@alice:local', created_at: '2026-12-25T10:00:00Z'},
    {id: 2, actor: '@alice:local', action: 'authentication.succeeded', target: '@alice:local', created_at: '2026-12-25T10:01:00Z'},
    {id: 3, actor: '@admin:local', action: 'invitation.created', target: 'inv-1', created_at: '2026-12-25T10:02:00Z'},
    {id: 4, actor: '@admin:local', action: 'storage.quota.changed', target: null, created_at: '2026-12-25T10:03:00Z'},
  ];

  assert.deepEqual(filterAuditRecords(records, {search: '', category: 'all'}).map(r => r.id), [1, 2, 3, 4]);
  assert.deepEqual(filterAuditRecords(records, {search: '', category: 'auth'}).map(r => r.id), [2]);
  assert.deepEqual(filterAuditRecords(records, {search: 'sign-in', category: 'all'}).map(r => r.id), [2]);
  assert.deepEqual(filterAuditRecords(records, {search: 'inv-1', category: 'invitations'}).map(r => r.id), [3]);
  assert.deepEqual(filterAuditRecords(records, {search: '@admin', category: 'policy'}).map(r => r.id), [4]);
});

test('storageSummary and reauthRemainingSeconds handle normal and boundary inputs', () => {
  assert.deepEqual(storageSummary(85899345920, 21474836480), {
    maxGiB: 80,
    reservedGiB: 20,
    percentUsed: 25,
  });
  assert.deepEqual(storageSummary('0', '100'), {
    maxGiB: 0,
    reservedGiB: 100 / 1073741824,
    percentUsed: 0,
  });
  assert.deepEqual(storageSummary(100, 250).percentUsed, 100);

  assert.equal(reauthRemainingSeconds(null, 1000), 0);
  assert.equal(reauthRemainingSeconds(5000, 6000), 0);
  assert.equal(reauthRemainingSeconds(5500, 1000), 5);
});
