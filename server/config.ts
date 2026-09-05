export interface Config {
  port: number; host: string; origin: string; synapse: string; serverName: string;
  databaseUrl: string; adminToken: string; secret: string; trustProxy: string[]; oidcOrigin?: string;
}
export function configFromEnv(env = process.env): Config {
  const required = (name: string) => { const v = env[name]; if (!v) throw new Error(`Missing ${name}`); return v; };
  const origin = new URL(required('RELAY_ORIGIN'));
  if (origin.protocol !== 'https:' && origin.hostname !== 'localhost') throw new Error('RELAY_ORIGIN requires HTTPS');
  const synapse = new URL(required('SYNAPSE_URL'));
  if (!['http:', 'https:'].includes(synapse.protocol) || synapse.username || synapse.password) throw new Error('Invalid SYNAPSE_URL');
  const secret = required('RELAY_SECRET');
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('RELAY_SECRET must be 32 random bytes in hex');
  return {port: Number(env.PORT || 3000), host: env.HOST || '127.0.0.1', origin: origin.origin,
    synapse: synapse.origin, serverName: required('MATRIX_SERVER_NAME'), databaseUrl: required('DATABASE_URL'),
    adminToken: required('SYNAPSE_ADMIN_TOKEN'), secret, oidcOrigin: env.OIDC_ISSUER ? new URL(env.OIDC_ISSUER).origin : undefined, trustProxy: (env.TRUSTED_PROXIES || '').split(',').filter(Boolean)};
}
