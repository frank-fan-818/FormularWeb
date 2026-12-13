export function formatNationality(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/(\p{L})([\p{L}\p{M}]*)/gu,
    (_, initial: string, rest: string) => initial.toUpperCase() + rest.toLowerCase());
}

export function formatDriverSearchSubtitle(subtitle: string): string {
  const [nationality, code] = subtitle.split(' | ');
  if (code) return `${formatNationality(nationality)} | ${code}`;
  // A driver without a nationality can have a timing code alone.
  return /^[A-Z0-9]{3}$/.test(subtitle) ? subtitle : formatNationality(subtitle);
}
