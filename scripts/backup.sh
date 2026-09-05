#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${RESTIC_REPOSITORY:?Set an encrypted off-host Restic repository}"
: "${RESTIC_PASSWORD_FILE:?Set the operator-managed Restic password file}"
command -v restic >/dev/null
command -v docker >/dev/null
cd "$(dirname "$0")/.."
compose=(docker compose --env-file deploy/.env -f deploy/compose.yaml)
stage=$(mktemp -d "${TMPDIR:-/tmp}/relay-backup.XXXXXXXX")
running=$("${compose[@]}" ps --status running --services)
restart=()
for service in relay synapse; do
  if [[ $'\n'"$running"$'\n' == *$'\n'"$service"$'\n'* ]]; then restart+=("$service"); fi
done
resume() { if ((${#restart[@]})); then "${compose[@]}" start "${restart[@]}"; fi; }
trap resume EXIT
"${compose[@]}" stop relay synapse
"${compose[@]}" exec -T postgres pg_dump -U postgres -Fc synapse > "$stage/synapse.dump"
"${compose[@]}" exec -T postgres pg_dump -U postgres -Fc relay > "$stage/relay.dump"
cp -a deploy/generated "$stage/configuration"
cp deploy/.env "$stage/relay.env"
cp package-lock.json deploy/compose.yaml deploy/Dockerfile deploy/Synapse.Dockerfile "$stage/"
cp synapse/relay_policy.py "$stage/"
"${compose[@]}" cp synapse:/data/media_store "$stage/media_store"
"${compose[@]}" cp synapse:/data/keys "$stage/keys"
resume
restart=()
restic backup --tag relay-coordinated "$stage"
restic forget --tag relay-coordinated --group-by tags --keep-daily 7 --keep-weekly 4 --prune
# Remove only the freshly created staging directory after a successful encrypted backup.
rm -rf -- "$stage"
trap - EXIT
