# Исполнение и единый обзор сделок — последнее уточнение

В торговле одновременно видны купленные доли, заявки с их статусами и последние исполнения со всего счёта Polymarket. Переключатель «Мои ставки / Заявки» внутри торговли убран. На общей странице «Мои ставки» история исполнений находится ниже долей и заявок. Исполненная покупка остаётся исполненной после последующей продажи; продажа — отдельная запись истории. Read-only `/api/wallets/executions` использует официальный SDK и кошельки текущего пользователя через RLS, читает последние 100 исполнений на счёт, показывает до 50 строк в разделе. История не превращается в вымышленные заявки и не переписывает финансовые остатки.

Отправка показывает отдельные временные этапы, а не фиктивный финансовый ордер: проверка → отправка → приём Polymarket → проверка результата. Принятый ID блокирует повторную отправку на том же счёте до применения проверенного снимка в клиенте. Принятый, но ещё не исполненный рыночный ордер отображается «Исполняется» с индикатором; история покупки не подменяет текущее владение долями.

Цвет активного выбора насыщенный: зелёный покупка, красный продажа, синий параметры/исход, фиолетовый лимитная заявка. Навигация без отдельной белой подложки; подпись продолжает круг тем же цветом. Один владелец вертикального скролла — весь блок «Разместить заявку», кошельки не перехватывают колесо. История и статусы выровнены по общей сетке.

RPC Polygon: при отсутствии своего RPC используются проверенные Tenderly, dRPC и PublicNode, ожидание одного узла 4 секунды, затем резерв. Настроенный POLYGON_RPC_URL сохраняет приоритет, но тоже имеет резерв. Ошибка всех узлов не заменяется нулевым балансом. На реальных четырёх адресах чтение нового резервного пути прошло примерно за 0,2 секунды на счёт в локальной проверке; скорость реальной отправки ставки не измерялась.

---

# Компактная торговля и навигация — актуальное уточнение

Пользователь попросил убрать верхний логотип и перенести навигацию в левую панель: на десктопе 72px, круглые ссылки 44px с Lucide-иконками, подпись раскрывается по hover/keyboard focus поверх контента без сдвига сетки. Матч и отдельные карты показаны сразу в компактной сетке, без переключателей категорий. Активные параметры синие, покупка зелёная, продажа красная, лимитная заявка сдержанно фиолетовая. Длинные статусы переносятся внутри ячейки. Задержка чтения данных — отдельное предупреждение, не утверждение о потере торгового доступа. Форма объясняет предел за долю и допуск цены, внутренние ограничения исполнения сохранены.

Исполнение: независимые проверки рынка/географии/книги и готовности/сессии выполняются параллельно, все проверки обязательны до отправки. Синхронизация останавливается после успешного ответа; фоновое обновление одного кошелька объединяется, адресные чтения отправленных заявок не объединяются. Публичные чтения API повторяются один раз после временной ошибки; торговые отправки автоматически не повторяются. Подтверждение приёма и фактическое исполнение не смешиваются. На live-рынках задержка Polymarket может сохраняться.

---

# Выбранный UI kit «Точный» — 19 декабря 2026

Пользователь выбрал «Точный» и поручил перенести его на рабочий сайт. Это актуальное оформление; исторические записи ниже не возвращают прежние градиенты, шрифты и варианты. Локальный `ui-kit/` остаётся площадкой сравнения, не частью релиза.

Onest — текст интерфейса, локальные WOFF2 для кириллицы и латиницы. По последующей просьбе пользователя цифры используют Golos Text из UI kit «Мягкий»: суммы, показатели, цены, проценты и числовые поля. IBM Plex Mono остаётся для адресов и идентификаторов. Основной текст 14px/1.5, кнопки 13px, компактные таблицы 12px, заголовки панелей 17px/600. Числовые колонки выровнены вправо с табличными разрядами. Светлая тема фиксирована: фон #f4f6f9, белые панели, текст #202736, вторичный #646f80, акцент #3159d3, граница #dce1e9. Положительный результат #227153, отрицательный #b83a48. Сводные карточки белые; цвет числа отражает знак, декоративная схема не изображает вымышленные данные.

