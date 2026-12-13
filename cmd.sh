#!/bin/bash
# ============================================================
#  РЫЧАГ КОМАНД — что выполнить на сервере
#  Архитектор пишет команду сюда + меняет cmd_id.txt
#  sync.sh на сервере видит новый ID → выполняет → result.txt
# ============================================================
echo "host: $(hostname)"
echo "user: $(whoami)"
echo "date: $(date '+%F %T')"
echo "--- /root/apk ---"
ls -la /root/apk/ 2>&1
echo "--- процессы caddy/deno ---"
pgrep -af "caddy|deno" 2>&1
echo "--- порты ---"
ss -ltn 2>/dev/null | grep -E ":(8000|8001|8443)" 2>&1
