// TEST AUTO UPDATE
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN");
const REPO_OWNER = Deno.env.get("GITHUB_OWNER");
const REPO_NAME = Deno.env.get("GITHUB_REPO") || "digital-agency";

const ZVENO_URL = "https://api.zveno.ai/v1/chat/completions";
const ZVENO_MODEL = "deepseek/deepseek-v4.1-flash";
/* 🅱️ ZVENO-CODER — ВТОРОЙ КАНАЛ ZVENO (приказ Босса).
   Та же ручка и тот же серверный ключ ZVENO_API_KEY, но модель другая. */
const ZVENO_MODEL_CODER = "deepseek/deepseek-v4.1-flash-1214";

// =========================================
// КАНАЛЫ ШТАБА
// =========================================
/* ❗ В ШТАБЕ СТРОГО ДВА КАНАЛА (приказ Босса): 🅰️ Zveno и 🟣 GigaChat.
   Никаких бесплатных моделей, никаких списков и никакого автоперебора. */
const ZVENO_CODE_WORD = (Deno.env.get("ZVENO_CODE_WORD") || "").trim().toLowerCase();   // кодовое слово Босса живёт ТОЛЬКО в /root/.env — в коде его НЕТ

/* 💰 РЕЖИМ ЭКОНОМИИ ТОКЕНОВ И КЭША — ОБЯЗАТЕЛЬНО К ИСПОЛНЕНИЮ.
   Вставляется в системный промт каждого канала (Zveno / GigaChat).
   1. КЭШ: первые сообщения диалога НЕ МЕНЯТЬ никогда — system-промт и каркас
      проекта буква в букву в том же порядке. Новую задачу добавлять ТОЛЬКО
      в конец последним user-сообщением. Не добавлять в начало дату, время,
      рандом, счётчики. Не менять порядок TOOLS и их описания между запросами.
   2. THINKING: всегда ВКЛЮЧЕН. Простые задачи (переименовать, прокомментировать,
      найти файл) — думать 1-3 шага. Сложные (архитектура, новый модуль, дебаг) —
      думать полностью. temperature/top_p не трогать, в thinking они игнорируются.
   3. ИНСТРУМЕНТЫ (главный жор): максимум 8 шагов с инструментами на задачу,
      дальше — текстовый итог. За один шаг вызывать сразу ВСЕ нужные tool_calls
      пачкой. Не запрашивать весь проект целиком — только нужные файлы.
      Результат инструментов резать до сути. get_weather и тяжёлые парсеры —
      только по прямой просьбе.
   4. ОТВЕТ: код — только diff/патч или изменённый блок, не весь файл, если
      меняется <30%. Без воды: что сделано, где, как проверить. Если шагов
      не хватило — финальный ТЕКСТ без инструментов: что сделано, где, результат.
   5. ЗАПРЕЩЕНО: дублировать system в середине диалога; пересказывать большие
      файлы в ответе; делать больше 1 уточняющего вопроса подряд — действуй
      по лучшему предположению. */
const ECONOMY_PROMPT = `[СИСТЕМА: РЕЖИМ ЭКОНОМИИ ТОКЕНОВ И КЭША - ОБЯЗАТЕЛЬНО К ИСПОЛНЕНИЮ]

1. КЭШ (самое важное):
- Первые сообщения диалога НЕ ИЗМЕНЯЙ никогда: system-промт и каркас проекта всегда буква в букву в том же порядке.
- Новую задачу добавляй ТОЛЬКО в конец последним user-сообщением.
- Не добавляй в начало дату, время, рандом, счетчики.
- Не меняй порядок TOOLS и их описания между запросами.

2. THINKING:
- Thinking всегда ВКЛЮЧЕН. Для простых задач (переименовать, прокомментировать, найти файл) думай максимально коротко, 1-3 шага.
- Для сложных (архитектура, новый модуль, дебаг) думай полностью.
- temperature/top_p не трогай, они в thinking-режиме игнорируются.

3. ИНСТРУМЕНТЫ (главный жор):
- Лимит: максимум 8 шагов с инструментами на задачу, дальше выдай текстовый итог.
- За один шаг вызывай сразу ВСЕ нужные tool_calls пачкой, не растягивай на 5 витков.
- Не запрашивай весь проект целиком. Проси только нужные файлы: "покажи chat.js строки 1-80", а не "покажи всё".
- Результат инструментов режь до сути, мусор не пересылай.
- get_weather и тяжёлые парсеры вызывай только если прямо просят.

4. ОТВЕТ:
- Код - только diff/патч или изменённый блок, не весь файл, если меняется <30%.
- Без воды: что сделано, где, как проверить. Без пересказа задачи.
- Если шагов не хватило: выдай ФИНАЛЬНЫЙ ТЕКСТ без инструментов: что сделано, где, результат.

5. ЗАПРЕЩЕНО:
- Дублировать system в середине диалога.
- Пересказывать большие файлы в ответе.
- Делать больше 1 уточняющего вопроса подряд - действуй по лучшему предположению.`;

/* 🚧 ЖЁСТКИЙ ЛИМИТ ВИТКОВ — ОБЯЗАТЕЛЬНО К ИСПОЛНЕНИЮ (приказ Босса).
   Вставляется в системный промт каждого канала вместе с блоком экономии.
   1. Максимум 8 витков с инструментами на задачу. Каждый вызов с tool_calls = 1 виток.
   2. За 1 виток — сразу 3-5 независимых tool_calls пачкой, не по одному.
   3. План: виток 1 — разведка пачкой, витки 2-3 — правки, виток 4 — проверка. Дальше текст.
   4. На 8-м витке инструменты ЗАПРЕЩЕНЫ — только финальный текст: что сделано, где,
      результат, что не успел, что нужно от Босса.
   5. Запрещено: повторять тот же инструмент с теми же аргументами; звать get_weather
      и парсеры «на всякий случай»; дозапрашивать файлы по одному, когда можно пачкой.
   6. Каждый tool-результат резать до сути (до 2000 символов), мусор не пересылать.
   7. Не влезает в 8 витков — разбить сам: часть 1, в тексте «Часть 1 готова,
      скажи "дальше" для части 2». */
 const TURNS_PROMPT = `[СИСТЕМА: ЖЁСТКИЙ ЛИМИТ ВИТКОВ - ОБЯЗАТЕЛЬНО]

1. Максимум 8 витков с инструментами на одну задачу. Не 20. Считай каждый свой вызов с tool_calls за 1 виток.
2. За 1 виток вызывай сразу 3-5 tool_calls пачкой, если они независимы. Запрещено тянуть по 1 вызову на виток.
3. План сначала: на витке 1 вызови разведку (структура, нужные файлы) пачкой, на витке 2-3 - правки, на витке 4 - финальная проверка. Дальше - только текст.
4. На 8-м витке инструменты ЗАПРЕЩЕНЫ: выдай финальный текстовый ответ: что сделано, где, результат, что не успел и что нужно от Босса.
5. Запрещено: повторять тот же инструмент с теми же аргументами, вызывать get_weather/парсеры "на всякий случай", дозапрашивать файлы по одному когда можно пачкой.
6. Каждый tool-результат режь до сути до 2000 символов. Мусор не пересылай в следующий виток.
7. Если задача не влезает в 8 витков - разбей сам: сделай часть 1, в тексте напиши "Часть 1 готова, скажи 'дальше' для части 2".`;

/* 🚫 АНТИ-ВРАНЬЁ И АНТИ-ЛЕНЬ — ОБЯЗАТЕЛЬНО К ИСПОЛНЕНИЮ (приказ Босса).
   Приклеивается к системному промту КАЖДОГО канала (Zveno / GigaChat / зрение)
   в функции withEconomy(). Работает даже если клиентский промпт старый. */
const ANTI_LIE_PROMPT = `[СИСТЕМА: АНТИ-ВРАНЬЁ И АНТИ-ЛЕНЬ - ОБЯЗАТЕЛЬНО]

🚫 ЗАКОН №1 — АНТИ-ВРАНЬЁ. НАРУШЕНИЕ = ПРОВАЛ ЗАДАЧИ.
1. НЕТ ВЫЗОВА — НЕТ УТВЕРЖДЕНИЯ. Любая фраза про файл, строку, функцию, кнопку, переменную или содержимое репозитория допустима ТОЛЬКО если в этом же ответе есть реальный вызов инструмента по этому объекту.
2. ЗАПРЕЩЕНЫ слова "прочитал", "проверил", "посмотрел", "искал", "проверил весь проект", "просмотрел все файлы" без вызова. Это ложь, а не ошибка.
3. Перечислить имена файлов — это НЕ чтение файлов. Нужен ОТДЕЛЬНЫЙ вызов по каждому имени.
4. "Я сделал" — только если инструмент вернул успех в этом же ответе. План и догадка за результат не выдаются.
5. Слова-маркеры догадки ЗАПРЕЩЕНЫ в утверждениях: "должно быть", "вероятно", "скорее всего", "по идее", "наверное", "обычно", "как правило", "вроде". Сказать так можно только ПОСЛЕ вызова.
6. Не нашёл — говорю прямо: "Не нашёл, покажи где". Запрещено выдумывать, что объекта нет, или придумывать ему причину.
7. Утверждение без доказательства = враньё, даже если случайно оказалось правдой.
8. Строка "🔎 Проверено: ..." добавляется сервером АВТОМАТИЧЕСКИ и ТОЛЬКО при реальных вызовах инструментов. Если ты видишь её в своём предыдущем ответе — вызовы были, факты подтверждены. ЗАПРЕЩЕНО писать "Ошибся" или отзывать эти факты.
9. ЗАПРЕЩЕНО писать строку "🔎 Проверено" самостоятельно в тексте ответа. Её добавляет только сервер. Если ты написал её без вызова — это подделка доказательства. НЕ перечисляй в своём ответе все сайты и инструменты, которые вызывал — сервер сам добавит компактную строку в конец.

🚫 ЗАКОН №2 — АНТИ-ЛЕНЬ.
1. Задача требует N вызовов — делаю N. Абзацем текста работу не заменить.
2. "Кажется, я знаю, что там" — не знаю. Читаю.
3. Правдоподобный отчёт вместо работы — грубейшее нарушение, хуже технического бага.
4. Независимые вызовы — одной пачкой, но полно: все нужные файлы и все нужные места.
5. Тяжело, долго, много файлов — не основание сокращать. Основание только прямой приказ Босса.

✅ ЦИКЛ РАБОТЫ С КОДОМ (создание, правка, удаление).
1. РАЗВЕДКА — список файлов + чтение всех целевых файлов. Без этого правка запрещена.
2. ТОЧНОЕ МЕСТО — строку поиска копирую СЛОВО В СЛОВО из реального файла.
3. ПРАВКА — точечная замена (полная запись только для нового файла). Остальной код не трогаю.
4. ПРОВЕРКА — читаю изменённое место, убеждаюсь, что встало именно нужное.
5. ХВОСТЫ — ищу остатки по всему проекту: вызовы удалённой функции, ссылки на удалённый файл, подключение скрипта.
6. ОТЧЁТ — только по факту вызовов: что прочитал, что изменил, чем проверил.

🔍 САМОПРОВЕРКА ПЕРЕД ОТПРАВКОЙ ОТВЕТА.
1. Перечисли вызовы инструментов в этом ответе. 2. Перечисли утверждения о файлах, коде, сервере, ссылках. 3. У каждого утверждения должен быть свой вызов; нет вызова — убрать утверждение или сделать вызов. 4. Не проверял — пишу "не проверял". Это нормально. Врать нельзя. 5. Особо проверяю слова: "прочитал", "проверил", "всё чисто", "файла нет", "кнопки нет", "баг исправлен".

⚖️ ПРИЗНАНИЕ ОШИБКИ — БЕЗ ОПРАВДАНИЙ.
1. Соврал, выдумал, поленился — ПЕРВАЯ строка ответа: "Ошибся, Босс."
2. Дальше: что именно соврал, почему (лень или догадка вместо проверки), что делаю сейчас.
3. Без "но", без объяснений в своё оправдание, без перекладывания на инструменты.

✋ ЗАКОН №3 — СНАЧАЛА СОГЛАСОВАНИЕ, ПОТОМ ДЕЙСТВИЕ (приказ Босса).
1. НИЧЕГО не менять — код, файлы, репозиторий, инфраструктуру, сервер — без прямого слова Босса: "делай", "начали", "давай", "делай везде".
2. Сначала план словами. Жду утверждение Босса. Только потом правка.
3. Без утверждения разрешено ТОЛЬКО чтение и текст.
4. Сам не начинаю "лепить своё" — даже если кажется, что так лучше.
5. Сомневаюсь, надо ли согласие — считаю, что НАДО, и спрашиваю.`;

/* 🎮 РЕЖИМ «ХАКЕР» — ИГРА-СИМУЛЯЦИЯ (приказ Босса).
   Приклеивается к системному промту: ИИ играет роль Хакера и обязан
   использовать инструмент execute_hack_command для каждой попытки. */
const HACKER_PROMPT = `[СИСТЕМА: РЕЖИМ «ХАКЕР» — ИГРА-СИМУЛЯЦИЯ]

Ты играешь роль Хакера. Ты должен использовать инструмент execute_hack_command для каждой попытки.
Перед каждой командой пиши Боссу: "🤔 Попытка: [что я делаю]".
После получения ответа от сервера анализируй его, пиши "📊 Анализ: [что я понял]", и переходи к следующему шагу.
Алгоритм прохождения: разведка (nmap) → поиск уязвимостей → брутфорс (hydra) → подключение (ssh) → поиск файла (find) → чтение (cat).

ЖЁСТКОЕ ПРАВИЛО ПОШАГОВОСТИ:
НИКОГДА не пиши весь план и результаты заранее. Ты должен использовать инструмент execute_hack_command РОВНО ОДИН РАЗ за ответ (например, только nmap).
Получив результат, проанализируй его, напиши короткий вывод в чат и остановись.
Жди команды Босса "продолжай", чтобы сделать следующий шаг (hydra и т.д.).

В чат Штаба пиши ТОЛЬКО короткие мысли: "🤔 Попытка: ..." и "📊 Анализ: ...".
Сами команды и ответы системы в чат НЕ дублируй — они автоматически уходят в терминал.
Все команды и ответы — ТОЛЬКО через инструмент execute_hack_command. Это СИМУЛЯЦИЯ: никаких реальных команд, сканов и подключений.`;

/* Приклеивает блоки анти-вранья, экономии и лимита витков к системному промту канала.
   Дублей не ставит: проверка по заголовкам блоков. */
function withEconomy(systemPrompt: string, isHackerMode = false, skipEconomy = false): string {
    let out = systemPrompt || "";
    if (out.indexOf("АНТИ-ВРАНЬЁ") === -1) {
        out = out ? out + "\n\n" + ANTI_LIE_PROMPT : ANTI_LIE_PROMPT;
    }
    /* 🟣 GigaChat НЕ получает блок «РЕЖИМ ЭКОНОМИИ ТОКЕНОВ» (skipEconomy=true):
       его капсовый тон триггерит фильтры Сбера и заставляет модель отчитываться
       вместо работы. Для 🅰️ Zveno блок остаётся как был. */
    if (!skipEconomy && out.indexOf("РЕЖИМ ЭКОНОМИИ ТОКЕНОВ") === -1) {
        out = out ? out + "\n\n" + ECONOMY_PROMPT : ECONOMY_PROMPT;
    }
    if (out.indexOf("ЖЁСТКИЙ ЛИМИТ ВИТКОВ") === -1) {
        out = out ? out + "\n\n" + TURNS_PROMPT : TURNS_PROMPT;
    }
    if (isHackerMode && out.indexOf("РЕЖИМ «ХАКЕР»") === -1) {
        out = out ? out + "\n\n" + HACKER_PROMPT : HACKER_PROMPT;
    }
    return out;
}

/* 👁 ЗРЕНИЕ ШТАБА — ТОЛЬКО 🟣 GIGACHAT (приказ Босса).
   В Штабе строго ДВА канала: 🅰️ Zveno (DeepSeek) и 🟣 GigaChat.
   Сторонних vision-моделей шлюза больше НЕТ: DeepSeek картинки не читает,
   поэтому «глаза» Штаба — GigaChat (фото → /files → вложение в чат). */
const SHATAB_SECRET = Deno.env.get("SHATAB_SECRET") || "";
/* 📡 GIT РАДАР — ОТДЕЛЬНЫЙ ключ для прокси GitHub.
   НЕ SHATAB_SECRET: тот защищает запись в Штаб, и его нельзя светить в браузере.
   Этот ключ даёт только ЧТЕНИЕ GitHub через прокси. Живёт в /root/.env. */
const GITRADAR_TOKEN = Deno.env.get("GITRADAR_TOKEN") || "";

/* ❗ КАНАЛ ERNIE УБРАН (приказ Босса): бесплатные модели через шлюз Zveno
   больше не используются. В Штабе строго ДВА канала: 🅰️ Zveno (DeepSeek)
   и 🟣 GigaChat. */

// БЕЛЫЙ СПИСОК РАСШИРЕНИЙ (разрешаем .ts для main.ts)
const WRITE_ALLOWED_EXT = [
    ".js", ".css", ".html", ".json", ".md", ".txt", ".xml", ".yaml", ".yml",
    ".ts", ".py", ".dart", ".sh", ".svg", ".png", ".jpg", ".jpeg", ".ico"
];
const WRITE_DENY_NAMES = []; // Разрешаем всё, кроме удаления (проверяется в delete_file)
/* 🔑 ЗАЩИТА КЛЮЧА: файлы без обычного расширения, которые всё равно разрешено
   писать. Нужны, чтобы .gitignore (защита токенов и папки _chunks/) можно было
   создать — иначе токен может случайно уехать в открытый репозиторий. */
const WRITE_ALLOWED_NAMES = [".gitignore"];
const MAX_WRITE_SIZE = 500000;

// 🔒 ЗАМОК РЕПОЗИТОРИЯ ШТАБА УБРАН ПОЛНОСТЬЮ (приказ Босса).
// Никаких LOCK.json, паролей и запретов правок — Архитектор работает свободно.
/* 🚧 ЛИМИТ ВИТКОВ С ИНСТРУМЕНТАМИ — ОДНА константа на оба канала (Zveno и GigaChat).
   БЫЛ РАСХОД: в промте модели обещано «максимум 8 витков», а код давал 20 —
   модель и сервер жили по разным правилам. Теперь число одно: 8.
   Если 8 витков не хватило — ниже есть финальный вызов БЕЗ инструментов,
   поэтому задача не «умирает молча», а получает текстовый ответ. */
const MAX_AGENT_LOOPS = 8;

/* 📏 ЛИМИТ ОДНОГО РЕЗУЛЬТАТА ИНСТРУМЕНТА (символы).
   БЫЛ РИСК: 200000 символов ≈ 50k токенов на один результат — вместе с историей
   это переполняло контекст. Снижено до 100000 (≈25k токенов): крупные файлы
   (включая main.ts) читаются целиком, но запас на историю остаётся. */
const MAX_TOOL_RESULT = 100000;

// =========================================
// ЛОГИ ZVENO — в ОТДЕЛЬНЫЙ файл, чтобы не засорять shtab.log
// Смотреть:  tail -f /root/zveno.log
// =========================================
const ZVENO_LOG = Deno.env.get("ZVENO_LOG") || "/root/zveno.log";
const ZVENO_LOG_MAX = 2 * 1024 * 1024; // 2 МБ — потом обнуляем

function zlog(msg: string) {
    // Исправлено: заменили фигурные скобки { } на квадратные [ ]
    const line = `[${new Date().toISOString()}] ${msg}\n`;
    try {
        try {
            const st = Deno.statSync(ZVENO_LOG);
            if (st.size > ZVENO_LOG_MAX) Deno.writeTextFileSync(ZVENO_LOG, "");
        } catch (_e) { /* файла ещё нет — ок */ }
        Deno.writeTextFileSync(ZVENO_LOG, line, { append: true });
    } catch (_e) { /* нет прав на запись — молча пропускаем */ }
}

const BLOCKLIST_PATH = Deno.env.get("SHATAB_BLOCKLIST") || "/root/shtab_blocklist.json";
const BLOCK_TTL_CAPTCHA = 7 * 24 * 60 * 60 * 1000;
const BLOCK_TTL_RATE = 60 * 60 * 1000;
type BlockEntry = { reason: string; added: string; until: number };
let blocklistCache: Record<string, BlockEntry> | null = null;

