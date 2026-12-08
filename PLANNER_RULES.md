# ПРАВИЛА ПЛАНИРОВЩИКА
1. Все новые задачи по планировщику ставятся в `_TASKS.json` с полями: id, created_at, execute_at, status (pending), task_text, target_repo.
2. Статусы задачи: pending (ждет), in_progress (в работе), success (выполнено), failed (ошибка).
3. Не ставить дубли задач. Перед добавлением проверять `_TASKS.json` через `get_tasks`.
