import { speedFromFootage } from "../document/time";
import { invoke } from "@tauri-apps/api/core";
import { open } from "../ui/dialog";
import { newId } from "../commands";
import type { PlaceItem } from "../commands";
import type { MediaItem } from "../document/types";
import { currentDoc, dispatch, select } from "../state/store";
import { addPicture } from "../project/assets";
import { fileLength } from "./clips";
import { keepDropped } from "./scene";

/** Bringing clips, sounds, pictures and whole folders into Clips, and from Clips onto the timeline. */

const VIDEO = ["mp4", "mov", "m4v", "webm", "mkv", "avi"];
const SOUND = ["mp3", "wav", "m4a", "aac", "aiff", "aif", "ogg", "flac"];
const PICTURE = ["png", "jpg", "jpeg", "gif", "webp", "heic", "bmp", "tif"];

/** What a file is, going by its name. */
export function mediaKind(path: string): MediaItem["kind"] | null {
  const ext = (path.split(".").pop() ?? "").toLowerCase();
  return VIDEO.includes(ext) ? "video" : SOUND.includes(ext) ? "sound" : PICTURE.includes(ext) ? "image" : null;
}

const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** The type a clip dragged out of Clips carries. */
export const CLIP_DRAG = "application/x-duet-clip";

/** The type a picture dragged out of Layers carries: the ids of the pictures. */
export const LAYER_DRAG = "application/x-duet-layer";

/** The pictures among these layers, as things that can land on the timeline. */
export function layerPictures(ids: string[]): ToPlace[] {
  const doc = currentDoc();
  return ids.flatMap((id) => {
    const el = doc.elements[id];
    return el && el.type === "image" && el.src ? [{ src: el.src, kind: "image" as const, name: el.name, seconds: PICTURE_SECONDS }] : [];
  });
}

/**
 * Pictures that already sit in the design (the references in Layers) put in a scene from a moment, one after
 * another, as new clips, in one step that one undo takes back. The originals stay where they are.
 */
export function placeLayerPictures(sceneId: string, ids: string[], at: number, where: PlaceWhere = {}): string[] {
  const doc = currentDoc();
  const items: PlaceItem[] = ids.flatMap((id) => {
    const el = doc.elements[id];
    if (!el || el.type !== "image" || !el.src) return [];
    return [{ id: newId("image"), type: "image" as const, src: el.src, name: el.name, seconds: PICTURE_SECONDS, width: el.width, height: el.height }];
  });
  if (!items.length || !doc.elements[sceneId]) return [];
  dispatch("place_media", { id: sceneId, items, at, ...where });
  const placed = items.map((it) => it.id).filter((id) => currentDoc().elements[id]);
  if (placed.length) select(placed);
  return placed;
}

interface Found {
  path: string;
  name: string;
  folder: string;
  dir: boolean;
}

/**
 * Files and folders from the computer, as things for Clips. A folder comes in whole, every subfolder kept as
 * it is, and its files stay where they are. They go into the folder given, or at the top.
 */
export async function mediaFrom(paths: string[], into?: string): Promise<MediaItem[]> {
  const out: MediaItem[] = [];
  for (const path of paths) {
    const kind = mediaKind(path);
    if (kind) {
      out.push({ id: newId("clip"), name: nameOf(path), kind, src: path, ...(into ? { folderId: into } : {}) });
      continue;
    }
    let found: Found[];
    try {
      found = await invoke<Found[]>("media_scan", { path });
    } catch {
      continue; // not a folder, and not a kind Clips holds
    }
    const top: MediaItem = { id: newId("folder"), name: nameOf(path), kind: "folder", ...(into ? { folderId: into } : {}) };
    out.push(top);
    const folders = new Map<string, string>([["", top.id]]);
    for (const f of found) {
      const parent = folders.get(f.folder) ?? top.id;
      if (f.dir) {
        const id = newId("folder");
        folders.set(f.folder ? `${f.folder}/${f.name}` : f.name, id);
        out.push({ id, name: f.name, kind: "folder", folderId: parent });
      } else {
        const k = mediaKind(f.path);
        if (k) out.push({ id: newId("clip"), name: f.name, kind: k, src: f.path, folderId: parent });
      }
    }
  }
  return out;
}

/** Ask for clips, music and pictures, and put them in Clips. */
export async function pickIntoClips(into?: string) {
  const picked = await open({ multiple: true, title: "Add clips, music, pictures", filters: [{ name: "Clips, music and pictures", extensions: [...VIDEO, ...SOUND, ...PICTURE] }] });
  const paths = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
  const items = await mediaFrom(paths, into);
  if (items.length) dispatch("add_media", { items });
}

/** Ask for a folder, and bring it into Clips whole. */
export async function pickFolderIntoClips(into?: string) {
  const picked = await open({ directory: true, multiple: false, title: "Add a folder of clips" });
  const path = Array.isArray(picked) ? picked[0] : picked;
  if (!path) return;
  const items = await mediaFrom([path], into);
  if (items.length) dispatch("add_media", { items });
}

// how long each clip plays, found once and kept while Duet is open
const lengths = new Map<string, number | "busy" | "failed">();
const waiting = new Set<() => void>();

/** How long a clip or sound plays, once found. Asks in the background, and calls back when it knows. */
export function lengthOf(item: MediaItem, then: () => void): number | null {
  if (item.kind === "folder" || item.kind === "image" || !item.src) return null;
  if (typeof item.length === "number") return item.length;
  const known = lengths.get(item.src);
  if (typeof known === "number") return known;
  waiting.add(then);
  if (!known) {
    const src = item.src;
    lengths.set(src, "busy");
    const ask = item.kind === "video" ? invoke<{ duration: number }>("video_info", { path: src }).then((i) => i.duration) : fileLength(src);
    void ask
      .then((d) => lengths.set(src, d))
      .catch(() => lengths.set(src, "failed"))
      .finally(() => {
        const calls = [...waiting];
        waiting.clear();
        calls.forEach((c) => c());
      });
  }
  return null;
}

