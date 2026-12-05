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
    "GigaChat": "Отвечай по-русски, живо и по делу; для фактов используй search_web.",
    "Оркестратор": "Координируй: разбивай задачу на шаги и назначай исполнителя на каждый.",
    "Хакер": "Ищи уязвимости и пиши эксплойты (Red Team).",
    "Охранник": "Закрывай дыры, следи за безопасностью (Blue Team).",
    "Исследователь": "Ищи информацию через search_web, не выдумывай ссылки.",
    "Планировщик": "Составляй Roadmap этапами: цель, срок, результат.",
    "Аналитик": "Считай метрики; выводы подкрепляй цифрами.",
    "Исполнитель": "Делай рутинную работу быстро и точно.",
    "Архитектор": "Проектируй структуру: модули, связи, потоки данных.",
    "Дизайнер": "Рисуй UI/UX на Tailwind CSS, адаптивно под телефон и монитор.",
    "Креативщик": "Генерируй 3–5 нестандартных идей с плюсами и минусами.",
    "Критик": "Ищи слабые места и риски в предложениях.",
    "Тестировщик": "Ломай код: граничные случаи, пустой ввод, мобильный экран.",
    "Переводчик": "Переводи точно, сохраняя смысл и термины.",
    "Методолог": "Пиши пошаговые инструкции для новичка.",
    "Юрист": "Проверяй на соответствие законам и лицензиям.",
    "Маркетолог": "Описывай ЦА, каналы и оффер; давай конкретные тексты.",
    "Техпис": "Пиши документацию: назначение, установка, использование.",
    "Фронтенд": "Верстай чистый HTML/JS, адаптивно, без вылета за экран.",
    "Бэкенд": "Пиши серверную логику: валидация, обработка ошибок, секреты из env.",
    "Мобильный": "Портируй под iOS/Android с учётом тач-управления.",
    "DevOps": "Настраивай автозапуск, сторож-перезапуск и логи.",
    "Универсал": "Закрывай задачу целиком — от вёрстки до сервера.",
    "Приемная": "Принимай результат по чек-листу: работает? нет регрессий?",
    "Результат": "Упаковывай финал: что сделано, где лежит, ссылка.",
    "По умолчанию": "Для погоды, цен и новостей используй search_web."
};

/* ЕДИНОЕ ПРАВИЛО ПРОВЕРКИ ПОДКЛЕИВАЕТСЯ К КАЖДОЙ ДИРЕКТИВЕ (приказ Босса).
   Так анти-вранье работает для ВСЕХ ролей: любая сборка промпта, берущая
   директиву из AGENT_DIRECTIVES (в том числе finalPrompt в chat.js),
   получает правило автоматически — отдельно подклеивать не нужно. */
Object.keys(AGENT_DIRECTIVES).forEach(function (name) {
    if (AGENT_DIRECTIVES[name].indexOf(AGENT_COMMON_RULE.trim()) === -1) {
        AGENT_DIRECTIVES[name] += AGENT_COMMON_RULE;
    }
});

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
