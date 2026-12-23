/** Formatting helpers of the webview. */

/**
 * Formats an unlock date as "YYYY-MM-DD @HH:MM:SS".
 *
 * @param dateValue - A date, ISO-8601 or SQLite CURRENT_TIMESTAMP text
 */
export function formatUnlockDate(dateValue: string | Date): string {
  const dateString =
    typeof dateValue === "string" ? dateValue : dateValue.toISOString();
  const [date, time] = dateString.split(/[T ]/);
  if (!date) {
    return dateString;
  }
  if (!time) {
    return date;
  }
  return `${date} @${time.split(".")[0]}`;
}
