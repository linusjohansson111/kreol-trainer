const KEYS: Record<string, string> = {
  "Top 100": "1",
  "Words 101–250": "2",
  "Words 251–500": "3",
  "Words 501–1000": "4",
  Phrases: "5",
};

/** The colour slot for a deck group; user groups share one. */
export function groupKey(group: string): string {
  return KEYS[group] ?? "6";
}
