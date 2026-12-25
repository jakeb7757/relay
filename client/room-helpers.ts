export type RoomCategory = 'company' | 'private' | 'direct';

export interface RoomLike {
  roomId: string;
  currentState: {
    getStateEvents(type: string, stateKey: string): {getContent(): Record<string, unknown>} | null | undefined;
  };
  getDMInviter?(): string | undefined;
  getJoinedMemberCount?(): number;
  getInvitedMemberCount?(): number;
  getMember?(userId: string): {name?: string | null} | null | undefined;
}

const AVATAR_COLORS = ['yellow', 'lavender', 'peach', 'blue', 'green', 'pink'] as const;
export type AvatarColor = typeof AVATAR_COLORS[number];

export function avatarColor(seed: string): AvatarColor {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function localpart(userId: string): string {
  if (!userId) return '';
  return userId.startsWith('@') ? userId.slice(1).split(':')[0] : userId.split(':')[0];
}

export function displayNameForUser(room: RoomLike | null | undefined, userId: string): string {
  const name = room?.getMember?.(userId)?.name?.trim();
  return name || localpart(userId);
}

export function classifyRoom(room: RoomLike, directRoomIds: Set<string>): RoomCategory {
  if (directRoomIds.has(room.roomId) || room.getDMInviter?.()) return 'direct';
  const joinRule = room.currentState.getStateEvents('m.room.join_rules', '')?.getContent().join_rule;
  if (joinRule === 'public') return 'company';
  const hasName = !!room.currentState.getStateEvents('m.room.name', '')?.getContent().name;
  const memberCount = (room.getJoinedMemberCount?.() ?? 0) + (room.getInvitedMemberCount?.() ?? 0);
  if (!hasName && memberCount > 0 && memberCount <= 2) return 'direct';
  return 'private';
}

export function getUserPowerLevel(room: RoomLike | null | undefined, userId: string): number {
  const content = room?.currentState.getStateEvents('m.room.power_levels', '')?.getContent();
  if (!content) return 0;
  const users = content.users as Record<string, unknown> | undefined;
  if (users && typeof users[userId] === 'number') return users[userId];
  return typeof content.users_default === 'number' ? content.users_default : 0;
}

export type RoomAction = 'name' | 'topic' | 'kick' | 'ban' | 'invite';

export function userCan(
  room: RoomLike | null | undefined,
  userId: string,
  action: RoomAction,
  targetUserId?: string,
): boolean {
  if (!room || !userId) return false;
  const content = room.currentState.getStateEvents('m.room.power_levels', '')?.getContent() || {};
  const actorLevel = getUserPowerLevel(room, userId);
  const stateDefault = typeof content.state_default === 'number' ? content.state_default : 50;
  const events = (content.events as Record<string, unknown> | undefined) || {};

  if (action === 'name') {
    const req = typeof events['m.room.name'] === 'number' ? events['m.room.name'] : stateDefault;
    return actorLevel >= req;
  }
  if (action === 'topic') {
    const req = typeof events['m.room.topic'] === 'number' ? events['m.room.topic'] : stateDefault;
    return actorLevel >= req;
  }
  if (action === 'invite') {
    const req = typeof content.invite === 'number' ? content.invite : 0;
    return actorLevel >= req;
  }
  const req = typeof content[action] === 'number' ? (content[action] as number) : 50;
  if (actorLevel < req) return false;
  if (targetUserId !== undefined) {
    if (targetUserId === userId) return false;
    return actorLevel > getUserPowerLevel(room, targetUserId);
  }
  return true;
}

export function parseMentionQuery(text: string, cursor: number): {start: number; end: number; query: string} | null {
  const safeCursor = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, safeCursor);
  const match = before.match(/(?:^|\s)@([^\s@]*)$/);
  if (!match) return null;
  const query = match[1];
  const start = safeCursor - query.length - 1;
  return {start, end: safeCursor, query};
}

export interface TextSegment {
  type: 'text' | 'mention';
  text: string;
  userId?: string;
}

const MATRIX_ID_RE = /@[a-zA-Z0-9._=\-/]+:[a-zA-Z0-9.:-]+/g;

export function renderSegments(body: string, memberLabels: Map<string, string>): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  MATRIX_ID_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MATRIX_ID_RE.exec(body)) !== null) {
    if (match.index > last) segments.push({type: 'text', text: body.slice(last, match.index)});
    const userId = match[0];
    const label = memberLabels.get(userId) || localpart(userId);
    segments.push({type: 'mention', text: `@${label}`, userId});
    last = match.index + userId.length;
  }
  if (last < body.length) segments.push({type: 'text', text: body.slice(last)});
  if (!segments.length) segments.push({type: 'text', text: ''});
  return segments;
}

export function highlightMatch(text: string, query: string): {text: string; match: boolean}[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [{text, match: false}];
  const lower = text.toLocaleLowerCase();
  const parts: {text: string; match: boolean}[] = [];
  let idx = 0;
  while (idx < text.length) {
    const found = lower.indexOf(q, idx);
    if (found === -1) {
      parts.push({text: text.slice(idx), match: false});
      break;
    }
    if (found > idx) parts.push({text: text.slice(idx, found), match: false});
    parts.push({text: text.slice(found, found + q.length), match: true});
    idx = found + q.length;
  }
  return parts.length ? parts : [{text, match: false}];
}
