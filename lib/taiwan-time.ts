/** A stored time, in UTC. SQLite writes a space between date and time, `toISOString` a `T`. */
const STORED_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/;

/** Taiwan is eight hours ahead of UTC, all year round. */
const TAIWAN_OFFSET_MS = 8 * 60 * 60 * 1000;

/** A stored time as `YYYY-MM-DD HH:MM` in Taiwan, or '' for none and for what is no such time. */
export function taiwanTime(stored: string | null): string {
  const [, date, clock] = STORED_TIME.exec(stored ?? '') ?? [];
  const utc = Date.parse(`${date}T${clock}Z`);
  if (Number.isNaN(utc)) return '';
  return new Date(utc + TAIWAN_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 16);
}

/** The day in Taiwan of a stored time, `YYYY-MM-DD`, or '' where taiwanTime gives none. */
export function taiwanDate(stored: string | null): string {
  return taiwanTime(stored).slice(0, 10);
}
