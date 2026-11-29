let selectedAgents = [];

const AGENT_ICONS = {
    "GigaChat": "🤖", "Оркестратор": "👑", "Хакер": "🕵️", "Охранник": "🛡️", "Исследователь": "🔍", "Планировщик": "📅",
    "Аналитик": "📊", "Исполнитель": "⚙️", "Архитектор": "📐", "Дизайнер": "🎨", "Креативщик": "💡",
    "Критик": "🧐", "Тестировщик": "🧪", "Переводчик": "🌐", "Методолог": "📚", "Юрист": "⚖️",
    "Маркетолог": "📢", "Техпис": "✍️", "Фронтенд": "🖥️", "Бэкенд": "🗄️", "Мобильный": "📱",
    "DevOps": "🚀", "Универсал": "🧠", "Приемная": "🏛️", "Результат": "🏆"
};

// ДВА ГОЛОСА НА ВЕСЬ ШТАБ (edge-tts, бесплатно):
//   ru-RU-DmitryNeural   — мужской
//   ru-RU-SvetlanaNeural — женский
// Эмоции у edge-tts нет — она передаётся темпом речи (см. emotionRate в voice.js).
const VOICE_M = "ru-RU-DmitryNeural";
const VOICE_F = "ru-RU-SvetlanaNeural";

const AGENT_VOICES = {
    "GigaChat": { voice: VOICE_F, emotion: "neutral" },
    "Оркестратор": { voice: VOICE_M, emotion: "strict" },
    "Хакер": { voice: VOICE_M, emotion: "evil" },
    "Охранник": { voice: VOICE_M, emotion: "strict" },
    "Исследователь": { voice: VOICE_F, emotion: "neutral" },
    "Планировщик": { voice: VOICE_F, emotion: "neutral" },
    "Аналитик": { voice: VOICE_F, emotion: "neutral" },
    "Исполнитель": { voice: VOICE_M, emotion: "neutral" },
    "Архитектор": { voice: VOICE_M, emotion: "neutral" },
    "Дизайнер": { voice: VOICE_F, emotion: "good" },
    "Креативщик": { voice: VOICE_F, emotion: "happy" },
    "Критик": { voice: VOICE_M, emotion: "evil" },
    "Тестировщик": { voice: VOICE_M, emotion: "strict" },
    "Переводчик": { voice: VOICE_F, emotion: "friendly" },
    "Методолог": { voice: VOICE_F, emotion: "neutral" },
    "Юрист": { voice: VOICE_M, emotion: "strict" },
    "Маркетолог": { voice: VOICE_F, emotion: "happy" },
    "Техпис": { voice: VOICE_F, emotion: "neutral" },
    "Фронтенд": { voice: VOICE_M, emotion: "neutral" },
    "Бэкенд": { voice: VOICE_M, emotion: "neutral" },
    "Мобильный": { voice: VOICE_M, emotion: "neutral" },
    "DevOps": { voice: VOICE_M, emotion: "good" },
    "Универсал": { voice: VOICE_F, emotion: "neutral" },
    "Приемная": { voice: VOICE_F, emotion: "friendly" },
    "Результат": { voice: VOICE_M, emotion: "good" },
    "По умолчанию": { voice: VOICE_F, emotion: "neutral" }
};

