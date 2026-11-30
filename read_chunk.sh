#!/data/data/com.termux/files/usr/bin/bash
# ============================================================
#  read_chunk.sh — «РЫЧАГ ЧТЕНИЯ» для Архитектора (Zveno)
# ------------------------------------------------------------
#  Проблема: read_file обрезает большие файлы (main.ts, chat.js,
#            app.html) — целиком их не прочитать.
#  Решение: режем файл на куски по N строк и кладём их в GitHub
#           в папку _chunks/. Архитектор читает куски по одному
#           и видит файл ЦЕЛИКОМ.
#
#  Запуск (токен в код НЕ пишем — только в окружение):
#     export GITHUB_TOKEN=ghp_xxxxxxxx
#     bash ~/digital-agency/read_chunk.sh main.ts 200
#
#  Аргументы:
#     1) файл       (по умолчанию main.ts)
#     2) строк в куске (по умолчанию 200)
#
#  Токен ищется по порядку: $GITHUB_TOKEN → ~/.gh_token → ./.gh_token
#  (файл .gh_token НЕ коммитить — он в .gitignore)
# ============================================================

FILE="${1:-main.ts}"
LINES="${2:-200}"
REPO="alexey17001700-coder/digital-agency"
BRANCH="main"
DIR="$(cd "$(dirname "$0")" && pwd)"
SRC="$DIR/$FILE"

# --- токен ---
if [ -z "$GITHUB_TOKEN" ]; then
  for t in "$HOME/.gh_token" "$DIR/.gh_token"; do
    [ -f "$t" ] && GITHUB_TOKEN="$(tr -d ' \n\r' < "$t")" && break
  done
fi
[ -n "$GITHUB_TOKEN" ] || {
  echo "❌ Не задан GITHUB_TOKEN."
  echo "   Пример:  export GITHUB_TOKEN=ghp_xxxxxxxx"
  echo "   или:     echo ghp_xxxxxxxx > ~/.gh_token"
  exit 1
}

[ -f "$SRC" ] || { echo "❌ Нет файла: $SRC"; exit 1; }

TOTAL=$(wc -l < "$SRC")
N=$(( (TOTAL + LINES - 1) / LINES ))
echo "📄 $FILE — $TOTAL строк → $N кусков по $LINES"

# put <путь_в_репо> <содержимое>
put() {
  local name="$1" body="$2" b64 sha json
  b64=$(printf '%s' "$body" | base64 | tr -d '\n')
  sha=$(curl -s -H "Authorization: token $GITHUB_TOKEN" \
        "https://api.github.com/repos/$REPO/contents/$name?ref=$BRANCH" \
        | grep -o '"sha"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | cut -d'"' -f4)
  json="{\"message\":\"chunk: $name\",\"content\":\"$b64\",\"branch\":\"$BRANCH\""
  [ -n "$sha" ] && json="$json,\"sha\":\"$sha\""
  json="$json}"
  curl -s -X PUT -H "Authorization: token $GITHUB_TOKEN" \
       -H "Content-Type: application/json" \
       "https://api.github.com/repos/$REPO/contents/$name" -d "$json" >/dev/null
}

i=0
while [ "$i" -lt "$N" ]; do
  START=$(( i*LINES + 1 ))
  END=$(( (i+1)*LINES ))
  PART=$(sed -n "${START},${END}p" "$SRC")
  NAME="_chunks/${FILE}.part$(printf '%02d' "$i").txt"
  put "$NAME" "$PART"
  echo "  ✅ $NAME  (строки $START–$END)"
  i=$(( i+1 ))
done

echo "🏁 Готово. Скажи Архитектору: «читай _chunks/${FILE}.part00.txt»"
