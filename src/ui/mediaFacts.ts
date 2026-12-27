import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { lengthText } from "../canvas/render";

/**
 * The details beside Media's preview (#530): only what Duet really knows about the picked thing, each as a name
 * and a value. A video's size and frame rate are read from the file once and kept; a picture's size from the picture.
 */
export type Known = { width?: number; height?: number; fps?: number; length?: number };
type Item = { kind: string; src?: string; length?: number };

const ext = (src: string) => src.split(/[\\/]/).pop()?.split(".").slice(1).pop()?.toUpperCase() ?? "";

export function factsOf(m: Item, known: Known, uses: number, folder: string | null): [string, string][] {
  const out: [string, string][] = [];
  if (known.width && known.height) out.push(["Size", `${known.width} × ${known.height}`]);
  const length = known.length || m.length;
  if (length && m.kind !== "image") out.push(["Length", lengthText(length)]);
  if (known.fps) out.push(["Frame rate", `${Math.round(known.fps * 100) / 100} fps`]);
  if (m.src && ext(m.src)) out.push(["File", ext(m.src)]);
  if (m.kind !== "scene") out.push(["In your video", uses === 0 ? "Not yet" : uses === 1 ? "Once" : `${uses} times`]);
  if (folder) out.push(["Folder", folder]);
  return out;
}

type Info = { duration: number; width: number; height: number; fps: number };
const infos = new Map<string, Promise<Info | null>>();
const videoInfo = (src: string) => {
  let p = infos.get(src);
  if (!p) infos.set(src, (p = invoke<Info>("video_info", { path: src }).catch(() => null)));
  return p;
};

/** What can be read about a file: a video asks the file once, a picture loads to give its size. */
export function useKnown(kind: string, src: string | undefined, url: string | undefined): Known {
  const [known, setKnown] = useState<Known>({});
  useEffect(() => {
    setKnown({});
    let live = true;
    if (kind === "video" && src)
      void videoInfo(src).then((i) => live && i && setKnown({ width: i.width, height: i.height, fps: i.fps, length: i.duration }));
    else if (kind === "image" && url) {
      const img = new Image();
      img.onload = () => live && setKnown({ width: img.naturalWidth, height: img.naturalHeight });
      img.src = url;
    }
    return () => {
      live = false;
    };
  }, [kind, src, url]);
  return known;
}
