import {configFromEnv} from '../server/config.js';
import {synapseApi} from '../server/synapse.js';
import {database,migration,transaction} from '../server/db.js';
const config=configFromEnv(),user=process.argv[2],subject=process.env.OIDC_SUBJECT;
if(!config.oidcOrigin || !user || user.split(':').slice(1).join(':')!==config.serverName || !subject)throw new Error('Set OIDC_ISSUER and OIDC_SUBJECT; pass a new local Matrix ID.');
const api=synapseApi(config);
// Never attach an identity to an existing account or merge by email.
try{await api('/_synapse/admin/v2/users/'+encodeURIComponent(user));throw new Error('Existing account: automatic linking is forbidden');}catch(e){if(!(e instanceof Error && 'status' in e && e.status===404))throw e;}
await api('/_synapse/admin/v2/users/'+encodeURIComponent(user),'PUT',{admin:false,external_ids:[{auth_provider:'oidc-workplace',external_id:subject}]});
const db=database(config.databaseUrl);
try{await db.query(migration);await transaction(db,async tx=>{await tx.query("INSERT INTO employees(user_id,auth_provider,auth_subject) VALUES($1,'oidc',$2) ON CONFLICT(user_id) DO UPDATE SET auth_provider='oidc',auth_subject=$2",[user,subject]);await tx.query("INSERT INTO audit(actor,action,target) VALUES('console','employee.sso.provisioned',$1)",[user]);});}finally{await db.end();}
process.stdout.write('SSO employee provisioned by stable provider subject.\n');
