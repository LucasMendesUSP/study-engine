import type { QuestionLog, UserStats } from '../../../orchestrator/CONTRACTS.ts';

const MS_PER_DAY = 86_400_000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

export interface DayActivity {
  dateLocal: string;
  weekdayShort: string;
  completed: boolean;
  isToday: boolean;
}

function parseDateParts(dateStr: string): { year: number; month: number; day: number } {
  const match = DATE_PATTERN.exec(dateStr);
  if (match === null) {
    throw new Error(`Invalid local date format "${dateStr}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${dateStr}".`);
  }

  return { year, month, day };
}

function formatUtcDateParts(utcDate: Date): string {
  const year = String(utcDate.getUTCFullYear()).padStart(4, '0');
  const month = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats a Date in the device's local timezone as `YYYY-MM-DD`.
 */
export function formatLocalDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns the exact calendar-day difference (`todayLocal - lastCompletedDate`)
 * using UTC midnight timestamps of parsed Y/M/D components (DST-immune).
 */
export function diffInCalendarDays(todayLocal: string, lastCompletedDate: string): number {
  const today = parseDateParts(todayLocal);
  const last = parseDateParts(lastCompletedDate);

  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
  const lastUtc = Date.UTC(last.year, last.month - 1, last.day);

  return Math.round((todayUtc - lastUtc) / MS_PER_DAY);
}

/**
 * Computes the updated streak fields after completing a session on `todayLocal`.
 */
export function computeUpdatedStreak(
  stats: UserStats,
  todayLocal: string,
): Pick<UserStats, 'currentStreak' | 'longestStreak' | 'lastCompletedDate'> {
  if (stats.lastCompletedDate === null) {
    const currentStreak = 1;
    return {
      currentStreak,
      longestStreak: Math.max(stats.longestStreak, currentStreak),
      lastCompletedDate: todayLocal,
    };
  }

  const deltaDays = diffInCalendarDays(todayLocal, stats.lastCompletedDate);

  if (deltaDays < 0) {
    return {
      currentStreak: stats.currentStreak,
      longestStreak: Math.max(stats.longestStreak, stats.currentStreak),
      lastCompletedDate: stats.lastCompletedDate,
    };
  }

  if (deltaDays === 0) {
    return {
      currentStreak: stats.currentStreak,
      longestStreak: Math.max(stats.longestStreak, stats.currentStreak),
      lastCompletedDate: todayLocal,
    };
  }

  const currentStreak = deltaDays === 1 ? stats.currentStreak + 1 : 1;
  return {
    currentStreak,
    longestStreak: Math.max(stats.longestStreak, currentStreak),
    lastCompletedDate: todayLocal,
  };
}

/**
 * Returns the streak count to display on Home: resets visually to 0 if more than
 * 1 calendar day has elapsed since `lastCompletedDate`.
 */
export function getVisualStreak(stats: UserStats, todayLocal: string): number {
  if (stats.lastCompletedDate === null) {
    return stats.currentStreak;
  }
  const deltaDays = diffInCalendarDays(todayLocal, stats.lastCompletedDate);
  if (deltaDays > 1) {
    return 0;
  }
  return stats.currentStreak;
}

/**
 * Builds the chronological 7-day activity strip ending on `todayLocal`.
 */
export function getLast7DaysStatus(
  stats: UserStats,
  logs: QuestionLog[],
  todayLocal: string,
): DayActivity[] {
  const { year, month, day } = parseDateParts(todayLocal);

  const loggedDates = new Set<string>();
  for (const log of logs) {
    if (log.packId === stats.packId) {
      loggedDates.add(formatLocalDate(new Date(log.timestamp)));
    }
  }

  const result: DayActivity[] = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const utcDate = new Date(Date.UTC(year, month - 1, day + offset));
    const dateLocal = formatUtcDateParts(utcDate);
    const weekdayShort = WEEKDAYS_SHORT[utcDate.getUTCDay()] ?? '';

    let inActiveStreak = false;
    if (stats.lastCompletedDate !== null && stats.currentStreak > 0) {
      const deltaFromLast = diffInCalendarDays(stats.lastCompletedDate, dateLocal);
      inActiveStreak = deltaFromLast >= 0 && deltaFromLast < stats.currentStreak;
    }

    result.push({
      dateLocal,
      weekdayShort,
      completed: inActiveStreak || loggedDates.has(dateLocal),
      isToday: offset === 0,
    });
  }

  return result;
}
