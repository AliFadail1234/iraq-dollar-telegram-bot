import { TIMEZONES } from '../types/bot';

export interface CronScheduleInfo {
  morningLocal: string;
  eveningLocal: string;
  morningUtc: string;
  eveningUtc: string;
  morningCron: string;
  eveningCron: string;
  combinedCron: string | null;
  offsetHours: number;
  timezoneLabel: string;
  crons: Array<{ expression: string; label: string; localTime: string; utcTime: string }>;
}

function parseTime(value: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return { hour: 9, minute: 0 };
  }
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return { hour, minute };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toUtcTime(hour: number, minute: number, offsetHours: number): { hour: number; minute: number } {
  const totalMinutes = hour * 60 + minute - Math.round(offsetHours * 60);
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  return {
    hour: Math.floor(normalized / 60),
    minute: normalized % 60,
  };
}

export function formatArabic12Hour(time24: string): string {
  const { hour, minute } = parseTime(time24);
  const period = hour < 12 ? 'صباحاً' : 'مساءً';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${pad2(h12)}:${pad2(minute)} ${period}`;
}

export function computeCronSchedule(
  timezoneId: string,
  morningTime: string,
  eveningTime: string
): CronScheduleInfo {
  const tz = TIMEZONES.find((t) => t.id === timezoneId) ?? TIMEZONES[0];
  const mLocal = parseTime(morningTime);
  const eLocal = parseTime(eveningTime);

  const mUtc = toUtcTime(mLocal.hour, mLocal.minute, tz.offsetHours);
  const eUtc = toUtcTime(eLocal.hour, eLocal.minute, tz.offsetHours);

  const morningCron = `${mUtc.minute} ${mUtc.hour} * * *`;
  const eveningCron = `${eUtc.minute} ${eUtc.hour} * * *`;

  let combinedCron: string | null = null;
  if (mUtc.minute === eUtc.minute) {
    const hours = Array.from(new Set([mUtc.hour, eUtc.hour])).sort((a, b) => a - b);
    combinedCron = `${mUtc.minute} ${hours.join(',')} * * *`;
  }

  const crons =
    morningCron === eveningCron
      ? [
          {
            expression: morningCron,
            label: 'نشرة يومية',
            localTime: `${pad2(mLocal.hour)}:${pad2(mLocal.minute)}`,
            utcTime: `${pad2(mUtc.hour)}:${pad2(mUtc.minute)} UTC`,
          },
        ]
      : [
          {
            expression: morningCron,
            label: 'النشرة الصباحية',
            localTime: `${pad2(mLocal.hour)}:${pad2(mLocal.minute)}`,
            utcTime: `${pad2(mUtc.hour)}:${pad2(mUtc.minute)} UTC`,
          },
          {
            expression: eveningCron,
            label: 'النشرة المسائية',
            localTime: `${pad2(eLocal.hour)}:${pad2(eLocal.minute)}`,
            utcTime: `${pad2(eUtc.hour)}:${pad2(eUtc.minute)} UTC`,
          },
        ];

  return {
    morningLocal: `${pad2(mLocal.hour)}:${pad2(mLocal.minute)}`,
    eveningLocal: `${pad2(eLocal.hour)}:${pad2(eLocal.minute)}`,
    morningUtc: `${pad2(mUtc.hour)}:${pad2(mUtc.minute)}`,
    eveningUtc: `${pad2(eUtc.hour)}:${pad2(eUtc.minute)}`,
    morningCron,
    eveningCron,
    combinedCron,
    offsetHours: tz.offsetHours,
    timezoneLabel: tz.label,
    crons,
  };
}
