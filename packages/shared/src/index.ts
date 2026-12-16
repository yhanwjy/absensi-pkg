export * from './types';
export * from './cacheEngine';
export * from './faceEngine';
export * from './gpsGuard';

export function formatDurationMinutes(totalMinutes: number): string {
  if (!totalMinutes || totalMinutes <= 0) return '0j 0m';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}j ${m}m`;
}

export function formatIndonesianDate(dateStr: string): string {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}
