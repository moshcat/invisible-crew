// Message templates the Mock_Layer renders, standing in for the files in
// `apps/<crew>/templates/<locale>/`. Each template renders once per locale,
// as Herald does. Texts follow the examples in docs/api.md.

import type { Locale } from '../lib/api/contractTypes.ts'
import type { LocalizedText } from './state.ts'
import { localTime, weekdayOf } from './time.ts'

const DAY_NAMES: Record<Locale, readonly string[]> = {
  id: ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
}

const MONTH_NAMES: Record<Locale, readonly string[]> = {
  id: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
}

/** Indonesian timezone abbreviations used in rendered texts. */
const TIMEZONE_LABELS: Record<string, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Pontianak': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
}

/** Label of a timezone in rendered texts, e.g. `WITA`, else `UTC+08:00`. */
export function timezoneLabel(timeZone: string, offset: string): string {
  return TIMEZONE_LABELS[timeZone] ?? `UTC${offset}`
}

/** `Sabtu 9 Jan 2027`, or `Sabtu, 9 Jan 2027` with `comma`. */
export function dayDate(date: string, locale: Locale, comma = false): string {
  const [year, month, day] = date.split('-').map(Number)
  const weekday = DAY_NAMES[locale][weekdayOf(date)]
  return `${weekday}${comma ? ',' : ''} ${day} ${MONTH_NAMES[locale][month - 1]} ${year}`
}

/** What a series reminder or notice says about one occurrence. */
export type OccurrenceText = {
  title: string
  location: string
  date: string
  start: string
  end: string
  /** e.g. `WITA`. */
  tz: string
}

type SeriesReminderRenderer = (o: OccurrenceText) => LocalizedText

const SERIES_REMINDERS: Record<string, SeriesReminderRenderer> = {
  reminder_day_before: (o) => ({
    id: `Besok: ${o.title}, ${dayDate(o.date, 'id')}, ${localTime(o.start)} ${o.tz} di ${o.location}.`,
    en: `Tomorrow: ${o.title}, ${dayDate(o.date, 'en')}, ${localTime(o.start)} ${o.tz} at ${o.location}.`,
  }),
  reminder_hour_before: (o) => ({
    id: `Satu jam lagi: ${o.title} dimulai pukul ${localTime(o.start)} ${o.tz}.`,
    en: `In one hour: ${o.title} starts at ${localTime(o.start)} ${o.tz}.`,
  }),
}

/** True when `template` can be used as a series reminder. */
export function isSeriesReminderTemplate(template: string): boolean {
  return Object.hasOwn(SERIES_REMINDERS, template)
}

export function renderSeriesReminder(template: string, occurrence: OccurrenceText): LocalizedText | null {
  return Object.hasOwn(SERIES_REMINDERS, template) ? SERIES_REMINDERS[template](occurrence) : null
}

/** `occurrence_moved`: the meeting on `fromDate` moves to `occurrence`. */
export function renderMovedNotice(fromDate: string, occurrence: OccurrenceText): LocalizedText {
  const times = `${localTime(occurrence.start)}–${localTime(occurrence.end)} ${occurrence.tz}`
  return {
    id: `Pertemuan ${dayDate(fromDate, 'id', true)} dipindah ke ${dayDate(occurrence.date, 'id', true)}, ${times}.`,
    en: `The meeting on ${dayDate(fromDate, 'en', true)} moves to ${dayDate(occurrence.date, 'en', true)}, ${times}.`,
  }
}

/** `occurrence_skipped`: the meeting on `date` does not take place. */
export function renderSkippedNotice(date: string): LocalizedText {
  return {
    id: `Pertemuan ${dayDate(date, 'id', true)} ditiadakan.`,
    en: `The meeting on ${dayDate(date, 'en', true)} is cancelled.`,
  }
}
