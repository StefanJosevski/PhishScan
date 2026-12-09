// Builds a readable name for a scan of pasted email text, used everywhere the
// scan is shown (result screen, Recent Scans, Scan History, Copy report).

const MAX_PREVIEW = 40;
// Names are stored with the scan; very long subjects are shortened so the
// saved record stays reasonable. The UI truncates further with an ellipsis.
const MAX_SUBJECT = 150;

// Replace line breaks, tabs and other control characters with spaces, then
// collapse repeated whitespace.
const clean = (s: string) =>
  s
    .replace(/[\u0000-\u001F\u007F-\u009F​-‍﻿�]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).trimEnd()}...` : s);

// Text counts as readable if it has at least one letter or digit in any language.
const isReadable = (s: string) => /[\p{L}\p{N}]/u.test(s);

export function pastedScanName(text: string, now: Date = new Date()): string {
  const subjectMatch = text.match(/^[ \t]*subject[ \t]*:(.*)$/im);
  if (subjectMatch) {
    const subject = clean(subjectMatch[1]);
    if (isReadable(subject)) return cut(subject, MAX_SUBJECT);
  }

  const preview = clean(text);
  if (isReadable(preview)) return cut(preview, MAX_PREVIEW);

  const stamp = now.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return `Pasted email ${stamp}`;
}
