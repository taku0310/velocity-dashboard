// <input type="date"> の値（その土地の日付 YYYY-MM-DD）と、保存する ISO 文字列の変換。

export function toInputDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function dayStart(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function dayEnd(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

// 日付が original と同じなら、original の時刻を残す。
export function fromInputDate(
  value: string,
  edge: (date: Date) => Date,
  original?: string,
): string | undefined {
  if (!value) return undefined;
  if (original && toInputDate(original) === value) return original;
  return edge(new Date(`${value}T00:00:00`)).toISOString();
}
