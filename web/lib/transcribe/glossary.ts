// Whole-word fixes for words Whisper reliably mishears in developer talk. Only clear
// cases: each entry is a mishearing seen in a test recording that is not a real word in
// this app's setting. "vector" alone is not here, because it is a real word.
type Entry = { heard: RegExp; fixed: string; keepCase?: boolean };

const ENTRIES: Entry[] = [
  { heard: /\bpost[- ]?gress\b/gi, fixed: "Postgres" },
  { heard: /\brolevel\b/gi, fixed: "Row level", keepCase: true },
  {
    heard: /\brole level security\b/gi,
    fixed: "row level security",
    keepCase: true,
  },
  { heard: /\bppev\b/gi, fixed: "pgvector" },
  { heard: /\bpg[- ]vector\b/gi, fixed: "pgvector" },
  { heard: /\bpsychopaths\b/gi, fixed: "psycopg" },
  { heard: /\bscikopage\b/gi, fixed: "psycopg" },
  { heard: /\bcash\b/gi, fixed: "cache", keepCase: true },
  { heard: /\bred off\b/gi, fixed: "trade-off", keepCase: true },
  { heard: /\b5-4 4\b/g, fixed: "FIFO" },
  { heard: /\bfee foe\b/gi, fixed: "FIFO" },
];

function withCapital(match: string, fixed: string): string {
  return /^\p{Lu}/u.test(match)
    ? fixed[0].toUpperCase() + fixed.slice(1)
    : fixed;
}

export function applyGlossary(text: string): string {
  return ENTRIES.reduce(
    (current, { heard, fixed, keepCase }) =>
      current.replace(heard, (match) =>
        keepCase ? withCapital(match, fixed) : fixed,
      ),
    text,
  );
}