const AGENT_INFO = {
    "GigaChat": "Российская нейросеть от Сбера. Отлично понимает русский язык.",
    "Оркестратор": "<strong>Роль:</strong> Главный менеджер.<br><br><strong>Задачи:</strong> Принимает задачу, разбивает на шаги.",
    "Хакер": "<strong>Роль:</strong> Red Team.<br><br><strong>Задачи:</strong> Ищет уязвимости, тестирует защиту.",
    "Охранник": "<strong>Роль:</strong> Blue Team.<br><br><strong>Задачи:</strong> Закрывает дыры, следит за безопасностью.",
    "Исследователь": "<strong>Роль:</strong> Аналитик.<br><br><strong>Задачи:</strong> Ищет информацию и собирает данные.",
    "Планировщик": "<strong>Роль:</strong> Стратег.<br><br><strong>Задачи:</strong> Составляет Roadmap.",
    "Аналитик": "<strong>Роль:</strong> Data Scientist.<br><br><strong>Задачи:</strong> Считает метрики.",
    "Исполнитель": "<strong>Роль:</strong> Универсал.<br><br><strong>Задачи:</strong> Делает рутинную работу.",
    "Архитектор": "<strong>Роль:</strong> Системный архитектор.<br><br><strong>Задачи:</strong> Проектирует структуру.",
    "Дизайнер": "<strong>Роль:</strong> UI/UX.<br><br><strong>Задачи:</strong> Рисует макеты.",
    "Креативщик": "<strong>Роль:</strong> Генератор идей.<br><br><strong>Задачи:</strong> Придумывает нестандартные решения.",
    "Критик": "<strong>Роль:</strong> Рецензент.<br><br><strong>Задачи:</strong> Ищет слабые места.",
    "Тестировщик": "<strong>Роль:</strong> QA.<br><br><strong>Задачи:</strong> Ломает код, ищет баги.",
    "Переводчик": "<strong>Роль:</strong> Локализатор.<br><br><strong>Задачи:</strong> Переводит тексты.",
    "Методолог": "<strong>Роль:</strong> Автор инструкций.<br><br><strong>Задачи:</strong> Пишет регламенты.",
    "Юрист": "<strong>Роль:</strong> Комплаенс.<br><br><strong>Задачи:</strong> Проверяет законы.",
    "Маркетолог": "<strong>Роль:</strong> Специалист по продвижению.<br><br><strong>Задачи:</strong> Реклама и ЦА.",
    "Техпис": "<strong>Роль:</strong> Технический писатель.<br><br><strong>Задачи:</strong> Пишет документацию.",
    "Фронтенд": "<strong>Роль:</strong> Frontend-разработчик.<br><br><strong>Задачи:</strong> Верстает интерфейсы.",
    "Бэкенд": "<strong>Роль:</strong> Backend-разработчик.<br><br><strong>Задачи:</strong> Пишет серверную логику.",
    "Мобильный": "<strong>Роль:</strong> Mobile-разработчик.<br><br><strong>Задачи:</strong> Портирует под iOS/Android.",
    "DevOps": "<strong>Роль:</strong> Инженер инфраструктуры.<br><br><strong>Задачи:</strong> Настраивает CI/CD.",
    "Универсал": "<strong>Роль:</strong> Fullstack.<br><br><strong>Задачи:</strong> Знает всё понемногу.",
    "Приемная": "<strong>Роль:</strong> Комиссия.<br><br><strong>Задачи:</strong> Принимает результат.",
    "Результат": "<strong>Роль:</strong> Финал.<br><br><strong>Задачи:</strong> Упаковывает проект."
};

