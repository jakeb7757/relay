#!/usr/bin/env python3
"""Generate fresh deployment secrets; refuse to overwrite an installation."""
import argparse
import json
import os
import re
import secrets
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('server_name')
parser.add_argument('--origin')
args=parser.parse_args()
if not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?', args.server_name):
    parser.error('Use a DNS hostname without a scheme, path, or port')
origin=args.origin or 'https://'+args.server_name
if origin not in ('https://'+args.server_name, 'http://localhost:3000'):
    parser.error('Origin must be https://server_name or http://localhost:3000 for development')
base=Path('deploy/generated')
if base.exists() or Path('deploy/.env').exists():
    parser.error('Configuration exists; refusing to replace secrets')
os.umask(0o077)
base.mkdir(parents=True)
pg,relay_db,synapse_db,secret,registration,macaroon=(secrets.token_hex(32) for _ in range(6))
Path('deploy/.env').write_text(f'''RELAY_ORIGIN={origin}
MATRIX_SERVER_NAME={args.server_name}
POSTGRES_PASSWORD={pg}
DATABASE_URL=postgresql://relay:{relay_db}@postgres:5432/relay
RELAY_SECRET={secret}
SYNAPSE_ADMIN_TOKEN=replace-with-dedicated-service-token
TRUSTED_PROXIES=
RELAY_BIND=127.0.0.1
''')
(base/'init.sql').write_text(f'''CREATE ROLE synapse LOGIN PASSWORD '{synapse_db}';
CREATE ROLE relay LOGIN PASSWORD '{relay_db}';
CREATE DATABASE synapse OWNER synapse ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;
CREATE DATABASE relay OWNER relay ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;
REVOKE ALL ON DATABASE synapse FROM PUBLIC;
REVOKE ALL ON DATABASE relay FROM PUBLIC;
''')
# JSON is valid YAML and avoids handwritten escaping of configuration values.
config={
 'server_name':args.server_name,'public_baseurl':origin+'/', 'report_stats':False,
 'pid_file':'/tmp/homeserver.pid', 'signing_key_path':'/data/keys/signing.key',
 'macaroon_secret_key':macaroon,'registration_shared_secret':registration,
 'listeners':[{'port':8008,'type':'http','tls':False,'x_forwarded':True,'bind_addresses':['0.0.0.0'],'resources':[{'names':['client'],'compress':False}]}],
 'database':{'name':'psycopg2','args':{'user':'synapse','password':synapse_db,'database':'synapse','host':'postgres','cp_min':5,'cp_max':10}},
 'modules':[{'module':'relay_policy.RelayPolicy','config':{'server_name':args.server_name,'relay_url':'http://relay:3000','secret':secret}}],
 'enable_registration':True,'registration_requires_token':True,'enable_registration_without_verification':False,
 'allow_guest_access':False,'allow_public_rooms_without_auth':False,'allow_public_rooms_over_federation':False,
 'federation_domain_whitelist':[],'trusted_key_servers':[], 'suppress_key_server_warning':True,
 'enable_metrics':False,'enable_search':False,'url_preview_enabled':False,'enable_3pid_lookup':False,'default_identity_server':'',
 'media_store_path':'/data/media_store','max_upload_size':'25M','max_image_pixels':'16M',
 'rc_login':{'address':{'per_second':0.1,'burst_count':5},'account':{'per_second':0.1,'burst_count':5},'failed_attempts':{'per_second':0.1,'burst_count':5}},
 'rc_registration':{'per_second':0.01,'burst_count':3},'rc_message':{'per_second':2,'burst_count':20},
 'login_via_existing_session':{'enabled':True,'require_ui_auth':True,'token_timeout':'1m'},
 'ui_auth':{'session_timeout':'0s'},
 'session_lifetime':'30d','refreshable_access_token_lifetime':'15m','nonrefreshable_access_token_lifetime':'12h','refresh_token_lifetime':'30d',
 'password_config':{'enabled':True,'policy':{'enabled':True,'minimum_length':12}},
 'log_config':'/data/log.config',
}
(base/'homeserver.yaml').write_text(json.dumps(config,indent=2)+'\n')
(base/'log.config').write_text('''version: 1
handlers:
  discard:
    class: logging.NullHandler
root:
  level: WARNING
  handlers: [discard]
disable_existing_loggers: true
''')
for path in base.iterdir():
    path.chmod(0o644)  # Parent directory is 0700; container users must read individually mounted files.
print('Created deploy/.env and deploy/generated. Keep these secrets private. Complete service-account bootstrap in docs/operations.md.')
