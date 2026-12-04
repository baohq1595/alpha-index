/** Escape text for the HTML parse mode of chat notifiers: only &, < and > (and quotes for attributes) are special. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** `YYYY-MM-DD HH:mm` in the display time zone. Storage stays UTC; this is display only. */
export function formatTime(ms: number, tz: string, withDate = true): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  const hm = `${parts.hour}:${parts.minute}`;
  return withDate ? `${parts.year}-${parts.month}-${parts.day} ${hm}` : hm;
}

/** Short zone label, e.g. `GMT+7`. */
export function zoneLabel(ms: number, tz: string): string {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms));
  return p.find((x) => x.type === 'timeZoneName')?.value ?? tz;
}

/** Calendar day key (`YYYY-MM-DD`) of an instant in a time zone. */
export function dayKey(ms: number, tz: string): string {
  return formatTime(ms, tz).slice(0, 10);
}
