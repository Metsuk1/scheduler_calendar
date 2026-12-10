# Напоминания о дежурствах

Статический сайт для GitHub Pages: загружаете `.xlsx` с графиком, выбираете себя, и сайт
создаёт события «Дежурство» с напоминаниями в отдельном Google-календаре «Дежурства».

- Бэкенда нет. Файл разбирается в браузере (SheetJS) и никуда не отправляется.
- Вход через Google Identity Services (token client). Токен хранится только в памяти вкладки.
- В `localStorage` сохраняются только выбранное ФИО и id календаря.

## Быстрый старт

```bash
npm install
cp .env.example .env   # и впишите свой Client ID (см. «Настройка Google Cloud»)
npm run dev            # http://localhost:5173
npm test               # тесты парсера и сборки событий
npm run build          # сборка в dist/
npm run preview        # проверить сборку: http://localhost:5173/scheduler_calendar/
```

## Безопасность и приватность

**Куда уходят данные таблицы.** Никуда, кроме Google Calendar, и только ваши события:
- `.xlsx` читается в браузере. SheetJS входит в сборку сайта и ничего не загружает из сети.
- В Google Calendar API отправляются только события выбранного человека: дата, время,
  название «Дежурство (N ч)», часы. ФИО и чужие строки таблицы не отправляются никуда.
- Выбранное ФИО и id календаря хранятся в `localStorage` вашего браузера.
- Нет аналитики, счётчиков, внешних шрифтов и CDN. Единственный сторонний скрипт —
  библиотека входа Google `accounts.google.com/gsi/client`.
- **Content-Security-Policy** в собранном сайте (`vite.config.js`): браузер заблокирует любые
  запросы, кроме `www.googleapis.com` и сервиса входа Google, даже если в код или зависимость
  попадёт что-то лишнее. Плюс `referrer: no-referrer`.
- GitHub Pages только раздаёт статические файлы; график туда не загружается.
- `*.xlsx` в `.gitignore`, графики не попадут в репозиторий.

**Client ID** хранится в `.env` (локально) и в секрете репозитория (для GitHub Actions),
в коде и репозитории его нет. Но в собранном JS он **обязательно виден**: так устроен вход
Google на сайтах без сервера, и это не уязвимость — Client ID не пароль. Защищают:
- *Authorized JavaScript origins*: вход работает только с ваших адресов;
- режим *Testing*: войти могут только тестовые пользователи;
- client secret не используется вообще.

## Настройки — `src/config.js`

| Параметр | Что это |
|---|---|
| `GOOGLE_CLIENT_ID` | Берётся из переменной `VITE_GOOGLE_CLIENT_ID` (`.env` / секрет GitHub). |
| `SCOPES` | Запрашиваемые права (см. «Почему два scope»). |
| `TIME_ZONE` | `Asia/Almaty` |
| `CALENDAR_NAME` | `Дежурства` |
| `MARKS` | Отдельно для отметок «1» и «2» (= часов дежурства): часы, название, время начала и конца, время напоминаний. |

Напоминания задаются временем того же дня, например `['08:00', '17:30']`. При начале в 17:30
это превращается в popup за 570 и за 0 минут (`useDefault: false`).

### Почему два scope

- `calendar.app.created` — создать свой календарь и создавать, читать и удалять события
  **только в календарях, созданных этим приложением**. К остальным календарям доступа нет.
- `calendar.calendarlist.readonly` — только чтение списка календарей. Метод
  `calendarList.list` (поиск календаря «Дежурства» по названию) не работает со scope
  `calendar.app.created`. Без поиска на новом устройстве или после очистки браузера сайт
  создал бы второй календарь «Дежурства».

Полный scope `calendar` (доступ ко всем календарям) не нужен. Если на экране согласия снять
галочку со списка календарей, сайт всё равно будет работать, но найдёт календарь только по id
из `localStorage`.

## Формат графика

- Колонки «№», «Должность», «Ф.И.О.», затем дни 1..N.
- Над днями — название месяца по-русски («декабрь»; можно «декабрь 2026», тогда год берётся
  из таблицы).
- В ячейке дня пусто, `1` или `2`. Другие значения пропускаются с предупреждением.
- Позиции не захардкожены. Строка дней ищется по последовательности 1, 2, 3 … (28–31 подряд),
  колонка ФИО — по заголовку «Ф.И.О.», месяц — по русскому названию в шапке над днями.
  Сотрудники читаются до первой пустой строки, поэтому таблицы ниже основной игнорируются.
- Год по умолчанию: текущий, а если месяц уже прошёл — следующий. Его можно изменить на сайте.

Повторная загрузка за тот же месяц **сначала удаляет все события календаря «Дежурства» за этот
месяц**, потом создаёт новые, поэтому дубликатов не будет.

---

## Настройка Google Cloud (один раз)

### 1. Проект

1. Откройте <https://console.cloud.google.com/>.
2. В выборе проекта вверху нажмите **New Project**, назовите его (например, `duty-reminders`) и нажмите **Create**.
3. Выберите созданный проект.

### 2. Включить Google Calendar API

