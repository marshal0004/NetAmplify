#!/usr/bin/env bash
# /home/z/my-project/NetAmplify/scripts/curl-tests/twitter-cookie-live.sh
# NetAmplify — Live E2E curl test for the X (Twitter) cookie publish flow.
#
# Verifies the full reliability path end-to-end against a running backend
# (with Chromium + a real X cookie connection already established):
#   1. signup + login (gets JWT)
#   2. create a PostCard with an image attachment
#   3. POST /api/postcards/:id/publish with TWITTER_COOKIE
#   4. poll GET /api/posts/:id until the target reaches SUCCESS or FAILED
#   5. on SUCCESS: assert the target carries a non-empty permalink
#   6. curl the permalink URL — X must respond HTTP 200 (the tweet exists)
#   7. on FAILED: print the errorClass + message and exit non-zero
#
# Prereqs:
#   - backend running on $BASE_URL (default http://localhost:3000)
#   - a TWITTER_COOKIE connection already connected (auth_token + ct0) — the
#     script does NOT connect it for you; use the dashboard's cookie capture
#     flow first
#   - the uploads directory reachable (image attachment step)
#
# Usage:
#   BASE_URL=http://localhost:3000 bash scripts/curl-tests/twitter-cookie-live.sh
#
# Env:
#   BASE_URL          backend origin (default http://localhost:3000)
#   IMAGE_PATH        path to a local image to attach (default: a generated PNG)
#   POLL_TIMEOUT_SEC  max seconds to wait for the target to finish (default 180)

set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:3000}"
IMAGE_PATH="${IMAGE_PATH:-/tmp/twitter-live-test.png}"
POLL_TIMEOUT_SEC="${POLL_TIMEOUT_SEC:-180}"
POLL_INTERVAL_SEC=3

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[0;33m'
NC='\033[0m'
PASS=0
FAIL=0

assert_status() {
  local label="$1"; local expected="$2"; local actual="$3"
  if [ "$actual" = "$expected" ]; then
    echo -e "  ${GREEN}✓${NC} $label (HTTP $actual)"; PASS=$((PASS+1))
  else
    echo -e "  ${RED}✗${NC} $label — expected $expected, got $actual"; FAIL=$((FAIL+1))
  fi
}

assert_contains() {
  local label="$1"; local needle="$2"; local haystack="$3"
  if echo "$haystack" | grep -q "$needle"; then
    echo -e "  ${GREEN}✓${NC} $label (contains \"$needle\")"; PASS=$((PASS+1))
  else
    echo -e "  ${RED}✗${NC} $label — expected to contain \"$needle\", got: $haystack"; FAIL=$((FAIL+1))
  fi
}

assert_not_empty() {
  local label="$1"; local val="$2"
  if [ -n "$val" ] && [ "$val" != "null" ]; then
    echo -e "  ${GREEN}✓${NC} $label (non-empty)"; PASS=$((PASS+1))
  else
    echo -e "  ${RED}✗${NC} $label — expected non-empty, got: '$val'"; FAIL=$((FAIL+1))
  fi
}

echo -e "${YELLOW}=== NetAmplify Twitter-Cookie Live E2E ===${NC}"
echo "Base URL: $BASE_URL"
echo ""

# 0. Ensure a test image exists.
if [ ! -f "$IMAGE_PATH" ]; then
  echo -e "${YELLOW}[setup] generating test image at $IMAGE_PATH${NC}"
  python3 -c "
from PIL import Image, ImageDraw
img = Image.new('RGB', (200, 200), color='#1da1f2')
d = ImageDraw.Draw(img)
d.text((40, 90), 'NetAmplify', fill='white')
img.save('$IMAGE_PATH')
" 2>/dev/null || {
    echo -e "${RED}FAILED:${NC} could not generate test image (install pillow or set IMAGE_PATH)"; exit 1
  }
fi

