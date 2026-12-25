#!/bin/bash
# Run as root in the existing ECS Workbench. Two args: published bundle URL and SHA256.
set -euo pipefail
[[ $(id -u) == 0 ]] || { echo 'Run as root'; exit 1; }
[[ $# == 2 && $1 == https://cloud1-d5gz9j6zh654f4b36-1442834549.tcloudbaseapp.com/android-runtime/reminders-*.tar.gz && $2 =~ ^[a-f0-9]{64}$ ]] || { echo 'Invalid release arguments'; exit 1; }
test -x /opt/forest/bin/caddy
test -f /opt/forest/Caddyfile
test "$(systemctl is-active forest-gateway)" = active
stamp=$(date -u +%Y%m%dT%H%M%SZ)
work=/opt/forest/reminders/releases/$stamp
mkdir -p "$work" /opt/forest/runtime-node
curl --fail --silent --show-error --location --max-time 120 "$1" -o "$work/bundle.tar.gz"
echo "$2  $work/bundle.tar.gz" | sha256sum --check --status
tar -xzf "$work/bundle.tar.gz" -C "$work"
node_version=v24.22.2
case $(uname -m) in
    x86_64) node_arch=x64; node_sha=361718c444e49af2ca5a110c83ba6a8901143f23ab285ebbef0341f391f482a9;;
    aarch64) node_arch=arm64; node_sha=95c264150aceb7f3437a29fd6984924f5f8d1511ea3cbd6c508b83f6c555dae2;;
    *) echo 'Unsupported CPU'; exit 1;;
esac
node_name=node-$node_version-linux-$node_arch
if [[ ! -x /opt/forest/runtime-node/$node_name/bin/node ]]; then
    # Identical official Node.js archives, independently SHA256-verified before upload.
    # Keep deployment downloads on the project's already verified hosting origin.
    curl --fail --silent --show-error --location --max-time 180 "https://cloud1-d5gz9j6zh654f4b36-1442834549.tcloudbaseapp.com/android-runtime/$node_name.tar.gz" -o "$work/node.tar.gz"
    echo "$node_sha  $work/node.tar.gz" | sha256sum --check --status
    tar -xzf "$work/node.tar.gz" -C /opt/forest/runtime-node
fi
ln -sfn "/opt/forest/runtime-node/$node_name" /opt/forest/runtime-node/current
/opt/forest/runtime-node/current/bin/node --check "$work/notify-server/server.cjs"
cp -a /opt/forest/Caddyfile "$work/Caddyfile.before"
old_link=$(readlink /opt/forest/reminders/current || true)
was_active=$(systemctl is-active forest-reminders || true)
if test -f /etc/systemd/system/forest-reminders.service; then cp -a /etc/systemd/system/forest-reminders.service "$work/service.before"; fi
rollback() {
    cp -a "$work/Caddyfile.before" /opt/forest/Caddyfile
    if [[ -n $old_link ]]; then ln -sfn "$old_link" /opt/forest/reminders/current; fi
    if test -f "$work/service.before"; then cp -a "$work/service.before" /etc/systemd/system/forest-reminders.service; fi
    systemctl daemon-reload
    if [[ -n $old_link && $was_active == active ]]; then systemctl restart forest-reminders || true; else systemctl stop forest-reminders || true; fi
    systemctl restart forest-gateway || true
    echo 'Deployment failed; previous gateway restored'
}
trap rollback ERR
ln -sfn "$work" /opt/forest/reminders/current
install -m 644 "$work/forest-reminders.service" /etc/systemd/system/forest-reminders.service
systemctl daemon-reload
systemctl enable --now forest-reminders
systemctl restart forest-reminders
for n in {1..15}; do if curl --fail --silent http://127.0.0.1:3081/reminders/health >/dev/null; then break; fi; sleep 1; done
curl --fail --silent http://127.0.0.1:3081/reminders/health
# Insert exactly one route; retain all existing TLS/API/download settings.
/opt/forest/runtime-node/current/bin/node - /opt/forest/Caddyfile <<'NODE'
const fs=require('node:fs'),file=process.argv[2],text=fs.readFileSync(file,'utf8');
const route='    handle /reminders/* {\n        reverse_proxy 127.0.0.1:3081\n    }\n';
if(text.includes('handle /reminders/*')) {
  if(!text.includes(route)) throw Error('Existing reminder route differs; inspect it');
  fs.writeFileSync(file+'.next',text);
} else {
  const anchor='    handle /api {';
  if(text.split(anchor).length!==2) throw Error('Gateway route differs; inspect before changing');
  fs.writeFileSync(file+'.next',text.replace(anchor,route+anchor));
}
NODE
/opt/forest/bin/caddy validate --config /opt/forest/Caddyfile.next --adapter caddyfile
cp /opt/forest/Caddyfile.next /opt/forest/Caddyfile
systemctl restart forest-gateway
# systemd Type=simple can return before Caddy binds 443. Keep certificate checks,
# connect locally to avoid public-IP hairpin dependence, and retry startup refusals.
curl --fail --silent --show-error --retry 8 --retry-connrefused --retry-delay 2 --connect-timeout 5 --max-time 10 --connect-to 47.112.222.105:443:127.0.0.1:443 https://47.112.222.105/health
curl --fail --silent --show-error --retry 8 --retry-connrefused --retry-delay 2 --connect-timeout 5 --max-time 10 --connect-to 47.112.222.105:443:127.0.0.1:443 https://47.112.222.105/reminders/health
trap - ERR
echo
echo 'FOREST_REMINDERS_READY'
