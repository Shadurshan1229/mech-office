/** Copies, and tells for a moment that it did. */
export function copyText(text: string, tell: (done: boolean) => void): void {
  navigator.clipboard.writeText(text).then(
    () => {
      tell(true);
      window.setTimeout(() => tell(false), 1500);
    },
    () => {},
  );
}