# 1. Signup + login
TEST_EMAIL="twlive_$(date +%s)_$(shuf -i 1-99999 -n 1)@example.com"
TEST_PASSWORD="StrongPass1"
TEST_NAME="Twitter Live Tester"
echo -e "${YELLOW}[1/7] signup${NC}"
RESP=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/api/auth/signup" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$TEST_EMAIL\",\"password\":\"$TEST_PASSWORD\",\"name\":\"$TEST_NAME\"}")
BODY=$(echo "$RESP" | head -n -1); STATUS=$(echo "$RESP" | tail -n1)
assert_status "signup" "201" "$STATUS"
ACCESS_TOKEN=$(echo "$BODY" | python3 -c "import json,sys; print(json.load(sys.stdin).get('accessToken',''))" 2>/dev/null || echo "")
if [ -z "$ACCESS_TOKEN" ]; then
  echo -e "${RED}FAILED:${NC} no accessToken"; exit 1
fi
echo ""

# 2. Check a TWITTER_COOKIE connection exists for this user.
echo -e "${YELLOW}[2/7] verify TWITTER_COOKIE connection exists${NC}"
RESP=$(curl -s -w "\n%{http_code}" -X GET "$BASE_URL/api/connections" \
  -H "Authorization: Bearer $ACCESS_TOKEN")
