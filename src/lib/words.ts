export const countWords = (text: string): number => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** "114 WORDS   ·   1 MIN READ" */
export function wordsLabel(words: number): string {
  return `${words.toLocaleString("en-US")} ${words === 1 ? "WORD" : "WORDS"}   ·   ${Math.max(Math.round(words / 220), 1)} MIN READ`;
}
