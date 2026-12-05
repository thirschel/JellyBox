#!/bin/bash
set -eu
if [[ ${JELLYBOX_MODE-local} == pdf-worker ]]; then
    exec /usr/local/bin/node --input-type=module -e '
      import { PDF_SOCKET, PdfWorker } from "/app/build/server/pdf-proxy.js"
      const worker = new PdfWorker(PDF_SOCKET, new URL(process.env.JELLYBOX_PUBLIC_ORIGIN))
      process.exitCode = await worker.healthy() ? 0 : 1
    '
fi

port=${PORT-8080}
[[ $port =~ ^[1-9][0-9]{0,4}$ && $port -le 65535 ]]
exec 3<>"/dev/tcp/127.0.0.1/$port"
printf 'GET /healthz HTTP/1.0\r\nHost: 127.0.0.1:%s\r\nConnection: close\r\n\r\n' "$port" >&3

# HTTP/1.0 with Connection: close leaves the three body bytes unframed.
IFS= read -r status <&3
[[ $status == HTTP/1.[01]' 200 '* ]]
length_seen=0
while IFS= read -r header <&3; do
    case ${header,,} in
        'content-length: 3'$'\r') [[ $length_seen == 0 ]]; length_seen=1 ;;
        content-length:*|transfer-encoding:*) exit 1 ;;
        $'\r') [[ $length_seen == 1 ]]; exec /usr/bin/cmp -s - <(printf 'ok\n') <&3 ;;
    esac
done
exit 1
