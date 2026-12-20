# Карта PolyDesk

Начните с этой страницы. Здесь указаны действующие точки входа, а не история редизайнов.

## Найти нужное место

| Задача | Файл |
| --- | --- |
| Меню, маршруты, общий каркас | `src/components/terminal.tsx` |
| Обзор: портфель, фильтры статистики, графики, PNG | `src/components/overview.tsx`, `statistic-chart.tsx`, `copy-statistic.ts`, `src/styles/overview.css` |
| Кошельки, поиск, добавление/удаление, карточка кошелька | `src/components/wallets.tsx` |
| Иконки как в MetaMask (Maskicon) | `src/domain/metamask-avatar.ts`, `src/components/wallet-avatar.tsx`; адрес владельца передаёт `WalletMark`, оригинал и MIT-лицензия — `public/licenses/metamask-maskicon.txt` |
| Настройка доступа: владелец, разрешения, торговые ключи | `src/components/wallet-setup.tsx`, `src/styles/wallet-setup.css` |
| Проверки подключённого окна и первичной настройки | `tests/wallet-setup-render.test.ts`, `e2e/access-controls.spec.ts`; настоящий SSR-компонент, геометрия отдельно от финансовых действий |
| Схема счетов и сортировка по номеру | `src/components/accounts.tsx`, `src/domain/account-map.ts`, `src/domain/wallet-order.ts` |
| Анимированные связи MetaMask → мост → Polymarket | `src/components/account-funding-flow.tsx` и одноимённый CSS Module |
| Торговая страница, открытие события | `src/components/trade.tsx` |
| Вкладки до 10 матчей, название/иконка, закрытие | `src/components/market-tabs.tsx`, `src/domain/trade-tabs.ts`, `src/styles/market-tabs.css` |
| Диалог добавления матча из пустого экрана или плюса | `src/components/add-match-dialog.tsx` |
| Облачные вкладки и выбранная карта события | `src/domain/trade-draft.ts`: `eventTabs`, `tabMarketIds`; сохраняются через `use-trade-draft.ts` |
| Форма покупки/продажи, предварительная проверка | `src/components/trade-composer.tsx` |
| Матч и карты в каталоге | `src/components/trade-catalog.tsx` |
| Мои ставки, вкладки и действия продажи/отмены | `src/components/bets.tsx`, `trade-activity.tsx` |
| Вкладка, открываемая ссылкой из обзора | `src/components/use-deal-tab.ts` (`#holdings`, `#orders`, `#executions`, `#journal`) |
| Таблицы заявок, текущих долей и исполнений | `src/components/deal-tables.tsx`, `src/styles/deals.css` |
| История покупок/продаж и статистика | `src/components/use-venue-executions.ts`, `src/app/api/wallets/executions/route.ts`, `supabase/migrations/20261220000300_execution_history.sql`; хранится одна запись на исполнение, диаграммы получают только агрегаты за период |
| Переводы, форма и автоматическая сверка | `src/components/bridge-funding.tsx`, `withdrawal-access.tsx`, `src/lib/bridge.ts` |
| MetaMask на телефоне: QR, подключение без расширения, отключение при выходе | `src/domain/phone-wallet.ts`, `src/components/phone-wallet-connection.tsx`, `phone-wallet-dialog.tsx`; официальный MetaMask Connect загружается по действию пользователя |
| Журнал переводов: колонки и действия | `src/components/bridge-history.tsx`, `src/styles/bridge-history.css` |
| Проверка этапов моста и фактического зачисления | `src/domain/bridge-settlement.ts`, `src/app/api/bridge/route.ts`; `BridgeCompleted` не финальный статус |
| Общая плавная подсветка строк и списков | `src/components/use-list-hover.ts`, `src/styles/list-hover.css` — один элемент на список, без React-рендера при наведении |
| Журнал — четвёртая вкладка «Моих ставок», фильтры/сортировка/карточка события | `src/components/activity.tsx`, `src/domain/activity-context.ts` |
| Кнопки, диалоги, списки, статусы | `src/components/ui.tsx`, `segmented-control.tsx`, `trade-choices.tsx` |
| Появление блоков при открытии страницы | `src/styles/page-motion.css` — CSS transform/opacity, без задержки действий |
| Прокрутка цифр при появлении/смене значения | `src/components/counter-text.tsx` — Web Animations API, без React-обновлений на каждом кадре |
| Шрифты | `src/app/layout.tsx`, четыре WOFF2 в `src/app/fonts/` |
| Токены, кнопки и состояния элементов | `src/styles/theme.css` |
| Общая читаемость и мобильная компоновка | `src/styles/readability.css` |
| Компактная форма заявки и общая прокрутка | `src/components/trade-composer.tsx`, `src/styles/trade-composer.css` |
| Унаследованная геометрия страниц | `src/styles/legacy/`; подключается только слоем `legacy` в `src/app/app.css` |
| BG_01 в карточках метрик | `src/domain/ribbon-field.ts`, `src/components/use-ribbon-field.ts`, `src/styles/metric-ribbon.css` |
| Чёрный Liquid Metal | `src/components/liquid-metal-background.tsx`, `liquid-metal-source.ts` |

