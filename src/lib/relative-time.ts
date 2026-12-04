/**
 * A moment as a status names it: the time alone when it is today ("10:42"), else with the
 * date. In the local time zone.
 */
export function clockText(at: number, now: number, locale: string): string {
  const today = new Date(at).toDateString() === new Date(now).toDateString();
  return new Intl.DateTimeFormat(
    locale,
    today ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' },
  ).format(at);
}

/** "5 minutes ago", "yesterday", "3 days ago": how long ago something was. */
export function agoText(at: number, now: number, locale: string): string {
  const time = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const minutes = Math.round((at - now) / 60_000);
  if (Math.abs(minutes) < 60) return time.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return time.format(hours, 'hour');
  return time.format(Math.round(hours / 24), 'day');
}
