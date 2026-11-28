#!/bin/sh
set -eu
# 本机网络的 QUIC 隧道有超时记录，评审预览固定使用 HTTP/2。
exec cloudflared tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:8797 --http-host-header 127.0.0.1:8797
