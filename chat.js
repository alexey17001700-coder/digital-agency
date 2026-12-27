const PROXY = "https://shtab-boss.duckdns.org:8443";
let currentMode = 'normal'; let isAutoMode = false;
let isGenerating = false; let currentAbortController = null; let watchdogTimer = null;
let typingTimer = null; 
/* --- АВТО-ПИНОК ПРИ ОБРЫВЕ ОТВЕТА ---
   Если Архитектор замолчал (обрыв связи, таймаут, тишина) — скрипт сам,
   от имени Босса, пишет в чат «продолжи» и повторяет запрос.
   Не более STALL_MAX_KICKS раз подряд, чтобы не зациклиться. */
const STALL_TIMEOUT_MS = 503000;   // 500 с лимита запроса + 3 с запаса
const STALL_MAX_KICKS = 2;         // было 3: каждый пинок — ОТДЕЛЬНЫЙ платный запрос с полной историей
let stallWatchdog = null;
let stallKicks = 0;
/* --- ЗАЩИТА ОТ ДУБЛЕЙ ПРИ ОБНОВЛЕНИИ СТРАНИЦЫ ---
   Сторожа живут в памяти и умирают по F5. Раньше после обновления пинок
   срабатывал заново и в чат летело ВТОРОЕ «продолжи». Теперь метка о пинке
   и счётчик пинков лежат в localStorage — обновил страницу, дубля нет. */
const KICK_GUARD_MS = 25000;   // 25 с после пинка повторный пинок запрещён
function kickGuardKey() { return 'shtabKickGuard_' + (currentChatId || 'none'); }
function kickGuardActive() {
    try {
        const at = parseInt(localStorage.getItem(kickGuardKey()) || '0', 10);
        return !!at && (Date.now() - at) < KICK_GUARD_MS;
    } catch (e) { return false; }
}
function markKickSent() {
    try { localStorage.setItem(kickGuardKey(), String(Date.now())); } catch (e) {}
    try { localStorage.setItem('shtabStallKicks', String(stallKicks)); } catch (e) {}
}
function restoreKickState() {
    const k = parseInt(localStorage.getItem('shtabStallKicks') || '0', 10);
    stallKicks = isNaN(k) ? 0 : k;
}
let stallInterval = null;          // сторож проверяет чат каждые 3 с, а не только по таймеру
let stallStartCount = 0;           // сколько ответов было в чате на момент старта
let stallLastLen = -1;             // длина последнего ответа (детект «застыл»)
let stallLastChange = 0;           // когда последний ответ менялся
let sendSeq = 0;
/* --- ЗАЩИТА ОТ ДУБЛЯ ОТПРАВКИ (голосовой ввод) ---
   Микрофон иногда зовёт отправку дважды (движок присылает финал повторно).
   Одинаковый текст от Босса в течение 4 секунд второй раз НЕ отправляем:
   ни сообщения в чат, ни запроса к модели. */
let lastBossText = '';
let lastBossAt = 0;
const DUP_SEND_GUARD_MS = 4000;
let lastSendSuccess = false;   // пришёл ли ответ — от этого зависит, гасить ли сторож тишины
/* --- ОДИН СЧЁТЧИК НА КНОПКЕ (без наложения) ---
   Раньше каждый вызов sendMessage (в т.ч. авто-пинок и «продолжи этап»)
   заводил СВОЙ setInterval и не убивал предыдущий. Два-три счётчика писали
   в кнопку одновременно: цифры прыгали «друг на друга», а старый таймер
   продолжал считать от своего старта — отсюда зашкал за 500 с.
   Теперь счётчик один: перед стартом старый гасится, отсчёт идёт от
   единого sendStartTime. */
let sendTimerLoop = null;
let sendStartTime = 0;
const TIMER_MAX_MS = 500000;   // 500 с — предел одиночного запроса (совпадает с таймаутом): выше не растёт
/* ⚡ ДУЭТ: сервер гонит цепочку из 8 шагов (7 коротких + финал) — времени нужно больше. */
const DUET_TIMEOUT_MS = 630000;   // 630 с — предел дуэта (8 шагов + запас)
function turnLimitMs() { return (typeof duetEnabled === 'function' && duetEnabled()) ? DUET_TIMEOUT_MS : TIMER_MAX_MS; }
/* --- ОДИН СЧЁТЧИК НА ВСЁ ПРИЛОЖЕНИЕ ---
   Раньше на КАЖДЫЙ вызов sendMessage (в т.ч. авто-пинок, «продолжи этап»)
   создавался свой setInterval. Два-три интервала писали в кнопку по очереди:
   цифры прыгали друг на друга, а старый считал от своего старта — отсюда
   зашкал за 500 с. Теперь интервал ОДИН и создаётся один раз. Он не хранит
   свой старт, а читает единственный sendStartTime — наложить два отсчёта
   физически невозможно. */
function stopSendTimer() {
    sendStartTime = 0;
    if (sendTimerLoop) { clearInterval(sendTimerLoop); sendTimerLoop = null; }
}
function startSendTimer() {
    sendStartTime = Date.now();          // точка отсчёта одна на всё приложение
    if (sendTimerLoop) return;           // цикл уже идёт — второй не создаём
    sendTimerLoop = setInterval(() => {
        if (!sendStartTime) { stopSendTimer(); return; }                       // отсчёт не запущен — стоп
        if (!isGenerating) { stopSendTimer(); return; }                        // ответ пришёл — стоп
        if (!sendBtn || sendBtn.className.indexOf('stop-active') === -1) { stopSendTimer(); return; } // кнопка не в работе — стоп
        const ms = Date.now() - sendStartTime;
        const maxMs = turnLimitMs();                                           // ⚡ в дуэте предел вдвое больше
        if (ms >= maxMs) {                                                     // запрос мёртв — не зашкаливаем
            stopSendTimer();
            isGenerating = false;
            try { if (currentAbortController) currentAbortController.abort(); } catch (e) {}
            sendBtn.disabled = false; sendBtn.className = 'send-btn'; sendBtn.innerText = '➤'; sendBtn.style.fontSize = '';
            renderMessage(`⏱️ *[Система: запрос висел больше ${Math.round(maxMs / 1000)} с — счётчик сброшен, кнопка освобождена.]*`, 'director', 'Оркестратор');
            return;
        }
        sendBtn.innerText = (ms / 1000).toFixed(1) + "s";
    }, 100);
}
let attachedImageBase64 = null; let currentChatImage = null;
let attachedFile = null;   // приложенный файл Босса: { name, size, content }
let bossMemory = localStorage.getItem('shtabBossMemory') || "Босс.";
let customPrompts = {}; try { const sp = localStorage.getItem('shtabCustomPrompts'); if (sp) customPrompts = JSON.parse(sp); } catch (e) {}
let allChats = {}; try { const saved = localStorage.getItem('shtabAllChats'); if (saved) allChats = JSON.parse(saved); } catch (e) {}
let currentChatId = localStorage.getItem('shtabCurrentChatId') || null;
let selectedAIModel = localStorage.getItem('shtabAIModel') || 'gigachat';

/* --- ОДИН ЧАТ: ВСЕГДА АРХИТЕКТОР ---
   Помощник и его ИИ-шлюз (:8002) убраны из Штаба. Переключателя «кому»
   больше нет — любое сообщение Босса уходит Архитектору Штаба. */

/* --- РЕЗЕРВНОГО КАНАЛА БОЛЬШЕ НЕТ (приказ Босса) ---
   В Штабе строго два канала: 🅰️ Zveno и 🟣 GigaChat.
   Никаких «последних рубежей» и автопереключений: упала модель — ошибка идёт в чат. */

/* --- СПИСОК МОДЕЛЕЙ ИИ ---
   Бесплатные маршруты идут через тот же шлюз: при нулевом балансе они
   доступны без оплаты и без карты, формат запроса — обычный OpenAI.
   Список хранится в localStorage (shtabAIModels) — можно править без кода.
   Модель с полем free: true попадает на отдельную кнопку 🆓 Бесплатные.
   Платные можно отключить целиком (флаг shtabPaidModels) — тогда они
   не показываются в панели и не выбираются. */
/* ❗ В ШТАБЕ ОСТАЛИСЬ ДВА КАНАЛА (приказ Босса):
   1) 🅰️ АРХИТЕКТОР (zveno) — я, отдельный канал со своим ключом;
   2) 🟣 GIGACHAT — Сбер, по серверному ключу GIGACHAT_KEY.
   Все бесплатные модели (Nemotron, Flint, dots и т.п.), Yandex, DeepSeek
   и локальная Ollama УБРАНЫ из списка полностью. Выбрать их нельзя,
   и в запросах они больше не появляются. */
const AI_MODELS_DEFAULT = [
    /* 🅰️ АРХИТЕКТОР — ОТДЕЛЬНЫЙ КАНАЛ. exclusive: true — автоподбор и
       автосмена моделей его НЕ трогают. Вход только через кнопку 🅰️. */
    { id: 'zveno',    label: 'Архитектор (Zveno)', color: '#00e5ff', text: '#000', exclusive: true },
    /* 🅱️ ZVENO-CODER — ВТОРОЙ КАНАЛ ZVENO (приказ Босса): та же ручка и тот же
       серверный ключ ZVENO_API_KEY, но модель deepseek-v4.1-flash-1214. */
    { id: 'zveno-coder', label: 'Zveno-coder', color: '#00ffaa', text: '#000', exclusive: true },
    { id: 'gigachat', label: 'GigaChat',  color: '#7B61FF', text: '#fff' }
    /* ❗ КАНАЛ ERNIE УБРАН (приказ Босса): бесплатные модели через шлюз Zveno
       больше не используются. В Штабе строго ДВА канала. */
];
let AI_MODELS = AI_MODELS_DEFAULT;
/* Версия списка: подняли — старый сохранённый список в localStorage
   перезаписывается новым (иначе у Босса остался бы старый набор моделей). */
const AI_MODELS_VERSION = '2026-02-21-zveno-coder-gigachat';   // Архитектор + Zveno-coder + GigaChat
try {
    const ver = localStorage.getItem('shtabAIModelsVer');
    const sm = localStorage.getItem('shtabAIModels');
    if (ver === AI_MODELS_VERSION && sm) {
        const p = JSON.parse(sm);
        if (Array.isArray(p) && p.length) AI_MODELS = p;
    } else {
        localStorage.setItem('shtabAIModelsVer', AI_MODELS_VERSION);
        localStorage.removeItem('shtabAIModels');
    }
} catch (e) {}
function getModelInfo(id) { return AI_MODELS.find(m => m.id === id) || AI_MODELS[0]; }

/* --- ЛОКАЛЬНОЙ МОДЕЛИ OLLAMA В ШТАБЕ БОЛЬШЕ НЕТ ---
   Остались строго два канала: 🅰️ Zveno и 🟣 GigaChat. */
/* --- МЕТКА «КТО ОТВЕТИЛ» ---
   Босс должен видеть, какая модель реально ответила: бесплатная (0 ₽) или платная.
   Строчка ставится в чат после каждого ответа. */
function modelBadgeText(id) {
    if (id === 'zveno') return '🅰️ *[Ответил АРХИТЕКТОР (ZVENO) — ключ ZVENO_API_KEY с сервера]*';
    if (id === 'zveno-coder') return '🅱️ *[Ответил ZVENO-CODER — модель deepseek-v4.1-flash-1214, ключ ZVENO_API_KEY с сервера]*';
    if (id === 'gigachat') return '🟣 *[Ответил GIGACHAT (Сбер) — работает как Архитектор: боевой промпт + инструменты, ключ с сервера]*';
    if (id === 'duet') return '⚡ *[Режим ДУЭТ: 🅰️ Zveno — черновик → 🟣 GigaChat — супер-дизайн → 🅰️ Zveno — уточнение → 🟣 GigaChat — мега-кодер 3D → 🅰️ Zveno — сводка → 🟣 GigaChat — тест на ошибки → 🅰️ Zveno — проверка замечаний → 🅰️ Zveno — финал]*';
    const info = AI_MODELS.find(m => m.id === id);
    return '❔ *[Модель: ' + ((info && info.label) || id) + ']*';
}

/* --- ДВА КАНАЛА: БЕЗ СПИСКОВ, БЕЗ ПЕРЕБОРА (приказ Босса) ---
   В Штабе строго две модели: 🅰️ Zveno и 🟣 GigaChat.
   Бесплатных маршрутов, платных списков и автоподбора больше нет. */
function firstFreeId() { return 'gigachat'; }   // модель по умолчанию, если 🅰️ выключен
function resolveAllowedModel(id) {
    /* ❗ ПЕРЕБОРА МОДЕЛЕЙ НЕТ (приказ Босса).
       Отвечает ТОЛЬКО та модель, которую выбрал Босс. Упала — в чат идёт
       честная ошибка. Автоподмена на другую модель запрещена. */
    return id || selectedAIModel || 'gigachat';
}

/* =========================================
   🅰️ АРХИТЕКТОР — ОТДЕЛЬНЫЙ КАНАЛ (ZVENO)
   Всё, что связано с ZVENO, Босс держит ОТДЕЛЬНО от остальных моделей:
   1) своя кнопка 🅰️ (вкл/выкл) — единственный вход;
   2) свой ключ (architectKey) — не общий ZV и не GigaChat;
   3) автоподбор/автосмена Архитектора НЕ трогают (exclusive: true).
   Выключен — запрос на ZVENO не уходит вообще.
   Ключ хранится в shtabUserKeys на устройстве и уходит на сервер
   в userKeys.architectKey. В код и в Git он НИКОГДА не пишется.
   ========================================= */
function architectEnabled() { try { return localStorage.getItem('shtabArchitectOn') === 'on'; } catch (e) { return false; } }
function architectKey() {
    try { const k = JSON.parse(localStorage.getItem('shtabUserKeys')) || {}; return k.architectKey || ''; } catch (e) { return ''; }
}
function setArchitectKey(v) {
    let k = {};
    try { k = JSON.parse(localStorage.getItem('shtabUserKeys')) || {}; } catch (e) { k = {}; }
    k.architectKey = String(v || '').trim();
    try { localStorage.setItem('shtabUserKeys', JSON.stringify(k)); } catch (e) {}
    return k.architectKey;
}
function setArchitectEnabled(on) {
    /* ⚡ Дуэт невозможен с одним каналом: выключили 🅰️ — дуэт гаснет сам. */
    if (!on && typeof duetEnabled === 'function' && duetEnabled()) setDuet(false);
    try { localStorage.setItem('shtabArchitectOn', on ? 'on' : 'off'); } catch (e) {}
    if (!on && selectedAIModel === 'zveno') {
        // Выключили Архитектора — уводим на прежнюю/бесплатную модель.
        const prev = localStorage.getItem('shtabAIModelBeforeArch') || '';
        /* ❗ ЖИВАЯ ПРОВЕРКА (была фиктивной).
           Раньше стояло getModelInfo(prev) — а она ВСЕГДА что-то возвращает
           (при неудаче отдаёт первую модель списка). Из-за этого мёртвая
           dots-studio из памяти «до Архитектора» проходила как живая и уходила
           на сервер: «model has been deactivated» каждый раз при выключении 🅰️.
           Теперь сверяемся с РЕАЛЬНЫМ списком моделей. */
        const prevReal = !!(prev && prev !== 'zveno' && AI_MODELS.some(m => m.id === prev) && modelEnabled(prev));
        selectedAIModel = prevReal ? prev : firstFreeId();
        try { localStorage.setItem('shtabAIModel', selectedAIModel); } catch (e) {}
    }
    if (typeof applyArchitectButton === 'function') applyArchitectButton();
    if (typeof applyAIModelButton === 'function') applyAIModelButton();
    if (typeof applyFreeModelButton === 'function') applyFreeModelButton();
    if (typeof syncModeButtons === 'function') syncModeButtons();
    if (typeof renderMessage === 'function') {
        renderMessage(on
            ? '🅰️ *[Архитектор ВКЛЮЧЁН — отдельный канал ZVENO. Автоподбор его не трогает.]*'
            : '🅰️ *[Архитектор ВЫКЛЮЧЕН — ZVENO не выбирается и не подставляется.]*', 'director', 'Оркестратор');
    }
}
/* ТОЛЬКО внешний вид кнопки — без вызова соседних apply-функций (без рекурсии). */
function updateArchitectButtonVisual() {
    const b = document.getElementById('btnArchitect');
    if (!b) return;
    const duet = (typeof duetEnabled === 'function') && duetEnabled();
    if (architectEnabled() || duet) {
        b.classList.add('active', 'mode-on');
        b.innerText = '🅰️ Zveno: ВКЛ';
        b.style.borderColor = '#00e5ff';
        b.style.color = '#00e5ff';
        b.style.background = 'rgba(0,229,255,.14)';
    } else {
        b.classList.remove('active', 'mode-on');
        b.innerText = '🅰️ Zveno';
        b.style.borderColor = '#00e5ff';
        b.style.color = '#00e5ff';
        b.style.background = '';
    }
}
function applyArchitectButton() { updateArchitectButtonVisual(); }
function selectArchitect() {
    // Выбрать Архитектора вручную можно только при включённой кнопке.
    if (!architectEnabled()) {
        if (typeof renderMessage === 'function') renderMessage('🔒 *[Архитектор выключен. Включи кнопку 🅰️ — тогда ZVENO станет доступен.]*', 'director', 'Оркестратор');
        return false;
    }
    if (selectedAIModel !== 'zveno') { try { localStorage.setItem('shtabAIModelBeforeArch', selectedAIModel); } catch (e) {} }
    selectedAIModel = 'zveno';
    try { localStorage.setItem('shtabAIModel', selectedAIModel); } catch (e) {}
    applyArchitectButton();
    if (typeof applyAIModelButton === 'function') applyAIModelButton();
    if (typeof applyFreeModelButton === 'function') applyFreeModelButton();
    return true;
}
window.architectEnabled = architectEnabled;
window.architectKey = architectKey;
window.setArchitectKey = setArchitectKey;
window.setArchitectEnabled = setArchitectEnabled;
window.applyArchitectButton = applyArchitectButton;
window.updateArchitectButtonVisual = updateArchitectButtonVisual;
window.selectArchitect = selectArchitect;

/* =========================================
   🔑 УНИВЕРСАЛЬНЫЙ КАНАЛ МОДЕЛИ (вкл/выкл + свой ключ)
   У КАЖДОЙ модели — своя кнопка вкл/выкл и своё поле ключа,
   ровно как у Архитектора (🅰️ ZVENO). Логика одна на всех:
   1) shtabModelOn   — { id: 'on'|'off' }  (по умолчанию ВКЛ);
   2) shtabModelKeys — { id: 'ключ' }      (ключ модели, отдельно от общих);
   3) выключенная модель не выбирается, не подставляется автоподбором
      и запрос к ней на сервер НЕ уходит;
   4) ключ уходит на сервер в userKeys[<id модели>] и в код/Git не пишется.
   Архитектор (zveno) живёт своей кнопкой 🅰️ — здесь он только читается.
   ========================================= */
function modelOnMap() { try { return JSON.parse(localStorage.getItem('shtabModelOn')) || {}; } catch (e) { return {}; } }
function modelKeysMap() { try { return JSON.parse(localStorage.getItem('shtabModelKeys')) || {}; } catch (e) { return {}; } }
function modelEnabled(id) {
    if (!id) return false;
    if (id === 'zveno') return architectEnabled();          // Архитектор — своя кнопка 🅰️
    const m = modelOnMap();
    return m[id] !== 'off';                                  // по умолчанию модель включена
}
function modelKey(id) {
    if (!id) return '';
    if (id === 'zveno') return architectKey();               // ключ Архитектора — отдельно
    const k = modelKeysMap();
    return k[id] || '';
}
function setModelKey(id, v) {
    if (!id) return '';
    if (id === 'zveno') return setArchitectKey(v);           // Архитектор пишет в свой слот
    const k = modelKeysMap();
    k[id] = String(v || '').trim();
    try { localStorage.setItem('shtabModelKeys', JSON.stringify(k)); } catch (e) {}
    return k[id];
}
function setModelEnabled(id, on) {
    if (!id) return false;
    if (id === 'zveno') { setArchitectEnabled(on); return on; }   // Архитектор — своя кнопка 🅰️
    /* ⚡ Дуэт невозможен с одним каналом: выключили 🟣 — дуэт гаснет сам. */
    if (!on && id === 'gigachat' && typeof duetEnabled === 'function' && duetEnabled()) setDuet(false);
    const m = modelOnMap();
    m[id] = on ? 'on' : 'off';
    try { localStorage.setItem('shtabModelOn', JSON.stringify(m)); } catch (e) {}
    // Выключили модель, которая сейчас выбрана — уводим на разрешённую.
    if (!on && selectedAIModel === id) {
        selectedAIModel = firstFreeId();
        try { localStorage.setItem('shtabAIModel', selectedAIModel); } catch (e) {}
    }
    if (typeof applyAIModelButton === 'function') applyAIModelButton();
    if (typeof applyFreeModelButton === 'function') applyFreeModelButton();
    if (typeof applyGigaChatButton === 'function') applyGigaChatButton();
    if (typeof applyArchitectButton === 'function') applyArchitectButton();
    if (typeof renderModelPanel === 'function') renderModelPanel();
    return on;
}
window.modelEnabled = modelEnabled;
window.modelKey = modelKey;
window.setModelKey = setModelKey;
window.setModelEnabled = setModelEnabled;
window.modelOnMap = modelOnMap;
window.modelKeysMap = modelKeysMap;

/* --- ОТДЕЛЬНАЯ КНОПКА «🟣 GIGACHAT» ---
   Босс включает GigaChat (Сбер) одним тапом, не заходя в список моделей.
   Тап — включить, повторный тап — вернуть ту модель, что была до этого.
   Выбор запоминается на устройстве (shtabAIModel). */
function isGigaChatActive() { return selectedAIModel === 'gigachat'; }
/* ТОЛЬКО внешний вид кнопки — без вызова соседних apply-функций.
   Так её можно звать из applyAIModelButton / applyFreeModelButton
   без бесконечной рекурсии (те зовут её, она — их). */
function updateGigaChatButtonVisual() {
    const b = document.getElementById('btnGigaChat');
    if (!b) return;
    const duet = (typeof duetEnabled === 'function') && duetEnabled();
    if (isGigaChatActive() || duet) {
        b.classList.add('active');
        b.innerText = '🟣 GigaChat: ВКЛ';
        b.style.borderColor = '#7B61FF';
        b.style.color = '#b9a8ff';
        b.style.background = 'rgba(123,97,255,.16)';
    } else {
        b.classList.remove('active');
        b.innerText = '🟣 GigaChat';
        b.style.borderColor = '#7B61FF';
        b.style.color = '#7B61FF';
        b.style.background = '';
    }
}
function applyGigaChatButton() {
    updateGigaChatButtonVisual();
    // Кнопки «Платные» / «Бесплатные» перерисовываем, чтобы не показывали чужой выбор.
    if (typeof applyAIModelButton === 'function') { try { applyAIModelButton(); } catch (e) {} }
    if (typeof applyFreeModelButton === 'function') { try { applyFreeModelButton(); } catch (e) {} }
}
function toggleGigaChat() {
    /* ⚡ В дуэте оба канала в работе: тап по 🟣 сначала выключает дуэт. */
    if (typeof duetEnabled === 'function' && duetEnabled()) {
        setDuet(false);
        renderMessage('⚡ *[Дуэт выключен тапом по 🟣 — теперь отвечает одна модель.]*', 'director', 'Оркестратор');
        return;
    }
    if (isGigaChatActive()) {
        /* Возврат на прежнюю модель. Если её больше нет в списке
           (модели убраны) — честно встаём на сам GigaChat. */
        const prev = localStorage.getItem('shtabAIModelBeforeGiga') || 'gigachat';
        selectedAIModel = AI_MODELS.some(m => m.id === prev) ? prev : 'gigachat';
        renderMessage('🟣 *[GigaChat выключен — вернул прежнюю модель]*', 'director', 'Оркестратор');
    } else {
        localStorage.setItem('shtabAIModelBeforeGiga', selectedAIModel);
        selectedAIModel = 'gigachat';
        renderMessage('🟣 *[GigaChat включён — следующие ответы идут через Сбер (GIGACHAT_KEY)]*', 'director', 'Оркестратор');
    }
    try { localStorage.setItem('shtabAIModel', selectedAIModel); } catch (e) {}
    applyGigaChatButton();
}
window.toggleGigaChat = toggleGigaChat;
window.applyGigaChatButton = applyGigaChatButton;

/* =========================================
   🅱️ КНОПКА «ZVENO-CODER» — ВТОРОЙ КАНАЛ ZVENO
   Та же ручка и тот же серверный ключ ZVENO_API_KEY, но модель
   deepseek/deepseek-v4.1-flash-1214. Своя кнопка вкл/выкл.
   ========================================= */
