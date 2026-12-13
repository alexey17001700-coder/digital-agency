#!/bin/bash
# sync.sh — АТОМАРНАЯ синхронизация main.ts из GitHub
# ------------------------------------------------------------------
# Отличия от старой версии:
#   1. Качает в УНИКАЛЬНЫЙ временный файл (PID в имени) — копии не дерутся.
#   2. flock — второй запущенный sync.sh просто выходит, а не мешает первому.
#   3. Проверяет размер с Content-Length сервера → обрубок не пройдёт.
#   4. Проверяет начало (Deno.serve) И конец (});) файла.
#   5. Только после всех проверок подменяет main.ts. Битый файл — main.ts не трогаем.
# ------------------------------------------------------------------

REPO="alexey17001700-coder/digital-agency"
URL="https://raw.githubusercontent.com/${REPO}/main/main.ts"

# --- ИИ-шлюз Помощника (nexus_ws/ai.ts) — качаем в ./gateway ---
# Без него Помощник молчит: сообщение уходит, отвечать некому.
GW_REPO="alexey17001700-coder/nexus_ws"
GW_URL="https://raw.githubusercontent.com/${GW_REPO}/main/ai.ts"
GW_MEM_URL="https://raw.githubusercontent.com/${GW_REPO}/main/ai_memory.md"

# --- СЕРВЕР ЧАТА (nexus_ws/main.ts) — качаем в ./chat ---
# Раньше сервер чата никто не обновлял и не сторожил: упал — лежал.
CHAT_URL="https://raw.githubusercontent.com/${GW_REPO}/main/main.ts"

DIR="$(cd "$(dirname "$0")" && pwd)"
TARGET="$DIR/main.ts"
BACKUP="$DIR/main.ts.bak"
LOCK="$DIR/sync.lock"

# --- защита от нескольких одновременных копий скрипта ---
exec 9>"$LOCK"
if ! flock -n 9; then
  echo "$(date): другой sync.sh уже работает — выхожу"
  exit 0
fi

echo "$(date): sync.sh запущен (PID $$), следим за $TARGET"

