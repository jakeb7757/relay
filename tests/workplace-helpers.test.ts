import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalIndex} from '../client/search-core.js';
import {
  avatarColor,
  classifyRoom,
  displayNameForUser,
  getUserPowerLevel,
  highlightMatch,
  localpart,
  parseMentionQuery,
  renderSegments,
  userCan,
  type RoomLike,
} from '../client/room-helpers.js';

function fakeRoom(opts: {
  roomId: string;
  state?: Record<string, Record<string, unknown>>;
  dmInviter?: string;
  joined?: number;
  invited?: number;
  members?: Record<string, string>;
}): RoomLike {
  const state = opts.state || {};
  return {
    roomId: opts.roomId,
    currentState: {
      getStateEvents(type: string) {
        return state[type] ? {getContent: () => state[type]} : null;
      },
    },
    getDMInviter: () => opts.dmInviter,
    getJoinedMemberCount: () => opts.joined ?? 2,
    getInvitedMemberCount: () => opts.invited ?? 0,
    getMember: (userId: string) => (opts.members?.[userId] ? {name: opts.members[userId]} : null),
  };
}

test('LocalIndex supports cross-room search, room scoping, stats, and clearing', () => {
  const index = new LocalIndex();
  index.replace('!a:local', [
    {id: '$1', room: '!a:local', body: 'Quarterly budget review', timestamp: 200, sender: 'Alice'},
    {id: '$2', room: '!a:local', body: 'Lunch plans', timestamp: 100, sender: 'Bob'},
  ]);
  index.replace('!b:local', [
    {id: '$3', room: '!b:local', body: 'Budget approved', timestamp: 300, sender: 'Carol', threadId: '$root'},
  ]);

  assert.deepEqual(index.search('!a:local', 'budget').map(e => e.id), ['$1']);
  assert.deepEqual(index.search(null, 'budget').map(e => e.id), ['$1', '$3']);
  assert.deepEqual(index.search('*', 'budget').map(e => e.id), ['$1', '$3']);
  assert.equal(index.search('*', '   ').length, 0);

  assert.deepEqual(index.stats('!a:local'), {count: 2, earliestTimestamp: 100});
  assert.deepEqual(index.stats(null), {count: 3, earliestTimestamp: 100});

  index.replace('!a:local', []);
  assert.deepEqual(index.search(null, 'budget').map(e => e.id), ['$3']);
  assert.deepEqual(index.stats(null), {count: 1, earliestTimestamp: 300});
});

test('classifyRoom distinguishes company, private, and direct rooms', () => {
  const company = fakeRoom({
    roomId: '!pub:local',
    state: {'m.room.join_rules': {join_rule: 'public'}, 'm.room.name': {name: 'General'}},
    joined: 25,
  });
  const priv = fakeRoom({
    roomId: '!priv:local',
    state: {'m.room.join_rules': {join_rule: 'invite'}, 'm.room.name': {name: 'Leadership'}},
    joined: 4,
  });
  const dmFromAccountData = fakeRoom({
    roomId: '!dm1:local',
    state: {'m.room.join_rules': {join_rule: 'invite'}, 'm.room.name': {name: 'Alice'}},
    joined: 2,
  });
  const dmFromFallback = fakeRoom({
    roomId: '!dm2:local',
    state: {'m.room.join_rules': {join_rule: 'invite'}},
    joined: 2,
  });
  const dmFromInviter = fakeRoom({
    roomId: '!dm3:local',
    state: {'m.room.join_rules': {join_rule: 'invite'}, 'm.room.name': {name: 'Invite'}},
    dmInviter: '@bob:local',
    joined: 1,
  });

  const directIds = new Set(['!dm1:local']);
  assert.equal(classifyRoom(company, directIds), 'company');
  assert.equal(classifyRoom(priv, directIds), 'private');
  assert.equal(classifyRoom(dmFromAccountData, directIds), 'direct');
  assert.equal(classifyRoom(dmFromFallback, directIds), 'direct');
  assert.equal(classifyRoom(dmFromInviter, directIds), 'direct');
});

test('userCan enforces Matrix power levels for room settings and moderation', () => {
  const room = fakeRoom({
    roomId: '!r:local',
    state: {
      'm.room.power_levels': {
        users_default: 0,
        state_default: 50,
        kick: 50,
        ban: 50,
        invite: 25,
        events: {'m.room.name': 100},
        users: {'@owner:local': 100, '@mod:local': 50, '@peer:local': 50},
      },
    },
  });

  assert.equal(getUserPowerLevel(room, '@owner:local'), 100);
  assert.equal(getUserPowerLevel(room, '@mod:local'), 50);
  assert.equal(getUserPowerLevel(room, '@member:local'), 0);

  assert.equal(userCan(room, '@owner:local', 'name'), true);
  assert.equal(userCan(room, '@mod:local', 'name'), false);
  assert.equal(userCan(room, '@mod:local', 'topic'), true);
  assert.equal(userCan(room, '@member:local', 'topic'), false);
  assert.equal(userCan(room, '@member:local', 'invite'), false);
  assert.equal(userCan(room, '@mod:local', 'invite'), true);

  // Kick/ban require strictly higher power level and cannot target self.
  assert.equal(userCan(room, '@owner:local', 'kick', '@mod:local'), true);
  assert.equal(userCan(room, '@owner:local', 'kick', '@owner:local'), false);
  assert.equal(userCan(room, '@mod:local', 'kick', '@member:local'), true);
  assert.equal(userCan(room, '@mod:local', 'kick', '@peer:local'), false);
  assert.equal(userCan(room, '@mod:local', 'ban', '@owner:local'), false);
  assert.equal(userCan(room, '@member:local', 'kick', '@other:local'), false);
});

test('mention parsing, safe segment rendering, and search highlighting work properly', () => {
  assert.deepEqual(parseMentionQuery('hi @ali', 7), {start: 3, end: 7, query: 'ali'});
  assert.deepEqual(parseMentionQuery('@', 1), {start: 0, end: 1, query: ''});
  assert.equal(parseMentionQuery('email@example.com', 17), null);
  assert.equal(parseMentionQuery('hello world', 11), null);

  const labels = new Map([['@alice:relay.test', 'Alice Smith']]);
  assert.deepEqual(renderSegments('Ping @alice:relay.test and @bob:relay.test!', labels), [
    {type: 'text', text: 'Ping '},
    {type: 'mention', text: '@Alice Smith', userId: '@alice:relay.test'},
    {type: 'text', text: ' and '},
    {type: 'mention', text: '@bob', userId: '@bob:relay.test'},
    {type: 'text', text: '!'},
  ]);

  assert.deepEqual(highlightMatch('Budget review for budget', 'BUDGET'), [
    {text: 'Budget', match: true},
    {text: ' review for ', match: false},
    {text: 'budget', match: true},
  ]);
  assert.deepEqual(highlightMatch('Plain text', ''), [{text: 'Plain text', match: false}]);

  assert.equal(localpart('@alice:relay.test'), 'alice');
  assert.equal(displayNameForUser(fakeRoom({roomId: '!r:local', members: {'@alice:relay.test': 'Alice'}}), '@alice:relay.test'), 'Alice');
  assert.equal(displayNameForUser(fakeRoom({roomId: '!r:local'}), '@bob:relay.test'), 'bob');
  assert.equal(avatarColor('@alice:relay.test'), avatarColor('@alice:relay.test'));
});
