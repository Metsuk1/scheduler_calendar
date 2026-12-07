// Разбор графика дежурств из .xlsx. Работает и в браузере, и в Node (для тестов).
// Позиции не захардкожены: ищем строку с числами 1..N, колонку «Ф.И.О.» и название месяца.
import * as XLSX from 'xlsx';
import { findRussianMonth, findYear } from './dates.js';

export class ScheduleParseError extends Error {}

const MIN_DAYS = 28;
const MAX_DAYS = 31;
const FIO_HEADERS = new Set(['фио', 'фамилияимяотчество']);
const POSITION_HEADERS = new Set(['должность']);
const KNOWN_MARKS = new Set(['1', '2']);

/** Убрать всё, кроме букв, и привести к нижнему регистру: «Ф.И.О. » → «фио». */
const normHeader = (s) => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я]/g, '');

/**
 * @param {ArrayBuffer|Uint8Array} data содержимое .xlsx
 * @param {string} [fileName] имя файла — запасной источник названия месяца
 */
export function parseScheduleFile(data, fileName = '') {
  let wb;
  try {
    wb = XLSX.read(data, { type: 'array' });
  } catch {
    throw new ScheduleParseError('Не удалось прочитать файл. Нужен Excel-файл в формате .xlsx.');
  }
  return parseWorkbook(wb, fileName);
}

export function parseWorkbook(wb, fileName = '') {
  let firstError = null;
  for (const name of wb.SheetNames) {
    try {
      return parseSheet(wb.Sheets[name], name, fileName);
    } catch (e) {
      if (!(e instanceof ScheduleParseError)) throw e;
      firstError ??= e;
    }
  }
  throw firstError || new ScheduleParseError('В файле нет листов.');
}

function parseSheet(ws, sheetName, fileName) {
  if (!ws || !ws['!ref']) throw new ScheduleParseError(`Лист «${sheetName}» пуст.`);
  const range = XLSX.utils.decode_range(ws['!ref']);
  const merges = ws['!merges'] || [];

  const rawCell = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
  // Значение с учётом объединённых ячеек (значение хранится только в левой верхней).
  const mergedCell = (r, c) => {
    const direct = rawCell(r, c);
    if (direct && direct.v != null && direct.v !== '') return direct;
    const m = merges.find((mg) => r >= mg.s.r && r <= mg.e.r && c >= mg.s.c && c <= mg.e.c);
    return m ? rawCell(m.s.r, m.s.c) : direct;
  };
  const textOf = (cell) => (cell && cell.v != null ? String(cell.w ?? cell.v).trim() : '');
  const text = (r, c) => textOf(mergedCell(r, c));

  // 1. Строка дней: самая длинная последовательность 1,2,3…N в соседних колонках.
  const dayRowInfo = findDayRow(range, rawCell);
  if (!dayRowInfo) {
    throw new ScheduleParseError(
      `Лист «${sheetName}»: не найдена строка с номерами дней (числа 1, 2, 3 … ${MIN_DAYS}–${MAX_DAYS} подряд).`,
    );
  }
  const { row: dayRow, firstCol, days } = dayRowInfo;
  const dayCols = Array.from({ length: days }, (_, i) => firstCol + i);

  // 2. Колонка ФИО: заголовок «Ф.И.О.» в строке дней или выше (ближайший к ней).
  const fioCol = findHeaderCol(range, dayRow, text, FIO_HEADERS);
  if (fioCol == null) {
    throw new ScheduleParseError(
      `Лист «${sheetName}»: не найдена колонка «Ф.И.О.» (заголовок должен быть над данными сотрудников).`,
    );
  }
  const positionCol = findHeaderCol(range, dayRow, text, POSITION_HEADERS);

  // 3. Месяц и (если указан) год — из шапки над строкой дней.
  const { month, year, monthSource } = findMonth({
    range, dayRow, firstCol, lastCol: firstCol + days - 1, text, rawCell, sheetName, fileName,
  });
  if (!month) {
    throw new ScheduleParseError(
      `Лист «${sheetName}»: не удалось определить месяц — над номерами дней нет русского названия месяца (например, «декабрь»).`,
    );
  }

  // 4. Сотрудники: строки под строкой дней до первой пустой (дальше может быть другая таблица).
  const employees = [];
  const warnings = [];
  const seen = new Map();
  for (let r = dayRow + 1; r <= range.e.r; r++) {
    const fio = text(r, fioCol).replace(/\s+/g, ' ');
    if (!fio) {
      if (employees.length) break;
      continue;
    }
    if (FIO_HEADERS.has(normHeader(fio))) break; // началась следующая таблица

    const duties = [];
    dayCols.forEach((c, i) => {
      const v = textOf(rawCell(r, c)).replace(/[.,]0+$/, '');
      if (!v) return;
      if (KNOWN_MARKS.has(v)) duties.push({ day: i + 1, mark: v });
      else warnings.push(`${fio}, ${i + 1} число: отметка «${v}» не распознана — пропущена.`);
    });

    const count = (seen.get(fio) || 0) + 1;
    seen.set(fio, count);
    employees.push({
      name: count > 1 ? `${fio} (${count})` : fio,
      position: positionCol != null ? text(r, positionCol) : '',
      duties,
    });
  }
  if (!employees.length) {
    throw new ScheduleParseError(`Лист «${sheetName}»: под строкой с номерами дней нет сотрудников.`);
  }

  return { sheetName, month, year, monthSource, days, employees, warnings };
}

