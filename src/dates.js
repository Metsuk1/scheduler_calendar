// Даты, месяцы и часовые пояса. Без зависимостей от DOM.

// Формы русских названий месяцев: «декабрь», «Декабрь», «декабря», «ДЕКАБРЕ» и т.п.
// Слово целиком, чтобы не срабатывать на «маяк» или «мартовский».
const MONTH_FORMS = [
  'январ[ьяе]', 'феврал[ьяе]', 'март[ае]?', 'апрел[ьяе]', 'ма[йяе]', 'июн[ьяе]',
  'июл[ьяе]', 'август[ае]?', 'сентябр[ьяе]', 'октябр[ьяе]', 'ноябр[ьяе]', 'декабр[ьяе]',
].map((f) => new RegExp(`(?:^|[^а-яё])${f}(?![а-яё])`));

export const MONTH_NAMES = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
];
export const MONTH_NAMES_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

/** Номер месяца 1..12 по тексту с русским названием, иначе null. */
export function findRussianMonth(text) {
  const t = String(text).toLowerCase().replace(/ё/g, 'е');
  const idx = MONTH_FORMS.findIndex((re) => re.test(t));
  return idx >= 0 ? idx + 1 : null;
}

/** Четырёхзначный год из текста (2000–2099), иначе null. */
export function findYear(text) {
  const m = /(?:^|\D)(20\d\d)(?:\D|$)/.exec(String(text));
  return m ? Number(m[1]) : null;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Год по умолчанию: текущий, а если месяц уже прошёл — следующий. */
export function defaultYear(month, now = new Date()) {
  const y = now.getFullYear();
  return month < now.getMonth() + 1 ? y + 1 : y;
}

const pad = (n) => String(n).padStart(2, '0');

export function isoDate(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** "HH:MM" → минуты от полуночи. */
export function parseHHMM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim());
  if (!m) throw new Error(`Неверное время в конфиге: «${s}» (нужно ЧЧ:ММ)`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Смещение часового пояса в минутах для момента utcMs (например, +300 для UTC+5). */
function tzOffsetMinutes(timeZone, utcMs) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'longOffset',
  }).formatToParts(new Date(utcMs));
  const name = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0; // "GMT" без смещения
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] || 0));
}

/**
 * Локальная полночь даты в часовом поясе → RFC3339 со смещением,
 * например "2026-12-01T00:00:00+05:00". Нужна для timeMin/timeMax в events.list.
 */
export function zonedMidnightRFC3339(year, month, day, timeZone) {
  const localAsUtc = Date.UTC(year, month - 1, day);
  let offset = tzOffsetMinutes(timeZone, localAsUtc);
  offset = tzOffsetMinutes(timeZone, localAsUtc - offset * 60000); // уточнение у границы перехода
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return `${isoDate(year, month, day)}T00:00:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Границы месяца [начало; начало следующего) в часовом поясе. */
export function monthRange(year, month, timeZone) {
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  return {
    timeMin: zonedMidnightRFC3339(year, month, 1, timeZone),
    timeMax: zonedMidnightRFC3339(next[0], next[1], 1, timeZone),
  };
}

/** «ср, 3 декабря» */
export function formatDay(year, month, day) {
  const wd = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${wd}, ${day} ${MONTH_NAMES_GEN[month - 1]}`;
}

export function isWeekend(year, month, day) {
  const wd = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return wd === 0 || wd === 6;
}

/** plural(5, ['дежурство','дежурства','дежурств']) → 'дежурств' */
export function plural(n, [one, few, many]) {
  const rule = new Intl.PluralRules('ru-RU').select(n);
  return rule === 'one' ? one : rule === 'few' ? few : many;
}