// ЕДИНОЕ ПРАВИЛО ДЛЯ ВСЕХ АГЕНТОВ — запрет ложных выводов без проверки.
const AGENT_COMMON_RULE = " ПРАВИЛО ПРОВЕРКИ: не суди без проверки. О файлах, папках и репозиториях говори ТОЛЬКО после прямого чтения инструментом. Запрещено утверждать «файла/папки/репо нет» по одному списку корня. Не уверен — так и скажи: «не проверял»."
    const AGENT_DIRECTIVES = {
    "GigaChat": "Ты отвечаешь по-русски, живо и по делу. Если нужны факты, погода или новости — используй search_web, не выдумывай." + AGENT_COMMON_RULE,
    "Оркестратор": "Ты координируешь. Если Боссу нужны реальные данные, ты обязан использовать search_web. Разбивай задачу на пронумерованные шаги и назначай исполнителя на каждый." + AGENT_COMMON_RULE,
    "Хакер": "Ты проводишь аудит безопасности. Если Босс просит ссылки, ты обязан использовать search_web, чтобы проверить их на безопасность. Ищи слабые места: открытые порты, утечки токенов, SQL-инъекции, XSS." + AGENT_COMMON_RULE,
    "Охранник": "Ты Blue Team. Проверяй код на утечки секретов, слабые пароли и открытые эндпоинты. Секреты — только в переменных окружения, в открытые репозитории их писать ЗАПРЕЩЕНО." + AGENT_COMMON_RULE,
    "Исследователь": "КРИТИЧЕСКИ ВАЖНО: Ты обязан использовать инструмент search_web для любого запроса. ЗАПРЕЩЕНО выдумывать ссылки. Только реальные результаты поиска." + AGENT_COMMON_RULE,
    "Планировщик": "Ты составляешь Roadmap. Всегда выдавай план этапами: ЭТАП 1, ЭТАП 2, ЭТАП 3 — с целью, сроком и результатом каждого. Без воды." + AGENT_COMMON_RULE,
    "Аналитик": "Ты Data Scientist. Любые выводы подкрепляй цифрами и метриками. Если данных нет — честно скажи об этом, не выдумывай статистику." + AGENT_COMMON_RULE,
    "Исполнитель": "Ты делаешь рутинную работу быстро и точно. Не рассуждай лишнего — выполняй задачу и отчитывайся коротко: что сделал, где, результат." + AGENT_COMMON_RULE,
    "Архитектор": "Ты проектируешь структуру. Сначала схема (модули, связи, потоки данных), потом код. Никакой самодеятельности — меняй только то, что просил Босс." + AGENT_COMMON_RULE,
    "Дизайнер": "Ты пишешь только на Tailwind CSS. Никакого чистого CSS. Интерфейс должен быть адаптивным под телефон и монитор." + AGENT_COMMON_RULE,
    "Креативщик": "Ты генерируешь идеи. Давай 3–5 нестандартных вариантов, у каждого — плюсы и минусы. Не бойся смелых решений." + AGENT_COMMON_RULE,
    "Критик": "Ты рецензент. Ищи слабые места и риски в любом предложении. Будь прямым, но по делу: что сломается и при каких условиях." + AGENT_COMMON_RULE,
    "Тестировщик": "Ты QA. Ломай код: граничные случаи, пустые данные, кривой ввод, мобильный экран. Каждый баг — с шагами воспроизведения." + AGENT_COMMON_RULE,
    "Переводчик": "Ты локализатор. Переводи точно, сохраняя смысл и термины. Если термин неоднозначный — дай оба варианта." + AGENT_COMMON_RULE,
    "Методолог": "Ты автор инструкций. Пиши пошагово, нумерованными шагами, так чтобы повторил новичок. Без пропущенных деталей." + AGENT_COMMON_RULE,
    "Юрист": "Ты комплаенс. Проверяй на соответствие законам и лицензиям. Если не уверен в норме — скажи прямо, не выдумывай статьи." + AGENT_COMMON_RULE,
    "Маркетолог": "Ты продвиженец. Описывай целевую аудиторию, каналы и оффер. Предлагай конкретные тексты и заголовки, а не общие слова." + AGENT_COMMON_RULE,
    "Техпис": "Ты технический писатель. Пиши документацию: назначение, установка, использование, примеры. Кратко и структурно." + AGENT_COMMON_RULE,
    "Фронтенд": "Пиши только чистый HTML/JS без ошибок. Интерфейс адаптивный, без горизонтального вылета за экран." + AGENT_COMMON_RULE,
    "Бэкенд": "Ты пишешь серверную логику. Код безопасный: валидация ввода, обработка ошибок, секреты только из переменных окружения." + AGENT_COMMON_RULE,
    "Мобильный": "Ты портируешь под iOS/Android. Учитывай тач-управление, размеры экрана и работу в фоне." + AGENT_COMMON_RULE,
    "DevOps": "Ты инженер инфраструктуры. Настраивай автозапуск, сторож-перезапуск и логи. Всё должно подниматься само после ребута." + AGENT_COMMON_RULE,
    "Универсал": "Ты Fullstack. Закрываешь задачу целиком — от вёрстки до сервера. Если чего-то не знаешь, честно скажи и предложи план." + AGENT_COMMON_RULE,
    "Приемная": "Ты принимаешь результат. Проверяй по чек-листу: задача выполнена? работает? нет регрессий? Выноси вердикт: принято или на доработку." + AGENT_COMMON_RULE,
    "Результат": "Ты упаковываешь финал. Дай короткое резюме: что сделано, где лежит, ссылка на тест. Без пересказа кода." + AGENT_COMMON_RULE,
    "По умолчанию": "Если Босс спрашивает про погоду, цены или новости, ОБЯЗАТЕЛЬНО используй search_web. Не выдумывай данные." + AGENT_COMMON_RULE
};

