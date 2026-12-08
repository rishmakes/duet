import { open as openDialog } from "./dialog";

/** Where files go when no folder was chosen, as a designer reads it. */
export const DUET_EXPORTS = "Documents › Duet › Exports";

/** A folder named the short way: its last three parts, like Documents › Duet › Exports. */
export const folderName = (dir?: string) => (dir ? dir.split(/[\\/]/).filter(Boolean).slice(-3).join(" › ") : DUET_EXPORTS);

/** Ask where a project's files go. The same question everywhere a folder is picked: the menu, the Export page, the design export. */
export async function chooseFolder(title: string, current?: string): Promise<string | null> {
  const picked = await openDialog({ directory: true, title, defaultPath: current });
  return typeof picked === "string" && picked ? picked : null;
}
