const day = 86400000;

// datetime-local has no zone. Test both sides of a possible offset transition,
// accepting exactly one round trip (neither a skipped nor a repeated hour).
function scheduledTime(value: string, zone: string) {
  const wall = Date.parse(`${value}Z`);
  if (!Number.isFinite(wall)) return null;
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  function local(at: number) {
    const parts = Object.fromEntries(
      clock.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
    );
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  }
  const offsets = new Set([wall - day, wall + day].map((at) => local(at) - at));
  const matches = [...offsets].map((offset) => wall - offset).filter((time) => local(time) === wall);
  return matches.length === 1 ? matches[0] : null;
}

export function shiftWindow(
  value: string | null,
  zone: string,
  minutes: number,
  now = Date.now(),
): { error: string } | { start: number; end: number } {
  const start = value === null ? now : scheduledTime(value, zone);
  if (start === null)
    return { error: 'Choose an unambiguous time. A daylight saving change can skip or repeat an hour.' };
  if ((start <= now && value !== null) || start > now + 7 * day)
    return { error: 'Schedule a start in the next seven days.' };
  return { start, end: start + minutes * 60000 };
}
