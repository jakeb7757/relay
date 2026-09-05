import pg from 'pg';
export const migration = `
CREATE TABLE IF NOT EXISTS employees (
 user_id text PRIMARY KEY, role text NOT NULL DEFAULT 'member' CHECK(role IN ('member','admin')),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','offboarding','inactive')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit (
 id bigserial PRIMARY KEY, actor text NOT NULL, action text NOT NULL, target text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS policy (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), invitations_paused boolean NOT NULL DEFAULT true,
 member_invitations boolean NOT NULL DEFAULT false
);
INSERT INTO policy(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS invitations (
 id uuid PRIMARY KEY, creator text NOT NULL REFERENCES employees(user_id), token_cipher text NOT NULL, token_hash text NOT NULL UNIQUE,
 state text NOT NULL CHECK(state IN ('creating','active','revoking','revoked','redeemed','expired')),
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 request_key uuid NOT NULL, UNIQUE(creator,request_key)
);
ALTER TABLE policy ADD COLUMN IF NOT EXISTS max_storage_bytes bigint NOT NULL DEFAULT 85899345920 CHECK(max_storage_bytes>=26214400);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS auth_provider text NOT NULL DEFAULT 'local' CHECK(auth_provider IN ('local','oidc'));
ALTER TABLE employees ADD COLUMN IF NOT EXISTS auth_subject text;
CREATE TABLE IF NOT EXISTS uploads (
 id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES employees(user_id), bytes bigint NOT NULL CHECK(bytes>0),
 state text NOT NULL CHECK(state IN ('reserved','complete')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS password_recovery (
 token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES employees(user_id),
 expires_at timestamptz NOT NULL, consumed_at timestamptz
);
CREATE TABLE IF NOT EXISTS fresh_auth (
 token_hash text PRIMARY KEY, user_id text NOT NULL, expires_at timestamptz NOT NULL
);`;
export function database(url: string, max=10) { return new pg.Pool({connectionString:url,max,connectionTimeoutMillis:5000,statement_timeout:10000}); }
export async function transaction<T>(pool: pg.Pool, fn: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try { await db.query('BEGIN'); const result = await fn(db); await db.query('COMMIT'); return result; }
  catch(e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}