BODY=$(echo "$RESP" | head -n -1); STATUS=$(echo "$RESP" | tail -n1)
assert_status "GET /api/connections" "200" "$STATUS"
HAS_TWITTER=$(echo "$BODY" | python3 -c "
import json,sys
data = json.load(sys.stdin)
items = data if isinstance(data, list) else data.get('items', data.get('connections', []))
print('yes' if any((c.get('platform')=='TWITTER_COOKIE' and c.get('status')=='ACTIVE') for c in items) else 'no')
" 2>/dev/null || echo "no")
if [ "$HAS_TWITTER" != "yes" ]; then
  echo -e "${RED}FAILED:${NC} no ACTIVE TWITTER_COOKIE connection — connect one in the dashboard first (cookie capture flow)"
  exit 1
fi
echo -e "  ${GREEN}✓${NC} active TWITTER_COOKIE connection found"
PASS=$((PASS+1))
echo ""

# 3. Upload the image.
echo -e "${YELLOW}[3/7] upload image${NC}"
RESP=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/api/upload" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -F "file=@$IMAGE_PATH")
BODY=$(echo "$RESP" | head -n -1); STATUS=$(echo "$RESP" | tail -n1)
assert_status "POST /api/upload" "201" "$STATUS"
IMAGE_URL=$(echo "$BODY" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('url') or d.get('imageUrl') or d.get('filename') or '')" 2>/dev/null || echo "")
assert_not_empty "upload returned a URL" "$IMAGE_URL"
echo ""

# 4. Create a PostCard referencing the uploaded image.
echo -e "${YELLOW}[4/7] create PostCard with image${NC}"
UNIQUE_BODY="Live E2E tweet $(date +%s) — NetAmplify reliability test"
RESP=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/api/postcards" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -d "$(python3 -c "
import json,sys
print(json.dumps({
  'title': 'Live E2E',
  'summary': 'Twitter cookie live test',
  'description': sys.argv[1],
  'techStack': ['TypeScript'],
  'repoUrl': 'https://github.com/marshal0004/NetAmplify',
  'imageUrl': sys.argv[2],
}))
" "$UNIQUE_BODY" "$IMAGE_URL")")
BODY=$(echo "$RESP" | head -n -1); STATUS=$(echo "$RESP" | tail -n1)
assert_status "POST /api/postcards" "201" "$STATUS"
POSTCARD_ID=$(echo "$BODY" | python3 -c "import json,sys; print(json.load(sys.stdin).get('id',''))" 2>/dev/null || echo "")
assert_not_empty "postcard id" "$POSTCARD_ID"
echo ""

# 5. Publish to TWITTER_COOKIE.
echo -e "${YELLOW}[5/7] POST /api/postcards/:id/publish (TWITTER_COOKIE)${NC}"
RESP=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/api/postcards/$POSTCARD_ID/publish" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -d '{"platforms":[{"platform":"TWITTER_COOKIE"}]}')
BODY=$(echo "$RESP" | head -n -1); STATUS=$(echo "$RESP" | tail -n1)
assert_status "publish accepted" "201" "$STATUS"
POST_ID=$(echo "$BODY" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('id') or (d.get('post') and d['post'].get('id')) or '')" 2>/dev/null || echo "")
assert_not_empty "post id" "$POST_ID"
echo ""

# 6. Poll the post until the target reaches a terminal state.
echo -e "${YELLOW}[6/7] poll /api/posts/:id until terminal (max ${POLL_TIMEOUT_SEC}s)${NC}"
TARGET_STATUS=""
TARGET_ERROR=""
TARGET_PERMALINK=""
ELAPSED=0
while [ "$ELAPSED" -lt "$POLL_TIMEOUT_SEC" ]; do
  RESP=$(curl -s -w "\n%{http_code}" -X GET "$BASE_URL/api/posts/$POST_ID" \
    -H "Authorization: Bearer $ACCESS_TOKEN")
  BODY=$(echo "$RESP" | head -n -1); STATUS=$(echo "$RESP" | tail -n1)
  if [ "$STATUS" != "200" ]; then
    sleep "$POLL_INTERVAL_SEC"; ELAPSED=$((ELAPSED + POLL_INTERVAL_SEC)); continue
  fi
  read -r TARGET_STATUS TARGET_ERROR TARGET_PERMALINK < <(echo "$BODY" | python3 -c "
import json,sys
d = json.load(sys.stdin)
post = d.get('post', d)
targets = post.get('targets', []) or []
if not targets:
    print('PENDING' '' '')
    sys.exit(0)
t = targets[0]
print(t.get('status','PENDING'), (t.get('error') or '').replace(' ', '_'), (t.get('platformPostUrl') or ''))
" 2>/dev/null || echo "PENDING  ")
  if [ "$TARGET_STATUS" = "SUCCESS" ] || [ "$TARGET_STATUS" = "FAILED" ] || [ "$TARGET_STATUS" = "SKIPPED" ]; then
    break
  fi
  sleep "$POLL_INTERVAL_SEC"; ELAPSED=$((ELAPSED + POLL_INTERVAL_SEC))
  echo -e "  ${YELLOW}…${NC} waiting (${ELAPSED}s elapsed, status=$TARGET_STATUS)"
done

if [ "$TARGET_STATUS" != "SUCCESS" ]; then
  echo -e "  ${RED}✗${NC} target did not reach SUCCESS (final status=$TARGET_STATUS, error=$TARGET_ERROR)"
  FAIL=$((FAIL+1))
  echo ""
  echo -e "${YELLOW}=== SUMMARY: PASS=$PASS FAIL=$FAIL ===${NC}"
  exit 1
fi
echo -e "  ${GREEN}✓${NC} target reached SUCCESS in ${ELAPSED}s"
PASS=$((PASS+1))
if [ -z "$TARGET_PERMALINK" ]; then
  echo -e "  ${RED}✗${NC} SUCCESS but no permalink captured"
  FAIL=$((FAIL+1))
else
  echo -e "  ${GREEN}✓${NC} permalink: $TARGET_PERMALINK"
  PASS=$((PASS+1))
fi
echo ""

# 7. Verify the permalink actually resolves (the tweet exists on X).
echo -e "${YELLOW}[7/7] curl the permalink (tweet must exist on X)${NC}"
PERMALINK_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -L "$TARGET_PERMALINK")
if [ "$PERMALINK_STATUS" = "200" ]; then
  echo -e "  ${GREEN}✓${NC} permalink resolves (HTTP 200)"
  PASS=$((PASS+1))
else
  echo -e "  ${RED}✗${NC} permalink returned HTTP $PERMALINK_STATUS (tweet may not exist)"
  FAIL=$((FAIL+1))
fi
echo ""

echo -e "${YELLOW}=== SUMMARY: PASS=$PASS FAIL=$FAIL ===${NC}"
[ "$FAIL" -eq 0 ]