/** How long a picture stays on the timeline when it is dropped there. */
export const PICTURE_SECONDS = 3;

/** Where footage from Media goes: a track in Edit (at its top edge, a new one above it), or above a layer in Motion. */
export interface PlaceWhere {
  track?: { index: number };
  aside?: boolean;
  /** Edit with Cmd: what is later on the track moves along, instead of being covered. */
  push?: boolean;
  above?: string | null;
  layers?: boolean;
}

/** One thing from Media on its way to the timeline. */
export interface ToPlace {
  src: string;
  kind: MediaItem["kind"];
  name: string;
  /** How long it runs, when Media knows: for the ghost on the timeline while it is dragged. For a part, the part's length. */
  seconds?: number;
  /** A part of a clip or sound marked in the clip preview: the second in its file where it starts (#322). */
  from?: number;
}

/** What is being dragged from Media right now, so the timeline can show where it will land before it is let go. */
let dragging: ToPlace[] = [];
export const draggedFootage = () => dragging;
export const setDraggedFootage = (list: ToPlace[]) => (dragging = list);

/**
 * Clips, sounds and pictures from Media put in a scene from a moment, one after another, in one step that one
 * undo takes back. Each file is read first for its length and size. Returns what could not be read.
 */
/** How long a dropped clip runs and where in its file it starts: the marked part when there is one, inside the file, else all of it (#322). */
export function partOf(item: ToPlace, fileSeconds: number): { seconds: number; clipFrom?: number } {
  if (item.from === undefined || !item.seconds) return { seconds: fileSeconds };
  const from = Math.max(0, Math.min(item.from, fileSeconds));
  const seconds = Math.min(item.seconds, fileSeconds - from);
  return seconds > 0 ? { seconds, ...(from > 0 ? { clipFrom: from } : {}) } : { seconds: fileSeconds };
}

export async function placeFromClips(sceneId: string, list: ToPlace | ToPlace[], at: number, where: PlaceWhere = {}): Promise<string[]> {
  const problems: string[] = [];
  const items: PlaceItem[] = [];
  let filmed = 0;
  for (const item of Array.isArray(list) ? list : [list]) {
    try {
      if (item.kind === "video") {
        const info = await invoke<{ duration: number; width: number; height: number; fps: number }>("video_info", { path: item.src });
        filmed ||= info.fps;
        items.push({ id: newId("video"), type: "video", src: item.src, name: item.name, ...partOf(item, info.duration), width: info.width, height: info.height });
      } else if (item.kind === "sound") {
        items.push({ id: newId("sound"), type: "sound", src: item.src, name: item.name, ...partOf(item, await fileLength(item.src)), width: 1, height: 1 });
      } else if (item.kind === "image") {
        const bin = atob(await invoke<string>("read_binary_file", { path: item.src }));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const pic = await addPicture(item.name, bytes);
        items.push({ id: newId("image"), type: "image", src: pic.src, name: item.name, seconds: PICTURE_SECONDS, width: pic.width, height: pic.height });
      }
    } catch (e) {
      problems.push(`${item.name}: ${String(e instanceof Error ? e.message : e)}`);
    }
  }
  if (!items.length || !currentDoc().elements[sceneId]) return problems;
  // the first clip in a scene sets its speed (#418)
  const speed = speedFromFootage(currentDoc(), sceneId, filmed);
  if (speed) dispatch("set_fps", { id: sceneId, fps: speed });
  dispatch("place_media", { id: sceneId, items, at, ...where });
  const placed = items.map((it) => it.id).filter((id) => currentDoc().elements[id]);
  if (placed.length) select(placed);
  return problems;
}

/** Where files dragged in from the computer are, when the system says so. */
export function droppedPaths(data: DataTransfer): string[] {
  const out: string[] = [];
  for (const kind of ["text/uri-list", "public.file-url", "text/plain"]) {
    for (const line of data.getData(kind).split(/\r?\n/)) {
      if (!line.startsWith("file://")) continue;
      try {
        const path = decodeURIComponent(new URL(line.trim()).pathname);
        if (!out.includes(path)) out.push(path);
      } catch {
        // not a place on the computer
      }
    }
  }
  return out;
}

/**
 * Paths for files dropped from the computer. Uses what the system says when it gives paths, or keeps a
 * copy beside the projects when it does not (such as Windows). Must be called before the drop handler yields.
 */
export async function droppedFilesPaths(data: DataTransfer, filter: (path: string) => unknown, filterKnown = true): Promise<string[]> {
  const known = droppedPaths(data);
  const kept = filterKnown ? known.filter((p) => filter(p)) : known;
  if (kept.length) return kept;
  const files = Array.from(data.files).filter((f) => filter(f.name));
  return files.length ? keepDropped(files) : [];
}

/**
 * Files dropped onto the timeline: add them to Media first (clips, sounds and pictures), then place them
 * on the target track at `at` the same way a drag from Media does. Returns what could not be read.
 */
export async function dropFilesOnTimeline(sceneId: string, paths: string[], at: number, where: PlaceWhere = {}): Promise<string[]> {
  const items = await mediaFrom(paths);
  if (!items.length) return [];
  dispatch("add_media", { items });
  const toPlace: ToPlace[] = items.flatMap((m) => (m.kind !== "folder" && m.src ? [{ src: m.src, kind: m.kind, name: m.name }] : []));
  return toPlace.length ? placeFromClips(sceneId, toPlace, at, where) : [];
}
