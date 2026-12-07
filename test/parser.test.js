import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseWorkbook, ScheduleParseError } from '../src/parser.js';
import { buildEvent } from '../src/calendar.js';
import { defaultYear, findRussianMonth, monthRange } from '../src/dates.js';

const days = (n) => Array.from({ length: n }, (_, i) => i + 1);
const blank = (n) => Array(n).fill('');

/** Книга, похожая на реальный график: отступ сверху, объединённый месяц, вторая таблица снизу. */
function makeWorkbook({ month = 'декабрь', n = 31, offsetRows = 2, extraTable = true } = {}) {
  const rows = [
    ...Array.from({ length: offsetRows }, () => []),
    ['№', 'Должность ', 'Ф.И.О.', month, ...blank(n - 1)],
    ['', '', '', ...days(n)],
    [1, 'Senior Developer', 'Иванов И.И.', '', '', 2, 2, ...blank(n - 4)],
    [2, 'Analyst', 'Петров П.П.', 1, ...blank(n - 2), '2'],
    [3, 'Manager', 'Сидоров С.С.', ...blank(n)],
  ];
  if (extraTable) {
    rows.push([], [],
      ['№', 'Должность ', 'Ф.И.О.', month],
      ['', '', '', 5, 6, 12, 13],
      [1, 'Senior Developer', 'Иванов И.И.', 6]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = [{ s: { r: offsetRows, c: 3 }, e: { r: offsetRows, c: 2 + n } }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Лист1');
  // Через запись/чтение — как настоящий файл (с форматированными значениями .w).
  return XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
}

test('разбирает график и игнорирует вторую таблицу', () => {
  const s = parseWorkbook(makeWorkbook());
  assert.equal(s.month, 12);
  assert.equal(s.days, 31);
  assert.deepEqual(s.employees.map((e) => e.name), ['Иванов И.И.', 'Петров П.П.', 'Сидоров С.С.']);
  assert.deepEqual(s.employees[0].duties, [{ day: 3, mark: '2' }, { day: 4, mark: '2' }]);
  assert.deepEqual(s.employees[1].duties, [{ day: 1, mark: '1' }, { day: 31, mark: '2' }]);
  assert.deepEqual(s.employees[2].duties, []);
  assert.equal(s.employees[0].position, 'Senior Developer');
});

test('месяц из 30 дней и другая форма названия', () => {
  const s = parseWorkbook(makeWorkbook({ month: 'НОЯБРЬ 2027', n: 30, offsetRows: 0, extraTable: false }));
  assert.equal(s.month, 11);
  assert.equal(s.year, 2027);
  assert.equal(s.days, 30);
});

test('понятная ошибка, если нет строки дней', () => {
  const ws = XLSX.utils.aoa_to_sheet([['Ф.И.О.', 'декабрь'], ['Иванов', 1]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Лист1');
  assert.throws(() => parseWorkbook(wb), (e) => e instanceof ScheduleParseError && /номерами дней/.test(e.message));
});

test('понятная ошибка, если нет месяца', () => {
  assert.throws(
    () => parseWorkbook(makeWorkbook({ month: 'график', extraTable: false })),
    (e) => e instanceof ScheduleParseError && /месяц/.test(e.message),
  );
});

test('нераспознанные отметки попадают в предупреждения', () => {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Ф.И.О.', 'март'],
    ['', ...days(31)],
    ['Иванов', 'х', 1],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Лист1');
  const s = parseWorkbook(wb);
  assert.equal(s.month, 3);
  assert.deepEqual(s.employees[0].duties, [{ day: 2, mark: '1' }]);
  assert.equal(s.warnings.length, 1);
});

test('названия месяцев', () => {
  assert.equal(findRussianMonth('Декабрь'), 12);
  assert.equal(findRussianMonth('график на мая 2027'), 5);
  assert.equal(findRussianMonth('маяк'), null);
  assert.equal(findRussianMonth('График ДЦОН декабрь.xlsx'), 12);
});

test('год по умолчанию', () => {
  const now = new Date(2026, 11, 7); // 7 декабря 2026
  assert.equal(defaultYear(12, now), 2026);
  assert.equal(defaultYear(1, now), 2027);
});

test('событие: время, часовой пояс и напоминания 570 и 0 мин', () => {
  const ev = buildEvent(2026, 12, { day: 3, mark: '2' });
  assert.equal(ev.start.dateTime, '2026-12-03T17:30:00');
  assert.equal(ev.end.dateTime, '2026-12-03T18:00:00');
  assert.equal(ev.start.timeZone, 'Asia/Almaty');
  assert.deepEqual(ev.reminders, {
    useDefault: false,
    overrides: [{ method: 'popup', minutes: 570 }, { method: 'popup', minutes: 0 }],
  });
  assert.equal(ev.summary, 'Дежурство (2 ч)');
  assert.match(ev.description, /2 ч/);
});

test('границы месяца в Asia/Almaty', () => {
  assert.deepEqual(monthRange(2026, 12, 'Asia/Almaty'), {
    timeMin: '2026-12-01T00:00:00+05:00',
    timeMax: '2027-01-01T00:00:00+05:00',
  });
});
