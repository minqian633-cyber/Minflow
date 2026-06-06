export function getImageCountForRequest(multiplier: string) {
  const count = Number.parseInt(multiplier, 10);
  if (!Number.isFinite(count)) return 1;

  return Math.min(Math.max(count, 1), 8);
}
