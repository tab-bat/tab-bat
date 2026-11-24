import { intlLocale, t } from '@/lib/i18n';

/** A point in time as the settings show it: date and time, or "never". */
export function when(at: number | undefined): string {
  if (!at) return t.options.syncNever;
  return new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'short', timeStyle: 'short' }).format(
    at,
  );
}

/** How long ago, in words: "2 minutes ago", "yesterday". */
export function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60000);
  const format = new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 48 * 60) return format.format(-Math.round(minutes / 60), 'hour');
  return format.format(-Math.round(minutes / 1440), 'day');
}
