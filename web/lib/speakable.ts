// Turns a question into text the browser's voice can say naturally. Used only for speech;
// the question on screen is never changed. Code names are spoken as plain words, so
// `self._items.move_to_end` is heard as "self items move to end" and `linkly/cache.py`
// as "cache dot py in linkly".

const FILE_EXTENSIONS = new Set([
  "py",
  "js",
  "jsx",
  "ts",
  "tsx",
  "mjs",
  "cjs",
  "json",
  "md",
  "yml",
  "yaml",
  "toml",
  "sql",
  "html",
  "css",
  "txt",
  "sh",
  "go",
  "java",
  "rs",
  "rb",
  "php",
  "cs",
  "c",
  "cpp",
  "h",
  "env",
  "lock",
  "xml",
  "ini",
  "cfg",
]);

// Names with inner capitals that are one word to a listener.
const WHOLE_NAMES = new Set([
  "GitHub",
  "GitLab",
  "JavaScript",
  "TypeScript",
  "PostgreSQL",
  "MySQL",
  "MongoDB",
  "FastAPI",
  "GraphQL",
  "OAuth",
  "DevOps",
  "LinkedIn",
  "YouTube",
  "iOS",
  "macOS",
  "PyPI",
  "NumPy",
  "SQLite",
  "WebSocket",
  "JSON",
  "OpenAPI",
]);

function pieceWords(piece: string): string {
  if (WHOLE_NAMES.has(piece)) return piece;
  return piece
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

function words(name: string): string {
  return name
    .replace(/([A-Za-z_])\.(?=[A-Za-z_])/g, "$1 ")
    .split(/[\s_]+/)
    .filter(Boolean)
    .map(pieceWords)
    .join(" ");
}

function speakCore(core: string): string {
  if (/^(e\.g|i\.e)$/i.test(core)) return core;
  if (core.includes("/")) {
    const parts = core.split("/").filter((p) => p !== "" && p !== ".");
    const file = parts[parts.length - 1] ?? "";
    const dot = file.lastIndexOf(".");
    const ext = dot > 0 ? file.slice(dot + 1).toLowerCase() : "";
    if (FILE_EXTENSIONS.has(ext)) {
      const folders = parts.slice(0, -1).map(words).filter(Boolean).join(" ");
      const spoken = `${words(file.slice(0, dot))} dot ${ext}`;
      return folders ? `${spoken} in ${folders}` : spoken;
    }
    return parts.map(words).filter(Boolean).join(" ");
  }
  const dot = core.lastIndexOf(".");
  const ext = dot > 0 ? core.slice(dot + 1).toLowerCase() : "";
  if (FILE_EXTENSIONS.has(ext))
    return `${words(core.slice(0, dot))} dot ${ext}`;
  return words(core);
}

function speakToken(token: string): string {
  const [, lead = "", core = "", trail = ""] =
    /^(["']*)(.*?)([.,;:?!"']*)$/.exec(token) ?? [];
  const spoken = core ? speakCore(core) : "";
  return `${lead}${spoken}${trail}`;
}

// Operators read by what they mean. Longer ones first, so "!=" is not read as "=".
const OPERATORS: [RegExp, string][] = [
  [/->/g, " returns "],
  [/!=/g, " not equal to "],
  [/==/g, " equals "],
  [/<=/g, " less than or equal to "],
  [/>=/g, " greater than or equal to "],
  [/:/g, ", "], // a type hint or a list: a pause, never the word "colon"
];

export function toSpeakable(text: string): string {
  const tokens = OPERATORS.reduce(
    (current, [symbol, spoken]) => current.replace(symbol, spoken),
    text,
  )
    .replace(/[`[\]{}<>()]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map(speakToken)
    .filter(Boolean);
  let out = "";
  for (const token of tokens) {
    out += out && !/^[.,;:?!]+$/.test(token) ? ` ${token}` : token;
  }
  return out.replace(/\s+/g, " ").trim();
}