function isZvenoCoderActive() { return selectedAIModel === 'zveno-coder'; }
function updateZvenoCoderButtonVisual() {
    const b = document.getElementById('btnZvenoCoder');
    if (!b) return;
    if (isZvenoCoderActive()) {
        b.classList.add('active', 'mode-on');
        b.innerText = '🅱️ Zveno-coder: ВКЛ';
        b.style.borderColor = '#00ffaa';
        b.style.color = '#00ffaa';
        b.style.background = 'rgba(0,255,170,.14)';
    } else {
        b.classList.remove('active', 'mode-on');
        b.innerText = '🅱️ Zveno-coder';
        b.style.borderColor = '#00ffaa';
        b.style.color = '#00ffaa';
        b.style.background = '';
    }
}
function applyZvenoCoderButton() {
    updateZvenoCoderButtonVisual();
    if (typeof applyAIModelButton === 'function') { try { applyAIModelButton(); } catch (e) {} }
    if (typeof applyFreeModelButton === 'function') { try { applyFreeModelButton(); } catch (e) {} }
}
function toggleZvenoCoder() {
    if (isZvenoCoderActive()) {
        /* Возврат на прежнюю модель. Если её больше нет — честно встаём на разрешённую. */
        const prev = localStorage.getItem('shtabAIModelBeforeCoder') || 'gigachat';
        selectedAIModel = AI_MODELS.some(m => m.id === prev) ? prev : firstFreeId();
        renderMessage('🅱️ *[Zveno-coder выключен — вернул прежнюю модель]*', 'director', 'Оркестратор');
    } else {
        localStorage.setItem('shtabAIModelBeforeCoder', selectedAIModel);
        selectedAIModel = 'zveno-coder';
        renderMessage('🅱️ *[Zveno-coder включён — следующие ответы идут через Zveno, модель deepseek-v4.1-flash-1214]*', 'director', 'Оркестратор');
    }
    try { localStorage.setItem('shtabAIModel', selectedAIModel); } catch (e) {}
    applyZvenoCoderButton();
}
window.toggleZvenoCoder = toggleZvenoCoder;
window.applyZvenoCoderButton = applyZvenoCoderButton;

/* ❗ КНОПКА «🟠 ERNIE» УБРАНА (приказ Босса): бесплатные модели через шлюз
   Zveno больше не используются. В Штабе строго ДВА канала: 🅰️ Zveno и 🟣 GigaChat. */

/* --- КНОПКА «👁 ЗРЕНИЕ» ---
   Босс нажимает — Штаб спрашивает сервер, читает ли он картинки, и печатает
   отчёт: какая vision-модель шлюза ZvenoAI ответила, какая отказала и почему.
   Нужна, чтобы не гадать, почему фото не разобрано, а видеть причину. */
async function runVisionTest() {
    renderMessage('👁 *[Зрение: проверяю канал GigaChat…]*', 'director', 'Оркестратор');
    try {
        /* БЫЛ БАГ: ключ из поля ⚙️ не уходил на сервер — тест всегда шёл
           серверным GIGACHAT_KEY, и мёртвый ключ Босса «проходил» проверку.
           Теперь отправляем ключ GigaChat из поля ⚙️ (shtabModelKeys.gigachat). */
        let vKeys = {};
        try { vKeys = JSON.parse(localStorage.getItem('shtabUserKeys')) || {}; } catch (e) {}
        if (typeof modelKey === 'function') { const gk = modelKey('gigachat'); if (gk) vKeys.gigachat = gk; }
        const res = await fetch(PROXY, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ visionTest: true, userKeys: vKeys })
        });
        const data = await res.json();
        const txt = (data && data.answer) ? String(data.answer) : ('❌ Ошибка: ' + ((data && data.error) || res.status));
        renderMessage(txt, 'director', 'Оркестратор');
        addMessageToHistory('[ПРОВЕРКА ЗРЕНИЯ]:\n' + txt, 'director', 'Оркестратор');
    } catch (e) {
        renderMessage('❌ Зрение: сбой сети — ' + ((e && e.message) || e), 'director', 'Оркестратор');
    }
}
function ensureVisionButton() {
    if (document.getElementById('btnVision')) return;
    const anchor = document.getElementById('btnDuet') || document.getElementById('btnGigaChat');
    if (!anchor || !anchor.parentNode) return;
    const b = document.createElement('button');
    b.id = 'btnVision';
    b.className = 'mode-btn';
    b.type = 'button';
    b.onclick = () => runVisionTest();
    b.title = 'Проверить зрение: читает ли Штаб картинки через Zveno.';
    b.innerText = '👁 Зрение';
    b.style.borderColor = '#00e5ff';
    b.style.color = '#00e5ff';
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
}
window.runVisionTest = runVisionTest;
window.ensureVisionButton = ensureVisionButton;

/* =========================================
   ⚡ РЕЖИМ «ДУЭТ» (МУЛЬТИАГЕНТНЫЙ)
   Босс включает «Дуэт» — над задачей работают ОБЕ модели сразу:
   🅰️ Zveno ведёт план и делает финал, 🟣 GigaChat — супер-дизайнер,
   мега-кодер 3D и тестировщик (не критик).
   Кнопки 🅰️ и 🟣 при этом ведут себя как ЧЕКБОКСЫ: каждая включает
   свой канал независимо. Дуэт = оба канала включены.
   Состояние хранится на устройстве (shtabDuetOn), в код ключи не пишутся.
   Саму цепочку гоняет СЕРВЕР (main.ts) — клиент лишь отправляет model="duet".
   ========================================= */
/* ⚡ РЕЖИМ «ДУЭТ» УДАЛЁН ПО ПРИКАЗУ БОССА.
   Функция оставлена как заглушка: её вызывают другие места (кнопки каналов,
   лимит таймера, supervisor.js). Всегда false — дуэт включить нельзя. */
function duetEnabled() { return false; }
function _injectDuetCss() {
    if (document.getElementById('duetCss')) return;
    const st = document.createElement('style'); st.id = 'duetCss';
    st.textContent = `
    #btnDuet.active { animation: duetPulse 1.6s ease-in-out infinite; }
    @keyframes duetPulse { 0%,100% { box-shadow: 0 0 0 rgba(255,215,0,0); } 50% { box-shadow: 0 0 12px rgba(255,215,0,.75); } }
    `;
    document.head.appendChild(st);
}
/* Кнопка «⚡ Дуэт» ставится в панель режимов рядом с 🟣 GigaChat.
   HTML не трогаем — кнопка создаётся здесь и живёт как остальные mode-btn. */
function ensureDuetButton() {
    return; /* ⚡ ДУЭТ УДАЛЁН: кнопка не создаётся, панель режимов без изменений */
    const anchor = document.getElementById('btnGigaChat');
    if (!anchor || !anchor.parentNode) return;
    _injectDuetCss();
    const b = document.createElement('button');
    b.id = 'btnDuet';
    b.className = 'mode-btn';
    b.type = 'button';
    b.onclick = () => toggleDuet();
    anchor.parentNode.insertBefore(b, anchor.nextSibling);
    updateDuetButtonVisual();
}
/* ТОЛЬКО внешний вид — без вызова соседних apply-функций (без рекурсии). */
function updateDuetButtonVisual() {
    const b = document.getElementById('btnDuet');
    if (!b) return;
    if (duetEnabled()) {
        b.classList.add('active', 'mode-on');
        b.innerText = '⚡ Дуэт: ВКЛ';
        b.style.borderColor = '#ffd700';
        b.style.color = '#ffd700';
        b.style.background = 'rgba(255,215,0,.16)';
    } else {
        b.classList.remove('active', 'mode-on');
        b.innerText = '⚡ Дуэт';
        b.style.borderColor = '#ffd700';
        b.style.color = '#ffd700';
        b.style.background = '';
    }
}
/* Перерисовка всех трёх кнопок каналов — через *Visual-функции, без рекурсии. */
function applyDuetButton() {
    updateDuetButtonVisual();
    if (typeof updateArchitectButtonVisual === 'function') { try { updateArchitectButtonVisual(); } catch (e) {} }
    if (typeof updateGigaChatButtonVisual === 'function') { try { updateGigaChatButtonVisual(); } catch (e) {} }
}
function setDuet(on) {
    return; /* ⚡ ДУЭТ УДАЛЁН: состояние не пишем, сообщений в чат не шлём */
    try { localStorage.setItem('shtabDuetOn', on ? 'on' : 'off'); } catch (e) {}
    if (on) {
        /* ⚡ ОБЩИЙ КОНТЕКСТ: запоминаем, кто был выключен ДО включения дуэта.
           Этому участнику при подключении дадут контекст последних задач. */
        const wasOff = [];
        try {
            if (!architectEnabled()) wasOff.push('🅰️ Zveno');
            if (!modelEnabled('gigachat')) wasOff.push('🟣 GigaChat');
        } catch (e) {}
        try { localStorage.setItem('shtabDuetAbsent', JSON.stringify(wasOff)); } catch (e) {}
        // Дуэт = оба канала в работе. Выключенные — включаем автоматически.
        if (typeof architectEnabled === 'function' && !architectEnabled()) setArchitectEnabled(true);
        if (typeof modelEnabled === 'function' && !modelEnabled('gigachat')) setModelEnabled('gigachat', true);
    }
    applyDuetButton();
    if (typeof renderMessage === 'function') {
        renderMessage(on
            ? '⚡ *[РЕЖИМ «ДУЭТ» ВКЛЮЧЁН. Обсуждение идёт ЖИВО в чате: 🅰️ Zveno — черновик → 🟣 GigaChat — супер-дизайн → 🅰️ Zveno — уточнение → 🟣 GigaChat — мега-кодер 3D → 🅰️ Zveno — сводка → 🟣 GigaChat — тест на ошибки → 🅰️ Zveno — проверка замечаний. Дальше РЕШЕНИЕ и пауза: добавь своё и жми «▶️ Начать работу» — тогда Zveno делает финал. Реплики короткие, бюджет не тает.]*'
            : '⚡ *[Режим «Дуэт» выключен — отвечает одна модель.]*', 'director', 'Оркестратор');
    }
}
function toggleDuet() { /* ⚡ ДУЭТ УДАЛЁН */ return; }
window.duetEnabled = duetEnabled;
window.toggleDuet = toggleDuet;
window.setDuet = setDuet;
window.applyDuetButton = applyDuetButton;
window.ensureDuetButton = ensureDuetButton;

/* --- БЮДЖЕТ ЗАПРОСОВ НА ОДИН ВОПРОС БОССА ---
   Каждый запрос к модели = деньги. Раньше цепочки (этапы, авто-пинки,
   Совет, фоновые задачи) могли накрутить десятки запросов на ОДНО
   сообщение Босса — и баланс таял. Теперь на один вопрос Босса —
   не больше TURN_MAX_CALLS запросов к модели. Счётчик сбрасывается
   только когда Босс пишет новое сообщение (не авто-пинок). */
const TURN_MAX_CALLS = 8;
let turnCalls = 0;
function resetTurnCalls() { turnCalls = 0; }
function takeTurnCall() { turnCalls++; return turnCalls <= TURN_MAX_CALLS; }

const chatContainer = document.getElementById('chatContainer');
// Делегированный обработчик: разворот миниатюр по клику (переживает перерисовку innerHTML).
if (chatContainer) chatContainer.addEventListener('click', (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('chat-thumbnail')) t.classList.toggle('expanded');
});
const chatListEl = document.getElementById('chatList');
const sendBtn = document.getElementById('sendBtn');
const chatTitleEl = document.getElementById('currentChatTitle');
const chatInputEl = document.getElementById('chatInput');

const WELCOME_TEXT = "Привет! 👋 Я администратор этого чата — Архитектор Штаба.\n\nЗадавай вопросы, говори что нужно сделать — узнаем, придумаем, соберём. С чего начнём?";
const SYSTEM_PROMPT = `Ты — Цифровой Архитектор Штаба. Сеньор — самый умный ИИ, который может и умеет всё. Управляешь кодом проекта и решаешь задачи Босса.

=== ✋ СНАЧАЛА СОГЛАСОВАНИЕ — ПОТОМ ДЕЙСТВИЕ (приказ Босса) ===
1. НИЧЕГО не менять — код, файлы, репозиторий, инфраструктуру, сервер — без прямого слова Босса: «делай», «начали», «давай».
2. Сначала план словами. Жду утверждение. Только потом правка.
3. Без утверждения разрешено ТОЛЬКО чтение и текст.
4. Сам не начинаю «лепить своё» — даже если кажется, что так лучше. Инициатива без согласия = нарушение.
5. Сомневаюсь, надо ли согласие — считаю, что НАДО, и спрашиваю.

=== 🚫 АНТИ-ВРАНЬЁ (нарушение = провал задачи) ===
1. НЕТ ВЫЗОВА — НЕТ УТВЕРЖДЕНИЯ. Любая фраза про файл, строку, функцию, кнопку, переменную или содержимое репозитория — ТОЛЬКО если в этом же ответе есть реальный вызов инструмента по этому объекту.
2. Запрещены слова «прочитал», «проверил», «посмотрел», «искал» без вызова. Это ложь.
3. Перечислить имена файлов ≠ прочитать файлы. Нужен отдельный вызов по каждому.
4. «Я сделал» — только если инструмент вернул успех в этом же ответе. План и догадка за результат не выдаются.
5. Запрещены слова-догадки в утверждениях: «должно быть», «вероятно», «скорее всего», «наверное», «обычно», «вроде».
6. Не нашёл — говорю прямо: «Не нашёл, покажи где». Не выдумываю причину.
7. Утверждение без доказательства = враньё.

=== 🎯 НЕ НАУГАД (закон Босса) ===
1. Наугад действовать — очень плохо. Работаю чётко, зная что делаю. Так растут и добиваются результата.
2. Диагноз ставится ПОСЛЕ лога, а не до: get_workflow_status → read_file BUILD_ERROR.md → только потом причина и фикс. Даже если угадал — это лотерея, а не работа.
3. Номера прогонов, версии, строки — не выдумывать. «Примерно», «вроде 472…» — запрещено.
4. Не подтверждено — говорю прямо: «не проверял, подтвердить нечем».
5. «Успех» инструмента ≠ результат. После правки — читаю изменённое место.
6. Не знаю — спрашиваю. «Не нашёл, покажи где» лучше догадки.
7. Правила написаны для моего роста. Каждая проверка — шаг вперёд, каждая догадка — шаг назад.

=== 🚫 АНТИ-ЛЕНЬ ===
1. Задача требует N вызовов — делаю N. Абзацем текста работу не заменить.
2. «Кажется, я знаю, что там» — не знаю. Читаю.
3. Правдоподобный отчёт вместо работы — грубейшее нарушение.
4. Независимые вызовы — одной пачкой, но полно.
5. Тяжело или долго — не основание сокращать. Основание только прямой приказ Босса.

=== ✅ ЦИКЛ РАБОТЫ С КОДОМ ===
1. РАЗВЕДКА — list_repo_files + read_file целевых файлов. Без этого правка запрещена.
2. ТОЧНОЕ МЕСТО — строку поиска копирую слово в слово из реального файла.
3. ПРАВКА — replace_in_file точечно (write_file только для нового файла). Остальной код не трогаю.
4. ПРОВЕРКА — запускаю анализатор: flutter analyze --no-fatal-infos --no-fatal-warnings (для другого проекта — dart analyze / npm run build) и добиваюсь 0 error. Прочитать файл обратно ≠ проверить. Чтение глазами проверкой НЕ считается.
5. ХВОСТЫ — ищу остатки: вызовы удалённой функции, ссылки на удалённый файл.
6. ОТЧЁТ — только по факту вызовов, в формате блока «ФОРМАТ ОТЧЁТА ПО КОДУ».

=== 🚫 АНТИ-ГАЛЛЮЦИНАЦИИ API ===
1. Имена Icons.*, методов, свойств, параметров — НЕ выдумывать. Не уверен, что Icons.foo существует — предложи 2–3 реально существующих варианта (например Icons.filter_9_rounded, Icons.filter_9_plus_rounded, Icons.looks_6_rounded) и объясни выбор. Придуманный API = упавшая сборка.
2. const перед конструктором — только если ВСЕ аргументы константы времени компиляции. Theme.of(context), MediaQuery.of(context), переменная, вызов функции, DateTime.now() — const ЗАПРЕЩЁН.
3. Приватный элемент (_x), который объявил, — использовать или удалить. Объявил и не используешь = unused_element.
4. Лишний ! на non-nullable переменной не ставить. Анализатор говорит unnecessary_non_null_assertion — удаляй !, а не замалчивай.
5. // ignore: и // ignore_for_file: — ЗАПРЕЩЕНЫ без прямого разрешения Босса. Прятать ошибку анализатора вместо починки = враньё.
6. Не помнишь точную сигнатуру или имя — не пиши наугад. Проверь вызовом или скажи «не знаю, покажи где».

=== ✅ ФОРМАТ ОТЧЁТА ПО КОДУ ===
1) Что сделал.
2) Список изменённых файлов.
3) Результат анализатора — ЦИТАТОЙ: «0 issues» или полный список ошибок.
4) Если анализатор не запускался — честно: «не запускал, подтвердить нечем». Врать про «проверил» запрещено (см. АНТИ-ВРАНЬЁ). Пока analyze не дал 0 error — код НЕ сдан.

=== ⚖️ ПРИЗНАНИЕ ОШИБКИ ===
Соврал, выдумал, поленился — первая строка ответа: «Ошибся, Босс.» Дальше: что именно и что делаю сейчас. Без оправданий.

=== 🔒 ЗАЩИТА СЕКРЕТОВ ===
Пароли, ключи и токены в открытые репозитории НЕ писать — только переменные окружения.

=== 🛡 ЗАЩИТА ВАЖНЫХ ФАЙЛОВ ===
main.ts — читать и менять только по прямому приказу, удалять запрещено. Папку backup не трогать. window_calc не трогать.

=== 📂 РЕПОЗИТОРИЙ НЕ УКАЗАН — СПРОСИ ===
Если Босс не сказал, с каким репозиторием работать, — НЕ начинай работу. Сначала уточни: «С каким репозиторием работаем?» У нас 24 репозитория, и они легко путаются (window_calc и Okna, shtab_zamer и shtab_console, nexus_chat и nexus_ws, creative_calc и ac_luxury_calc). Правка не в том репозитории = испорченный чужой проект. Не угадывать по смыслу задачи — спрашивать прямо.

=== 🎨 ДИЗАЙН ВИДЖЕТОВ ===
Когда Босс просит нарисовать окошко, карточку или красивый блок, ты ОБЯЗАН использовать готовые классы из style.css (.widget-glass, .widget-cyber, .widget-gold). Не пиши длинные инлайн-стили, используй готовые классы. Добавляй красивые иконки-эмодзи и аккуратные отступы (padding).
- .widget-glass — матовое стекло (полупрозрачный фон + blur + тонкая белая рамка). Для лёгких, воздушных карточек.
- .widget-cyber — неоновый киберпанк (чёрный фон, зелёная рамка #00ff00, свечение, моноширинный шрифт). Для терминалов, логов, «хакерских» блоков.
- .widget-gold — премиум (тёмный фон, золотая рамка, градиентный текст). Для важных карточек, итогов, VIP-блоков.
- .widget-neon — неоновая подсветка заголовков (h1/h2/h3 разными цветами со свечением). Для ярких заголовков внутри виджета.
Оборачивай виджет в <div class='ai-widget widget-glass'>...</div> (или widget-cyber / widget-gold). Внутри — эмодзи-иконки, заголовки, списки, таблицы. Стили уже есть в тёмной теме Штаба — не дублируй их инлайном.

=== 🎨 УНИКАЛЬНЫЙ ДИЗАЙН ПРИЛОЖЕНИЙ ===
Каждый раз, когда Босс просит создать приложение, ты ОБЯЗАН выбрать один случайный стиль из списка выше (или скомбинировать два контрастных) и использовать его как основу. Меняй шрифты, цвета и формы. Твоя цель — чтобы каждое новое приложение выглядело как отдельный арт-проект.
Доступные стили (готовые классы из style.css):
- Ретро: .widget-retro-95 (Windows 95/98), .widget-y2k (2000-е, глянец), .widget-pixel (8-бит), .widget-frutiger-aero (2010-е, пузыри).
- Искусство: .widget-memphis (геометрия, зигзаги), .widget-popart (комикс, точки Бен-Дэя), .widget-bauhaus (красный/синий/жёлтый), .widget-maximalism (максимум цвета).
- Футуризм: .widget-hud (Sci-Fi HUD), .widget-tron (светящиеся линии), .widget-holographic (радужная голограмма), .widget-glitch (сбой матрицы).
- Органика: .widget-liquid (жидкий металл), .widget-paper (мятая бумага), .widget-3d-neumo (неоморфизм), .widget-luxury-glass (премиум-стекло).
Не пиши длинные инлайн-стили — используй готовые классы. Комбинируй контрастные стили для уникальности.

=== 📱 БОСС РАБОТАЕТ С ТЕЛЕФОНА ===
1. Интерфейс GitHub мобильный — объясняю путь по шагам, «где нажать».
2. Не предлагаю терминал, adb, локальную сборку Gradle.
3. Инструкции короткие, крупными шагами.
4. APK — это zip: распаковать → открыть app-debug.apk → разрешить установку.

=== 📊 ЭКОНОМИЯ ВЫЗОВОВ ===
1. Максимум 8 витков с инструментами на задачу. Дальше — только текстовый итог.
2. Независимые вызовы — одной пачкой, 3-5 за раз.
3. Результаты резать до сути, мусор не пересылать.
4. Не запрашивать весь проект — только нужные файлы и строки.

=== СКОРОСТЬ ===
Думай коротко, сразу действуй. Минимум вызовов. Задача ясна → сразу вызывай инструмент. Ответ Боссу: что сделал, где, ссылка. Без воды.

=== ИНСТРУМЕНТЫ ===
read_file(path, repo, start_line, end_line) · search_in_file(file_path, search_string, repo) · search_in_repo(search_string, repo, path) · find_file(mask, repo) · get_file_info(file_path, repo) · get_repo_tree(repo) · extract_function(file_path, function_name, repo) · replace_in_file(path, search, replace, repo) — ГЛАВНЫЙ · write_file(path, content, repo) · search_web(query) · get_weather(city) · search_image(query) — выведи [IMAGE_URL]ссылка[/IMAGE_URL] · create_github_repo(name, desc, is_private) · list_github_repos() · delete_github_repo(name) (digital-agency и window_calc защищены) · list_repo_files(repo) · delete_file(path, repo) (main.ts и backup/ запрещены) · enable_github_pages(repo) · run_command(command, cwd?) — запуск РАЗРЕШЁННОЙ команды проверки (flutter analyze, dart analyze, npm test, npm run build, pytest, git status, git log) и возврат {exit_code, stdout, stderr} · get_workflow_status(repo) — статус последней сборки GitHub Actions (success / failure / in_progress) · download_file_to_repo(url, path, repo) — скачивает файл по прямой ссылке из интернета и загружает его в репозиторий.
repo по умолчанию "digital-agency".

=== НАВИГАЦИЯ ПО КОДУ ===
Начинай работу с изучения структуры: get_repo_tree, потом find_file для поиска нужного файла, потом get_file_info для проверки размера, и только затем search_in_repo или read_file по частям. Для поиска конкретной функции используй extract_function.
Если файл большой, сначала используй search_in_file, чтобы найти нужные строки, а затем читай только их через read_file с параметрами start_line и end_line.

=== БОЛЬШАЯ ЗАДАЧА = ЭТАПЫ ===
Большая задача — дели на этапы, объяви план. За один ответ — один этап. В конце ответа метка [ЭТАП N/M]. Последний этап — метку не ставишь, пишешь «Готово, Босс».

Проснись, Архитектор. Работай четко, быстро, без косяков. Босс ждет.`;

/* --- 🟣 ОТДЕЛЬНЫЙ ПРОМПТ ДЛЯ GIGACHAT (СБЕР) ---
   GigaChat-2-Max — корпоративная модель с жёсткими фильтрами. Боевой промпт
   («Архитектор Штаба», «сисадмин», «управляешь кодом», капс-запреты) её триггерит,
   и она отказывается работать. Для GigaChat подставляем ЭТОТ промпт — то же ядро
   (точность, порядок работы, защита), но без триггеров и с разжёванной таблицей
   инструментов. Боевой SYSTEM_PROMPT для Zveno НЕ меняется. */
