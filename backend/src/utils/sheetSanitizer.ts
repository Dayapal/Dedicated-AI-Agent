const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection payloads (=, +, -, @, \t, \r)
 * by prefixing a leading single quote (') so Sheets renders them as literal text.
 */
export function sanitizeSheetCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.length === 0) return "";
  return FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
}

/**
 * Truncates long descriptions safely for spreadsheet cells while applying formula injection defense.
 */
export function sanitizeSheetTextPreview(
  value: string | null | undefined,
  maxLength = 4000,
): string {
  if (!value) return "";
  const trimmed = value.length > maxLength ? `${value.slice(0, maxLength - 3)}...` : value;
  return sanitizeSheetCell(trimmed);
}

/**
 * Constructs a safe Google Sheets =HYPERLINK(...) formula ONLY for validated http(s) URLs.
 * Missing or invalid URLs fall back to sanitized plain text ("Not Available").
 */
export function buildSafeHyperlinkFormula(
  rawUrl: string | null | undefined,
  label?: string,
): string {
  if (!rawUrl || !rawUrl.trim() || rawUrl === "Not Available") {
    return "Not Available";
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return "Not Available";
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "Not Available";
  }

  const safeUrl = parsed.toString().replace(/"/g, "%22");
  const safeLabel = (label?.trim() || safeUrl).replace(/"/g, "'").slice(0, 140);
  return `=HYPERLINK("${safeUrl}", "${safeLabel}")`;
}