## Данные и операции

| Задача | Файл |
| --- | --- |
| Состояние, загрузка, сохранение, обновление снимков | `src/domain/store.ts`, `cloud.ts`, `workspace-merge.ts` |
| Быстрая загрузка и блокировки Supabase | `supabase/migrations/20261220000100_workspace_read_and_lock_order.sql` и `20261220000200_skip_unchanged_reconciliation.sql`: чистое чтение кабинета, границы повторяющихся снимков, блокировки workspace → wallet; неизменившиеся рынки/позиции/заявки не перезаписываются. API сверки передаёт только изменённые рынки. Проверка: `node scripts/test-workspace-db.mjs` на временном пользователе |
| Расчёт доступного баланса, резерва и портфеля | `src/domain/portfolio.ts` |
| Предварительная оценка заявки; **не исполнение** | `src/domain/order-estimate.ts` |
| Реальная отправка/отмена через официальный SDK | `src/domain/live-wallet.ts` |
| Принятие заявок на нескольких счетах и защита от повторной отправки | `live-wallet.ts`, `trade-progress.ts`: максимум 4 параллельные отправки; сверка отдельно, неопределённый ответ сохраняет блокировку |
| Балансы владельцев MetaMask и смена подключений | `src/components/metamask-balance.tsx`, `src/lib/metamask-balances.ts`; перечитываются при смене адресов, без перезапуска на котировках |
| Публичные котировки: WebSocket, быстрый резерв, повторное подключение | `src/domain/market-feed.ts` |
| Разбор снимков и дельт стакана | `src/domain/market-stream.ts` |
| React-подключение подписки на матч и карты | `src/components/use-market-stream.ts` |
| Серверный SSE-резерв котировок | `src/app/api/market-stream/route.ts` |
| Цена покупки = ask, продажи = bid | `src/domain/quote-price.ts` |
| Сведения о событии Gamma и проверка URL | `src/domain/public-market.ts`, `market-url.ts` |
| Защита свежих котировок при обновлении workspace | `src/domain/live-market.ts` |
| Автообновление кошельков и внешних сделок | `src/domain/wallet-updates.ts`, `src/app/api/wallets/sync/route.ts` |
| Принятие заявки, ожидание исполнения и обновления долей | `src/domain/trade-progress.ts` |
| Торговые сессии | `src/domain/persistent-sessions.ts`, `wallet-sessions.ts`, `src/lib/trading-authority.ts` |
| Очередь при закрытой вкладке | `src/lib/background-queue-worker.ts`, `src/app/api/trade-queues/worker/route.ts` |
| Модель очереди, резерв и порядок счетов | `src/domain/background-queue.ts`, `order-queue.ts` |
| База, права, атомарные операции | `supabase/migrations/` — применённые SQL не редактировать |

