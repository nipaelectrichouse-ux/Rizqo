#!/bin/bash
# Rizqo smoke test — admin users API full loop
BASE=http://localhost:3111
J() { python3 -c "
import json,sys
d=json.load(sys.stdin)
print($1)
"; }

echo "=== 1. Login test admin ==="
LOGIN=$(curl -s -X POST $BASE/api/auth/login -H "Content-Type: application/json" -d '{"phone":"01811111111","password":"TestPass123"}')
TOKEN=$(echo "$LOGIN" | J "d['token'] if d.get('ok') else None")
echo "token: ${TOKEN:0:20}..."
AUTH="Authorization: Bearer $TOKEN"

echo "=== 2. GET users — password visible? ==="
curl -s "$BASE/api/admin/users?search=Smoke" -H "$AUTH" | J "('ok:', d.get('ok'), '| password:', d['users'][0].get('password'), '| phone:', d['users'][0]['phone']) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 3. POST create rider ==="
curl -s -X POST $BASE/api/admin/users -H "$AUTH" -H "Content-Type: application/json" -d '{"name":"Test Rider","phone":"01811111112","password":"RiderPass99","role":"rider"}' | J "('ok:', d.get('ok'), '| created role:', d['user']['role']) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 4. PATCH edit rider name ==="
RIDER_ID=$(curl -s "$BASE/api/admin/users?search=01811111112" -H "$AUTH" | J "d['users'][0]['id']")
curl -s -X PATCH $BASE/api/admin/users -H "$AUTH" -H "Content-Type: application/json" -d "{\"id\":\"$RIDER_ID\",\"action\":\"edit\",\"name\":\"Test Rider Renamed\",\"phone\":\"01811111112\"}" | J "('ok:', d.get('ok'), '| name:', d['user']['name']) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 5. PATCH setPassword on rider ==="
curl -s -X PATCH $BASE/api/admin/users -H "$AUTH" -H "Content-Type: application/json" -d "{\"id\":\"$RIDER_ID\",\"action\":\"setPassword\",\"password\":\"NewPass777\"}" | J "('ok:', d.get('ok')) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 6. GET rider — new password visible? ==="
curl -s "$BASE/api/admin/users?search=01811111112" -H "$AUTH" | J "('password:', d['users'][0].get('password'), '| name:', d['users'][0]['name']) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 7. Rider old password FAIL / new PASS ==="
curl -s -X POST $BASE/api/auth/login -H "Content-Type: application/json" -d '{"phone":"01811111112","password":"RiderPass99"}' | J "('old-login ok:', d.get('ok'), '| err:', (d.get('error') or {}).get('code'))"
curl -s -X POST $BASE/api/auth/login -H "Content-Type: application/json" -d '{"phone":"01811111112","password":"NewPass777"}' | J "('new-login ok:', d.get('ok'))"

echo "=== 8. DELETE rider ==="
curl -s -X PATCH $BASE/api/admin/users -H "$AUTH" -H "Content-Type: application/json" -d "{\"id\":\"$RIDER_ID\",\"action\":\"delete\"}" | J "('ok:', d.get('ok'), '| deleted:', d.get('deleted')) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 9. Delta orders API (since) ==="
curl -s "$BASE/api/admin/orders?take=5&since=2020-01-01T00:00:00Z" -H "$AUTH" | J "('ok:', d.get('ok'), '| orders:', len(d.get('orders',[])), '| serverTime:', bool(d.get('serverTime'))) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 10. manager role must NOT see passwords ==="
curl -s -X POST $BASE/api/admin/users -H "$AUTH" -H "Content-Type: application/json" -d '{"name":"Test Mgr","phone":"01811111113","password":"MgrPass123","role":"manager"}' > /dev/null
MGR_TOKEN=$(curl -s -X POST $BASE/api/auth/login -H "Content-Type: application/json" -d '{"phone":"01811111113","password":"MgrPass123"}' | J "d['token'] if d.get('ok') else None")
curl -s "$BASE/api/admin/users?take=2" -H "Authorization: Bearer $MGR_TOKEN" | J "('ok:', d.get('ok'), '| has password field:', 'password' in d['users'][0]) if d.get('ok') else ('ERR:', d.get('error'))"

echo "=== 11. customer cannot access users API ==="
curl -s -X POST $BASE/api/admin/users -H "$AUTH" -H "Content-Type: application/json" -d '{"name":"Test Cust","phone":"01811111114","password":"CustPass123","role":"customer"}' > /dev/null
CUST_TOKEN=$(curl -s -X POST $BASE/api/auth/login -H "Content-Type: application/json" -d '{"phone":"01811111114","password":"CustPass123"}' | J "d['token'] if d.get('ok') else None")
curl -s "$BASE/api/admin/users?take=2" -H "Authorization: Bearer $CUST_TOKEN" | J "('ok:', d.get('ok'), '| err:', (d.get('error') or {}).get('code'))"
