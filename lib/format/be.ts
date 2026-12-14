const euro = new Intl.NumberFormat("nl-BE", {
  style: "currency",
  currency: "EUR",
});

const date = new Intl.DateTimeFormat("nl-BE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** Format a euro amount with Belgian grouping, for example € 1.028,50. */
export function formatEur(amount: number): string {
  return euro.format(amount);
}

/** Format an integer cent amount. 102850 becomes € 1.028,50. */
export function formatEurFromCents(cents: number): string {
  return euro.format(cents / 100);
}

/** Format an ISO date (YYYY-MM-DD) as dd/mm/jjjj. Invalid input is returned unchanged. */
export function formatBelgianDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return date.format(parsed);
}
