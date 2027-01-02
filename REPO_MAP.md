# 🗺️ REPO_MAP — Полная карта аккаунта Босса

**Владелец:** https://github.com/alexey17001700-coder
**GITHUB_OWNER:** `alexey17001700-coder`
**Все репозитории проекта — здесь.**

> Файл-память. Архитектор читает тихо, Боссу не пересказывает.
> Обновлять при добавлении/удалении файлов.
> **Последняя сверка с фактом:** 43 репозитория, все проверены инструментом (list_github_repos + list_repo_files по каждому).

---

## 1. digital-agency — ШТАБ (главный)
**Корень — 50 файлов:**

**Память и документация:**
- `.nojekyll` — отключает Jekyll на Pages
- `.gitignore` — игнор-лист
- `README.md` — описание проекта
- `LICENSE`
- `REPO_MAP.md` — **эта карта**
- `RULES.md` — **правила работы Архитектора** (Правило №1 — «никогда наугад», №9 — «сначала изучи, потом меняй»)
- `CHAT_ARCHITECTURE.md` — **память: как устроен наш чат (один диалог — Архитектор)**
- `SERVER_DIAGNOSTICS.md` — **память проекта** (ремонт, история правок)
- `APP_WORKLOG.md` — журнал работ приложения
- `STEP_QUEUE.md` — очередь шагов
- `OWNER.md` — данные владельца
- `GITHUB_APK_PLAN.md` — план сборки APK

**Ядро сервера:**
- `main.ts` — **НЕ ТРОГАТЬ без приказа**
- `start.sh` — запуск
- `sync.sh` — синхронизация каждые 10 сек
- `server_dump.sh` — дамп состояния сервера

**Интерфейс Штаба:**
- `app.html` — главный интерфейс Штаба
- `index.html` — точка входа
- `style.css` — стили
- `ui.js` — интерфейс
- `chat.js` — чат
- `manifest.json` — PWA
- `sw.js` — service worker
- `shtab_version.json` — **счётчик правок ШТАБА** (читает оболочка index.html и плашка версии)
- `version.json` — счётчик правок **Калькулятора окон (window_calc)**, НЕ Штаба (с Штабом не перемешивается)

**Логика и агенты:**
- `agents.js` — агенты
- `autopilot.js` — автопилот
- `supervisor.js` — сторож ответов Архитектора
- `watchdog.js` — сторож
- `watchdog.sh` — сторож (shell)
- `local_ai.js` — локальный ИИ
- `zveno_balance.js` — баланс звена
- `voice.js` — голос
- `network.js` — сеть
- `safe.js` — безопасность

**Офис и 3D:**
- `office.js` — офис
- `office3d.js` — офис 3D
- `office3d_life.js` — офис 3D (жизнь)
- `three.module.js` — Three.js
- `figures.js` — фигуры

**Графика:**
- `char1.png` `char2.png` `char3.png` `char4.png` — персонажи
- `cooler.png` — кулер
- `pc.png` — компьютер

**Прочее:**
- `backup.html` — резервная страница
- `tutorial.js` — обучение
- `widgets.html` — виджеты
- `watchdog_app.html` — приложение сторожа

**Папка `backup/` (55 файлов):** полная копия проекта + убранные из корня `PROMPT_BOSS.md`, `SYSTEM_PROMPT.md`, `TASKS_CLEANUP.md`, `probe_test.html`, `test1.js`. **Не трогать.**

**Каналы ИИ (chat.js + main.ts):** 🅰️ Архитектор (Zveno, `deepseek/deepseek-v4.1-flash`) · 🅱️ Zveno-coder (Zveno, `deepseek/deepseek-v4.1-flash-1214`) · 🟣 GigaChat-2-Max. Ключ Zveno — `ZVENO_API_KEY` на сервере, в коде не хранится.

## 2. nexus_chat — ЧАТ
- `CHAT_AI_GUIDE.md` — устройство чата (память)
- `README.md`
- `index.html`
- `manifest.json`
- `sw.js`

## 3. nexus_ws — СЕРВЕР ЧАТА (:8001)
- `README.md`
- `gen_keys.ts` — генерация ключей
- `main.ts` — сервер

## 4. ac_luxury_calc — КАЛЬКУЛЯТОР КОНДИЦИОНЕРОВ
- `README.md`
- `index.html`
- `manifest.json`
- `sw.js`

