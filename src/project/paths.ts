/**
 * File paths, one way everywhere (#483). On Windows a folder and a name were joined with "/" in one
 * place and "\" in another, so one file was listed twice on Home. Every path Duet keeps or compares
 * goes through `filePath`, and every join through `joinPath`. Read the Windows rules in the duet-dev
 * skill before changing this.
 */

/** A Windows path: a drive letter (C:\ or C:/) or a network share (\\server). */
const isWindows = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || /^\\\\/.test(p);

/**
 * How each Windows file was first written, by its letters without capitals. Windows takes C:\Users\RISH and
 * C:\Users\rish as one folder and gives out both, so a file keeps the spelling it was first met with (#483).
 */
const spelled = new Map<string, string>();

/**
 * The one spelling of a path. On Windows: "\" between every part, the drive letter in capitals, no
 * doubled "\", and one choice of capitals for a file. Mac and Linux paths come back as they are.
 */
export function filePath(p: string): string {
  if (!isWindows(p)) return p;
  const path = tidy(p);
  const key = path.toLowerCase();
  if (!spelled.has(key)) spelled.set(key, path);
  return spelled.get(key)!;
}

/** A file was given this name just now, maybe only with other capitals: from here on this is its spelling. */
export function respell(p: string): string {
  if (!isWindows(p)) return p;
  const path = tidy(p);
  spelled.set(path.toLowerCase(), path);
  return path;
}

function tidy(p: string): string {
  const share = p.startsWith("\\\\");
  const one = p.replace(/[\\/]+/g, "\\");
  const out = share ? `\\${one}` : one;
  return /^[a-z]:/.test(out) ? out[0].toUpperCase() + out.slice(1) : out;
}

/** A name inside a folder, joined with the folder's own separator, so a Windows folder never gets a "/". */
export function joinPath(dir: string, name: string): string {
  if (dir.endsWith("/") || dir.endsWith("\\")) return filePath(dir + name);
  const sep = isWindows(dir) || (dir.includes("\\") && !dir.includes("/")) ? "\\" : "/";
  return filePath(`${dir}${sep}${name}`);
}
