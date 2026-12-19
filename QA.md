# Проверка выпуска 19 декабря 2026

- Typecheck, ESLint без предупреждений, 191 unit test и production build проходят.
- Пять desktop browser scenarios прошли: Auth и same-origin; девять пустых страниц в обеих темах на 1512/1280/1024; Supabase/Realtime и запрет подделки баланса; различение USDC/USDC.e и сохранение черновика перевода; компактная торговля и восстановление черновика.
- В торговой проверке: начальная сумма 0; открытие проверки рыночной заявки без отправки; выбор исхода и лимитной цены; кнопка проверки видима на трёх desktop ширинах; цена/сумма/ссылка сохранены после reload и мгновенного reload; восстановление с сервера в новом чистом browser context без localStorage; custom dropdown, фокус, Escape, tooltip; axe без нарушений. Мобильная версия в этом выпуске не проверялась по просьбе пользователя.
- Транспортное ограничение тестового Mac: прямой Gamma API не устанавливает TLS/TCP соединение. Старый live-fallback e2e не прошёл из-за этого внешнего ограничения. Для проверки текущей формы использована настоящая метадата через production /api/markets и отдельная явная имитация пропавшего потока. Это не проверка реального исполнения или доступности прямого Gamma с Mac.
- Unit regression проверяет реальный состав вызова SDK: maxPrice 0.7599 при tick 0.01 округляется внутрь до 0.75; sell-граница округляется вверх; нет отправки в пустой стакан; квитанция принятой заявки не теряется при сбое чтения. Проверены отложенное сохранение, transient retry, revision rebase, защита состояния после logout, журнал номеров принятых заявок и запрет атрибуции чужой заявки.
- Тесты используют одноразовые отдельные Auth/workspace записи в подтверждённом проекте Supabase и очищают их. Счета пользователя, деньги, гранты и Relayer API keys не изменяются. Реальные ставки и переводы не выполнялись. Схема БД не менялась.

Предыдущий отчёт ниже относится к исторической версии.

---

# PolyDesk — проверка текущей версии

28 ноября 2026. Эта версия учитывает последние правки пользователя и заменяет прежний отчёт о девяти разделах и Manrope.

## Выполнено

- Весь интерфейс переведён на русский: меню, фильтры, статусы, ошибки, подтверждения, подписи графиков и доступные имена. Суммы/даты ru-RU, время Europe/Kyiv. Технические enum/ID в сохранённых данных остаются стабильными.
- Шрифт заменён на локальный Golos Text с кириллицей. Основной текст 14px, важные финансовые подписи увеличены; мелкие вспомогательные роли минимум 12px. Общий компонент SummaryCards используется в кошельках, заявках, позициях и переводах.
- Удалены автоматизация, руководство, подзаголовки страниц, Quick trade из обзора и повторяющиеся demo/виртуальные подписи. Обзор заново выровнен по сетке 12 колонок, реестр занимает всю ширину.
- Переводы организованы в три шага с отдельным итогом. Выбранное направление имеет фиолетовую заливку, радиоиндикатор и иконку. История находится ниже на всю ширину.
- В торговой форме кошельки, галочки и индивидуальные суммы видны сразу. Изменение одной суммы сохраняет остальные; можно переключаться между per-wallet, общим бюджетом, процентом доступного и ручным распределением. Выбор кошельков больше не открывает отдельное окно.
- Рынки можно искать, удалять после подтверждения и возвращать открытием ссылки. Позиции/заявки/история не удаляются. Колонка меняет ширину мышью и клавиатурой, ширина сохраняется.
- Принимаются /event/, /market/, /sports/, /esports/ и локализованные варианты. Обе присланные CS2-ссылки реально проверены через публичные Gamma/CLOB API; первая вернула 5 рынков, вторая 4. По умолчанию открывается основной матч. Оба события дополнительно импортированы через интерфейс в существующей вкладке Chrome пользователя; прежние данные сохранены, в каталоге появилось 9 рынков этих событий. В списке доступны карты, тотал и другие рынки события; для выбранного исхода загружаются доступные стакан и история.
- Изображения событий берутся из Polymarket; буквенные заглушки заменены тематическими Lucide SVG, которые также служат fallback при ошибке изображения.
- Все списки используют Radix Select в стилистике сайта: клавиатура, фокус, скролл, typeahead, selected indicator, темы и mobile. Открытый список делает фон inert и восстанавливает его при закрытии.
- В карточку портфеля встроен присланный ShaderBackground (21st.dev Mesh drift). Палитры заданы явно, без разбора минифицированного CSS; исправлена причина жёлтого/оранжевого фона и смешивания тем. Лимит 240000 пикселей/30 fps, пауза вне экрана/вкладки, статичный reduced motion и CSS fallback.
- Логотип TradingView внутри всех графиков выключен. Атрибуция, ссылка и лицензия находятся в Настройки → О программе; официальный NOTICE сохранён в public/licenses.
- Исправлена вызвавшая падение кошельков ошибка `children is not defined` в Status. TypeScript, lint и браузерные проверки проходят для актуальной сборки.