## 5. window_calc — КАЛЬКУЛЯТОР ОКОН (Flutter, ЗАЩИЩЁН — не трогать без приказа)
- `CHANGELOG.md`
- `WINDOW_CALC_MAP.md` — карта проекта
- `WINDOW_CALC_RULES.md` — правила проекта
- `_TASKS.json` — очередь задач
- `index.html`
- `pubspec.yaml`

## 6. shtab_watchdog — СТОРОЖ ШТАБА
- `README.md`
- `icon.svg`
- `index.html`
- `manifest.json`
- `sw.js`

## 7. nexus_space — КОСМОС (игра)
- `README.md`
- `game.js`
- `index.html`
- `space.js`
- `sw.js`
- `version.json`

## 8. racing_game — ГОНКИ
- `README.md`
- `index.html`

## 9. almas_voice_math — ГОЛОС ИЗ МАТЕМАТИКИ (формантный синтез)
- `README.md`
- `index.html`
- `script.js` — формантный синтез (модель Клатта, 5 формант, импульс Розенберга)
- `style.css`

## 10. nexus_voice_ball — ГОВОРЯЩИЙ ШАР (распознавание речи + ИИ)
- `README.md`
- `brain.js` — мозги: API Штаба (DeepSeek/Zveno) + скриптовые ответы
- `index.html`
- `script.js` — визуал, физика частиц, Vosk/телефонное STT
- `style.css`
- `version.json` — счётчик версии
- `windows.js`

## 11. almas_visual_lab — ВИЗУАЛЬНАЯ ЛАБОРАТОРИЯ
- `README.md`
- `index.html`
- `script.js`
- `style.css`

## 12. architect_body — АРХИТЕКТОР В ТЕЛЕ (человечек)
- `README.md` — «Архитектор в теле: он управляет человеческой фигурой, думает и говорит»
- `body.js` — тело, физика, предметы, ходьба
- `chat.js` — промпт и логика общения
- `index.html`
- `style.css`

## 13. washer_repair — РЕМОНТ СТИРАЛЬНЫХ МАШИН
- `README.md`
- `door.html` — дверца
- `drum.html` — барабан
- `electronics.html` — электроника
- `errors.html` — ошибки
- `heating.html` — нагрев
- `index.html`
- `motor.html` — двигатель
- `pump.html` — насос
- `style.css`

## 14. creative_calc — КРЕАТИВНЫЙ КАЛЬКУЛЯТОР
- `README.md`
- `index.html`

## 15. shtab_zamer — ЗАМЕР
- `README.md`
- `app.js`
- `index.html`
- `style.css`

## 16. shtab_console — КОНСОЛЬ
- `README.md`
- `app.js`
- `index.html`
- `style.css`

## 17. shtab_defense — ЗАЩИТА (ПРИВАТНЫЙ)
- `README.md`
- `caddy_hardened.txt` — усиленный конфиг Caddy
- `defense.sh`
- `defense_config.sh`
- `firewall.sh`
- `harden.sh`
- `ids.sh` — система обнаружения вторжений
- `monitor.sh`

## 18. hacker_vs_hq — ХАКЕР ПРОТИВ ШТАБА (игра)
- `README.md`
- `game.js`
- `index.html`
- `style.css`

## 19. hacker_duel — ДУЭЛЬ ХАКЕРОВ
- `README.md`

## 20. metr_reminder — НАПОМИНАНИЕ (PWA)
- `README.md`
- `app.js`
- `icon.svg`
- `index.html`
- `manifest.json`
- `style.css`
- `sw.js`

## 21. wlupidolbuilder — СБОРЩИК
- `README.md`
- `index.html`

## 22. site_builder — КОНСТРУКТОР САЙТОВ
- `README.md`
- `index.html`

## 23. nexus_ai_control — УПРАВЛЕНИЕ ИИ (Capacitor)
- `BUILD_LOG.md`
- `ERROR_LOG.md`
- `PLAN.md`
- `README.md`
- `capacitor.config.json`
- `icon.svg`
- `index.html`
- `manifest.json`
- `package.json`

## 24. git_radar — ГИТ-РАДАР
- `DIALOG_LOG.md`
- `LOCK_RULE.md`
- `README.md`
- `index.html`

## 25. ac_site — САЙТ КОНДИЦИОНЕРОВ
- `README.md`
- `admin.js` — админка
- `content.json` — контент
- `index.html`

