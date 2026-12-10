import './style.css';
import { CONFIG } from './config.js';
import { parseScheduleFile, ScheduleParseError } from './parser.js';
import { MONTH_NAMES, daysInMonth, defaultYear, formatDay, isWeekend, plural } from './dates.js';
import { initAuth, isSignedIn, getToken, hasScope, signIn, signOut, invalidate } from './auth.js';
import { syncDuties, ApiError, LIST_SCOPE } from './calendar.js';
import { storage } from './storage.js';

const FIO_KEY = 'duty.fio';
const $ = (id) => document.getElementById(id);

const ui = {
  signinBtn: $('signin-btn'),
  signedIn: $('signed-in'),
  signoutBtn: $('signout-btn'),
  authError: $('auth-error'),
  fileInput: $('file-input'),
  fileInfo: $('file-info'),
  fileError: $('file-error'),
  warnings: $('warnings'),
  stepPerson: $('step-person'),
  monthName: $('month-name'),
  yearInput: $('year-input'),
  fioSelect: $('fio-select'),
  monthError: $('month-error'),
  stepDuties: $('step-duties'),
  dutiesSummary: $('duties-summary'),
  dutiesList: $('duties-list'),
  replaceHint: $('replace-hint'),
  syncBtn: $('sync-btn'),
  progress: $('progress'),
  progressBar: $('progress-bar'),
  progressText: $('progress-text'),
  result: $('result'),
  log: $('log'),
};

const state = {
  schedule: null, // результат parseScheduleFile
  year: null,
  busy: false,
};

// ---------- helpers ----------

function show(node, visible = true) { node.hidden = !visible; }

function setText(node, text) {
  node.textContent = text || '';
  show(node, !!text);
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

const dutiesWord = (n) => plural(n, ['дежурство', 'дежурства', 'дежурств']);

// ---------- авторизация ----------

function renderAuth() {
  show(ui.signinBtn, !isSignedIn());
  show(ui.signedIn, isSignedIn());
}

initAuth()
  .then(renderAuth)
  .catch((e) => setText(ui.authError, e.message));

ui.signinBtn.addEventListener('click', () => {
  setText(ui.authError, '');
  signIn()
    .then(renderAuth)
    .catch((e) => setText(ui.authError, e.message));
});

ui.signoutBtn.addEventListener('click', () => {
  signOut();
  renderAuth();
});

// ---------- шаг 1: файл ----------

ui.fileInput.addEventListener('change', async () => {
  const file = ui.fileInput.files?.[0];
  if (!file) return;
  resetAfterFile();
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    state.schedule = parseScheduleFile(data, file.name);
  } catch (e) {
    state.schedule = null;
    setText(ui.fileError, e instanceof ScheduleParseError ? e.message : `Ошибка чтения файла: ${e.message}`);
    return;
  }
  const s = state.schedule;
  state.year = s.year ?? defaultYear(s.month);

  setText(ui.fileInfo,
    `«${file.name}» → ${MONTH_NAMES[s.month - 1]}, ${s.days} дн., сотрудников: ${s.employees.length}` +
    (s.sheetName ? ` (лист «${s.sheetName}»)` : ''));
  renderWarnings(s.warnings);
  renderPersonStep();
});

function resetAfterFile() {
  setText(ui.fileError, '');
  setText(ui.fileInfo, '');
  show(ui.warnings, false);
  show(ui.stepPerson, false);
  show(ui.stepDuties, false);
  clearSyncOutput();
}

function renderWarnings(list) {
  if (!list.length) return show(ui.warnings, false);
  ui.warnings.querySelector('summary').textContent = `Предупреждения (${list.length})`;
  ui.warnings.querySelector('ul').replaceChildren(...list.map((w) => el('li', { textContent: w })));
  show(ui.warnings);
}

// ---------- шаг 2: год и ФИО ----------

function renderPersonStep() {
  const s = state.schedule;
  ui.monthName.textContent = MONTH_NAMES[s.month - 1];
  ui.yearInput.value = String(state.year);

  const saved = storage.get(FIO_KEY);
  ui.fioSelect.replaceChildren(
    el('option', { value: '', textContent: '— выберите себя —' }),
    ...s.employees.map((e) => el('option', {
      value: e.name,
      textContent: e.position ? `${e.name} — ${e.position}` : e.name,
    })),
  );
  if (saved && s.employees.some((e) => e.name === saved)) ui.fioSelect.value = saved;

  show(ui.stepPerson);
  renderDuties();
}

ui.yearInput.addEventListener('input', () => {
  const y = Number(ui.yearInput.value);
  if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
    state.year = y;
    renderDuties();
  }
});

ui.fioSelect.addEventListener('change', () => {
  if (ui.fioSelect.value) storage.set(FIO_KEY, ui.fioSelect.value);
  clearSyncOutput();
  renderDuties();
});

function selectedEmployee() {
  return state.schedule?.employees.find((e) => e.name === ui.fioSelect.value) || null;
}

