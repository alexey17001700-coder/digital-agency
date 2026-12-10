# SERVER_DIAGNOSTICS.md — Архитектура и восстановление сервера VIVO

> **Назначение файла:** единая инструкция по нашему боевому серверу на телефоне Vivo Y17.
> Здесь зафиксировано то, что мы делали руками — чтобы в следующий раз восстановить за минуты, а не вспоминать.
>
> ⚠️ **СЕКРЕТЫ.** Реальные значения ключей в этот файл НЕ пишутся — только имена переменных и плейсхолдеры `<...>`.
> Живые ключи лежат ТОЛЬКО в `/root/.env` на сервере.
>
> **Статус документа:** ГОТОВ (этапы 1–3). Архитектура и ключи → эталонные скрипты → пошаговое восстановление.

---

## 1. ГДЕ ЛЕЖИТ СЕРВЕР

- **Железо:** телефон **Vivo Y17** (Android).
- **Среда:** Android → **Termux** → **proot-distro Ubuntu** (внутри — пользователь **root**).
- **Домен:** `shtab-boss.duckdns.org`
- **Реверс-прокси:** **Caddy** (терминирует SSL, слушает порт **8443**).
- **Все пути в этом документе — от `/root`** (корень Ubuntu внутри Termux).

```
Vivo Y17 (Android)
└── Termux
    └── proot-distro Ubuntu (root)
        ├── Штаб      → /root/main.ts            → порт 8000
        ├── Чат       → /root/nexus_ws/main.ts   → порт 8001
        ├── Caddy     → /root/Caddyfile          → порт 8443 (SSL)
        └── Ключи     → /root/.env
```

---

## 2. ОСНОВНЫЕ ПУТИ

| Путь | Что это |
|---|---|
| `/root/main.ts` | **Код сервера Штаба** (порт **8000**) |
| `/root/nexus_ws/main.ts` | **Код сервера Чата** (порт **8001**) |
| `/root/.env` | **Секретные ключи** (Zveno, GitHub, VAPID, BOSS_KEY). В Git НЕ коммитится |
| `/root/start_all.sh` | Запуск всех сервисов в фоне |
| `/root/status.sh` | Проверка портов 8000 / 8001 / 8443 |
| `/root/Caddyfile` | Конфиг Caddy (SSL, порт 8443) |
| `/root/ssl/` | Копии SSL-сертификатов для Caddy (`cert.pem`, `key.pem`) |
| `/root/.acme.sh/` | Рабочая папка acme.sh (выпуск/обновление сертификатов) |
| `/usr/local/bin/caddy` | Бинарник Caddy (запускается просто как `caddy`) |

---

## 3. КЛЮЧИ — `/root/.env`

**Это самый важный файл на сервере.** В нём лежат все секреты:

| Переменная | Для чего |
|---|---|
| `ZVENO_*` | Ключи Zveno (доступ к моделям ИИ) |
| `GITHUB_*` | Токен GitHub (коммиты, чтение/запись репозиториев) |
| `VAPID_*` | Ключи VAPID (web-push уведомления) |
| `BOSS_KEY` | Ключ доступа Босса (авторизация в Штабе) |

**Как это работает:**

- Оба сервера (`/root/main.ts` и `/root/nexus_ws/main.ts`) **читают ключи из `/root/.env` при старте** — через флаг `--env-file`.
- Если `/root/.env` нет или он пустой — серверы **стартуют без ключей**: ИИ не отвечает, GitHub не работает, пуши не уходят, вход Босса ломается.
- **НИ В КОЕМ СЛУЧАЕ не удалять и не перезаписывать `/root/.env`.** Не коммитить в Git. Не копировать в чат.
- Перед любыми работами с сервером — сначала убедиться, что `/root/.env` на месте.

> 🔒 В Git-репозиторий ключи не попадают никогда. В этом файле — только имена переменных.

---

## 4. УПРАВЛЕНИЕ СЕРВИСАМИ

### `/root/start_all.sh` — запуск всего

- Запускает **все сервисы в фоне** (Штаб, Чат, Caddy, и вспомогательные).
- Серверы стартуют с флагом **`--watch`** (авто-перезапуск при изменении кода) и **`--env-file /root/.env`** (подхват ключей).
- Это **единственная правильная точка входа** — не запускать сервисы по отдельности вручную.

### `/root/status.sh` — проверка живости

- Проверяет **три порта**:
  - **8000** — Штаб (`/root/main.ts`)
  - **8001** — Чат (`/root/nexus_ws/main.ts`)
  - **8443** — Caddy (SSL-вход снаружи)
