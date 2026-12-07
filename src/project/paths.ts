/**
 * File paths, one way everywhere (#483). On Windows a folder and a name were joined with "/" in one
 * place and "\" in another, so one file was listed twice on Home. Every path Duet keeps or compares
 * goes through `filePath`, and every join through `joinPath`. Read the Windows rules in the duet-dev
 * skill before changing this.
 */

/** A Windows path: a drive letter (C:\ or C:/) or a network share (\\server). */
const isWindows = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || /^\\\\/.test(p);

/**
 * The one spelling of a path. On Windows: "\" between every part, the drive letter in capitals, no
 * doubled "\". Mac and Linux paths come back as they are.
 */
export function filePath(p: string): string {
  if (!isWindows(p)) return p;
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
