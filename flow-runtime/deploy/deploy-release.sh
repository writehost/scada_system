#!/usr/bin/env bash
set -Eeuo pipefail
release=/opt/scada-edi/releases/20261019-flow-platform
backup=/opt/scada-edi/backups/20261019-real-flow
image=scada-edi:20261019-flow-platform
test "$(cat /opt/scada-flow/server-platform-test.exit)" = 0
test "$(cat /opt/scada-flow/gateway-input-test.exit)" = 0
test "$(cat /opt/scada-flow/runtime-final-check.exit)" = 0
test "$(cat /opt/scada-flow/app-release-build.exit)" = 0
docker image inspect "$image" >/dev/null
previous_image=$(cat "$backup/previous-image")
previous_release=$(cat "$backup/previous-release")
cp /etc/scada-edi/runtime.env "$backup/runtime-flow.env"
cp /etc/scada-flow/gateway.env "$backup/gateway.env"
cp /etc/systemd/system/scada-flow-gateway.service "$backup/scada-flow-gateway.service"
chmod 600 "$backup/runtime-flow.env" "$backup/gateway.env" "$backup/scada-flow-gateway.service"
rollback() {
  local failed_status="$1" failed_line="$2"
  trap - ERR
  set +e
  echo "DEPLOYMENT_FAILED_AT_LINE_$failed_line status=$failed_status"
  cp "$backup/edi.conf" /opt/alpaca/secrets/nginx/edi.conf
  docker exec alpaca-web-1 nginx -t && docker exec alpaca-web-1 nginx -s reload
  EDI_IMAGE="$previous_image" docker compose -p scada-edi -f "$release/deploy/compose.yaml" up -d --no-deps edi
  ln -sfn "$previous_release" /opt/scada-edi/current
  systemctl stop scada-flow-gateway
  echo DEPLOYMENT_FAILED_PREVIOUS_RELEASE_RESTORED
  exit "$failed_status"
}
trap 'rollback "$?" "$LINENO"' ERR
systemctl enable --now scada-flow-gateway
ready=0
for attempt in {1..10}; do
  if curl --fail --silent http://172.19.0.1:1888/health >/dev/null; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
EDI_IMAGE="$image" docker compose -p scada-edi -f "$release/deploy/compose.yaml" up -d --no-deps edi
ready=0
for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1:3017/login >/dev/null; then ready=1; break; fi
  sleep 2
done
test "$ready" = 1
python3 - <<'PY'
from pathlib import Path
import re
p=Path('/opt/alpaca/secrets/nginx/edi.conf')
text=p.read_text()
assert text.count('server_name edi.scadasystem.io;')==1
if '# SCADA FLOW RUNTIME BEGIN' not in text:
    assert len(re.findall(r'(?m)^\s*location / \{',text))==1
    snippet=Path('/opt/scada-flow/runtime/deploy/nginx-locations.conf').read_text()
    text=re.sub(r'(?m)^(\s*)location / \{',lambda m:'\n    # SCADA FLOW RUNTIME BEGIN\n'+snippet+'\n    # SCADA FLOW RUNTIME END\n'+m[0],text,count=1)
    p.write_text(text)
PY
docker exec alpaca-web-1 nginx -t
docker exec alpaca-web-1 nginx -s reload
ln -sfn "$release" /opt/scada-edi/current
curl --http1.1 --fail --silent --show-error --resolve edi.scadasystem.io:443:127.0.0.1 --retry 5 --retry-connrefused --retry-delay 2 https://edi.scadasystem.io/login >/dev/null
curl --http1.1 --fail --silent --show-error --resolve edi.scadasystem.io:443:127.0.0.1 --retry 5 --retry-connrefused --retry-delay 2 https://edi.scadasystem.io/api/health > /opt/scada-flow/post-deploy-health.json
curl --http1.1 --fail --silent --show-error --resolve edi.scadasystem.io:443:127.0.0.1 --retry 5 --retry-connrefused --retry-delay 2 https://edi.scadasystem.io/api/auth/providers > /opt/scada-flow/post-deploy-auth.json
python3 - <<'PY'
import json,pathlib,subprocess
health=json.loads(pathlib.Path('/opt/scada-flow/post-deploy-health.json').read_text())
auth=json.loads(pathlib.Path('/opt/scada-flow/post-deploy-auth.json').read_text())
assert health['status']=='ready'
assert auth['scadaId'] is True and auth['password'] is False and auth['database'] is True
container=json.loads(subprocess.check_output(['docker','inspect','scada-edi']))[0]
assert container['Config']['Image']=='scada-edi:20261019-flow-platform'
assert pathlib.Path('/opt/scada-edi/current').resolve()==pathlib.Path('/opt/scada-edi/releases/20261019-flow-platform')
print(json.dumps({'health':health,'authentication':auth,'image':container['Config']['Image']}))
PY
trap - ERR
echo PRODUCTION_FLOW_DEPLOYED
