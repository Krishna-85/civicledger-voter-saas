/**
 * Escapes a value for safe CSV output and neutralizes spreadsheet formula injection
 * (values starting with =, +, -, @, tab, or carriage return).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function sanitizeSpreadsheetValue(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

export function sanitizePlainText(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F<>]/g, "").trim();
}
