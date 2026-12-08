import { describe, expect, test } from "vitest";

import { applyGlossary } from "../lib/transcribe/glossary";

// One test per entry: the mishearing as Whisper wrote it, inside a real sentence.
describe("each glossary entry", () => {
  test.each([
    [
      "it avoids duplicates in post-gress.",
      "it avoids duplicates in Postgres.",
    ],
    ["we run postgress locally", "we run Postgres locally"],
    ["I store rows in post gress", "I store rows in Postgres"],
    ["Rolevel security is on", "Row level security is on"],
    [
      "role level security runs every query",
      "row level security runs every query",
    ],
    [
      "embeddings are stored with PPEV, 384 dimensions",
      "embeddings are stored with pgvector, 384 dimensions",
    ],
    ["the pg vector index", "the pgvector index"],
    [
      "so psychopaths configured with prepared threshold none",
      "so psycopg configured with prepared threshold none",
    ],
    [
      "so scikopage is configured with prepare threshold none",
      "so psycopg is configured with prepare threshold none",
    ],
  ])("%s", (heard, fixed) => {
    expect(applyGlossary(heard)).toBe(fixed);
  });
});

describe("the glossary leaves everything else alone", () => {
  test.each([
    "Postgres is the database",
    "pgvector stores embeddings",
    "psycopg is the driver",
    "the role level of the user is admin",
    "a vector of numbers",
    "the cache is cleared on write",
  ])("%s", (text) => {
    expect(applyGlossary(text)).toBe(text);
  });

  test("whole words only: a longer word that contains an entry is not changed", () => {
    expect(applyGlossary("psychopathsx and unpostgress")).toBe(
      "psychopathsx and unpostgress",
    );
  });

  test("it is case-insensitive for the heard word and fixes it once per occurrence", () => {
    expect(applyGlossary("Post-Gress then POSTGRESS")).toBe(
      "Postgres then Postgres",
    );
  });
});