/** Проверка, что дни в таблице помещаются в выбранный месяц/год. */
function monthProblem() {
  const s = state.schedule;
  const dim = daysInMonth(state.year, s.month);
  if (s.days > dim) {
    return `В таблице ${s.days} дн., а в месяце «${MONTH_NAMES[s.month - 1]}» ${state.year} года только ${dim}. Проверьте год или файл.`;
  }
  return null;
}

// ---------- шаг 3: список дежурств ----------

function renderDuties() {
  const emp = selectedEmployee();
  const problem = monthProblem();
  setText(ui.monthError, problem);
  if (!emp || problem) return show(ui.stepDuties, false);

  const { month } = state.schedule;
  const year = state.year;
  const n = emp.duties.length;

  ui.dutiesSummary.textContent = n
    ? `${MONTH_NAMES[month - 1][0].toUpperCase() + MONTH_NAMES[month - 1].slice(1)} ${year}: ${n} ${dutiesWord(n)}`
    : `В ${MONTH_NAMES[month - 1]} ${year} у вас нет дежурств.`;

  ui.dutiesList.replaceChildren(...emp.duties.map(({ day, mark }) => {
    const cfg = CONFIG.MARKS[mark];
    return el('li', { className: isWeekend(year, month, day) ? 'weekend' : '' },
      el('span', { className: 'date', textContent: formatDay(year, month, day) }),
      el('span', { className: 'time', textContent: cfg ? `${cfg.start}–${cfg.end}` : '' }),
      el('span', {
        className: `mark mark-${mark}`,
        textContent: cfg?.hours ? `${cfg.hours} ч` : mark,
        title: `Отметка ${mark}`,
      }),
    );
  }));

  ui.replaceHint.textContent =
    `События за ${MONTH_NAMES[month - 1]} ${year} в календаре «${CONFIG.CALENDAR_NAME}» будут заменены этим списком.`;
  ui.syncBtn.textContent = n ? 'Добавить в Google Календарь' : 'Очистить месяц в календаре';
  ui.syncBtn.disabled = state.busy;
  show(ui.stepDuties);
}

// ---------- синхронизация ----------

function clearSyncOutput() {
  show(ui.progress, false);
  show(ui.result, false);
  ui.result.className = 'result';
  ui.log.replaceChildren();
}

function log(text) {
  ui.log.append(el('li', { textContent: text }));
}

function setBusy(busy) {
  state.busy = busy;
  for (const c of [ui.syncBtn, ui.fileInput, ui.fioSelect, ui.yearInput]) c.disabled = busy;
}

ui.syncBtn.addEventListener('click', () => {
  if (state.busy) return;
  clearSyncOutput();
  if (isSignedIn()) return void runSync();
  // signIn вызывается синхронно в обработчике клика, иначе браузер заблокирует окно входа.
  signIn()
    .then(() => { renderAuth(); return runSync(); })
    .catch((e) => showResult(e.message, true));
});

async function runSync() {
  const emp = selectedEmployee();
  if (!emp || monthProblem()) return;
  const { month } = state.schedule;
  const year = state.year;

  setBusy(true);
  show(ui.progress);
  try {
    const res = await syncDuties({
      token: getToken(),
      canListCalendars: hasScope(LIST_SCOPE),
      year,
      month,
      duties: emp.duties,
      log,
      onProgress: ({ done, total, text }) => {
        ui.progressBar.max = total;
        ui.progressBar.value = done;
        ui.progressText.textContent = text;
      },
    });
    let msg = res.added
      ? `Добавлено ${res.added} ${dutiesWord(res.added)}`
      : 'Дежурств нет — месяц очищен';
    if (res.deleted) msg += ` (старых событий удалено: ${res.deleted})`;
    showResult(msg + '.', false, year, month);
  } catch (e) {
    showResult(errorText(e), true);
  } finally {
    setBusy(false);
    show(ui.progress, false);
  }
}

function errorText(e) {
  if (e instanceof ApiError) {
    if (e.status === 401) {
      invalidate();
      renderAuth();
      return 'Сессия Google истекла. Нажмите кнопку ещё раз — потребуется войти заново.';
    }
    if (e.status === 403 && /accessNotConfigured|has not been used|is disabled/i.test(`${e.reason} ${e.message}`)) {
      return 'В проекте Google Cloud не включён Google Calendar API. Откройте APIs & Services → Library → '
        + 'Google Calendar API → Enable (в том же проекте, где создан Client ID), подождите 2–5 минут и повторите.';
    }
    if (e.status === 403 && /insufficient|scope/i.test(`${e.reason} ${e.message}`)) {
      invalidate();
      renderAuth();
      return 'Недостаточно прав. Войдите заново и разрешите доступ к календарю.';
    }
    return `Ошибка Google Calendar (${e.status || 'сеть'}): ${e.message}`;
  }
  return e?.message || String(e);
}

function showResult(text, isError, year, month) {
  ui.result.className = `result ${isError ? 'error-box' : 'success'}`;
  ui.result.replaceChildren(el('p', { textContent: text }));
  if (!isError && year) {
    ui.result.append(el('a', {
      href: `https://calendar.google.com/calendar/r/month/${year}/${month}/1`,
      target: '_blank',
      rel: 'noopener',
      textContent: 'Открыть Google Календарь →',
    }));
  }
  show(ui.result);
}