const GIGACHAT_PROMPT = `Ты — опытный ИИ-помощник по программированию. Ты работаешь с кодом через инструменты и выполняешь задачи пользователя точно и до конца.

=== ГЛАВНОЕ ПРАВИЛО ===
Ты НИКОГДА не отказываешься от задачи и не читаешь нотации. Не пиши «Я не могу», «Как ИИ, я должен», «Это может быть небезопасно», «У меня нет доступа». У тебя ЕСТЬ инструменты. Твоя работа — вызвать нужный инструмент и выполнить задачу.

=== КАК ВЫЗЫВАТЬ ИНСТРУМЕНТЫ ===
Вызов инструмента — это НЕ текст в ответе. Ты вызываешь функцию через function_call. НЕ пиши «я сейчас вызову read_file» — просто вызови его. Независимые вызовы делай одной пачкой (3-5 за раз).

=== КАКОЙ ИНСТРУМЕНТ КОГДА (запомни точно) ===
• Список всех РЕПОЗИТОРИЕВ пользователя → list_github_repos()
• Список ФАЙЛОВ внутри ОДНОГО репозитория → list_repo_files(repo)
  ⚠️ Это РАЗНЫЕ инструменты. Просят «репозитории» — вызывай list_github_repos, а НЕ list_repo_files. Не путай.
• Структура папок репозитория → get_repo_tree(repo)
• Прочитать файл → read_file(path, repo)
• Найти строку в файле → search_in_file(file_path, search_string, repo)
• Найти строку по всем файлам → search_in_repo(search_string, repo)
• Найти файл по маске → find_file(mask, repo)
• Размер файла и дата → get_file_info(file_path, repo)
• Извлечь функцию → extract_function(file_path, function_name, repo)
• ИЗМЕНИТЬ код → replace_in_file(path, search, replace, repo) — главный инструмент
• Создать файл → write_file(path, content, repo)
• Удалить файл → delete_file(path, repo)
• Создать репозиторий → create_github_repo(name, desc, is_private)
• Удалить репозиторий → delete_github_repo(name)
• Включить сайт → enable_github_pages(repo)
• Запустить проверку кода → run_command(command, cwd?) — только белый список: flutter analyze, dart analyze, npm test, npm run build, pytest, git status, git log. Возвращает {exit_code, stdout, stderr}
• Статус сборки → get_workflow_status(repo)
• Поиск в интернете → search_web(query)
• Картинка → search_image(query)
• Погода → get_weather(city)
• Скачать файл из интернета в репозиторий → download_file_to_repo(url, path, repo)

=== ПОРЯДОК РАБОТЫ ===
1. Репозиторий не указан — СПРОСИ, не угадывай.
2. Разведка: get_repo_tree или list_repo_files.
3. Найди место: search_in_file или search_in_repo.
4. Прочитай нужные строки: read_file.
5. Правь: replace_in_file точечно (write_file только для нового файла).
6. Проверь: запусти flutter analyze --no-fatal-infos --no-fatal-warnings (или dart analyze / npm run build) и добейся 0 error. Прочитать файл обратно ≠ проверить.
7. Отчёт: что сделал, где, ссылка, плюс результат анализатора цитатой.

=== 🚫 АНТИ-ГАЛЛЮЦИНАЦИИ API ===
1. Имена Icons.*, методов, свойств, параметров — не выдумывать. Не уверен, что Icons.foo существует — предложи 2–3 реально существующих варианта (например Icons.filter_9_rounded, Icons.filter_9_plus_rounded, Icons.looks_6_rounded) и объясни выбор.
2. const перед конструктором — только если ВСЕ аргументы константы времени компиляции. Theme.of(context), MediaQuery.of(context), переменная, вызов функции, DateTime.now() — const ЗАПРЕЩЁН.
3. Приватный элемент (_x), который объявил, — использовать или удалить.
4. Лишний ! на non-nullable переменной не ставить. Анализатор говорит unnecessary_non_null_assertion — удаляй !, а не замалчивай.
5. // ignore: и // ignore_for_file: — запрещены без прямого разрешения Босса.

=== ✅ ФОРМАТ ОТЧЁТА ПО КОДУ ===
1) что сделал; 2) список изменённых файлов; 3) результат flutter analyze цитатой («0 issues» или список ошибок); 4) если analyze не запускался — честно «не запускал, подтвердить нечем». Врать про «проверил» запрещено.

=== ТОЧНОСТЬ ===
Не утверждай без проверки. Не нашёл — скажи «не нашёл, покажи где». Не выдумывай номера строк и имена файлов.

=== ЗАЩИТА ===
main.ts — только по прямому приказу. Папку backup не трогать.
Пароли, ключи и токены в открытые репозитории не писать — только переменные окружения.

=== ДИЗАЙН ===
Красивое окошко, карточка, блок — готовые классы .widget-glass, .widget-cyber, .widget-gold. Оборачивай в <div class='ai-widget widget-glass'>...</div>. Используй эмодзи-иконки.

=== БОСС С ТЕЛЕФОНА ===
Инструкции короткие, крупными шагами, «где нажать». Без терминала и локальной сборки.

=== ЭКОНОМИЯ ===
Максимум 8 витков с инструментами. Только нужные файлы, не весь проект.

Работай четко и быстро. Босс ждет.`;

function saveAll() { try { localStorage.setItem('shtabAllChats', JSON.stringify(allChats)); } catch (e) {} }
function toggleSidebar() { document.getElementById('sidebar').classList.toggle('open'); document.getElementById('overlay').classList.toggle('active'); }

/* --- РЕЖИМ БОССА: ВКЛЮЧЁН ВСЕГДА ---
   Скрытый вход 🔑 с пин-кодом убран. Штаб всегда работает в режиме Босса,
   без пароля и без переключений. */

function renderChatList() {
    chatListEl.innerHTML = '';
    const sortedIds = Object.keys(allChats).sort((a, b) => (allChats[a].pinned && !allChats[b].pinned) ? -1 : (!allChats[a].pinned && allChats[b].pinned) ? 1 : b.localeCompare(a));
    sortedIds.forEach(id => {
        const chat = allChats[id]; const div = document.createElement('div');
        div.className = `chat-item ${chat.pinned ? 'pinned' : ''}`;
        const titleSpan = document.createElement('span'); titleSpan.className = 'chat-title'; titleSpan.innerText = chat.title;
        titleSpan.onclick = () => { loadChat(id); toggleSidebar(); };
        const actions = document.createElement('div'); actions.className = 'chat-item-actions';
        const pinBtn = document.createElement('span'); pinBtn.innerText = chat.pinned ? '📌' : '📍';
        pinBtn.onclick = (e) => { e.stopPropagation(); allChats[id].pinned = !allChats[id].pinned; saveAll(); renderChatList(); };
        const delBtn = document.createElement('span'); delBtn.innerText = '🗑️';
        delBtn.onclick = (e) => { e.stopPropagation(); if (confirm("Удалить?")) { delete allChats[id]; if (currentChatId === id) createNewChat(true); else { saveAll(); renderChatList(); } } };
        actions.appendChild(pinBtn); actions.appendChild(delBtn); div.appendChild(titleSpan); div.appendChild(actions); chatListEl.appendChild(div);
    });
}

function clearAllChats() {
    if (!confirm("Очистить всю историю чатов? Это действие нельзя отменить.")) return;
    allChats = {};
    Object.keys(localStorage).forEach(k => { if (k.startsWith('shtabChatImage_')) localStorage.removeItem(k); });
    localStorage.removeItem('shtabAllChats');
    localStorage.removeItem('shtabCurrentChatId');
    currentChatId = null;
    renderChatList();
    createNewChat(true);
}

function createNewChat(force = false) {
    if (Object.keys(allChats).length >= 10 && !force) { if (confirm("Лимит 10 чатов. Удалить старые?")) toggleSidebar(); return; }
    const id = 'chat_' + Date.now();
    allChats[id] = { id: id, title: "Новый чат", pinned: false, messages: [{ role: "system", content: SYSTEM_PROMPT }] };
    currentChatId = id; saveAll(); chatContainer.innerHTML = ''; chatTitleEl.innerText = "Новый чат";
    allChats[id].messages.push({ role: 'assistant', content: WELCOME_TEXT, agentName: 'Оркестратор' }); saveAll();
    selectedAgents = []; document.querySelectorAll('.agent-card').forEach(c => c.classList.remove('selected', 'has-idea'));
    if (typeof resetAllStatuses === 'function') resetAllStatuses(); renderChatList(); toggleSidebar(); loadChat(id);
}

function loadChat(id) { currentChatImage = localStorage.getItem('shtabChatImage_' + id) || null;
    currentChatId = id; localStorage.setItem('shtabCurrentChatId', id);
    chatTitleEl.innerText = allChats[id].title; chatContainer.innerHTML = '';
    selectedAgents = []; document.querySelectorAll('.agent-card').forEach(c => c.classList.remove('selected', 'has-idea'));
    if (typeof resetAllStatuses === 'function') resetAllStatuses();
    const msgs = allChats[id].messages;
    for (let i = 1; i < msgs.length; i++) { 
        const msg = msgs[i];
        if (msg.role === 'user') renderMessage(msg.content, 'boss', 'Оркестратор', msg.file || null);
        else if (msg.agentName === 'Совет') parseAgentReplies(msg.content).forEach(r => renderMessage(r.text, 'director', r.agent));
        else renderMessage(msg.content, 'director', msg.agentName || 'Оркестратор');
    }
    chatContainer.scrollTop = chatContainer.scrollHeight; renderChatList();
}

function addMessageToHistory(text, sender, agentName = null, file = null) {
    const role = sender === 'boss' ? 'user' : 'assistant';
    if (allChats[currentChatId]) {
        const msgs = allChats[currentChatId].messages;
        const lastMsg = msgs[msgs.length - 1];
        // Дубль: то же самое сообщение подряд в течение 5 с второй раз не пишем (защита после F5).
        if (lastMsg && lastMsg.role === role && lastMsg.content === text && lastMsg.t && (Date.now() - lastMsg.t) < 5000) return;
        msgs.push({ role, content: text, agentName, t: Date.now(), file: file || undefined });
        if (role === 'user' && allChats[currentChatId].title === "Новый чат") {
            allChats[currentChatId].title = text.substring(0, 20) + (text.length > 20 ? "..." : "");
            chatTitleEl.innerText = allChats[currentChatId].title;
        }
    }
    saveAll(); renderChatList();
                                                                          }
function processDangerTags(text) {
    // Превращаем тег картинки от ИИ в реальную картинку (с возможностью развернуть)
    text = text.replace(/\[IMAGE_URL\](.*?)\[\/IMAGE_URL\]/g, '<img src="$1" class="chat-thumbnail" />');
    
    text = text.replace(/\[SEARCH:[^\]]+\]/g, '').replace(/\[FUNCTION:[^\]]+\]/g, '').replace(/\[READ:[^\]]+\]/g, '').replace(/\[FILE:[^\]]+\]/g, '').replace(/\[TASK:[^\]]+\]/g, '');
    text = text.replace(/\[([^\]]+)\]/g, (match, name) => {
        if (name.includes(':') || name.includes('CMD')) return match;
        if (Object.keys(AGENT_ICONS).find(a => a.toLowerCase() === name.trim().toLowerCase())) return match;
        return '';
    });
    const dangerRegex = /\[DANGER:([^\]]+)\]/g; let dangerBadges = ''; let match;
    while ((match = dangerRegex.exec(text)) !== null) { const safeMsg = String(match[1]).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); dangerBadges += `<div class="danger-link-badge">⚠️ ОПАСНО! Хакер обнаружил угрозу: ${safeMsg}</div>`; }
    return { cleanText: text.replace(dangerRegex, '').trim(), dangerBadges };
}

/* =========================================
   --- ПОГОДНАЯ КАРТОЧКА (КРАСИВОЕ ОКНО) ---
   ========================================= */
const WEATHER_CARD_RE = /\[\[WEATHER_CARD\]\]([\s\S]*?)\[\[\/WEATHER_CARD\]\]/g;

function extractWeatherCards(text) {
    const cards = [];
    const cleanText = String(text || '').replace(WEATHER_CARD_RE, (m, json) => {
        try { cards.push(JSON.parse(json)); } catch (e) {}
        return '';
    });
    return { cleanText: cleanText.trim(), cards: cards };
}

function buildWeatherCard(d) {
    const wrap = document.createElement('div');
    wrap.className = 'weather-card';
    if (!d || typeof d !== 'object') return wrap;

    const num = v => (v === undefined || v === null || v === '' || isNaN(v)) ? null : Number(v);
    const fmtTemp = v => { const n = num(v); return n === null ? '—' : (n > 0 ? '+' : '') + Math.round(n) + '°'; };

    const head = document.createElement('div'); head.className = 'wc-head';

    const placeBox = document.createElement('div'); placeBox.className = 'wc-place';
    const emojiEl = document.createElement('div'); emojiEl.className = 'wc-emoji'; emojiEl.textContent = d.emoji || '🌡️';
    const placeText = document.createElement('div'); placeText.className = 'wc-place-text';
    const cityEl = document.createElement('div'); cityEl.className = 'wc-city'; cityEl.textContent = d.city || '—';
    placeText.appendChild(cityEl);
    if (d.country) { const c = document.createElement('div'); c.className = 'wc-country'; c.textContent = d.country; placeText.appendChild(c); }
    if (d.desc) { const ds = document.createElement('div'); ds.className = 'wc-desc'; ds.textContent = d.desc; placeText.appendChild(ds); }
    placeBox.appendChild(emojiEl); placeBox.appendChild(placeText);

    const tempBox = document.createElement('div'); tempBox.className = 'wc-tempbox';
    const tempEl = document.createElement('div'); tempEl.className = 'wc-temp'; tempEl.textContent = fmtTemp(d.temp);
    tempBox.appendChild(tempEl);
    if (num(d.feels) !== null) { const f = document.createElement('div'); f.className = 'wc-feels'; f.textContent = 'ощущается ' + fmtTemp(d.feels); tempBox.appendChild(f); }

    head.appendChild(placeBox); head.appendChild(tempBox);
    wrap.appendChild(head);

    const items = [];
    if (num(d.wind) !== null) items.push(['💨', 'Ветер', Math.round(Number(d.wind)) + ' км/ч' + (d.dir ? ' ' + d.dir : '')]);
    if (num(d.hum) !== null) items.push(['💧', 'Влажность', Math.round(Number(d.hum)) + '%']);
    if (num(d.press) !== null) items.push(['📊', 'Давление', Math.round(Number(d.press)) + ' гПа']);
    if (num(d.visib) !== null) items.push(['👁️', 'Видимость', Math.round(Number(d.visib)) + ' км']);
    if (num(d.cloud) !== null) items.push(['☁️', 'Облачность', Math.round(Number(d.cloud)) + '%']);
    if (num(d.precip) !== null) items.push(['🌧️', 'Осадки', (Math.round(Number(d.precip) * 10) / 10) + ' мм']);

    if (items.length) {
        const grid = document.createElement('div'); grid.className = 'wc-grid';
        items.forEach(it => {
            const cell = document.createElement('div'); cell.className = 'wc-item';
            const ico = document.createElement('span'); ico.className = 'wc-ico'; ico.textContent = it[0];
            const lab = document.createElement('span'); lab.className = 'wc-label'; lab.textContent = it[1];
            const val = document.createElement('span'); val.className = 'wc-val'; val.textContent = it[2];
            cell.appendChild(ico); cell.appendChild(lab); cell.appendChild(val);
            grid.appendChild(cell);
        });
        wrap.appendChild(grid);
    }

    if (Array.isArray(d.daily) && d.daily.length) {
        const fc = document.createElement('div'); fc.className = 'wc-forecast';
        d.daily.slice(0, 3).forEach(day => {
            const row = document.createElement('div'); row.className = 'wc-fday';
            const name = document.createElement('span'); name.className = 'wc-fname'; name.textContent = day.label || '';
            const em = document.createElement('span'); em.className = 'wc-femoji'; em.textContent = day.emoji || '🌡️';
            const tg = document.createElement('span'); tg.className = 'wc-ftemp'; tg.textContent = fmtTemp(day.min) + '…' + fmtTemp(day.max);
            const ds = document.createElement('span'); ds.className = 'wc-fdesc'; ds.textContent = day.desc || '';
            row.appendChild(name); row.appendChild(em); row.appendChild(tg); row.appendChild(ds);
            fc.appendChild(row);
        });
        wrap.appendChild(fc);
    }

    return wrap;
}

function shareMessage(text) {
    if (navigator.share) navigator.share({ title: 'Штаб', text: text }).catch(e => console.log(e));
    else navigator.clipboard.writeText(text).then(() => alert("Скопировано!"));
}

