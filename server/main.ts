import {configFromEnv} from './config.js';
import {database,migration} from './db.js';
import {buildApp} from './app.js';
const config=configFromEnv(), pool=database(config.databaseUrl), policyPool=database(config.databaseUrl,2);
await pool.query(migration);
const app=await buildApp(config,pool,true,policyPool);
await app.listen({port:config.port,host:config.host});
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>void app.close().then(()=>Promise.all([pool.end(),policyPool.end()])));