function dayNumber(cell) {
  if (!cell || cell.v == null) return null;
  const w = String(cell.w ?? '').trim();
  if (/^\d{1,2}$/.test(w)) return Number(w);
  if (cell.t === 'n' && Number.isInteger(cell.v) && cell.v >= 1 && cell.v <= MAX_DAYS) return cell.v;
  if (cell.t === 's' && /^\d{1,2}$/.test(cell.v.trim())) return Number(cell.v.trim());
  return null;
}

function findDayRow(range, rawCell) {
  for (let r = range.s.r; r <= range.e.r; r++) {
    let best = null;
    for (let c = range.s.c; c <= range.e.c; c++) {
      if (dayNumber(rawCell(r, c)) !== 1) continue;
      let n = 1;
      while (n < MAX_DAYS && c + n <= range.e.c && dayNumber(rawCell(r, c + n)) === n + 1) n++;
      if (n >= MIN_DAYS && (!best || n > best.days)) best = { row: r, firstCol: c, days: n };
    }
    if (best) return best;
  }
  return null;
}

function findHeaderCol(range, dayRow, text, names) {
  for (let r = dayRow; r >= range.s.r; r--) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      if (names.has(normHeader(text(r, c)))) return c;
    }
  }
  return null;
}

function findMonth({ range, dayRow, firstCol, lastCol, text, rawCell, sheetName, fileName }) {
  // Сначала ячейки шапки прямо над днями (обычно объединённая «декабрь»), потом вся шапка.
  const headerCells = [];
  for (let r = dayRow - 1; r >= range.s.r; r--) {
    for (let c = firstCol; c <= lastCol; c++) headerCells.push(text(r, c));
  }
  for (let r = range.s.r; r < dayRow; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      if (c < firstCol || c > lastCol) headerCells.push(text(r, c));
    }
  }
  const yearInHeader = headerCells.map(findYear).find(Boolean) ?? null;

  for (const t of headerCells) {
    const month = t && findRussianMonth(t);
    if (month) return { month, year: findYear(t) ?? yearInHeader, monthSource: `шапка: «${t}»` };
  }

  // Запасные источники: даты в строке дней (если это даты Excel), имя листа, имя файла.
  const first = rawCell(dayRow, firstCol);
  if (first?.t === 'n' && first.v > MAX_DAYS) {
    const d = XLSX.SSF.parse_date_code(first.v);
    if (d?.m) return { month: d.m, year: d.y, monthSource: 'даты в строке дней' };
  }
  for (const [label, t] of [['имя листа', sheetName], ['имя файла', fileName]]) {
    const month = t && findRussianMonth(t);
    if (month) return { month, year: findYear(t) ?? yearInHeader, monthSource: `${label}: «${t}»` };
  }
  return { month: null, year: null, monthSource: null };
}