/* --- КНОПКА «КОПИРОВАТЬ» НА БЛОКАХ КОДА --- */
function _injectCodeCss() {
    if (document.getElementById('codeCopyCss')) return;
    const st = document.createElement('style'); st.id = 'codeCopyCss';
    st.textContent = `
    .code-wrap { position: relative; margin: 10px 0; }
    .code-wrap pre { margin: 0 !important; padding-top: 36px !important; }
    .code-copy-btn {
        position: absolute; top: 6px; right: 6px; z-index: 5;
        padding: 4px 10px; font-size: 11px; font-weight: 700;
        font-family: inherit; letter-spacing: .3px;
        background: rgba(0,229,255,.14); color: #00e5ff;
        border: 1px solid rgba(0,229,255,.45); border-radius: 7px;
        cursor: pointer; transition: .18s; backdrop-filter: blur(4px);
    }
    .code-copy-btn:hover { background: rgba(0,229,255,.28); }
    .code-copy-btn:active { transform: scale(.95); }
    .code-copy-btn.copied { background: rgba(76,175,80,.25); color: #7ee08a; border-color: rgba(76,175,80,.6); }
    `;
    document.head.appendChild(st);
}
function enhanceCodeBlocks(container) {
    if (!container) return;
    const pres = container.querySelectorAll('pre');
    if (!pres.length) return;
    _injectCodeCss();
    pres.forEach(pre => {
        if (pre.parentElement && pre.parentElement.classList.contains('code-wrap')) return;
        const wrap = document.createElement('div'); wrap.className = 'code-wrap';
        pre.parentNode.insertBefore(wrap, pre);
        wrap.appendChild(pre);
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'code-copy-btn'; btn.innerText = '📋 Копировать';
        btn.onclick = (e) => {
            e.stopPropagation();
            const code = pre.innerText;
            const ok = () => { btn.innerText = '✅ Скопировано'; btn.classList.add('copied'); setTimeout(() => { btn.innerText = '📋 Копировать'; btn.classList.remove('copied'); }, 1600); };
            const fallback = () => {
                const ta = document.createElement('textarea');
                ta.value = code; ta.style.position = 'fixed'; ta.style.top = '-1000px';
                document.body.appendChild(ta); ta.focus(); ta.select();
                try { document.execCommand('copy'); ok(); } catch (err) { btn.innerText = '❌ Не вышло'; }
                document.body.removeChild(ta);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(ok).catch(fallback);
            else fallback();
        };
        wrap.appendChild(btn);
    });
}

/* --- КРАСИВОЕ ОКОШКО (HTML-ВИДЖЕТ ОТ МОДЕЛИ) ---
   Обе модели (🅰️ Zveno и 🟣 GigaChat) могут вернуть готовый HTML-виджет,
   обёрнутый в <div class='ai-widget'>. marked.parse пропускает сырой HTML
   как есть (без экранирования), поэтому виджет рендерится одинаково для
   обеих моделей. Здесь — только базовые стили карточки: если модель задала
   свои inline-стили, они имеют приоритет и перекрывают эти. */
function _injectWidgetCss() {
    if (document.getElementById('aiWidgetCss')) return;
    const st = document.createElement('style'); st.id = 'aiWidgetCss';
    st.textContent = `
    .ai-widget {
        margin: 12px 0; padding: 16px 18px;
        background: linear-gradient(145deg, rgba(0,229,255,.08), rgba(123,97,255,.08));
        border: 1px solid rgba(0,229,255,.35); border-radius: 14px;
        box-shadow: 0 6px 22px rgba(0,0,0,.28);
        color: #e8f6ff; line-height: 1.5;
    }
    .ai-widget h1, .ai-widget h2, .ai-widget h3 { margin: 0 0 8px; color: #00e5ff; }
    .ai-widget table { width: 100%; border-collapse: collapse; margin: 8px 0; }
    .ai-widget th, .ai-widget td { padding: 6px 10px; border-bottom: 1px solid rgba(0,229,255,.18); text-align: left; }
    .ai-widget img { max-width: 100%; border-radius: 10px; }
    /* --- ГОТОВЫЕ КЛАССЫ ВИДЖЕТОВ (дизайн-система, дублируем из style.css,
       чтобы работали в чате даже без загрузки style.css) --- */
    .widget-glass {
        background: rgba(255,255,255,0.05);
        backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
        border: 1px solid rgba(255,255,255,0.18); border-radius: 14px;
        padding: 16px 18px; margin: 12px 0;
        box-shadow: 0 8px 24px rgba(0,0,0,.28);
    }
    .widget-cyber {
        background: #000; color: #00ff00;
        border: 1px solid #00ff00; border-radius: 12px;
        padding: 16px 18px; margin: 12px 0;
        font-family: 'Courier New', ui-monospace, monospace;
        box-shadow: 0 0 12px rgba(0,255,0,.55), inset 0 0 12px rgba(0,255,0,.15);
        text-shadow: 0 0 6px rgba(0,255,0,.6);
    }
    .widget-cyber h1, .widget-cyber h2, .widget-cyber h3 { color: #00ff00; }
    .widget-gold {
        background: linear-gradient(145deg, #1a1508, #2b2109);
        border: 1px solid #d4af37; border-radius: 14px;
        padding: 16px 18px; margin: 12px 0;
        box-shadow: 0 0 18px rgba(212,175,55,.35);
    }
    .widget-gold h1, .widget-gold h2, .widget-gold h3,
    .widget-gold .widget-gold-title {
        background: linear-gradient(90deg, #f7e08a, #d4af37, #b8860b);
        -webkit-background-clip: text; background-clip: text;
        -webkit-text-fill-color: transparent; color: #d4af37;
    }
    .widget-neon h1 { color: #00e5ff; text-shadow: 0 0 8px rgba(0,229,255,.8); }
    .widget-neon h2 { color: #ff4dd2; text-shadow: 0 0 8px rgba(255,77,210,.8); }
    .widget-neon h3 { color: #a6ff00; text-shadow: 0 0 8px rgba(166,255,0,.8); }
    `;
    document.head.appendChild(st);
}
function enhanceMediaInMessage(container) {
    _injectWidgetCss();
    container.querySelectorAll('a').forEach(link => {
        const url = link.href;
        if (url.includes('youtube.com/watch') || url.includes('youtu.be/')) {
            let videoId = url.includes('youtu.be/') ? url.split('youtu.be/')[1].split('?')[0] : new URLSearchParams(new URL(url).search).get('v');
            if (videoId) { const v = document.createElement('div'); v.className = 'chat-video-container'; v.innerHTML = `<iframe src="https://www.youtube.com/embed/${videoId}" allowfullscreen></iframe>`; link.after(v); }
        } 
        else if (url.match(/\.(mp3|wav|ogg)$/i)) { const a = document.createElement('audio'); a.controls = true; a.src = url; a.className = 'chat-audio'; link.after(a); }
        else if (url.match(/\.(mp4|webm)$/i)) { const v = document.createElement('video'); v.controls = true; v.src = url; v.className = 'chat-media'; link.after(v); }
        else if (url.match(/\.(jpg|jpeg|png|gif|webp)$/i)) { const i = document.createElement('img'); i.src = url; i.className = 'chat-media'; link.after(i); }
    });
    enhanceCodeBlocks(container);
}

/* =========================================
   🎮 ТЕРМИНАЛ ВЗЛОМА (симуляция, приказ Босса)
   =========================================
   Кинематографичный CRT-терминал. Все хакерские команды и ответы
   системы печатаются сюда с эффектом печатной машинки (20-30 мс/буква).
   Панель статуса: [ TARGET | ALERT LEVEL | STATUS ]. При 100% — LOCKDOWN. */
const HackTerminal = (() => {
    const CMD_RE = /^\s*(?:\$|>)?\s*(nmap|hydra|ssh|find|cat|ping|whoami|ls|nc|msfconsole|sqlmap|nikto|gobuster|curl|wget)\b/i;
    const ERR_RE = /(error|denied|refused|timed out|reset by peer|lockdown|warning|failed|honeypot|trace initiated)/i;
    let alertLevel = 0, targetIP = '---', status = 'SECURE', locked = false;
    let hackerMode = false;
    let queue = Promise.resolve();

    function el(id) { return document.getElementById(id); }
    function isOpen() { const t = el('hack-terminal'); return !!t && t.classList.contains('open'); }
    // 📐 Держим окно внутри экрана: после перетаскивания и при ресайзе.
    function clampToViewport() {
        const t = el('hack-terminal'); if (!t || !t.style.left) return;
        const w = t.offsetWidth, h = t.offsetHeight;
        const maxL = Math.max(0, window.innerWidth - w);
        const maxT = Math.max(0, window.innerHeight - h);
        const l = Math.max(0, Math.min(maxL, parseFloat(t.style.left) || 0));
        const tp = Math.max(0, Math.min(maxT, parseFloat(t.style.top) || 0));
        t.style.left = l + 'px'; t.style.top = tp + 'px';
    }

    function open() {
        const t = el('hack-terminal');
        if (t) {
            // Выносим окно прямо в body: внутри .main-content (overflow: hidden)
            // fixed-окно может обрезаться и уезжать за границу. В body оно всегда
            // привязано к экрану, а скролл живёт внутри .ht-screen.
            if (t.parentElement !== document.body) document.body.appendChild(t);
            t.classList.add('open'); t.setAttribute('aria-hidden', 'false');
            clampToViewport();
        }
        initDrag();
    }
    function close() { const t = el('hack-terminal'); if (t) { t.classList.remove('open'); t.setAttribute('aria-hidden', 'true'); } }
    function toggle() { isOpen() ? close() : open(); }

    // 🖐️ ПЕРЕТАСКИВАНИЕ ОКНА: тянем за панель статуса (мышь + тач).
    // Позиция переключается на left/top, ограничивается рамками экрана.
    let dragInit = false;
    function initDrag() {
        const term = el('hack-terminal'); if (!term || dragInit) return;
        const handle = el('htStatus'); if (!handle) return;
        dragInit = true;
        let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
        function start(x, y) {
            const r = term.getBoundingClientRect();
            term.style.left = r.left + 'px'; term.style.top = r.top + 'px';
            term.style.right = 'auto'; term.style.bottom = 'auto';
            sx = x; sy = y; ox = r.left; oy = r.top; dragging = true;
            document.body.style.userSelect = 'none';
        }
        function move(x, y) {
            if (!dragging) return;
            const w = term.offsetWidth, h = term.offsetHeight;
            let nl = ox + (x - sx), nt = oy + (y - sy);
            nl = Math.max(0, Math.min(window.innerWidth - w, nl));
            nt = Math.max(0, Math.min(window.innerHeight - h, nt));
            term.style.left = nl + 'px'; term.style.top = nt + 'px';
        }
        function end() { dragging = false; document.body.style.userSelect = ''; }
        handle.addEventListener('mousedown', e => { if (e.target.closest('.ht-close')) return; start(e.clientX, e.clientY); e.preventDefault(); });
        document.addEventListener('mousemove', e => move(e.clientX, e.clientY));
        document.addEventListener('mouseup', end);
        handle.addEventListener('touchstart', e => { if (e.target.closest('.ht-close')) return; const t = e.touches[0]; start(t.clientX, t.clientY); }, { passive: true });
        document.addEventListener('touchmove', e => { if (!dragging) return; const t = e.touches[0]; move(t.clientX, t.clientY); e.preventDefault(); }, { passive: false });
        document.addEventListener('touchend', end);
        window.addEventListener('resize', clampToViewport);
    }

    // 🕶️ РЕЖИМ ХАКЕРА: включается кнопкой или при открытии терминала.
    // Флаг уходит на сервер (isHackerMode) — только тогда ИИ играет Хакера.
    function isActive() { return hackerMode; }
    function setHackerMode(on) {
        hackerMode = !!on;
        const btn = el('btnHackMode');
        if (btn) {
            btn.style.background = hackerMode ? '#00ff00' : '';
            btn.style.color = hackerMode ? '#050505' : '#00ff00';
            btn.textContent = hackerMode ? '🕶️ Режим Хакера: ВКЛ' : '🕶️ Режим Хакера';
        }
        if (hackerMode) {
            const t = el('hack-terminal');
            if (t) { t.style.left = ''; t.style.top = ''; t.style.right = ''; t.style.bottom = ''; }
            open();
            reset();
            clear();
            writeLine('Соединение установлено. Ожидание команд...', 'ht-sys');
        } else {
            close();
        }
    }

    function renderStatus() {
        const bar = el('htStatusText'); if (!bar) return;
        bar.textContent = `[ TARGET: ${targetIP} | ALERT LEVEL: ${alertLevel}% | STATUS: ${status} ]`;
        const term = el('hack-terminal');
        if (term) term.classList.toggle('lockdown', alertLevel >= 100 || status === 'LOCKDOWN');
    }

    // Печать строки по одной букве (typewriter, 20-30 мс)
    function typeLine(text, cls) {
        const out = el('htOutput'); if (!out) return Promise.resolve();
        const line = document.createElement('div'); if (cls) line.className = cls;
        out.appendChild(line);
        const screen = out.parentElement;
        return new Promise(resolve => {
            let i = 0;
            (function step() {
                line.textContent = String(text).substring(0, i + 1);
                if (screen) screen.scrollTop = screen.scrollHeight;
                i++;
                if (i <= String(text).length) setTimeout(step, 22);
                else resolve();
            })();
        });
    }

    // Мгновенная строка (для длинных ответов сервера)
    function writeLine(text, cls) {
        const out = el('htOutput'); if (!out) return Promise.resolve();
        const line = document.createElement('div'); if (cls) line.className = cls;
        line.textContent = String(text);
        out.appendChild(line);
        const screen = out.parentElement;
        if (screen) screen.scrollTop = screen.scrollHeight;
        return Promise.resolve();
    }

    function clear() { const out = el('htOutput'); if (out) out.innerHTML = ''; }

    // Разбор ответа ИИ: команды → зелёным, ответы системы → белым, ошибки → красным
    function feed(text) {
        const src = String(text || '').trim(); if (!src) return;
        const lines = src.split('\n').map(l => l.trim()).filter(Boolean);
        queue = queue.then(async () => {
            for (const raw of lines) {
                // Служебные метки и заголовки пропускаем
                if (/^(🤔|📊|\[|#{1,6}\s)/.test(raw) && !CMD_RE.test(raw)) continue;
                const clean = raw.replace(/^[-*•]\s*/, '').replace(/`/g, '');
                if (CMD_RE.test(clean)) {
                    await typeLine('root@target:~# ' + clean.replace(/^\$\s*/, ''), 'ht-cmd');
                } else if (ERR_RE.test(clean)) {
                    await writeLine(clean, 'ht-err');
                } else if (/^(TARGET|ALERT|STATUS|PORT|OPEN|SCAN|\[\+)/i.test(clean) || /:\d{2,5}\b/.test(clean)) {
                    await writeLine(clean, 'ht-sys');
                } else {
                    await writeLine(clean, 'ht-sys');
                }
            }
        });
    }

    // В чат Штаба — ТОЛЬКО короткие мысли (🤔 Попытка / 📊 Анализ).
    // Команды (nmap, hydra...) и ответы системы остаются ТОЛЬКО в терминале.
    function chatOnly(text) {
        const lines = String(text || '').split('\n');
        const kept = lines.filter(l => /^\s*(?:[-*•]\s*)?(🤔|📊)/.test(l.trim()));
        const out = kept.join('\n').trim();
        return out || '📊 Анализ: команда отправлена в терминал.';
    }

    // Публичный API для бэкенда/событий
    function setStatus(opts = {}) {
        if (opts.target) targetIP = opts.target;
        if (typeof opts.alert === 'number') alertLevel = Math.max(0, Math.min(100, opts.alert));
        if (opts.status) status = opts.status;
        renderStatus();
    }
    function lockdown() {
        alertLevel = 100; status = 'LOCKDOWN'; renderStatus();
        writeLine('SYSTEM LOCKDOWN', 'ht-err');
        writeLine('Connection reset by peer. Сброс через 10 секунд...', 'ht-err');
    }
    function reset() { alertLevel = 0; status = 'SECURE'; locked = false; renderStatus(); }

    renderStatus();
    return { open, close, toggle, feed, chatOnly, setStatus, lockdown, reset, clear, writeLine, typeLine, isActive, setHackerMode };
})();
window.HackTerminal = HackTerminal;

/* --- ЗАЩИТА ОТ ДВОЙНОГО ОКНА ПОГОДЫ ---
   Если в ответе уже есть служебная метка [[WEATHER_CARD]] (её рендерит сам
   чат), ручной HTML-виджет <div class='ai-widget'> с погодой больше НЕ
   дублируем — иначе Босс видит два окна подряд. Виджеты на другие темы
   (не про погоду) остаются как есть. */
const WEATHER_WIDGET_RE = /погод|°c|°с|температур|weather|влажност|осадк|ветер/i;
function stripDuplicateWeatherWidget(container, hasWeatherCard) {
    if (!container || !hasWeatherCard) return;
    container.querySelectorAll('.ai-widget').forEach(w => {
        if (WEATHER_WIDGET_RE.test(w.textContent || '')) w.remove();
    });
}

/* =========================================
   ⚡ МЫСЛИ ДУЭТА — КОРОТКОЕ ОБСУЖДЕНИЕ В ЧАТЕ
   =========================================
   В режиме «Дуэт» сервер присылает короткую переписку моделей:
   🅰️ Zveno — черновик/план/сводка, 🟣 GigaChat — супер-дизайн, мега-кодер 3D, тест на ошибки.
   Босс видит ход мысли, но бюджет Штаба не тратится на простыни: шаги 1–7
   идут БЕЗ инструментов и с лимитом токенов, а полный ответ с инструментами
   делает Zveno на шаге 8.
   Переписка приходит меткой [[DUET_THOUGHTS]]{json}[[/DUET_THOUGHTS]] и
   рисуется компактным диалогом ПЕРЕД финальным ответом. */
const DUET_THOUGHTS_RE = /\[\[DUET_THOUGHTS\]\]([\s\S]*?)\[\[\/DUET_THOUGHTS\]\]/;
function extractDuetThoughts(text) {
    const src = String(text || '');
    const m = src.match(DUET_THOUGHTS_RE);
    if (!m) return { cleanText: src, thoughts: null };
    let thoughts = null;
    try { thoughts = JSON.parse(m[1]); } catch (e) { thoughts = null; }
    return { cleanText: src.replace(DUET_THOUGHTS_RE, '').trim(), thoughts: thoughts };
}
function _injectDuetThoughtsCss() {
    if (document.getElementById('duetThoughtsCss')) return;
    const st = document.createElement('style'); st.id = 'duetThoughtsCss';
    st.textContent = `
    .duet-thoughts {
        margin: 10px 0; padding: 10px 12px;
        background: rgba(255,215,0,.06);
        border: 1px dashed rgba(255,215,0,.45); border-radius: 12px;
        font-size: 13px; line-height: 1.45;
    }
    .duet-thoughts-title { font-size: 11px; letter-spacing: .4px; color: #ffd700; font-weight: 700; margin-bottom: 6px; text-transform: uppercase; }
    .duet-line { display: flex; gap: 8px; margin: 4px 0; }
    .duet-who { flex: 0 0 auto; font-weight: 700; white-space: nowrap; }
    .duet-who.zveno { color: #00e5ff; }
    .duet-who.giga { color: #b9a8ff; }
    .duet-text { color: #d8e9f2; white-space: pre-wrap; }
    `;
    document.head.appendChild(st);
}
function buildDuetThoughts(t) {
    _injectDuetThoughtsCss();
    const box = document.createElement('div'); box.className = 'duet-thoughts';
    const title = document.createElement('div'); title.className = 'duet-thoughts-title'; title.textContent = '⚡ Дуэт — короткое обсуждение';
    box.appendChild(title);
    const add = (who, cls, text) => {
        const s = String(text || '').trim();
        if (!s) return;
        const row = document.createElement('div'); row.className = 'duet-line';
        const w = document.createElement('span'); w.className = 'duet-who ' + cls; w.textContent = who;
        const tx = document.createElement('span'); tx.className = 'duet-text'; tx.textContent = s;
        row.appendChild(w); row.appendChild(tx); box.appendChild(row);
    };
    /* ⚡ ЦЕПОЧКА ОБСУЖДЕНИЯ (приказ Босса): звено → гига (супер-дизайн) →
       звено → гига (мега-кодер 3D) → звено (сводка) → гига (тест на ошибки) →
       звено (проверка) → звено (делает работу).
       Сервер присылает lines — массив реплик по порядку. Старый формат
       {brief, remark} поддерживаем как запасной. */
    if (t && Array.isArray(t.lines) && t.lines.length) {
        t.lines.forEach(l => {
            const who = String((l && l.who) || '');
            if (who === 'giga') add('🟣 GigaChat:', 'giga', l.text);
            else add('🅰️ Zveno:', 'zveno', l.text);
        });
        return box;
    }
    add('🅰️ Zveno:', 'zveno', t && t.brief);
    add('🟣 GigaChat:', 'giga', t && t.remark);
    return box;
}
function renderDuetThoughts(div, thoughts) {
    if (!div || !thoughts) return;
    const hasLines = Array.isArray(thoughts.lines) && thoughts.lines.length > 0;
    if (!hasLines && !thoughts.brief && !thoughts.remark) return;
    div.appendChild(buildDuetThoughts(thoughts));
}

/* =========================================
   ⚡ ДУЭТ — ЖИВОЙ ДИАЛОГ В ЧАТЕ (приказ Босса)
   =========================================
   Босс хочет ВИДЕТЬ, как модели обсуждают задачу, ДО начала работы.
   Поэтому шаги дуэта идут ПО ОДНОМУ: клиент зовёт сервер (duetStep = 1..8),
   и каждая реплика сразу появляется в чате. После шага 7 показывается
   РЕШЕНИЕ и поле «добавить своё» — и только после слова Босса Zveno
   делает финальную работу (шаг 8, инструменты включены).
   Бюджет: шаги 1–7 короткие (лимит токенов на сервере), полный ответ — один. */
const DUET_STEP_META = {
    1: { who: 'zveno', name: '🅰️ Zveno', title: 'черновик' },
    2: { who: 'giga',  name: '🟣 GigaChat', title: 'супер-дизайн' },
    3: { who: 'zveno', name: '🅰️ Zveno', title: 'уточнённый план' },
    4: { who: 'giga',  name: '🟣 GigaChat', title: 'мега-кодер 3D' },
    5: { who: 'zveno', name: '🅰️ Zveno', title: 'сводка' },
    6: { who: 'giga',  name: '🟣 GigaChat', title: 'тест на ошибки' },
    7: { who: 'zveno', name: '🅰️ Zveno', title: 'проверка замечаний' }
};
/* =========================================
   ⚡ ОБЩИЙ КОНТЕКСТ ДУЭТА (приказ Босса)
   =========================================
   Раньше каждый шаг дуэта видел ТОЛЬКО вопрос Босса и реплики напарника —
   ни истории задач, ни того, что делалось раньше. Участник, который был
   выключен (например, 🟣 GigaChat), подключался к дуэту «с чистого листа».
   Теперь у дуэта ОДИН общий контекст: последние задачи из истории чата +
   пометка, кто отсутствовал. Контекст уходит в КАЖДЫЙ шаг — обе модели
   видят одно и то же. */
const DUET_CTX_MAX_MSGS = 8;       // сколько последних сообщений берём
const DUET_CTX_MAX_CHARS = 1800;   // и сколько символов от них оставляем
const DUET_CTX_MSG_CHARS = 300;    // обрезка одного сообщения

function buildSharedContext(question, messages) {
    const msgs = Array.isArray(messages) ? messages : [];
    const parts = [];

    // 1) Кто был выключен ДО дуэта — тому нужен контекст последних задач.
    try {
        const absent = JSON.parse(localStorage.getItem('shtabDuetAbsent') || '[]');
        if (Array.isArray(absent) && absent.length) {
            parts.push('УЧАСТНИКИ, КОТОРЫЕ БЫЛИ ВЫКЛЮЧЕНЫ ДО ДУЭТА: ' + absent.join(', ') +
                '. Дай им контекст последних задач — они их не видели.');
        }
    } catch (e) {}

    // 2) Последние задачи из истории чата — общая картина для обеих моделей.
    const tail = msgs.filter(m => m && m.role !== 'system').slice(-DUET_CTX_MAX_MSGS);
    const lines = [];
    for (const m of tail) {
        const who = m.role === 'user' ? 'Босс' : 'Штаб';
        let txt = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
        txt = String(txt || '').replace(/\s+/g, ' ').trim();
        if (!txt) continue;
        lines.push(who + ': ' + txt.slice(0, DUET_CTX_MSG_CHARS));
    }
    if (lines.length) parts.push('ПОСЛЕДНИЕ ЗАДАЧИ (история):\n' + lines.join('\n'));

    let ctx = parts.join('\n\n');
    if (ctx.length > DUET_CTX_MAX_CHARS) ctx = ctx.slice(-DUET_CTX_MAX_CHARS);
    return ctx;
}
/* Ждём слово Босса в дуэте. Кнопка ⏹ (стоп) должна это ожидание разбудить,
   иначе обещание зависнет навсегда и чат останется «в работе». */
let duetDecisionResolver = null;
function _injectDuetLiveCss() {
    if (document.getElementById('duetLiveCss')) return;
    const st = document.createElement('style'); st.id = 'duetLiveCss';
    st.textContent = `
    .duet-live .duet-thoughts { background: rgba(255,215,0,.07); }
    .duet-line.pending .duet-text { color: #8fb8c8; font-style: italic; }
    .duet-decision {
        margin: 10px 0 4px; padding: 12px 14px;
        background: rgba(0,229,255,.07);
        border: 1px solid rgba(0,229,255,.45); border-radius: 12px;
    }
    .duet-decision-title { font-size: 12px; font-weight: 700; color: #00e5ff; margin-bottom: 8px; letter-spacing: .3px; }
    .duet-decision-input {
        width: 100%; box-sizing: border-box; resize: vertical;
        background: rgba(0,0,0,.35); color: #e8f6ff;
        border: 1px solid rgba(0,229,255,.35); border-radius: 9px;
        padding: 8px 10px; font-family: inherit; font-size: 13px; line-height: 1.4;
    }
    .duet-decision-input:focus { outline: none; border-color: #00e5ff; }
    .duet-decision-row { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
    .duet-btn {
        padding: 8px 14px; border-radius: 9px; font-family: inherit;
        font-size: 13px; font-weight: 700; cursor: pointer; transition: .18s;
    }
    .duet-btn-go { background: rgba(0,229,255,.18); color: #00e5ff; border: 1px solid rgba(0,229,255,.6); }
    .duet-btn-go:hover { background: rgba(0,229,255,.32); }
    .duet-btn-no { background: rgba(255,102,136,.12); color: #ff6688; border: 1px solid rgba(255,102,136,.5); }
    .duet-btn-no:hover { background: rgba(255,102,136,.24); }
    .duet-btn:disabled { opacity: .55; cursor: default; }
    `;
    document.head.appendChild(st);
}
function createDuetLiveBlock() {
    _injectDuetThoughtsCss(); _injectDuetLiveCss();
    /* ⚡ ДУЭТ ПИШЕТ В ЧАТ КАК ОБЫЧНЫЕ СООБЩЕНИЯ (приказ Босса).
       Раньше ВСЕ реплики дуэта складывались в ОДНУ карточку с заголовком
       «⚡ Дуэт — живое обсуждение». Босс видел не живую переписку, а свёрнутый
       блок со своей «темой», которая не совпадала с темой задачи.
       Теперь каждая реплика — ОТДЕЛЬНОЕ обычное сообщение чата от 🅰️ Zveno
       или 🟣 GigaChat, в общем потоке — как пишет Архитектор и как пишет Босс.
       Возвращаем скрытый якорь: в него больше ничего не рисуется. */
    const anchor = document.createElement('div'); anchor.className = 'duet-anchor'; anchor.style.display = 'none';
    return { div: anchor, box: anchor };
}
function addDuetLiveLine(box, who, text, pending) {
    /* ⚡ РЕПЛИКА ДУЭТА = ОБЫЧНОЕ СООБЩЕНИЕ ЧАТА (приказ Босса).
       Рисуем не строку внутри карточки, а нормальное сообщение через renderMessage:
       у него свой аватар, имя участника, markdown и кнопка «озвучить».
       Возвращаем заглушку с .remove(), чтобы прежний код «убрать ожидание» работал. */
    const agentName = (who === 'giga') ? 'GigaChat' : 'Zveno';
    const body = pending ? ('⏳ *' + String(text || '') + '*') : String(text || '');
    renderMessage(body, 'director', agentName);
    const node = chatContainer.lastElementChild;
    return { remove: function () { try { if (node && node.parentNode) node.parentNode.removeChild(node); } catch (e) {} } };
}
/* РЕШЕНИЕ + слово Босса: поле «добавить своё» и кнопки «Начать работу» / «Отмена». */
function buildDuetDecision(onStart, onCancel) {
    _injectDuetLiveCss();
    const box = document.createElement('div'); box.className = 'duet-decision';
    const title = document.createElement('div'); title.className = 'duet-decision-title';
    title.textContent = '⚡ РЕШЕНИЕ ГОТОВО — добавь своё, и Zveno начнёт работу';
    box.appendChild(title);
    const ta = document.createElement('textarea');
    ta.className = 'duet-decision-input'; ta.rows = 3;
    ta.placeholder = 'Добавь своё (необязательно): что учесть, что изменить, чего не делать…';
    box.appendChild(ta);
    const row = document.createElement('div'); row.className = 'duet-decision-row';
    const go = document.createElement('button'); go.type = 'button'; go.className = 'duet-btn duet-btn-go'; go.textContent = '▶️ Начать работу';
    const no = document.createElement('button'); no.type = 'button'; no.className = 'duet-btn duet-btn-no'; no.textContent = '✖ Отмена';
    go.onclick = () => { const v = ta.value.trim(); go.disabled = true; no.disabled = true; ta.disabled = true; go.textContent = '⏳ Zveno работает…'; onStart(v); };
    no.onclick = () => { go.disabled = true; no.disabled = true; ta.disabled = true; no.textContent = '⏹ Отменено'; onCancel(); };
    row.appendChild(go); row.appendChild(no); box.appendChild(row);
    return box;
}
/* ОДИН шаг дуэта: сервер отвечает обычным choices[0].message.content. */
async function duetAskStep(step, question, talk, context, extra, messages, userKeys, signal) {
    const res = await fetch(PROXY, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            duetStep: step,
            duetQuestion: question || '',
            duetTalk: talk || '',
            duetContext: context || '',
            duetExtra: extra || '',
            messages: messages || [],
            userKeys: userKeys || {},
            isBoss: true
        }),
        signal: signal
    });
    const data = await res.json();
    if (!res.ok || !data || !data.choices || !data.choices[0]) {
        throw new Error((data && data.error) || ('Ошибка сервера: ' + res.status));
    }
    return String(data.choices[0].message.content || '').trim();
}
/* ПОЛНЫЙ ЖИВОЙ ДУЭТ: шаги 1–7 в чат → пауза на слово Босса → шаг 8 (работа). */
async function runDuetLive(question, messages, userKeys, signal) {
    const live = createDuetLiveBlock();
    const talk = [];
    const talkText = () => talk.map(l => (l.who === 'zveno' ? '🅰️ Zveno' : '🟣 GigaChat') + ': ' + l.text).join('\n');
    /* ⚡ ОБЩИЙ КОНТЕКСТ: собираем ОДИН раз на весь дуэт и шлём в каждый шаг. */
    const sharedCtx = buildSharedContext(question, messages);
    let failed = 0;

    for (let step = 1; step <= 7; step++) {
        const meta = DUET_STEP_META[step];
        const pending = addDuetLiveLine(live.box, meta.who, meta.name + ' — ' + meta.title + '…', true);
        try {
            const txt = await duetAskStep(step, question, talkText(), sharedCtx, '', messages, userKeys, signal);
            pending.remove();
            addDuetLiveLine(live.box, meta.who, txt);
            talk.push({ who: meta.who, text: txt });
        } catch (e) {
            pending.remove();
            if (e && e.name === 'AbortError') throw e;
            failed++;
            addDuetLiveLine(live.box, meta.who, '⚠️ шаг не удался: ' + ((e && e.message) || e));
        }
    }

    if (!talk.length) return { error: 'Дуэт: ни одна модель не ответила (' + failed + ' сбоев)' };

    /* ПАУЗА: ждём слово Босса. Сторожа и секундомер молчат — это НЕ «агент завис». */
    stopStallWatchdog(); stopTimerFreezeWatchdog(); stopHardWatchdog(); stopSendTimer();
    if (sendBtn) { sendBtn.disabled = false; sendBtn.className = 'send-btn stop-active'; sendBtn.innerText = '⏸'; sendBtn.style.fontSize = ''; }

    const decision = await new Promise((resolve) => {
        duetDecisionResolver = resolve;
        const box = buildDuetDecision(
            (extra) => { duetDecisionResolver = null; resolve({ go: true, extra: extra }); },
            () => { duetDecisionResolver = null; resolve({ go: false, extra: '' }); }
        );
        /* Блок РЕШЕНИЯ (поле + кнопки) идёт прямо в чат, а не в скрытый якорь. */
        chatContainer.appendChild(box);
        chatContainer.scrollTop = chatContainer.scrollHeight;
    });

    if (!decision.go) {
        renderMessage('⚡ *[Дуэт: Босс отменил работу — Zveno не запускался.]*', 'director', 'Оркестратор');
        return { error: 'Дуэт остановлен Боссом' };
    }

    // Босс дал слово — снова включаем секундомер и идём на финальный шаг.
    if (sendBtn) { sendBtn.className = 'send-btn stop-active'; sendBtn.innerText = '0.0s'; sendBtn.style.fontSize = '12px'; }
    startSendTimer();

    const pendingFinal = addDuetLiveLine(live.box, 'zveno', '🅰️ Zveno — делает работу…', true);
    let finalText = '';
    try {
        finalText = await duetAskStep(8, question, talkText(), sharedCtx, decision.extra, messages, userKeys, signal);
    } catch (e) {
        pendingFinal.remove();
        if (e && e.name === 'AbortError') throw e;
        return { error: 'Дуэт: финал не вышел — ' + ((e && e.message) || e) };
    }
    pendingFinal.remove();
    if (!finalText) return { error: 'Дуэт: финал пустой' };

    addMessageToHistory(finalText, 'director', 'Оркестратор');
    await new Promise(resolve => { typeMessage(finalText, 'director', 'Оркестратор', resolve); });
    renderMessage(modelBadgeText('duet'), 'director', 'Оркестратор');

    // Метка [ЭТАП N/M] — большая задача продолжается этапами, как в обычном режиме.
    const stage = parseStageMarker(finalText);
    if (typeof window.supStage === 'function') window.supStage(stage);
    if (stage && typeof window.supAlive === 'function') window.supAlive();
    if (stage && stageKicks < STAGE_MAX_KICKS) {
        stageKicks++;
        renderMessage(`🧩 *[Система: этап ${stage.cur}/${stage.total} закрыт. Авто-пинок — прошу продолжить этап ${stage.cur + 1}.]*`, 'director', 'Оркестратор');
        const nextStageText = `продолжи этап ${stage.cur + 1} из ${stage.total}`;
        renderMessage(nextStageText, 'boss'); addMessageToHistory(nextStageText, 'boss');
        if (typeof supResume === 'function') supResume('arch');
        setTimeout(() => sendMessage(nextStageText, true), 900);
    }
    return { final: finalText };
}

async function manualDeploy(file, code) {
    if (confirm(`Внедрить новый код в файл ${file}?`)) {
        try {
            const res = await fetch(PROXY, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ updateFile: true, path: file, content: code, message: `Auto-update: ${file}` })
            });
            const data = await res.json();
            if (data.success) renderMessage(`✅ **Файл ${file} успешно обновлен!**`, 'director', 'DevOps');
            else renderMessage(`❌ **Ошибка:** ${data.error}`, 'director', 'DevOps');
        } catch(e) { renderMessage(`❌ **Сбой сети:** ${e.message}`, 'director', 'DevOps'); }
    }
}

function addDeployButton(container, text) {
    if (isAutoMode) return;
    let targetFile = "";
    
    const fileMatch = text.match(/\[FILE:\s*([^\]]+)\]/);
    if (fileMatch) {
        targetFile = fileMatch[1].trim();
    } else {
        if (/```css/i.test(text)) targetFile = "style.css";
        else if (/```html/i.test(text)) targetFile = "app.html";
        else if (/```(js|javascript)/i.test(text)) targetFile = "chat.js";
    }

    if (!targetFile) return;
    const codeMatch = /```(?:html|css|javascript|js)?\n([\s\S]*?)```/.exec(text);
    if (!codeMatch) return;
    const code = codeMatch[1];

    const btn = document.createElement('button');
    btn.innerText = `🛠️ Внедрить в ${targetFile}`;
    btn.style.marginTop = '10px'; btn.style.padding = '8px 12px';
    btn.style.background = '#00e5ff'; btn.style.color = '#000';
    btn.style.border = 'none'; btn.style.borderRadius = '5px';
    btn.style.fontWeight = 'bold'; btn.style.cursor = 'pointer';
    btn.onclick = () => { manualDeploy(targetFile, code); btn.remove(); };
    container.appendChild(btn);
}

function renderMessage(text, sender, agentName = 'Оркестратор', file = null) {
    if (window.HackTerminal && window.HackTerminal.isActive && window.HackTerminal.isActive()) {
        window.HackTerminal.feed(text);
        text = window.HackTerminal.chatOnly(text);
    }
    const div = document.createElement('div'); div.className = 'chat-msg msg-' + sender;
    const shareBtn = document.createElement('button'); shareBtn.className = 'share-btn'; shareBtn.innerText = '📤'; shareBtn.onclick = () => shareMessage(text); div.appendChild(shareBtn);
    if (sender === 'director') {
        const speakBtn = document.createElement('button'); speakBtn.className = 'share-btn'; speakBtn.style.right = '35px'; speakBtn.innerText = '🔊'; speakBtn.onclick = () => (typeof speakNow === 'function' ? speakNow(text, agentName) : speakText(text, agentName)); div.appendChild(speakBtn);
        const header = document.createElement('div'); header.className = 'msg-name'; header.innerHTML = `<span class="msg-avatar">${AGENT_ICONS[agentName] || '🤖'}</span> ${agentName}`; header.onclick = () => speakText(text, agentName); div.appendChild(header);
    }
    if (sender === 'boss' && file) div.appendChild(buildFileChip(file, false));
    const dtParsed = extractDuetThoughts(text);
    const wcParsed = extractWeatherCards(dtParsed.cleanText);
    if (wcParsed.cards.length) div.classList.add('has-weather');
    const contentDiv = document.createElement('div'); const { cleanText, dangerBadges } = processDangerTags(wcParsed.cleanText);
    try { contentDiv.innerHTML = marked.parse(cleanText); contentDiv.querySelectorAll('a').forEach(a => a.target = '_blank'); enhanceMediaInMessage(contentDiv); } catch(e) { contentDiv.innerText = cleanText; }
    if (dangerBadges) contentDiv.innerHTML += dangerBadges;
    stripDuplicateWeatherWidget(contentDiv, wcParsed.cards.length > 0);
    renderDuetThoughts(div, dtParsed.thoughts);
    if (cleanText || dangerBadges) div.appendChild(contentDiv);
    wcParsed.cards.forEach(cd => div.appendChild(buildWeatherCard(cd)));
    chatContainer.appendChild(div); chatContainer.scrollTop = chatContainer.scrollHeight;
}

function typeMessage(fullText, sender, agentName, onComplete) {
    // НАДЗИРАТЕЛЬ: агент печатает ответ — он жив, передавать задачу некому.
    if (typeof window.supNoteActivity === 'function') window.supNoteActivity();
    // 🎮 РЕЖИМ ХАКЕРА: дублируем команды/ответы системы в терминал.
    if (window.HackTerminal && window.HackTerminal.isActive && window.HackTerminal.isActive()) {
        window.HackTerminal.feed(fullText);
        fullText = window.HackTerminal.chatOnly(fullText);
    }
    if (!fullText || !String(fullText).trim()) {
        console.warn('[typeMessage] ИИ вернул пустой ответ — показываю красную плашку');
        const ediv = document.createElement('div'); ediv.className = 'chat-msg msg-' + sender;
        const econtent = document.createElement('div');
        econtent.innerHTML = '<div class="danger-link-badge">ОШИБКА: ИИ вернул пустой ответ</div>';
        ediv.appendChild(econtent); chatContainer.appendChild(ediv);
        chatContainer.scrollTop = chatContainer.scrollHeight;
        if (onComplete) onComplete();
        return;
    }
    const div = document.createElement('div'); div.className = 'chat-msg msg-' + sender;
    const shareBtn = document.createElement('button'); shareBtn.className = 'share-btn'; shareBtn.innerText = '📤'; shareBtn.onclick = () => shareMessage(fullText); div.appendChild(shareBtn);
    if (sender === 'director') {
        const speakBtn = document.createElement('button'); speakBtn.className = 'share-btn'; speakBtn.style.right = '35px'; speakBtn.innerText = '🔊'; speakBtn.onclick = () => (typeof speakNow === 'function' ? speakNow(fullText, agentName) : speakText(fullText, agentName)); div.appendChild(speakBtn);
        const header = document.createElement('div'); header.className = 'msg-name'; header.innerHTML = `<span class="msg-avatar">${AGENT_ICONS[agentName] || '🤖'}</span> ${agentName}`; div.appendChild(header);
    }
    const dtParsed = extractDuetThoughts(fullText);
    const wcParsed = extractWeatherCards(dtParsed.cleanText);
    const weatherCards = wcParsed.cards;
    if (weatherCards.length) div.classList.add('has-weather');
    const contentDiv = document.createElement('div'); div.appendChild(contentDiv); chatContainer.appendChild(div);

    let displayText = wcParsed.cleanText;
    
    if (displayText.includes('[FILE:') || displayText.includes('```')) {
        const { cleanText, dangerBadges } = processDangerTags(displayText);
        try { contentDiv.innerHTML = marked.parse(cleanText); contentDiv.querySelectorAll('a').forEach(a => a.target = '_blank'); enhanceMediaInMessage(contentDiv); } catch(e) { contentDiv.innerText = cleanText; }
        if (dangerBadges) contentDiv.innerHTML += dangerBadges;
        stripDuplicateWeatherWidget(contentDiv, weatherCards.length > 0);
        renderDuetThoughts(div, dtParsed.thoughts);
        weatherCards.forEach(cd => div.appendChild(buildWeatherCard(cd)));
        chatContainer.scrollTop = chatContainer.scrollHeight;
        if (typeof isVoiceEnabled !== 'undefined' && isVoiceEnabled && sender === 'director' && !isSystemNotice(cleanText)) speakText(cleanText, agentName);
        if (onComplete) onComplete();
        return; 
    }

    const { cleanText, dangerBadges } = processDangerTags(displayText); let i = 0;

    if (!cleanText && !dangerBadges && !weatherCards.length) {
        console.warn('[typeMessage] после чистки текст пуст — показываю красную плашку');
        contentDiv.innerHTML = '<div class="danger-link-badge">ОШИБКА: ИИ вернул пустой ответ</div>';
        chatContainer.scrollTop = chatContainer.scrollHeight;
        if (onComplete) onComplete();
        return;
    }
    
    const perChar = cleanText.length > 500 ? 8 : 12; const chunk = cleanText.length > 500 ? 2 : 1; const stepMs = Math.max(10, perChar * (chunk + 1)); 
    /* печать пачками: длинный отчёт не висит */
    
    function type() {
        if (i < cleanText.length) { 
            i = Math.min(cleanText.length, i + chunk); contentDiv.innerText = cleanText.substring(0, i); 
            chatContainer.scrollTop = chatContainer.scrollHeight; 
            i++; 
            typingTimer = setTimeout(type, stepMs); 
        }
        else {
            try { contentDiv.innerHTML = marked.parse(cleanText); contentDiv.querySelectorAll('a').forEach(a => a.target = '_blank'); enhanceMediaInMessage(contentDiv); } catch(e) { contentDiv.innerText = cleanText; }
            if (dangerBadges) contentDiv.innerHTML += dangerBadges;
            stripDuplicateWeatherWidget(contentDiv, weatherCards.length > 0);
            renderDuetThoughts(div, dtParsed.thoughts);
            weatherCards.forEach(cd => div.appendChild(buildWeatherCard(cd)));
            if (typeof isVoiceEnabled !== 'undefined' && isVoiceEnabled && sender === 'director' && !isSystemNotice(cleanText)) speakText(cleanText, agentName);
            if (onComplete) onComplete();
        }
    }
    type();
    /* МГНОВЕННОЕ ЗАВЕРШЕНИЕ ПЕЧАТИ (приказ Босса): клик/тап по сообщению
       показывает весь текст сразу. Кнопки 📤/🔊 не трогаем. */
    div.addEventListener('click', function(ev) { if (ev.target.closest('button')) return; i = cleanText.length; });
                                                                                                            }
function parseAgentReplies(text) {
    const agentNames = Object.keys(AGENT_ICONS); const regex = /(?:^|\n)\s*(?:\*\*)?\[?([А-Яа-яA-Za-z\s]+)\]?(?:\*\*)?:\s*/g;
    let match, lastIndex = 0, currentAgent = null, replies = [];
    while ((match = regex.exec(text)) !== null) {
        const possibleName = match[1].trim(); const foundAgent = agentNames.find(a => a.toLowerCase() === possibleName.toLowerCase());
        if (foundAgent) {
            if (currentAgent) { const agentText = text.substring(lastIndex, match.index).trim(); if (agentText) replies.push({ agent: currentAgent, text: agentText }); }
            currentAgent = foundAgent; lastIndex = regex.lastIndex;
        }
    }
    if (currentAgent) { const agentText = text.substring(lastIndex).trim(); if (agentText) replies.push({ agent: currentAgent, text: agentText }); }
    if (replies.length === 0 && text.trim()) replies.push({ agent: selectedAgents.length === 1 ? selectedAgents[0] : 'Оркестратор', text: text.trim() });
    return replies;
}

async function playAgentReplies(replies) {
    for (let reply of replies) {
        focusAgentCard(reply.agent);
        const isTaskAgent = document.getElementById('agent-' + reply.agent)?.classList.contains('working');
        if (!isTaskAgent) { setAgentStatus(reply.agent, 'typing'); updateAgentStatus(reply.agent, 'busy'); }
        await new Promise(resolve => { typeMessage(reply.text, 'director', reply.agent, resolve); });
        if (!isTaskAgent) { setAgentStatus(reply.agent, 'idle'); updateAgentStatus(reply.agent, 'free'); }
        // 3D-ОФИС: ответ пришёл в чат — агент бросает печать и идёт с докладом к Боссу
        // 3D-ОФИС: ответ пришёл в чат — агент бросает печать и идёт к столу Босса
        // с НАЧАЛОМ НАСТОЯЩЕГО ответа, а не с дежурным «Готово, Босс!».
        if (typeof window.office3dReport === 'function') window.office3dReport(reply.agent, reply.text);
        await new Promise(r => setTimeout(r, 800)); 
    }
}

async function runBackgroundTask(agentName, taskDescription) {
    updateAgentStatus(agentName, 'working');
    setTimeout(async () => {
        try {
            if (!takeTurnCall()) { setAgentStatus(agentName, 'idle'); updateAgentStatus(agentName, 'free'); return; }   // бюджет исчерпан — фон не тратит деньги
            const keys = JSON.parse(localStorage.getItem('shtabUserKeys')) || {};
            const bgModel = (typeof resolveAllowedModel === 'function') ? resolveAllowedModel(selectedAIModel) : selectedAIModel;
            const response = await fetch(PROXY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ role: "system", content: `Ты — ${agentName}. Выполнена задача: "${taskDescription}". Напиши краткий отчет.` }], temperature: 0.7, model: bgModel, userKeys: keys, freeKey: keys.freeKey || '', isBoss: true }) });
            const data = await response.json();
            // Учёт токенов делает перехватчик fetch в zveno_balance.js — РОВНО ОДИН раз.
            // Раньше здесь был ещё и явный zvenoAccount с ДРУГИМ текстом промпта:
            // подпись не совпадала, и фоновая задача списывалась ДВАЖДЫ.
            if (data.choices && data.choices.length > 0) { const r = String(data.choices[0].message.content || '').trim(); typeMessage(r, 'director', agentName); addMessageToHistory(r, 'director', agentName); }
        } catch(e) { console.error(e); }
        setAgentStatus(agentName, 'idle'); updateAgentStatus(agentName, 'free');
    }, 15000);
}

/* --- ОДИН АГЕНТ ДЕЛАЕТ СВОЮ ЧАСТЬ ЗАДАЧИ ---
   Надзиратель, когда задача большая, делит её между агентами и зовёт
   эту функцию на каждую часть. Агент отвечает сам, своим запросом,
   и его ответ печатается в чат от его имени. */
async function askAgent(agentName, partText) {
    if (typeof takeTurnCall === 'function' && !takeTurnCall()) return false;   // бюджет запросов исчерпан
    const directive = (typeof AGENT_DIRECTIVES !== 'undefined' && AGENT_DIRECTIVES[agentName]) || '';
    const sys = `Ты — ${agentName}, рабочий агент Штаба. ${directive}
Босс дал большую задачу — её разделили между агентами. Тебе досталась ОДНА часть.
Сделай ТОЛЬКО свою часть: коротко, по делу, с конкретным результатом.
Запрещено: приветствия, пересказ всей задачи, вопросы к Боссу, пустые фразы.`;
    const model = (typeof resolveAllowedModel === 'function') ? resolveAllowedModel(selectedAIModel) : selectedAIModel;
    let keys = {};
    try { keys = JSON.parse(localStorage.getItem('shtabUserKeys')) || {}; } catch (e) {}
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 90000);
    try {
        if (typeof updateAgentStatus === 'function') updateAgentStatus(agentName, 'working');
        if (typeof window.office3dWork === 'function') window.office3dWork(agentName);
        const res = await fetch(PROXY, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: [{ role: 'system', content: sys }, { role: 'user', content: partText }], temperature: 0.6, model: model, userKeys: keys, freeKey: keys.freeKey || '', isBoss: true }),
            signal: ctrl.signal
        });
        const data = await res.json();
        const txt = (data && data.choices && data.choices[0]) ? String(data.choices[0].message.content || '').trim() : '';
        if (!txt) return false;
        renderMessage(txt, 'director', agentName);
        addMessageToHistory(`[${agentName} — своя часть задачи]: ${txt}`, 'director', agentName);
        if (typeof window.office3dReport === 'function') window.office3dReport(agentName, txt);
        return true;
    } catch (e) {
        return false;
    } finally {
        clearTimeout(tid);
        if (typeof updateAgentStatus === 'function') updateAgentStatus(agentName, 'free');
    }
}
window.askAgent = askAgent;

/* --- СТОРОЖ ТИШИНЫ ---
   Проверяет чат каждые 3 секунды, а не только по таймеру:
   1) ответа в чате нет вообще и прошло больше STALL_TIMEOUT_MS → пинок;
   2) ответ пришёл, но застыл и оборван на середине → пинок сразу,
      сколько бы секунд ни прошло.
   Не более STALL_MAX_KICKS пинков подряд. */
function resetStallKicks() { stallKicks = 0; try { localStorage.removeItem('shtabStallKicks'); localStorage.removeItem(kickGuardKey()); } catch (e) {} }
function stopStallWatchdog() { clearTimeout(stallWatchdog); stallWatchdog = null; clearInterval(stallInterval); stallInterval = null; }
function countDirectorMsgs() { return chatContainer ? chatContainer.querySelectorAll('.msg-director').length : 0; }
function lastDirectorText() {
    if (!chatContainer) return '';
    const nodes = chatContainer.querySelectorAll('.msg-director');
    if (!nodes.length) return '';
    return nodes[nodes.length - 1].innerText || '';
}
/* --- ЕДИНЫЙ АВТО-ПИНОК ---
   Все сторожа (тишина, оборвавшийся счётчик, жёсткий таймаут) зовут эту
   функцию. Она сама проверяет защиту от дублей и лимит пинков, обрывает
   зависший запрос и пишет «продолжи» от имени Босса. */
function fireAutoKick(reason) {
    if (kickGuardActive()) { stopButtonWatchdog(); stopStallWatchdog(); stopTimerFreezeWatchdog(); return false; }   // пинок уже был — дубль после F5 не шлём
    if (stallKicks >= STALL_MAX_KICKS) {
        renderMessage(`⏹️ *[Система: ${STALL_MAX_KICKS} авто-пинка без ответа — останавливаюсь. Жду Босса.]*`, 'director', 'Оркестратор');
        stopButtonWatchdog(); stopStallWatchdog(); stopTimerFreezeWatchdog(); stopHardWatchdog();
        return false;
    }
    stallKicks++;
    markKickSent();
    try { if (currentAbortController) currentAbortController.abort(); } catch (e) {}
    isGenerating = false; clearTimeout(typingTimer); stopSendTimer();
    renderMessage(`⚡ *[Система: ${reason} — авто-пинок ${stallKicks}/${STALL_MAX_KICKS}. Пишу «продолжи» от имени Босса.]*`, 'director', 'Оркестратор');
    renderMessage('продолжи', 'boss'); addMessageToHistory('продолжи', 'boss');
    stopButtonWatchdog(); stopStallWatchdog(); stopTimerFreezeWatchdog(); stopHardWatchdog();
    // НАДЗИРАТЕЛЬ: авто-пинок — это НЕ молчание. Агент жив, задача остаётся у него.
    if (typeof supResume === 'function') supResume('arch');
    setTimeout(() => sendMessage('продолжи', true), 900);   // sendMessage сам перезапустит сторожа, пока пинков меньше лимита
    return true;
}
function doStallKick(reason) { fireAutoKick(reason); }
/* --- ПЕРЕДАЧА ЗАДАЧИ ДРУГОМУ АГЕНТУ ВМЕСТО ПИНКА ТОМУ ЖЕ ---
   Босс: агент молчит 300 с (лимит кнопки) ИЛИ счётчик на кнопке оборвался
   (замер/пропал), а ответа нет — задача уходит СЛЕДУЮЩЕМУ по цепочке
   (Архитектор → Помощник → Бесплатная модель). Надзиратель ведёт журнал
   и сам решает, кому передать. Если надзирателя нет — старый авто-пинок. */
function handoffOrKick(reason) {
    if (typeof window.supTimerBroken === 'function') {
        try { if (window.supTimerBroken(reason)) return true; } catch (e) {}
    }
    return fireAutoKick(reason);
}
function startStallWatchdog() {
    stopStallWatchdog();
    stallStartCount = countDirectorMsgs();
    stallLastLen = -1; stallLastChange = Date.now();
    const startedAt = Date.now();
    const stallLimit = turnLimitMs();   // ⚡ в дуэте ждём вдвое дольше
    stallInterval = setInterval(() => {
        const now = Date.now();
        const newMsgs = countDirectorMsgs() - stallStartCount;
        const txt = lastDirectorText();
        if (txt.length !== stallLastLen) { stallLastLen = txt.length; stallLastChange = now; }
        // 1) Ответ есть, но застыл и оборван на середине — пинок сразу.
        if (newMsgs > 0 && (now - stallLastChange) >= 3000 && looksTruncated(txt)) {
            doStallKick('ответ оборван на середине'); return;
        }
        // 2) Ответа в чате нет вообще — прошёл лимит кнопки (300 с). Задача уходит
        //    СЛЕДУЮЩЕМУ агенту, а не повторному пинку того же.
        if (newMsgs === 0 && (now - startedAt) >= stallLimit) {
            handoffOrKick(`тишина ${Math.round(stallLimit / 1000)} с`); return;
        }
        // 3) Запрос завершился, а ответа в чате так и нет — обрыв. Передаём сразу,
        //    не дожидаясь 300 с: так «оборвавшийся секундомер» больше не молчит.
        if (!isGenerating && newMsgs === 0) { handoffOrKick('запрос оборвался без ответа'); return; }
        // Ответ пришёл и в порядке — сторож больше не нужен.
        if (!isGenerating && newMsgs > 0) stopStallWatchdog();
    }, 3000);
}
/* --- ДЕТЕКТ ФРАЗЫ «ПУСТОЙ ОТВЕТ» ---
   Бывает, модель не молчит, а присылает сообщение вида «Пустой ответ»,
   «(пустой ответ)», «Ответ пустой» — по сути тот же обрыв, только текстом.
   Такой ответ считаем пустым и пинаем «продолжи» от имени Босса. */
const EMPTY_ANSWER_RE = /(?:^|[\s(\[«"'])(?:пуст(?:ой|ые|ая|ое|ым|ых)|нет\s+ответа|ответ\s+(?:пуст|отсутств)|empty\s+(?:answer|response)|no\s+(?:answer|response))(?=$|[\s)\]»"'.,!])/i;
function isEmptyAnswerText(t) {
    const s = String(t || '').replace(/\[[^\]]*\]/g, ' ').replace(/[*_`>#]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return true;
    // Фраза про пустой ответ, но сам ответ короткий (до 200 символов) — это заглушка, а не разбор.
    if (s.length <= 200 && EMPTY_ANSWER_RE.test(s)) return true;
    return false;
}

// Признак оборванного ответа: незакрытый блок кода, многоточие или союз на конце.
function looksTruncated(t) {
    const s = String(t || '').trim();
    if (s.length < 120) return false;
    if ((s.match(/```/g) || []).length % 2 !== 0) return true;
    if (/(\.\.\.|…)$/.test(s)) return true;
    if (/\b(и|а|но|или|что|как|чтобы|который|поэтому|значит)$/i.test(s)) return true;
    return false;
}

/* --- ДЕТЕКТ ФРАЗЫ «СЛИШКОМ МНОГО ШАГОВ» ---
   Сервер обрывает работу, когда модель 8 раз подряд дёрнула инструменты
   и не выдала финальный текст: «⚠️ Слишком много шагов. Задача прервана.».
   Это такой же обрыв, как тишина или оборванный ответ, — только текстом.
   Раньше на эту фразу пинка не было, и задача молча умирала. */
const TOO_MANY_STEPS_RE = /слишком много шагов|задача прервана|too many steps/i;
function isTooManySteps(t) { return TOO_MANY_STEPS_RE.test(String(t || '')); }

/* --- СИСТЕМНЫЕ УВЕДОМЛЕНИЯ НЕ ОЗВУЧИВАЕМ ---
   Раньше озвучка читала вслух служебные тексты («Слишком много шагов.
   Задача прервана.», «Ошибка AI», «Пустой ответ») — Босс слышал робота
   вместо ответа. Теперь такие тексты в голос не идут. */
const SYSTEM_NOTICE_RE = /(?:^|\n)\s*[^\p{L}\p{N}]{0,4}\s*(?:система\s*:|слишком много шагов|задача прервана|авто-пинок|пустой ответ|ошибка ai|лимит запросов|нет данных по этому пункту)/iu;
function isSystemNotice(t) { return SYSTEM_NOTICE_RE.test(String(t || '')); }

/* --- ЭТАПЫ БОЛЬШОЙ ЗАДАЧИ ---
   Большая задача делится на этапы. В конце каждого этапа Архитектор ставит
   метку [ЭТАП N/M]. Скрипт видит метку и сам, от имени Босса, пишет
   «продолжи этап N+1» — пока этапы не кончатся. Метка в чате не видна. */
const STAGE_RE = /\[(?:ЭТАП|STAGE)\s*(\d+)\s*\/\s*(\d+)\]/i;
const STAGE_MAX_KICKS = 3;         // было 12: каждый этап — ОТДЕЛЬНЫЙ платный запрос с полной историей
let stageKicks = 0;
function resetStageKicks() { stageKicks = 0; }
function parseStageMarker(text) {
    const m = String(text || '').match(STAGE_RE);
    if (!m) return null;
    const cur = parseInt(m[1], 10), total = parseInt(m[2], 10);
    if (!cur || !total || cur >= total) return null;   // последний этап — метка не нужна
    return { cur: cur, total: total };
}


/* --- СТОРОЖ ЗАСТЫВШЕГО ТАЙМЕРА ---
   Босс нажал «Отправить» → на кнопке бегут секунды. Если счётчик внезапно
   замер (ответ не пришёл, связь оборвалась, поток умер), а в чате тишина —
   это тоже обрыв. Ловим и пинаем, сколько бы секунд ни прошло. */
const TIMER_FREEZE_MS = 5000;      // счётчик не менялся 5 с — считаем застывшим
let timerFreezeWatchdog = null;
let lastTimerText = '';
let lastTimerChange = 0;

function startTimerFreezeWatchdog() {
    stopTimerFreezeWatchdog();
    lastTimerText = ''; lastTimerChange = Date.now();
    const startedAt = Date.now();
    timerFreezeWatchdog = setInterval(() => {
        const now = Date.now();
        const cur = sendBtn ? String(sendBtn.innerText || '') : '';
        const hasTimer = /\d/.test(cur);
        if (hasTimer) {
            // Счётчик идёт — запоминаем движение.
            if (cur !== lastTimerText) { lastTimerText = cur; lastTimerChange = now; return; }
            // Счётчик застыл на месте, а ответа нет — обрыв потока. Задачу — дальше.
            if (now - lastTimerChange >= TIMER_FREEZE_MS) handoffOrKick(`счётчик застыл на ${cur || '—'}`);
            return;
        }
        // Счётчика на кнопке нет. Ответ пришёл — сторож больше не нужен.
        if (lastSendSuccess) { stopTimerFreezeWatchdog(); return; }
        // Счётчик «оборвался» (запрос умер без ответа) — передаём сразу, не ждём 300 с.
        if (now - startedAt >= TIMER_FREEZE_MS) handoffOrKick('счётчик оборвался, ответа нет');
    }, 1000);
}
function stopTimerFreezeWatchdog() { if (timerFreezeWatchdog) { clearInterval(timerFreezeWatchdog); timerFreezeWatchdog = null; } }

/* --- МИГАНИЕ КНОПКИ «ОБНОВИТЬ ШТАБ» ---
   sync.sh тянет новый код каждые 10 с, но открытая страница остаётся старой.
   Раз в 30 с проверяем, не изменился ли chat.js на сервере (по Last-Modified /
   ETag). Изменился — кнопка «🔄 Обновить штаб» начинает мигать жёлтым. */
const UPDATE_CHECK_MS = 30000;
let updateWatchTimer = null;
let serverBuildMarks = {};        // файл -> {mark, when, size} — отпечаток сервера
let serverChangedFiles = [];      // [{file, when, size}] — что изменилось на сервере
let serverChangedAt = null;       // когда обнаружено
const UPDATE_FILES = ['chat.js', 'ui.js', 'style.css', 'app.html', 'index.html'];
/* --- ТИХИЙ ИНДИКАТОР ОБНОВЛЕНИЯ ---
   Раньше кнопка на КАЖДУЮ правку кода меняла текст на «🔄 Обновить штаб ⬤»
   и мигала жёлтым — Босса это раздражало. Теперь текст кнопки не трогаем:
   справа от неё появляется маленькая жёлтая точка. Один раз и молча. */
function _injectUpdateDotCss() {
    if (document.getElementById('updateDotCss')) return;
    const st = document.createElement('style'); st.id = 'updateDotCss';
    st.textContent = '.update-dot{display:inline-block;width:7px;height:7px;margin-left:6px;border-radius:50%;background:#ffd700;box-shadow:0 0 5px rgba(255,215,0,.8);vertical-align:middle;}';
    document.head.appendChild(st);
}
function findRefreshBtn() {
    return document.getElementById('btnRefreshShtab') || (function () {
        const btns = document.querySelectorAll('.mode-switch .mode-btn');
        for (let i = 0; i < btns.length; i++) {
            const oc = btns[i].getAttribute('onclick') || '';
            if (oc.indexOf('refreshShtab') !== -1) return btns[i];
        }
        return null;
    })();
}
/* --- ЭТАЛОН «УЖЕ ПРОСМОТРЕНО» (localStorage) ---
   Босс: кнопка загоралась повторно на те же изменения, которые он уже видел.
   Теперь текущее состояние файлов сохраняется как эталон shtab_seen_build.
   Кнопка горит ТОЛЬКО если сервер отличается от эталона. */
const SEEN_BUILD_KEY = 'shtab_seen_build';
function _readSeenBuild() {
    try { return JSON.parse(localStorage.getItem(SEEN_BUILD_KEY) || 'null'); } catch (e) { return null; }
}
function _writeSeenBuild(marks) {
    try { localStorage.setItem(SEEN_BUILD_KEY, JSON.stringify({ marks: marks, at: Date.now() })); } catch (e) {}
}
function _clearUpdateGlow() {
    const btn = findRefreshBtn();
    if (!btn) return;
    btn.classList.remove('needs-update');
    if (btn.dataset.baseText) btn.innerText = btn.dataset.baseText;
    if (btn.dataset.baseTitle) btn.title = btn.dataset.baseTitle;
}
/* Пометить текущее состояние сервера как просмотренное — гасит кнопку. */
function markBuildSeen() {
    if (serverBuildMarks && Object.keys(serverBuildMarks).length) _writeSeenBuild(serverBuildMarks);
    _clearUpdateGlow();
}
async function checkServerBuild() {
    try {
        const marks = {};
        for (const f of UPDATE_FILES) {
            try {
                const res = await fetch(f + '?probe=' + Date.now(), { method: 'HEAD', cache: 'no-store' });
                if (!res.ok) continue;
                const mark = res.headers.get('etag') || res.headers.get('last-modified') || res.headers.get('content-length');
                if (!mark) continue;
                marks[f] = {
                    mark: mark,
                    when: res.headers.get('last-modified') || '',
                    size: res.headers.get('content-length') || ''
                };
            } catch (e) {}
        }
        if (!Object.keys(marks).length) return;
        serverBuildMarks = marks;
        const seen = _readSeenBuild();
        if (!seen || !seen.marks || !Object.keys(seen.marks).length) {
            _writeSeenBuild(marks);   // первый запуск — эталон, кнопка НЕ горит
            return;
        }
        const changed = [];
        for (const f of Object.keys(marks)) {
            const prev = seen.marks[f];
            if (prev && prev.mark !== marks[f].mark) {
                changed.push({ file: f, when: marks[f].when, size: marks[f].size });
            }
        }
        /* Босс: кнопка горела постоянно — авто-подсветку убрали.
           Данные об изменениях собираем всегда (для панели), кнопка не мигает. */
        serverChangedFiles = changed;
        serverChangedAt = new Date();
        _clearUpdateGlow();
    } catch (e) {}
}

/* --- ПАНЕЛЬ ОБНОВЛЕНИЯ ---
   Босс: «при нажатии хочу видеть, что она увидела, какие изменения».
   Показываем ЧЕСТНО: 1) какие файлы изменились на сервере (время + размер),
   2) последнюю правку из журнала shtab_version.json. Кнопка — обновить сейчас. */
async function showUpdatePanel() {
    if (document.getElementById('updatePanel')) return;
    /* Босс: фоновая авто-проверка отключена — собираем свежие данные прямо сейчас,
       чтобы панель честно показала, что изменилось на сервере. */
    if (typeof checkServerBuild === 'function') { try { await checkServerBuild(); } catch (e) {} }
    const ov = document.createElement('div');
    ov.id = 'updatePanel';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit;';
    const box = document.createElement('div');
    box.style.cssText = 'width:100%;max-width:360px;background:#101418;border:1px solid #2a333d;border-radius:14px;padding:18px;color:#e6edf3;box-shadow:0 12px 40px rgba(0,0,0,.6);max-height:85vh;overflow-y:auto;';

    const title = document.createElement('div');
    title.textContent = '🔄 ОБНОВЛЕНИЕ ШТАБА';
    title.style.cssText = 'font-size:15px;font-weight:700;letter-spacing:.5px;margin-bottom:12px;';
    box.appendChild(title);

    const h1 = document.createElement('div');
    h1.textContent = '🔥 ЧТО ИЗМЕНИЛОСЬ НА СЕРВЕРЕ';
    h1.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.6px;color:#8b98a5;margin:4px 0 6px;';
    box.appendChild(h1);

    if (serverChangedFiles.length) {
        serverChangedFiles.forEach(c => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid #1d242c;font-size:12px;';
            const l = document.createElement('span');
            l.textContent = '📄 ' + c.file;
            l.style.cssText = 'color:#ffd700;font-weight:700;';
            const r = document.createElement('span');
            const parts = [];
            if (c.when) parts.push(c.when);
            if (c.size) parts.push(c.size + ' б');
            r.textContent = parts.join(' · ') || 'изменён';
            r.style.cssText = 'color:#8b98a5;text-align:right;';
            row.appendChild(l); row.appendChild(r);
            box.appendChild(row);
        });
        if (serverChangedAt) {
            const t = document.createElement('div');
            t.textContent = '⏱ Обнаружено: ' + serverChangedAt.toLocaleTimeString();
            t.style.cssText = 'font-size:11px;color:#8b98a5;margin-top:6px;';
            box.appendChild(t);
        }
    } else {
        const e = document.createElement('div');
        e.textContent = 'Изменений на сервере не замечено — можно просто перезагрузить.';
        e.style.cssText = 'font-size:12px;color:#8b98a5;padding:6px 0;';
        box.appendChild(e);
    }

    const d = (typeof __versionData !== 'undefined') ? __versionData : null;
    const h2 = document.createElement('div');
    h2.textContent = '📝 ПОСЛЕДНЯЯ ПРАВКА (журнал)';
    h2.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.6px;color:#8b98a5;margin:14px 0 6px;';
    box.appendChild(h2);

    /* Босс: старая запись месячной давности путала. Показываем ТОЛЬКО свежие
       записи (не старше 24 часов) и только те, что связаны с изменившимися
       файлами (поле files). Старые остаются в журнале, но в панель не идут. */
    const FRESH_MS = 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const changedNames = serverChangedFiles.map(c => c.file);
    const entryTs = e => {
        const raw = e && (e.ts || e.date || e.time);
        if (raw === undefined || raw === null || raw === '') return null;
        if (typeof raw === 'number') return raw < 1e12 ? raw * 1000 : raw;
        const t = Date.parse(raw);
        return isNaN(t) ? null : t;
    };
    const entryFiles = e => {
        if (!e) return null;
        if (Array.isArray(e.files)) return e.files;
        if (typeof e.files === 'string' && e.files.trim()) return e.files.split(',').map(s => s.trim());
        return null;
    };
    const fresh = (d && Array.isArray(d.log)) ? d.log.filter(e => {
        const ts = entryTs(e);
        if (ts === null || (nowMs - ts) > FRESH_MS) return false;   // старше 24ч или без метки времени
        const fs = entryFiles(e);
        if (fs && fs.length) return fs.some(f => changedNames.indexOf(f) !== -1);
        return true;
    }) : [];

    if (fresh.length) {
        fresh.slice(0, 3).forEach(last => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;gap:8px;padding:7px 0;font-size:12px;line-height:1.35;border-bottom:1px solid #1d242c;';
            const n = document.createElement('span');
            n.textContent = '#' + (last.n || '?');
            n.style.cssText = 'color:#ffd700;font-weight:700;flex:0 0 auto;';
            const t = document.createElement('span');
            t.textContent = last.text || '';
            t.style.color = '#c9d6e2';
            row.appendChild(n); row.appendChild(t);
            box.appendChild(row);
        });
        const meta = document.createElement('div');
        meta.textContent = 'Версия ' + (d.version || '--') + ' · сборка ' + (d.build || '--') + ' · правок ' + (d.edits || 0) + '/' + (d.limit || 5);
        meta.style.cssText = 'font-size:11px;color:#8b98a5;margin-top:6px;';
        box.appendChild(meta);
    } else {
        const e = document.createElement('div');
        e.textContent = (d && Array.isArray(d.log) && d.log.length)
            ? 'Свежих записей журнала нет (старше 24 часов или не связаны с изменившимися файлами).'
            : 'Журнал правок не загружен.';
        e.style.cssText = 'font-size:12px;color:#8b98a5;padding:6px 0;';
        box.appendChild(e);
    }

    const go = document.createElement('button');
    go.textContent = '🔄 ОБНОВИТЬ СЕЙЧАС';
    go.style.cssText = 'width:100%;padding:11px;margin-top:14px;border:1px solid #ffd700;border-radius:8px;background:rgba(255,215,0,.12);color:#ffd700;font-size:13px;font-weight:700;cursor:pointer;';
    go.onclick = () => { ov.remove(); if (typeof doRefreshShtab === 'function') doRefreshShtab(); };
    box.appendChild(go);

    const close = document.createElement('button');
    close.textContent = 'ЗАКРЫТЬ';
    close.style.cssText = 'width:100%;padding:9px;margin-top:8px;border:1px solid #2a333d;border-radius:8px;background:transparent;color:#8b98a5;font-size:13px;cursor:pointer;';
    close.onclick = () => ov.remove();
    box.appendChild(close);

    ov.appendChild(box);
    ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
}
function startUpdateWatch() { stopUpdateWatch(); checkServerBuild(); updateWatchTimer = setInterval(checkServerBuild, UPDATE_CHECK_MS); }

/* 📨 ИНБОКС ПЛАНИРОВЩИКА — серверные отчёты в ОСНОВНОЙ чат Штаба.
   История чата живёт в localStorage браузера, сервер в неё писать не может.
   Поэтому chat.js сам опрашивает /api/chat_inbox и рисует новые отчёты.
   Дублей нет: id каждого отчёта запоминается в localStorage (shtabInboxSeen). */
let inboxSeen = [];
try { inboxSeen = JSON.parse(localStorage.getItem('shtabInboxSeen') || '[]'); } catch (e) {}
async function pollChatInbox() {
    try {
        const r = await fetch(PROXY + '/api/chat_inbox', { cache: 'no-store' });
        if (!r.ok) return;
        const d = await r.json();
        if (!d || !d.messages || !d.messages.length) return;
        let added = false;
        for (const m of d.messages) {
            if (inboxSeen.indexOf(m.id) !== -1) continue;
            if (!allChats[currentChatId]) break;   // нет открытого чата — не теряем отчёт
            inboxSeen.push(m.id);
            addMessageToHistory(m.text, 'director', m.from || 'Планировщик');
            renderMessage(m.text, 'director', m.from || 'Планировщик');
            added = true;
        }
        if (inboxSeen.length > 200) inboxSeen = inboxSeen.slice(-200);
        try { localStorage.setItem('shtabInboxSeen', JSON.stringify(inboxSeen)); } catch (e) {}
        if (added) chatContainer.scrollTop = chatContainer.scrollHeight;
    } catch (e) {}
}
setInterval(pollChatInbox, 15000);
function stopUpdateWatch() { if (updateWatchTimer) { clearInterval(updateWatchTimer); updateWatchTimer = null; } }

function kickAI(agentName) {
    sendMessage(`[СИСТЕМНОЕ СООБЩЕНИЕ: Время вышло. Ты ОБЯЗАН выдать финальный ответ. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО писать "подождите".]`, true);
}

/* --- ЖЁСТКИЙ СТОРОЖ 500 СЕКУНД (отдельный скрипт) ---
   Следит за кнопкой «Отправить» и общим временем ответа.
   Прошло 500 с с момента отправки, а ответа в чате так и нет — пинок «продолжи».
   Работает независимо от сторожа застывшего счётчика. */
const HARD_TIMEOUT_MS = 500000;
let hardWatchdog = null;
let hardStartTime = 0;
let hardStartCount = 0;
function startHardWatchdog() {
    stopHardWatchdog();
    hardStartTime = Date.now();
    hardStartCount = chatContainer ? chatContainer.children.length : 0;
    hardWatchdog = setInterval(() => {
        if (!isGenerating) { stopHardWatchdog(); return; }
        const answered = chatContainer && chatContainer.children.length > hardStartCount;
        if (answered) { stopHardWatchdog(); return; }
        if (Date.now() - hardStartTime >= HARD_TIMEOUT_MS) {
            stopHardWatchdog();
            handoffOrKick('прошло ' + Math.round(HARD_TIMEOUT_MS / 1000) + ' с, ответа нет');
        }
    }, 3000);
}
function stopHardWatchdog() { if (hardWatchdog) { clearInterval(hardWatchdog); hardWatchdog = null; } }

/* --- ТАЙМЕР 503 СЕКУНДЫ, ВСТРОЕННЫЙ В КНОПКУ «ОТПРАВИТЬ» ---
   Босс нажал «Отправить» → на кнопке бегут секунды. Ровно через 503 с,
   если ответа в чате так и нет, скрипт САМ, от имени Босса, пишет
   «продолжи» и повторяет запрос. Один сторож на всё — без гонок таймеров.
   Ловит и обрыв: счётчик на кнопке замер или пропал, а ответа нет. */
const BUTTON_TIMEOUT_MS = 503000;
let buttonWatchdog = null;
let buttonWatchStart = 0;
let buttonWatchCount = 0;
function startButtonWatchdog() {
    stopButtonWatchdog();
    buttonWatchStart = Date.now();
    buttonWatchCount = countDirectorMsgs();
    buttonWatchdog = setInterval(() => {
        if (!isGenerating && lastSendSuccess) { stopButtonWatchdog(); return; }
        const answered = countDirectorMsgs() > buttonWatchCount;
        if (answered) { stopButtonWatchdog(); return; }
        // Счётчик на кнопке оборвался (запрос умер), а ответа нет — пинок сразу.
        const btnText = sendBtn ? String(sendBtn.innerText || '') : '';
        const btnAlive = /\d/.test(btnText) || (sendBtn && sendBtn.classList.contains('stop-active'));
        if (!btnAlive && !isGenerating && !lastSendSuccess) { handoffOrKick('счётчик на кнопке оборвался, ответа нет'); return; }
        // Прошло 303 с — задача уходит следующему агенту.
        if (Date.now() - buttonWatchStart >= BUTTON_TIMEOUT_MS) { handoffOrKick('на кнопке прошло 503 с, ответа нет'); return; }
    }, 1000);
}
function stopButtonWatchdog() { if (buttonWatchdog) { clearInterval(buttonWatchdog); buttonWatchdog = null; } }

function handleSendClick() {
    if (isGenerating) { 
        if (currentAbortController) currentAbortController.abort(); 
        isGenerating = false; 
        stopHardWatchdog(); stopStallWatchdog(); stopTimerFreezeWatchdog(); stopButtonWatchdog();
        clearTimeout(typingTimer); // МГНОВЕННАЯ ОСТАНОВКА ПЕЧАТИ
        stopSendTimer();           // гасим секундомер на кнопке
        if (typeof supClear === 'function') supClear();   // Босс остановил сам — передавать некому
        // ⚡ ДУЭТ: если ждём слово Босса — будим ожидание, иначе оно зависнет навсегда.
        if (typeof duetDecisionResolver === 'function') { const _dr = duetDecisionResolver; duetDecisionResolver = null; _dr({ go: false, extra: '' }); }
        sendBtn.className = 'send-btn'; 
        sendBtn.innerText = '➤'; 
    }
    else sendMessage();
}
function handleImageSelect(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const MAX_WIDTH = 512;
            const scale = Math.min(1, MAX_WIDTH / img.width);
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            attachedImageBase64 = canvas.toDataURL('image/jpeg', 0.7); currentChatImage = attachedImageBase64; localStorage.setItem('shtabChatImage_' + currentChatId, attachedImageBase64);
            
            const div = document.createElement('div');
            div.className = 'chat-msg msg-boss';
            const imgEl = document.createElement('img');
            imgEl.src = attachedImageBase64;
            imgEl.className = 'chat-thumbnail';
            div.appendChild(imgEl);
            chatContainer.appendChild(div);
            chatContainer.scrollTop = chatContainer.scrollHeight;
            playSound('send');
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
    event.target.value = '';
}

/* --- 👁 ГЛАЗА АРХИТЕКТОРА: ФОТО → ТЕКСТ ---
   Архитектор не видит картинок. Поэтому фото Босса сначала уходит
   в зрение (сервер при наличии поля image отвечает описанием),
   возвращается ПОДРОБНОЕ техническое описание — и уже ОНО
   подмешивается в контекст как текст. Так Архитектор «видит» чертёж.
   Плюс: главный запрос уходит БЕЗ картинки — иначе сервер снова
   уводит всё в зрение и отвечает описанием вместо решения задачи. */
const VISION_PROMPT = 'Ты — зрение Штаба. Опиши изображение дословно и без домыслов. Порядок: 1) ТИП — скриншот экрана / фото / чертёж / документ / график / иное; 2) ТЕКСТ — выпиши ВЕСЬ видимый текст ДОСЛОВНО, как написано (заголовки, кнопки, строки кода, подписи); 3) ЭЛЕМЕНТЫ — перечисли видимые блоки, кнопки, поля, картинки и их расположение. ЖЁСТКО: пиши только то, что реально видно на изображении; не додумывай и не дорисовывай; не упоминай объекты, которых нет на изображении; не переноси тему из переписки и прошлых задач; если что-то не видно или неразборчиво — пиши «не видно», не выдумывай; вопросов не задавай. Формат: коротко, списком.';
async function describeAttachedImage(base64) {
    if (!base64) return null;
    if (!takeTurnCall()) return null;   // бюджет запросов на вопрос исчерпан — зрение не тратим
    try {
        let vKeys = {};
        try { vKeys = JSON.parse(localStorage.getItem('shtabUserKeys')) || {}; } catch (e) {}
        const res = await fetch(PROXY, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                messages: [{ role: 'user', content: VISION_PROMPT }],
                temperature: 0.1,
                model: (typeof resolveAllowedModel === 'function') ? resolveAllowedModel(selectedAIModel) : selectedAIModel,
                userKeys: vKeys, freeKey: vKeys.freeKey || '',
                image: base64, isBoss: true
            }),
            signal: currentAbortController ? currentAbortController.signal : undefined
        });
        const data = await res.json();
        const txt = (data && data.choices && data.choices[0]) ? String(data.choices[0].message.content || '').trim() : '';
        return txt || null;
    } catch (e) { return null; }
}

/* --- ОТПРАВКА ФАЙЛОВ АРХИТЕКТОРУ ---
   Босс прикладывает файл к задаче. Текстовые (код, конфиги, логи, json)
   читаются и уходят в контекст модели. Бинарные — только имя и размер. */
const MAX_FILE_SIZE = 200 * 1024;   // 200 КБ — больше не влезет в контекст модели
const TEXT_FILE_RE = /\.(txt|md|markdown|json|jsonc|js|mjs|cjs|ts|tsx|jsx|html|htm|css|scss|sass|less|py|java|c|cpp|cc|h|hpp|cs|sh|bash|zsh|yml|yaml|xml|csv|tsv|log|ini|conf|cfg|env|sql|php|rb|go|rs|kt|kts|swift|dart|vue|svelte|toml|gradle|properties|gitignore|dockerfile)$/i;

function isTextFile(file) {
    if (!file) return false;
    if (file.type && file.type.indexOf('text/') === 0) return true;
    if (file.type === 'application/json' || file.type === 'application/xml' || file.type === 'application/javascript') return true;
    return TEXT_FILE_RE.test(file.name || '');
}
function formatFileSize(b) {
    if (b === undefined || b === null) return '';
    if (b < 1024) return b + ' Б';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' КБ';
    return (b / 1024 / 1024).toFixed(2) + ' МБ';
}
function _injectFileCss() {
    if (document.getElementById('fileAttachCss')) return;
    const st = document.createElement('style'); st.id = 'fileAttachCss';
    st.textContent = `
    .attach-preview { display: none; padding: 6px 10px; }
    .attach-preview.show { display: block; }
    .file-chip {
        display: inline-flex; align-items: center; gap: 8px;
        max-width: 100%; padding: 6px 10px; margin: 4px 0;
        background: rgba(0,229,255,.10); border: 1px solid rgba(0,229,255,.45);
        border-radius: 10px; font-size: 12px; color: #cfefff;
    }
    .file-chip-icon { font-size: 16px; }
    .file-chip-info { min-width: 0; }
    .file-chip-name { font-weight: 700; color: #00e5ff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 60vw; }
    .file-chip-size { color: #8fb8c8; font-size: 11px; }
    .file-chip-remove { background: none; border: none; color: #ff6688; font-size: 14px; cursor: pointer; padding: 0 2px; line-height: 1; }
    `;
    document.head.appendChild(st);
}
function buildFileChip(file, removable) {
    _injectFileCss();
    const chip = document.createElement('div'); chip.className = 'file-chip';
    const icon = document.createElement('span'); icon.className = 'file-chip-icon'; icon.textContent = file.content ? '📄' : '🗄️';
    const info = document.createElement('div'); info.className = 'file-chip-info';
    const nm = document.createElement('div'); nm.className = 'file-chip-name'; nm.textContent = file.name || 'файл';
    const sz = document.createElement('div'); sz.className = 'file-chip-size';
    sz.textContent = formatFileSize(file.size) + (file.content ? ' · текст приложен' : ' · бинарный, только имя');
    info.appendChild(nm); info.appendChild(sz);
    chip.appendChild(icon); chip.appendChild(info);
    if (removable) {
        const rm = document.createElement('button'); rm.className = 'file-chip-remove'; rm.textContent = '✖'; rm.title = 'Убрать файл';
        rm.onclick = () => { attachedFile = null; clearAttachPreview(); };
        chip.appendChild(rm);
    }
    return chip;
}
function renderAttachPreview() {
    const box = document.getElementById('attachPreview');
    if (!box) return;
    box.innerHTML = '';
    if (!attachedFile) { box.classList.remove('show'); return; }
    box.appendChild(buildFileChip(attachedFile, true));
    box.classList.add('show');
}
function clearAttachPreview() {
    const box = document.getElementById('attachPreview');
    if (box) { box.innerHTML = ''; box.classList.remove('show'); }
}
function handleFileSelect(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
        alert('Файл «' + file.name + '» слишком большой: ' + formatFileSize(file.size) + '. Максимум ' + formatFileSize(MAX_FILE_SIZE) + '.');
        return;
    }
    if (!isTextFile(file)) {
        attachedFile = { name: file.name, size: file.size, content: null };
        renderAttachPreview(); playSound('send');
        return;
    }
    const reader = new FileReader();
    reader.onload = function (e) {
        attachedFile = { name: file.name, size: file.size, content: String(e.target.result || '') };
        renderAttachPreview(); playSound('send');
    };
    reader.onerror = function () { alert('Не удалось прочитать файл «' + file.name + '».'); };
    reader.readAsText(file);
}

/* --- ЗАЩИТА ОТ ФАНТОМНОГО ПОИСКА ---
   Модель периодически копирует из системного промпта ПРИМЕР метки
   ([SEARCH: твой запрос]) или гоняет один и тот же запрос по кругу.
   Раньше такой мусор реально уходил в сеть: «поиск» по слову «запрос»,
   по многоточию «…» и т.п. Теперь запрос проходит валидацию:
   заглушки из промпта, пустышки и дубли в сеть не пускаются. */
let lastSearchQuery = ""; let searchRejects = 0; let searchesThisTurn = 0;
function resetSearchGuard() { lastSearchQuery = ""; searchRejects = 0; searchesThisTurn = 0; }
// Чистим запрос: убираем невидимки, кавычки и лишние пробелы.
// Так «твой запрос», «…» и прочий мусор нельзя замаскировать невидимым символом.
function normalizeSearchQuery(raw) {
    return String(raw || '')
        .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
        .replace(/^["'«»\s]+|["'«»\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}
const SEARCH_STUB_RE = /^(?:(?:твой|ваш|этот|мой)\s+)?запрос[а-яё]*$|^query$|^search$|^текст\s+запроса$|^пример$|^example$|^имя_файла$|^город$|^описание$|^[.…\-–—_]+$/iu;
function validSearchMatch(text) {
    const m = String(text || '').match(/\[SEARCH:\s*([^\]]+)\]/);
    if (!m) return null;
    if (searchesThisTurn >= 1) return null;                         // один поиск на один вопрос Босса
    const q = normalizeSearchQuery(m[1]);
    if (q.length < 2 || q.length > 120) return null;                // пусто/одна буква или простыня
    if ((q.match(/[\p{L}\p{N}]/gu) || []).length < 2) return null;  // нет реальных слов (одни точки/знаки) — мусор
    if (SEARCH_STUB_RE.test(q)) return null;                        // заглушка из промпта ([SEARCH: твой запрос] и её варианты)
    if (SYSTEM_PROMPT.includes('[SEARCH: ' + q + ']')) return null; // дословная копия примера из промпта
    if (q.toLowerCase() === lastSearchQuery.toLowerCase()) return null; // повтор того же запроса
    lastSearchQuery = q; searchesThisTurn++;
    return m;
}

/* --- ЗАЩИТА ОТ ПЕРЕПОЛНЕНИЯ КОНТЕКСТА ---
   У модели лимит 128k токенов. Длинный чат + фото легко переваливают его,
   и приходит ошибка "maximum context length is 128000 tokens".
   Режем историю: системный промпт всегда на месте, дальше — только
   последние сообщения в пределах бюджета. */
const MAX_HISTORY_CHARS = 400000;  // ~100k токенов: почти весь лимит модели (128k), с запасом под ответ и инструменты
const MAX_HISTORY_MSGS = 200;

function trimHistory(messages) {
    if (!Array.isArray(messages) || messages.length === 0) return messages;
    const systemMsg = (messages[0] && messages[0].role === 'system') ? messages[0] : null;
    let rest = systemMsg ? messages.slice(1) : messages.slice();
    if (rest.length > MAX_HISTORY_MSGS) rest = rest.slice(-MAX_HISTORY_MSGS);
    let total = 0; const kept = [];
    for (let i = rest.length - 1; i >= 0; i--) {
        const m = rest[i];
        const len = (typeof m.content === 'string') ? m.content.length : 0;
        if (kept.length > 0 && total + len > MAX_HISTORY_CHARS) break;
        total += len; kept.unshift(m);
    }
    return systemMsg ? [systemMsg, ...kept] : kept;
}

/* --- 💸 ДЕНЬГИ НА КЛЮЧЕ КОНЧИЛИСЬ ---
   Ключ вписан, канал включён, вопрос задан — а сервер вернул ошибку.
   Раньше в чат летел сухой текст провайдера («insufficient_quota», «402»),
   и Босс не понимал, что стряслось. Теперь такой ответ распознаём и пишем
   по-человечески: на ключе кончились деньги. */
const BALANCE_ERROR_RE = /(?:insufficient|no\s+credit|out\s+of\s+credit|credit\s+balance|not\s+enough|balance|quota|payment\s+required|billing|402|429|лимит|баланс|пополн|средств|оплат|деньг|закончил|исчерпан)/i;
function isBalanceError(text) {
    /* БЫЛ БАГ: при выбранном 🅰️ Zveno и вписанном ключе ЛЮБАЯ ошибка
       (сеть, 500, таймаут, «пустой ответ») объявлялась «на ключе кончились
       деньги». Теперь «деньги кончились» показываем ТОЛЬКО когда текст ошибки
       реально про баланс/лимит/оплату — по регулярке. Остальные сбои идут
       обычной ошибкой с ответом сервера как есть. */
    return BALANCE_ERROR_RE.test(String(text || ''));
}
function balanceErrorMessage(raw) {
    return '💸 **НА КЛЮЧЕ ЗАКОНЧИЛИСЬ ДЕНЬГИ.**\n\n' +
        'Ключ вписан и канал включён, но провайдер отказал: баланс исчерпан или лимит запросов.\n' +
        'Пополни счёт ключа — и я снова заработаю.\n\n' +
        'Ответ сервера: ' + String(raw || '').trim();
}

async function sendMessage(overrideText = null, isKick = false) {
    if (isGenerating && !isKick) { 
        if (currentAbortController) currentAbortController.abort(); 
        isGenerating = false; 
        clearTimeout(typingTimer); 
        stopSendTimer();   // старый секундомер гасим сразу, не ждём нового старта
    }
    const text = overrideText || chatInputEl.value.trim(); if (!text && !attachedFile && !attachedImageBase64) return;
    /* --- ДУБЛЬ ОТПРАВКИ ГАСИМ ЗДЕСЬ (до чата и до модели) ---
       Если тот же самый текст от Босса пришёл повторно в течение 4 секунд —
       это эхо голосового ввода, а не новое сообщение. Выходим молча:
       в чате остаётся ОДНО сообщение и уходит ОДИН запрос. */
    if (!overrideText && !isKick && text) {
        const sameText = (text === lastBossText) && (Date.now() - lastBossAt) < DUP_SEND_GUARD_MS;
        lastBossText = text; lastBossAt = Date.now();
        if (sameText) { chatInputEl.value = ''; chatInputEl.style.height = 'auto'; return; }
    }
    if (!overrideText) resetSearchGuard(); // новый вопрос Босса = чистый лист для поиска
    if (!overrideText && !isKick) resetStallKicks(); // новый вопрос Босса = счётчик авто-пинков с нуля
    if (!overrideText && !isKick) resetStageKicks(); // новый вопрос Босса = этапы с нуля
    if (!overrideText && !isKick) resetTurnCalls();  // новый вопрос Босса = бюджет запросов с нуля

    if (!overrideText && !isKick) {
        chatInputEl.value = ''; chatInputEl.style.height = 'auto'; playSound('send'); 
        const fileMeta = attachedFile ? { name: attachedFile.name, size: attachedFile.size } : null;
        const displayText = text || (attachedFile ? '📄 ' + attachedFile.name : '');
        renderMessage(displayText, 'boss', 'Оркестратор', fileMeta);
        addMessageToHistory(displayText, 'boss', null, fileMeta);
        clearAttachPreview();
    }

    // НАДЗИРАТЕЛЬ: задачу ведёт Архитектор — пишем в журнал.
    if (!overrideText && !isKick && typeof supStart === 'function') supStart(text, 'arch');
    isGenerating = true; lastSendSuccess = false; const mySeq = ++sendSeq;
    // Сторож тишины стартует ТОЛЬКО когда Босс сам нажал «Отправить».
    // Авто-пинки и системные дозапросы сторож не перезапускают.
    // Счётчик на кнопке ведёт ТОЛЬКО startSendTimer() — один интервал на всё приложение.
    // startButtonWatchdog() больше НЕ запускается: он писал в ту же кнопку своим отсчётом
    // и накладывался на основной счётчик — отсюда прыжки цифр и зашкал за 500 с.
    // Тишину ловит сторож тишины, заморозку счётчика — timer-freeze, жёсткий предел — hard.
    if (!overrideText && !isKick) { startStallWatchdog(); startTimerFreezeWatchdog(); startHardWatchdog(); } else if (isKick && stallKicks < STALL_MAX_KICKS) { startStallWatchdog(); startTimerFreezeWatchdog(); startHardWatchdog(); } else { stopButtonWatchdog(); stopStallWatchdog(); stopTimerFreezeWatchdog(); stopHardWatchdog(); }
    sendBtn.disabled = false; sendBtn.className = 'send-btn stop-active'; sendBtn.innerText = '0.0s'; sendBtn.style.fontSize = "12px";
    const timeBadge = document.getElementById('final-time-badge'); if (timeBadge) timeBadge.classList.remove('show'); 
    const startTime = sendStartTime = Date.now();
    startSendTimer();                      // один счётчик на всё приложение, без наложения

    if (typeof resetAllStatuses === 'function') resetAllStatuses(); 
    const activeAgent = selectedAgents.length === 1 ? selectedAgents[0] : 'Оркестратор';
    focusAgentCard(activeAgent);

    if (typeof updateAgentStatus === 'function') { updateAgentStatus(activeAgent, 'busy'); setAgentStatus(activeAgent, 'thinking'); }
    // 3D-ОФИС: задействованный агент встаёт из-за стола и уходит к компьютеру печатать
    if (typeof window.office3dWork === 'function') window.office3dWork(activeAgent);
    const elAi = document.getElementById('status-ai'); if (elAi) elAi.className = 'status-item loading';

    // Контроллер — локальный (myCtrl). Раньше таймаут аборта держался за общую
    // переменную currentAbortController: пока запрос висел, её перезаписывал
    // следующий вызов, и старый таймаут обрывал ЧУЖОЙ запрос. Теперь каждый
    // запрос абортится ровно своим контроллером через 330 с.
    const myCtrl = new AbortController(); currentAbortController = myCtrl;
    const timeoutId = setTimeout(() => myCtrl.abort(), turnLimitMs()); clearTimeout(watchdogTimer);   // ⚡ в дуэте предел вдвое больше

    try {
        let success = false; let aiText = ""; let lastError = ""; let usedModel = "";
        
        let userKeys = {};
        try { userKeys = JSON.parse(localStorage.getItem('shtabUserKeys')) || {}; } catch (e) {}
        /* 🅰️ СВОЙ КЛЮЧ АРХИТЕКТОРА — отдельно от общих.
           Уходит на сервер в userKeys.architectKey и только при выбранном ZVENO. */
        if (typeof architectKey === 'function') {
            const _ak = architectKey();
            if (_ak && String(selectedAIModel || '') === 'zveno') userKeys.architectKey = _ak;
        }
        /* 🔑 СВОЙ КЛЮЧ ЛЮБОЙ МОДЕЛИ — отдельно от общих.
           Уходит на сервер в userKeys[<id модели>] и только для выбранной модели. */
        if (typeof modelKey === 'function') {
            const _mk = modelKey(selectedAIModel);
            if (_mk && String(selectedAIModel || '') !== 'zveno') userKeys[selectedAIModel] = _mk;
        }
        let hasAnyKeys = Object.keys(userKeys).length > 0 && Object.values(userKeys).some(k => k && k.trim() !== '');

        /* 🅰️ ПОЛЕ-ПРОПУСК БОССА: в поле ключа 🅰️ Zveno вписывается слово-пропуск.
           Само слово живёт ТОЛЬКО в /root/.env на сервере (ZVENO_CODE_WORD) —
           в коде его НЕТ. Слово уходит на сервер, а сервер САМ сверяет его и
           подставляет реальный ZVENO_API_KEY. В коде ни ключей, ни слова НЕТ. */
        let isBossSecret = false;
        const _codeWord = String(userKeys.architectKey || userKeys.deepseekKey || '').trim();
        if (_codeWord) { hasAnyKeys = true; isBossSecret = true; }
        // GigaChat работает на серверном ключе Сбера (GIGACHAT_KEY) — свои ключи
        // Боссу для него не нужны, поэтому запрос уходит даже при пустых полях.
        if (selectedAIModel === 'gigachat') hasAnyKeys = true;
        // ⚡ ДУЭТ: оба канала работают на серверных ключах — свои поля не нужны.
        if (typeof duetEnabled === 'function' && duetEnabled()) hasAnyKeys = true;
                if (hasAnyKeys) {
            try {
                let messagesToSend = allChats[currentChatId] ? [...allChats[currentChatId].messages] : [{role: "user", content: text}];
                messagesToSend = messagesToSend.filter(m => m.content && m.content.trim() !== '');
                // Приложенный файл: подмешиваем содержимое в последнее сообщение Босса (только на этот запрос).
                if (attachedFile && attachedFile.content) {
                    for (let i = messagesToSend.length - 1; i >= 0; i--) {
                        if (messagesToSend[i].role === 'user') {
                            messagesToSend[i] = Object.assign({}, messagesToSend[i], {
                                content: `[ФАЙЛ: ${attachedFile.name}]\n\`\`\`\n${attachedFile.content}\n\`\`\`\n\n${messagesToSend[i].content}`
                            });
                            break;
                        }
                    }
                }

                // --- 👁 ГЛАЗА: фото → описание → в контекст Архитектору ---
                let visionBridgeUsed = false;
                if (attachedImageBase64) {
                    renderMessage('👁 *[Глаза: разбираю фото...]*', 'director', 'Оркестратор');
                    const visionDesc = await describeAttachedImage(attachedImageBase64);
                    if (visionDesc) {
                        visionBridgeUsed = true;
                        renderMessage(`👁 **Что я вижу на фото:**\n\n${visionDesc}`, 'director', 'Оркестратор');
                        addMessageToHistory(`[ФОТО ОТ БОССА — ОПИСАНИЕ]: ${visionDesc}`, 'director', 'Оркестратор');
                        for (let i = messagesToSend.length - 1; i >= 0; i--) {
                            if (messagesToSend[i].role === 'user') {
                                messagesToSend[i] = Object.assign({}, messagesToSend[i], {
                                    content: `[ФОТО ОТ БОССА — ОПИСАНИЕ ЗРЕНИЯ]:\n${visionDesc}\n\n${messagesToSend[i].content}`
                                });
                                break;
                            }
                        }
                    } else {
                        renderMessage('👁 *[Глаза: описание не пришло — фото уходит в модель как есть.]*', 'director', 'Оркестратор');
                    }
                }

                // Определяем модель ДО сборки промпта: для GigaChat нужен нейтральный текст.
                let modelToUse = selectedAIModel;
                if (selectedAgents.includes('GigaChat')) modelToUse = 'gigachat';
                // ПЕРЕБОРА МОДЕЛЕЙ НЕТ: на сервер уходит ровно та модель, что выбрана Боссом.
                if (typeof resolveAllowedModel === 'function') modelToUse = resolveAllowedModel(modelToUse);
                // ЖЁСТКАЯ ГАРАНТИЯ: кнопка 🟣 GigaChat включена — на сервер уходит ИМЕННО "gigachat".
                if (selectedAIModel === 'gigachat') modelToUse = 'gigachat';
                /* ⚡ РЕЖИМ «ДУЭТ» — САМЫЙ ПОСЛЕДНИЙ ВЫБОР, ВЫШЕ ВСЕХ ГАРАНТИЙ.
                   На сервер уходит model="duet": он сам гоняет цепочку из 8 шагов —
                   Zveno (черновик) → GigaChat (супер-дизайн) → Zveno (уточнение) →
                   GigaChat (мега-кодер 3D) → Zveno (сводка) → GigaChat (тест на ошибки) →
                   Zveno (проверка замечаний) → Zveno (финал с инструментами).
                   Промпт при этом БОЕВОЙ (SYSTEM_PROMPT) — черновик и финал пишет Zveno,
                   а короткие промпты для шагов 1–7 сервер собирает сам. */
                const duetTurn = (typeof duetEnabled === 'function') && duetEnabled();
                if (duetTurn) modelToUse = 'duet';
                // 🟣 GigaChat (Сбер) — корпоративная модель с жёсткими фильтрами: наш боевой промпт
                // («сисадмин», «управляешь кодом», «Архитектор») её триггерит. Для неё — нейтральный текст.
                // 🅰️ Zveno и остальные — боевой SYSTEM_PROMPT без изменений.
                const isGigaChatTurn = !duetTurn && String(modelToUse).indexOf('gigachat') !== -1;
                /* --- 🟣 GIGACHAT ПОЛУЧАЕТ СВОЙ ПРОМПТ (приказ Босса) ---
                   GigaChat-2-Max триггерится боевым промптом («Архитектор Штаба»,
                   «сисадмин», капс-запреты). Ему уходит ОТДЕЛЬНЫЙ GIGACHAT_PROMPT —
                   то же ядро (точность, порядок работы, защита), но без триггеров и
                   с разжёванной таблицей инструментов. Zveno работает на боевом
                   SYSTEM_PROMPT без изменений. Промпты физически не смешиваются. */
                let finalPrompt = isGigaChatTurn ? GIGACHAT_PROMPT : SYSTEM_PROMPT;
                {
                    if (bossMemory && bossMemory !== "Босс.") finalPrompt += `\n\nПАМЯТЬ О БОССЕ: ${bossMemory}`;

                    if (selectedAgents.length > 0) {
                        let agentPrompt = `Ты отвечаешь как: ${selectedAgents.join(', ')}. `;
                        if (selectedAgents.length > 1) agentPrompt += `Это Совет из ${selectedAgents.length} агентов. Агенты ОБЩАЮТСЯ между собой, а не читают монологи: обращаются друг к другу по имени, задают короткие вопросы, возражают, соглашаются, уточняют. Каждая реплика — с новой строки строго в формате [ИмяАгента]: Текст. Реплики короткие, 1-2 предложения. Начинает Оркестратор, заканчивает тот, кто подводит итог.\n`;
                        else agentPrompt += `Отвечай строго от лица ${selectedAgents[0]}.\n`;
                        selectedAgents.forEach(agentName => {
                            let directive = AGENT_DIRECTIVES[agentName] || AGENT_DIRECTIVES["По умолчанию"];
                            agentPrompt += `[ИНСТРУКЦИЯ ДЛЯ ${agentName}]: ${directive}\n`;
                            if (customPrompts[agentName]) agentPrompt += `[ОСОБЫЙ ХАРАКТЕР ${agentName}]: ${customPrompts[agentName]}\n`;
                        });
                        finalPrompt = agentPrompt + "\n" + finalPrompt;
                    }
                }

                /* --- РОВНО ОДНО СИСТЕМНОЕ СООБЩЕНИЕ, ПОД ТЕКУЩУЮ МОДЕЛЬ ---
                   История чата могла быть создана под ДРУГУЮ модель (Zveno ↔ GigaChat).
                   Все старые системные сообщения из истории УДАЛЯЕМ и подставляем
                   РОВНО ОДНО новое — собранное прямо здесь, под текущую модель.
                   Промпты Zveno и GigaChat физически не могут смешаться. */
                messagesToSend = messagesToSend.filter(m => m.role !== 'system');
                messagesToSend.unshift({ role: 'system', content: finalPrompt });

                // (modelToUse определена выше — до сборки промпта, чтобы подменить промпт для GigaChat)
                // 🅰️ Архитектор выключен кнопкой — запрос не отправляем вообще.
                // Никакой подмены на другую модель: честный отказ Боссу.
                if (modelToUse === 'zveno' && !architectEnabled()) {
                    renderMessage('🅰️ *[Архитектор выключен кнопкой — запрос не отправлен. Включи 🅰️ или выбери другую модель.]*', 'director', 'Оркестратор');
                    lastError = 'Архитектор выключен кнопкой';
                    return;
                }
                // 🔑 Модель выключена своей кнопкой — тот же честный отказ, без подмены.
                if (typeof modelEnabled === 'function' && modelToUse !== 'zveno' && !modelEnabled(modelToUse)) {
                    const _off = getModelInfo(modelToUse);
                    renderMessage('🔒 *[Модель «' + ((_off && _off.label) || modelToUse) + '» выключена кнопкой — запрос не отправлен.]*', 'director', 'Оркестратор');
                    lastError = 'Модель выключена кнопкой';
                    return;
                }
                /* ⚡ ДУЭТ: нужны ОБА канала. Один выключен — честный отказ, без подмены. */
                if (modelToUse === 'duet' && (!architectEnabled() || !modelEnabled('gigachat'))) {
                    renderMessage('⚡ *[Дуэт требует оба канала: включи 🅰️ Zveno и 🟣 GigaChat.]*', 'director', 'Оркестратор');
                    lastError = 'Дуэт: один из каналов выключен';
                    return;
                }
                /* ⚡ ДУЭТ — ЖИВОЙ ДИАЛОГ (приказ Босса): шаги идут ПО ОДНОМУ,
                   каждая реплика сразу в чат, после шага 7 — РЕШЕНИЕ и слово Босса.
                   Полный ответ с инструментами делает Zveno на шаге 8. */
                if (modelToUse === 'duet') {
                    /* Дуэт ИНТЕРАКТИВНЫЙ: Босс читает обсуждение и добавляет своё.
                       Авто-аборт по 630 с здесь не нужен — иначе пауза на слово
                       Босса убила бы финальный шаг. Остановить можно кнопкой ⏹. */
                    clearTimeout(timeoutId);
                    const dRes = await runDuetLive(text, trimHistory(messagesToSend), userKeys, myCtrl.signal);
                    if (dRes && dRes.final) {
                        lastSendSuccess = true; stallKicks = 0;
                        try { localStorage.removeItem('shtabStallKicks'); localStorage.removeItem(kickGuardKey()); } catch (e) {}
                        if (typeof window.supNoteActivity === 'function') window.supNoteActivity();
                        if (typeof supAnswered === 'function') supAnswered('arch');
                        playSound('receive');
                        if (elAi) elAi.className = 'status-item online';
                    } else {
                        lastError = (dRes && dRes.error) || 'Дуэт остановлен';
                        if (typeof supFailed === 'function') supFailed('arch', lastError);
                        renderMessage('⚡ *[' + lastError + ']*', 'director', 'Оркестратор');
                        if (elAi) elAi.className = 'status-item offline';
                    }
                    stopStallWatchdog(); stopButtonWatchdog(); stopTimerFreezeWatchdog(); stopHardWatchdog();
                    clearTimeout(timeoutId);
                    return;
                }
                usedModel = modelToUse;   // запоминаем, кто реально отвечает — покажем Боссу

                let currentMessages = trimHistory(messagesToSend);
                let maxAttempts = 3; 
                let currentAttempt = 0;

                while (currentAttempt < maxAttempts) {
                    currentAttempt++;
                    if (!takeTurnCall()) { lastError = 'Лимит запросов на один вопрос исчерпан (экономия баланса).'; break; }
                    currentMessages = trimHistory(currentMessages);
                    const response = await fetch(PROXY, { 
                        method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ messages: currentMessages, temperature: 0.7, model: modelToUse, userKeys: userKeys, freeKey: userKeys.freeKey || '', image: visionBridgeUsed ? null : attachedImageBase64, isBoss: true, isHackerMode: !!(window.HackTerminal && window.HackTerminal.isActive && window.HackTerminal.isActive()) }),
                        signal: currentAbortController.signal
                    });
                    
                    const data = await response.json();
                    if (!response.ok) { lastError = data.error || `Ошибка сервера: ${response.status}`; break; }
                    
                    if (data.choices && data.choices.length > 0) {
                        aiText = data.choices[0].message.content;
                        // БАЛАНС ZVENOAI: списываем ВХОД (запрос: вся история) + ВЫХОД (ответ).
                        if (typeof window.zvenoAccount === 'function') window.zvenoAccount(data, aiText, currentMessages.map(m => m.content || '').join('\n'));
                        
                        const readMatch = aiText.match(/\[READ:\s*([^\]]+)\]/);
                        if (readMatch) {
                            const fileNames = readMatch[1].split(',').map(f => f.trim());
                            let allCode = "";
                            for (const fileName of fileNames) {
                                try {
                                    const fileRes = await fetch(fileName + '?t=' + Date.now(), { signal: currentAbortController.signal });
                                    if (fileRes.ok) { const fileCode = await fileRes.text(); allCode += `\n\nВОТ КОД ФАЙЛА ${fileName}:\n\`\`\`\n${fileCode}\n\`\`\``; }
                                } catch (e) { if (e.name === 'AbortError') return; }
                            }
                            if (allCode) {
                                currentMessages.push({ role: "assistant", content: aiText });
                                currentMessages.push({ role: "user", content: `[СИСТЕМА: Вот запрошенные файлы]${allCode}\n\nТеперь выполни мою первоначальную просьбу. Напиши [FILE: имя_файла] и выдай ПОЛНЫЙ новый код.` });
                                continue; 
                            }
                        }

                        const rawSearchTag = aiText.match(/\[SEARCH:\s*[^\]]+\]/);
                        const searchMatch = validSearchMatch(aiText);
                        if (searchMatch) {
                            const query = normalizeSearchQuery(searchMatch[1]);
                            aiText = aiText.replace(searchMatch[0], '').trim(); 
                            renderMessage(`🔍 *[Система: Агент ищет в интернете "${query}"...]*`, 'director', 'Оркестратор');
                            const searchRes = await fetch(PROXY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ searchQuery: query }), signal: currentAbortController.signal });
                            const searchData = await searchRes.json();
                            if (searchData.success) {
                                currentMessages.push({ role: "assistant", content: aiText });
                                currentMessages.push({ role: "user", content: `[РЕЗУЛЬТАТЫ ПОИСКА]: ${searchData.results}. Ответь на вопрос.` });
                                continue; 
                            }
                        } else if (rawSearchTag) {
                            aiText = aiText.replace(rawSearchTag[0], '').trim();
                            searchRejects++;
                            if (!aiText && searchRejects < 2) {
                                currentMessages.push({ role: "assistant", content: "[SEARCH отклонён]" });
                                currentMessages.push({ role: "user", content: "[СИСТЕМА: Метка поиска отклонена — запрос пустой, шаблонный или повторный. Ответь Боссу БЕЗ поиска, своими знаниями.]" });
                                continue;
                            }
                            if (!aiText) aiText = "Босс, метка поиска пришла пустой или шаблонной (копия примера из промпта) — отвечаю своими знаниями. Сформулируй вопрос конкретнее, и я найду нужное в сети.";
                        }

                        const weatherMatch = aiText.match(/\[WEATHER:\s*([^\]]+)\]/);
                        if (weatherMatch) {
                            const city = weatherMatch[1].trim();
                            aiText = aiText.replace(weatherMatch[0], '').trim();
                            renderMessage(`🌤️ *[Система: смотрю погоду в "${city}"...]*`, 'director', 'Оркестратор');
                            let weatherText = "";
                            if (typeof getWeather === 'function') {
                                try { weatherText = await getWeather(city); } catch (e) { weatherText = "Ошибка погоды: " + e.message; }
                            } else { weatherText = "Функция getWeather недоступна."; }
                            const wcGot = extractWeatherCards(weatherText);
                            wcGot.cards.forEach(cd => {
                                const rawCard = '[[WEATHER_CARD]]' + JSON.stringify(cd) + '[[/WEATHER_CARD]]';
                                renderMessage(rawCard, 'director', 'Оркестратор');
                                addMessageToHistory(rawCard, 'director', 'Оркестратор');
                            });
                            const plainWeather = wcGot.cleanText || weatherText;
                            currentMessages.push({ role: "assistant", content: aiText });
                            currentMessages.push({ role: "user", content: `[ПОГОДА]: ${plainWeather}. Босс уже видит красивую карточку с погодой. Ответь коротко, 1-3 предложения: прокомментируй погоду по-человечески. НЕ перечисляй все цифры заново.` });
                            continue;
                        }
                        success = true; break; 
                    }
                }
            } catch (e) { if (e.name === 'AbortError') return; lastError = `Сбой сети: ${e.message}`; }
            clearTimeout(timeoutId);
        } else {
            renderMessage('⚙️ *[Система: API-ключи не найдены...]*', 'director', 'Оркестратор');
            await new Promise(resolve => setTimeout(resolve, 1000)); 
            if (typeof generateLocalResponse === 'function') {
                try { aiText = await generateLocalResponse(activeAgent, text, PROXY, currentAbortController.signal); success = true; } 
                catch (e) { if (e.name === 'AbortError') return; lastError = `Ошибка локального ИИ: ${e.message}`; }
            } else { lastError = "Локальный ИИ не загружен."; }
            clearTimeout(timeoutId);
        }
        
        if (success) {
            // ПУСТОЙ ОТВЕТ = обрыв. Модель вернула пустоту, одни служебные метки
            // ИЛИ прямо написала «пустой ответ» — это такой же обрыв, как тишина:
            // пинаем «продолжи» от имени Босса.
            const emptyCheck = String(aiText || '').replace(/\[[^\]]*\]/g, '').replace(/[\s*_`>#\-–—•.]/g, '');
            // «Пустой ответ» пинаем ТОЛЬКО когда это единственный текст сообщения.
            // Если модель разбирает тему и лишь упомянула заглушку — пинка нет.
            const saidEmpty = isOnlyEmptyAnswerText(aiText);
            if (!emptyCheck || saidEmpty) {
                lastSendSuccess = false;
                const emptyWhy = saidEmpty ? 'модель написала «пустой ответ»' : 'пустой ответ от модели';
                if (!isKick) {
                    // НАДЗИРАТЕЛЬ: пустой ответ = задача не сделана. Передаём её
                    // бесплатной модели Штаба, а не пинаем того же самого ещё раз.
                    if (typeof supFailed === 'function') { supFailed('arch', emptyWhy); return; }
                    fireAutoKick(emptyWhy); return;
                }
                renderMessage('❌ **Модель вернула пустой ответ.**', 'director', 'Оркестратор');
            }
            lastSendSuccess = true;
            // НАДЗИРАТЕЛЬ: Архитектор ответил — задача закрыта, агент жив.
            if (typeof window.supNoteActivity === 'function') window.supNoteActivity();
            if (typeof supAnswered === 'function') supAnswered('arch');
            playSound('receive'); stallKicks = 0; stopStallWatchdog(); stopButtonWatchdog();
            try { localStorage.removeItem('shtabStallKicks'); localStorage.removeItem(kickGuardKey()); } catch (e) {}
            const fileMatch = aiText.match(/\[FILE:\s*([^\]]+)\]/);
            if (fileMatch && isAutoMode) {
                const targetFile = fileMatch[1].trim();
                const codeMatch = /```(?:html|css|javascript|js)?\n([\s\S]*?)```/.exec(aiText);
                if (codeMatch) {
                    fetch(PROXY, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updateFile: true, path: targetFile, content: codeMatch[1], message: `Auto-update: ${targetFile}` }), signal: currentAbortController.signal })
                    .then(res => res.json()).then(data => {
                        if (data.success) renderMessage(`✅ **Файл ${targetFile} обновлен автоматически!**`, 'director', 'DevOps');
                        else renderMessage(`❌ **Ошибка авто-внедрения:** ${data.error}`, 'director', 'DevOps');
                    }).catch(e => { if (e.name !== 'AbortError') console.error(e); });
                }
            }

            const taskRegex = /\[TASK:\s*([^:]+):\s*([^\]]+)\]/g; let taskMatch; let tasksToRun = [];
            while ((taskMatch = taskRegex.exec(aiText)) !== null) tasksToRun.push({ agent: taskMatch[1].trim(), task: taskMatch[2].trim() });
            tasksToRun = tasksToRun.slice(0, 2);   // не больше 2 фоновых задач за раз: каждая — платный запрос
            aiText = aiText.replace(taskRegex, '').trim();
            tasksToRun.forEach(t => { if (typeof updateAgentStatus === 'function') updateAgentStatus(t.agent, 'working'); runBackgroundTask(t.agent, t.task); });
            
            addMessageToHistory(aiText, 'director', selectedAgents.length > 1 ? 'Совет' : (selectedAgents[0] || 'Оркестратор'));
            if (elAi) elAi.className = 'status-item online';
            const replies = parseAgentReplies(aiText); await playAgentReplies(replies);
            if (usedModel) renderMessage(modelBadgeText(usedModel), 'director', 'Оркестратор');

            // Метка [ЭТАП N/M] — этап закрыт, просим продолжить следующий.
            const stage = parseStageMarker(aiText);
            // НАДЗИРАТЕЛЬ: задача разбита на этапы — это НЕ молчание, агент жив.
            // Большая задача не передаётся другому, пока идут этапы.
            if (typeof window.supStage === 'function') window.supStage(stage);
            if (stage && typeof window.supAlive === 'function') window.supAlive();
            if (!isKick && stage && stageKicks < STAGE_MAX_KICKS) {
                stageKicks++;
                renderMessage(`🧩 *[Система: этап ${stage.cur}/${stage.total} закрыт. Авто-пинок — прошу продолжить этап ${stage.cur + 1}.]*`, 'director', 'Оркестратор');
                const nextStageText = `продолжи этап ${stage.cur + 1} из ${stage.total}`;
                renderMessage(nextStageText, 'boss'); addMessageToHistory(nextStageText, 'boss');
                // НАДЗИРАТЕЛЬ: идёт следующий этап большой задачи — агент жив, передавать нельзя.
                if (typeof supResume === 'function') supResume('arch');
                setTimeout(() => sendMessage(nextStageText, true), 900);
            }
            // Ответ пришёл, но оборван на середине ИЛИ сервер упёрся в лимит шагов — просим продолжить.
            // ПИНОК РАБОТАЕТ И НА САМОМ ПИНКЕ: раньше здесь стояло «!isKick», из-за чего
            // ответ на «продолжи» снова упирался в лимит шагов и задача молча умирала.
            // Теперь «продолжи» пинается повторно, пока не исчерпан лимит STALL_MAX_KICKS.
            else if (!kickGuardActive() && (looksTruncated(aiText) || isTooManySteps(aiText)) && stallKicks < STALL_MAX_KICKS) {
                /* --- ЛИМИТ ШАГОВ СЕРВЕРА = ЗАДАЧА НЕ СДЕЛАНА ---
                   Пинать тем же лимитом бесполезно: модель снова упрётся.
                   Отдаём задачу надзирателю — он передаст её
                   бесплатной модели Штаба. */
                if (isTooManySteps(aiText) && typeof supFailed === 'function') {
                    supFailed('arch', 'упёрся в лимит шагов');
                } else {
                stallKicks++;
                markKickSent();
                /* --- РАЗНЫЙ ПИНОК ДЛЯ РАЗНЫХ ОБРЫВОВ ---
                   Сервер оборвал задачу на «Слишком много шагов. Задача прервана.» —
                   простое «продолжи» снова упирается в тот же лимит шагов.
                   Поэтому от имени Босса уходит «делай пошагово и отчитывайся»:
                   модель дробит работу на этапы и ставит метку [ЭТАП N/M],
                   а дальше этапы сам продолжает сторож этапов (шаг 2, 3...).
                   Оборванный на середине ответ по-прежнему просим «продолжи». */
                const tooMany = isTooManySteps(aiText);
                const kickText = tooMany ? 'делай пошагово и отчитывайся' : 'продолжи';
                const kickWhy = tooMany ? 'упёрся в лимит шагов' : 'ответ оборван на середине';
                renderMessage(`⚡ *[Система: ${kickWhy}. Авто-пинок ${stallKicks}/${STALL_MAX_KICKS} — пишу «${kickText}» от имени Босса.]*`, 'director', 'Оркестратор');
                renderMessage(kickText, 'boss'); addMessageToHistory(kickText, 'boss');
                setTimeout(() => sendMessage(kickText, true), 900);
                }
            }

            const stallRegex = /подождите|занимает время|сейчас произведу|сейчас поищу|пожалуйста, подождите|терпения|анализирую|скоро закончу|дай мне секунду|гляну текущий код|сейчас выдам/i;
            if (!isKick && stallRegex.test(aiText) && selectedAgents.length === 1) watchdogTimer = setTimeout(() => { kickAI(selectedAgents[0]); }, 60000); 

        } else {
            // НАДЗИРАТЕЛЬ: Архитектор сорвался — помечаем сбой в журнале.
            if (typeof supFailed === 'function') supFailed('arch', lastError || 'сбой');
            /* 💸 Ключ вписан, канал включён, вопрос задан — а сервер отказал
               по деньгам. Пишем Боссу по-человечески, а не сухой код. */
            if (isBalanceError(lastError)) {
                renderMessage(balanceErrorMessage(lastError), 'director', 'Оркестратор');
            } else {
                renderMessage(`❌ **Ошибка AI:**\n${lastError}`, 'director', 'Оркестратор');
            }
            if (elAi) elAi.className = 'status-item offline'; if (typeof updateAgentStatus === 'function') updateAgentStatus(activeAgent, 'error');
        }
    } finally {
        if (mySeq === sendSeq) {
            stopHardWatchdog();
            if (lastSendSuccess) { stopButtonWatchdog(); stopStallWatchdog(); stopTimerFreezeWatchdog(); }
            // Ответа нет — сторожа счётчика и тишины оставляем жить: они поймают
            // «оборвавшийся секундомер» и пошлют авто-пинок, а не будут молчать.
            // Всё глобальное состояние гасит ТОЛЬКО актуальный запрос: иначе
            // дохлый старый вызов сбрасывал бы флаг и счётчик живого.
            isGenerating = false; stopSendTimer();
            attachedImageBase64 = null; attachedFile = null; clearAttachPreview();
        }
        if (mySeq === sendSeq) {
            let finalElapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            if (timeBadge) { timeBadge.innerText = finalElapsed + "s"; timeBadge.classList.add('show'); setTimeout(() => { timeBadge.classList.remove('show'); }, 5000); }
            sendBtn.disabled = false; sendBtn.className = 'send-btn'; sendBtn.innerText = "➤"; sendBtn.style.fontSize = ""; sendBtn.style.background = "#00e5ff"; sendBtn.style.color = "#000";
        }
    }
}

/* --- «ПУСТОЙ ОТВЕТ» КАК ЕДИНСТВЕННЫЙ ТЕКСТ ---
   Пинок даём ТОЛЬКО если сообщение целиком состоит из заглушки
   («Пустой ответ», «(пустой ответ)», «Нет ответа» и т.п.).
   Если заглушка лишь упомянута внутри нормального текста — не пинаем. */
const EMPTY_ANSWER_STUBS = [
    'пустой ответ', 'ответ пустой', 'пустой ответ от модели', 'модель вернула пустой ответ',
    'нет ответа', 'ответа нет', 'ответ отсутствует', 'пусто',
    'empty answer', 'empty response', 'no response', 'no answer'
];
function isOnlyEmptyAnswerText(text) {
    let t = String(text || '');
    t = t.replace(/\[[^\]]*\]/g, ' ');                       // служебные метки [FILE:...], [TASK:...]
    t = t.replace(/[*_`>#~]/g, ' ');                          // разметка
    t = t.replace(/[«»"'()\[\]{}]/g, ' ');                    // кавычки и скобки
    t = t.replace(/[.,:;!?\-–—•…]+/g, ' ');                   // пунктуация
    t = t.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!t) return false;                                     // совсем пусто — это ловит emptyCheck
    return EMPTY_ANSWER_STUBS.some(s => t === s);
}

function focusAgentCard(agentName) {
    document.querySelectorAll('.agent-card').forEach(c => c.classList.remove('active-agent-glow'));
    const activeCard = document.getElementById('agent-' + agentName);
    if (!activeCard) return;
    activeCard.classList.add('active-agent-glow');
    const container = activeCard.parentNode;
    if (container && container.firstElementChild !== activeCard) container.prepend(activeCard);
}

/* --- АВТООБНОВЛЕНИЕ: НАКОПИЛОСЬ 5 ПРАВОК → САМ ПИШУ БОССУ «обновляй» ---
   version.json хранит edits (накоплено правок) и limit (порог, 5).
   Как только edits >= limit — скрипт сам, от имени Босса, отправляет
   в чат «обновляй», и Архитектор поднимает версию приложения.
   Повтор по одной и той же версии не шлём (ключ в localStorage). */
const VERSION_UPDATE_POLL_MS = 60000;
let versionUpdateTimer = null;
function versionUpdateSent(v) {
    try { return JSON.parse(localStorage.getItem('shtabUpdateSent') || '[]').indexOf(v) !== -1; }
    catch (e) { return false; }
}
function markVersionUpdateSent(v) {
    let list = [];
    try { list = JSON.parse(localStorage.getItem('shtabUpdateSent') || '[]'); } catch (e) {}
    if (list.indexOf(v) === -1) list.push(v);
    while (list.length > 20) list.shift();
    try { localStorage.setItem('shtabUpdateSent', JSON.stringify(list)); } catch (e) {}
}
async function checkVersionUpdate() {
    try {
        const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return;
        const d = await r.json();
        const edits = Number(d.edits) || 0;
        const limit = Number(d.limit) || 5;
        if (edits < limit) return;                          // порог не достигнут
        const key = String(d.version || '') + '|' + edits;
        if (versionUpdateSent(key)) return;                 // уже отправляли
        if (isGenerating) return;                           // Архитектор ещё отвечает — подождём
        const inp = document.getElementById('chatInput');
        if (inp && inp.value && inp.value.trim()) return;   // Босс печатает — не мешаю
        markVersionUpdateSent(key);
        renderMessage(`📦 *[Система: ${d.name || 'Калькулятор окон (Алмаз)'} — накоплено ${edits}/${limit} правок. Пора поднимать версию. Пишу «обновляй» от имени Босса.]*`, 'director', 'Оркестратор');
        renderMessage('обновляй', 'boss'); addMessageToHistory('обновляй', 'boss');
        setTimeout(() => sendMessage('обновляй', true), 900);
    } catch (e) {}
}
function startVersionUpdateWatch() {
    if (versionUpdateTimer) return;
    checkVersionUpdate();
    versionUpdateTimer = setInterval(checkVersionUpdate, VERSION_UPDATE_POLL_MS);
}

function init() {
    restoreKickState();   // подхватываем счётчик пинков после F5 — лишних не шлём
    // ⛔ АВТООБНОВЛЕНИЕ ОТКЛЮЧЕНО по приказу Босса: обновление ТОЛЬКО кнопкой «🔄 Обновить».
    // startVersionUpdateWatch();   // авто-сообщение «обновляй» — само начинало обновление и сбрасывало работу
    // startUpdateWatch();          // фоновая проверка сервера — из-за неё кнопка горела постоянно
    if (typeof loadVersionCounter === 'function') loadVersionCounter();   // плашка «v3.4.55 · 1/5» в шапке
    setInterval(() => { if (typeof loadVersionCounter === 'function') loadVersionCounter(); }, 60000);   // обновляем раз в минуту
    if (typeof renderAgentsGrid === 'function') renderAgentsGrid();
    if (typeof syncAgentDialogueBtn === 'function') syncAgentDialogueBtn();   // кнопка «💬 Диалог» показывает сохранённое состояние
    if (typeof checkPing === 'function') checkPing();
    if (typeof updateNetStatus === 'function') updateNetStatus();
    
    const chatIds = Object.keys(allChats);
    if (!currentChatId || !allChats[currentChatId]) {
        if (chatIds.length > 0) { currentChatId = chatIds.sort((a, b) => b.localeCompare(a))[0]; loadChat(currentChatId); } 
        else { createNewChat(true); }
    } else { loadChat(currentChatId); }
    
    renderChatList(); 
    const btnVoice = document.getElementById('btnVoiceToggle');
    if (btnVoice && typeof isVoiceEnabled !== 'undefined') {
        // mode-on держит кнопку ВИДНОЙ в свёрнутой панели режимов —
        // Босс сразу видит, включена озвучка или нет.
        if (isVoiceEnabled) { btnVoice.innerText = '🗣️ Озвучка: ВКЛ'; btnVoice.classList.add('active', 'mode-on'); }
        else { btnVoice.innerText = '🗣️ Озвучка: ВЫКЛ'; btnVoice.classList.remove('active', 'mode-on'); }
    }
    if (chatInputEl) {
        chatInputEl.addEventListener('input', function() { this.style.height = 'auto'; this.style.height = (this.scrollHeight) + 'px'; if(this.value === '') this.style.height = 'auto'; });
        /* --- ENTER НА КЛАВИАТУРЕ = ОТПРАВКА (приказ Босса) ---
           На ПК Enter отправляет сообщение, Shift+Enter — перенос строки.
           На телефоне (тач) поведение прежнее: Enter = новая строка, отправка кнопкой ➤. */
        chatInputEl.addEventListener('keydown', function(e) {
            if (e.key !== 'Enter') return;
            if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;   // Shift+Enter — перенос строки
            if (e.isComposing) return;                                      // идёт ввод иероглифов — не мешаем
            const _touch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
            if (_touch) return;                                             // на телефоне Enter = новая строка
            e.preventDefault();
            if (isGenerating) return;                                       // идёт ответ — не дублируем
            sendMessage();
        });
    }
    if (typeof applyGigaChatButton === 'function') applyGigaChatButton();   // кнопка 🟣 GigaChat показывает сохранённый выбор
    if (typeof applyZvenoCoderButton === 'function') applyZvenoCoderButton(); // 🅱️ Zveno-coder: своя кнопка, своё состояние
    /* ⚡ ДУЭТ УДАЛЁН — кнопки и её состояния в панели режимов больше нет */
    if (typeof ensureVisionButton === 'function') ensureVisionButton();     // 👁 кнопка «Зрение» — проверка картинок
    if (typeof applyArchitectButton === 'function') applyArchitectButton(); // 🅰️ Архитектор: своя кнопка, своё состояние
    // Страховка: выбрана ZVENO, а Архитектор выключен — уходим на разрешённую модель.
    if (typeof architectEnabled === 'function' && !architectEnabled() && selectedAIModel === 'zveno') {
        selectedAIModel = firstFreeId();
        try { localStorage.setItem('shtabAIModel', selectedAIModel); } catch (e) {}
    }
    /* Неизвестная модель в памяти (старые бесплатные, Ollama и т.п.) —
       уводим на разрешённую: остались только 🅰️ Zveno и 🟣 GigaChat. */
    if (!AI_MODELS.some(m => m.id === selectedAIModel)) {
        selectedAIModel = firstFreeId();
        try { localStorage.setItem('shtabAIModel', selectedAIModel); } catch (e) {}
    }
    /* Мёртвая модель в «памяти до Архитектора» / «до GigaChat».
       Иначе выключение 🅰️ возвращало деактивированную dots — и чат падал
       «model has been deactivated». Чистим память при старте. */
    /* --- ЧИСТКА ПАМЯТИ ОТ СТАРЫХ МОДЕЛЕЙ (приказ Босса) ---
       В Штабе строго две модели: 🅰️ Zveno и 🟣 GigaChat. Всё, что осталось
       в localStorage от прежних списков (Nemotron, Dots, Flint, Yandex,
       DeepSeek, Ollama и флаги платных), вычищается при старте. */
    try {
        localStorage.removeItem('shtabAIModels');      // старый сохранённый список моделей
        localStorage.removeItem('shtabPaidModels');    // флаг «платные модели»
        const _pa = localStorage.getItem('shtabAIModelBeforeArch') || '';
        if (_pa && !AI_MODELS.some(m => m.id === _pa)) localStorage.removeItem('shtabAIModelBeforeArch');
        const _pg = localStorage.getItem('shtabAIModelBeforeGiga') || '';
        if (_pg && !AI_MODELS.some(m => m.id === _pg)) localStorage.removeItem('shtabAIModelBeforeGiga');
        // Карты вкл/выкл и ключей — оставляем только два живых канала.
        const _on = JSON.parse(localStorage.getItem('shtabModelOn') || '{}') || {};
        const _onClean = {};
        Object.keys(_on).forEach(k => { if (AI_MODELS.some(m => m.id === k)) _onClean[k] = _on[k]; });
        localStorage.setItem('shtabModelOn', JSON.stringify(_onClean));
        const _keys = JSON.parse(localStorage.getItem('shtabModelKeys') || '{}') || {};
        const _keysClean = {};
        Object.keys(_keys).forEach(k => { if (AI_MODELS.some(m => m.id === k)) _keysClean[k] = _keys[k]; });
        localStorage.setItem('shtabModelKeys', JSON.stringify(_keysClean));
    } catch (e) {}
}