- Если порт не слушается — соответствующий сервис упал или не запущен.

---

## 5. SSL-СЕРТИФИКАТЫ

- Сертификаты выпускаются и обновляются через **acme.sh** (Let's Encrypt) для домена `shtab-boss.duckdns.org`.
- **Рабочая папка acme.sh:**
  ```
  /root/.acme.sh/shtab-boss.duckdns.org_ecc/
  ├── fullchain.cer   ← цепочка сертификатов
  └── key.pem         ← приватный ключ
  ```
- **Caddy не читает acme.sh напрямую.** Файлы **копируются** в отдельную папку:
  ```
  /root/ssl/cert.pem   ← копия fullchain.cer
  /root/ssl/key.pem    ← копия key.pem
  ```
- Именно `/root/ssl/cert.pem` и `/root/ssl/key.pem` указаны в `/root/Caddyfile`.
- **Важно:** после обновления сертификата в acme.sh нужно заново скопировать файлы в `/root/ssl/` и перезапустить Caddy — иначе Caddy продолжит отдавать старый (просроченный) сертификат.

---

## 6. ЭТАЛОННЫЕ СКРИПТЫ

> Это **проверенные на сервере** версии. Копировать **word-for-word**, ничего не «улучшать».

### `/root/start_all.sh`

```bash
#!/bin/bash
cd /root
> /root/shtab.log
> /root/chat.log
> /root/caddy.log
> /root/sync.log
source /root/.env
pkill -f caddy
pkill -f "deno run"
pkill -f sync.sh
sleep 2
cd /root && setsid nohup deno run --allow-net --allow-env --allow-read --allow-write --allow-run --watch --env-file=.env main.ts > /root/shtab.log 2>&1 &
cd /root/nexus_ws && setsid nohup deno run --allow-net --allow-env --allow-read --allow-write --allow-run --watch main.ts > /root/chat.log 2>&1 &
sleep 3
cd /root && setsid nohup caddy run --config Caddyfile > /root/caddy.log 2>&1 &
cd /root && setsid nohup bash sync.sh > /root/sync.log 2>&1 &
echo "Все сервисы запущены."
```

**Что делает по шагам:**

1. Обнуляет все 4 лога (Штаб, Чат, Caddy, Sync) — чтобы читать только свежие записи.
2. `source /root/.env` — подхватывает ключи в окружение.
3. Убивает старые процессы: Caddy, все `deno run`, `sync.sh`. Пауза 2 сек.
4. Поднимает **Штаб** (порт 8000) с `--watch` и `--env-file=.env`.
5. Поднимает **Чат** (порт 8001) с `--watch`.
6. Пауза 3 сек, затем **Caddy** (порт 8443) с конфигом `Caddyfile`.
7. Поднимает **sync.sh** (курьер синхронизации).
8. Все процессы — через `setsid nohup ... &`, то есть **отвязаны от терминала** и живут после закрытия сессии.

### `/root/status.sh`

```bash
#!/bin/bash
echo "======================================"
echo "        СТАТУС СЕРВЕРОВ VIVO          "
echo "======================================"
if netstat -tulpn 2>/dev/null | grep -q ":8000 "; then echo "[✅ РАБОТАЕТ] SHTAB (8000)"; else echo "[❌ УПАЛ] SHTAB (8000)"; fi
if netstat -tulpn 2>/dev/null | grep -q ":8001 "; then echo "[✅ РАБОТАЕТ] CHAT (8001)"; else echo "[❌ УПАЛ] CHAT (8001)"; fi
if netstat -tulpn 2>/dev/null | grep -q ":8443 "; then echo "[✅ РАБОТАЕТ] CADDY (8443)"; else echo "[❌ УПАЛ] CADDY (8443)"; fi
if pgrep -f "sync.sh" > /dev/null; then echo "[✅ РАБОТАЕТ] SYNC (курьер)"; else echo "[❌ УПАЛ] SYNC (курьер)"; fi
echo "======================================"
```

**Что проверяет:**

| Строка | Что проверяет | Как |
|---|---|---|
| SHTAB (8000) | Штаб | `netstat` слушает ли порт 8000 |
| CHAT (8001) | Чат | `netstat` слушает ли порт 8001 |
| CADDY (8443) | Caddy (SSL) | `netstat` слушает ли порт 8443 |
| SYNC (курьер) | sync.sh | `pgrep` есть ли процесс `sync.sh` |

> ℹ️ Три сервиса проверяются по **порту** (netstat), а sync — по **процессу** (pgrep), потому что sync.sh порт не слушает.

---

## 7. ПОШАГОВОЕ ВОССТАНОВЛЕНИЕ (С НУЛЯ)

> Порядок важен. Не перескакивать. После каждого шага — смотреть, что получилось.

### Шаг 1. Зайти в Ubuntu

Из Termux войти в окружение Ubuntu под root:

```bash
proot-distro login ubuntu
```

Дальше все команды — **внутри Ubuntu**, от `/root`.

### Шаг 2. Проверить `.env` и `ssl`

Проверить, на месте ли ключи и сертификаты:

```bash
ls -la /root/.env
ls -la /root/ssl/
```

- **Если `/root/.env` есть** — ничего не трогать, идти дальше.
- **Если `/root/.env` нет** — восстановить из бэкапа `/root/SAFE_BACKUP` (если он есть):
  ```bash
  ls -la /root/SAFE_BACKUP
  cp /root/SAFE_BACKUP/.env /root/.env
  ```
- Если нет ни `.env`, ни `SAFE_BACKUP` — **СТОП**. Ключи восстановить нечем, нужен Босс.

> 🔒 `/root/.env` — самое ценное на сервере. Без него сервер поднимется, но будет «пустой»: без ИИ, без GitHub, без пушей, без входа Босса.

### Шаг 3. Проверить / обновить SSL-сертификаты

Caddy читает сертификаты из `/root/ssl/`, а acme.sh держит их в своей папке. Нужно скопировать свежие:

```bash
cp /root/.acme.sh/shtab-boss.duckdns.org_ecc/fullchain.cer /root/ssl/cert.pem
cp /root/.acme.sh/shtab-boss.duckdns.org_ecc/key.pem /root/ssl/key.pem
```

Проверить, что файлы на месте и не пустые:

```bash
ls -la /root/ssl/
```

> ⚠️ Если папки `/root/.acme.sh/shtab-boss.duckdns.org_ecc/` нет — сертификат нужно выпускать заново через acme.sh (отдельная процедура).

### Шаг 4. Запустить сервер

Одна команда поднимает всё (Штаб, Чат, Caddy, Sync):

```bash
bash /root/start_all.sh
```

В конце должно появиться: `Все сервисы запущены.`

### Шаг 5. Проверить статус

```bash
bash /root/status.sh
```

Ожидаемый результат — **все четыре строки `[✅ РАБОТАЕТ]`**:

```
[✅ РАБОТАЕТ] SHTAB (8000)
[✅ РАБОТАЕТ] CHAT (8001)
[✅ РАБОТАЕТ] CADDY (8443)
[✅ РАБОТАЕТ] SYNC (курьер)
```

### Шаг 6. Если что-то упало — смотреть логи

Сначала дать сервисам 3–5 секунд на старт, потом читать хвост лога:

```bash
tail -n 20 /root/shtab.log     # Штаб (8000)
tail -n 20 /root/chat.log      # Чат (8001)
tail -n 20 /root/caddy.log     # Caddy (8443)
tail -n 20 /root/sync.log      # Курьер синхронизации
```

Типовые причины падения:

| Симптом | Где смотреть | Вероятная причина |
|---|---|---|
| Штаб упал | `/root/shtab.log` | Нет `/root/.env`, ошибка в `main.ts`, занят порт 8000 |
| Чат упал | `/root/chat.log` | Нет `nexus_ws/main.ts`, занят порт 8001 |
| Caddy упал | `/root/caddy.log` | Нет/битый `/root/ssl/cert.pem` или `key.pem`, ошибка в `Caddyfile` |
| Sync упал | `/root/sync.log` | Ошибка в `sync.sh`, нет прав |

После исправления — снова `bash /root/start_all.sh`, затем `bash /root/status.sh`.

---

## 8. ЧЕК-ЛИСТ «СЕРВЕР ЖИВ»

- [ ] `proot-distro login ubuntu` — вход работает
- [ ] `/root/.env` на месте, не пустой
- [ ] `/root/ssl/cert.pem` и `/root/ssl/key.pem` на месте
- [ ] `bash /root/start_all.sh` → `Все сервисы запущены.`
- [ ] `bash /root/status.sh` → 4 из 4 `[✅ РАБОТАЕТ]`
- [ ] Домен `shtab-boss.duckdns.org:8443` открывается снаружи

---

*Документ обновляется по мере работ. Последнее обновление — ЭТАП 3 (эталонные скрипты + восстановление).*
