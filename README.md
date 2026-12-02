# Трекер калорій (хмарна версія)

Node.js + Express + SQLite. Акаунти, REST API, дані зберігаються на сервері.

## Запуск локально
    npm install
    npm start          # http://localhost:3000

## Docker
    docker build -t calorie-cloud .
    docker run -p 8080:8080 -e JWT_SECRET="$(openssl rand -hex 32)" -v calorie-data:/data calorie-cloud

## Змінні середовища
- `JWT_SECRET`: обов’язкова у production, довгий випадковий рядок
- `PORT`: порт (за замовчуванням 3000)
- `DATA_DIR`: де лежить база SQLite (у Docker: `/data`)

## Деплой
Підійде будь-який хостинг контейнерів (Fly.io, Render, Railway, Cloud Run з томом тощо).
Потрібні: постійний диск, змонтований у `DATA_DIR`, змінна `JWT_SECRET` і HTTPS.
SQLite підходить для одного екземпляра. Для кількох екземплярів замініть її на PostgreSQL.
Перевірка стану: `GET /health`.

## API
- `POST /api/register`, `POST /api/login`: `{email, password}` → `{token}`
- `GET /api/me`, `PUT /api/goal`: профіль і денна ціль
- `GET /api/entries?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `POST /api/entries`: `{date, name, meal, kcal}`
- `DELETE /api/entries/:id`
Усі, окрім register, login і health, потребують заголовка `Authorization: Bearer <token>`.