Панели 12px, поля/кнопки 8px, основные элементы управления высотой 36px. Компактные действия в строках 28–32px. Один SegmentedControl для переключателей страниц, параметров сделки и категорий рынка: нейтральная подложка, белая активная кнопка, одинаковые фокус и клавиши стрелок/Home/End. Выпадающие списки — общие Radix-компоненты, без системного select. Статусы — компактные прямоугольные плашки с семантической Lucide-иконкой; функциональные иконки одной библиотеки. Аватары кошельков остаются цветными объёмными PNG Microsoft Fluent.

Матчи и исходы: без строки поиска, скруглённая область наведения внутри карточки, выбранный исход на светло-синем фоне. Кнопки не масштабируются при нажатии. «Как исполнить»: «Частично / Целиком», внутренние FAK/FOK сохраняются. Финансовое исполнение, серверная очередь, синхронизация, подтверждения, черновики и доступ аккаунтов не меняются этим оформлением.

Оформление задаёт `src/app/precise.css`; прежние таблицы стилей подключены через CSS-слой `legacy` в `app.css`. Новые компоненты не должны зависеть от случайного порядка старых переопределений. Проверять торговлю, раскрытые списки, фокус, модальные окна и заполненный архив кошельков на 1512, 1280 и 1024px, без реальных финансовых операций.

---

# Коррекция кошельков — 19 декабря

По прямому выбору пользователя аватары кошельков — цветные объёмные PNG-персонажи и предметы Microsoft Fluent Emoji. Никаких контурных пиктограмм или букв в рамках вместо аватаров. 50 локальных изображений закреплены по ID кошелька; редактирование имени и переходы между страницами не меняют изображение. Lucide остаётся библиотекой функциональных иконок.

Таблица кошельков: общая сетка colgroup для заголовка и строк, одинаковый правый край логотипа и числовых значений, отдельный столбец 112px для действий. «Вернуть» 96px и не выходит за ячейку. Активные и удалённые сохраняют высоту панели выбора; в архиве нет действий над активным выбором. Подсказка дополнительных сетей располагается на строке сети, не сдвигает сумму.

---

## Единый интерфейс счетов и статусов

Схема счетов показывает только активные связи. У карточек одинаковая высота и одинаковый набор строк: владелец, пополнение, адрес Polymarket, торговый доступ, действие. Архив доступен в «Кошельки → Удалённые», но не загромождает схему. Сеть Main находится в выровненной строке «Пополнение»; повторяющий текст «Запомнено» убран. В заголовках таблицы кошельков — только официальные логотипы MetaMask и Polymarket с доступными именами. Статусы имеют одинаковые компактные размеры и точку, не растягиваются на ширину ячейки. InfoTip — центрированная круглая кнопка 24px, иконка 16px, подсказка привязана к ней и ограничена экраном.

## Актуальная торговая среда

По новой просьбе пользователя график и видимый стакан убраны. Десктоп: компактный список матчей/исходов слева сверху, таблица «Мои ставки / Заявки» ниже, форма справа. Направление, тип, исход, цена и сумма закреплены над прокручиваемыми параметрами; кнопка проверки закреплена снизу. Срок, распределение и порядок отправки — открытые кнопки. Для последовательных GTC-покупок: «Все сразу / По очереди» (по умолчанию все сразу), номера и стрелки в строках аккаунтов. Следующий шаг только после полного подтверждённого исполнения; частичный ждёт. Новые очереди исполняются сервером через Supabase Cron, даже при закрытой вкладке. Подписанная заявка и её ID сохраняются до отправки; повтор после сбоя использует тот же подписанный пакет. Следующий аккаунт ждёт полного исполнения и подтверждения сделок Polymarket. Пауза останавливает следующие отправки, остановка отменяет текущую заявку.

В таблице сделок видны счёт, исход, доли, цена входа/текущая цена, изменение и оценка поступления по доступным покупателям; продажа с коротким подтверждением, отмена остатка рядом. Оценка до комиссии и перепроверяется при отправке. Нет автоматических реальных сделок ради теста. Двойной клик продажи блокируется; зарезервированные доли не продаются повторно, количество округляется вниз до 2 знаков.

