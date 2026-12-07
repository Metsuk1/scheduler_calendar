// Настройки приложения. Секретов здесь нет: OAuth Client ID публичный по своей природе.

export const CONFIG = {
  // OAuth Client ID типа «Web application» из Google Cloud Console (см. README).
  GOOGLE_CLIENT_ID: 'PASTE_YOUR_CLIENT_ID.apps.googleusercontent.com',

  // calendar.app.created — создавать свои календари и управлять событиями в них.
  // calendar.calendarlist.readonly — только чтобы найти уже созданный календарь
  // «Дежурства» по названию (например, на другом устройстве, где нет localStorage).
  // calendarList.list не работает со scope calendar.app.created.
  SCOPES: [
    'https://www.googleapis.com/auth/calendar.app.created',
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  ],
  // Без этого scope приложение не работает; остальные — желательные.
  REQUIRED_SCOPE: 'https://www.googleapis.com/auth/calendar.app.created',

  TIME_ZONE: 'Asia/Almaty',
  CALENDAR_NAME: 'Дежурства',

  // Настройки по отметке в ячейке графика. Отметка = сколько часов дежурить.
  // hours — длительность дежурства (пишется в название и описание события);
  // start/end — время события в календаре;
  // reminders — во сколько (того же дня) всплывёт напоминание.
  // Напоминание переводится в «минуты до начала»: 08:00 при начале 17:30 → 570 мин.
  // Google допускает не больше 5 напоминаний на событие.
  MARKS: {
    1: {
      hours: 1,
      title: 'Дежурство (1 ч)',
      start: '17:30',
      end: '18:00',
      reminders: ['08:00', '17:30'],
    },
    2: {
      hours: 2,
      title: 'Дежурство (2 ч)',
      start: '17:30',
      end: '18:00',
      reminders: ['08:00', '17:30'],
    },
  },
};