## 26. 3d_chess_knights — 3D ШАХМАТЫ (кони)
- `README.md`
- `ai.js` — ИИ
- `ai_worker.js` — воркер ИИ
- `chess.js` — логика шахмат
- `game.js` — игра
- `index.html`
- `pieces.js` — фигуры
- `scene.js` — сцена
- `sound.js` — звук
- `style.css`

## 27. chess_app — ШАХМАТЫ
- `CHESS_CONTEXT.md`
- `README.md`
- `chess.js`
- `index.html`
- `style.css`

## 28. card_game — КАРТОЧНАЯ ИГРА
- `README.md`
- `index.html`
- `style.css`

## 29. wood_calc — КАЛЬКУЛЯТОР ДРОВ (зелёный)
- `README.md`
- `index.html`

## 30. window_hardware_scheme — СХЕМА ОКОННОЙ ФУРНИТУРЫ
- `README.md`
- `index.html`

## 31. kalina2-hud — HUD «КАЛИНА-2»
- `README.md`
- `index.html`
- `preview.svg`

## 32. tg_bot_console — КОНСОЛЬ ТЕЛЕГРАМ-БОТА
- `README.md`
- `app.js`
- `index.html`
- `style.css`

## 33. lords_mobile_helper — ПОМОЩНИК LORDS MOBILE
- `README.md`
- `index.html`

## 34. lords_mobile — БАЗА ЗНАНИЙ LORDS MOBILE (ПРИВАТНЫЙ)
26 файлов: `LORDS_MOBILE.md`, `README.md` + 25 глав `00_ОБЩЕЕ.md` … `24_ФАЛАНГИ.md`
(АТК, бастионы, герои, монстры, формулы, прокачка, журнал, колизей, артефакты, фамильяры, исследования, замок/здания, экипировка, гильдия/ивенты, кампания, КВК, Т5-войска, защита замка, таланты, арены, гильд-ивенты 2, камни/сигилы, валюты/экономика, фаланги)

## 35. mobile_app — МОБИЛЬНОЕ ПРИЛОЖЕНИЕ (Vite)
13 файлов: `AGENTS.md`, `BUILD_ERROR.md`, `DIST_MANIFEST.md`, `SMOKE_ERROR.md`, `SMOKE_OK.md`, `STATUS.md`, `index.html`, `package.json`, `vite.config.js`, `preview.png`, `preview-bottom.png`, `preview-console.txt`, `README.md`

## 36. shtab_aquarium — АКВАРИУМ ШТАБА
- `README.md`
- `index.html`
- `script.js`
- `style.css`

## 37. shtab_rain — ДОЖДЬ ШТАБА
- `README.md`
- `index.html`
- `script.js`
- `style.css`

## 38. aquarium_fish — РЫБКИ (с рекордером)
- `README.md`
- `index.html`
- `recorder.js`
- `version.json`

## 39. aquarium-fish — РЫБКИ (дубль, без version.json)
- `README.md`
- `index.html`
- `recorder.js`

## 40. shtab_test_app — ТЕСТОВОЕ ПРИЛОЖЕНИЕ ШТАБА
- `README.md`
- `index.html`
- `script.js`
- `style.css`

## 41. device_probe — ЗОНД УСТРОЙСТВА (Flutter)
- `README.md`
- `pubspec.yaml`

## 42. klient-raschet-okna — КАЛЬКУЛЯТОР ОКОН ДЛЯ КЛИЕНТА (браузерный)
- `README.md` — описание: расчёт стоимости окон, схемы, профили, стеклопакеты, сетка, подоконник, предпросмотр, обратный звонок
- `app.js`
- `index.html`
- `styles.css`

## 43. potolki_site — САЙТ НАТЯЖНЫХ ПОТОЛКОВ (визитка)
- `README.md` — одностраничник, адаптив, заявка в WhatsApp
- `index.html`

---

## ⚙️ СЕРВЕР (VIVO)
Termux → Ubuntu. Штаб :8000, Чат :8001, Caddy :8443 (SSL, DuckDNS). sync.sh каждые 10 сек.

---

## 📌 ИСТОРИЯ УДАЛЁННЫХ РЕПОЗИТОРИЕВ
Эти были в старой карте, но **больше не существуют** (проверено инструментом):
`Okna` · `almas_asset_lab` · `window_measure_pro` · `nexus_snake` · `shtab-site` · `nexus_trader` · `trading_terminal` · `nexus_trade` · `trade_bot` · `trading_sim` · `nexus_bot` · `nexus_calc` · `test_access_repo_xyz`