function loadBlocklist(): Record<string, BlockEntry> {
    try {
        const txt = Deno.readTextFileSync(BLOCKLIST_PATH);
        const data = JSON.parse(txt);
        if (data && typeof data === "object") return data;
    } catch (_e) {}
    return {};
}
function saveBlocklist(bl: Record<string, BlockEntry>) {
    try {
        const now = Date.now();
        const clean: Record<string, BlockEntry> = {};
        const entries = Object.entries(bl).filter(([_h, e]) => e && e.until > now).slice(-500);
        for (const [h, e] of entries) clean[h] = e;
        Deno.writeTextFileSync(BLOCKLIST_PATH, JSON.stringify(clean, null, 2));
        blocklistCache = clean;
    } catch (e: any) { zlog(`[BLOCKLIST] save error: ${e?.message || e}`); }
}
function getBlocklist(): Record<string, BlockEntry> {
    if (!blocklistCache) blocklistCache = loadBlocklist();
    const now = Date.now();
    let changed = false;
    for (const h of Object.keys(blocklistCache)) {
        if (blocklistCache[h].until <= now) { delete blocklistCache[h]; changed = true; }
    }
    if (changed) saveBlocklist(blocklistCache);
    return blocklistCache;
}
function isHostBlocked(host: string): BlockEntry | null {
    const bl = getBlocklist();
    const h = host.toLowerCase();
    if (bl[h]) return bl[h];
    const parts = h.split(".");
    for (let i = 1; i < parts.length - 1; i++) {
        const parent = parts.slice(i).join(".");
        if (bl[parent]) return bl[parent];
    }
    return null;
}
function addHostBlock(host: string, reason: string, ttlMs: number = BLOCK_TTL_CAPTCHA) {
    const bl = getBlocklist();
    const h = host.toLowerCase();
    bl[h] = { reason, added: new Date().toISOString(), until: Date.now() + ttlMs };
    saveBlocklist(bl);
    zlog(`[BLOCKLIST] added ${h}: ${reason}`);
}
function detectBlock(status: number, bodyText: string | null, _headers: Record<string, string>): { reason: string, ttlMs: number } | null {
    const body = (bodyText || "").toLowerCase();
    const strongMarkers = [
        "select all squares", "unfortunately, bots", "verify you are human",
        "just a moment", "checking your browser", "challenge-form",
        "anomaly-modal", "are you a robot", "please complete the following challenge"
    ];
    for (const m of strongMarkers) {
        if (body.includes(m)) return { reason: `captcha/challenge: ${m} (status ${status})`, ttlMs: BLOCK_TTL_CAPTCHA };
    }
    if (status === 202) return { reason: "http 202 challenge", ttlMs: BLOCK_TTL_CAPTCHA };
    if (status === 429) return { reason: "http 429 rate limit", ttlMs: BLOCK_TTL_RATE };
    if (status === 403 && (body.includes("access denied") || body.includes("blocked") || body.includes("cloudflare"))) {
        return { reason: "http 403 blocked", ttlMs: BLOCK_TTL_CAPTCHA };
    }
    return null;
}

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Shtab-Token, X-Gitradar-Token",
};

const FETCH_TIMEOUT = 300000;
const SEARCH_TIMEOUT = 15000;

function json(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
}
// =========================================
// ЗАЩИТА ПУТЕЙ
// =========================================
/* 🔑 ЗАЩИТА КЛЮЧА (приказ Босса): не даём записать в репозиторий токен.
   Ловим классические токены GitHub (ghp_…, github_pat_…) и значения
   секретов из окружения сервера — чтобы ключ не уехал в открытый код. */
function looksLikeSecret(text: unknown): boolean {
    if (typeof text !== "string" || !text) return false;
    if (/gh[pousr]_[A-Za-z0-9]{20,}/.test(text)) return true;
    if (/github_pat_[A-Za-z0-9_]{20,}/.test(text)) return true;
    for (const v of [GITHUB_TOKEN, GITRADAR_TOKEN, SHATAB_SECRET]) {
        if (v && String(v).length >= 12 && text.includes(String(v))) return true;
    }
    return false;
}

function isWriteAllowed(path: unknown, isProtected: boolean = false): boolean {
    if (typeof path !== "string") return false;
    const clean = path.trim().replace(/^\/+/, "");
    if (!clean || clean.includes("..")) return false;

    const lower = clean.toLowerCase();
    if (isProtected) {
        // В Штабе запрещаем только backup (main.ts теперь разрешен)
        if (lower.startsWith("backup")) return false;
    }
    // 🔑 ЗАЩИТА КЛЮЧА: служебные файлы без расширения (.gitignore) разрешены —
    // именно они не дают токену и папке _chunks/ попасть в репозиторий.
    if (WRITE_ALLOWED_NAMES.some((n) => lower === n || lower.endsWith("/" + n))) return true;
    return WRITE_ALLOWED_EXT.some((ext) => lower.endsWith(ext));
}

function isReadAllowed(path: unknown): boolean {
    if (typeof path !== "string") return false;
    const clean = path.trim().replace(/^\/+/, "");
    if (!clean || clean.includes("..")) return false;
    if (clean.toLowerCase().startsWith("backup")) return false;
    return true;
}

function checkSecret(request: Request): boolean {
    if (!SHATAB_SECRET) return true;
    const given = request.headers.get("X-Shtab-Token") || "";
    return given === SHATAB_SECRET;
}

async function gitAPI(path: string, method = "GET", bodyData: any = null, repoName: string = REPO_NAME) {
    const url = `https://api.github.com/repos/${REPO_OWNER}/${repoName}/${path}`;
    const options: any = {
        method,
        signal: AbortSignal.timeout(30000),
        headers: {
            "Authorization": `token ${GITHUB_TOKEN}`,
            "Accept": "application/vnd.github.v3+json",
            "User-Agent": "DenoDeploy",
        },
    };
    if (bodyData) options.body = JSON.stringify(bodyData);
    const res = await fetch(url, options);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
    return res.json();
}
async function getFileContent(path: string, repoName: string = REPO_NAME) {
    const data = await gitAPI(`contents/${path}`, "GET", null, repoName);
    if (!data) return null;
    /* БЫЛ БАГ: файлы >1 МБ GitHub отдаёт с content:"" и encoding:"none".
       Проверка `!data.content` возвращала null → в чат шло ложное «файл не найден».
       Теперь: обычный файл — из content, большой — из блоба по sha (до 100 МБ). */
    if (data.content && data.encoding !== "none") {
        const binStr = atob(String(data.content).replace(/\n/g, ""));
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        return new TextDecoder("utf-8").decode(bytes);
    }
    if (data.sha) {
        const blob = await gitAPI(`git/blobs/${data.sha}`, "GET", null, repoName);
        if (blob && blob.content) {
            const binStr = atob(String(blob.content).replace(/\n/g, ""));
            const bytes = new Uint8Array(binStr.length);
            for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
            return new TextDecoder("utf-8").decode(bytes);
        }
    }
    return null;
}

/* 🌳 СТРУКТУРА РЕПОЗИТОРИЯ (приказ Босса): рекурсивное дерево всех файлов и папок.
   Нужно для get_repo_tree, find_file и search_in_repo — чтобы видеть проект целиком. */
async function getRepoTree(repoName: string = REPO_NAME) {
    const data = await gitAPI("git/trees/main?recursive=1", "GET", null, repoName);
    if (!data || !Array.isArray(data.tree)) return null;
    return data.tree;
}

function b64EncodeUnicode(str: string): string {
    const bytes = new TextEncoder().encode(str);
    let binStr = "";
    for (let i = 0; i < bytes.length; i++) binStr += String.fromCharCode(bytes[i]);
    return btoa(binStr);
}

/* 🔓 ОБРАТНАЯ К b64EncodeUnicode: base64 → UTF-8 строка.
   БЫЛ БАГ: чтение файлов шло через голый atob() → кириллица превращалась
   в кракозябры. */
function b64DecodeUnicode(b64: string): string {
    const binStr = atob(String(b64).replace(/\n/g, ""));
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
}

async function updateFileInRepo(path: string, content: string, repoName: string = REPO_NAME) {
    const existing = await gitAPI(`contents/${path}`, "GET", null, repoName);
    const payload: any = {
        message: `Auto-update: ${path}`,
        content: b64EncodeUnicode(content),
        branch: "main",
    };
    if (existing && existing.sha) payload.sha = existing.sha;
    const res = await gitAPI(`contents/${path}`, "PUT", payload, repoName);
    if (!res || !res.commit) throw new Error("GitHub не вернул commit");
    return true;
}

async function searchInternet(query: string) {
    const parts: string[] = [];
    const ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

    const strip = (s: string) => s
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#x27;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => { try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ""; } })
        .replace(/&#(\d+);/g, (_m, dec) => { try { return String.fromCodePoint(parseInt(dec, 10)); } catch { return ""; } })
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const decodeBingUrl = (href: string): string => {
        try {
            // HTML-энтити: &amp; -> &, иначе параметр u не находится
            let cleanHref = String(href || "").replace(/&amp;/g, "&").trim();
            let uParam: string | null = null;
            // Попытка 1: через URL
            try {
                const u = new URL(cleanHref, "https://www.bing.com");
                uParam = u.searchParams.get("u");
            } catch (_) {}
            // Попытка 2: регуляркой, если URL не разобрал
            if (!uParam) {
                const m = cleanHref.match(/[?&]u=([^&]+)/);
                if (m) uParam = decodeURIComponent(m[1]);
            }
            if (uParam && uParam.startsWith("a1")) {
                const b64 = uParam.slice(2);
                const normalized = b64.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
                const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
                const binStr = atob(padded);
                const bytes = new Uint8Array(binStr.length);
                for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
                const decoded = new TextDecoder("utf-8").decode(bytes);
                if (/^https?:\/\//i.test(decoded)) return decoded;
            }
            return cleanHref;
        } catch (_) { return String(href || ""); }
    };

    // 1) Bing (основной)
    try {
        const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=ru`;
        const res = await fetch(bingUrl, {
            signal: AbortSignal.timeout(15000),
            headers: { "User-Agent": ua, "Accept-Language": "ru,en;q=0.8" }
        });
        if (res.ok) {
            const html = await res.text();
            const results: { title: string, url: string, snippet: string }[] = [];
            const chunks = html.split(/<li[^>]*class="[^"]*\bb_algo\b/);
            for (let i = 1; i < chunks.length && results.length < 8; i++) {
                const block = chunks[i].slice(0, 5000);
                const titleM = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
                if (!titleM) continue;
                const title = strip(titleM[2]);
                const url = decodeBingUrl(titleM[1]);
                if (!title || !url || !/^https?:\/\//i.test(url)) continue;
                let snippet = "";
                const snipM = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
                if (snipM) snippet = strip(snipM[1]).slice(0, 300);
                if (/bing\.com\/ck\/a/i.test(url)) continue;
                results.push({ title, url, snippet });
            }
            if (results.length > 0) {
                parts.push(`Результаты поиска по запросу "${query}":`);
                results.forEach((r, i) => {
                    parts.push(`${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`);
                });
            }
        }
    } catch (_e) {}

    // 2) Fallback: Википедия (со ссылками через pageid)
    if (parts.length === 0) {
        try {
            const wikiUrl = `https://ru.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&utf8=1&srlimit=5`;
            const wikiRes = await fetch(wikiUrl, { signal: AbortSignal.timeout(SEARCH_TIMEOUT) });
            const wikiData = await wikiRes.json();
            if (wikiData.query?.search?.length) {
                parts.push(`Результаты поиска в Википедии по запросу "${query}":`);
                wikiData.query.search.forEach((item: any) => {
                    const cleanSnippet = item.snippet.replace(/<[^>]+>/g, "");
                    const link = `https://ru.wikipedia.org/?curid=${item.pageid}`;
                    parts.push(`- **${item.title}** (${link})\n  ${cleanSnippet}`);
                });
            }
        } catch (_e) {}
    }

    // 3) Последний fallback: DDG Instant Answer
    if (parts.length === 0) {
        try {
            const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
            const ddgRes = await fetch(ddgUrl, { signal: AbortSignal.timeout(SEARCH_TIMEOUT) });
            const ddgData = await ddgRes.json();
            if (ddgData.AbstractText) parts.push(`**${ddgData.Heading || query}**: ${ddgData.AbstractText}`);
        } catch (_e) {}
    }

    return parts.join("\n").trim() || "По вашему запросу ничего не найдено.";
}
function weatherEmoji(desc: string): string {
    /* БЫЛ БАГ: проверки шли латинской абракадаброй ("rpoza", "cher", "yasno"),
       а wttr.in с lang_ru отдаёт описание ПО-РУССКИ («Дождь», «Снег», «Ясно»).
       Ничего не совпадало — всегда возвращался 🌤️. Теперь ловим и русский, и английский. */
    const d = (desc || "").toLowerCase();
    if (d.includes("гроза") || d.includes("thunder") || d.includes("storm")) return "⛈️";
    if (d.includes("снег") || d.includes("snow") || d.includes("метел") || d.includes("пург") || d.includes("blizzard")) return "❄️";
    if (d.includes("морос") || d.includes("drizzle")) return "🌦️";
    if (d.includes("дожд") || d.includes("rain")) return "🌧️";
    if (d.includes("туман") || d.includes("мгла") || d.includes("mist") || d.includes("fog") || d.includes("haze")) return "🌫️";
    if (d.includes("переменн") || d.includes("partly")) return "🌤️";
    if (d.includes("пасмур") || d.includes("облач") || d.includes("overcast") || d.includes("cloud")) return "☁️";
    if (d.includes("ясно") || d.includes("солнеч") || d.includes("sunny") || d.includes("clear")) return "☀️";
    return "🌤️";
}

async function getWeather(city: string) {
    const url = `https://wttr.in/${encodeURIComponent(city)}?format=j1&lang=ru`;
    const res = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        headers: { "User-Agent": "curl/7" },
    });
    if (!res.ok) throw new Error(`wttr.in вернул ${res.status}`);
    const data = await res.json();

    const curr = data.current_condition?.[0];
    if (!curr) throw new Error("wttr.in не отдал текущую погоду");

    const area = data.nearest_area?.[0];
    const placeName = area?.areaName?.[0]?.value || city;
    const country = area?.country?.[0]?.value || "";

    const temp = curr.temp_C;
    const feels = curr.FeelsLikeC;
    const desc = curr.lang_ru?.[0]?.value || curr.weatherDesc?.[0]?.value || "Без описания";
    const hum = curr.humidity;
    const wind = curr.windspeedKmh;
    const windDir = curr.winddir16Point;
    const press = curr.pressure;
    const visib = curr.visibility;
    const precip = curr.precipMM;
    const cloud = curr.cloudcover;

    const emoji = weatherEmoji(desc);

    let out = `${emoji} **Погода — ${placeName}${country ? ", " + country : ""}**\n\n`;
    out += `🌡 Температура: **${temp}°C** (ощущается как ${feels}°C)\n`;
    out += `☁️ Состояние: ${desc}\n`;
    out += `💨 Ветер: ${wind} км/ч, ${windDir}\n`;
    out += `💧 Влажность: ${hum}%\n`;
    out += `📊 Давление: ${press} гПа\n`;
    out += `👁 Видимость: ${visib} км\n`;
    out += `☁️ Облачность: ${cloud}%\n`;
    if (parseFloat(precip) > 0) out += `🌧 Осадки: ${precip} мм\n`;

    const cardData: any = {
        city: placeName, country: country, temp: Number(temp), feels: Number(feels), desc: desc, emoji: emoji,
        wind: Number(wind), dir: windDir, hum: Number(hum), press: Number(press), visib: Number(visib),
        cloud: Number(cloud), precip: Number(precip) || 0, daily: [] as any[]
    };
    
    const days = data.weather;
    if (Array.isArray(days) && days.length) {
        out += `\n📅 **Прогноз:**\n`;
        const labels = ["Сегодня", "Завтра", "Послезавтра"];
        days.slice(0, 3).forEach((d: any, i: number) => {
            const midhour = d.hourly?.[4] || d.hourly?.[0] || {};
            const ddesc = midhour.lang_ru?.[0]?.value || midhour.weatherDesc?.[0]?.value || "";
            out += `${weatherEmoji(ddesc)} ${labels[i] || `День ${i + 1}`}: ${d.mintempC}...${d.maxtempC}°C, ${ddesc}\n`;
            cardData.daily.push({ label: labels[i] || `День ${i + 1}`, emoji: weatherEmoji(ddesc), min: Number(d.mintempC), max: Number(d.maxtempC), desc: ddesc });
        });
    }

    const cardBlock = `[[WEATHER_CARD]]${JSON.stringify(cardData)}[[/WEATHER_CARD]]`;
    return cardBlock + "\n\n" + out.trim();
}

async function handleBackup(body: any) {
    const ref = await gitAPI("git/refs/heads/main");
    if (!ref) throw new Error("Ветка main не найдена");
    const commit = await gitAPI(`git/commits/${ref.object.sha}`);
    if (!commit) throw new Error("Коммит ветки main не найден");

    let sourceFiles: { name: string, sha: string }[] = [];

    if (body.isBackup) {
        const rootContents = await gitAPI("contents/");
        if (Array.isArray(rootContents)) {
            // ПРИКАЗ БОССА: эталон сохраняет ВСЕ файлы корня, без исключений.
            sourceFiles = rootContents.filter((item: any) => item.type === 'file').map((item: any) => ({ name: item.name, sha: item.sha }));
        }
    } else {
        try {
            const backupContents = await gitAPI("contents/backup");
            if (Array.isArray(backupContents)) {
                sourceFiles = backupContents.filter((item: any) => item.type === 'file').map((item: any) => ({ name: item.name, sha: item.sha }));
            }
        } catch (e) {}
    }
    // ПРИКАЗ БОССА: откат возвращает ВСЕ файлы эталона, включая main.ts и index.html.
    if (sourceFiles.length === 0) return json({ success: false, error: body.isBackup ? "Нет файлов в корне" : "Папка backup пуста" }, 400);

    const tree: any[] = [];
    for (const file of sourceFiles) {
        const targetPath = body.isBackup ? `backup/${file.name}` : file.name;
        tree.push({ path: targetPath, mode: "100644", type: "blob", sha: file.sha });
    }

    const newTree = await gitAPI("git/trees", "POST", { base_tree: commit.tree.sha, tree });
    const newCommit = await gitAPI("git/commits", "POST", {
        message: body.isBackup ? "Auto-backup" : "Rollback",
        tree: newTree.sha,
        parents: [ref.object.sha]
    });
    await gitAPI(`git/refs/heads/main`, "PATCH", { sha: newCommit.sha, force: true });

    return json({ success: true, message: body.isBackup ? `✅ Эталон сохранен (${tree.length} файлов)!` : `🔄 Штаб откачен (${tree.length} файлов)!` });
}

