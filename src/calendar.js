// Работа с Google Calendar API v3 через fetch (без gapi).
import { CONFIG } from './config.js';
import { isoDate, monthRange, parseHHMM } from './dates.js';
import { storage } from './storage.js';

const API = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_ID_KEY = 'duty.calendarId';
const LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const MAX_ATTEMPTS = 5;

export class ApiError extends Error {
  constructor(status, message, reason = '') {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(token, method, path, { query, body } = {}) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(k, String(v));

  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      if (attempt < MAX_ATTEMPTS) { await sleep(backoff(attempt)); continue; }
      throw new ApiError(0, 'Нет связи с Google. Проверьте интернет и попробуйте ещё раз.');
    }
    if (res.ok) return res.status === 204 ? null : res.json();

    let message = `HTTP ${res.status}`;
    let reason = '';
    try {
      const data = await res.json();
      message = data?.error?.message || message;
      reason = data?.error?.errors?.[0]?.reason || '';
    } catch { /* тело не JSON */ }

    const retryable = res.status === 429 || res.status >= 500
      || (res.status === 403 && /rateLimit/i.test(reason));
    if (retryable && attempt < MAX_ATTEMPTS) { await sleep(backoff(attempt)); continue; }
    throw new ApiError(res.status, message, reason);
  }
}

const backoff = (attempt) => 2 ** attempt * 400 + Math.random() * 300;
const enc = encodeURIComponent;

/** Перебрать все страницы списка. */
async function listAll(token, path, query) {
  const items = [];
  let pageToken;
  do {
    const data = await api(token, 'GET', path, { query: { ...query, pageToken } });
    items.push(...(data.items || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return items;
}

async function calendarAccessible(token, id) {
  try {
    await api(token, 'GET', `/calendars/${enc(id)}`);
    return true;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return false;
    throw e;
  }
}

/**
 * Найти календарь «Дежурства» или создать его.
 * 1) id из localStorage; 2) поиск по названию в calendarList; 3) создание.
 */
async function ensureCalendar(token, { canListCalendars, log }) {
  const savedId = storage.get(CALENDAR_ID_KEY);
  if (savedId) {
    if (await calendarAccessible(token, savedId)) return savedId;
    storage.remove(CALENDAR_ID_KEY);
  }

  if (canListCalendars) {
    try {
      const list = await listAll(token, '/users/me/calendarList', { minAccessRole: 'owner', maxResults: 250 });
      const candidates = list.filter((c) => (c.summaryOverride || c.summary) === CONFIG.CALENDAR_NAME);
      for (const c of candidates) {
        if (await calendarAccessible(token, c.id)) {
          storage.set(CALENDAR_ID_KEY, c.id);
          log(`Найден календарь «${CONFIG.CALENDAR_NAME}».`);
          return c.id;
        }
      }
      if (candidates.length) {
        log(`Календарь «${CONFIG.CALENDAR_NAME}» уже есть, но создан не этим сайтом — у сайта нет к нему доступа. Будет создан новый.`);
      }
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 403)) throw e;
    }
  }

  const created = await api(token, 'POST', '/calendars', {
    body: {
      summary: CONFIG.CALENDAR_NAME,
      timeZone: CONFIG.TIME_ZONE,
      description: 'Создан сайтом «Напоминания о дежурствах».',
    },
  });
  storage.set(CALENDAR_ID_KEY, created.id);
  log(`Создан календарь «${CONFIG.CALENDAR_NAME}».`);
  return created.id;
}

const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Событие для одного дежурства. Бросает ошибку, если конфиг некорректен. */
export function buildEvent(year, month, { day, mark }) {
  const cfg = CONFIG.MARKS[mark];
  if (!cfg) throw new Error(`В конфиге нет настроек для отметки «${mark}».`);
  const start = parseHHMM(cfg.start);
  const end = parseHHMM(cfg.end);
  if (end <= start) throw new Error(`Отметка «${mark}»: конец события (${cfg.end}) должен быть позже начала (${cfg.start}).`);

  const reminders = (cfg.reminders || []).map((t) => {
    const minutes = start - parseHHMM(t);
    if (minutes < 0) throw new Error(`Отметка «${mark}»: напоминание в ${t} позже начала события (${cfg.start}).`);
    return { method: 'popup', minutes };
  });
  if (reminders.length > 5) throw new Error(`Отметка «${mark}»: Google допускает не больше 5 напоминаний.`);

  const date = isoDate(year, month, day);
  return {
    summary: cfg.title,
    description: cfg.hours
      ? `Дежурство: ${cfg.hours} ч (отметка в графике: ${mark})`
      : `Отметка в графике: ${mark}`,
    start: { dateTime: `${date}T${hhmm(start)}:00`, timeZone: CONFIG.TIME_ZONE },
    end: { dateTime: `${date}T${hhmm(end)}:00`, timeZone: CONFIG.TIME_ZONE },
    reminders: { useDefault: false, overrides: reminders },
    extendedProperties: { private: { dutyMark: String(mark), source: 'duty-reminders' } },
  };
}

/**
 * Заменить события месяца в календаре «Дежурства» на переданные дежурства.
 * onProgress({ done, total, text }) — для прогресс-бара.
 */
export async function syncDuties({ token, canListCalendars, year, month, duties, onProgress, log }) {
  // Сначала собираем события: ошибка в конфиге не должна оставить календарь полупустым.
  const events = duties.map((d) => buildEvent(year, month, d));

  onProgress({ done: 0, total: 1, text: 'Ищу календарь…' });
  const calendarId = await ensureCalendar(token, { canListCalendars, log });

  onProgress({ done: 0, total: 1, text: 'Проверяю старые события месяца…' });
  const { timeMin, timeMax } = monthRange(year, month, CONFIG.TIME_ZONE);
  const existing = await listAll(token, `/calendars/${enc(calendarId)}/events`, {
    timeMin, timeMax, singleEvents: true, maxResults: 2500, fields: 'items(id),nextPageToken',
  });

  const total = existing.length + events.length;
  let done = 0;

  for (const ev of existing) {
    onProgress({ done, total, text: `Удаляю старые события: ${done + 1} из ${existing.length}` });
    try {
      await api(token, 'DELETE', `/calendars/${enc(calendarId)}/events/${enc(ev.id)}`);
    } catch (e) {
      if (!(e instanceof ApiError && (e.status === 404 || e.status === 410))) throw e; // уже удалено
    }
    done++;
  }

  let added = 0;
  for (const ev of events) {
    onProgress({ done, total, text: `Добавляю дежурства: ${added + 1} из ${events.length}` });
    await api(token, 'POST', `/calendars/${enc(calendarId)}/events`, { body: ev });
    added++;
    done++;
  }

  onProgress({ done: total, total: Math.max(total, 1), text: 'Готово' });
  return { added, deleted: existing.length, calendarId };
}

export { LIST_SCOPE };
