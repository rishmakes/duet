/**
 * Words picked on screen, such as a chat message, copy as plain words. Without this, Copy went to
 * the design instead: with something selected on the canvas, the clipboard got that design written
 * out as code, full of brackets and slashes, in place of the words.
 */

/** The words as they should land on the clipboard: no hard spaces or hidden marks, no spaces at line ends. */
export function plainWords(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[ \t]+$/gm, "")
    .trim();
}

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
};

/** The words picked on screen right now, outside any box being typed in. Empty when none are. */
export function pickedWords(e: Event): string {
  if (typing(e.target) || typing(document.activeElement)) return "";
  const picked = window.getSelection();
  if (!picked || picked.isCollapsed) return "";
  return plainWords(picked.toString());
}

/** Copy and Cut with words picked: the words go to the clipboard as plain text, and the design is left alone. Runs before every other Copy. */
export function copyWordsFirst() {
  const take = (e: ClipboardEvent) => {
    const words = pickedWords(e);
    if (!words) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    e.clipboardData?.setData("text/plain", words);
  };
  window.addEventListener("copy", take, true);
  window.addEventListener("cut", take, true);
}
