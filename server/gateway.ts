/** Explicitly permitted client endpoints. Never proxy Synapse administration. */
const id = '[^/]+';
const rules: [string, RegExp, boolean][] = [
  ['GET', /^\/_matrix\/client\/versions$/, true],
  ['GET|POST', /^\/_matrix\/client\/v3\/login$/, true],
  ['POST', /^\/_matrix\/client\/v3\/refresh$/, true],
  ['GET', /^\/_matrix\/client\/v3\/(sync|capabilities|pushrules\/)$/, false],
  ['GET|POST', /^\/_matrix\/client\/v3\/publicRooms$/, false],
  ['GET', /^\/_matrix\/client\/v3\/joined_rooms$/, false],
  ['POST', /^\/_matrix\/client\/v3\/(createRoom|logout|logout\/all)$/, false],
  ['GET', /^\/_matrix\/client\/v3\/account\/whoami$/, false],
  ['POST', /^\/_matrix\/client\/v3\/account\/password$/, false],
  ['GET|POST|PUT|DELETE', /^\/_matrix\/client\/v3\/keys\/(upload|query|claim|changes|device_signing\/upload|signatures\/upload|backup(?:\/.*)?)$/, false],
  ['GET|POST|PUT|DELETE', /^\/_matrix\/client\/v3\/room_keys\/(version(?:\/[^/]+)?|keys(?:\/[^/]+(?:\/[^/]+)?)?)$/, false],
  ['GET|PUT|DELETE', new RegExp(`^/_matrix/client/v3/devices(?:/${id})?$`), false],
  ['POST', /^\/_matrix\/client\/v3\/delete_devices$/, false],
  ['PUT', new RegExp(`^/_matrix/client/v3/sendToDevice/${id}/${id}$`), false],
  ['GET|POST', new RegExp(`^/_matrix/client/v3/user/${id}/filter(?:/${id})?$`), false],
  ['GET', new RegExp(`^/_matrix/client/v1/rooms/${id}/(?:relations/${id}(?:/${id}(?:/${id})?)?|threads)$`), false],
  ['GET|PUT', new RegExp(`^/_matrix/client/v3/user/${id}/(?:account_data/${id}|rooms/${id}/account_data/${id})$`), false],
  ['GET|PUT', new RegExp(`^/_matrix/client/v3/profile/${id}(?:/(?:displayname|avatar_url))?$`), false],
  ['POST', /^\/_matrix\/client\/v3\/user_directory\/search$/, false],
  ['POST', new RegExp(`^/_matrix/client/v3/join/${id}$`), false],
  ['GET|PUT|DELETE', new RegExp(`^/_matrix/client/v3/directory/room/${id}$`), false],
  ['GET', new RegExp(`^/_matrix/client/v3/rooms/${id}/(?:messages|members|joined_members|state|event/${id}|context/${id}|relations/${id}(?:/${id}(?:/${id})?)?|threads)$`), false],
  ['GET|PUT', new RegExp(`^/_matrix/client/v3/rooms/${id}/state/${id}(?:/[^/]*)?$`), false],
  ['PUT', new RegExp(`^/_matrix/client/v3/rooms/${id}/(?:send/${id}/${id}|redact/${id}/${id}|typing/${id})$`), false],
  ['POST', new RegExp(`^/_matrix/client/v3/rooms/${id}/(?:join|leave|forget|invite|kick|ban|unban|read_markers|receipt/${id}/${id})$`), false],
  ['GET', /^\/_matrix\/client\/v1\/media\/config$/, false],
  ['GET', new RegExp(`^/_matrix/client/v1/media/(?:download|thumbnail)/${id}/${id}$`), false],
  ['POST', /^\/_matrix\/media\/v3\/upload$/, false],
  ['GET', /^\/_matrix\/media\/v3\/config$/, false],
];
export function permitted(method: string, rawUrl: string): { anonymous: boolean } | null {
  const [path, query = ''] = rawUrl.split('?');
  if (/[\\\x00-\x20]/.test(rawUrl) || /%(?:2f|5c|2e|25|00)/i.test(path) || path.includes('..')) return null;
  if (new URLSearchParams(query).has('access_token') || new URLSearchParams(query).has('server_name')) return null;
  for (const [methods, pattern, anonymous] of rules) if (methods.split('|').includes(method) && pattern.test(path)) return {anonymous};
  return null;
}