## Проверки

`npm run typecheck`, `npm run lint`, `npm test`, `npm run build` — успешно. Domain/API: **43/43** (после исправления live/upcoming).

`npm run test:e2e` — **44/44**, полный прогон production-сборки завершён успешно за 1,8 минуты.

Браузер: установленный Google Chrome, production-сервер на localhost:3000. Матрица: восемь разделов × обе темы × 320/360/375/390/428/768/1024/1280/1440/1600/1920 px — 176 проверок страниц на переполнение и ошибки JS/console. Axe WCAG 2 A/AA + 2.1 AA: 32 состояния страниц при 390/1440, дополнительно 3 открытых списка, в том числе внутри мобильной торговой панели. Keyboard/reduced-motion, точные shader uniforms после четырёх смен темы, статичность карточки при reduced motion, cancel/replace, fills/reservations, funding roundtrip, exits, import/reset, 50 кошельков, открытые allocations, подтверждение удаления/восстановление рынка и keyboard/pointer resize проверяются отдельными сценариями.

Прежний полный прогон выявил две реальные мобильные проблемы: переполнение шапки Funding на 320px и скрытые старым CSS названия рынков. Удалена лишняя вторичная кнопка из шапки, восстановлен текст рынка, кнопкам дано явное доступное имя. После этих исправлений повторно прошли все 44 сценария, включая торговлю, переводы и полную матрицу размеров.

Снятые до последнего изменения шрифта образцы карточки дали минимальный измеренный контраст по 172 фоновым точкам на тему: тёмная основная/вторичная/метаданные/прибыль — 11.87/6.38/5.79/7.07; светлая — 14.75/5.94/5.27/5.53. Это выборочная проверка снимка, не сертификация всей анимации. Повторные переключения темы дополнительно проверены по фактическим цветовым uniform WebGL. Итоговая автоматическая проверка страниц учитывает актуальные темы и шрифт.

## Снимки

Актуальные изображения финального браузерного прогона:

- [Обзор, тёмная тема, desktop](qa/overview-dark-1440.png)
- [Обзор, светлая тема, desktop](qa/overview-light-1440.png)
- [Торговля, desktop](qa/trade-dark-1440.png)
- [Переводы, светлая тема](qa/funding-light-1440.png)
- [Кошельки, светлая тема](qa/wallets-light-1440.png)
- [Позиции, тёмная тема](qa/positions-dark-1440.png)
- [Обзор, mobile](qa/overview-light-390.png)
- [Торговля, mobile](qa/trade-light-390.png)
- [Карточка портфеля Dark](qa/ru-capital-dark.png), [Light](qa/ru-capital-light.png)

Все восемь разделов сняты в двух темах на 390/1440. `before-*`, `audit-*`, `new-*`, `redesign-*`, `shader-current-*` и debug/overflow-снимки — промежуточные артефакты, не финальный результат.

## Инструменты и практические границы

Реально применены interface-design (контракт и компоненты), better-accessibility (списки, focus/inert/keyboard, Axe), better-colors (палитры/контраст), UI Craft (учёт пользовательских поправок, иерархия и review), Vercel React Best Practices (границы клиентского состояния/рендеринг), Playwright. Ранее установленные навыки остаются в .agents/skills; их наличие не означает новый полный canon/scanner pass. Новая версия не заявляет независимую агентскую сертификацию, полный screen-reader аудит или verified canon pass.