1. Откройте **APIs & Services → Library**.
2. Найдите **Google Calendar API** и нажмите **Enable**.

### 3. Экран согласия OAuth (режим Testing)

В новой консоли это раздел **Google Auth Platform**, в старой — **APIs & Services → OAuth consent screen**.

1. **Get started** (или **Branding**): укажите название приложения («Напоминания о дежурствах»),
   email поддержки и контактный email.
2. **Audience**: тип **External**. Статус публикации оставьте **Testing**.
3. В **Audience → Test users** нажмите **Add users** и добавьте Gmail-адреса всех, кто будет
   пользоваться сайтом (до 100). Остальные не смогут войти.
4. **Data Access → Add or remove scopes**: добавьте вручную
   - `https://www.googleapis.com/auth/calendar.app.created`
   - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`

   и сохраните.

> В режиме Testing Google при входе показывает предупреждение «Google hasn't verified this app».
> Нажмите **Continue**. Проходить проверку не нужно, пока приложением пользуются только тестовые
> пользователи.

### 4. OAuth Client ID

1. **Clients** (или **APIs & Services → Credentials**) → **Create client** / **Create credentials → OAuth client ID**.
2. Application type: **Web application**.
3. **Authorized JavaScript origins** — добавьте оба адреса (без пути и без слэша на конце):
   - `https://<user>.github.io` (ваш логин GitHub, например `https://ivanov.github.io`)
   - `http://localhost:5173`
4. **Authorized redirect URIs** оставьте пустым: token client их не использует.
5. Нажмите **Create** и скопируйте **Client ID** вида `1234567890-abc...apps.googleusercontent.com`.
   Client secret не нужен и в код не попадает.

### 5. Вставить Client ID

**Локально:** скопируйте `.env.example` в `.env` и впишите ID, затем перезапустите `npm run dev`:

```
VITE_GOOGLE_CLIENT_ID=1234567890-abc...apps.googleusercontent.com
```

**Для GitHub:** в репозитории откройте **Settings → Secrets and variables → Actions →
New repository secret**: имя `VITE_GOOGLE_CLIENT_ID`, значение — тот же ID.
Без секрета сборка в Actions остановится с понятной ошибкой.

Изменения origins в Google иногда применяются до 5–10 минут. Если сразу после настройки видна
ошибка `origin_mismatch`, подождите немного.

---

## Публикация на GitHub Pages

1. Создайте репозиторий на GitHub, например `scheduler_calendar`.
   Путь сайта будет `https://<user>.github.io/<репозиторий>/`.
   `base` в `vite.config.js` подставляется автоматически из имени репозитория при сборке в Actions.
   Локально по умолчанию используется `scheduler_calendar`.
2. Загрузите код на GitHub:
   ```bash
   git init
   git add .
   git commit -m "Duty reminders site"
   git branch -M main
   git remote add origin https://github.com/<user>/<репозиторий>.git
   git push -u origin main
   ```
   Файлы `*.xlsx` в `.gitignore`: графики с ФИО сотрудников не попадут в публичный репозиторий.
3. В репозитории откройте **Settings → Pages → Build and deployment → Source** и выберите **GitHub Actions**.
   Добавьте секрет `VITE_GOOGLE_CLIENT_ID` (см. шаг 5 настройки Google Cloud).
4. Workflow `.github/workflows/deploy.yml` запускается при каждом push в `main` или `master`
   (и вручную: **Actions → Deploy to GitHub Pages → Run workflow**). Он ставит зависимости,
   прогоняет тесты, собирает сайт и публикует его.
5. Через минуту-две сайт будет доступен по адресу `https://<user>.github.io/<репозиторий>/`.

## Частые проблемы

| Симптом | Что делать |
|---|---|
| «Не задан Google Client ID» | Локально: создайте `.env` и перезапустите `npm run dev`. На GitHub: добавьте секрет `VITE_GOOGLE_CLIENT_ID`. |
| `Error 400: origin_mismatch` | В Client ID добавьте точный origin: `https://<user>.github.io` (без пути) или `http://localhost:5173`. |
| «не включён Google Calendar API» / `has not been used in project` | Включите Google Calendar API в том же проекте, где создан Client ID, и подождите 2–5 минут. |
| `Error 403: access_denied` | Ваш email не добавлен в **Test users**. |
| Окно входа не открывается | Разрешите всплывающие окна для сайта. |
| Не приходят уведомления на телефоне | В приложении Google Календарь убедитесь, что календарь «Дежурства» включён и синхронизируется. |
| «Сессия Google истекла» | Токен живёт около часа. Нажмите кнопку ещё раз — сайт попросит войти заново. |

## Структура

```
src/config.js    настройки (Client ID, scope, часовой пояс, отметки 1/2)
src/parser.js    разбор xlsx (без DOM, покрыт тестами)
src/dates.js     месяцы, год по умолчанию, смещение часового пояса
src/auth.js      Google Identity Services token client
src/calendar.js  Calendar API: найти/создать календарь, очистить месяц, создать события
src/main.js      интерфейс
test/            node --test
```
