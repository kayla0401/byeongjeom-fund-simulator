#!/bin/sh
# 병점 주복1블록 자금 시뮬레이터 — GitHub Pages 배포 스크립트
# 사용: sh deploy.sh   (저장소 kayla0401/byeongjeom-fund-simulator 가 미리 있어야 함)
set -e
OWNER=kayla0401
REPO=byeongjeom-fund-simulator
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "== 1. 저장소 확인"
gh repo view "$OWNER/$REPO" --json name,visibility,url --jq '.name+" "+.visibility+" "+.url'

echo "== 2. 커밋 & 푸시"
cd "$DIR"
if [ ! -d .git ]; then
  git init -q
  git config user.name "kayla0401"
  git config user.email "kayla0401@users.noreply.github.com"
  git remote add origin "https://github.com/$OWNER/$REPO.git"
fi
git add -A
git commit -q -m "병점복합타운 주복1블록 공공분양 자금 전략 시뮬레이터" || echo "(변경 없음)"
git branch -M main
git push -u origin main --force

echo "== 3. GitHub Pages 활성화"
if gh api "repos/$OWNER/$REPO/pages" >/dev/null 2>&1; then
  echo "이미 활성화됨"
else
  gh api -X POST "repos/$OWNER/$REPO/pages" \
    -f "source[branch]=main" -f "source[path]=/" --jq '.html_url' || {
      echo "Pages API 실패 — 저장소 Settings → Pages 에서 Branch: main / (root) 선택 필요"
    }
fi

echo "== 4. 상태"
gh api "repos/$OWNER/$REPO/pages" --jq '.html_url+" status="+(.status//"?")' 2>/dev/null || true
echo "URL: https://$OWNER.github.io/$REPO/"
