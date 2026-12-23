/**
 * Splits an AI summary into the lead the card shows and the rest behind "Show more".
 *
 * The lead is the first `maxSentences` sentences. A sentence ends at ".", "!" or "?" followed by a space
 * and a capital letter, digit or opening quote/bracket; decimals ("91.9") and abbreviations common in
 * Indonesian addresses and money ("Jl. Raya", "Rp. 50 juta", "dll. Lalu") do not end one.
 */
const ABBREVIATIONS = /(?:^|\s)(?:jl|jln|no|rp|dll|dsb|dkk|tsb|st|dr|mr|mrs|ms|vs|e\.g|i\.e|etc|kec|kel|kab)\.$/i;
const BOUNDARY = /[.!?]["')\]]?\s+(?=["'(\[]?[A-Z0-9À-Ý])/g;

export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences: string[] = [];
  let start = 0;
  for (const match of clean.matchAll(BOUNDARY)) {
    const end = (match.index ?? 0) + match[0].trimEnd().length;
    const candidate = clean.slice(start, end);
    if (ABBREVIATIONS.test(candidate)) continue;
    sentences.push(candidate.trim());
    start = (match.index ?? 0) + match[0].length;
  }
  const tail = clean.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

export interface SummaryLead {
  lead: string;
  rest: string;
}

export function summaryLead(text: string, maxSentences = 2): SummaryLead {
  const sentences = splitSentences(text);
  if (sentences.length <= maxSentences) return { lead: sentences.join(" "), rest: "" };
  return { lead: sentences.slice(0, maxSentences).join(" "), rest: sentences.slice(maxSentences).join(" ") };
}