Поток котировок меняет только цены и книги в памяти. Балансы, позиции и исполнения приходят из проверенных серверных снимков. Черновики сохраняются отдельно от финансов. В `order-estimate.ts` нельзя добавлять реальную отправку. Граница доверия описана в [SECURITY.md](SECURITY.md).

## Проверка и выпуск

```sh
npm run dev
npm run typecheck
npm run lint
npm test
npm run check:unused
npm run format:check
npm run build
npm run check:secrets
DESKTOP_ONLY=1 PLAYWRIGHT_BASE_URL=http://localhost:3001 npm run test:e2e -- --grep 'empty accounts render|four-account trading management'
PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test e2e/scale.spec.ts
PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test e2e/access-controls.spec.ts
```

Для браузерных тестов сначала запустите production build через `npm run start -- --port 3001`. Они используют отдельные временные Supabase Auth/workspace записи и удаляют их. Финансовые сценарии интерфейса подменяют GET-ответы; реальные покупки, продажи и отмены не выполняются.

`knip.json` настраивает проверку ссылок и зависимостей; новый неиспользуемый код должен быть удалён, а не скрыт общим исключением. В `tests/fixtures/` находятся только тестовые данные. `qa/`, локальный `ui-kit/`, `.env*`, `.deploy/`, `.vercel/` и `.agents/` не публикуются в Git. Старые версии удалённых макетов доступны в истории Git.

Публикация: `main` → Vercel → `polydesk-ten.vercel.app`. Перед push обязательны typecheck, lint, тесты, сборка и проверка секретов. Не создавайте демоданные в production и не тестируйте на деньгах пользователя.

## Правила небольших изменений

Ищите экран по таблице выше, затем его понятный `aria-label` или заголовок. Продажа и отмена живут только в `trade-activity.tsx`; таблицы не отправляют операции. История читается хуком независимо от выбранной вкладки. Блок ручного обновления на странице ставок удалён: фоновый `wallet-updates.ts` использует пользовательский поток, сверку публичных долей каждые 5 секунд и проверенные серверные снимки. Не обещайте мгновенное обновление при недоступности upstream и не подменяйте последние подтверждённые данные нулями.

Стили компонентов — в одноимённых таблице файлах. Не добавляйте новый override поверх старого для заменённого блока: удаляйте прежние селекторы. Данные для браузерной проверки разрешены только в mock GET-ответах `e2e/cloud.spec.ts`, не в приложении и не в production-базе.

Пустые состояния сделок — `NoDeals` в `deal-tables.tsx`: значок и короткая надпись без CTA. Ширины таблиц заданы в `deals.css`, длинные названия переносятся внутри первой колонки. Проверка переполнения: заполненный desktop-сценарий в `e2e/cloud.spec.ts`. Список кошельков показывает только действующие подключения; повторное добавление ранее отключённого адреса восстанавливает его через `ConnectWallet`, отдельного экрана архива нет.

Отдельного пункта журнала в меню нет. Старый `/activity` перенаправляет на `/positions#journal`; компонент `ActivityLog` встраивается без вложенной панели. Встроенные «Мои сделки» на торговле сохраняют три торговые вкладки.

Таблица кошельков прокручивается вместе со страницей; `wallet-table-slot` отвечает только за горизонтальную прокрутку. Не задавайте одновременно внешний резерв высоты под все счета и внутренний `max-height` таблицы. Начальная загрузка повторяет только временно неудавшиеся GET. Несохранённые изменения остаются в памяти и повторяются с задержкой до 30 секунд; новая сессия сбрасывает очередь. `Server-Timing` в ответе `/api/workspace` разделяет авторизацию, SQL и валидацию.