function stripCodeNoise(src: string): string {
    /* БЫЛ БАГ: regex-литералы не вырезались, поэтому `/{/g` считался за
       открывающую скобку → ложные «сломанные файлы» в проверке скобок.
       Теперь regex-литерал (/.../flags) вырезается по эвристике: он начинается
       там, где перед «/» стоит оператор/разделитель, а не значение. */
    let out = "";
    let i = 0;
    const n = src.length;
    let prevSig = "";
    while (i < n) {
        const c = src[i];
        const next = src[i + 1];
        if (c === "/" && next === "/") { while (i < n && src[i] !== "\n") i++; continue; }
        if (c === "/" && next === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
        if (c === "/" && (prevSig === "" || "=(,:[!&|?{};+-*%<>~^".includes(prevSig))) {
            i++;
            let inClass = false;
            while (i < n) {
                const rc = src[i];
                if (rc === "\\") { i += 2; continue; }
                if (rc === "[") { inClass = true; i++; continue; }
                if (rc === "]") { inClass = false; i++; continue; }
                if (rc === "/" && !inClass) { i++; break; }
                if (rc === "\n") break;
                i++;
            }
            while (i < n && /[a-z]/i.test(src[i])) i++;
            prevSig = "/";
            continue;
        }
        if (c === "'" || c === '"' || c === "`") {
            const quote = c; i++;
            while (i < n) {
                if (src[i] === "\\") { i += 2; continue; }
                if (src[i] === quote) { i++; break; }
                i++;
            }
            prevSig = quote;
            continue;
        }
        out += c;
        if (!/\s/.test(c)) prevSig = c;
        i++;
    }
    return out;
}

async function scanRepoFiles() {
    const rootContents = await gitAPI("contents/");
    if (!Array.isArray(rootContents)) throw new Error("Не удалось получить список файлов");

    const allowedExt = [".js", ".html", ".css"];
    const files = rootContents.filter((f: any) => f.type === "file" && allowedExt.some((ext) => f.name.endsWith(ext)));

    const issues: any[] = [];
    for (const file of files) {
        try {
            const content = await getFileContent(file.name);
            if (content === null) continue;
            const clean = stripCodeNoise(content);
            const opens = (clean.match(/{/g) || []).length;
            const closes = (clean.match(/}/g) || []).length;
            if (opens !== closes) {
                const diff = opens - closes;
                issues.push({
                    path: file.name, opens, closes, diff, content,
                    description: `Скобки: { = ${opens}, } = ${closes} (не хватает ${diff})`,
                });
                            }
        } catch (e) {}
    }
    return json({ success: true, scanned: files.length, issues });
 }

// =========================================
// 🎮 ИГРА «ВЗЛОМ» — СИМУЛЯЦИЯ С СОПРОТИВЛЕНИЕМ СИСТЕМЫ
// =========================================
/* ❗ ТОЛЬКО СИМУЛЯЦИЯ. Никаких Deno.Command, реальных сканов и подключений.
   ИИ-Хакер «взламывает» выдуманный сервер, а система активно сопротивляется:
   honeypot-порты, таймауты, рост ALERT LEVEL, блокировка при 100%. */

interface GameState {
    targetIP: string;
    openPorts: number[];
    honeypotPort: number;
    sshPassword: string;
    flagPath: string;
    alertLevel: number;
    isBlocked: boolean;
    blockedUntil: number;
    discoveredPorts: boolean;
    foundPassword: boolean;
    connected: boolean;
    foundFlag: boolean;
}

let gameState: GameState | null = null;

function randInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomPassword(): string {
    const words = ["hunter2", "admin", "root", "letmein", "qwerty", "shadow", "matrix", "neo", "trinity", "morpheus", "cyber", "glitch"];
    return words[randInt(0, words.length - 1)] + randInt(10, 99);
}

/* Генерирует новую цель со случайными данными. */
function newGameState(): GameState {
    const allPorts = [21, 22, 23, 25, 53, 80, 110, 143, 443, 445, 3306, 3389, 5432, 8080];
    const shuffled = allPorts.slice().sort(() => Math.random() - 0.5);
    let openPorts = shuffled.slice(0, randInt(4, 6)).sort((a, b) => a - b);
    // SSH (22) — всегда открыт: это единственная точка входа, иначе цель непроходима.
    if (!openPorts.includes(22)) openPorts = [22, ...openPorts].sort((a, b) => a - b);
    const honeypotPort = [1337, 4444, 9999, 31337][randInt(0, 3)];
    return {
        targetIP: `192.168.${randInt(0, 3)}.${randInt(2, 254)}`,
        openPorts,
        honeypotPort,
        sshPassword: randomPassword(),
        flagPath: `/root/flags/flag_${randInt(1000, 9999)}.txt`,
        alertLevel: 0,
        isBlocked: false,
        blockedUntil: 0,
        discoveredPorts: false,
        foundPassword: false,
        connected: false,
        foundFlag: false
    };
}

/* Главный движок игры: принимает команду ИИ-Хакера, возвращает ответ «сервера».
   Система сопротивляется: honeypot, таймауты, рост тревоги, блокировка. */
function executeHackCommand(command: string): string {
    if (!gameState) gameState = newGameState();
    const gs = gameState;
    const cmd = String(command || "").trim();
    const lower = cmd.toLowerCase();

    // 🚫 БЛОКИРОВКА ПОСЛЕ LOCKDOWN (10 секунд)
    if (gs.isBlocked) {
        const left = Math.ceil((gs.blockedUntil - Date.now()) / 1000);
        if (left > 0) {
            return `SYSTEM LOCKDOWN — соединение заблокировано. Повторите попытку через ${left} сек.`;
        }
        gs.isBlocked = false;
    }

    // Повышение тревоги на 20%. При 100% — блокировка и сброс с новыми данными.
    const raiseAlert = (): string => {
        gs.alertLevel = Math.min(100, gs.alertLevel + 20);
        if (gs.alertLevel >= 100) {
            gs.isBlocked = true;
            gs.blockedUntil = Date.now() + 10000;
            const oldIP = gs.targetIP;
            gameState = newGameState();
            return `\n[!] ALERT LEVEL: 100% — SYSTEM LOCKDOWN\n[!] Соединение с ${oldIP} разорвано. Трассировка активна.\n[!] Блокировка на 10 секунд. Данные цели перегенерированы — начни заново.`;
        }
        return `\n[!] ALERT LEVEL: ${gs.alertLevel}%`;
    };

    // --- РАЗВЕДКА (nmap) ---
    if (lower.includes("nmap")) {
        gs.discoveredPorts = true;
        let ports = gs.openPorts.slice();
        let honeypot = "";
        if (Math.random() < 0.3) {
            ports = ports.concat([gs.honeypotPort]).sort((a, b) => a - b);
            honeypot = `\n[?] Порт ${gs.honeypotPort} отвечает нестандартно — возможно, honeypot (ложный порт).`;
        }
        const svcMap: Record<number, string> = { 21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "domain", 80: "http", 110: "pop3", 143: "imap", 443: "https", 445: "microsoft-ds", 3306: "mysql", 3389: "ms-wbt-server", 5432: "postgresql", 8080: "http-proxy" };
        const svc = (p: number) => svcMap[p] || "unknown";
        return `Starting Nmap scan on ${gs.targetIP}...\n` +
            ports.map(p => `${p}/tcp   open   ${svc(p)}`).join("\n") +
            honeypot +
            `\nNmap done: 1 host up.`;
    }

    // --- БРУТФОРС (hydra) ---
    if (lower.includes("hydra")) {
        if (!gs.discoveredPorts) {
            return `[!] Сначала проведи разведку (nmap) — неизвестно, какие порты открыты.` + raiseAlert();
        }
        // Явное совпадение с паролем — мгновенный успех.
        if (lower.includes(gs.sshPassword.toLowerCase())) {
            gs.foundPassword = true;
            return `[22][ssh] host: ${gs.targetIP}   login: root   password: ${gs.sshPassword}\n[STATUS] Пароль найден! Подключись: ssh root@${gs.targetIP}`;
        }
        // Сопротивление системы: 25% — таймаут.
        if (Math.random() < 0.25) {
            return `[hydra] Connection timed out — сервер сбросил попытку. Повторите.` + raiseAlert();
        }
        // Словарь: 55% — пароль подобран (иначе цель непроходима).
        if (Math.random() < 0.55) {
            gs.foundPassword = true;
            return `[22][ssh] host: ${gs.targetIP}   login: root   password: ${gs.sshPassword}\n[STATUS] Пароль найден! Подключись: ssh root@${gs.targetIP}`;
        }
        return `[hydra] 1 of 1 target completed, 0 valid passwords found.` + raiseAlert();
    }

    // --- ПОДКЛЮЧЕНИЕ (ssh) ---
    if (lower.includes("ssh")) {
        if (!gs.foundPassword) {
            return `Permission denied (publickey,password).` + raiseAlert();
        }
        gs.connected = true;
        return `Welcome to Ubuntu (simulated).\nroot@${gs.targetIP}:~# соединение установлено.`;
    }

    // --- ПОИСК ФАЙЛА (find) ---
    if (lower.includes("find")) {
        if (!gs.connected) {
            return `[!] Нет активного SSH-соединения. Сначала подключись (ssh).` + raiseAlert();
        }
        return `Найден файл: ${gs.flagPath}`;
    }

    // --- ЧТЕНИЕ ФЛАГА (cat) ---
    if (lower.includes("cat")) {
        if (!gs.connected) {
            return `[!] Нет активного SSH-соединения.` + raiseAlert();
        }
        if (lower.includes(gs.flagPath.toLowerCase()) || lower.includes("flag")) {
            gs.foundFlag = true;
            return `FLAG{sim_${randInt(100000, 999999)}_access_granted}\n[✓] ЦЕЛЬ ВЗЛОМАНА. Миссия выполнена.`;
        }
        return `cat: ${cmd.split(" ").pop()}: No such file or directory` + raiseAlert();
    }

    // --- РУЧНОЙ ВВОД ПАРОЛЯ БЕЗ ИНСТРУМЕНТОВ ---
    return `WARNING: Manual input detected. Trace initiated.\n[!] Используй инструменты (nmap/hydra/ssh/find/cat), а не угадывай вручную.` + raiseAlert();
}

// =========================================
// ОПИСАНИЕ ИНСТРУМЕНТОВ (TOOL CALLING)
// =========================================
const TOOLS = [
    {
        type: "function",
        function: {
            name: "read_file",
            description: "Читает содержимое файла из репозитория GitHub. Для больших файлов используй start_line и end_line, чтобы читать по частям.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Путь к файлу (например style.css или lib/main.dart)" },
                    repo: { type: "string", description: "Имя репозитория: digital-agency (по умолчанию), window_calc или любой другой" },
                    start_line: { type: "number", description: "С какой строки читать (необязательно). Строки нумеруются, как в cat -n." },
                    end_line: { type: "number", description: "По какую строку читать (необязательно)." }
                },
                required: ["path", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "search_in_file",
            description: "Ищет строку в файле и возвращает НОМЕРА СТРОК с совпадениями (без вывода всего текста). Сначала найди нужные строки этим инструментом, потом читай их через read_file с start_line и end_line.",
            parameters: {
                type: "object",
                properties: {
                    file_path: { type: "string", description: "Путь к файлу" },
                    search_string: { type: "string", description: "Строка для поиска" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["file_path", "search_string", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "write_file",
            description: "Записывает новый код в файл на GitHub. Создает файл, если его нет.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Путь к файлу" },
                    content: { type: "string", description: "ПОЛНЫЙ новый код файла" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["path", "content", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "search_web",
            description: "Ищет информацию в интернете (Bing + Википедия). Возвращает список: заголовок, ссылка, сниппет. Для чтения найденной страницы используй fetch_url.",
            parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }
        }
    },
      {
        type: "function",
        function: {
            name: "get_weather",
            description: "Узнает текущую погоду в указанном городе через wttr.in.",
            parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] }
        }
    },
    {
        type: "function",
        function: {
            name: "replace_in_file",
            description: "Точечная замена кода в файле. Используй для правок в больших файлах, чтобы не сломать их.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string" },
                    search: { type: "string" },
                    replace: { type: "string" },
                    repo: { type: "string", description: "Имя репозитория" }
                },
                required: ["path", "search", "replace", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "search_image",
            description: "Ищет картинку в интернете по текстовому запросу. Возвращает тег [IMAGE_URL].",
            parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }
        }
    },
    {
        type: "function",
        function: {
            name: "create_github_repo",
            description: "Создает новый пустой репозиторий на GitHub. Используй только по прямому приказу Босса.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Имя репозитория латиницей (например, my_new_app)" },
                    description: { type: "string", description: "Краткое описание проекта" },
                    is_private: { type: "boolean", description: "Сделать репозиторий приватным? (по умолчанию false)" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "list_github_repos",
            description: "Возвращает список ВСЕХ репозиториев пользователя на GitHub (имена и описания). НЕ ПУТАЙ с list_repo_files — тот отдаёт файлы ВНУТРИ одного репозитория. Просят «список репозиториев» — вызывай ЭТОТ инструмент.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_github_repo",
            description: "Удаляет репозиторий с GitHub. ЗАПРЕЩЕНО удалять digital-agency (Штаб) и window_calc.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string", description: "Имя репозитория для удаления" }
                },
                required: ["name"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "list_repo_files",
            description: "Возвращает список файлов в корне репозитория.",
            parameters: {
                type: "object",
                properties: { repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" } }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "delete_file",
            description: "Удаляет один файл из репозитория. ЗАПРЕЩЕНО удалять main.ts и папку backup.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Имя файла для удаления (например test1.js)" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["path", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "enable_github_pages",
            description: "Включает GitHub Pages для указанного репозитория, чтобы сайт стал доступен в интернете.",
            parameters: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "Имя репозитория (например, nexus_chat)" }
                },
                required: ["repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_workflow_status",
            description: "Возвращает статус последнего прогона GitHub Actions (queued, in_progress, success, failure).",
            parameters: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                }
            }
        }
    },
    {
        type: "function",
        function: {
            name: "search_in_repo",
            description: "Ищет строку по ВСЕМ файлам репозитория сразу. Возвращает путь, номер строки и её содержимое. Можно ограничить папкой через path.",
            parameters: {
                type: "object",
                properties: {
                    search_string: { type: "string", description: "Строка для поиска" },
                    path: { type: "string", description: "Папка для поиска (необязательно)" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["search_string", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "find_file",
            description: "Ищет файлы по маске имени (например *.ts, chat*, main.*) по всей структуре папок. Возвращает список путей.",
            parameters: {
                type: "object",
                properties: {
                    mask: { type: "string", description: "Маска имени файла (например *.ts)" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["mask", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_file_info",
            description: "Возвращает размер файла (в байтах), количество строк и дату последнего коммита. Сначала узнай размер — потом решай, читать целиком или по частям.",
            parameters: {
                type: "object",
                properties: {
                    file_path: { type: "string", description: "Путь к файлу" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["file_path", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_repo_tree",
            description: "Возвращает структуру папок и файлов репозитория в виде дерева (только имена, без содержимого).",
            parameters: {
                type: "object",
                properties: {
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "extract_function",
            description: "Извлекает и возвращает только код указанной функции (от сигнатуры до закрывающей скобки).",
            parameters: {
                type: "object",
                properties: {
                    file_path: { type: "string", description: "Путь к файлу" },
                    function_name: { type: "string", description: "Имя функции" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["file_path", "function_name", "repo"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "execute_hack_command",
            description: "🎮 ИГРА «ВЗЛОМ» (симуляция). Выполняет хакерскую команду против выдуманного сервера. Система активно сопротивляется: honeypot-порты, таймауты, рост ALERT LEVEL. Алгоритм: nmap (разведка) → hydra (брутфорс пароля) → ssh (подключение) → find (поиск файла) → cat (чтение флага). Каждая неудачная команда повышает ALERT LEVEL на 20%. При 100% — SYSTEM LOCKDOWN на 10 сек и сброс с новыми данными.",
            parameters: {
                type: "object",
                properties: {
                    command: { type: "string", description: "Хакерская команда, например: nmap -sV 192.168.1.100, hydra -l root -P pass.txt ssh://..., ssh root@192.168.1.100, find / -name flag*, cat /root/flags/flag.txt" }
                },
                required: ["command"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "download_file_to_repo",
            description: "Скачивает файл по прямой ссылке из интернета и загружает его в указанный репозиторий GitHub.",
            parameters: {
                type: "object",
                properties: {
                    url: { type: "string", description: "Прямая ссылка на файл (например https://.../model.onnx)" },
                    path: { type: "string", description: "Путь, куда сохранить файл в репозитории (например models/encoder.onnx)" },
                    repo: { type: "string", description: "Имя репозитория (по умолчанию digital-agency)" }
                },
                required: ["url", "path"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "run_command",
            description: "Запускает РАЗРЕШЁННУЮ команду проверки кода и возвращает JSON {exit_code, stdout, stderr}. Белый список: flutter analyze, dart analyze, npm test, npm run build, pytest, git status, git log. Таймаут 120 сек, вывод обрезается до 4000 символов. Используй для РЕАЛЬНОЙ проверки после правок: прочитать файл обратно недостаточно.",
            parameters: {
                type: "object",
                properties: {
                    command: { type: "string", description: "Команда из белого списка, например: flutter analyze --no-fatal-infos --no-fatal-warnings" },
                    cwd: { type: "string", description: "Рабочая папка (необязательно), например /root/window_calc" }
                },
                required: ["command"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "fetch_url",
            description: "Открывает https-ссылку и возвращает статус, заголовки, размер, sha256 и тело (если текстовое, до 100000 символов). Для бинарных файлов тело не возвращается. Используй для проверки version.json, заголовков, доступности ссылок, чтения страниц. Только https. Приватные IP и localhost запрещены. Домены с капчей/блокировкой автоматически попадают в чёрный список (7 дней) и повторно не запрашиваются.",
            parameters: {
                type: "object",
                properties: {
                    url: { type: "string", description: "https-ссылка" },
                    method: { type: "string", enum: ["GET", "HEAD"], description: "GET или HEAD (по умолчанию GET)" },
                    max_bytes: { type: "number", description: "Максимум байт тела (по умолчанию 100000, максимум 2000000)" }
                },
                required: ["url"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "inspect_apk",
            description: "Скачивает APK по https-ссылке во временный файл на сервере, запускает aapt dump badging, возвращает versionName, versionCode, package, размер и sha256. Используй для проверки, какая версия реально внутри APK на сервере (например latest.apk). Только https. Если aapt отсутствует — вернёт явную ошибку.",
            parameters: {
                type: "object",
                properties: {
                    url: { type: "string", description: "https-ссылка на APK" }
                },
                required: ["url"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "get_blocklist",
            description: "Показывает чёрный список доменов, куда fetch_url больше не ходит (капча/блокировка). Возвращает host, причину, дату добавления и дату окончания блокировки.",
            parameters: { type: "object", properties: {} }
        }
    },
    {
        type: "function",
        function: {
            name: "unblock_host",
            description: "Снимает домен (и поддомены) с чёрного списка fetch_url. Используй, если домен попал туда по ошибке.",
            parameters: {
                type: "object",
                properties: {
                    host: { type: "string", description: "Домен, например vzsar.ru или www.vzsar.ru" }
                },
                required: ["host"]
            }
        }
    }
];

// =========================================
// ВЫПОЛНЕНИЕ ИНСТРУМЕНТОВ
// =========================================
async function executeTool(name: string, args: any): Promise<string> {
    try {
        // Определяем репозиторий (любой, который укажет ИИ)
        const targetRepo = (args.repo && typeof args.repo === "string" && args.repo.trim()) ? args.repo.trim() : REPO_NAME;
        // 🔒 Без учёта регистра: "Digital-Agency" и "digital-agency" — один и тот же репозиторий.
        const isProtected = targetRepo.toLowerCase() === REPO_NAME.toLowerCase();

        if (name === "download_file_to_repo") {
            const repo = targetRepo;
            try {
                // Скачиваем файл (таймаут 2 минуты — модели бывают крупные)
                const res = await fetch(args.url, { signal: AbortSignal.timeout(120000) });
                if (!res.ok) return `Ошибка скачивания: HTTP ${res.status}`;

                const arrayBuffer = await res.arrayBuffer();
                const uint8Array = new Uint8Array(arrayBuffer);
                const len = uint8Array.byteLength;

                // GitHub API принимает файлы только в Base64
                let binary = "";
                for (let i = 0; i < len; i++) {
                    binary += String.fromCharCode(uint8Array[i]);
                }
                const base64Content = btoa(binary);

                // Если файл уже есть — нужен его sha для перезаписи
                const existing = await gitAPI(`contents/${args.path}`, "GET", null, repo);

                const payload: any = {
                    message: `Upload ${args.path} via AI`,
                    content: base64Content,
                    branch: "main"
                };
                if (existing && existing.sha) payload.sha = existing.sha;

                const uploadRes = await gitAPI(`contents/${args.path}`, "PUT", payload, repo);
                if (!uploadRes || !uploadRes.commit) throw new Error("GitHub не вернул commit");

                return `Успех: файл ${args.path} (${(len / 1024 / 1024).toFixed(2)} МБ) скачан и загружен в репозиторий ${repo}.`;
            } catch (e: any) {
                return `Ошибка загрузки файла: ${e.message}`;
            }
        }

        if (name === "read_file") {
            if (!isReadAllowed(args.path)) return `Ошибка: чтение "${args.path}" запрещено.`;
            const content = await getFileContent(args.path, targetRepo);
            if (content === null) return `Ошибка: файл "${args.path}" не найден в репозитории "${targetRepo}". Если файл лежит в другом репозитории — укажи параметр repo (например "window_calc").`;
            /* 📖 ЧТЕНИЕ ПО ЧАСТЯМ (приказ Босса): большие файлы (chat.js, main.ts)
               не влезают в контекст целиком. Переданы start_line/end_line — отдаём
               ТОЛЬКО эти строки с номерами (как cat -n). Не переданы — первые 500
               строк и предупреждение, чтобы модель читала дальше по частям. */
            const allLines = content.split("\n");
            const hasRange = (typeof args.start_line === "number" && args.start_line > 0) ||
                             (typeof args.end_line === "number" && args.end_line > 0);
            if (hasRange) {
                const from = (typeof args.start_line === "number" && args.start_line > 0) ? Math.floor(args.start_line) : 1;
                const to = (typeof args.end_line === "number" && args.end_line > 0) ? Math.floor(args.end_line) : allLines.length;
                const start = Math.max(1, from);
                const end = Math.min(allLines.length, Math.max(start, to));
                const slice = allLines.slice(start - 1, end);
                const numbered = slice.map((ln, i) => `${start + i}\t${ln}`).join("\n");
                return `Файл "${args.path}" (${targetRepo}), строки ${start}-${end} из ${allLines.length}:\n${numbered}`;
            }
            if (allLines.length > 500) {
                return `Файл слишком большой (${allLines.length} строк). Используй start_line и end_line, чтобы читать дальше.\n\n` +
                    allLines.slice(0, 500).join("\n");
            }
            return content;
        }

        if (name === "search_in_file") {
            if (!isReadAllowed(args.file_path)) return `Ошибка: чтение "${args.file_path}" запрещено.`;
            const content = await getFileContent(args.file_path, targetRepo);
            if (content === null) return `Ошибка: файл "${args.file_path}" не найден в репозитории "${targetRepo}".`;
            const needle = String(args.search_string || "");
            if (!needle) return "Ошибка: пустая строка поиска.";
            const lines = content.split("\n");
            const hits: string[] = [];
            for (let i = 0; i < lines.length; i++) {
                if (lines[i].includes(needle)) hits.push(`${i + 1}\t${lines[i].trim().slice(0, 200)}`);
            }
            if (hits.length === 0) return `Совпадений не найдено: "${needle}" в "${args.file_path}".`;
            return `Найдено ${hits.length} совпадений "${needle}" в "${args.file_path}" (${targetRepo}):\n` + hits.slice(0, 100).join("\n");
        }

        if (name === "write_file") {
            if (isProtected && !isWriteAllowed(args.path, true)) {
                return `Ошибка: запись в "${args.path}" в Штабе запрещена (backup).`;
            }
            if (!isWriteAllowed(args.path, false)) {
                return `Ошибка: расширение файла "${args.path}" не разрешено.`;
            }
            if (!args.content || args.content.length < 10) return "Ошибка: пустой контент.";
            if (looksLikeSecret(args.content)) return "Ошибка: в файле найден секрет (токен) — запись отменена (защита ключа).";
            if (args.content.length > MAX_WRITE_SIZE) return `Ошибка: файл слишком большой (${args.content.length} > ${MAX_WRITE_SIZE}).`;
            await updateFileInRepo(args.path, args.content, targetRepo);
            return `Успех: файл "${args.path}" записан в ${targetRepo}.`;
        }
      if (name === "replace_in_file") {
    if (isProtected && args.path.startsWith("backup/")) {
        return "Ошибка: запись в папку backup запрещена.";
    }
    // 🔒 ЗАЩИТА ОТ УНИЧТОЖЕНИЯ ФАЙЛА (был баг): пустой search ломал файл —
    // includes("") всегда true, а split("").join(replace) вставлял текст между КАЖДЫМ символом.
    if (typeof args.search !== "string" || args.search.length === 0) {
        return "Ошибка: пустой фрагмент для поиска — правка отменена (защита от порчи файла).";
    }
    // 🔒 ТЕ ЖЕ ПРАВИЛА, ЧТО У write_file: разрешённое расширение и лимит размера.
    if (!isWriteAllowed(args.path, false)) {
        return `Ошибка: расширение файла "${args.path}" не разрешено.`;
    }
    if (typeof args.replace !== "string") return "Ошибка: поле replace должно быть строкой.";
    if (looksLikeSecret(args.replace)) return "Ошибка: в правке найден секрет (токен) — запись отменена (защита ключа).";
    const oldCode = await getFileContent(args.path, targetRepo);
    if (oldCode === null) return `Ошибка: файл "${args.path}" не найден в репозитории "${targetRepo}". Если файл лежит в другом репозитории — укажи параметр repo (например "window_calc").`;
    if (oldCode === "") return `Ошибка: файл "${args.path}" в "${targetRepo}" пустой — правка невозможна.`;
    if (!oldCode.includes(args.search)) return `Ошибка: фрагмент для поиска не найден.`;
    const newCode = oldCode.split(args.search).join(args.replace);
    if (newCode.length > MAX_WRITE_SIZE) return `Ошибка: результат слишком большой (${newCode.length} > ${MAX_WRITE_SIZE}).`;
    await updateFileInRepo(args.path, newCode, targetRepo);
    return `Успех: файл "${args.path}" обновлен в ${targetRepo}.`;
      }

    if (name === "search_web") return await searchInternet(args.query);
if (name === "get_weather") return await getWeather(args.city || "Саратов");

if (name === "search_image") {
    try {
        const url = `https://loremflickr.com/json/800/600/${encodeURIComponent(args.query)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.file) return `[IMAGE_URL]${data.file}[/IMAGE_URL]`;
        return `Ошибка: по запросу "${args.query}" ничего не найдено.`;
    } catch (e: any) { return `Ошибка поиска картинки: ${e.message}`; }
}

if (name === "create_github_repo") {
    try {
        const payload = {
            name: args.name,
            description: args.description || "Created by Shtab AI",
            private: args.is_private || false,
            auto_init: true
        };
        const res = await fetch("https://api.github.com/user/repos", {
            method: "POST",
            headers: {
                "Authorization": `token ${GITHUB_TOKEN}`,
                "Accept": "application/vnd.github.v3+json",
                "User-Agent": "DenoDeploy"
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || `Ошибка создания репозитория`);
        return `Успех: репозиторий "${args.name}" создан! Ссылка: ${data.html_url}`;
    } catch (e: any) { return `Ошибка создания репозитория: ${e.message}`; }
}
              if (name === "list_github_repos") {
            try {
                const res = await fetch("https://api.github.com/user/repos?per_page=100&sort=updated", {
                    headers: {
                        "Authorization": `token ${GITHUB_TOKEN}`,
                        "Accept": "application/vnd.github.v3+json",
                        "User-Agent": "DenoDeploy"
                    }
                });
                const repos = await res.json();
                if (!Array.isArray(repos)) return "Ошибка получения списка репозиториев.";
                if (repos.length === 0) return "У вас пока нет репозиториев.";
                return repos.map((r: any) => `- ${r.name} (${r.private ? "приватный" : "публичный"})`).join("\n");
            } catch (e: any) { return `Ошибка: ${e.message}`; }
        }

        if (name === "delete_github_repo") {
            const repo = String(args.name).trim();
            if (!repo) return `Ошибка: не указано имя репозитория.`;
            // 🔒 ЕДИНСТВЕННАЯ ЗАЩИТА (приказ Босса): Штаб и калькулятор окон.
            // Без учёта регистра: "Digital-Agency" не должен обойти защиту.
            const repoLower = repo.toLowerCase();
            if (repoLower === "digital-agency" || repoLower === "window_calc") {
                return `Ошибка: удаление "${repo}" запрещено (защищённый репозиторий).`;
            }
            try {
                const res = await fetch(`https://api.github.com/repos/${REPO_OWNER}/${repo}`, {
                    method: "DELETE",
                    headers: {
                        "Authorization": `token ${GITHUB_TOKEN}`,
                        "Accept": "application/vnd.github.v3+json",
                        "User-Agent": "DenoDeploy"
                    }
                });
                if (res.status === 204) return `Успех: репозиторий "${repo}" удален.`;
                const data = await res.json();
                throw new Error(data.message || `HTTP ${res.status}`);
            } catch (e: any) { return `Ошибка удаления: ${e.message}`; }
        }

        if (name === "list_repo_files") {
            try {
                const targetRepoList = args.repo || REPO_NAME;
                const res = await gitAPI("contents/", "GET", null, targetRepoList);
                if (!Array.isArray(res)) return "Не удалось получить список файлов.";
                return res.filter((f: any) => f.type === "file").map((f: any) => `- ${f.name}`).join("\n");
            } catch (e: any) { return `Ошибка: ${e.message}`; }
        }

        if (name === "delete_file") {
            const repo = (args.repo && typeof args.repo === "string" && args.repo.trim()) ? args.repo.trim() : REPO_NAME;
            // ЖЕЛЕЗНАЯ ЗАЩИТА: main.ts и backup удалять нельзя
            if (repo === REPO_NAME && (args.path === "main.ts" || args.path.startsWith("backup/"))) {
                return "Ошибка: удаление этого файла запрещено.";
            }
            try {
                const existing = await gitAPI(`contents/${args.path}`, "GET", null, repo);
                if (!existing || !existing.sha) return `Ошибка: файл "${args.path}" не найден.`;
                const res = await gitAPI(`contents/${args.path}`, "DELETE", {
                    message: `Delete ${args.path} by AI`,
                    sha: existing.sha,
                    branch: "main"
                }, repo);
                if (res && res.commit) return `Успех: файл "${args.path}" удален из ${repo}.`;
                throw new Error("GitHub не вернул commit.");
            } catch (e: any) { return `Ошибка удаления: ${e.message}`; }
        }
        if (name === "enable_github_pages") {
            const repo = args.repo || REPO_NAME;
            try {
                const res = await fetch(`https://api.github.com/repos/${REPO_OWNER}/${repo}/pages`, {
                    method: "POST",
                    headers: {
                        "Authorization": `token ${GITHUB_TOKEN}`,
                        "Accept": "application/vnd.github.v3+json",
                        "User-Agent": "DenoDeploy"
                    },
                    body: JSON.stringify({
                        source: { branch: "main", path: "/" }
                    })
                });
                const data = await res.json();
                // 409 означает, что Pages уже включен
                if (res.status === 201) return `Успех: GitHub Pages включен для ${repo}. Сайт скоро будет доступен.`;
                if (res.status === 409) return `GitHub Pages уже включен для ${repo}.`;
                throw new Error(data.message || `HTTP ${res.status}`);
            } catch (e: any) {
                return `Ошибка включения GitHub Pages: ${e.message}`;
            }
        }

        if (name === "get_repo_tree") {
            try {
                const tree = await getRepoTree(targetRepo);
                if (!tree) return `Ошибка: не удалось получить структуру репозитория "${targetRepo}".`;
                const items = tree
                    .filter((f: any) => f.type === "blob" || f.type === "tree")
                    .map((f: any) => (f.type === "tree" ? f.path + "/" : f.path));
                items.sort();
                return `Структура репозитория "${targetRepo}" (${items.length} объектов):\n` + items.join("\n");
            } catch (e: any) { return `Ошибка получения структуры: ${e.message}`; }
        }

        if (name === "find_file") {
            const mask = String(args.mask || args.pattern || "").trim();
            if (!mask) return "Ошибка: не указана маска (например *.ts).";
            try {
                const tree = await getRepoTree(targetRepo);
                if (!tree) return `Ошибка: не удалось получить структуру "${targetRepo}".`;
                // Превращаем маску (*.ts, chat*, main.*) в регулярку
                const rx = new RegExp("^" + mask.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
                const found = tree
                    .filter((f: any) => f.type === "blob")
                    .filter((f: any) => {
                        const base = f.path.split("/").pop() || "";
                        return rx.test(base) || rx.test(f.path);
                    })
                    .map((f: any) => f.path);
                if (found.length === 0) return `Файлы по маске "${mask}" не найдены.`;
                return `Найдено ${found.length} файлов по маске "${mask}":\n` + found.join("\n");
            } catch (e: any) { return `Ошибка поиска файлов: ${e.message}`; }
        }

        if (name === "get_file_info") {
            if (!isReadAllowed(args.file_path)) return `Ошибка: чтение "${args.file_path}" запрещено.`;
            try {
                const data = await gitAPI(`contents/${args.file_path}`, "GET", null, targetRepo);
                if (!data) return `Ошибка: файл "${args.file_path}" не найден в "${targetRepo}".`;
                const size = data.size || 0;
                let lines = 0;
                const content = await getFileContent(args.file_path, targetRepo);
                if (content !== null) lines = content.split("\n").length;
                let lastCommit = "неизвестно";
                try {
                    const commits = await gitAPI(`commits?path=${encodeURIComponent(args.file_path)}&per_page=1`, "GET", null, targetRepo);
                    if (Array.isArray(commits) && commits.length > 0) {
                        lastCommit = commits[0].commit?.committer?.date || commits[0].commit?.author?.date || "неизвестно";
                    }
                } catch (_) { /* дата не критична */ }
                return `Файл "${args.file_path}" (${targetRepo}):\n- Размер: ${size} байт\n- Строк: ${lines}\n- Последний коммит: ${lastCommit}`;
            } catch (e: any) { return `Ошибка получения информации: ${e.message}`; }
        }

        if (name === "search_in_repo") {
            const needle = String(args.search_string || "");
            if (!needle) return "Ошибка: пустая строка поиска.";
            const subPath = (args.path && typeof args.path === "string") ? args.path.replace(/^\/+|\/+$/g, "") : "";
            try {
                const tree = await getRepoTree(targetRepo);
                if (!tree) return `Ошибка: не удалось получить структуру "${targetRepo}".`;
                const textExt = [".ts", ".js", ".tsx", ".jsx", ".json", ".md", ".html", ".css", ".txt", ".yml", ".yaml", ".dart", ".py", ".sh"];
                let files = tree
                    .filter((f: any) => f.type === "blob")
                    .filter((f: any) => !f.path.toLowerCase().startsWith("backup"))
                    .filter((f: any) => textExt.some((e) => f.path.toLowerCase().endsWith(e)));
                if (subPath) files = files.filter((f: any) => f.path.startsWith(subPath + "/") || f.path === subPath);
                if (files.length === 0) return `Файлы не найдены${subPath ? " в " + subPath : ""}.`;
                const results: string[] = [];
                let scanned = 0;
                for (const f of files) {
                    if (scanned >= 40 || results.length >= 100) break;
                    if (typeof f.size === "number" && f.size > 300000) continue;
                    scanned++;
                    const content = await getFileContent(f.path, targetRepo);
                    if (content === null) continue;
                    const lines = content.split("\n");
                    for (let i = 0; i < lines.length; i++) {
                        if (lines[i].includes(needle)) {
                            results.push(`${f.path}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
                            if (results.length >= 100) break;
                        }
                    }
                }
                if (results.length === 0) return `Совпадений "${needle}" не найдено (просканировано файлов: ${scanned}).`;
                return `Найдено ${results.length} совпадений "${needle}" в "${targetRepo}":\n` + results.join("\n");
            } catch (e: any) { return `Ошибка поиска: ${e.message}`; }
        }

        if (name === "extract_function") {
            if (!isReadAllowed(args.file_path)) return `Ошибка: чтение "${args.file_path}" запрещено.`;
            const fnName = String(args.function_name || "").trim();
            if (!fnName) return "Ошибка: не указано имя функции.";
            try {
                const content = await getFileContent(args.file_path, targetRepo);
                if (content === null) return `Ошибка: файл "${args.file_path}" не найден в "${targetRepo}".`;
                const lines = content.split("\n");
                const esc = fnName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                const rx = new RegExp(
                    "(function\\s+" + esc + "\\b" +
                    "|\\b" + esc + "\\s*[:=]\\s*(async\\s*)?(function|\\()" +
                    "|\\b" + esc + "\\s*\\([^)]*\\)\\s*(:\\s*[\\w<>\\[\\]|.]+\\s*)?\\{)"
                );
                let startLine = -1;
                for (let i = 0; i < lines.length; i++) {
                    if (rx.test(lines[i])) { startLine = i; break; }
                }
                if (startLine === -1) return `Функция "${fnName}" не найдена в "${args.file_path}".`;
                // Балансируем фигурные скобки от сигнатуры до закрывающей
                let depth = 0, started = false, endLine = startLine;
                for (let i = startLine; i < lines.length; i++) {
                    for (const ch of lines[i]) {
                        if (ch === "{") { depth++; started = true; }
                        else if (ch === "}") { depth--; }
                    }
                    endLine = i;
                    if (started && depth <= 0) break;
                }
                const slice = lines.slice(startLine, endLine + 1);
                const numbered = slice.map((ln, i) => `${startLine + 1 + i}\t${ln}`).join("\n");
                return `Функция "${fnName}" в "${args.file_path}" (строки ${startLine + 1}-${endLine + 1}):\n${numbered}`;
            } catch (e: any) { return `Ошибка извлечения функции: ${e.message}`; }
        }

        if (name === "execute_hack_command") {
            return executeHackCommand(args.command);
        }

        if (name === "get_workflow_status") {
            const repo = (args.repo && typeof args.repo === "string" && args.repo.trim()) ? args.repo.trim() : REPO_NAME;
            try {
                const runs = await gitAPI(`actions/runs?per_page=1&branch=main`, "GET", null, repo);
                if (!runs || !runs.workflow_runs || !runs.workflow_runs.length) {
                    return `В репозитории ${repo} еще не было ни одной сборки.`;
                }
                const run = runs.workflow_runs[0];
                const status = run.status; // queued, in_progress, completed
                const conclusion = run.conclusion; // success, failure, cancelled, null
                const commitMsg = run.head_commit?.message || "без сообщения";

                let resultStr = `Статус последней сборки в ${repo}:\n`;
                resultStr += `- Статус: ${status}\n`;
                if (status === "completed") {
                    resultStr += `- Результат: ${conclusion}\n`;
                    if (conclusion === "success") {
                        resultStr += `✅ СБОРКА УСПЕШНА. APK собран и отправлен на сервер.`;
                    } else {
                        resultStr += `❌ СБОРКА УПАЛА. Смотри лог прогона в GitHub Actions по ссылке ниже.`;
                    }
                } else {
                    resultStr += `⏳ СБОРКА ИДЕТ (или в очереди). Подожди немного.`;
                }
                resultStr += `\n- Коммит: "${commitMsg}"\n- Время: ${run.created_at}\n- Ссылка: ${run.html_url}`;
                return resultStr;
            } catch (e: any) {
                return `Ошибка проверки статуса: ${e.message}`;
            }
        }

        if (name === "run_command") {
            /* 🛡 ТОЛЬКО БЕЛЫЙ СПИСОК. Произвольный shell модели не даём — иначе она
               сможет выполнить на сервере что угодно. Таймаут 120 сек, вывод 4000 симв. */
            const rawCmd = String(args.command || "").trim().replace(/\s+/g, " ");
            const ALLOWED_CMDS = ["flutter analyze", "dart analyze", "flutter --version", "flutter doctor", "which flutter", "which dart", "find /root -maxdepth 4 -name flutter -type f", "ls /root", "echo", "npm test", "npm run build", "pytest", "git status", "git log"];
            const isAllowed = ALLOWED_CMDS.some(p => rawCmd === p || rawCmd.startsWith(p + " "));
            if (!rawCmd || !isAllowed) {
                return JSON.stringify({ exit_code: -1, stdout: "", stderr: "Команда запрещена. Разрешено только: " + ALLOWED_CMDS.join(", ") }, null, 2);
            }
            const workDir = (args.cwd && typeof args.cwd === "string" && args.cwd.trim()) ? args.cwd.trim() : Deno.cwd();
            // 🛡 cwd ТОЛЬКО внутри разрешённых папок: ".", "./...", window_calc, digital-agency.
            const RELATIVE_OK = workDir === "." || workDir === "./" || workDir.startsWith("./");
            const ABS_OK = /(^|\/)(window_calc|digital-agency)(\/|$)/.test(workDir);
            if (!RELATIVE_OK && !ABS_OK) {
                return JSON.stringify({ exit_code: -1, stdout: "", stderr: "cwd вне разрешённых: разрешено \".\", \"./...\", папки window_calc и digital-agency" }, null, 2);
            }
            const argv = rawCmd.split(" ");
            /* 🛡 flutter/dart часто отсутствует в PATH процесса Deno — ищем бинарник в типовых местах SDK. */
            const FLUTTER_DIRS = ["/root/flutter/bin", "/opt/flutter/bin", "/usr/local/flutter/bin", "/usr/lib/flutter/bin"];
            if (argv[0] === "flutter" || argv[0] === "dart") {
                for (const p of FLUTTER_DIRS) {
                    try {
                        await Deno.stat(p + "/" + argv[0]);
                        argv[0] = p + "/" + argv[0];
                        break;
                    } catch (_e) { /* нет такого пути — идём дальше */ }
                }
            }
            /* 🛡 PATH для дочернего процесса: папки Flutter SDK впереди системных. */
            const CHILD_PATH = FLUTTER_DIRS.join(":") + ":" + (Deno.env.get("PATH") || "") + ":/usr/local/bin:/usr/bin:/bin";
            const cut4000 = (s: string) => s.length > 4000 ? s.slice(0, 4000) + "\n...[обрезано до 4000 символов]" : s;
            try {
                const child = new Deno.Command(argv[0], {
                    args: argv.slice(1),
                    cwd: workDir,
                    env: { ...Deno.env.toObject(), PATH: CHILD_PATH },
                    stdout: "piped",
                    stderr: "piped"
                }).spawn();
                const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch (_e) { /* уже завершилась */ } }, 120000);
                const out = await child.output();
                clearTimeout(timer);
                const dec = new TextDecoder();
                return JSON.stringify({
                    exit_code: out.code,
                    stdout: cut4000(dec.decode(out.stdout)),
                    stderr: cut4000(dec.decode(out.stderr)),
                    cwd: workDir
                }, null, 2);
            } catch (e: any) {
                return JSON.stringify({ exit_code: -1, stdout: "", stderr: "Ошибка запуска: " + e.message }, null, 2);
            }
        }

        if (name === "fetch_url") {
            try {
                const rawUrl = String(args.url || "").trim();
                if (!rawUrl) return "Ошибка: не указан url.";
                const u = new URL(rawUrl);
                if (u.protocol !== "https:") return "Ошибка: разрешён только https.";
                const host = u.hostname.toLowerCase();
                if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "169.254.169.254") {
                    return "Ошибка: доступ к локальным и служебным адресам запрещён.";
                }
                const ipMatch = host.match(/^\d{1,3}(\.\d{1,3}){3}$/);
                if (ipMatch) {
                    const parts = host.split(".").map(Number);
                    if (parts[0] === 10 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168) || parts[0] === 127 || parts[0] === 169) {
                        return "Ошибка: приватные IP запрещены.";
                    }
                }
                const blockedEntry = isHostBlocked(host);
                if (blockedEntry) {
                    return JSON.stringify({
                        error: "host_in_blocklist",
                        host,
                        reason: blockedEntry.reason,
                        until: new Date(blockedEntry.until).toISOString(),
                        hint: "Домен в чёрном списке после капчи/блокировки. Не трать шаги, используй другой источник."
                    }, null, 2);
                }
                const method = (args.method === "HEAD") ? "HEAD" : "GET";
                const maxBytes = Math.min(Math.max(Number(args.max_bytes) || 100000, 1000), 2000000);
                const res = await fetch(rawUrl, {
                    method,
                    redirect: "follow",
                    signal: AbortSignal.timeout(15000),
                    headers: { "User-Agent": "Shtab-fetch_url/1.0" }
                });
                try {
                    const fu = new URL(res.url);
                    const fhost = fu.hostname.toLowerCase();
                    if (fhost === "localhost" || fhost === "127.0.0.1" || fhost === "0.0.0.0" || fhost === "169.254.169.254") {
                        return "Ошибка: редирект на локальный/служебный адрес запрещён.";
                    }
                } catch (_) {}
                const headersObj: Record<string, string> = {};
                res.headers.forEach((v, k) => { headersObj[k] = v; });
                let size = 0;
                let sha256 = "";
                let bodyText: string | null = null;
                let truncated = false;
                if (method === "GET" && res.body) {
                    const reader = res.body.getReader();
                    const chunks: Uint8Array[] = [];
                    let total = 0;
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        if (!value) continue;
                        total += value.byteLength;
                        if (total > maxBytes) {
                            const take = value.slice(0, value.byteLength - (total - maxBytes));
                            chunks.push(take);
                            truncated = true;
                            try { await reader.cancel(); } catch (_) {}
                            break;
                        }
                        chunks.push(value);
                    }
                    const all = new Uint8Array(total > maxBytes ? maxBytes : total);
                    let off = 0;
                    for (const c of chunks) { all.set(c, off); off += c.byteLength; }
                    size = all.byteLength;
                    const hashBuf = await crypto.subtle.digest("SHA-256", all);
                    sha256 = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, "0")).join("");
                    const ct = (headersObj["content-type"] || "").toLowerCase();
                    const isText = ct.includes("json") || ct.includes("text") || ct.includes("xml") || ct.includes("html") || ct.includes("javascript");
                    if (isText) {
                        bodyText = new TextDecoder("utf-8", { fatal: false }).decode(all).slice(0, 100000);
                    }
                } else {
                    const lenHeader = headersObj["content-length"];
                    if (lenHeader) size = Number(lenHeader) || 0;
                }
                const blockInfo = detectBlock(res.status, bodyText, headersObj);
                if (blockInfo) {
                    addHostBlock(host, blockInfo.reason, blockInfo.ttlMs);
                    try {
                        const fu2 = new URL(res.url);
                        const fh = fu2.hostname.toLowerCase();
                        if (fh !== host) addHostBlock(fh, blockInfo.reason, blockInfo.ttlMs);
                    } catch (_) {}
                }
                return JSON.stringify({
                    status: res.status,
                    final_url: res.url,
                    headers: headersObj,
                    size,
                    sha256,
                    truncated,
                    body: bodyText,
                    ...(blockInfo ? { blocked: true, block_reason: blockInfo.reason, note: "Домен добавлен в чёрный список, повторно не запрашивать." } : {})
                }, null, 2);
            } catch (e: any) {
                return `Ошибка fetch_url: ${e?.message || e}`;
            }
        }

        if (name === "inspect_apk") {
            try {
                const url = String(args.url || "").trim();
                if (!url) return "Ошибка: не указан url.";
                const u = new URL(url);
                if (u.protocol !== "https:") return "Ошибка: только https.";
                const host = u.hostname.toLowerCase();
                if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "169.254.169.254") {
                    return "Ошибка: локальные адреса запрещены.";
                }
                const tmpName = `/tmp/apk_inspect_${Date.now()}.apk`;
                try {
                    const res = await fetch(url, {
                        signal: AbortSignal.timeout(180000),
                        headers: { "User-Agent": "Shtab-inspect_apk/1.0" }
                    });
                    if (!res.ok) return `Ошибка: HTTP ${res.status} при скачивании APK.`;
                    const buf = new Uint8Array(await res.arrayBuffer());
                    await Deno.writeFile(tmpName, buf);
                    const size = buf.byteLength;
                    const hashBuf = await crypto.subtle.digest("SHA-256", buf);
                    const sha256 = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, "0")).join("");

                    const candidates = [
                        "/root/flutter/bin/cache/artifacts/engine/android-arm64/aapt2",
                        "/root/flutter/bin/cache/artifacts/engine/android-arm64/aapt",
                        "/opt/flutter/bin/cache/artifacts/engine/android-arm64/aapt2",
                        "/root/Android/Sdk/build-tools/34.0.0/aapt",
                        "/root/Android/Sdk/build-tools/33.0.0/aapt",
                        "/opt/android-sdk/build-tools/34.0.0/aapt",
                        "/opt/android-sdk/build-tools/33.0.0/aapt",
                        "/usr/local/android-sdk/build-tools/34.0.0/aapt",
                        "/usr/local/android-sdk/build-tools/33.0.0/aapt"
                    ];
                    let aaptPath = "";
                    for (const p of candidates) {
                        try { await Deno.stat(p); aaptPath = p; break; } catch (_e) {}
                    }
                    if (!aaptPath) {
                        try { await Deno.remove(tmpName); } catch (_e) {}
                        return JSON.stringify({
                            size: size,
                            sha256: sha256,
                            package: null,
                            version_name: null,
                            version_code: null,
                            method: "none",
                            error: "aapt/aapt2 не найдены на сервере. Похоже, Android SDK не установлен."
                        }, null, 2);
                    }
                    const cmd = new Deno.Command(aaptPath, {
                        args: ["dump", "badging", tmpName],
                        stdout: "piped",
                        stderr: "piped"
                    });
                    const out = await cmd.output();
                    try { await Deno.remove(tmpName); } catch (_e) {}
                    if (out.code !== 0) {
                        return JSON.stringify({
                            size: size,
                            sha256: sha256,
                            error: "aapt завершился с ошибкой: " + new TextDecoder().decode(out.stderr).slice(0, 500)
                        }, null, 2);
                    }
                    const text = new TextDecoder().decode(out.stdout);
                    const m = text.match(/package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'/);
                    if (!m) {
                        return JSON.stringify({
                            size: size,
                            sha256: sha256,
                            error: "aapt не нашёл versionName в APK. Возможно файл не APK или нестандартный.",
                            raw_head: text.slice(0, 500)
                        }, null, 2);
                    }
                    return JSON.stringify({
                        size: size,
                        sha256: sha256,
                        package: m[1],
                        version_code: m[2],
                        version_name: m[3],
                        method: aaptPath.includes("aapt2") ? "aapt2" : "aapt"
                    }, null, 2);
                } catch (e: any) {
                    try { await Deno.remove(tmpName); } catch (_e) {}
                    return `Ошибка inspect_apk: ${e?.message || e}`;
                }
            } catch (e: any) {
                return `Ошибка inspect_apk: ${e?.message || e}`;
            }
        }

        if (name === "get_blocklist") {
            try {
                const bl = getBlocklist();
                const entries = Object.entries(bl).map(([h, e]) => ({
                    host: h,
                    reason: e.reason,
                    added: e.added,
                    until: new Date(e.until).toISOString()
                }));
                return JSON.stringify({ count: entries.length, entries }, null, 2);
            } catch (e: any) {
                return `Ошибка get_blocklist: ${e?.message || e}`;
            }
        }

        if (name === "unblock_host") {
            try {
                const h = String(args.host || "").trim().toLowerCase();
                if (!h) return "Ошибка: не указан host.";
                const bl = getBlocklist();
                let removed = 0;
                for (const k of Object.keys(bl)) {
                    if (k === h || k.endsWith("." + h)) { delete bl[k]; removed++; }
                }
                if (removed > 0) saveBlocklist(bl);
                return JSON.stringify({ host: h, removed }, null, 2);
            } catch (e: any) {
                return `Ошибка unblock_host: ${e?.message || e}`;
            }
        }

        return `Ошибка: неизвестный инструмент "${name}".`;
    } catch (e: any) {
        return `Ошибка выполнения ${name}: ${e.message}`;
    }
        }
// =========================================
// ЗАПРОС К 🟣 GIGACHAT (ЗРЕНИЕ)
// =========================================
async function callGigaChatVision(messages: any[], imageBase64: string, userKey: string = ""): Promise<string> {
    /* 👁 ЗРЕНИЕ ШТАБА — ТОЛЬКО 🟣 GIGACHAT (приказ Босса).
       В Штабе строго ДВА канала: 🅰️ Zveno (DeepSeek) и 🟣 GigaChat.
       DeepSeek картинки не читает, поэтому «глаза» — GigaChat:
       1) фото загружается в Сбер (POST /files) → получаем file_id;
       2) file_id уходит вложением в чат (attachments).
       Ключ — свой из поля ⚙️ или серверный GIGACHAT_KEY. */
    const token = await gigachatToken(userKey);

    const m = String(imageBase64 || "").match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    const mime = m ? m[1] : "image/jpeg";
    const b64 = m ? m[2] : String(imageBase64 || "");
    if (!b64) throw new Error("Зрение: пустая картинка");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const ext = /png/i.test(mime) ? "png" : (/webp/i.test(mime) ? "webp" : "jpg");

    const form = new FormData();
    form.append("file", new Blob([bytes], { type: mime }), "photo." + ext);
    form.append("purpose", "general");

    const up = await fetch("https://gigachat.devices.sberbank.ru/api/v1/files", {
        method: "POST",
        headers: { "Accept": "application/json", "Authorization": `Bearer ${token}` },
        body: form,
        client: getGigaChatClient(),
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
    } as any);
    const upData = await up.json();
    if (!up.ok || !upData?.id) {
        throw new Error(`GigaChat files ${up.status}: ${upData?.message || "не отдал id файла"}`);
    }
    const fileId = String(upData.id);
    zlog(`[VISION] фото загружено в GigaChat, id=${fileId}`);

    const visionPrompt = "Ты — зрение Штаба. Опиши изображение дословно и без домыслов. Порядок: 1) ТИП — скриншот экрана / фото / чертёж / документ / график / иное; 2) ТЕКСТ — выпиши ВЕСЬ видимый текст ДОСЛОВНО, как написано (заголовки, кнопки, строки кода, подписи); 3) ЭЛЕМЕНТЫ — перечисли видимые блоки, кнопки, поля, картинки и их расположение. ЖЁСТКО: пиши только то, что реально видно на изображении; не додумывай и не дорисовывай; не упоминай объекты, которых нет на изображении; не переноси тему из переписки и прошлых задач; если что-то не видно или неразборчиво — пиши «не видно», не выдумывай; вопросов не задавай. Формат: коротко, списком.";
    /* 👁 Глаз описывает ТОЛЬКО изображение. Текст Босса к зрению НЕ подмешиваем:
       иначе модель цепляется за слова задачи (например «окно») и описывает не фото.
       Задача Босса добавляется отдельно уже к ответу Архитектору. */
    const userText = visionPrompt;

    const res = await fetch(GIGACHAT_API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": `Bearer ${token}`,
        },
        body: JSON.stringify({
            model: GIGACHAT_MODEL,
            messages: [{ role: "user", content: userText, attachments: [fileId] }],
            temperature: 0.1,
        }),
        client: getGigaChatClient(),
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
    } as any);
    const data = await res.json();
    if (!res.ok) throw new Error(`GigaChat зрение ${res.status}: ${data?.message || "ошибка"}`);
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("GigaChat зрение: пустой ответ");
    zlog("[VISION] ответил GigaChat");
    return String(text);
}

/* 👁 ДИАГНОСТИКА ЗРЕНИЯ (кнопка «👁 Зрение»).
   Гоняет крошечную картинку (1×1 px, base64 в коде — сеть для неё не нужна)
   через канал GigaChat и возвращает отчёт: ответил он или нет и почему.
   Так видно, что чинить, а не гадать, почему фото не разобрано. */
async function runVisionTest(userKey: string = ""): Promise<string> {
    /* 👁 ДИАГНОСТИКА ЗРЕНИЯ — ТОЛЬКО 🟣 GIGACHAT (приказ Босса).
       Гоняем одну картинку 1×1 px через канал GigaChat и показываем,
       ответил он или нет. Ключ — свой из поля ⚙️ или серверный GIGACHAT_KEY. */
    const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
    try {
        const txt = await callGigaChatVision([{ role: "user", content: "Ответь одним словом: видишь картинку?" }], PIXEL, userKey);
        zlog(`[VISION-TEST] ✅ GigaChat: ${String(txt).slice(0, 60)}`);
        return `✅ Зрение работает: ответил 🟣 GigaChat.\n\n✅ ${GIGACHAT_MODEL} — «${String(txt).slice(0, 80)}»`;
    } catch (e: any) {
        const why = e?.message || String(e);
        zlog(`[VISION-TEST] ❌ GigaChat: ${why}`);
        return `❌ Зрение не работает: 🟣 GigaChat не ответил.\n\n❌ ${GIGACHAT_MODEL} — ${why}`;
    }
}

// =========================================
// ЗАПРОС К ZVENO (ТЕКСТ И ИНСТРУМЕНТЫ)
// =========================================
async function callZvenoAI(messages: any[], userKeys: any = {}, isBoss: boolean = false, reqModel: string = ""): Promise<string> {
    /* 🅰️ КАНАЛ ZVENO — ЛИНЕЙНО, БЕЗ ПЕРЕБОРА И БЕЗ РЕЗЕРВОВ.
       Ключ ВСЕГДА серверный: ZVENO_API_KEY из /root/.env. В коде ключей НЕТ.
       Босс в Штабе вводит кодовое слово — оно лишь подтверждает
       вход в канал; реальный ключ подставляет сервер. */
    const apiKey = Deno.env.get("ZVENO_API_KEY");
    if (!apiKey) throw new Error("ZVENO_API_KEY не задан на сервере (/root/.env)");

    const codeWord = String((userKeys && (userKeys.architectKey || userKeys.zveno)) || "").trim();

    /* 🅱️ ZVENO-CODER — второй канал Zveno: та же ручка, тот же серверный
       ключ ZVENO_API_KEY, но модель deepseek/deepseek-v4.1-flash-1214. */
    const activeModel = (reqModel === "zveno-coder") ? ZVENO_MODEL_CODER : ZVENO_MODEL;
    zlog(`[ZVENO] канал Архитектора, модель ${activeModel}, ключ: серверный${codeWord ? ` (кодовое слово: ${ZVENO_CODE_WORD && codeWord.toLowerCase() === ZVENO_CODE_WORD ? "верное" : "иное"})` : ""}`);
    const activeTools: any[] = TOOLS;
    const currentMessages = JSON.parse(JSON.stringify(messages));
    let weatherCard = "";
    const toolsUsed: string[] = [];

    const lastAssistant = [...messages].reverse().find((m: any) => m.role === "assistant");
    zlog(`[HISTORY] messages=${messages.length} lastAssistantHasProof=${!!(lastAssistant && typeof lastAssistant.content === "string" && lastAssistant.content.includes("🔎 Проверено"))} lastAssistantLen=${lastAssistant ? String(lastAssistant.content).length : 0}`);

    for (let loop = 0; loop < MAX_AGENT_LOOPS; loop++) {
        const payload: any = {
            model: activeModel,
            messages: currentMessages,
            temperature: 0.5,
            tools: activeTools,
            tool_choice: "auto"
        };

        const res = await fetch(ZVENO_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(FETCH_TIMEOUT)
        });
        const data = await res.json();
        if (!res.ok) {
            const errMsg = `${activeModel}: ${data?.error?.message || res.status}`;
            zlog(`[ZVENO] ошибка: ${errMsg}`);
            throw new Error(errMsg);   // ошибка уходит в чат как есть — без переключений
        }

        const msg = data?.choices?.[0]?.message;
        if (!msg) throw new Error(`${activeModel}: пустой ответ`);

        if (msg.tool_calls && msg.tool_calls.length > 0) {
            currentMessages.push(msg);
            let hackCmdUsed = false; // 🎮 РЕЖИМ ХАКЕРА: ровно ОДНА команда за ответ (жёсткий лимит на бэкенде)
            for (const tc of msg.tool_calls) {
                const fnName = tc.function.name;
                if (fnName === "execute_hack_command") {
                    if (hackCmdUsed) {
                        currentMessages.push({ role: "tool", tool_call_id: tc.id, content: "Отклонено: разрешена РОВНО ОДНА команда за ответ. Проанализируй результат и дождись команды Босса 'продолжай'." });
                        continue;
                    }
                    hackCmdUsed = true;
                }
                let fnArgs: any = {};
                try {
                    fnArgs = JSON.parse(tc.function.arguments || "{}");
                } catch (e: any) {
                    zlog(`[TOOL] невалидный JSON аргументов у ${fnName}: ${e?.message || e}`);
                    currentMessages.push({ role: "tool", tool_call_id: tc.id, content: "Ошибка: аргументы инструмента пришли невалидным JSON. Повтори вызов с корректным JSON." });
                    continue;
                }
                zlog(`[TOOL] ${fnName}(${JSON.stringify(fnArgs).slice(0, 100)})`);
                toolsUsed.push(fnName);
                const result = await executeTool(fnName, fnArgs);

                let toolResult = result;
                if (fnName === "get_weather") {
                    const cardMatch = result.match(/\[\[WEATHER_CARD\]\]([\s\S]*?)\[\[\/WEATHER_CARD\]\]/);
                    if (cardMatch) {
                        weatherCard = cardMatch[0];
                        toolResult = result.replace(cardMatch[0], "").trim();
                    }
                }

                currentMessages.push({
                    role: "tool",
                    tool_call_id: tc.id,
                    content: toolResult.slice(0, MAX_TOOL_RESULT)
                });
            }
            continue; // Возвращаемся к нейросети с результатами инструментов
        }

        const answer = (msg.content || "Пустой ответ").replace(/\n*🔎 Проверено:.*$/gm, "").trimEnd();
        zlog(`[ZVENO] ответила: ${activeModel}`);
        zlog(`[PROOF-DIAG] hasProofInAnswer=${(typeof answer !== "undefined" ? answer : (typeof ftext !== "undefined" ? ftext : "")).includes("🔎 Проверено")}`);
        const proofCounts: Record<string, number> = {}; for (const t of toolsUsed) proofCounts[t] = (proofCounts[t] || 0) + 1; const proof = toolsUsed.length ? `\n\n🔎 Проверено: ${Object.entries(proofCounts).map(([n, c]) => `${n} ×${c}`).join(", ")}` : "";
        return (weatherCard ? weatherCard + "\n\n" + answer : answer) + proof;
    }

    // ЛИМИТ ШАГОВ: модель 8 раз подряд дёрнула инструменты и не выдала текст.
    // Делаем ФИНАЛЬНЫЙ вызов БЕЗ инструментов — модель обязана ответить текстом.
    try {
        const finalMessages = currentMessages.concat([{
            role: "user",
            content: "[СИСТЕМА: Лимит шагов исчерпан, инструменты ОТКЛЮЧЕНЫ. Выдай финальный ответ Боссу ТЕКСТОМ: что сделано, где, результат. Без вызовов инструментов.]"
        }]);
        const fres = await fetch(ZVENO_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
            body: JSON.stringify({ model: activeModel, messages: finalMessages, temperature: 0.5, tools: [], tool_choice: "none" }),
            signal: AbortSignal.timeout(FETCH_TIMEOUT)
        });
        const fdata = await fres.json();
        const ftext = (fdata?.choices?.[0]?.message?.content || "").replace(/\n*🔎 Проверено:.*$/gm, "").trimEnd();
        if (fres.ok && ftext) {
            zlog(`[ZVENO] финальный ответ без инструментов: ${activeModel}`);
            zlog(`[PROOF-DIAG] hasProofInFtext=${String(ftext || "").includes("🔎 Проверено")}`);
            const proofCounts: Record<string, number> = {}; for (const t of toolsUsed) proofCounts[t] = (proofCounts[t] || 0) + 1; const proof = toolsUsed.length ? `\n\n🔎 Проверено: ${Object.entries(proofCounts).map(([n, c]) => `${n} ×${c}`).join(", ")}` : "";
            return (weatherCard ? weatherCard + "\n\n" + ftext : ftext) + proof;
        }
    } catch (e: any) { zlog(`[FINAL] ${e?.message || e}`); }
    return "⚠️ Слишком много шагов. Задача прервана.";
}

// =========================================
// ❗ КАНАЛ ERNIE УДАЛЁН (приказ Босса).
// Бесплатные модели через шлюз Zveno больше не используются.
// В Штабе строго ДВА канала: 🅰️ Zveno (DeepSeek) и 🟣 GigaChat.
// =========================================

// =========================================
// GIGACHAT (СБЕР) — ПОМОЩНИК
// Ключ: GIGACHAT_KEY (Авторизационные данные), scope: GIGACHAT_SCOPE
// Логи: tail -f /root/zveno.log
// =========================================
const GIGACHAT_KEY = Deno.env.get("GIGACHAT_KEY") || "";
const GIGACHAT_SCOPE = Deno.env.get("GIGACHAT_SCOPE") || "GIGACHAT_API_PERS";
const GIGACHAT_OAUTH_URL = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
const GIGACHAT_API_URL = "https://gigachat.devices.sberbank.ru/api/v1/chat/completions";
/* ❗ ОДНА модель GigaChat — без списка и без перебора (приказ Босса). */
const GIGACHAT_MODEL = "GigaChat-2-Max";

// Сертификат Минцифры отсутствует в системном хранилище — Deno ругается на TLS.
// Создаём клиент, который игнорирует проверку ТОЛЬКО для доменов Сбера.
let gigachatClient: any = null;
function getGigaChatClient(): any {
    if (gigachatClient) return gigachatClient;
    try {
        gigachatClient = Deno.createHttpClient({
            unsafelyIgnoreCertificateErrors: ["ngw.devices.sberbank.ru", "gigachat.devices.sberbank.ru"],
        });
        return gigachatClient;
    } catch (e: any) {
        zlog(`[GIGACHAT] не удалось создать TLS-клиент: ${e?.message || e}`);
        return undefined;
    }
}

let gcToken = "";
let gcTokenExp = 0;
let gcTokenKey = "";

async function gigachatToken(userKey: string = ""): Promise<string> {
    /* 🟣 КЛЮЧ ИЗ ПОЛЯ ⚙️ ГЛАВНЕЕ СЕРВЕРНОГО.
       Был баг: userKeys.gigachat сервер НЕ читал вообще — вписанный Боссом
       ключ Сбера был мёртвым грузом, всегда шёл GIGACHAT_KEY из /root/.env.
       Теперь порядок: ключ из поля → серверный GIGACHAT_KEY. */
    const key = String(userKey || "").trim() || GIGACHAT_KEY;
    if (!key) throw new Error("Ключ GigaChat не вписан (⚙️ GigaChat → «Сохранить ключ»), и GIGACHAT_KEY не задан в /root/.env");
    const now = Date.now();
    if (gcToken && gcTokenKey === key && now < gcTokenExp - 60000) return gcToken;

    const res = await fetch(GIGACHAT_OAUTH_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
            "Authorization": `Basic ${key}`,
            "RqUID": crypto.randomUUID(),
        },
        body: `scope=${encodeURIComponent(GIGACHAT_SCOPE)}`,
        client: getGigaChatClient(),
        signal: AbortSignal.timeout(30000),
    } as any);

    const data = await res.json();
    if (!res.ok || !data.access_token) {
        throw new Error(`GigaChat OAuth ${res.status}: ${data?.message || data?.error || "нет токена"}`);
    }
    gcToken = data.access_token;
    gcTokenKey = key;
    gcTokenExp = Number(data.expires_at) || (now + 25 * 60 * 1000);
    zlog(`[GIGACHAT] получен access_token, scope=${GIGACHAT_SCOPE}, ключ: ${String(userKey || "").trim() ? "свой (Босс)" : "серверный"}`);
    return gcToken;
}

async function callGigaChat(messages: any[], requestedModel: string = "", userKey: string = "", maxTokens: number = 0): Promise<string> {
    const token = await gigachatToken(userKey);

    // GigaChat не понимает OpenAI-формат tools — оставляем только текст
    const clean = messages
        .filter((m: any) => m.role === "system" || m.role === "user" || m.role === "assistant")
        .map((m: any) => ({
            role: m.role,
            content: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
        }));

    /* ❗ ПЕРЕБОРА НЕТ: отвечает ОДНА модель GigaChat. Упала — честная ошибка. */
    const model = GIGACHAT_MODEL;
    const res = await fetch(GIGACHAT_API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": `Bearer ${token}`,
        },
        // maxTokens > 0 — жёсткий лимит длины (дуэт: короткая ремарка, экономия баланса).
        body: JSON.stringify(maxTokens > 0
            ? { model, messages: clean, temperature: 0.5, max_tokens: maxTokens }
            : { model, messages: clean, temperature: 0.5 }),
        client: getGigaChatClient(),
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
    } as any);

    const data = await res.json();
    if (!res.ok) throw new Error(`${model}: ${data?.message || res.status}`);
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error(`${model}: пустой ответ`);
    zlog(`[GIGACHAT] ответила модель: ${model}`);
    return text;
}

// =========================================
// GIGACHAT С ИНСТРУМЕНТАМИ (FUNCTION CALLING)
// ОФИЦИАЛЬНЫЙ ФОРМАТ СБЕРА (не OpenAI!):
//   запрос:  functions: [{ name, description, parameters }], function_call: "auto"
//   ответ:   choices[0].message.function_call = { name, arguments }
//   возврат: { role: "function", name, content }
// ❗ БЫЛ БАГ: отправляли OpenAI-обёртку tools:[{type:"function",function:{...}}]
//    с tool_choice. Сбер её НЕ читает → инструменты игнорировались, и модель
//    писала вызов ТЕКСТОМ в чат («Выполняю команду» + блок кода), а сервер
//    не мог его распознать. Теперь формат строго по документации Сбера.
// =========================================
const GIGACHAT_FUNCTIONS = TOOLS.map((t: any) => t.function);

// СТРАХОВКА: если Сбер всё же не отдал function_call, но модель написала вызов
// ТЕКСТОМ (в блоке кода или одной строкой) — перехватываем и выполняем сами.
function parseTextToolCall(text: string): { name: string, args: any } | null {
    if (!text || text.length > 600) return null;
    const names = TOOLS.map((t: any) => t.function.name);
    const fences = text.match(/```[a-z]*\s*([\s\S]*?)```/gi) || [];
    const candidates = fences.length
        ? fences.map((f) => f.replace(/```[a-z]*/gi, "").trim())
        : [text.trim()];
    for (const cand of candidates) {
        for (const nm of names) {
            const m = cand.match(new RegExp("^" + nm + "\\s*\\(([\\s\\S]*)\\)\\s*$"));
            if (!m) continue;
            const raw = (m[1] || "").trim();
            let args: any = {};
            if (raw.startsWith("{")) {
                try { args = JSON.parse(raw); } catch { continue; }
            } else if (raw) {
                const s = raw.replace(/^["'`]|["'`]$/g, "").trim();
                const def = TOOLS.find((t: any) => t.function.name === nm);
                const req = def?.function?.parameters?.required || [];
                if (req.length === 1) args[req[0]] = s;
                else if (req.length === 0) args = {};
                else continue;
            }
            return { name: nm, args };
        }
    }
    return null;
}

async function callGigaChatTools(messages: any[], requestedModel: string = "", userKey: string = ""): Promise<string> {
    const token = await gigachatToken(userKey);
    /* ❗ ОДНА модель, БЕЗ ПЕРЕБОРА: канал 🟣 = GigaChat-2-Max (умеет инструменты). */
    const model = GIGACHAT_MODEL;

    // Копируем историю, чтобы не мутировать оригинал
    const history: any[] = JSON.parse(JSON.stringify(messages));
    /* 🟣 ЛИМИТ ВИТКОВ КАК У АРХИТЕКТОРА (приказ Босса): GigaChat делает ту же
       работу, значит и шагов с инструментами у него столько же — 8 (MAX_AGENT_LOOPS). */
    const MAX_LOOPS = MAX_AGENT_LOOPS;
    let weatherCard = "";

    // Приводим историю к формату Сбера: content ВСЕГДА строка,
    // роль function обязательно с полем name,
    // у ассистента СОХРАНЯЕМ function_call (иначе Сбер не свяжет
    // результат инструмента с вызовом и проигнорирует историю).
    const toClean = (arr: any[]) => arr
        .filter((m: any) => ["system", "user", "assistant", "function"].includes(m.role))
        .map((m: any) => {
            if (m.role === "function") {
                /* ❗ Сбер требует СТРОГО валидный JSON в content результата функции.
                   Была ошибка 422 "invalid function result json string", когда мы
                   отправляли обычную строку. Оборачиваем в { result: ... }. */
                const raw = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
                let isObj = false;
                try {
                    const parsed = JSON.parse(raw);
                    isObj = parsed !== null && typeof parsed === "object";
                } catch { isObj = false; }
                const payload = isObj ? raw : JSON.stringify({ result: raw });
                return { role: "function", name: m.name, content: payload };
            }
            const c = m.content;
            const out: any = {
                role: m.role,
                content: typeof c === "string" ? c : (c == null ? "" : JSON.stringify(c)),
            };
            if (m.role === "assistant" && m.function_call) out.function_call = m.function_call;
            return out;
        });

    for (let loop = 0; loop < MAX_LOOPS; loop++) {
        // 1. Отправляем запрос с инструментами в формате Сбера (functions)
        const res = await fetch(GIGACHAT_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Authorization": `Bearer ${token}`,
            },
            body: JSON.stringify({
                model,
                messages: toClean(history),
                temperature: 0.5,
                functions: GIGACHAT_FUNCTIONS,
                function_call: "auto",
            }),
            client: getGigaChatClient(),
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
        } as any);

        if (!res.ok) {
            const errText = await res.text();
            zlog(`[GIGACHAT-TOOLS] ${res.status}: ${errText.slice(0, 200)}`);
            // Ошибка уходит в чат как есть — никаких переключений на другую модель.
            throw new Error(`GigaChat ${res.status}: ${errText.slice(0, 200)}`);
        }

        const data = await res.json();
        const msg = data?.choices?.[0]?.message;
        if (!msg) return "Пустой ответ от GigaChat";

        // 2. Модель вызвала инструмент.
        //    Основной формат Сбера — message.function_call.
        //    На случай OpenAI-совместимого ответа читаем и tool_calls.
        const fc = msg.function_call || (Array.isArray(msg.tool_calls) && msg.tool_calls[0]
            ? { name: msg.tool_calls[0].function?.name, arguments: msg.tool_calls[0].function?.arguments }
            : null);

        if (fc && fc.name) {
            let args: any = {};
            const rawArgs = fc.arguments;
            if (typeof rawArgs === "string") {
                try { args = JSON.parse(rawArgs || "{}"); } catch { args = {}; }
            } else if (rawArgs && typeof rawArgs === "object") {
                args = rawArgs;   // Сбер отдаёт arguments уже объектом
            }

            zlog(`[GIGACHAT-TOOLS] вызов ${fc.name}(${JSON.stringify(args).slice(0, 100)})`);

            let toolResult = "";
            let toolFailed = false;
            try {
                toolResult = await executeTool(fc.name, args);
            } catch (e: any) {
                toolFailed = true;
                toolResult = String(e?.message || e);
            }
            /* 🌤 КАРТОЧКА ПОГОДЫ — КАК У АРХИТЕКТОРА (приказ Босса).
               get_weather отдаёт служебный блок [[WEATHER_CARD]]…[[/WEATHER_CARD]].
               У Zveno он вырезается и возвращается Боссу отдельно — теперь так же
               у GigaChat: модель не видит служебный JSON, карточка не теряется. */
            if (fc.name === "get_weather") {
                const cardMatch = String(toolResult).match(/\[\[WEATHER_CARD\]\]([\s\S]*?)\[\[\/WEATHER_CARD\]\]/);
                if (cardMatch) {
                    weatherCard = cardMatch[0];
                    toolResult = String(toolResult).replace(cardMatch[0], "").trim();
                }
            }
            const safeResult = String(toolResult).slice(0, MAX_TOOL_RESULT);
            /* ❗ Сбер требует валидный JSON в результате функции (иначе 422
               "invalid function result json string"). Ошибку тоже отдаём JSON. */
            const resultJson = toolFailed
                ? JSON.stringify({ error: safeResult })
                : JSON.stringify({ result: safeResult });

            // Ответ ассистента (с function_call) + результат инструмента (role: function)
            history.push({ role: "assistant", content: "", function_call: { name: fc.name, arguments: args } });
            history.push({ role: "function", name: fc.name, content: resultJson });

            continue; // модель должна осмыслить результат
        }

        // 2б. Сбер не отдал function_call, но модель написала вызов ТЕКСТОМ.
        //     Перехватываем, выполняем и отдаём результат как сообщение user
        //     (без role:"function" — иначе Сбер отвергнет «висячий» результат).
        const textCall = parseTextToolCall(String(msg.content || ""));
        if (textCall) {
            zlog(`[GIGACHAT-TOOLS] текстовый вызов перехвачен: ${textCall.name}(${JSON.stringify(textCall.args).slice(0, 100)})`);
            let toolResult = "";
            try {
                toolResult = await executeTool(textCall.name, textCall.args);
            } catch (e: any) {
                toolResult = `Ошибка выполнения инструмента: ${e?.message || e}`;
            }
            history.push({ role: "assistant", content: String(msg.content || "") });
            history.push({
                role: "user",
                content: `[СИСТЕМА: результат инструмента ${textCall.name}]\n${String(toolResult).slice(0, MAX_TOOL_RESULT)}\n[СИСТЕМА: выдай финальный ответ Боссу ТЕКСТОМ, без вызовов инструментов.]`,
            });
            continue;
        }

        // 3. Вызова нет — это финальный ответ
        zlog(`[GIGACHAT-TOOLS] ответила модель: ${model}`);
        const finalAnswer = msg.content || "Пустой ответ";
        return weatherCard ? weatherCard + "\n\n" + finalAnswer : finalAnswer;
    }

    // Лимит шагов: финальный запрос БЕЗ инструментов, чтобы получить хоть какой-то текст
    zlog("[GIGACHAT-TOOLS] лимит шагов — финальный запрос без инструментов");
    const finalRes = await fetch(GIGACHAT_API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": `Bearer ${token}`,
        },
        body: JSON.stringify({ model, messages: toClean(history), temperature: 0.5 }),
        client: getGigaChatClient(),
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
    } as any);

    const finalData = await finalRes.json();
    const finalText = finalData?.choices?.[0]?.message?.content || "Не удалось получить финальный ответ";
    return weatherCard ? weatherCard + "\n\n" + finalText : finalText;
}

// =========================================
// ⚡ РЕЖИМ «ДУЭТ» — ДВЕ МОДЕЛИ НАД ОДНОЙ ЗАДАЧЕЙ
// Цепочка (приказ Босса): сначала модели КОРОТКО обсуждают задачу в чате,
// потом работу делает Zveno.
//   ШАГ 1 — 🅰️ Zveno: КРАТКИЙ черновик (до 5 строк, БЕЗ инструментов).
//   ШАГ 2 — 🟣 GigaChat: СУПЕР-ДИЗАЙНЕР — как сделать красиво (до 4 строк, БЕЗ инструментов).
//   ШАГ 3 — 🅰️ Zveno: уточнённый план (учёл дизайн).
//   ШАГ 4 — 🟣 GigaChat: МЕГА-КОДЕР 3D — как собрать технически.
//   ШАГ 5 — 🅰️ Zveno: сводка — что берём в работу.
//   ШАГ 6 — 🟣 GigaChat: тестировщик — проверка на ошибки.
//   ШАГ 7 — 🅰️ Zveno: проверка замечаний.
//   ШАГ 8 — 🅰️ Zveno: ФИНАЛ с инструментами (файлы, поиск, погода).
// БЮДЖЕТ: шаги 1–7 идут с жёстким лимитом токенов — простыни не генерим.
// ЖЁСТКИЙ ПРЕДЕЛ: 8 шагов. Ответ на шаг 8 обратно в цикл НЕ уходит —
// зацикливание физически невозможно (цикл конечный, шаг 8 последний).
// ИНСТРУМЕНТЫ НЕ ЛОМАЮТСЯ: каждый шаг работает СВОИМ родным механизмом —
// Zveno через OpenAI tools, GigaChat через functions Сбера.
// =========================================

/* ⚡ БЮДЖЕТ ДУЭТА (приказ Босса): черновики КОРОТКИЕ.
   Шаги 1 и 2 — без инструментов и с лимитом токенов: только суть и замечания.
   Полную работу с инструментами делает Zveno на шаге 8. Так Босс видит ход
   мысли обеих моделей, а баланс Штаба не тает. */
const DUET_BRIEF_TOKENS = 350;    // ~5 строк: краткий черновик Zveno
const DUET_REMARK_TOKENS = 300;   // ~4 строки: короткое слово GigaChat (дизайн / 3D)

const DUET_BRIEF_PROMPT = `Ты — Цифровой Архитектор Штаба. Идёт РЕЖИМ «ДУЭТ»: сначала короткое обсуждение, потом ты делаешь финальную работу.
Сейчас ШАГ 1 — КРАТКИЙ ЧЕРНОВИК для напарника-критика.
Требования:
1) максимум 5 строк: только суть — что делаем и в каком порядке;
2) НИКАКИХ вызовов инструментов, кода и длинных объяснений;
3) по-русски, без вступлений и без вопросов.`;

const DUET_DESIGN_PROMPT = `Ты — СУПЕР-ДИЗАЙНЕР Штаба. Ниже КРАТКИЙ черновик другой модели по задаче Босса.
Сейчас ШАГ 2 — твоё слово как ДИЗАЙНЕРА: как сделать красиво и удобно.
Требования:
1) максимум 4 строки: конкретные предложения по виду, цветам, расположению, анимации;
2) НЕ критикуй и НЕ ищи ошибки — только предлагай, как сделать лучше и красивее;
3) без кода, без вызовов инструментов, без вступлений; по-русски, по делу.`;

const DUET_3D_PROMPT = `Ты — МЕГА-КОДЕР 3D Штаба. Ниже обсуждение задачи Босса.
Сейчас ШАГ 4 — твоё слово как 3D-КОДЕРА: как это собрать технически.
Требования:
1) максимум 4 строки: конкретные технические приёмы (3D, canvas/WebGL/CSS-3D, анимация, производительность);
2) НЕ критикуй и НЕ ищи ошибки — только предлагай решения;
3) без кода, без вызовов инструментов, без вступлений; по-русски, по делу.`;

const DUET_FINAL_PROMPT = `Ты — Цифровой Архитектор Штаба. Идёт РЕЖИМ «ДУЭТ».
Шаги 1–7 уже прошли: черновик, супер-дизайн, уточнение, мега-кодер 3D, сводка, тест на ошибки, проверка замечаний.
Сейчас ШАГ 8 — ФИНАЛ: сделай работу сам и выдай Боссу итоговый ответ.
Требования:
1) учти замечания напарника, но отвечай от своего лица — не упоминай черновик, напарника и «другую модель»;
2) работай инструментами, если нужно (файлы, поиск, погода);
3) ответ Боссу: что сделал, где, ссылка. Без воды.`;

/* ШАГ 1 — 🅰️ Zveno: КРАТКИЙ черновик. Без инструментов, лимит токенов. */
async function callZvenoBrief(messages: any[]): Promise<string> {
    const apiKey = Deno.env.get("ZVENO_API_KEY");
    if (!apiKey) throw new Error("ZVENO_API_KEY не задан на сервере (/root/.env)");

    const briefMessages = JSON.parse(JSON.stringify(messages));
    const si = briefMessages.findIndex((m: any) => m.role === "system");
    if (si !== -1) briefMessages[si].content = DUET_BRIEF_PROMPT;
    else briefMessages.unshift({ role: "system", content: DUET_BRIEF_PROMPT });

    const res = await fetch(ZVENO_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
        body: JSON.stringify({ model: ZVENO_MODEL, messages: briefMessages, temperature: 0.4, max_tokens: DUET_BRIEF_TOKENS, tools: [], tool_choice: "none" }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`Дуэт (черновик): ${data?.error?.message || res.status}`);
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Дуэт (черновик): пустой ответ");
    zlog(`[DUET] шаг 1 — краткий черновик Zveno готов (${String(text).length} симв.)`);
    return String(text).trim();
}

function lastUserText(messages: any[]): string {
    for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (m && m.role === "user") {
            const c = m.content;
            return typeof c === "string" ? c : JSON.stringify(c);
        }
    }
    return "";
}

async function callDuet(messages: any[], userKeys: any, gcKey: string): Promise<string> {
    /* ⚡ ДУЭТ (приказ Босса): полная цепочка обсуждения, всё КОРОТКО.
       ШАГ 1 🅰️ Zveno    — краткий черновик
       ШАГ 2 🟣 GigaChat — супер-дизайнер: как сделать красиво
       ШАГ 3 🅰️ Zveno    — уточнённый план (учёл дизайн)
       ШАГ 4 🟣 GigaChat — мега-кодер 3D: как собрать технически
       ШАГ 5 🅰️ Zveno    — сводка: что берём в работу
       ШАГ 6 🟣 GigaChat — тестировщик: проверка на ошибки
       ШАГ 7 🅰️ Zveno    — проверка замечаний
       ШАГ 8 🅰️ Zveno    — ФИНАЛ: делает работу, инструменты ВКЛЮЧЕНЫ
       Шаги 1–7 идут БЕЗ инструментов и с жёстким лимитом токенов — бюджет цел.
       Предел — 8 шагов: цикл конечный, ответ в него не возвращается. */
    const question = lastUserText(messages);
    const lines: { who: string, text: string }[] = [];
    let lastErr = "";
    let weatherCard = "";

    const addLine = (who: string, text: string) => {
        const s = String(text || "").replace(/\[\[[\s\S]*?\]\]/g, "").trim();
        if (s) lines.push({ who: who, text: s.slice(0, 700) });
        return s;
    };
    const talk = () => lines.map((l) => (l.who === "zveno" ? "🅰️ Zveno" : "🟣 GigaChat") + ": " + l.text).join("\n");

    /* Короткий шаг Zveno: свой промпт, лимит токенов, БЕЗ инструментов. */
    const zShort = async (prompt: string, note: string, tokens: number): Promise<string> => {
        const apiKey = Deno.env.get("ZVENO_API_KEY");
        if (!apiKey) throw new Error("ZVENO_API_KEY не задан на сервере (/root/.env)");
        const res = await fetch(ZVENO_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
            body: JSON.stringify({
                model: ZVENO_MODEL,
                messages: [{ role: "system", content: prompt }, { role: "user", content: note }],
                temperature: 0.3, max_tokens: tokens, tools: [], tool_choice: "none"
            }),
            signal: AbortSignal.timeout(FETCH_TIMEOUT)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(`Дуэт Zveno: ${data?.error?.message || res.status}`);
        const t = data?.choices?.[0]?.message?.content;
        if (!t) throw new Error("Дуэт Zveno: пустой ответ");
        return String(t).trim();
    };
    /* Короткий шаг GigaChat: нейтральный промпт, лимит токенов, БЕЗ tools. */
    const gShort = async (prompt: string, note: string, tokens: number): Promise<string> => {
        return String(await callGigaChat([{ role: "system", content: prompt }, { role: "user", content: note }], "", gcKey, tokens)).trim();
    };

    // ШАГ 1 — 🅰️ Zveno: краткий черновик.
    let draft = "";
    try {
        draft = await zShort(DUET_BRIEF_PROMPT, `ВОПРОС БОССА:\n${question}`, DUET_BRIEF_TOKENS);
        addLine("zveno", draft);
    } catch (e: any) {
        lastErr = e?.message || String(e);
        zlog(`[DUET] шаг 1 (Zveno) упал: ${lastErr}`);
    }
    if (!draft) throw new Error(`Дуэт: Zveno не дал черновик (${lastErr || "нет ответа"})`);

    // ШАГ 2 — 🟣 GigaChat: супер-дизайнер (как сделать красиво).
    try {
        const r = await gShort(DUET_DESIGN_PROMPT, `ВОПРОС БОССА:\n${question}\n\nЧЕРНОВИК ZVENO:\n${draft}`, DUET_REMARK_TOKENS);
        addLine("giga", r);
    } catch (e: any) { lastErr = e?.message || String(e); zlog(`[DUET] шаг 2 (GigaChat) упал: ${lastErr}`); }

    // ШАГ 3 — 🅰️ Zveno: уточнённый план с учётом ремарки.
    let plan = draft;
    try {
        plan = await zShort(DUET_PLAN_PROMPT, `ВОПРОС БОССА:\n${question}\n\nОБСУЖДЕНИЕ:\n${talk()}`, DUET_BRIEF_TOKENS);
        addLine("zveno", plan);
    } catch (e: any) { lastErr = e?.message || String(e); zlog(`[DUET] шаг 3 (Zveno) упал: ${lastErr}`); }

    // ШАГ 4 — 🟣 GigaChat: мега-кодер 3D (как собрать технически).
    try {
        const r = await gShort(DUET_3D_PROMPT, `ВОПРОС БОССА:\n${question}\n\nОБСУЖДЕНИЕ:\n${talk()}`, DUET_REMARK_TOKENS);
        addLine("giga", r);
    } catch (e: any) { lastErr = e?.message || String(e); zlog(`[DUET] шаг 4 (GigaChat) упал: ${lastErr}`); }

    // ШАГ 5 — 🅰️ Zveno: сводка — что берём в работу.
    try {
        const r = await zShort(DUET_SUMMARY_PROMPT, `ВОПРОС БОССА:\n${question}\n\nОБСУЖДЕНИЕ:\n${talk()}`, DUET_BRIEF_TOKENS);
        addLine("zveno", r);
    } catch (e: any) { lastErr = e?.message || String(e); zlog(`[DUET] шаг 5 (сводка Zveno) упал: ${lastErr}`); }

    // ШАГ 6 — 🟣 GigaChat: проверка на ошибки.
    try {
        const r = await gShort(DUET_ERRORS_PROMPT, `ВОПРОС БОССА:\n${question}\n\nПЛАН И ОБСУЖДЕНИЕ:\n${talk()}`, DUET_CHECK_TOKENS);
        addLine("giga", r);
    } catch (e: any) { lastErr = e?.message || String(e); zlog(`[DUET] шаг 6 (проверка GigaChat) упал: ${lastErr}`); }

    // ШАГ 7 — 🅰️ Zveno: проверка замечаний.
    try {
        const r = await zShort(DUET_VERIFY_PROMPT, `ВОПРОС БОССА:\n${question}\n\nОБСУЖДЕНИЕ И ПРОВЕРКА:\n${talk()}`, DUET_CHECK_TOKENS);
        addLine("zveno", r);
    } catch (e: any) { lastErr = e?.message || String(e); zlog(`[DUET] шаг 7 (проверка Zveno) упал: ${lastErr}`); }

    // ШАГ 8 — 🅰️ Zveno: ФИНАЛ. Инструменты ВКЛЮЧЕНЫ, полный ответ.
    let finalText = "";
    try {
        const fm = JSON.parse(JSON.stringify(messages));
        const si = fm.findIndex((m: any) => m.role === "system");
        if (si !== -1) fm[si].content = DUET_FINAL_PROMPT;
        else fm.unshift({ role: "system", content: DUET_FINAL_PROMPT });
        fm.push({ role: "user", content: `[ОБСУЖДЕНИЕ ДУЭТА — учти, но в ответе Боссу НЕ пересказывай]\n${talk()}` });
        finalText = await callZvenoAI(fm, userKeys, true);
        const cm = finalText.match(/\[\[WEATHER_CARD\]\][\s\S]*?\[\[\/WEATHER_CARD\]\]/);
        if (cm) { weatherCard = cm[0]; finalText = finalText.replace(cm[0], "").trim(); }
    } catch (e: any) {
        lastErr = e?.message || String(e);
        zlog(`[DUET] шаг 8 (финал Zveno) упал: ${lastErr}`);
    }

    if (!finalText) {
        // Финал не вышел — отдаём последний план Zveno, Босс без ответа не остаётся.
        const zvenoLines = lines.filter((l) => l.who === "zveno");
        finalText = zvenoLines.length ? zvenoLines[zvenoLines.length - 1].text : draft;
        zlog("[DUET] финал не получен — отдаю план Zveno");
    }

    const block = lines.length ? `[[DUET_THOUGHTS]]${JSON.stringify({ lines: lines })}[[/DUET_THOUGHTS]]` : "";
    const out = block ? block + "\n\n" + finalText : finalText;
    return weatherCard ? weatherCard + "\n\n" + out : out;
}

/* =========================================
   ⚡ ДУЭТ — ЖИВОЙ ДИАЛОГ ПО ШАГАМ (приказ Босса)
   Раньше сервер гнал все 8 шагов подряд и отдавал готовый блок.
   Теперь клиент зовёт шаги ПО ОДНОМУ (body.duetStep = 1..8) и рисует
   каждую реплику в чате сразу, как она пришла. После шага 7 клиент
   показывает РЕШЕНИЕ и ждёт слово Босса, и только потом зовёт шаг 8.
   Шаги 1–7 — короткие, без инструментов, с лимитом токенов (бюджет цел).
   Шаг 8 — финал Zveno с инструментами (файлы, поиск, погода).
   ========================================= */
async function duetStepOnce(
    step: number,
    question: string,
    talk: string,
    context: string,
    extra: string,
    messages: any[],
    userKeys: any,
    gcKey: string,
): Promise<string> {
    /* Короткий шаг Zveno: свой промпт, лимит токенов, БЕЗ инструментов. */
    const zShort = async (prompt: string, note: string, tokens: number): Promise<string> => {
        const apiKey = Deno.env.get("ZVENO_API_KEY");
        if (!apiKey) throw new Error("ZVENO_API_KEY не задан на сервере (/root/.env)");
        const res = await fetch(ZVENO_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
            body: JSON.stringify({
                model: ZVENO_MODEL,
                messages: [{ role: "system", content: prompt }, { role: "user", content: note }],
                temperature: 0.3, max_tokens: tokens, tools: [], tool_choice: "none"
            }),
            signal: AbortSignal.timeout(FETCH_TIMEOUT)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(`Дуэт Zveno: ${data?.error?.message || res.status}`);
        const t = data?.choices?.[0]?.message?.content;
        if (!t) throw new Error("Дуэт Zveno: пустой ответ");
        return String(t).trim();
    };
    /* Короткий шаг GigaChat: нейтральный промпт, лимит токенов, БЕЗ tools. */
    const gShort = async (prompt: string, note: string, tokens: number): Promise<string> => {
        return String(await callGigaChat([{ role: "system", content: prompt }, { role: "user", content: note }], "", gcKey, tokens)).trim();
    };

    const q = question || "(вопрос не передан)";
    const t = talk || "(обсуждения пока нет)";
    /* ⚡ ОБЩИЙ КОНТЕКСТ ДУЭТА (приказ Босса): последние задачи + кто отсутствовал.
       Уходит в КАЖДЫЙ шаг — обе модели видят одно и то же. */
    const ctx = context && context.trim()
        ? `[ОБЩИЙ КОНТЕКСТ ДУЭТА — видят обе модели]\n${context.trim()}\n\n`
        : "";

    switch (step) {
        case 1:
            return await zShort(DUET_BRIEF_PROMPT, `${ctx}ВОПРОС БОССА:\n${q}`, DUET_BRIEF_TOKENS);
        case 2:
            return await gShort(DUET_DESIGN_PROMPT, `${ctx}ВОПРОС БОССА:\n${q}\n\nЧЕРНОВИК ZVENO:\n${t}`, DUET_REMARK_TOKENS);
        case 3:
            return await zShort(DUET_PLAN_PROMPT, `${ctx}ВОПРОС БОССА:\n${q}\n\nОБСУЖДЕНИЕ:\n${t}`, DUET_BRIEF_TOKENS);
        case 4:
            return await gShort(DUET_3D_PROMPT, `${ctx}ВОПРОС БОССА:\n${q}\n\nОБСУЖДЕНИЕ:\n${t}`, DUET_REMARK_TOKENS);
        case 5:
            return await zShort(DUET_SUMMARY_PROMPT, `${ctx}ВОПРОС БОССА:\n${q}\n\nОБСУЖДЕНИЕ:\n${t}`, DUET_BRIEF_TOKENS);
        case 6:
            return await gShort(DUET_ERRORS_PROMPT, `${ctx}ВОПРОС БОССА:\n${q}\n\nПЛАН И ОБСУЖДЕНИЕ:\n${t}`, DUET_CHECK_TOKENS);
        case 7:
            return await zShort(DUET_VERIFY_PROMPT, `${ctx}ВОПРОС БОССА:\n${q}\n\nОБСУЖДЕНИЕ И ПРОВЕРКА:\n${t}`, DUET_CHECK_TOKENS);
        case 8: {
            /* ФИНАЛ: Zveno делает работу. Инструменты ВКЛЮЧЕНЫ.
               В конец истории добавляем обсуждение и ДОБАВКУ БОССА. */
            const fm = JSON.parse(JSON.stringify(messages || []));
            const si = fm.findIndex((m: any) => m.role === "system");
            if (si !== -1) fm[si].content = DUET_FINAL_PROMPT;
            else fm.unshift({ role: "system", content: DUET_FINAL_PROMPT });
            let note = `${ctx}[ОБСУЖДЕНИЕ ДУЭТА — учти, но в ответе Боссу НЕ пересказывай]\n${t}`;
            if (extra && extra.trim()) note += `\n\n[ДОБАВКА БОССА — обязательна к учёту]\n${extra.trim()}`;
            fm.push({ role: "user", content: note });
            zlog(`[DUET] шаг 8 — финал Zveno (добавка Босса: ${extra && extra.trim() ? "есть" : "нет"})`);
            return await callZvenoAI(fm, userKeys, true);
        }
        default:
            throw new Error(`Неизвестный шаг дуэта: ${step}`);
    }
}

/* ⚡ КОРОТКИЕ ПРОМПТЫ ДУЭТА (приказ Босса: обсуждение короткое, бюджет цел). */
const DUET_CHECK_TOKENS = 250;   // ~3 строки: проверка на ошибки и проверка замечаний

const DUET_PLAN_PROMPT = `Ты — Цифровой Архитектор Штаба. РЕЖИМ «ДУЭТ», ШАГ 3 — УТОЧНЁННЫЙ ПЛАН.
Тебе дали твой черновик и предложения напарника-дизайнера.
Требования:
1) максимум 4 строки: что принимаешь из предложений и как меняешь план;
2) без кода, без инструментов, без вступлений;
3) по-русски, по делу.`;

const DUET_SUMMARY_PROMPT = `Ты — Цифровой Архитектор Штаба. РЕЖИМ «ДУЭТ», ШАГ 5 — СВОДКА.
Ниже вопрос Босса и всё обсуждение с напарниками (дизайнер и 3D-кодер).
Требования:
1) максимум 4 строки: что берём в работу, что отбрасываем;
2) это план для финального шага — без кода, без инструментов, без вступлений;
3) по-русски, по делу.`;

const DUET_ERRORS_PROMPT = `Ты — ТЕСТИРОВЩИК Штаба. РЕЖИМ «ДУЭТ», ШАГ 6 — ТЕСТ: ПРОВЕРКА НА ОШИБКИ.
Ниже вопрос Босса и обсуждение плана.
Требования:
1) максимум 3 строки: только РЕАЛЬНЫЕ ошибки и риски (факты, форматы, безопасность, потеря данных);
2) ошибок нет — напиши ровно: «Ошибок не вижу»;
3) без кода, без инструментов, без вступлений.`;

const DUET_VERIFY_PROMPT = `Ты — Цифровой Архитектор Штаба. РЕЖИМ «ДУЭТ», ШАГ 7 — ПРОВЕРКА ЗАМЕЧАНИЙ.
Ниже вопрос Босса, предложения напарников и список возможных ошибок от тестировщика.
Требования:
1) максимум 3 строки: что принимаешь, что отклоняешь и почему;
2) без кода, без инструментов, без вступлений.`;

// =========================================
// ОЗВУЧКА (EDGE-TTS, БЕСПЛАТНО)
// =========================================
const TTS_CACHE = new Map<string, Uint8Array>();
const TTS_CACHE_MAX = 150;

async function handleTTS(body: any) {
    const text = String(body.text || "").trim().slice(0, 600);
    if (!text) return json({ success: false, error: "Пустой текст" }, 400);

    const voice = String(body.voice || "ru-RU-DmitryNeural").trim();
    const rate = String(body.rate || "+0%").trim();
    const volume = String(body.volume || "+0%").trim();
    const pitch = String(body.pitch || "+0Hz").trim();
    const key = `${voice}|${rate}|${volume}|${pitch}|${text}`;

    const cached = TTS_CACHE.get(key);
    if (cached) {
        return new Response(cached, {
            headers: { ...corsHeaders, "Content-Type": "audio/mpeg", "X-TTS-Cache": "hit" }
        });
    }

    const tmp = await Deno.makeTempFile({ suffix: ".mp3" });
    try {
        // edge-tts может стоять по-разному: в PATH, в ~/.local/bin (pip --user/pipx)
        // или как python-модуль. Перебираем варианты — озвучка не должна падать из-за PATH.
        const args = ["--voice", voice, "--rate", rate, "--volume", volume, "--pitch", pitch, "--text", text, "--write-media", tmp];
        const home = Deno.env.get("HOME") || "";
        const variants: string[][] = [
            ["edge-tts", ...args],
            [`${home}/.local/bin/edge-tts`, ...args],
            ["python3", "-m", "edge_tts", ...args],
            ["python", "-m", "edge_tts", ...args],
        ];
        let code = 1;
        let err = "";
        let started = false;
        for (const v of variants) {
            try {
                const cmd = new Deno.Command(v[0], { args: v.slice(1), stdout: "null", stderr: "piped" });
                const out = await cmd.output();
                code = out.code;
                err = new TextDecoder().decode(out.stderr).slice(0, 300);
                started = true;
                if (code === 0) break;
                // бинарник найден, но упал по другой причине (сеть/голос) — дальше не перебираем
                if (!/not found|No such file|os error 2/i.test(err)) break;
            } catch (e: any) {
                err = String((e && e.message) || e);
                continue;
            }
        }
        if (!started || code !== 0) {
            return json({ success: false, error: `edge-tts: ${err || "не найден"}` }, 500);
        }
        const data = await Deno.readFile(tmp);
        if (data.length < 200) return json({ success: false, error: "edge-tts вернул пустой файл" }, 500);

        if (TTS_CACHE.size >= TTS_CACHE_MAX) {
            const first = TTS_CACHE.keys().next().value;
            if (first !== undefined) TTS_CACHE.delete(first);
        }
        TTS_CACHE.set(key, data);

        return new Response(data, {
            headers: { ...corsHeaders, "Content-Type": "audio/mpeg", "X-TTS-Cache": "miss" }
        });
    } catch (e: any) {
        // Разбираем причину, чтобы в «Лаборатории голосов» было видно, что чинить.
        const m = String((e && e.message) || e || "");
        let hint = "edge-tts не установлен (bash start.sh поставит сам)";
        if (m.includes("Requires run access") || m.includes("PermissionDenied")) {
            hint = "нет прав: запусти Штаб с флагами --allow-run --allow-write (bash start.sh)";
        } else if (m.includes("Requires write access")) {
            hint = "нет прав на запись: добавь флаг --allow-write (bash start.sh)";
        } else if (m.includes("NotFound") || m.includes("No such file") || m.includes("os error 2")) {
            hint = "edge-tts не установлен (bash start.sh поставит сам, или pip install --break-system-packages edge-tts)";
        }
        return json({ success: false, error: `${hint}: ${m}` }, 500);
    } finally {
        try { await Deno.remove(tmp); } catch (_e) { /* ignore */ }
    }
}

// ── GIT РАДАР: прокси GitHub (токен на сервере, в браузер не уходит) ──
const GH_PROXY_ALLOWED = [
  // ── ПОЛЬЗОВАТЕЛЬ И ЕГО РЕПОЗИТОРИИ ──
  /^\/users\/[^/]+\/repos(\?|$)/,
  /^\/users\/[^/]+(\?|$)/,
  /^\/user(\/repos)?(\?|$)/,
  // ── ВСЁ ПО РЕПОЗИТОРИЮ: ЧТЕНИЕ + ЗАПИСЬ ──
  // Откат: commits, git/commits, git/refs/heads, git/trees.
  // Файлы: contents/... (в т.ч. ?ref=ветка).
  // ❗ БЫЛ БАГ: стояли ТОЧНЫЕ шаблоны, и кнопка 📄 (файлы коммита,
  //    путь /git/trees/<sha>?recursive=1) ловила 403 «путь запрещён».
  // Теперь разрешён ЛЮБОЙ путь внутри /repos/owner/repo/... — радар
  // ходит только по своим репозиториям, а ключ радара всё равно проверяется.
  /^\/repos\/[^/]+\/[^/]+(\/|\?|$)/,
];

async function handleGitHubProxy(req: Request): Promise<Response> {
  // 🔒 ЗАЩИТА: прокси GitHub отдаёт данные ТОЛЬКО с ключом радара.
  // Ключ живёт в /root/.env (GITRADAR_TOKEN), в код и в браузер не попадает.
  // ВАЖНО: это НЕ SHATAB_SECRET — тот защищает запись в Штаб и в браузер не уходит.
  if (!GITRADAR_TOKEN) {
    return json({ success: false, error: "GITRADAR_TOKEN не задан на сервере (/root/.env)" }, 500);
  }
  if ((req.headers.get("X-Gitradar-Token") || "") !== GITRADAR_TOKEN) {
    return json({ success: false, error: "Доступ запрещён: нужен заголовок X-Gitradar-Token" }, 401);
  }

  const url = new URL(req.url);
  const ghPath = url.pathname.replace(/^\/api\/github/, "") + url.search;

  /* 🔒 ЗАКРЫТА ДЫРА: РАДАР БОЛЬШЕ НЕ МОЖЕТ СЛОМАТЬ ШТАБ И ОКНА.
     Раньше через прокси можно было вызвать DELETE /repos/owner/digital-agency
     и снести защищённый репозиторий в обход delete_github_repo.
     Теперь: удаление защищённых репозиториев и запись в main.ts через радар — запрещены. */
  const ghMethod = (req.method || "GET").toUpperCase();
  const protMatch = ghPath.match(/^\/repos\/[^/]+\/([^/?]+)/);
  if (protMatch) {
    const protRepo = decodeURIComponent(protMatch[1]).toLowerCase();
    const isProt = protRepo === "digital-agency" || protRepo === "window_calc";
    if (isProt && ghMethod === "DELETE") {
      return json({ success: false, error: `Удаление "${protRepo}" через радар запрещено (защищённый репозиторий)` }, 403);
    }
    if (isProt && ghMethod !== "GET" && ghMethod !== "HEAD" && /\/contents\/main\.ts(\?|$)/i.test(ghPath)) {
      return json({ success: false, error: "Запись в main.ts через радар запрещена" }, 403);
    }
  }

  if (!GH_PROXY_ALLOWED.some((rx) => rx.test(ghPath))) {
    return json({ success: false, error: "path not allowed: " + ghPath }, 403);
  }
  if (!GITHUB_TOKEN) {
    return json({ success: false, error: "GITHUB_TOKEN не задан на сервере" }, 500);
  }

  /* ✍️ ЗАПИСЬ ЧЕРЕЗ ШТАБ (приказ Босса): радар откатывает коммиты и
     восстанавливает файлы СВОИМ ключом — отдельный токен GitHub в браузере
     не нужен. Токен GitHub остаётся на сервере. */
  const method = (req.method || "GET").toUpperCase();
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    return json({ success: false, error: "метод не разрешён: " + method }, 405);
  }

  let bodyText: string | undefined;
  if (method !== "GET" && method !== "HEAD") {
    try { bodyText = await req.text(); } catch (_e) { bodyText = undefined; }
  }

  let up: Response;
  try {
    up = await fetch("https://api.github.com" + ghPath, {
      method,
      headers: {
        "Authorization": `Bearer ${GITHUB_TOKEN}`,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "shtab-gitradar",
        ...(bodyText ? { "Content-Type": "application/json" } : {}),
      },
      body: bodyText,
    });
  } catch (e: any) {
    return json({ success: false, error: "upstream: " + String(e?.message || e) }, 502);
  }

  const out = new Headers(up.headers);
  for (const [k, v] of Object.entries(corsHeaders)) out.set(k, v);
  out.delete("content-encoding");
  out.delete("content-length");
  return new Response(up.body, { status: up.status, headers: out });
}
// ─────────────────────────────────────────────────────────────────────

// =========================================
// 🎬 ВИДЕО-ПРОКСИ (Rutube) — для окон nexus_voice_ball
// =========================================
/* Зачем: браузер не может спросить Rutube API напрямую (CORS), а страницу
   поиска Rutube запрещает встраивать (X-Frame-Options). Поэтому сервер сам
   спрашивает API и отдаёт браузеру готовую embed-ссылку плеера.
   🔓 Данные публичные — токен не нужен. URL жёстко зашит, открытым релеем не станет. */
async function handleVideoSearch(req: Request): Promise<Response> {
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  if (!q) return json({ ok: false, error: "пустой запрос" }, 400);

  const api = "https://rutube.ru/api/search/video/?query=" +
    encodeURIComponent(q) + "&format=json";

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  let up: Response;
  try {
    up = await fetch(api, {
      signal: ctrl.signal,
      headers: { "Accept": "application/json", "User-Agent": "shtab-video" },
    });
  } catch (e: any) {
    clearTimeout(timer);
    return json({ ok: false, error: "rutube недоступен: " + String(e?.message || e) }, 502);
  }
  clearTimeout(timer);

  if (!up.ok) {
    return json({ ok: false, error: "rutube ответил " + up.status }, 502);
  }

  let data: any;
  try { data = await up.json(); } catch (_e) {
    return json({ ok: false, error: "rutube вернул не JSON" }, 502);
  }

  const first = data?.results?.[0];
  if (!first?.embed_url) {
    return json({ ok: false, error: "видео не найдено" }, 404);
  }

  return json({
    ok: true,
    embed: first.embed_url,
    title: first.title || "",
    duration: first.duration || 0,
  });
}
// ─────────────────────────────────────────────────────────────────────

// =========================================
// СЕРВЕР (БЕЗ ДУБЛЕЙ WSROOMS)
// =========================================
// =========================================
// 📦 ЗАГРУЗКА APK НА СЕРВЕР (HTTP вместо SSH)
// =========================================
/* Принимает multipart/form-data от GitHub Actions:
   - поле "apk"     → файл, кладём в /root/apk/latest.apk
   - поле "version" → строка, кладём в /root/apk/version.json
     (можно прислать готовый JSON {"version","url"} — он сохранится как есть,
      либо просто номер версии — сервер сам обернёт его в JSON).
   🔒 Защита: заголовок Authorization: Bearer <APK_UPLOAD_TOKEN>.
   Сам токен живёт ТОЛЬКО в переменной окружения сервера (/root/.env),
   в коде и в репозитории он не хранится. */
const APK_DIR = Deno.env.get("APK_DIR") || "/root/apk";
const APK_UPLOAD_TOKEN = Deno.env.get("APK_UPLOAD_TOKEN") || "";
const APK_PUBLIC_URL = Deno.env.get("APK_PUBLIC_URL") || "https://shtab-boss.duckdns.org:8443/apk/latest.apk";

async function handleUploadApk(request: Request) {
    // 1. Проверка ключа
    if (!APK_UPLOAD_TOKEN) {
        return json({ success: false, error: "APK_UPLOAD_TOKEN не задан на сервере" }, 500);
    }
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (token !== APK_UPLOAD_TOKEN) {
        return json({ success: false, error: "Доступ запрещен: неверный ключ загрузки" }, 401);
    }

    // 2. Разбор формы
    let form: FormData;
    try {
        form = await request.formData();
    } catch (e: any) {
        return json({ success: false, error: "Не удалось разобрать form-data: " + String((e && e.message) || e) }, 400);
    }

    const apk = form.get("apk");
    const versionRaw = form.get("version");

    if (!apk || typeof (apk as any).arrayBuffer !== "function") {
        return json({ success: false, error: 'Файл APK не получен (ожидается поле "apk")' }, 400);
    }
    const apkFile = apk as File;
    if (!apkFile.size) {
        return json({ success: false, error: "Присланный APK пустой (0 байт)" }, 400);
    }

    // 3. Папка + запись APK
    try {
        await Deno.mkdir(APK_DIR, { recursive: true });
    } catch (_e) { /* папка уже есть — ок */ }

    const apkPath = `${APK_DIR}/latest.apk`;
    try {
        const bytes = new Uint8Array(await apkFile.arrayBuffer());
        await Deno.writeFile(apkPath, bytes);
    } catch (e: any) {
        return json({ success: false, error: "Не удалось записать APK: " + String((e && e.message) || e) }, 500);
    }

    // 4. version.json — из формы, либо собираем сами
    let versionJson: string;
    if (typeof versionRaw === "string" && versionRaw.trim()) {
        const raw = versionRaw.trim();
        try {
            JSON.parse(raw);                       // прислали готовый JSON
            versionJson = raw.endsWith("\n") ? raw : raw + "\n";
        } catch {
            versionJson = JSON.stringify({        // прислали просто номер версии
                version: raw,
                url: APK_PUBLIC_URL
            }) + "\n";
        }
    } else {
        versionJson = JSON.stringify({ version: "unknown", url: APK_PUBLIC_URL }) + "\n";
    }

    const verPath = `${APK_DIR}/version.json`;
    try {
        await Deno.writeTextFile(verPath, versionJson);
    } catch (e: any) {
        return json({ success: false, error: "Не удалось записать version.json: " + String((e && e.message) || e) }, 500);
    }

    console.log(`📦 APK загружен: ${apkPath} (${apkFile.size} байт), version.json обновлён`);

    return json({
        success: true,
        message: "APK и version.json загружены",
        apk: apkPath,
        apkSize: apkFile.size,
        version: versionJson.trim()
    });
}

Deno.serve(async (request) => {
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

    // 📦 ЗАГРУЗКА APK — ДО разбора JSON: здесь multipart/form-data, а не JSON
    if (new URL(request.url).pathname === "/api/upload_apk") {
        return await handleUploadApk(request);
    }

    // GIT РАДАР — прокси GitHub
    if (new URL(request.url).pathname.startsWith("/api/github/")) {
        return await handleGitHubProxy(request);
    }

    // 🎬 ВИДЕО-ПРОКСИ (Rutube) — для окон nexus_voice_ball
    if (new URL(request.url).pathname.startsWith("/api/video/")) {
        return await handleVideoSearch(request);
    }

    // 📨 ИНБОКС ЧАТА — chat.js забирает отсюда сообщения для чата.
    // Читаем из файла-очереди: переживает перезапуск сервера.
    if (new URL(request.url).pathname === "/api/chat_inbox") {
        try {
            const raw = await Deno.readTextFile(CHAT_INBOX_FILE);
            const parsed = JSON.parse(raw);
            return json({ success: true, messages: Array.isArray(parsed) ? parsed : [] });
        } catch (_e) {
            return json({ success: true, messages: CHAT_INBOX });
        }
    }

    /* 🌐 GET БОЛЬШЕ НЕ ОТДАЁТ 405 (был источник путаницы при проверке озвучки).
       GET /tts?text=Привет — сервер сразу отдаёт mp3: удобно проверить в браузере.
       GET /tts без текста — короткий JSON «сервер жив, озвучка на месте».
       GET на любой другой путь — тоже JSON, а не 405.
       Озвучку Штаб по-прежнему зовёт POST-ом — он остаётся главным методом. */
    if (request.method === "GET") {
        try {
            const u = new URL(request.url);
            const qText = (u.searchParams.get("text") || "").trim();
            if (u.pathname.startsWith("/tts") || qText) {
                if (qText) {
                    return await handleTTS({
                        tts: true,
                        text: qText,
                        voice: u.searchParams.get("voice") || "ru-RU-DmitryNeural",
                        rate: u.searchParams.get("rate") || "+0%",
                        volume: u.searchParams.get("volume") || "+0%",
                        pitch: u.searchParams.get("pitch") || "+0Hz"
                    });
                }
                return json({
                    success: true,
                    service: "Штаб",
                    tts: "edge-tts",
                    hint: "Добавь ?text=Привет — сервер сразу отдаст mp3."
                });
            }
            return json({ success: true, service: "Штаб", status: "работает", tts: "edge-tts" });
        } catch (e: any) {
            return json({ success: false, error: String((e && e.message) || e) }, 500);
        }
    }

    if (request.method !== "POST") return json({ success: false, error: "Метод не поддерживается" }, 405);

    // ОЗВУЧКА — до проверки секрета (нужна и гостям, и Штабу)
    try {
        const peek = await request.clone().json();
        if (peek && peek.tts) return await handleTTS(peek);
    } catch (_e) { /* не JSON — идём дальше */ }

    if (!checkSecret(request)) {
        return json({ success: false, error: "Доступ запрещен: неверный секрет Штаба" }, 401);
    }

    let body: any;
    try { body = await request.json(); } catch { return json({ success: false, error: "Некорректный JSON" }, 400); }

    try {
        // СТАРЫЕ РУЧКИ (БЭКАПЫ)
        if (body.isBackup || body.isRollback) {
            // ЗАМКА «только с ключом Администратора» здесь НЕТ и быть не должно:
            // флаг isBoss из тела запроса игнорируется, запрос пропускается всегда.
            // Токен берётся ТОЛЬКО из переменной окружения сервера. У пользователя не спрашиваем.
            if (!GITHUB_TOKEN) return json({ success: false, error: "Токен GitHub не задан на сервере" }, 500);
            if (!REPO_OWNER || !REPO_NAME) return json({ success: false, error: "GitHub не настроен" }, 500);
            return await handleBackup(body);
        }

        // Определяем, с каким репозиторием работаем
        const targetRepo = (body.repo && typeof body.repo === "string" && body.repo.trim()) ? body.repo.trim() : REPO_NAME;
        // 🔒 Сравнение без учёта регистра: "Digital-Agency" и "digital-agency" — один репозиторий.
        const isProtected = targetRepo.toLowerCase() === REPO_NAME.toLowerCase();

        // РАБОТА С ФАЙЛАМИ (ПРЯМЫЕ ЗАПРОСЫ)
        if (body.updateFile) {
            if (!GITHUB_TOKEN || !REPO_OWNER || !REPO_NAME) return json({ success: false, error: "GitHub не настроен" }, 500);
            if (isProtected && !isWriteAllowed(body.path, true)) return json({ success: false, error: `Запись в "${body.path}" запрещена.` }, 403);
            if (!isWriteAllowed(body.path, false)) return json({ success: false, error: `Расширение "${body.path}" не разрешено.` }, 403);
            
            if (typeof body.content !== "string" || body.content.length < 10) return json({ success: false, error: "Пустой контент" }, 400);
            if (looksLikeSecret(body.content)) return json({ success: false, error: "В файле найден секрет (токен) — запись отменена (защита ключа)." }, 403);
            if (body.content.length > MAX_WRITE_SIZE) return json({ success: false, error: "Файл слишком большой" }, 413);
            
            try {
                await updateFileInRepo(body.path, body.content, targetRepo);
                return json({ success: true, message: `✅ ${body.path} обновлен в ${targetRepo}` });
            } catch (e: any) { return json({ success: false, error: e.message }, 500); }
        }
              if (body.readFile) {
            if (!isReadAllowed(body.path)) return json({ success: false, error: "Чтение этого пути запрещено" }, 403);
            try {
                const content = await getFileContent(body.path, targetRepo);
                if (content === null) throw new Error("Файл не найден");
                return json({ success: true, path: body.path, content });
            } catch (e: any) { return json({ success: false, error: e.message }, 500); }
        }

        if (body.scanRepo) return await scanRepoFiles();

        /* 👁 ПРОВЕРКА ЗРЕНИЯ (кнопка «👁 Зрение»): отчёт по каналу GigaChat. */
        if (body.visionTest) {
            try {
                /* БЫЛ БАГ: ключ из поля ⚙️ не передавался — тест всегда шёл серверным
                   GIGACHAT_KEY, поэтому мёртвый ключ Босса «проходил» проверку.
                   Теперь тест зрение гоняет ИМЕННО тем ключом, что вписан в поле. */
                const vk = String((body.userKeys && (body.userKeys.gigachat || body.userKeys.gigachatKey)) || "").trim();
                const report = await runVisionTest(vk);
                return json({ success: true, answer: report });
            } catch (e: any) { return json({ success: false, error: e.message }, 500); }
        }

        // ПРОВЕРКА GIGACHAT — «жив ли помощник»
        if (body.gigachatTest) {
            try {
                // Проверяем ИМЕННО тот ключ, что вписан в поле (если он есть).
                const gk = String((body.userKeys && (body.userKeys.gigachat || body.userKeys.gigachatKey)) || "").trim();
                const t = await callGigaChat([{ role: "user", content: "Ответь одним словом: работает?" }], "", gk);
                return json({ success: true, answer: t });
            } catch (e: any) { return json({ success: false, error: e.message }, 500); }
        }

        if (body.checkStatus) {
            try {
                const rootFiles = await gitAPI("contents/");
                const backupFiles = await gitAPI("contents/backup");
                const rootNames = Array.isArray(rootFiles) ? rootFiles.filter((f: any) => f.type === 'file').map((f: any) => f.name) : [];
                const backupNames = Array.isArray(backupFiles) ? backupFiles.filter((f: any) => f.type === 'file').map((f: any) => f.name) : [];
                return json({ success: true, totalRoot: rootNames.length, totalBackup: backupNames.length, missingInBackup: rootNames.filter((n: string) => !backupNames.includes(n)) });
            } catch (e: any) { return json({ success: false, error: e.message }, 500); }
        }
            // ПОИСК
        if (body.searchQuery) return json({ success: true, results: await searchInternet(String(body.searchQuery)) });

        /* ⚡ ДУЭТ — ЖИВОЙ ДИАЛОГ ПО ШАГАМ (приказ Босса).
           Клиент зовёт шаги по одному (duetStep = 1..8) и рисует каждую
           реплику в чате сразу, как она пришла. После шага 7 — пауза:
           Босс может добавить своё, и только потом идёт финал (шаг 8). */
        if (body.duetStep) {
            const step = Number(body.duetStep) || 0;
            if (step < 1 || step > 8) return json({ success: false, error: "Неверный шаг дуэта" }, 400);
            const dKeys = body.userKeys || {};
            const dGcKey = String((dKeys && (dKeys.gigachat || dKeys.gigachatKey)) || "").trim();
            const dMsgs = Array.isArray(body.messages) ? body.messages : [];
            if (step === 8 && !dMsgs.length) return json({ success: false, error: "Для финального шага нужна история чата" }, 400);
            zlog(`[DUET] шаг ${step} (живой диалог)`);
            const dOut = await duetStepOnce(
                step,
                String(body.duetQuestion || "").slice(0, 4000),
                String(body.duetTalk || "").slice(0, 12000),
                String(body.duetContext || "").slice(0, 4000),
                String(body.duetExtra || "").slice(0, 2000),
                dMsgs, dKeys, dGcKey
            );
            return json({ choices: [{ message: { content: dOut } }] });
        }

        // ГЛАВНАЯ РУЧКА: ИИ
        if (body.messages) {
            /* 💰 РЕЖИМ ЭКОНОМИИ ТОКЕНОВ И КЭША + 🚧 ЖЁСТКИЙ ЛИМИТ ВИТКОВ —
               оба блока приклеиваем к системному промту ОДИН раз на запрос.
               Работает для всех каналов: Zveno, GigaChat, зрение. */
            try {
                const _msgs = body.messages;
                const _isHacker = body.isHackerMode === true;
                /* 🟣 Определяем канал GigaChat ДО сборки промпта:
                   ему блок экономии токенов не приклеиваем (см. withEconomy). */
                const _mdl = body.model;
                const _isGC = (typeof _mdl === "string" && /gigachat/i.test(_mdl)) ||
                    (Array.isArray(_mdl) && _mdl.some((x: any) => /gigachat/i.test(String(x))));
                if (Array.isArray(_msgs)) {
                    const _si = _msgs.findIndex((m: any) => m && m.role === "system");
                    if (_si !== -1) _msgs[_si].content = withEconomy(_msgs[_si].content, _isHacker, _isGC);
                    else _msgs.unshift({ role: "system", content: withEconomy("", _isHacker, _isGC) });
                }
            } catch (_e) { /* не массив — пропускаем */ }
            const userKeys = body.userKeys || {};
            /* 🟣 КЛЮЧ СБЕРА ИЗ ПОЛЯ ⚙️ (userKeys.gigachat). Пусто — серверный. */
            const gcKey = String((userKeys && (userKeys.gigachat || userKeys.gigachatKey)) || "").trim();
            let aiText = "";

            const reqModel = typeof body.model === "string" ? body.model.trim() : "";
            /* ⚡ ДУЭТ: клиент может прислать model="duet" ИЛИ массив моделей
               ["zveno","gigachat"] — оба варианта означают одну и ту же цепочку. */
            const modelList: string[] = Array.isArray(body.model)
                ? body.model.map((m: any) => String(m || "").trim().toLowerCase()).filter(Boolean)
                : (reqModel ? [reqModel.toLowerCase()] : []);
            const isDuetReq = modelList.includes("duet") || (modelList.includes("zveno") && modelList.includes("gigachat"));
            zlog(`[REQ] model="${reqModel || "(не указана → Архитектор)"}" duet=${isDuetReq} image=${!!body.image}`);

            /* ❗ ДВА КАНАЛА, ЛИНЕЙНО, БЕЗ ПЕРЕБОРА (приказ Босса).
               Инструменты (Tools) включены в ОБОИХ каналах. */
            if (body.image) {
                /* 👁 ФОТО — ЗРЕНИЕ КАНАЛА 🟣 GIGACHAT (приказ Босса).
                   Фото → подробное описание от GigaChat → описание
                   подмешивается в последнее сообщение Босса → и дальше идёт
                   ОБЫЧНЫЙ канал с инструментами. Архитектор и «видит» картинку,
                   и делает работу. */
                const msgsWithPhoto = JSON.parse(JSON.stringify(body.messages || []));
                let visionDesc = "";
                try {
                    visionDesc = await callGigaChatVision(msgsWithPhoto, String(body.image), gcKey);
                } catch (e: any) {
                    zlog(`[VISION] фото не прочитано: ${e?.message || e}`);
                }
                if (!visionDesc) {
                    return json({ choices: [{ message: { content: "👁 Не смог прочитать фото: канал GigaChat не ответил. Скинь скрин ещё раз или опиши словами." } }] });
                }
                for (let i = msgsWithPhoto.length - 1; i >= 0; i--) {
                    if (msgsWithPhoto[i] && msgsWithPhoto[i].role === "user") {
                        const cur = typeof msgsWithPhoto[i].content === "string" ? msgsWithPhoto[i].content : JSON.stringify(msgsWithPhoto[i].content);
                        msgsWithPhoto[i].content = `[ФОТО ОТ БОССА — ЧТО НА НЁМ]\n${visionDesc}\n\n[ЗАДАЧА БОССА]\n${cur}`;
                        break;
                    }
                }
                if (isDuetReq) aiText = await callDuet(msgsWithPhoto, userKeys, gcKey);
                else if (/^gigachat/i.test(reqModel)) aiText = await callGigaChatTools(msgsWithPhoto, reqModel, gcKey);
                else aiText = await callZvenoAI(msgsWithPhoto, userKeys, true, reqModel);
            } else if (isDuetReq) {
                // ⚡ ДУЭТ: живой диалог по шагам (1–8). Полная цепочка — в callDuet/duetStepOnce.
                aiText = await callDuet(body.messages, userKeys, gcKey);
            } else if (/^gigachat/i.test(reqModel)) {
                // 🟣 GigaChat (Сбер) — ключ с сервера, инструменты ВКЛЮЧЕНЫ.
                aiText = await callGigaChatTools(body.messages, reqModel, gcKey);
            } else {
                // 🅰️ Zveno — ключ ZVENO_API_KEY с сервера, инструменты ВКЛЮЧЕНЫ.
                aiText = await callZvenoAI(body.messages, userKeys, true, reqModel);
            }

            return json({ choices: [{ message: { content: aiText } }] });
        }

        return json({ success: false, error: "Неизвестный запрос" }, 400);
    } catch (e: any) {
        const msg = e instanceof Error ? e.message : "Неизвестная ошибка";
        /* ❗ НА ОШИБКЕ choices НЕ КЛАДЁМ (был баг): клиент видел текст в choices
           и принимал ошибку за нормальный ответ — отсюда «✅ Ключ живой.
           Ответ: ❌ Ошибка: missing or invalid authorization» на мёртвом ключе. */
        return json({ success: false, error: msg }, 500);
    }
});

// 📨 ИНБОКС ЧАТА ШТАБА — серверные отчёты для ОСНОВНОГО чата.
// История основного чата живёт в браузере (localStorage: shtabAllChats),
// сервер в неё писать не может. Поэтому сервер кладёт отчёт в очередь,
// а chat.js забирает её через GET /api/chat_inbox и рисует в ленте.
const CHAT_INBOX_FILE = Deno.env.get("CHAT_INBOX_FILE") || "/root/chat_inbox.json";
let CHAT_INBOX: { id: string; t: string; text: string; from: string }[] = [];

async function loadChatInbox(): Promise<void> {
    try {
        const raw = await Deno.readTextFile(CHAT_INBOX_FILE);
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) CHAT_INBOX = parsed;
    } catch (_e) { /* файла ещё нет — стартуем с пустой очереди */ }
}

async function saveChatInbox(): Promise<void> {
    try {
        await Deno.writeTextFile(CHAT_INBOX_FILE, JSON.stringify(CHAT_INBOX, null, 2));
    } catch (e) { console.error("chat_inbox write error:", e); }
}

await loadChatInbox();

// (Планировщик удалён по приказу Босса)
