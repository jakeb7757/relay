import {configFromEnv} from '../server/config.js';
import {database,migration,transaction} from '../server/db.js';
import {synapseApi} from '../server/synapse.js';
const config=configFromEnv(), user=process.argv[2];
if(!user || user.split(':').slice(1).join(':') !== config.serverName) throw new Error('Usage: npm run bootstrap -- @employee:server-name');
const account=await synapseApi(config)(`/_synapse/admin/v2/users/${encodeURIComponent(user)}`);
if(account.admin || account.deactivated) throw new Error('Bootstrap requires an active, ordinary Matrix account');
const external=account.external_ids?.find((value:{auth_provider:string})=>value.auth_provider==='oidc-workplace');
const db=database(config.databaseUrl);
try {
 await db.query(migration);
 await transaction(db,async tx=>{
  await tx.query('SELECT pg_advisory_xact_lock(71001)');
  await tx.query("INSERT INTO employees(user_id,role,auth_provider,auth_subject) VALUES($1,'admin',$2,$3) ON CONFLICT(user_id) DO UPDATE SET role='admin',status='active',auth_provider=EXCLUDED.auth_provider,auth_subject=EXCLUDED.auth_subject",[user,external?'oidc':'local',external?.external_id||null]);
  await tx.query("INSERT INTO audit(actor,action,target) VALUES('console','admin.bootstrap',$1)",[user]);
 });
 process.stdout.write('Organization administrator assigned. No message keys were accessed.\n');
} finally {await db.end();}
