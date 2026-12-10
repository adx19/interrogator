import fc from "fast-check";
import { expect, test } from "vitest";

import { toSpeakable } from "../lib/speakable";

test.each([
  [
    "snake_case becomes spaced words",
    "Why does move_to_end run before the lookup?",
    "Why does move to end run before the lookup?",
  ],
  [
    "leading underscores are dropped",
    "What is _items used for?",
    "What is items used for?",
  ],
  [
    "double underscores around a name are dropped",
    "Why does __init__ set the lock?",
    "Why does init set the lock?",
  ],
  [
    "dotted names read as words",
    "Why call self._items.move_to_end here?",
    "Why call self items move to end here?",
  ],
  [
    "a file path reads as the file in its folder",
    "In linkly/cache.py, how is the limit enforced?",
    "In cache dot py in linkly, how is the limit enforced?",
  ],
  [
    "a file in a deeper folder keeps every folder",
    "Look at src/app/routes.ts for the guard.",
    "Look at routes dot ts in src app for the guard.",
  ],
  [
    "a file with no folder",
    "What does cache.py do when it is full?",
    "What does cache dot py do when it is full?",
  ],
  [
    "a path that ends the sentence keeps its full stop",
    "Explain the eviction in linkly/cache.py.",
    "Explain the eviction in cache dot py in linkly.",
  ],
  [
    "backticks and brackets are dropped",
    "What does `get(key)` return for [missing] keys?",
    "What does get key return for missing keys?",
  ],
  [
    "empty call brackets are dropped",
    "Is move_to_end() atomic?",
    "Is move to end atomic?",
  ],
  [
    "camelCase is split",
    "Why is getUserName called twice?",
    "Why is get User Name called twice?",
  ],
  [
    "an acronym stays whole inside camelCase",
    "What does parseHTTPResponse do?",
    "What does parse HTTP Response do?",
  ],
  [
    "known product names are not split",
    "Why use GitHub and PostgreSQL here?",
    "Why use GitHub and PostgreSQL here?",
  ],
  [
    "a sentence end is not a dotted name",
    "It stores the key. Then it returns.",
    "It stores the key. Then it returns.",
  ],
  [
    "plain text is unchanged",
    "How would you handle two requests at the same time?",
    "How would you handle two requests at the same time?",
  ],
])("%s", (_name, input, spoken) => {
  expect(toSpeakable(input)).toBe(spoken);
});

test("never leaves code symbols for the voice to spell out", () => {
  fc.assert(
    fc.property(fc.string(), (text) => {
      expect(toSpeakable(text)).not.toMatch(/[`_()[\]{}<>]/);
    }),
  );
});

test("never returns doubled or edge spaces", () => {
  fc.assert(
    fc.property(fc.string(), (text) => {
      const out = toSpeakable(text);
      expect(out).toBe(out.trim());
      expect(out).not.toMatch(/ {2}/);
    }),
  );
});