while true; do
  TMP="$DIR/.tmp_main_$$.ts"

  # размер файла на сервере (Content-Length)
  REMOTE_SIZE=$(curl -fsSLI "$URL" 2>/dev/null \
    | awk 'tolower($1)=="content-length:"{print $2}' | tr -d '\r' | tail -1)

  # качаем: -f падать на 404/500, ретраи на обрывах
  if curl -fsSL --retry 3 --retry-delay 2 -o "$TMP" "$URL"; then
    SIZE=$(wc -c < "$TMP" 2>/dev/null || echo 0)
    OK=1

    [ "$SIZE" -gt 5000 ]                       || OK=0   # не пустышка
    [ -z "$REMOTE_SIZE" ] || [ "$SIZE" = "$REMOTE_SIZE" ] || OK=0   # размер совпал с сервером
    grep -q "Deno.serve" "$TMP"                || OK=0   # начало сервера на месте
    tail -5 "$TMP" | grep -q "});"             || OK=0   # файл корректно закрыт

    if [ "$OK" = "1" ]; then
      HASH_OLD=$(sha256sum "$TARGET" 2>/dev/null | awk '{print $1}')
      HASH_NEW=$(sha256sum "$TMP" | awk '{print $1}')
      if [ "$HASH_OLD" != "$HASH_NEW" ]; then
        cp "$TARGET" "$BACKUP"
        mv "$TMP" "$TARGET"          # атомарная подмена в пределах одной ФС
        echo "$(date): File updated from GitHub! ($SIZE bytes)"
      else
        echo "$(date): уже актуально ($SIZE bytes)"
      fi
    else
      echo "$(date): файл битый — main.ts НЕ трогаю ($SIZE из $REMOTE_SIZE bytes)"
    fi
  else
    echo "$(date): Download failed. Skipping."
  fi

  rm -f "$TMP"

  # --- ИИ-шлюз: ai.ts + память. Обновляем отдельно, main.ts не трогаем. ---
  mkdir -p "$DIR/gateway"
  GW_TMP="$DIR/.tmp_ai_$$.ts"
  if curl -fsSL --retry 3 --retry-delay 2 -o "$GW_TMP" "$GW_URL"; then
    GW_SIZE=$(wc -c < "$GW_TMP" 2>/dev/null || echo 0)
    if [ "$GW_SIZE" -gt 2000 ] && grep -q "Deno.serve" "$GW_TMP"; then
      if ! cmp -s "$GW_TMP" "$DIR/gateway/ai.ts"; then
        mv "$GW_TMP" "$DIR/gateway/ai.ts"
        echo "$(date): ai.ts обновлён ($GW_SIZE bytes)"
      fi
    else
      echo "$(date): ai.ts битый — не трогаю ($GW_SIZE bytes)"
    fi
  fi
  rm -f "$GW_TMP"
  curl -fsSL --retry 2 -o "$DIR/gateway/ai_memory.md" "$GW_MEM_URL" 2>/dev/null || true

  # --- СЕРВЕР ЧАТА: nexus_ws/main.ts → ./chat/main.ts ---
  # push_subs.json НЕ трогаем — это подписки на уведомления, они живут на сервере.
  mkdir -p "$DIR/chat"
  CH_TMP="$DIR/.tmp_chat_$$.ts"
  if curl -fsSL --retry 3 --retry-delay 2 -o "$CH_TMP" "$CHAT_URL"; then
    CH_SIZE=$(wc -c < "$CH_TMP" 2>/dev/null || echo 0)
    if [ "$CH_SIZE" -gt 3000 ] && grep -q "Deno.serve" "$CH_TMP"; then
      if ! cmp -s "$CH_TMP" "$DIR/chat/main.ts"; then
        mv "$CH_TMP" "$DIR/chat/main.ts"
        echo "$(date): chat/main.ts обновлён ($CH_SIZE bytes)"
      fi
    else
      echo "$(date): chat/main.ts битый — не трогаю ($CH_SIZE bytes)"
    fi
  fi
  rm -f "$CH_TMP"

  # сторож серверов — всегда исполняемый
  [ -f "$DIR/watchdog.sh" ] && chmod +x "$DIR/watchdog.sh" 2>/dev/null

  # --- РЫЧАГ ЧТЕНИЯ (read_chunk.sh) — раньше его никто не качал, ---
  # --- поэтому на сервере файла не было. Теперь sync.sh его тянет. ---
  RC_URL="https://raw.githubusercontent.com/${REPO}/main/read_chunk.sh"
  RC_TMP="$DIR/.tmp_rc_$$.sh"
  if curl -fsSL --retry 2 -o "$RC_TMP" "$RC_URL"; then
    if grep -q "read_chunk.sh" "$RC_TMP"; then
      if ! cmp -s "$RC_TMP" "$DIR/read_chunk.sh"; then
        mv "$RC_TMP" "$DIR/read_chunk.sh"
        echo "$(date): read_chunk.sh обновлён"
      fi
      chmod +x "$DIR/read_chunk.sh" 2>/dev/null
    fi
  fi
  rm -f "$RC_TMP"

  # --- РЫЧАГ КОМАНД (cmd.sh + cmd_id.txt) ---
  # Архитектор пишет команду в репо → сервер выполняет → result.txt → push в GitHub.
  CMD_ID_URL="https://raw.githubusercontent.com/${REPO}/main/cmd_id.txt"
  CMD_URL="https://raw.githubusercontent.com/${REPO}/main/cmd.sh"
  ID_TMP="$DIR/.tmp_cmdid_$$.txt"
  CMD_TMP="$DIR/.tmp_cmd_$$.sh"
  if curl -fsSL --retry 2 -o "$ID_TMP" "$CMD_ID_URL" 2>/dev/null; then
    NEW_ID="$(tr -d '[:space:]' < "$ID_TMP" 2>/dev/null)"
    OLD_ID="$(cat "$DIR/.last_cmd_id" 2>/dev/null)"
    if [ -n "$NEW_ID" ] && [ "$NEW_ID" != "$OLD_ID" ]; then
      if curl -fsSL --retry 2 -o "$CMD_TMP" "$CMD_URL" 2>/dev/null; then
        echo "$(date): выполняю команду $NEW_ID"
        {
          echo "=== CMD $NEW_ID @ $(date '+%F %T') ==="
          bash "$CMD_TMP" 2>&1
          echo "=== END $NEW_ID ==="
        } > "$DIR/result.txt" 2>&1
        echo "$NEW_ID" > "$DIR/.last_cmd_id"
        TOKEN="$(cat /root/.agent_token 2>/dev/null)"
        if [ -n "$TOKEN" ]; then
          B64="$(base64 -w0 "$DIR/result.txt" 2>/dev/null)"
          SHA="$(curl -fsS -H "Authorization: token $TOKEN" \
            "https://api.github.com/repos/${REPO}/contents/result.txt" 2>/dev/null \
            | grep -o '"sha"[^,]*' | head -1 | cut -d'"' -f4)"
          if [ -n "$SHA" ]; then
            curl -fsS -X PUT -H "Authorization: token $TOKEN" \
              -H "Content-Type: application/json" \
              "https://api.github.com/repos/${REPO}/contents/result.txt" \
              -d "{\"message\":\"result ${NEW_ID}\",\"content\":\"${B64}\",\"sha\":\"${SHA}\"}" >/dev/null 2>&1 \
              && echo "$(date): результат отправлен в GitHub"
          else
            curl -fsS -X PUT -H "Authorization: token $TOKEN" \
              -H "Content-Type: application/json" \
              "https://api.github.com/repos/${REPO}/contents/result.txt" \
              -d "{\"message\":\"result ${NEW_ID}\",\"content\":\"${B64}\"}" >/dev/null 2>&1 \
              && echo "$(date): результат создан в GitHub"
          fi
        else
          echo "$(date): нет /root/.agent_token — результат только локально"
        fi
      fi
    fi
  fi
  rm -f "$ID_TMP" "$CMD_TMP"

  sleep 10
done