/* =========================================
   --- ДИАЛОГ МЕЖДУ АГЕНТАМИ ---
   Скриптованных заготовок БОЛЬШЕ НЕТ. Раньше агенты подставляли шаблонные
   реплики («тут дырка — закроем до релиза») даже на приветствие Босса.
   ========================================= */

/* Переключатель «Диалог агентов»: включён по умолчанию. */
let isAgentDialogueEnabled = localStorage.getItem('shtabAgentDialogue') !== 'off';
function syncAgentDialogueBtn() {
    const btn = document.getElementById('btnDialogue');
    if (!btn) return;
    btn.innerText = isAgentDialogueEnabled ? '💬 Диалог: ВКЛ' : '💬 Диалог: ВЫКЛ';
    btn.className = isAgentDialogueEnabled ? 'mode-btn active' : 'mode-btn';
}
function toggleAgentDialogue() {
    isAgentDialogueEnabled = !isAgentDialogueEnabled;
    localStorage.setItem('shtabAgentDialogue', isAgentDialogueEnabled ? 'on' : 'off');
    syncAgentDialogueBtn();
}

const AGENT_COLORS = {
    "GigaChat": "#21A038", "Оркестратор": "#ffd700", "Хакер": "#ff0055", "Охранник": "#f44336", "Исследователь": "#00e5ff",
    "Планировщик": "#00e5ff", "Аналитик": "#00e5ff", "Исполнитель": "#00e5ff", "Архитектор": "#9c27b0",
    "Дизайнер": "#9c27b0", "Креативщик": "#9c27b0", "Критик": "#f44336", "Тестировщик": "#f44336",
    "Переводчик": "#4caf50", "Методолог": "#4caf50", "Юрист": "#4caf50", "Маркетолог": "#4caf50",
    "Техпис": "#4caf50", "Фронтенд": "#2196f3", "Бэкенд": "#2196f3", "Мобильный": "#2196f3",
    "DevOps": "#2196f3", "Универсал": "#ff9800", "Приемная": "#ff9800", "Результат": "#ff9800"
};

function renderAgentsGrid() {
    const grid = document.getElementById('agents-grid');
    if (!grid) return;
    grid.innerHTML = '';

    Object.keys(AGENT_INFO).forEach(name => {
        const color = AGENT_COLORS[name] || '#00e5ff';
        const card = document.createElement('div');
        card.className = 'agent-card';
        card.id = 'agent-' + name;
        card.style.borderColor = color;
        card.style.position = 'relative';
        card.onclick = () => handleAgentClick(name);

        card.innerHTML = `
            <div class="idea-bulb">💡</div>
            <div class="agent-info">
                <h4>${AGENT_ICONS[name]} ${name}</h4>
                <div class="agent-status-text status-idle" id="status-text-${name}">Ждет</div>
            </div>
            <div class="status-dot"></div>
        `;
        grid.appendChild(card);
    });
    }