Зависимости и атрибуция перечислены в THIRD_PARTY.md. Paper Shaders и Manrope заменены, их runtime-пакеты удалены. Реальные котировки читаются без авторизации; кошельки, исполнения и переводы остаются локальными. Закрытый рынок корректно ограничивает новые заявки; отсутствующие история/стакан/объём обозначены явно. Физический iPhone/Safari/WebKit вручную не проверялись — mobile проверен в Chrome по заданным viewport. Состояние каждого браузера отдельное. Коммитов, push, deploy, подключений аккаунтов, ключей или блокчейн-транзакций не было.


## Исправление загрузки live/upcoming, 28 ноября

Повторно воспроизведён HTTP 502 для cs2-maybe-lt-2026-11-28. В серверном журнале — UND_ERR_CONNECT_TIMEOUT. Часть CDN-адресов отвечала, другие зависали на TCP/TLS; прежний пул мог снова выбирать один адрес. public-http.ts перебирает до четырёх разных DNS-адресов с ограниченным временем каждой попытки, без фиксации IP и без отключения TLS/SNI. Ответ 404 не повторяется как транспортная ошибка; временные 5xx повторяются.

Статусы матча Live/Upcoming/Ended отделены от Open/Closed и acceptingOrders. Спортивный рынок, который API продолжает принимать, не закрывается по плановой дате. Явно закрытые и истёкшие короткие криптоинтервалы остаются закрытыми; приостановленный приём заявок блокирует исполнение и имеет отдельную подпись. При наличии обеих сторон свежего стакана отображаемая цена открытого рынка берётся из midpoint; расчётные 0/1 закрытых исходов сохраняются.

Выбранный публичный рынок обновляется каждые 15 секунд, пока страница видима. Запросы отменяются при уходе/смене рынка, не перекрывают ручное открытие и не сбрасывают введённую лимитную цену. Неудавшееся автообновление оставляет последние данные с явным сообщением. Это polling, не WebSocket-поток.

На новой production-сборке обе реальные ссылки вернули HTTP 200: maybe — Lunacy Team — 4 рынка, Upcoming/acceptingOrders=true, начало 28 ноября 20:00 по Киеву; MOUZ NXT — Honvéd — 5 рынков, Live/acceptingOrders=true. Статусы зафиксированы в момент проверки около 19:44 по Киеву и могут измениться. В существующей вкладке Chrome ссылка maybe открыта через форму, видны старт, котировки, история и стакан.

Повторный полный браузерный прогон после изменений: **44/44**, 1,8 минуты. Проверки typecheck/lint/build успешны. Дополнительный сценарий автоматического перехода Soon → Live, сохранения ручной лимитной цены и приостановки заявок прошёл отдельно: **1/1** (итого 45 браузерных сценариев). В видимой вкладке Chrome также подтверждено реальное фоновое обновление времени данных с 19:44 до 19:46, введённая цена 0.37 сохранилась; после проверки форма возвращена к прежнему типу «Рыночная».

