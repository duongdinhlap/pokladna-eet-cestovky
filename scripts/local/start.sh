#!/usr/bin/env bash
# Lokální test celé aplikace bez Dockeru (PostgreSQL 16 + PostgREST + testovací brána).
# Použití: PGRST_BIN=/cesta/postgrest EET_TEST_P12=... EET_TEST_PASSWORD=... scripts/local/start.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
PG="${PSQL:-psql -h /var/lib/postgresql/pktest -p 54322 -U postgres}"
export JWT_SECRET="${JWT_SECRET:-local-test-secret-local-test-secret-123456}"
$PG -qc "drop database if exists pokladna" -qc "create database pokladna"
$PG -d pokladna -v ON_ERROR_STOP=1 -q -f scripts/local/supabase-stub.sql
for f in supabase/migrations/*.sql; do $PG -d pokladna -v ON_ERROR_STOP=1 -q -f "$f" 2>&1 | grep -v NOTICE || true; done
$PG -d pokladna -q <<'SQL'
insert into auth.users(email, encrypted_password) values ('admin@test.local', crypt('admin-heslo-123', gen_salt('bf'))), ('staff@test.local', crypt('staff-heslo-123', gen_salt('bf')));
insert into public.user_roles select id, 'admin' from auth.users where email = 'admin@test.local';
insert into public.user_roles select id, 'staff' from auth.users where email = 'staff@test.local';
SQL
read ANON SERVICE < <(node -e '
const c=require("crypto"),s=process.env.JWT_SECRET,b=x=>Buffer.from(x).toString("base64url");
const t=p=>{const h=b(JSON.stringify({alg:"HS256",typ:"JWT"})),q=b(JSON.stringify(p));return h+"."+q+"."+b(c.createHmac("sha256",s).update(h+"."+q).digest())};
console.log(t({role:"anon",iat:1}),t({role:"service_role",iat:1}))')
export ANON_KEY="$ANON" SUPABASE_SERVICE_ROLE_KEY="$SERVICE" SUPABASE_URL="http://127.0.0.1:54321"
cat > /tmp/pgrst.conf <<CONF
db-uri = "postgres://authenticator:authpass@127.0.0.1:54322/pokladna"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$JWT_SECRET"
server-port = 54330
CONF

"${PGRST_BIN:-postgrest}" /tmp/pgrst.conf > /tmp/pgrst.log 2>&1 &
if [ -n "${EET_TEST_P12:-}" ]; then export EET_PG_CERT_P12_BASE64="$(base64 -w0 "$EET_TEST_P12")" EET_PG_CERT_PASSWORD="$EET_TEST_PASSWORD"; fi
echo "Aplikace: http://127.0.0.1:54321/app/  (admin@test.local / admin-heslo-123, staff@test.local / staff-heslo-123)"
exec node --experimental-strip-types --no-warnings scripts/local/gateway.ts
