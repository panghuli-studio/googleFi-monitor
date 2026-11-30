#!/usr/bin/env bash
# Runs "Quick start: self-hosted server" from README.md on this checkout and signs in once.
# Keep the steps identical to README.md and README.zh-CN.md: change them together.
# Needs Docker with Compose, curl and a free port 8080; removes the compose project and its volume on exit.
set -euo pipefail
cd "$(dirname "$0")/.."

base=http://localhost:8080
jar=$(mktemp)

finish() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    echo "self-host smoke test failed; container logs follow" >&2
    docker compose logs --no-color --timestamps || true
  fi
  docker compose down -v || true
  rm -f "$jar" "$jar.err"
  exit "$status"
}
trap finish EXIT

# Persistent runners keep containers and volumes from a cancelled run; start from an empty volume.
docker compose down -v

started=$SECONDS
docker compose up -d --build
echo "compose up took $((SECONDS - started))s"

# -T: README is typed in a terminal; here stdin is not one.
password=""
attempts=1
started=$SECONDS
until password=$(docker compose exec -T googlefi-monitor cat /data/admin-password 2>"$jar.err"); do
  if [ "$attempts" -eq 1 ]; then echo "first attempt failed: $(cat "$jar.err")"; fi
  if [ $((SECONDS - started)) -ge 60 ]; then echo "admin-password did not appear within 60s" >&2; exit 1; fi
  attempts=$((attempts + 1))
  sleep 1
done
password=${password%$'\n'}
echo "admin-password read on attempt $attempts after $((SECONDS - started))s"
if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$password"; fi

started=$SECONDS
until curl -fsS -o /dev/null "$base/healthz"; do
  if [ $((SECONDS - started)) -ge 120 ]; then echo "$base/healthz did not answer within 120s" >&2; exit 1; fi
  sleep 1
done
echo "server answered after $((SECONDS - started))s"

expect() {
  local want=$1 label=$2 got
  shift 2
  got=$(curl -sS -o /dev/null -w '%{http_code}' "$@")
  if [ "$got" != "$want" ]; then echo "$label: expected HTTP $want, got $got" >&2; exit 1; fi
  echo "$label: HTTP $got"
}

expect 200 "GET /" "$base/"
expect 401 "GET /api/state before sign-in" "$base/api/state"

escaped=${password//\\/\\\\}
escaped=${escaped//\"/\\\"}
# Through stdin so the password stays out of the process list.
expect 200 "POST /auth/login" -c "$jar" -H "Origin: $base" -H "Content-Type: application/json" \
  --data-binary @- "$base/auth/login" <<<"{\"password\":\"$escaped\"}"

expect 200 "GET /api/state after sign-in" -b "$jar" "$base/api/state"
curl -fsS -b "$jar" "$base/auth/status" | grep -q '"authenticated":true' || { echo "/auth/status does not report a signed-in session" >&2; exit 1; }
echo "GET /auth/status: authenticated"
