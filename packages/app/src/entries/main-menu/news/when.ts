/** An event's start in the player's zone: weekday, day, month, hour and minute. */
export function formatEventStart(startsAt: number, tag: string): string {
  return new Intl.DateTimeFormat(tag, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(startsAt);
}