Термины упрощены: MetaMask отдельно от Polymarket (официальные локальные логотипы с подписями). В MetaMask показаны только USDC/USDC.e в Polygon/Ethereum/Arbitrum/Base с явной сетью; ETH/POL/другие активы не включены. Балансы читаются по адресам владельцев batched read-only RPC, кешируются 30 секунд, неизвестные суммы не заменяются нулём. На Polymarket — денежный баланс плюс стоимость долей, отдельно «Можно поставить», «В заявках», «Прибыль / убыток».

Завершённые рынки не смешиваются с активными ставками. Их записи можно убрать в «Скрытые» и вернуть; активы, история и финансовый результат сохраняются. Итог завершённых рынков отображается среди завершённых, даже если нулевые токены ещё находятся на адресе. На цветных карточках числа белые; семантическая окраска текста используется на нейтральных поверхностях.

Референс компоновки управления сделками — TradingView Account Manager (https://www.tradingview.com/support/solutions/43000786138-what-is-the-account-manager/); данные и правила исполнения — официальный Polymarket SDK. Пользователь явно выбрал свою упрощённую среду без графика/стакана, а не копирование терминала.

---

## Актуальное оформление — декабрь 2026

По прямой просьбе пользователя: типографика пары Upscale Portal Sans — Urbanist (латиница, 100–900) и Manrope (кириллица, 200–800), локальные WOFF2 с OFL. Основной текст 14px/1.5/400, навигация 13–14px/500, заголовки панелей 18px/600, модальные заголовки 24px/600, сводные цифры 26–38px/500 с табличными разрядами. Скрытый h1 сохраняет структуру, видимый заголовок страницы не дублирует активную навигацию. Моноширинный шрифт только для адресов и ID.

Четыре карточки SummaryCards используют компактные фиолетовый/синий/бирюзовый градиенты по присланным референсам. Прибыль — зелёный, убыток — винный; направление схемы зависит от фактического знака, ноль нейтрален. Схемы декоративны, не изображают вымышленную историю доходности. Финансовые значения приходят из проверенных данных. Остальные поверхности спокойные, с тонкой серой границей.

На десктопе каталог, график/стакан и форма торговли прокручиваются независимо в пределах высоты окна. При обновлении кошельков свежие WebSocket-котировки не заменяются сохранённым снимком; настоящий пустой стакан остаётся пустым, закрытый рынок очищает уровни. Подсказки измеряют фактическую высоту, открываются рядом с кнопкой и переворачиваются у края экрана. Переводы: источник → счета/суммы → подтверждение, журнал ниже. Все восемь пунктов навигации имеют смысловые Lucide-иконки.

Предыдущие записи ниже описывают историю дизайна; актуальные решения выше имеют приоритет.

---

## Рабочая форма торговли — декабрь 2026

Компактная нейтральная панель с IBM Plex, серыми границами и явными состояниями выбора. Сверху — ссылка на событие; справа — направление, тип, исход, цена и сумма, сетка кошельков, расчёт и отдельная кнопка проверки. Кнопка не прокручивается вместе с полями. Дополнительные параметры свёрнуты. Четыре кошелька помещаются в сетку 2×2; длинный список имеет ограниченную прокрутку. Нельзя сжимать поля до нулевой высоты внутри flex-контейнера. Пояснения — единые доступные InfoTip, работающие при наведении, фокусе, клике и Escape; важные ошибки и подтверждения остаются видимыми.

Полировка использует принципы unslop by Damir Sokolovsky ([источник](https://heydamir.design/unslop), CC BY 4.0): нейтральные поверхности, ясные подписи, цвет только по смыслу. Это уточнение заменяет прежние требования к декоративным фонам, крупным отступам и шрифту Golos.

# PolyDesk — актуальная система интерфейса

Последнее направление задано пользователем 28 ноября 2026. Оно заменяет прежние требования Manrope, Quick trade на Overview и раздела Automation. Не возвращать удалённые элементы.

## Типографика и язык

Весь интерфейс на русском, включая доступные имена, состояния, ошибки, подтверждения, фильтры и периоды. Montserrat, локальные variable WOFF2 для латиницы и кириллицы, 100–900. Основное начертание 450, подзаголовки 600, заголовки 650; line-height 1.55. Основной текст 14px, важные подписи 14–16px, вспомогательные подписи минимум 12px. Заголовки страниц 30px; показатели 28–36px; капитал 44px. Табличные цифры, формат сумм и дат ru-RU, время Europe/Kyiv. Служебные enum/ID в persisted state не локализуются.

## Композиция

Восемь разделов: Обзор, Кошельки, Торговля, Заявки, Позиции, Переводы, Журнал, Настройки. Нет автоматизации в навигации, маршрутах или деталях позиций. Нет руководства, подзаголовков под названиями страниц, повторяющихся demo/виртуальных пометок и поясняющих футеров. Не заявлять о подключённых реальных аккаунтах.

Обзор: капитал занимает 4/12, график 8/12; следующая строка — кошельки 8/12 и распределение 4/12; реестр занимает 12/12. Быстрой сделки нет. На телефоне всё становится вертикальным, реестр перед распределением.

Единый компонент SummaryCards для кошельков, заявок, позиций и переводов: одна поверхность, радиусы, отступы, шкала подписей и чисел. Таблицы имеют читаемые вторичные подписи, выделение выбранных строк, hover и явные действия.

Переводы: три шага слева (направление, сумма/распределение, кошельки), итог с суммой и проверкой справа, история ниже на всю ширину. Активное направление фиолетовое с явным радиоиндикатором; отличаются также иконка и текст маршрута. Обе темы равноправны.

Торговля: изменяемая колонка «Мои рынки», график/стакан, форма. Ширина колонки меняется мышью и стрелками клавиатуры, сохраняется. Удаление рынка подтверждается; записи, необходимые позициям и истории, сохраняются, рынок скрывается из списка. Повторное открытие ссылки возвращает его. Кошельки, галочки и индивидуальные суммы сразу в форме; выбора кошельков в отдельном модальном окне нет. Редактирование одной суммы сохраняет остальные. На телефоне форма находится в торговой панели.

## Цвет, поверхности и изображения

Графитовые поверхности в тёмной теме, фарфоровые/белые в светлой, фиолетовый акцент; зелёный/красный только для финансовой семантики. 4px база, panel 14–18px, controls 10px, простор между группами. Смысловые токены в src/app/redesign.css.

Портфель использует присланный пользователем WebGL ShaderBackground (21st.dev Mesh drift), адаптированный под две явные палитры. Тёмная: #17141f/#2d2139/#473356/#221b2d. Светлая: #ffffff/#f5f0fc/#ece3f7/#fdfbff. Не разбирать цвета из computed CSS: минификация #ffffff→#fff и гонка смены темы ранее нарушали палитру. Максимум 240000 пикселей, 30 кадров/с, пауза вне экрана/вкладки; при reduced motion статичный кадр. CSS fallback. Paper Shaders заменён этим кодом.

У загруженных рынков — изображения Polymarket; при ошибке загрузки тематический SVG. У исходных рынков — Lucide Bitcoin/Landmark/Trophy/CloudSnow/Rocket и другие смысловые иконки, не буквенные заглушки.

## Графики и взаимодействие

Lightweight Charts: точные сегменты, crosshair, tooltip, zoom/reset. Логотип внутри canvas выключен, требуемая атрибуция в Настройки → О программе. Мелких инструкций под графиком нет. Не менять масштаб при ререндере с теми же данными.

Все видимые списки — Radix Select с темами сайта, фокусом, стрелками, Enter/Escape, selected indicator, scrolling, typeahead и мобильными целями 44px. При открытии фон inert, при закрытии восстанавливается. Dialog/Menu — Radix; Motion — умеренные springs без отскока, reduced motion; Number Flow только для сводных значений, не для подтверждений.

## Данные

Поддерживаются канонические и локализованные ссылки /event/, /market/, /sports/ и /esports/, в том числе присланные пользователем CS2-матчи. Только публичное чтение Gamma/CLOB, сервер валидирует host/path, неизвестным рынкам не генерируются котировки. На событии по умолчанию выбирается основной матч, а не первая карта. Реальные котировки — снимок с кнопкой обновления. Исполнение и кошельки остаются локальными; подключение настоящей торговли не было частью задания.

Live market data uses the public Polymarket WebSocket, never 15-second quote polling. Preserve drafts, wallet checks, individual allocations, limit price and chart zoom during updates/reconnect. Distinguish connecting/live/reconnecting/offline and wait for full snapshots before accepting deltas. Agentation is enabled in signed-in desktop workspaces, including production; annotations stay local and the optional agent sync uses the loopback endpoint 127.0.0.1:4747.

Latest Page Feedback (supersedes earlier header/number notes): workspace avatar, search, notifications, workspace breadcrumb, Overview date and New trade action are removed. Keep compact page spacing, theme/settings controls and mobile More navigation. Show periods with a space and lowercase Russian unit. CounterText/CounterScope animate financial values/counts at entry and update with accurate accessible copies and stable width; editable values/identifiers/dates are static. Keep metric typography isolated from label CSS. Funding adjacent amount/select controls share 42px height. Mesh drift GLSL remains, compilation/render in an OffscreenCanvas Worker, 160k pixels /30fps; same-palette CSS fills the card from its first paint.

Latest reference-led polish: a persistent violet Mesh drift background spans every route. Keep working panels opaque. Use explicit near-white/lilac page colors in light mode and subdued plum/graphite in dark; CSS supplies the first frame and fallback. Page canvas: 240000 pixels maximum, 20 fps, time scale .12; capital canvas: 160000 pixels, 30 fps. Both compile/render in a Worker, pause while hidden, and freeze for reduced motion. Never mount a canvas per metric card.

Shared summary metrics on Wallets, Orders, Positions and Funding follow one anatomy: label and factual badge, large tabular value, supporting detail at the bottom. First metric uses a static deep-violet gradient with white text; peers use panel surfaces. Equal row heights, 16px gap, 24px padding; two columns on tablets and one under 480px. Retain financial status semantics. CounterText uses two text layers with 220ms compositor-only transform/opacity transitions, cached formats and reserved width; edits and identifiers stay static.

Overview wallet results show all workspace wallets in a bounded scroll region, actual derived balances/exposure/orders and current portfolio chart value. Storage events synchronize validated workspace changes across tabs without writing echoes. The management action is a primary pill CTA. Currency-unit USD and the wallet table footer are removed. Activity has no CSV export action.

Tablet Overview (768–1199px): wallet results use the whole row so financial columns retain readable width. Ledger follows, then allocation with a two-column ranking. Percentages remain unbroken; only direct ranking label spans receive flex sizing.

Performance follow-up: replace the per-digit NumberFlow DOM with lightweight whole-value rolls in CounterText. Keep accurate accessible text, cancel superseded animations, and honor reduced motion. No layout reads, per-frame React updates, persistent will-change or animation queues. Terminal subscribes only to shell state. Allocation rows use explicit marker/name/value/percentage grid columns; percentages stay on one line.

Production backend correction: new accounts start empty, with no localStorage financial seed. Supabase Auth gates all workspace routes. Shell shows a quiet cloud-save status and logout. Add wallet accepts a real public Polymarket address or an injected signer; secrets/seed phrases are never form fields. The existing cards, themes, inline allocations and counter transitions remain. Missing unverified balances use a dash instead of a made-up amount. Funding connects a real source wallet; persisted metadata excludes balances, orders, history and signing material. Keep the database and signing boundary described in SECURITY.md.

## Торговля — обновление 29 ноября

«Мои рынки» группирует данные по eventSlug: каждое событие раскрывается отдельно, внутри доступны категории Матч / Карты / Форы / Тоталы. Подпись форы содержит команду и величину, даже если обе противоположные линии имеют одинаковый числовой параметр. Выбор рынка переключает рабочую область сразу; данные обогащаются независимо. Изменяемая ширина колонки и подтверждение удаления сохранены.

Исход, тип заявки, срок действия и распределение — кнопки с radiogroup/keyboard-навигацией. Активная покупка явно зелёная, продажа красная в обеих темах. Компоненты кошельков не меняются. График Lightweight Charts сравнивает две настоящие истории исходов на общей шкале 0–100%, сохраняет масштаб при тиках и использует время Киева. Линии голубая и фиолетовая; суммы заявки не зависят от выбора периода. Изображения команд и имена берутся из Gamma, без выдуманных счёта или эмблем; официальный S3 bucket обслуживается через Next/Vercel image CDN. В заголовке доступен прямой переход на канонический адрес события/выбранного дочернего рынка Polymarket.

## Подключение реальных счетов — 29 ноября

В деталях кошелька отдельный блок «Доступ к торговле»: проверенные владелец/тип/разрешения, ввод Relayer API Key только на время вкладки, явные кнопки выдачи approvals и CLOB-сессии, список публичных ключей с отзывом. Не показывать обычное подключение расширения как готовность к торговле. Название задаётся пользователем, сохраняется с торговым адресом. Main подключается отдельно как источник средств.

Переводы сохраняют SummaryCards, форму слева, расчёт справа и журнал снизу. Форма выбирает сеть фактического USDC и отдельные суммы по счетам; расчёт показывает адрес моста, конечный торговый адрес, оценку pUSD и расходов до явной подписи MetaMask. Статусы отражают подтверждения источника и проверяемое зачисление, расчёт не имитирует движение денег. Вывод открывает официальный Polymarket с его защитой получателей. Подписи, адреса, ключи и editable amounts не анимируются.

## Уточнение для первого пополнения — 29 ноября

В каждой строке кошелька явная кнопка «Настроить API»; блок первым в панели. Поле Relayer API Key видно и в неподключённом состоянии, с причиной блокировки и адресами владельца/торгового счёта. Отдельное подтверждение владельца допускает пополнение без торгового ключа. Есть явный выбор аккаунта MetaMask.

В киберспорте только победитель матча и отдельных карт; форы, тоталы, раунды и неизвестные специальные типы исключены из каталога. Финансовая история не удаляется. Переводы имеют общую сумму, распределение поровну и общую кнопку отправки пополнений; вывод использует тот же расчёт и frozen Main-получателя, с подписью владельца и официальным резервным переходом на Polymarket. Authorizing не выглядит как завершённый перевод и не предлагает повторную отправку; известный хеш можно восстановить в журнале.

## Очередь реальных лимитных заявок — 29 ноября

В торговле режим «По очереди» доступен для покупки Limit/GTC. Перед запуском отдельный расчёт фиксирует исход, бюджет каждого счёта, количество долей и цену, округлённую вниз до фактического шага стакана. Кнопка коэффициента переводит 1/odds в цену, фактическая цена всегда подтверждается отдельно. Очередь на всей вкладке Terminal; переход между страницами не разрешает повторную отправку. Каждый шаг захватывается атомарно в Supabase; сервер независимо читает статус Polymarket. Следующий кошелёк только после полного MATCHED/FILLED. Частичный ордер ждёт, отмена/ошибка требуют проверки. Пауза сохраняет ордер, остановка запрашивает отмену. Публичный ID можно восстановить без повторного post. CLOB-сессии только в памяти вкладки и только для Deposit Wallet; фонового сервера с приватными ключами нет. История планов/состояний доступна только владельцу через RLS. Числа исполнения статичны, список 380px с прокруткой, единые панели и элементы управления.

Подключение счёта предлагает поиск уже развёрнутого торгового адреса по выбранному владельцу MetaMask: официальный профиль, CREATE2 и код контракта, без автоматического создания кошелька. Несколько найденных адресов выбираются явно. Вывод имеет общую кнопку на все подготовленные счета, с отдельным подтверждением владельца каждого счёта. Main по умолчанию — USDC в Polygon + POL на газ; UI отличает native USDC от USDC.e.

Резервный публичный SSE-канал сначала даёт настоящий снимок стакана и при недоступности серверного WebSocket обновляет его примерно раз в секунду. UI явно подписывает этот режим; прямой WebSocket остаётся основным. Не генерировать котировки, не менять draft. Main выбирается по конкретному разрешённому адресу, с отдельным выбором другого Main, чтобы несколько доступных аккаунтов MetaMask не приводили к ошибочному источнику перевода.

## Переподключение счетов — 29 ноября

Удаление подключения обратимо: кошелёк уходит во вкладку «Удалённые», финансовая история остаётся, деньги не перемещаются. Действие блокируется при незавершённой очереди, активных заявках/позициях и переводах. Удалённые счета исключаются из нового распределения, обзора и фоновой синхронизации. Восстановление не включает торговлю автоматически. Обычный metadata-save и старые клиенты не могут каскадно удалить историю или оживить удалённое подключение. Роль Main вынесена отдельно в диалоге: она ведёт в «Переводы». Отсутствие активированного торгового контракта у Main показывается как объяснение, а не красная ошибка. Имя торгового счёта задаётся перед подключением.

Очередь поддерживает точные предварительные подписи через SDK createLimitOrder для Safe/Proxy и владельцев без CLOB-сессии. До завершения подготовки всех счетов ордера не публикуются; позднее SDK postOrder отправляет по одному уже подписанному ордеру, после полного подтверждённого исполнения предыдущего. Подписи и credentials — только RAM, очистка при выходе/удалении подключения/завершении очереди. После перезагрузки — явная подготовка оставшихся Ready шагов; существующий Open/Partial ордер не подписывается и не отправляется заново. CLOB-сессии Deposit Wallet сохраняются как быстрый вариант. В расчёте 10 минут на подтверждения MetaMask, шаг цены перепроверяется перед реальной отправкой.

Funding token identity: show native USDC and Polygon USDC.e as separate asset/network choices with separate balances, contract-bound quotes and reviewed plan labels. Never substitute one token during send or reuse a plan ID with a different asset. Withdrawal destination remains native USDC.

## Account management cleanup

The only navigation entry for orders and holdings is **Мои ставки** (`/positions`). Both tables are visible on that page; `/orders` redirects there. Settings has no UI or navigation entry; `/settings` redirects to the overview, with saved execution preferences retained.

| Before                               | After                                                                   | Reason                                                            |
| ------------------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Separate order and position pages    | One page with order execution and purchased shares                      | Manage an order and sell holdings in one place                    |
| Legacy hidden-position controls      | No hidden section or hide actions                                       | Completed positions have their own explicit state                 |
| Resolved zero-value token residue    | Pruned from verified snapshots, remaining loss moved into completed PnL | Remove untradeable remnants without altering the financial result |
| Initial rolling-number animation     | Stable initial values; changes animate only after data updates          | Avoid flicker on route changes                                    |
| Token list changed table row heights | One primary token/network with remaining balances in a tooltip          | Keep wallet rows stable during refresh                            |
| API setup button repeated per wallet | Wallet name opens a structured modal; aligned menu and removal controls | Keep daily actions compact                                        |

Wallet avatars use a curated library of 50 Lucide icons and a stable assignment by wallet identity. No external image requests. Metric cards share a compact height and fixed help-icon placement. Account connections have a subtle three-second line pulse, disabled with reduced motion. Funding and activity use the same borders, typography and spacing as account management.

Latest background selection: the supplied Liquid Metal shader replaces the earlier ambient treatment. One persistent, decorative canvas renders in an OffscreenCanvas worker, at most 64,000 pixels and ten frames per second. Light silver colours and opaque panels preserve readability. Hidden tabs stop rendering; reduced motion gets a still frame; unavailable WebGL gets a CSS fallback. No pointer tracking or per-frame React updates.

Account updates retain confirmed data while reconciling verified upstream snapshots. Accounts without an in-memory signer use authenticated server reads without opening MetaMask. Visible-tab execution history refreshes every five seconds and on return to the tab; external sales appear as separate executions. Accepted instructions and executions remain distinct: a successful submission alone does not mean a fill.


## Deal management clarity

User correction: keep navigation icon and label inside a single rounded element; overlapping circle and label backgrounds produce a visible seam. Both account-map connections use the same large arrow and a restrained travelling highlight, disabled for reduced motion.

My bets has no summary cards: only a compact upper-right venue timestamp/refresh and three equal columns for working orders, current holdings and verified execution receipts. Trade reuses the same lanes and card anatomy. Numeric definitions share alignment, cards have 16px inner padding, and only current holdings offer a sale. Filled orders no longer duplicate holdings or carry sell buttons. Historical fills retain their record even after the holdings are sold. The sale review shows account/market, shares and estimated proceeds, without a detached information icon.

An accepted sale remains transiently locked when its verified fill arrives before the holdings index catches up. Show “Продажа исполнена — обновляем остаток долей” and suppress the sell action until a verified snapshot contains the reduced quantity. Never manufacture a new holding quantity from the submission response.
