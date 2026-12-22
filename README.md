# По душам

Карточки для разговоров: рядом за чаем или письмами на расстоянии.

- `index.html`, `app.js`, `style.css`…: само приложение. Сборка не нужна.
- `db/schema.sql`: база целиком, для нового проекта Supabase.
- `data.js`: вопросы. Новые добавляются только в конец списка темы.
- `test/`: проверки на настоящем Postgres и в браузере.

## Запуск

1. Создать новый проект Supabase, открыть SQL Editor и выполнить `db/schema.sql`.
2. Authentication → включить Anonymous sign-ins (вход по одному имени).
3. Вписать адрес проекта и публичный ключ (publishable / anon) в `config.js`. Секретный ключ туда нельзя.
4. GitHub Pages: Settings → Pages → Deploy from a branch → main, / (root).

## Проверка

`DB=postgres://… node test/db.mjs` и `DB=postgres://… node test/e2e.mjs`. База из `DB` стирается, нужна отдельная пустая.
