#!/data/data/com.termux/files/usr/bin/bash
# ============================================================
#  read_chunk.sh v2 — «РЫЧАГ ЧТЕНИЯ» для Архитектора (Zveno)
# ------------------------------------------------------------
#  Что было не так в v1:
#    1) куски писались в _chunks/ — старый кэш GitHub отдавал
#       ПРЕЖНЕЕ содержимое (part01..part10 приходили битыми);
#    2) не было видно, принял ли GitHub загрузку — молчаливые
#       ошибки PUT.
#  Что в v2:
#    - новая папка _parts/ + метка времени → кэш не подставит старое;
#    - печатает HTTP-код каждой загрузки (201/200 = ок);
#    - JSON пишется в файл (без ломающихся кавычек в curl).
#
#  Запуск:
#     bash ~/digital-agency/read_chunk.sh main.ts 150
#  Токен: $GITHUB_TOKEN → ~/.gh_token → ./.gh_token
# ============================================================

FILE="${1:-main.ts}"
LINES="${2:-150}"
REPO="alexey17001700-coder/digital-agency"
BRANCH="main"
DIR="$(cd "$(dirname "$0")" && pwd)"
SRC="$DIR/$FILE"
OUT="_parts"
STAMP="$(date +%s)"

if [ -z "$GITHUB_TOKEN" ]; then
  for t in "$HOME/.gh_token" "$DIR/.gh_token"; do
    [ -f "$t" ] && GITHUB_TOKEN="$(tr -d ' \n\r' < "$t")" && break
  done
fi
[ -n "$GITHUB_TOKEN" ] || { echo "❌ Не задан GITHUB_TOKEN."; exit 1; }
[ -f "$SRC" ] || { echo "❌ Нет файла: $SRC"; exit 1; }

TOTAL=$(wc -l < "$SRC")
N=$(( (TOTAL + LINES - 1) / LINES ))
echo "📄 $FILE — $TOTAL строк → $N кусков по $LINES  (метка $STAMP)"

put() {
  local name="$1" body="$2" b64 sha code
  b64=$(printf '%s' "$body" | base64 | tr -d '\n')
  sha=$(curl -s -H "Authorization: token $GITHUB_TOKEN" \
        "https://api.github.com/repos/$REPO/contents/$name?ref=$BRANCH&t=$STAMP" \
        | grep -o '"sha"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | cut -d'"' -f4)
  {
    printf '{"message":"chunk %s","content":"%s","branch":"%s"' "$name" "$b64" "$BRANCH"
    [ -n "$sha" ] && printf ',"sha":"%s"' "$sha"
    printf '}'
  } > /tmp/_chunk.json
  code=$(curl -s -o /dev/null -w '%{http_code}' -X PUT \
        -H "Authorization: token $GITHUB_TOKEN" \
        -H "Content-Type: application/json" \
        "https://api.github.com/repos/$REPO/contents/$name" \
        --data-binary @/tmp/_chunk.json)
  echo "  → $name  HTTP $code  ($(printf '%s' "$body" | wc -c) байт)"
}

i=0
while [ "$i" -lt "$N" ]; do
  START=$(( i*LINES + 1 ))
  END=$(( (i+1)*LINES ))
  PART=$(sed -n "${START},${END}p" "$SRC")
  NAME="$OUT/${FILE}.part$(printf '%02d' "$i").txt"
  put "$NAME" "$PART"
  i=$(( i+1 ))
done

echo "🏁 Готово. Куски: $OUT/${FILE}.part00.txt … part$(printf '%02d' "$((N-1))").txt"