Поля API сверены с [официальной схемой события](https://docs.polymarket.com/api-reference/events/get-event-by-slug).


## Прямой WebSocket и Agentation — актуальная версия

Эта секция заменяет описание 15-секундного polling выше.

Котировки и стакан выбранного публичного рынка поступают через `wss://ws-subscriptions-clob.polymarket.com/ws/market`, подписка по сохранённым tokenId обоих исходов. Полные снимки и изменения отдельных уровней обрабатываются последовательно; нулевой размер удаляет уровень. Полная глубина хранится отдельно от первых 100 отображаемых уровней. Игнорируются посторонние токены, некорректные значения и старые сообщения; после переподключения дельты не принимаются до нового полного снимка. В интерфейсе пакеты объединяются на 80 мс. Есть heartbeat PING/PONG, тайм-аут первичной синхронизации, проверка зависшего соединения, ограниченный backoff и восстановление при online/visibility. Статусы: подключение / прямой поток / восстановление / offline. В минутном REST-запросе обновляются сведения о событии; свежий стакан и история потока сохраняются. Закрытые рынки не опрашиваются автоматически.

Обновления меняют только данные рынка. Они не трогают суммы, индивидуальные распределения, кошельки, тип/цену заявки, заявки и балансы. Запись котировок в localStorage объединена с задержкой 5 секунд. График сохраняет масштаб; подгонка происходит при смене рынка/исхода/периода или вручную. Разрешение рынка прекращает поток и блокирует новые заявки, оставляя черновик.

На реальном CLOB-сокете получены два снимка стакана maybe — Lunacy Team (42/54 и 54/42 уровней). В видимой вкладке Chrome подтверждён прямой поток MOUZ NXT — Honvéd, отметка данных 19:59:52 по Киеву.

Agentation 3.1.2 включён на desktop в локальной production-сборке. MCP 1.3.2 работает на loopback `127.0.0.1:4747` с явным CORS origin allowlist и хранилищем в памяти, без чтения старой базы ~/.agentation. Браузер сохраняет заметки локально. Проверена аннотация через UI; панель показывает MCP Connected. После запрета общего списка сессий проверка использовала только ID текущей страницы PolyDesk, взятый из DOM. Через agentation_get_session получены шесть реальных пользовательских замечаний на Обзоре; общий список не читался. Замечания остаются pending, их реализация в эту техническую установку не включена. На момент завершения пользователь продолжал вводить правки, поэтому открытая страница и несохранённый текст не менялись. На мобильной ширине toolbar скрыт: обнаруженное перекрытие кнопки «Готово» устранено.

Проверки typecheck, lint, build успешны; **48/48 модульных тестов**. Браузерные сценарии специально проверяют сохранение суммы/индивидуальных сумм/галочек/лимита при дельтах, новый снимок после обрыва, сохранение черновика при resolution и переход Upcoming → Live при независимом обновлении статуса. **Повторный полный браузерный прогон: 48/48, 2,0 минуты.** Сайт /trade возвращает HTTP 200, Agentation /health — ok/local. Оба сервера оставлены запущенными.

Протокол сверялся с [официальным WebSocket reference Polymarket](https://github.com/Polymarket/agent-skills/blob/main/websocket.md), интеграция — с [официальным руководством Agentation MCP](https://www.agentation.com/mcp).

## Правки по Page Feedback: обзор и переводы

Удалены меню пространства, уведомления, поиск, workspace bar, дата и кнопка «Новая сделка» на Обзоре. Шапка общая для разделов; контент поднят на освободившуюся высоту, тема и настройки доступны. Поле суммы перевода и соседний Select имеют одинаковую высоту 42px на 1512/1280/1024/768/390. Периоды используют строчные единицы с пробелом: 24 ч, 7 д, 30 д, 90 д; внутренние значения периодов не изменены.

CounterScope/CounterText используют NumberFlow для финансовых сумм, процентов, цен и счётчиков при входе страницы и изменениях. Два RAF обеспечивают первый числовой кадр перед прокруткой; анимация 420ms, reduced motion без прокрутки. Скрытый точный текст доступен AT сразу, размер резервируется. CounterText и FinancialValue memoized; форматтеры сумм/чисел кэшируются. Вводимые поля, даты, адреса и canvas-оси графика остаются обычными. Скрытые доступные подписи привязаны к собственному inline-контейнеру — устранён выход за scroll boundary таблиц на 768/1024. Общие правила summary-strip сужены до прямых label-детей, чтобы цифры наследовали размер финансового показателя, а не 12px подписи.

Исходный GLSL Mesh drift сохранён. Компиляция и отрисовка WebGL выполняются в Worker через OffscreenCanvas, а основной поток занимается интерфейсом. Подтверждено тестом, который запрещает main-thread WebGL и всё равно получает готовый shader. CSS-фон нужной палитры виден до первого кадра; canvas раскрывается после ready. Палитра и reduced motion меняются сообщениями без перекомпиляции. 160000 пикселей, 30fps, пауза вне viewport/вкладки, уничтожение worker при уходе. При неподдерживаемом Worker/OffscreenCanvas/WebGL остаётся статический фон. Готовность обоих цветов проверяется по uniform-данным, возвращаемым самим Worker; reduced-motion снимок статичен. Абсолютное отсутствие задержек на любой машине не сертифицировалось.

Видимый Chrome показал чистый Обзор и правильные подписи периодов. Снимки матрицы ждут завершения 420ms входа цифр, чтобы финальные файлы не фиксировали промежуточное вращение. Все финансовые проверки сохранены; ожидания точных фраз результатов используют доступные имена/ARIA snapshot вместо сцепления всех скрытых цифр барабана.

Неполная пометка /funding «как эта» пропущена по прямому ответу пользователя. Сессия Agentation Обзора уже не содержала аннотаций, поэтому никакие чужие или новые отметки не менялись.

**Последняя production-сборка: 51/51 браузерных сценариев прошли за 2,6 минуты; typecheck/lint/build успешны. Модульные тесты: 48/48.** Проверены все восемь разделов в обеих темах и 11 ширинах 320–1920px, дополнительно контроль геометрии переводов на 1512/1280/1024/768/390. Сайт и Agentation отвечают и оставлены запущенными. Финальные снимки QA перезаписаны после завершения анимации цифр.

## Общий фон и карточки по новому референсу — 28 ноября

Исходные VERT и FRAG побайтно совпадают с последним приложенным Mesh drift. Добавлен отдельный вариант общего фона: явная светлая лиловая / тёмная сливовая палитра, 240000 пикселей, максимум 20 fps, timeScale .12, grain .004. Карточка капитала сохраняет 160000 / 30 fps. Общий canvas живёт при клиентских переходах, не принимает pointer events; WebGL компилируется и рисуется в Worker. При hidden/reduced motion и отсутствии Worker/OffscreenCanvas/WebGL предусмотрены остановка или неподвижная CSS-палитра. Рабочие панели остаются непрозрачными.

SummaryCards объединяет четыре раздела: фактический бейдж/название, крупное табличное значение, нижняя поясняющая строка. Первая карточка — глубокий фиолетовый градиент, остальные — поверхности темы. Контраст белого основного текста на самом светлом стопе #73568d: 6.10:1; вторичный #e6dbf0 — 4.57:1. Ряды имеют общую геометрию; на узком телефоне одна колонка. Подписи CSS-карточек мобильных таблиц переведены через ru, исправлено склонение количества кошельков в бейдже переводов.

Числовые переходы сокращены с 420 до 280ms, объекты настроек и форматтеры переиспользуются. Сценарий из 20 быстрых изменений суммы проверяет последнее значение, сохранение редактируемого input и завершение всех теневых анимаций NumberFlow без очереди. Поля, идентификаторы и даты по-прежнему статичны.

Обзор показывает все кошельки (прежний slice(0,5) удалён), расчётные текущие балансы/резервы/позиции/заявки из состояния пространства. Последняя точка и заголовок графика используют текущий портфель. Storage events принимают прошедшие migrate изменения другой вкладки без обратной записи; браузерный сценарий проверяет добавление шестого кошелька и изменение суммы. Это состояние текущего пространства, не запрос балансов блокчейна. Убраны USD и footer кошельков, CTA управления оформлен как primary pill, экспорт CSV из Журнала удалён.

Снимки qa/polish-<section>-<theme>-<width>.png охватывают карточки и Обзор на 1440/1280/1024/768/390. Основная матрица qa/<section>-<theme>-<width>.png сохраняется для восьми разделов при 390/1440; общие геометрические проверки — 11 ширин 320–1920. Старые снимки без polish-префикса могут включать историю предыдущих проверок; последний полный прогон перезаписывает их актуальной версией.


## Исправление лагов переходов и счётчиков — актуальная реализация

Тяжёлая прокрутка отдельных цифр заменена CounterText с двумя обычными текстовыми слоями. Web Animations перемещает и растворяет слои за 220ms; React не обновляет число на каждом кадре, код не читает геометрию, старые анимации отменяются. Финальное доступное значение, ширина, формат ru-RU и reduced motion сохранены. Сведения о NumberFlow/280ms выше относятся к предыдущей реализации.

Сравнение одним и тем же сценарием локального Chrome 1512×827: qa/perf-before.json / qa/perf-after.json. LayoutCount при переходах: Кошельки 250→4, Заявки 175→4, Позиции 306→3, Переводы 74→4, Обзор 417→12. RecalcStyleDuration Обзора 203.9→16.1ms, внутренних узлов анимации 3232→120. Длинных задач >50ms в повторном пятистраничном замере не обнаружено. Это замер данного Chrome и нагрузки, не гарантия частоты кадров на всех устройствах. Новый браузерный тест ограничивает работу макета при переходах (<80 layouts, запас над текущими 3–12, прежняя реализация этот порог превышала).

Terminal подписан только на ready/error/toast/compact и стабильные действия; поток котировок не обновляет навигацию, общий фон и Agentation. Allocation ranking получил четыре явные колонки и фиксированную колонку процентов; устранены общие flex-правила для вложенных числовых span. На планшетных ширинах кошельки занимают весь ряд, подписи не сталкиваются с прибылью; новый тест проверяет разделение этих колонок.

Проверка неподвижности фона изолирует его от foreground/графика и Agentation: обычный screenshot отрицательного z-index слоя захватывает и верхние элементы страницы, поэтому прежнее сравнение PNG давало ложную смену фона при подгрузке графика. Скрытие foreground с сохранением геометрии подтверждает статичность самого shader при reduced motion; WebGL fallback также проверен.

**Итог финальной production-версии: 59/59 браузерных сценариев прошли за 2,2 минуты; 48/48 модульных тестов. Typecheck, lint и build успешны.** Матрица восьми разделов в двух темах 320–1920px, отдельные снимки новых карточек/Обзора на 1440/1280/1024/768/390, Axe, сохранение финансовых форм при WS, быстрые суммы, статичный reduced-motion фон, отсутствие Worker, синхронизация между вкладками и бюджет layout при переходах прошли. PolyDesk возвращает HTTP 200, Agentation health — ok/local; оба сервера оставлены запущенными. Для уже открытой production-вкладки требуется обычное обновление страницы, чтобы загрузить новый JS.

## Supabase production migration — current release

Direct official supabase-js/ssr/CLI integration. Project azxsczwrsiqzoznraqfc, schema migrations 20261128000100–20261128000300 applied and synchronized with official CLI history. Auth production site URL and callbacks configured for https://polydesk-ten.vercel.app; email confirmation remains enabled, minimum password length 10, secure password changes enabled. No management/service/database credentials are in tracked source.

Real database verification with two temporary users passed: Auth login, empty account, own read/write, cross-user isolation, denied financial writes, denied anonymous tables/RPCs and stale-version rejection. Temporary users and rows deleted. Financial snapshots are atomic service-role-only RPCs; transfer records require verified chain events. No real orders/transfers were executed in automated tests.

Current unit suite: 54 passed. Typecheck/lint/build pass. Current cloud Chrome suite: four real-auth scenarios passed (anonymous access, all eight empty pages in two themes / five widths, wallet persistence across tabs, and logout/account isolation). Thirty-two Axe states passed; no page errors after fixing theme hydration and PostgreSQL timestamp-offset parsing. The external live-market scenario is separately enabled with LIVE_MARKET_TEST=1; local network currently cannot complete TLS to gamma-api.polymarket.com, confirmed independently with Node and curl. No fixture replaces that failed upstream. Production network verification follows deployment.

The earlier 59 UI scenarios refer to the previous seeded local preview; those specs are archived under e2e/legacy and excluded from the production suite. Fixtures are test-only. npm dependency audit after removing the unused local MCP server reports zero known vulnerabilities. Agentation's React UI remains localhost-only; the published app does not include its server dependency.

## November 29 production fixes — current verification

Published event loading now restricts the custom DNS resolver to IPv4. The production failure was EADDRNOTAVAIL on an IPv6 CloudFront address; the previous four attempts never reached a usable A record. Metadata renders first, while history and books enrich in the background. Both supplied CS2 URLs and current/upcoming five-minute BTC events returned HTTP 200 from production; measured metadata requests were approximately 0.3–1.2s and first visible event approximately 0.5–1.1s in this Chrome session. These are observations, not a latency guarantee for the external API.

MetaMask connection uses EIP-6963 discovery with a legacy MetaMask fallback and requests account permission only. It does not create CLOB credentials or deploy a deposit wallet during connection. Signing uses the selected owner and Polygon; rejection and already-pending permission requests have Russian messages. Automated tests use a controlled EIP-1193 provider to verify permission cancellation/retry and persistence. Actual extension signatures and money-moving transactions remain user-confirmed and were not executed by these tests.

The entire UI uses local Montserrat variable WOFF2, including Cyrillic, with preloaded subsets, 14px body/450 weight and consistent heading weights. All eight empty pages passed Chrome layout checks in both themes at 1512/1280/1024/768/390 and 32 Axe states. Real nonempty trade layouts passed both themes at the same five widths. The live order book has keyboard-accessible 380px scroll regions and best prices first.

The quote connection first uses the public CLOB WebSocket. If the browser cannot reach it, an authenticated same-origin SSE route forwards original public upstream WebSocket frames over IPv4. It accepts only tokens belonging to the signed-in user's saved market, forwards no wallet/API credentials, closes on cancellation/backpressure, and rotates before the Vercel function deadline. Quote updates batch for 40ms; no fixed polling cadence replaces the feed. Production Chrome verification forced direct WebSocket failure, received more than two real upstream frames through SSE and preserved amount 27.35, limit 0.43 and the selected wallet. No fixture supplied the book.

Supabase Realtime now receives the current browser JWT before subscribing. Cross-tab metadata delivery passed with the version-poll fallback explicitly disabled. Current verification: 59 unit tests; five standard real-auth browser scenarios, plus two separately enabled real-upstream production scenarios. Typecheck, lint and production build passed. GitHub CI passed for commits e5272f5 and a3e5691; production auto-deployments reached READY. All temporary accounts and their workspace rows were deleted.

## Montserrat Cyrillic fallback correction

The previous computed `font-family` check was insufficient: Chrome DevTools `CSS.getPlatformFontsForNode` proved that the generated Latin face's Arial fallback captured Cyrillic before the dedicated Montserrat Cyrillic face. Disabled the generated fallbacks for both local faces, keeping the explicit Latin/Cyrillic/system stack. Actual rendered glyphs on the login heading, field label and submit button now come entirely from the custom Montserrat variable font. Added a platform-font regression test plus the same assertion for every page heading in the desktop theme matrix; computed CSS names alone are no longer considered proof.

## Event-based trading redesign — November 29

Real production CS2 events (maybe/Lunacy Team and MOUZ NXT/Honvéd) were opened together. Event boundaries, category filters, radio controls, keyboard selection, cancel-delete confirmation, exact external links and both chart legends were exercised. Actual team images loaded through the image CDN (naturalWidth > 0), rather than an SVG substitute. Both themes passed nonempty trade layout checks at 1512/1280/1024/768/390; Axe passed after waiting for finite entry animations to finish. The chart accessibility wrapper is a group so its zoom button stays accessible.

Production real-stream verification with the new radio controls still passed: the SSE fallback received multiple genuine CLOB frames and retained amount, limit price and wallet selection. No orders or transfers were submitted. The unchanged wallet provider and empty eight-page/Montserrat regression checks passed locally. Unit tests cover grouping, numeric map order, search, persisted source artwork, exact parent/child URLs and opposing handicaps with equal numeric lines. Private temporary accounts are removed after browser runs. Scores and team artwork are displayed only when source data supplies them; price histories are never inferred from a complementary outcome.

## 2026-11-29 — real-account setup and official bridge

- Official @polymarket/client pinned at 0.20.1. Deterministic owner derivations for beacon Deposit, UUPS Deposit, Safe and Proxy are checked against the SDK's own resolver. Ownership challenge rejects another user, site, signer, wallet, tampering and expiration. Logout invalidates in-flight client installation and clears owner/delegated clients.
- Native USDC funding networks are fixed to Polygon/Ethereum/Arbitrum/Base, then checked against the live official bridge asset list and minimums. Quotes are parsed and shown before a user-approved transfer. Tests reject a changed source wallet, insufficient USDC, insufficient native gas and expired quote; known hashes recover journal submission without a repeated transfer. Source USDC and trading pUSD remain distinct labels. V2 position IDs and V1 fallback both have regression tests.
- Supabase migration 20261129000100 applied through TLS and synchronized with official CLI history. Actual two-user RLS tests passed for account proofs and bridge journals: own reads only, no anonymous reads, no authenticated proof/Completed writes. Temporary users and data removed.
- Chrome checked all eight empty pages at 1512/1280/1024/768/390 in both themes, including automated accessibility checks. MetaMask permission rejection/retry and private new routes passed. One first-run test cleanup hit a transient Supabase user-deletion error; its temporary account was removed by retry, and the full affected scenario passed on re-run.
- Additional authenticated Chrome walkthrough: actual readiness read for a fresh undeployed test smart-wallet address correctly returned unverified/not approved; unverified deposit preparation and foreign-origin challenge rejected. Official supported-assets request returned four available USDC routes. Wallet setup and populated funding selection checked at all five widths in both themes, accessibility audit passed, no browser errors. No real permissions, orders or money transfers were submitted.
- 75 unit tests, typecheck, lint and production build passed before release. Public production smoke is performed after GitHub push. Real-money execution still requires the user's account-specific Relayer key, owner signatures, approvals, eligible region and available balances/gas; no such completion is inferred from these read-only checks. Withdrawals use the official Polymarket flow.

## 2026-11-29 — funding, withdrawal and wallet review

- Added owner/Relayer withdrawals through the official Bridge API, without granting withdrawal to CLOB session keys. Quotes bind a frozen Main recipient/network/token; withdrawal addresses are created only on authorization. Source receipt verification and bridge source-hash reports have independent regression tests.
- Applied append-only migration 20261129000200 and repaired official CLI history. Existing two-user RLS/Auth tests passed; no authenticated direct writes to ownership/financial journals.
- Prepared → Authorizing uses a database compare-and-set lock. A two-request authenticated Chrome check returned one 200 and one 422; an unsubmitted cancelled-signature lock could be released. Known hashes and public Relayer IDs recover status without a second transfer. Ambiguous submissions stay locked.
- MetaMask accepts an explicitly authorized signer anywhere in eth_accounts, rather than assuming the first authorized account owns every trading wallet. A visible account picker and row-level API setup CTA expose the expected signer, with no secret browser storage.
- Shared funding inputs support exact even distribution and aggregate balance/gas preflight for batch deposits. Wallet setup, distribution, withdrawal and official fallback were checked in Chrome at 1512/1280/1024/768/390 in both themes; accessibility checks passed. Six standard browser scenarios passed; temporary accounts and fixtures removed.
- Local system DNS currently cannot resolve Polymarket domains. Production was independently probed and returned 200 for supported USDC assets (four networks) and real CS2 market metadata. The user confirms Polymarket opens in their normal Chrome. The test Chrome could not read the geographic endpoint; real trading therefore remains gated by an actual browser eligibility check and the user's keys/signatures. No real transfer/order/permission was performed by tests.

## Persistent CLOB access — November 30, 2026

- Added encrypted, server-only session vault with a separate Vercel encryption secret and append-only SQL migration. Real cloud tests confirm anon/authenticated cannot directly select or insert vault records, including the owning account.
- 166 unit tests pass, including authenticated encryption/context binding, exact CLOB-only scopes, cross-user isolation, restored access after reload, logout/disconnect races, retained encrypted records on upstream failure, same-key save retries, and multi-account queue restoration before any owner prompt.
- The real local authenticated API was checked with a disposable user: no saved session returns null, responses are no-store, cross-origin requests return 403 and unrelated wallet IDs return 404. No live grant/order/transfer was submitted by tests.
- Chrome checks cover the initial-setup CTA, key-field focus, enablement with a non-submitted test string, centered dialogs and no horizontal overflow at 1440/768/390. Local Agentation-loopback connection warnings are unrelated to the deployed application.
- SDK owner-only permission listing now uses encrypted owner CLOB credentials with a signing adapter that rejects owner signatures/transactions. Delegate-order reconciliation and queues validate their exact saved grant; a private-read failure no longer blocks independently verified public balances/positions.
- The real owner must authorize and save each Deposit Wallet once. Runtime clients are cleared on logout; encrypted access intentionally survives for the next login. Revocation/expiry, a changed account binding or clearing saved access requires setup again. Polymarket matching, fees, regional eligibility, liquidity and upstream availability remain authoritative.

## Схема счетов и сохранение Main — 19 декабря 2026

Добавлена `/accounts`: владелец MetaMask, торговый адрес, восстановленная CLOB-сессия, срок с годом и отдельная история подключений. Main сохраняет только публичный адрес и пару сеть/токен; свежий баланс загружается без запросов MetaMask. При недоступном RPC настройка сохраняется, выводится ошибка с возможностью повторить чтение. В торговле и очереди исключён автоматический переход к owner-подписям при отсутствии сессии. При отказе отмены чужой session-заявки успех не подменяется.

Typecheck, lint, production build и 174 модульных теста прошли. Четыре браузерных сценария прошли: девять пустых страниц в обеих темах, фактический IBM Plex, доступность axe, сохранение Main после обновления и сбоя RPC без MetaMask, различение USDC/USDC.e. Проверена видимость «Переводы», «Журнал», «Схема счетов» на desktop 1512/1280/1024/768px. После уточнения пользователя дальнейшая ручная проверка ограничена десктопом.

Временные тестовые пользователи удалены; финансовые операции владельца не выполнялись. Наличие сохранённого ключа не подменяет проверку исполнения/зачисления.
