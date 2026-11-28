# PolyDesk

Русскоязычный терминал Polymarket с личными рабочими пространствами Supabase и подписью операций в браузерном кошельке.

Сайт: https://polydesk-ten.vercel.app
Репозиторий: https://github.com/dimaqim/polydesk

## Что сохраняется

Авторизация — Supabase Auth через официальные `@supabase/supabase-js` и `@supabase/ssr`. Кошельки, выбранные счета, группы, рынки и настройки хранятся в PostgreSQL, изолированы RLS и синхронизируются между вкладками/устройствами. Сохранение метаданных использует номер версии; чужое параллельное изменение не перезаписывается молча. Realtime дополнен лёгкой проверкой версии, когда вкладка видима.

Новый аккаунт пуст: нет вымышленных счетов, денег, рынков, заявок, позиций и истории. Добавьте публичный адрес Polymarket для просмотра или подключите управляемый кошелёк. Публичные котировки и стакан поступают из Polymarket. Реальные операции проходят через официальный `@polymarket/client`, а подпись остаётся в расширении кошелька. Приватные ключи и seed-фразы приложение не принимает и не хранит. Секреты CLOB используются только в памяти текущей сессии/проверяющего запроса и не записываются в БД.

Финансовые записи доступны пользователю только для чтения. Сервер получает балансы Polygon, позиции и статусы заявок из внешних источников; подтверждение перевода проверяется по receipt и событиям конкретного контракта pUSD. Локальный расчёт в окне проверки заявки — оценка, которая не создаёт сделок. Комиссия сети подтверждается в кошельке. Отправка ордера и его окончательный расчёт в сети происходят раздельно.

## Локальный запуск

Требуется Node.js 24. Скопируйте `.env.example` в `.env.local` и задайте ключи своего проекта. `.env.local` не коммитится.

```sh
npm ci
npm run dev
```

Production-проверка:

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm start
```

## База и настройки Auth

Проект Supabase: `azxsczwrsiqzoznraqfc`. Официальный CLI установлен как devDependency:

```sh
npx supabase login
npx supabase link --project-ref azxsczwrsiqzoznraqfc
npx supabase config diff --remote=azxsczwrsiqzoznraqfc
npx supabase config push --remote=azxsczwrsiqzoznraqfc
```

Миграции находятся в `supabase/migrations/`. Применение использует пароль из локального игнорируемого `.env.deploy.local`, полную проверку TLS и публичный CA Supabase из `supabase/certs/`. Пароль не передаётся аргументом процесса. Обязательны `SUPABASE_DB_HOST`, `SUPABASE_DB_USER`, `SUPABASE_DB_PASSWORD`. Версии и SHA-256 миграций фиксируются в `supabase_migrations.polydesk_migrations`; изменять уже применённые SQL-файлы нельзя.

```sh
npm run db:migrate
npm run test:cloud
```

`test:cloud` проверяет реальные Auth/RLS/чтение/запись двумя временными аккаунтами и удаляет их вместе с данными. `npm run test:e2e` проверяет реальные сессии и пустые страницы в Chrome; нужен локальный `.env.local`. Тестовые фикстуры в `tests/fixtures` и архив `e2e/legacy` не загружаются приложением и не заполняют БД.

Конфигурация Auth задаёт production URL, разрешённые callback, подтверждение почты и безопасную смену пароля. Массовая доставка писем требует SMTP-провайдера и квот Supabase; пароль SMTP не входит в репозиторий. Панель Agentation доступна только на localhost, её внешний MCP-сервер не является зависимостью публикуемого сайта.

## GitHub → Vercel

Vercel связан с `dimaqim/polydesk`; production-ветка — `main`. Push создаёт новую сборку и обновляет production после успешного деплоя. PR создаёт preview. GitHub Actions проверяет типы, lint, модульные тесты, сборку и отсутствие секретов в файлах. Настоящие ключи БД не нужны в GitHub Actions.

В Vercel Environment Variables настроены `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` и серверный `SUPABASE_SECRET_KEY`. Токен Vercel и пароль PostgreSQL остаются локально и не передаются браузеру. SQL-миграции применяются отдельной явной командой; обычная сборка сайта не меняет схему БД.

Дизайн описан в `DESIGN.md`; состояние проверок — `QA.md`; ограничения безопасности — `SECURITY.md`.
