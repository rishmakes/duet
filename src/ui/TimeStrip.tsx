import { flushSync } from "react-dom";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { runCommand, runTogether } from "../commands";
import { KEY_GROUPS, usesGroup, fileTimeAt, fpsOf, frameTimeAt, markerJump, maskedClip, nestedScene, sceneOf, spanOf, stepFrames, timecode } from "../document/time";
import { trimPoints } from "../document/words";
import { MOVING, isSound, playsFile, slipsInside } from "../document/types";
import type { Doc, El, Marker, Moving, Track } from "../document/types";
import { currentDoc, workDoc, dispatch, dragBase, dragCancel, dragCommit, dragPreview, dragPreviewDoc, getState, select, setFollowsFootage, useStore } from "../state/store";
import { clipLength } from "../video/clips";
import { timeText } from "../video/cut";
import { cutNow } from "../video/edit";
import { peaksOf } from "../video/faces";
import { SILENCE_DEFAULT, findSilences } from "../video/silence";
import type { SilenceChoice } from "../video/silence";
import { backOut, openNested, openScene, outsideOf, pause, seek, shuttle, togglePlay } from "../video/play";
import { copyKeys, keyClipToText, nextKeyTime, pasteKeys, textToKeyClip } from "./keyClip";
import Icon from "./Icons";
import { NumField, ScaleChain, fieldValue, setField } from "./NumField";
import type { FieldProp } from "./NumField";
import { canTurn, hasAnchor } from "../document/geometry";
import { leftOut, toggleSolo, useSolo } from "../canvas/solo";
import ClipFace, { NestFace } from "./ClipFace";
import SceneSettings, { SceneName } from "./SceneSettings";
import VolumeLine from "./VolumeLine";
import { fromLevel, levelText, toLevel } from "../document/sound";
import { setKeyFocus } from "./keyFocus";
import { addMedia } from "../video/scene";
import { CLIP_DRAG, LAYER_DRAG, draggedFootage, dropFilesOnTimeline, droppedFilesPaths, droppedPaths, mediaKind, placeFromClips, placeLayerPictures } from "../video/media";
import type { PlaceWhere } from "../video/media";
import { ActButton, ActPop, SpeedCard, VolumeCard } from "./TimeActions";
import { editToolForKey, keyPutsDownEditTool } from "./Toolbar";
import type { TimeTool } from "./layout";
import { NO_HEIGHTS, TIME_MIN_H, TRACK_H, TRACK_NAMED, TRACK_THIN, TRACK_MAX_H, sizedTrack, TRACK_MIN_H, getLayout, isColorOpen, setLayout, useLayout } from "./layout";
import { isMouseWheel, wheelZoomFactor } from "./wheel";
import { useDismiss } from "./useDismiss";
import { clipMenu, gapMenu, markerMenu, newMenu, pickedOnRightClick, rightClick, trackMenu, workAreaMenu } from "./popMenus";
import { freezeDragRows, keepsGap, letGoInTimeline, onLetGoInTimeline, roomUnder, heldAt, edgeStep, aimAt, clipToFollow, scrollFor } from "./timelineRoom";
import type { Aim } from "./timelineRoom";
import type { DragRowSnap, RowSpan } from "./timelineRoom";
import { MAC, keyWords } from "./shortcuts";
import { openBoard, pinnedOn } from "../document/boards";
import { showComment } from "./commentFocus";
import { freeSoundTrack, hasSound, soundOff, trackName, trackRows } from "../document/tracks";
import { TimePart, backToPlace, clipRoom, keepPlace, partOf, partTop, scrollPart, showRow, shownBox } from "./TimePart";
import TrackSize from "./TrackSize";
import type { TrackRow } from "../document/tracks";
import { layerSound, switchSound } from "./soundSwitch";
import { pickTrack, usePickedTrack } from "./pickedTrack";
import { ASK_TRANSCRIBE, HearingCard, HearingLine, TranscribeBox, useHearingAll } from "./Transcribe";
import { AutoCaptionsBox, useMakingCaptions } from "./AutoCaptions";
import CutSeams from "./CutSeams";
import CutLinks from "./CutLinks";
import CutMenu from "./CutMenu";
import { seamsIn } from "../document/moves";
import { isMissing, movedVersion, subscribeMoved } from "../project/movedFiles";
import { getSource } from "../video/sourceView";

/** The playhead shows only from the right edge of the names, however far the lanes have scrolled (--sl is set on scroll). #327 */
/**
 * Where the playhead's line is, in whole pixels, counted from the left of the timeline. A lane has a 1px border on its left, so
 * what is placed inside a lane (clips, ruler marks) starts one pixel past the names: the line goes there too, so it meets clip edges exactly. #389
 */
export const headX = (names: number, t: number, pps: number) => Math.round(names + 1 + t * pps);
/** Snapping is off when the magnet beside the zoom is off. S stays the slice at the playhead. */
const snapOff = () => !getLayout().snapping;

/** The short name beside each number in the timeline. */
const FIELD_LABELS: Record<FieldProp, string> = { x: "X", y: "Y", width: "W", height: "H", opacity: "%", rotation: "°", anchorX: "X", anchorY: "Y", scaleX: "X", scaleY: "Y", trimStart: "From", trimEnd: "To", trimOffset: "At", repeat: "×", repeatX: "X", repeatY: "Y", repeatTurn: "°", repeatScale: "%", repeatFade: "%" };

export const HEAD_WINDOW = "inset(0 0 0 calc(var(--sl, 0px) + var(--names, 150px)))";

/** Time under the canvas: a row for each thing in a frame that plays, when it shows, and where the clock is. */

const SHORTEST = 0.1;
/** Seconds a text or solid made in Edit plays when it is not made in a gap, which it fills (#526). */
const NEW_SECONDS = 5;

/** An empty gap between clips on one track in Edit, picked to be closed. */
interface Gap {
  track: string;
  start: number;
  end: number;
}
/** Where footage held over the timeline goes: its row, or none. `free`: not on the row it is over, but on one that is free. */
interface Ghost {
  ri: number | null;
  above: boolean;
  at: number;
  push: boolean;
  free?: boolean;
}
/** How far the timeline zooms in, as a multiple of showing the whole video. */
const MOST_ZOOM = 200;
/** Zooming out stops at the whole scene: its end sits at the right edge, with no empty strip after it (#359). */
const LEAST_ZOOM = 1;
/** The height inside a video or sound bar in Edit, where its frames or sound are drawn. */
const FOOTAGE_BAR = 38;
/** A video bar is taller: its frames on top and its sound in a strip of its own underneath. */
const VIDEO_BAR = 70;

/** A keyframe picked in the timeline: Delete takes it away. Without props it is every change at that moment. */
interface Picked {
  id: string;
  t: number;
  props?: Moving[];
}

/** The frame on the page that holds this thing. */
function pageFrame(doc: Doc, id: string | undefined): El | null {
  let el = id ? doc.elements[id] : undefined;
  while (el?.parentId) el = doc.elements[el.parentId];
  return el?.type === "frame" ? el : null;
}

/** The last rows of a scene's tracks. While a video plays the clock moves on every frame but the design stays the same, so the rows are not worked out again each time. */
let rowsMade: { doc: Doc; id: string; out: TrackRow[] } | null = null;
function rowsOf(doc: Doc, frame: El): TrackRow[] {
  if (rowsMade?.doc !== doc || rowsMade.id !== frame.id) rowsMade = { doc, id: frame.id, out: trackRows(doc, frame) };
  return rowsMade.out;
}

export default function TimeStrip() {
  // footage that moved outside Duet shows as missing until it is found (#314)
  useSyncExternalStore(subscribeMoved, movedVersion);
  const mode = useLayout((d) => d.mode);
  const colorOpen = useLayout(isColorOpen);
  const look = useLayout((d) => d.timeLook ?? "layers");
  const loop = useLayout((d) => d.loop === true);
  const snapping = useLayout((d) => d.snapping !== false);
  const keysOpen = useLayout((d) => d.keysOpen);
  const keyReveal = useLayout((d) => d.keyReveal);
  const gradeEvery = useLayout((d) => d.gradeEvery);
  const timeH = useLayout((d) => d.timeH ?? 170);
  const rowHs = useLayout((d) => d.rowH ?? NO_HEIGHTS);
  const soundH = useLayout((d) => d.soundH);
  const trackSize = useLayout((d) => d.trackSize);
  const heightOf = (track: Track | null | undefined) => sizedTrack((track && rowHs[track.id]) || TRACK_H[track?.sound ? "sound" : "picture"], trackSize);
  // the names beside the rows can be pulled wider, to read long file names
  // in Motion they are never narrower than each kind of change's numbers need (#503)
  const NAMES = useLayout((d) => (look === "cut" ? d.namesW ?? 150 : Math.max(d.namesW ?? 150, 270)));
  const [growing, setGrowing] = useState<number | null>(null);
  const doc = useStore((s) => currentDoc(s));
  // the design as it is at the playhead, for the numbers beside each kind of change
  const posed = useStore((s) => workDoc(s));
  const solo = useSolo();
  // with a layer of this scene soloed, the others are dimmed in the timeline, a little less than outside the work area (#509)
  const soloDims = (items: El[]) => leftOut(sceneId ? doc.elements[sceneId] : null, items.map((el) => el.id), solo);
  const selection = useStore((s) => s.selection);
  // comments still open on this board, numbered as on their pins; the ones made at a moment of a video stand on its timeline
  const liveComments = (doc.comments ?? []).filter((c) => pinnedOn(c, openBoard(doc)) && !c.resolved).map((c, i) => ({ c, n: i + 1 }));
  const clock = useStore((s) => s.clock);
  const lanes = useRef<HTMLDivElement>(null);
  // the rows as last drawn (frozen while dragging a clip), for drag starts and the keys that pick the clip before or after
  const rowsRef = useRef<{ key: string; name: string; items: El[]; track?: { index: number }; saved?: Track | null }[]>([]);
  // row count, keys, names and heights frozen while dragging a clip between tracks, so rows never flip or jump mid-drag (#499)
  const [dragSnap, setDragSnap] = useState<DragRowSnap[] | null>(null);
  // the clips in the hand: they stay in their own row, each one piece in one size, and only show as far up or down as the hand went (#505)
  const inHand = useRef<Map<string, number>>(new Map());
  const barsInHand = () => [...(lanes.current?.querySelectorAll<HTMLElement>("[data-clip-id]") ?? [])].filter((b) => inHand.current.has(b.dataset.clipId!));
  const showInHand = (down: number) => {
    for (const bar of barsInHand()) {
      bar.dataset.held = "";
      bar.style.transform = `translateY(${down}px)`;
    }
  };
  // let go, each is drawn on its track, and slides the last bit onto it
  const letDown = () => {
    const middle = (b: HTMLElement) => b.getBoundingClientRect().top + b.getBoundingClientRect().height / 2;
    const from = new Map(barsInHand().map((b) => [b.dataset.clipId!, middle(b)]));
    for (const bar of barsInHand()) {
      delete bar.dataset.held;
      bar.style.transform = "";
    }
    requestAnimationFrame(() => {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!still && !inHand.current.size)
        for (const bar of lanes.current?.querySelectorAll<HTMLElement>("[data-clip-id]") ?? []) {
          const was = from.get(bar.dataset.clipId!);
          if (was === undefined || Math.abs(was - middle(bar)) < 1) continue;
          bar.dataset.held = "";
          bar.animate([{ transform: `translateY(${was - middle(bar)}px)` }, { transform: "none" }], { duration: 120, easing: "ease-out" }).onfinish = () => {
            if (!inHand.current.has(bar.dataset.clipId!)) delete bar.dataset.held;
          };
        }
    });
    inHand.current = new Map();
  };
  const [wide, setWide] = useState(600);
  const [zoom, setZoom] = useState(1);
  const [note, setNote] = useState("");
  // Cut silences: open while its settings show, with each file's loudness once it has been read
  const [hushing, setHushing] = useState(false);
  // pauses the designer chose to keep, by where they start: Cut them leaves these (#348)
  const [keptPauses, setKeptPauses] = useState<number[]>([]);
  useEffect(() => {
    if (!hushing) setKeptPauses([]);
  }, [hushing]);
  // Auto captions: open while its box shows. Make captions in the Customize panel opens it too, in the Edit view
  const [captioning, setCaptioning] = useState(false);
  useEffect(() => {
    const open = () => {
      setLayout({ timeLook: "cut" });
      setHushing(false);
      setCaptioning(true);
    };
    window.addEventListener("duet:auto-captions", open);
    return () => window.removeEventListener("duet:auto-captions", open);
  }, []);
  const [hush, setHush] = useState<SilenceChoice>(SILENCE_DEFAULT);
  const [hushPeaks, setHushPeaks] = useState<Map<string, Uint8Array> | null>(null);
  // set while a keyframe mark is being dragged, so letting go is not taken for a click
  const draggedMark = useRef(false);
  const [snap, setSnap] = useState<number | null>(null);
  // footage from Media on its way in: the row under the pointer, whether it tips onto a new track above, and when it lands
  const [ghost, setGhost] = useState<Ghost | null>(null);
  // while a clip is dragged in Edit: whether it covers what it lands on, or pushes it along (#399)
  const [dragHint, setDragHint] = useState<"cover" | "push" | null>(null);
  // a drag that ends anywhere, or is called off, takes the ghost and the snap line with it
  useEffect(() => {
    const clear = () => (setGhost(null), setSnap(null));
    window.addEventListener("dragend", clear);
    window.addEventListener("drop", clear);
    return () => {
      window.removeEventListener("dragend", clear);
      window.removeEventListener("drop", clear);
    };
  }, []);
  // the Edit tools, picked in the toolbar over the canvas or by key: stretch (R) pulls a clip's end to change its speed, blade (X) cuts a clip where you click
  const timeTool = useLayout((d) => d.timeTool);
  const stretchTool = timeTool === "stretch";
  const bladeTool = timeTool === "blade";
  const toolNow = () => getLayout().timeTool;
  const pickTimeTool = (t: TimeTool) => setLayout({ timeTool: t });
  // the tools belong to Edit: going back to Motion puts them down
  useEffect(() => {
    if (look !== "cut" && toolNow() !== "select") pickTimeTool("select");
  }, [look]);
  // the Transcribe box, for one clip, opened from its menu or from the bar under the timeline
  const [askWords, setAskWords] = useState<string | null>(null);
  useDismiss(!!askWords, () => setAskWords(null), "[data-card='act-transcribe']");
  useEffect(() => {
    const open = () => setAskWords("open");
    window.addEventListener(ASK_TRANSCRIBE, open);
    return () => window.removeEventListener(ASK_TRANSCRIBE, open);
  }, []);
  // an empty gap picked on a track in Edit, which D or its menu closes (#236)
  const [gap, setGap] = useState<Gap | null>(null);
  const gapRef = useRef(gap);
  gapRef.current = gap;
  // picking a clip, a click anywhere but the gap, or any change to the design, lets go of the gap
  useEffect(() => setGap(null), [doc]);
  useEffect(() => onLetGoInTimeline(() => setGap(null)), []);
  useEffect(() => {
    if (!gap) return;
    const down = (e: PointerEvent) => {
      if (!keepsGap(e.target as Element | null)) setGap(null);
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [gap]);
  useEffect(() => {
    if (selection.length) setGap(null);
  }, [selection]);
  const closeGapNow = () => {
    const g = gapRef.current;
    setGap(null);
    const scene = getState().clock.scene;
    if (g && scene) dispatch("close_gap", { sceneId: scene, track: g.track, at: (g.start + g.end) / 2 });
  };
  // the track picked by its name, which paste puts clips on, and the menu of a track's name
  const trackPick = usePickedTrack();
  // the pause tabs on the ruler belong to Cut silences: pressing one keeps it open (#348)
  useDismiss(hushing, () => setHushing(false), "[data-card='act-silences'], .time-silence-tab");
  useDismiss(captioning, () => setCaptioning(false), "[data-card='act-captions']");
  const [markerEdit, setMarkerEdit] = useState<string | null>(null);
  // the marker last pressed shows its grips until a press elsewhere (#344)
  const [markerPick, setMarkerPick] = useState<string | null>(null);
  useDismiss(markerPick !== null, () => setMarkerPick(null), ".time-marker");
  const draggedMarker = useRef(false);
  const [picked, setPicked] = useState<Picked[]>([]);
  // the box being drawn over empty room in Motion to pick keyframes, in screen pixels
  const [sweepBox, setSweepBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const anchor = useRef<string | null>(null);
  const pulled = useRef(false);
  const [rowDrop, setRowDrop] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // a layer opened or folded by its arrow; Option U opens or folds them all again
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  useEffect(() => setFolds({}), [keysOpen, keyReveal]);
  useEffect(() => {
    if (picked.some((p) => !selection.includes(p.id))) setPicked((ps) => ps.filter((p) => selection.includes(p.id)));
  }, [picked, selection]);

  // Delete takes away the keyframe picked, and not the thing it belongs to
  useEffect(() => {
    if (!picked.length) return;
    const key = (e: KeyboardEvent) => {
      const on = document.activeElement as HTMLElement | null;
      if (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.tagName === "SELECT" || on.isContentEditable)) return;
      if (e.key === "Escape") return setPicked([]);
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (picked.length === 1) dispatch("remove_key", { ids: [picked[0].id], props: picked[0].props, t: picked[0].t });
      else {
        // all of them in one step, so one undo brings them back
        let next = dragBase();
        for (const p of picked) next = runCommand(next, "remove_key", { ids: [p.id], props: p.props, t: p.t });
        dragPreviewDoc(next);
        dragCommit(`Remove ${picked.length} keyframes`);
      }
      setPicked([]);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [picked]);

  // Copy and Cut with keyframes picked take the keyframes, not the thing they belong to (#176)
  useEffect(() => {
    if (!picked.length) return;
    const take = (e: ClipboardEvent, cut: boolean) => {
      const on = e.target as HTMLElement | null;
      if (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.isContentEditable)) return;
      const clip = copyKeys(currentDoc(), picked);
      if (!clip) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.clipboardData?.setData("text/plain", keyClipToText(clip));
      if (!cut) return;
      let next = dragBase();
      for (const p of picked) next = runCommand(next, "remove_key", { ids: [p.id], props: p.props, t: p.t });
      dragPreviewDoc(next);
      dragCommit(picked.length === 1 ? "Cut a keyframe" : `Cut ${picked.length} keyframes`);
      setPicked([]);
    };
    const copy = (e: ClipboardEvent) => take(e, false);
    const cut = (e: ClipboardEvent) => take(e, true);
    window.addEventListener("copy", copy, true);
    window.addEventListener("cut", cut, true);
    return () => {
      window.removeEventListener("copy", copy, true);
      window.removeEventListener("cut", cut, true);
    };
  }, [picked]);

  // Paste with keyframes on the clipboard puts them at the playhead, on what is picked, and picks the new ones (#176)
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const on = e.target as HTMLElement | null;
      if (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.isContentEditable)) return;
      const clip = textToKeyClip(e.clipboardData?.getData("text/plain") ?? "");
      if (!clip) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const keys = pasteKeys(clip, getState().selection, getState().clock.t);
      const before = currentDoc();
      dispatch("add_keys", { keys });
      if (currentDoc() === before) return;
      const props = (id: string, t: number) => [...new Set(keys.filter((k) => k.id === id && Math.abs(k.t - t) <= 0.004).map((k) => k.prop))];
      const spots = [...new Map(keys.map((k) => [`${k.id}@${k.t}`, { id: k.id, t: k.t }])).values()];
      // the things pasted onto are picked too, so the new keyframes stay picked
      const onto = [...new Set(keys.map((k) => k.id))];
      if (onto.some((id) => !getState().selection.includes(id))) select(onto);
      setPicked(spots.map((p) => ({ ...p, props: props(p.id, p.t) })));
    };
    window.addEventListener("paste", paste, true);
    return () => window.removeEventListener("paste", paste, true);
  }, []);

  // what is selected decides which frame is open, and with nothing selected the open one stays
  const chosen = pageFrame(doc, selection[0]);
  const openOne = clock.scene ? (doc.elements[clock.scene] ?? null) : null;
  // Motion always has a scene open, and its timeline always shows: picking something outside one, even a frame that is not a scene yet, keeps the scene you were in
  const firstScene = () => doc.rootIds.map((id) => doc.elements[id]).find((e) => e?.type === "frame" && e.duration > 0) ?? null;
  const frame =
    mode === "motion" && !(chosen && chosen.duration > 0)
      ? (openOne && openOne.duration > 0 ? openOne : firstScene()) ?? chosen
      : chosen ?? openOne;
  const plays = !!frame && frame.duration > 0;
  const sceneId = mode === "motion" && plays ? frame.id : null;
  // opening a project clears the clock, so the scene is opened again whenever the clock lost it
  useEffect(() => openScene(sceneId), [sceneId]);
  useEffect(() => {
    if (sceneId && !clock.scene) openScene(sceneId);
  }, [sceneId, clock.scene]);
  // in Edit the scene is as long as its footage; in Motion its length stays where it is
  const follows = !!frame?.followsFootage;
  useEffect(() => {
    if (sceneId && follows !== (look === "cut")) setFollowsFootage(sceneId, look === "cut");
  }, [sceneId, look, follows]);

  // Cut silences listens to the picked clips, or to every clip with sound when none is picked
  const heard = sceneId && doc.elements[sceneId] ? doc.elements[sceneId].childIds.map((id) => doc.elements[id]).filter((el) => el && playsFile(el)) : [];
  const pickedHeard = heard.filter((el) => selection.includes(el.id)).map((el) => el.id);
  const hushIds = pickedHeard.length ? pickedHeard : undefined;
  // what the bar under the timeline acts on: the picked things in this scene, and of those the clips and sounds
  const pickedHere = frame ? selection.map((id) => doc.elements[id]).filter((el): el is El => !!el && el.parentId === frame.id) : [];
  const pickedPlays = pickedHere.filter((el) => playsFile(el));
  const pickedSounds = pickedHere.filter((el) => hasSound(doc, el));
  const heardKey = heard.map((el) => el.src).join("|");
  useEffect(() => {
    if (!hushing) return;
    let live = true;
    setHushPeaks(null);
    const srcs = [...new Set(heardKey.split("|").filter(Boolean))];
    void Promise.all(srcs.map((src) => peaksOf(src).then((p) => [src, p] as const))).then((all) => {
      if (live) setHushPeaks(new Map(all.filter((a): a is readonly [string, Uint8Array] => !!a[1]).map(([k, v]) => [k, v])));
    });
    return () => {
      live = false;
    };
  }, [hushing, heardKey]);
  const silences = hushing && hushPeaks && sceneId ? findSilences(doc, sceneId, hushPeaks, hush, hushIds) : [];
  const keptPause = (r: { start: number }) => keptPauses.some((s) => Math.abs(s - r.start) < 0.01);
  const toCut = silences.filter((r) => !keptPause(r));

  // the room the timeline has is the panel's own width, measured on the panel so it never depends on what is inside it.
  // Before it is drawn, so going between Edit and Motion never shows the clips in the other one's width first
  const roomNow = (el: HTMLElement) => Math.max(100, el.clientWidth - NAMES - 16);
  useLayoutEffect(() => {
    // the lanes' own box, not the panel's: the mouse tools beside them take room too, and Fit must show it all
    const el = lanes.current;
    if (!el) return;
    const measure = () => setWide(roomNow(el));
    measure();
    const see = new ResizeObserver(measure);
    see.observe(el);
    return () => see.disconnect();
  }, [plays, mode, sceneId, NAMES]);

  // Cmd or Ctrl with the left and right arrows step the playhead one frame at a time; with Shift, ten frames.
  // With up and down, the clip before or after is picked: the one beside the picked clip on its row, or with
  // nothing picked, the one that ends at the playhead or starts there. So S, Cmd up and D cut away what was before.
  useEffect(() => {
    if (!sceneId) return;
    const key = (e: KeyboardEvent) => {
      const on = document.activeElement as HTMLElement | null;
      if (!(e.metaKey || e.ctrlKey) || e.altKey || (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.tagName === "SELECT" || on.isContentEditable))) return;
      // Cmd L turns Loop on or off, as in Premiere (#463)
      if (e.key.toLowerCase() === "l" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setLayout({ loop: !getLayout().loop });
        return;
      }
      // Cmd Shift M goes to the marker before the playhead, as in Premiere; Shift M alone goes to the next one (#169)
      if (e.key.toLowerCase() === "m" && e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const to = markerJump(currentDoc().elements[sceneId]?.markers, getState().clock.t, -1);
        if (to !== null) {
          pause();
          seek(to);
        }
        return;
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        if (e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const s = getState();
        const d = currentDoc(s);
        const scene = d.elements[sceneId];
        if (!scene) return;
        const back = e.key === "ArrowUp";
        const rows = rowsRef.current.map((r) => r.items.map((el) => ({ id: el.id, ...spanOf(el, scene) })).sort((a, b) => a.start - b.start));
        const picked = s.selection.find((id) => rows.some((r) => r.some((c) => c.id === id)));
        let next: string | undefined;
        if (picked) {
          const row = rows.find((r) => r.some((c) => c.id === picked))!;
          next = row[row.findIndex((c) => c.id === picked) + (back ? -1 : 1)]?.id;
        } else {
          const t = s.clock.t;
          const all = rows.flat();
          const near = back ? all.filter((c) => c.end <= t + 0.01).sort((a, b) => b.end - a.end) : all.filter((c) => c.start >= t - 0.01).sort((a, b) => a.start - b.start);
          next = near[0]?.id;
        }
        if (next) select([next]);
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const frames = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 10 : 1);
      pause();
      // a frame is a frame of this scene: a 24 scene steps by 1/24 of a second, a 60 one by 1/60 (#418)
      seek(stepFrames(currentDoc().elements[sceneId], getState().clock.t, frames));
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [sceneId]);

  // In Layers, as in After Effects: [ slides the picked layers so they start at the playhead, ] so they end there.
  // With Option, the layer is trimmed instead: its start or end is brought to the playhead and the rest stays where it is.
  useEffect(() => {
    if (!sceneId || look !== "layers") return;
    const key = (e: KeyboardEvent) => {
      const on = document.activeElement as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.shiftKey || (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.tagName === "SELECT" || on.isContentEditable))) return;
      if (e.code !== "BracketLeft" && e.code !== "BracketRight") return;
      const s = getState();
      // as it looks at the playhead, so no animated layer is read as edited there
      const d = dragBase();
      const scene = d.elements[sceneId];
      const ids = s.selection.filter((id) => d.elements[id] && d.elements[id].parentId === sceneId);
      if (!scene || !ids.length) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const t = Math.round(s.clock.t * 1000) / 1000;
      const left = e.code === "BracketLeft";
      let next = d;
      for (const id of ids) {
        const el = next.elements[id];
        const span = spanOf(el, scene);
        const len = span.end - span.start;
        if (e.altKey) {
          if (t <= span.start + 0.01 || t >= span.end - 0.01) continue;
          next = left
            ? runCommand(next, "set_timing", { ids: [id], start: t, keepKeys: true, ...(slipsInside(el) ? { clipFrom: fileTimeAt(el, span.start, t) } : {}) })
            : runCommand(next, "set_timing", { ids: [id], end: t });
        } else {
          const start = Math.max(0, Math.min(scene.duration - 0.1, left ? t : t - len));
          next = runCommand(next, "set_timing", { ids: [id], start, end: Math.min(scene.duration, start + len) });
        }
      }
      if (next === d) return;
      dragPreviewDoc(next);
      dragCommit(e.altKey ? (left ? "Trim the start to the playhead" : "Trim the end to the playhead") : left ? "Start at the playhead" : "End at the playhead");
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [sceneId, look]);

  // the tilde key lives in ./tildeFull: it fills the window with whatever part is under the pointer

  // cutting keys, the ones video editors already have in their hands
  useEffect(() => {
    if (!sceneId) return;
    let kDown = false;
    const key = (e: KeyboardEvent) => {
      const on = document.activeElement as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.tagName === "SELECT" || on.isContentEditable))) return;
      // a clip open in the preview has the keys: Space plays it, not the video, and nothing is cut (#322)
      if (getSource()) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        e.stopPropagation();
        setZoom((z) => Math.min(MOST_ZOOM, z * 1.5));
        return;
      }
      if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        e.stopPropagation();
        setZoom((z) => Math.max(LEAST_ZOOM, z / 1.5));
        return;
      }
      if (e.key === "\\") {
        e.preventDefault();
        e.stopPropagation();
        setZoom(1);
        if (lanes.current) lanes.current.scrollLeft = 0;
        return;
      }
      const k = e.key.toLowerCase();
      // V, H, Z and C pick their tool, so they put down the blade or the stretch too (the canvas still gets the key)
      if (!e.shiftKey && getLayout().timeLook === "cut" && toolNow() !== "select" && keyPutsDownEditTool(k)) pickTimeTool("select");
      // Shift J and Shift L jump to the keyframe before or after the playhead, on what is picked, or on everything in the scene (#176)
      if ((k === "j" || k === "l") && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const doc = currentDoc();
        const picked = getState().selection;
        const ids = picked.length ? picked : Object.values(doc.elements).filter((el) => el.id !== sceneId && sceneOf(doc, el.id)?.id === sceneId).map((el) => el.id);
        const to = nextKeyTime(doc, ids, getState().clock.t, k === "l" ? 1 : -1);
        if (to !== null) {
          pause();
          seek(to);
        }
        return;
      }
      // Shift M goes to the next marker (#169)
      if (k === "m" && e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const to = markerJump(currentDoc().elements[sceneId]?.markers, getState().clock.t, 1);
        if (to !== null) {
          pause();
          seek(to);
        }
        return;
      }
      // Home and End go to the start and the end of the scene; Page Up and Page Down step one frame, ten with Shift,
      // as in After Effects (#68)
      if (e.key === "Home" || e.key === "End" || e.key === "PageUp" || e.key === "PageDown") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const scene = currentDoc().elements[sceneId];
        pause();
        if (e.key === "Home") seek(0);
        else if (e.key === "End") seek(scene?.duration ?? 0);
        else seek(stepFrames(scene, getState().clock.t, (e.key === "PageUp" ? -1 : 1) * (e.shiftKey ? 10 : 1)));
        return;
      }
      // M puts a marker at the playhead, as in other video editors. On a marker, it takes it away.
      if (k === "m" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const now = getState().clock.t;
        const here = (currentDoc().elements[sceneId]?.markers ?? []).find((m) => Math.abs(m.t - now) < 0.05);
        if (here) dispatch("remove_marker", { id: sceneId, markerId: here.id });
        else dispatch("add_marker", { id: sceneId, t: now });
        return;
      }
      // B begins the work area at the playhead and N ends it there, as in After Effects
      if ((k === "b" || k === "n") && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const now = Math.round(getState().clock.t * 1000) / 1000;
        dispatch("set_work_area", k === "b" ? { id: sceneId, start: now } : { id: sceneId, end: now });
        return;
      }
      // R is the stretch tool, as in Premiere; V or Esc puts it down. Only in Edit: elsewhere R is the rectangle.
      if (k === "r" && !e.shiftKey && getLayout().timeLook === "cut") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        pickTimeTool(editToolForKey(k) ?? "select");
        return;
      }
      // X is the blade, as R is the stretch: V or Esc puts it down. B already starts the work area.
      if (k === "x" && !e.shiftKey && getLayout().timeLook === "cut") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        pickTimeTool(editToolForKey(k) ?? "select");
        return;
      }
      if (k === "escape" && toolNow() !== "select") pickTimeTool("select");
      if (!["s", "d", "j", "k", "l", " "].includes(k)) return;
      e.preventDefault();
      e.stopPropagation();
      // the canvas listens on the window too, and must not take the spacebar for the hand tool
      e.stopImmediatePropagation();
      // the spacebar plays and stops, as in every video editor. The hand tool still moves the canvas.
      if (k === " ") return e.repeat ? undefined : togglePlay();
      // J, K and L as in Premiere: back, stop, forward; with K held, J and L step one frame
      if (k === "k") {
        kDown = true;
        return pause();
      }
      if (k === "j" || k === "l") {
        if (kDown) {
          pause();
          const scene = getState().clock.scene;
          return seek(stepFrames(scene ? currentDoc().elements[scene] : null, getState().clock.t, k === "j" ? -1 : 1));
        }
        return shuttle(k === "j" ? -1 : 1);
      }
      // S splits at the playhead, as the razor does in other video editors (C is always Comment); D takes the clip away and closes the gap,
      // or closes a picked empty gap (#236)
      if (k === "d" && gapRef.current) return closeGapNow();
      cutNow(k === "d" ? "remove" : "split");
    };
    const up = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k") kDown = false;
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("keyup", up, true);
    };
  }, [sceneId]);

  // while Duet listens for words, the buttons that started it say so
  const listening = useHearingAll().length > 0;
  const makingCaptions = useMakingCaptions();
  const length = frame?.duration ?? 0;
  const laneWidth = wide * zoom;
  const pps = length > 0 ? laneWidth / length : 1;
  const middleOf = (box: HTMLElement) => NAMES + (box.clientWidth - NAMES) / 2;
  // a second keeps its width when the video grows or shrinks, so nothing on the timeline seems to jump
  const lastLength = useRef<{ id: string; length: number } | null>(null);
  useLayoutEffect(() => {
    const was = lastLength.current;
    lastLength.current = frame ? { id: frame.id, length } : null;
    if (!frame || !was || was.id !== frame.id || !(was.length > 0) || !(length > 0) || was.length === length) return;
    setZoom((z) => Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, (z * length) / was.length)));
  }, [frame?.id, length]);

  useEffect(() => {
    if (!clock.playing || zoom <= 1) return;
    const el = lanes.current;
    if (!el) return;
    const headX = NAMES + clock.t * pps;
    const leftVisible = el.scrollLeft + NAMES;
    const rightVisible = el.scrollLeft + el.clientWidth;
    if (headX > rightVisible - 20) {
      el.scrollLeft = headX - el.clientWidth + 40;
    } else if (headX < leftVisible) {
      el.scrollLeft = Math.max(0, headX - NAMES);
    }
  }, [clock.playing, clock.t, pps, zoom]);

  useEffect(() => {
    if (zoom <= 1 && lanes.current) {
      lanes.current.scrollLeft = 0;
    }
  }, [zoom]);

  // going into a nested scene and out again, the playhead and the bar you came out of are in sight (#399)
  const sceneWas = useRef<string | null>(null);
  useLayoutEffect(() => {
    const [was, box] = [sceneWas.current, lanes.current];
    sceneWas.current = sceneId;
    if (!was || !sceneId || was === sceneId || !box) return;
    const head = NAMES + getState().clock.t * pps - box.scrollLeft;
    if (zoom > 1 && (head < NAMES || head > box.clientWidth - 20)) box.scrollLeft = scrollFor({ x: middleOf(box), t: getState().clock.t, seen: null }, pps, NAMES);
    const out = outsideOf(was);
    const row = out?.from === sceneId && box.querySelector(`[data-clip-id="${CSS.escape(out.row)}"]`)?.closest<HTMLElement>(".time-row");
    if (row) showRow(row);
  }, [sceneId]);

  // Pinch (or Cmd and scroll) zooms the time under the fingers; two fingers scroll along it.
  // The time under the pointer is kept in place while the length of the lanes changes.
  const aim = useRef<Aim | null>(null);
  // the listeners below are put on once and live on through Motion and Edit, so what differs between the two is read from here
  const zoomNow = useRef({ zoom, pps, names: NAMES });
  zoomNow.current = { zoom, pps, names: NAMES };
  const zoomTo = (clientX: number, factor: number) => {
    const box = lanes.current;
    if (!box) return;
    const { zoom: z, pps: per, names } = zoomNow.current;
    const next = Math.max(LEAST_ZOOM, Math.min(MOST_ZOOM, z * factor));
    if (next === z) return;
    aim.current = aimAt(aim.current, clientX - box.getBoundingClientRect().left, box.scrollLeft, per, names);
    zoomNow.current = { zoom: next, pps: (per * next) / z, names };
    setZoom(next);
  };
  /** Zoom by `factor`, keeping the playhead where it is when it shows, else the middle of the lanes. */
  const zoomStep = (factor: number) => {
    const box = lanes.current;
    if (!box) return;
    const r = box.getBoundingClientRect();
    const head = r.left + NAMES + clock.t * zoomNow.current.pps - box.scrollLeft;
    zoomTo(head >= r.left + NAMES && head <= r.right ? head : r.left + NAMES + (r.width - NAMES) / 2, factor);
    if (zoomNow.current.zoom <= 1) box.scrollLeft = 0;
  };
  useLayoutEffect(() => {
    const [a, box] = [aim.current, lanes.current];
    if (!a || a.seen || !box) return;
    box.scrollLeft = zoom > 1 ? scrollFor(a, pps, NAMES) : 0;
    a.seen = { scrolled: box.scrollLeft, pps, names: NAMES };
  }, [zoom]);
  useEffect(() => {
    const box = lanes.current;
    if (!box) return;
    // a pinch on a Mac trackpad arrives as gesture events; the little scrolls the fingers also make meanwhile would pull the timeline away
    let pinching: { zoom: number; x: number } | null = null;
    const onWheel = (e: WheelEvent) => {
      if (pinching) return e.preventDefault();
      const mouseZoom = !e.shiftKey && getLayout().wheelZooms && isMouseWheel(e);
      if (e.ctrlKey || e.metaKey || mouseZoom) {
        e.preventDefault();
        zoomTo(e.clientX, mouseZoom && !(e.ctrlKey || e.metaKey) ? wheelZoomFactor(e) : Math.exp(-Math.max(-40, Math.min(40, e.deltaY)) * 0.01));
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        box.scrollLeft += e.deltaX;
      } else {
        // in Edit, pictures and sound go up and down apart: the one under the pointer (#399)
        const part = partOf(e.target as Element);
        if (!part) return;
        e.preventDefault();
        scrollPart(part, partTop(part) + e.deltaY * (e.deltaMode ? 16 : 1));
      }
    };
    type Pinch = Event & { scale: number; clientX: number };
    const onStart = (e: Event) => {
      e.preventDefault();
      pinching = { zoom: zoomNow.current.zoom, x: (e as Pinch).clientX };
    };
    const onChange = (e: Event) => {
      e.preventDefault();
      if (!pinching) return;
      zoomTo(pinching.x, (pinching.zoom * (e as Pinch).scale) / zoomNow.current.zoom);
    };
    const onEnd = (e: Event) => {
      e.preventDefault();
      pinching = null;
    };
    // the middle button drags the timeline along, as it drags the canvas
    const onMiddle = (e: PointerEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      const x = e.clientX;
      const y = e.clientY;
      const left = box.scrollLeft;
      const part = partOf(e.target as Element);
      const top = part ? partTop(part) : box.scrollTop;
      box.setPointerCapture(e.pointerId);
      box.style.cursor = "grabbing";
      const move = (ev: PointerEvent) => {
        box.scrollLeft = left - (ev.clientX - x);
        if (part) scrollPart(part, top - (ev.clientY - y));
        else box.scrollTop = top - (ev.clientY - y);
      };
      const up = () => {
        box.releasePointerCapture(e.pointerId);
        box.style.cursor = "";
        box.removeEventListener("pointermove", move);
        box.removeEventListener("pointerup", up);
      };
      box.addEventListener("pointermove", move);
      box.addEventListener("pointerup", up);
    };
    box.addEventListener("pointerdown", onMiddle);
    box.addEventListener("wheel", onWheel, { passive: false });
    box.addEventListener("gesturestart", onStart);
    box.addEventListener("gesturechange", onChange);
    box.addEventListener("gestureend", onEnd);
    return () => {
      box.removeEventListener("pointerdown", onMiddle);
      box.removeEventListener("wheel", onWheel);
      box.removeEventListener("gesturestart", onStart);
      box.removeEventListener("gesturechange", onChange);
      box.removeEventListener("gestureend", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, plays]);

  // a track that was not there a moment ago, like the Captions track Auto captions adds at the top, is
  // scrolled into sight in its part, so adding one never looks like nothing happened (#365)
  const seenTracks = useRef<{ frame: string; keys: Set<string> } | null>(null);
  useLayoutEffect(() => {
    const box = lanes.current;
    const at = frame?.id ?? "";
    // Motion has no tracks, so back in Edit none of them counts as new: that took Edit to its first track each time
    if (!box || mode !== "motion" || !plays || look !== "cut") {
      seenTracks.current = null;
      return;
    }
    const rows = [...box.querySelectorAll<HTMLElement>(".time-row[data-track-key]")];
    const keys = new Set(rows.map((r) => r.dataset.trackKey!));
    const was = seenTracks.current;
    seenTracks.current = { frame: at, keys };
    if (!was || was.frame !== at) return;
    const fresh = rows.find((r) => !was.keys.has(r.dataset.trackKey!));
    if (fresh) showRow(fresh);
  });

  // Between Edit and Motion you stay in your place: the clip you were at is in sight, and the same moment is in the middle (#399)
  const arriving = useRef<{ look: typeof look; follow: string | null; t: number } | null>(null);
  // what was on screen and picked on arriving: still the same on leaving, nothing was done here, and the other view opens just as it was left
  const arrived = useRef("");
  const barsOnScreen = (box: HTMLElement) =>
    [...box.querySelectorAll<HTMLElement>("[data-clip-id]")].flatMap((n) => {
      const shown = shownBox(n);
      return shown ? [{ id: n.dataset.clipId!, ...shown }] : [];
    });
  const goTo = (to: typeof look) => {
    const box = lanes.current;
    if (to !== look && box && frame) {
      // what is picked inside a group is on the group's bar
      const barOf = (id: string): string => (doc.elements[id]?.parentId && doc.elements[id].parentId !== frame.id ? barOf(doc.elements[id].parentId!) : id);
      const bars = barsOnScreen(box);
      const untouched = arrived.current === JSON.stringify([bars, selection]);
      arriving.current = { look: to, follow: untouched ? null : clipToFollow(bars, selection.map(barOf), clipRoom(box)), t: (box.scrollLeft + middleOf(box) - NAMES) / pps };
      keepPlace(frame.id, box);
    }
    setLayout({ timeLook: to });
  };
  useLayoutEffect(() => {
    const [to, box] = [arriving.current, lanes.current];
    // with the names of the other view the lanes have another width: this runs again once that is measured, still before it is drawn
    if (!to || to.look !== look || !box || !frame || wide !== roomNow(box)) return;
    arriving.current = null;
    backToPlace(frame.id, box);
    const row = to.follow && box.querySelector(`[data-clip-id="${CSS.escape(to.follow)}"]`)?.closest<HTMLElement>(".time-row");
    if (row) showRow(row);
    box.scrollLeft = zoom > 1 ? scrollFor({ x: middleOf(box), t: to.t, seen: null }, pps, NAMES) : 0;
    arrived.current = JSON.stringify([barsOnScreen(box), selection]);
  }, [look, wide]);

  if (mode !== "motion") return null;
  if (!plays) {
    // the timeline is what Motion is, so it is always there: blank, with a way to make a scene
    const target = frame && !(frame.duration > 0) && selection.length === 1 && selection[0] === frame.id ? frame : doc.rootIds.map((id) => doc.elements[id]).find((e) => e?.type === "frame") ?? null;
    return (
      <section className="time still" data-name="time-strip">
        <div className="time-bar">
          <button className="pill play-btn" disabled title="Play" aria-label="Play">
            <Icon name="play" size={15} />
          </button>
          <span className="time-now">0:00.0 / 0:00.0</span>
        </div>
        <div className="time-blank" style={{ height: timeH }}>
          <span className="time-quiet">{target ? `${target.name} is not a scene yet. A scene is a frame that plays.` : "Draw a frame, then make it a scene to animate it."}</span>
          {target && (
            <button className="pill" data-name="make-video" title="Give this frame a length, so what is in it can appear, move and leave" onClick={() => dispatch("set_duration", { id: target.id, seconds: 10 })}>
              {`Make ${target.name} a scene`}
            </button>
          )}
        </div>
      </section>
    );
  }

  const things = frame.childIds.map((id) => doc.elements[id]).filter(Boolean).reverse();
  interface DisplayRow {
    key: string;
    name: string;
    height?: number;
    items: El[];
    onClick?: (e: React.MouseEvent) => void;
    /** A row in Edit: a track, by its place among the tracks. */
    track?: { index: number };
    /** The saved track behind a row in Edit, for its switches. */
    saved?: Track | null;
    /** While a clip is held: whether it lands here. */
    target?: boolean;
  }

  const trackRow = (): DisplayRow[] => {
    const live = rowsOf(doc, frame);
    const pickRow = (index: number) => () => {
      // picking a track picks its scene too, so what is pasted next goes into it
      const on = trackPick?.frameId === frame.id && trackPick.index === index;
      pickTrack(on ? null : { frameId: frame.id, index });
      select([frame.id]);
    };
    if (dragSnap) {
      return freezeDragRows(dragSnap, live, inHand.current).map((r, index) => ({
        key: r.key,
        name: r.name,
        height: r.height,
        items: r.items,
        track: { index },
        saved: r.saved,
        target: r.target,
        onClick: pickRow(index),
      }));
    }
    return live.map((r) => ({
      key: r.track!.id,
      name: r.name,
      items: r.items,
      track: { index: r.index },
      saved: r.track,
      onClick: pickRow(r.index),
    }));
  };

  const displayRows: DisplayRow[] =
    look === "layers"
      ? things.map((el) => ({
          key: el.id,
          name: el.name,
          items: [el],
          onClick: (e: React.MouseEvent) => pick(e, el.id),
        }))
      : trackRow();
  rowsRef.current = displayRows;
  const allHidden = (row: DisplayRow) => (row.track ? !!row.saved?.hidden : row.items.length > 0 && row.items.every((el) => el.hidden));
  // in Edit the switches belong to the track; in Motion they belong to each layer
  const heardOn = (row: DisplayRow) => row.items.filter((el) => hasSound(doc, el));
  const quiet = (row: DisplayRow) => (row.track ? !!row.saved?.silent : heardOn(row).every(soundOff));
  // in Motion, a layer whose track is off in Edit: its speaker only says so, and its own switch waits as it is (#399)
  const trackOff = (row: DisplayRow) => !row.track && heardOn(row).some((el) => layerSound(doc, el) === "track");
  const trackPicked = (row: DisplayRow) => !!row.track && trackPick?.frameId === frame.id && trackPick.index === row.track.index;
  // Motion draws each transition across the layers of its two clips (#238)
  const moveSeams = look === "layers" ? seamsIn(doc, frame).filter((s) => s.b.cutIn) : [];
  const rowOf = new Map(displayRows.flatMap((row, ri) => row.items.map((el) => [el.id, ri] as const)));


  /** In Edit: the empty room on a row at a second, when a clip comes after it, so closing it means something (#236). */
  const gapAt = (row: DisplayRow, t: number): Gap | null => {
    if (!row.saved) return null;
    const spans = row.items.map((el) => spanOf(el, frame));
    if (spans.some((sp) => sp.start < t && sp.end > t)) return null;
    const end = Math.min(...spans.filter((sp) => sp.start >= t).map((sp) => sp.start));
    if (!Number.isFinite(end)) return null;
    const start = Math.max(0, ...spans.filter((sp) => sp.end <= t).map((sp) => sp.end));
    return end - start > 0.01 ? { track: row.saved.id, start, end } : null;
  };

  /**
   * In Edit: pulling across empty room, in a track or below them, draws a box and picks every clip it
   * touches. Shift, Cmd or Ctrl keeps what was picked. A plain click in a track still puts the playhead
   * there, and on a gap between clips it picks the gap, so D closes it (#236).
   */
  const sweepClips = (e: React.PointerEvent, row?: DisplayRow) => {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const lane = e.currentTarget.getBoundingClientRect();
    const keep = e.shiftKey || e.metaKey || e.ctrlKey ? getState().selection : [];
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return;
      moved = true;
      const box = { x: Math.min(x0, ev.clientX), y: Math.min(y0, ev.clientY), w: Math.abs(ev.clientX - x0), h: Math.abs(ev.clientY - y0) };
      setSweepBox(box);
      const hits = [...keep];
      lanes.current?.querySelectorAll<HTMLElement>("[data-clip-id]").forEach((n) => {
        const r = shownBox(n);
        if (!r || r.right < box.x || r.left > box.x + box.w || r.bottom < box.y || r.top > box.y + box.h) return;
        if (!hits.includes(n.dataset.clipId!)) hits.push(n.dataset.clipId!);
      });
      select(hits);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSweepBox(null);
      // a plain click moves the playhead only inside a track
      if (!moved && row) {
        pause();
        const t = Math.max(0, (x0 - lane.left) / pps);
        seek(t);
        const g = !keep.length ? gapAt(row, t) : null;
        setGap(g);
        if (g) select([]);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const scrub = (e: React.PointerEvent) => {
    // only the left button moves the playhead: the middle one drags the timeline and the right one opens the menu
    if (e.button !== 0) return;
    const lane = e.currentTarget;
    // the playhead snaps to clip edges and markers; holding S turns that off
    const targets = getSnapTargets().filter((t) => t !== getState().clock.t);
    const at = (clientX: number) => {
      // pulled past the names or the right edge, it stays on the last moment that shows and the timeline scrolls after it, so it never goes under the names
      const view = lanes.current?.getBoundingClientRect();
      if (view && lanes.current) {
        const pull = clientX < view.left + NAMES ? clientX - (view.left + NAMES) : clientX > view.right ? clientX - view.right : 0;
        if (pull) lanes.current.scrollLeft += pull / 2;
        clientX = Math.max(view.left + NAMES, Math.min(view.right, clientX));
      }
      let t = (clientX - lane.getBoundingClientRect().left) / pps;
      let snapTime: number | null = null;
      if (!snapOff()) {
        const s = findSnap(t, targets);
        if (s) {
          t = s.time;
          snapTime = s.time;
        }
      }
      setSnap(snapTime);
      seek(t);
    };
    pause();
    at(e.clientX);
    const move = (ev: PointerEvent) => at(ev.clientX);
    const up = () => {
      setSnap(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const getSnapTargets = (excludeId?: string) => {
    if (!frame) return [];
    const ts = [0, length, clock.t, ...(frame.markers ?? []).map((m) => m.t)];
    for (const id of frame.childIds) {
      if (id === excludeId) continue;
      const other = doc.elements[id];
      if (other) {
        const s = spanOf(other, frame);
        ts.push(s.start, s.end);
      }
    }
    return [...new Set(ts)];
  };

  const findSnap = (cand: number, targets: number[]) => {
    let bestTarget: number | null = null;
    let bestDist = Infinity;
    for (const t of targets) {
      const dist = Math.abs((cand - t) * pps);
      if (dist <= 8 && dist < bestDist) {
        bestDist = dist;
        bestTarget = t;
      }
    }
    return bestTarget !== null ? { time: bestTarget, dist: bestDist } : null;
  };

  /** The moment under the pointer, on the timeline. */
  const dropTime = (clientX: number) => {
    const box = lanes.current?.getBoundingClientRect();
    if (!box || !lanes.current) return 0;
    return Math.max(0, Math.min(length, (clientX - box.left + lanes.current.scrollLeft - NAMES) / pps));
  };

  /**
   * Where something dragged in lands: the moment under the pointer, caught by the playhead or a clip's edge when
   * it is close; the row under it; and whether it sits at that row's top edge, which puts it on a new track above.
   */
  const dropPlace = (e: React.DragEvent): { ri: number | null; above: boolean; at: number } => {
    const raw = dropTime(e.clientX);
    const at = Math.round((findSnap(raw, getSnapTargets())?.time ?? raw) * 1000) / 1000;
    const rowEl = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    const ri = rowEl ? Number(rowEl.dataset.row) : NaN;
    if (!rowEl || !Number.isFinite(ri)) return { ri: null, above: false, at };
    const b = rowEl.getBoundingClientRect();
    return { ri, above: e.clientY < b.top + Math.max(8, b.height * 0.3), at };
  };

  /** Edit: the track under the pointer, or a new one on top (at the top edge, a new track above). Motion: above the picked layer, or on top. */
  const dropWhere = (place: { ri: number | null; above: boolean }, push: boolean): PlaceWhere => {
    const row = place.ri !== null ? rowsRef.current[place.ri] : undefined;
    const picked = getState().selection.filter((id) => currentDoc().elements[id]?.parentId === frame.id);
    const top = frame.childIds.filter((id) => picked.includes(id)).pop();
    return look === "cut" ? { track: row?.track, aside: place.above, push } : top ? { above: top } : { layers: true };
  };

  /** What the ghost of footage on its way in looks like on a row: where it sits, and how far later things move. */
  const ghostOn = (ri: number) => {
    if (!ghost || ghost.ri !== ri || look !== "cut") return null;
    const list = draggedFootage();
    const seen = list.filter((it) => it.kind !== "sound");
    const total = (seen.length ? seen : list).reduce((sum, it) => sum + (it.seconds ?? 0), 0);
    // it covers what is under it, unless Cmd is held: then what is later moves along
    return { at: ghost.at, total: Math.max(total, 0.5), above: ghost.above, pushing: ghost.push, free: ghost.free, push: ghost.push && !ghost.above ? total : 0 };
  };

  /**
   * Edit: where footage held over the timeline goes, as place_media will put it. Sound over pictures goes on the sound track that is free,
   * and a picture or clip over sound on a new track on top, as neither cuts the other (#399).
   */
  const landing = (place: Ghost): Ghost => {
    const list = draggedFootage();
    const row = place.ri !== null ? rowsRef.current[place.ri] : undefined;
    const sound = list.length > 0 && list.every((it) => it.kind === "sound");
    if (!row || !list.length || !!row.saved?.sound === sound) return place;
    const free = sound ? freeSoundTrack(doc, frame, place.at, place.at + list.reduce((sum, it) => sum + (it.seconds ?? 0), 0)) : undefined;
    return { at: place.at, above: false, push: false, ri: free ? rowsRef.current.findIndex((r) => r.saved?.id === free.id) : null, free: true };
  };

  /** Ctrl or Cmd adds one or takes it away; Shift picks every row from the last one clicked to this one. */
  const pick = (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }, id: string) => {
    const now = getState().selection;
    if (e.shiftKey && anchor.current) {
      const order = displayRows.flatMap((r) => r.items.map((el) => el.id));
      const a = order.indexOf(anchor.current);
      const b = order.indexOf(id);
      if (a >= 0 && b >= 0) return select(order.slice(Math.min(a, b), Math.max(a, b) + 1));
    }
    anchor.current = id;
    if (e.shiftKey || e.metaKey || e.ctrlKey) select(now.includes(id) ? now.filter((i) => i !== id) : [...now, id]);
    else select([id]);
  };

  /** Pull a layer's name up or down to put it in front of or behind the others. Picked layers go together. */
  const pullRow = (e: React.PointerEvent, el: El) => {
    if (e.button !== 0 || look !== "layers") return;
    const startY = e.clientY;
    const rows = () => Array.from(lanes.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []);
    const slot = (y: number) => {
      const all = rows();
      const i = all.findIndex((r) => {
        const b = r.getBoundingClientRect();
        return y < b.top + b.height / 2;
      });
      // sound is under all that is seen, so each stays among its own (#399)
      const seen = things.filter((t) => !isSound(t)).length;
      const at = i < 0 ? all.length : i;
      return isSound(el) ? Math.max(seen, at) : Math.min(seen, at);
    };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - startY) < 4) return;
      moved = true;
      setRowDrop(slot(ev.clientY));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setRowDrop(null);
      if (!moved) return;
      // the click that ends a pull does not pick
      pulled.current = true;
      setTimeout(() => (pulled.current = false), 0);
      const now = getState().selection;
      const ids = now.includes(el.id) ? things.filter((t) => now.includes(t.id)).map((t) => t.id).reverse() : [el.id];
      const at = slot(ev.clientY);
      // the list shows the front first, so a place in it counts from the back in the frame
      const index = at >= things.length ? 0 : frame.childIds.indexOf(things[at].id) + 1;
      dispatch("reparent_elements", { ids, parentId: frame.id, index, label: ids.length > 1 ? `Reorder ${ids.length} layers` : "Reorder layer" });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const drag = (e: React.PointerEvent, el: El, part: "all" | "start" | "end") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // Shift adds a clip to the picked ones, or takes it away. Cmd does too on a click, but a drag with Cmd held
    // from the start moves the clip and pushes the rest along (#399)
    if (part === "all" && e.shiftKey) return pick(e, el.id);
    const cmdClick = part === "all" && (e.metaKey || e.ctrlKey);
    const now = getState().selection;
    // a picked clip moves with every other picked clip in this scene
    const group = part === "all" && now.includes(el.id) ? now.filter((id) => doc.elements[id]?.parentId === frame.id) : [el.id];
    if (!cmdClick && (!now.includes(el.id) || part !== "all")) select([el.id]);
    const others = group.filter((id) => id !== el.id).map((id) => ({ id, span: spanOf(doc.elements[id], frame) }));
    const from = e.clientX;
    const fromY = e.clientY;
    const span = spanOf(el, frame);
    const long = span.end - span.start;
    // a clip cannot show more than its file holds
    const file = playsFile(el) ? clipLength(el.src) : 0;
    const targets = getSnapTargets(el.id);
    // trimming a clip with words also catches a breath before or after each word, so no word is clipped (#340)
    const said = part !== "all" && playsFile(el) && !e.altKey && toolNow() !== "stretch" ? doc.words?.[el.src]?.words : undefined;
    if (said?.length) for (const f of trimPoints(said, part === "start" ? "start" : "end")) targets.push(frameTimeAt(el, span.start, f));
    // holding Option on a clip's end, or having the stretch tool, changes its speed instead of cutting it
    const stretch = part !== "all" && playsFile(el) && (e.altKey || toolNow() === "stretch");
    // in Edit an end stops at the clip beside it on its track, so pulling it never covers or bumps that one
    const beside = look === "cut" ? (rowsRef.current.find((r) => r.items.some((it) => it.id === el.id))?.items ?? []).filter((o) => o.id !== el.id).map((o) => spanOf(o, frame)) : [];
    const floor = Math.max(0, ...beside.filter((sp) => sp.end <= span.start + 0.03).map((sp) => sp.end));
    const ceiling = Math.min(Infinity, ...beside.filter((sp) => sp.start >= span.end - 0.03).map((sp) => sp.start));
    // the rows and their vertical spans as they were when the drag began (#499): clips move by whole rows from there
    const startRows = rowsRef.current;
    const rowOf = (id: string) => startRows.findIndex((r) => r.items.some((it) => it.id === id));
    const startSpans: RowSpan[] = [];
    const heightByRow = new Map<number, number>();
    for (const r of lanes.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []) {
      const row = Number(r.dataset.row);
      const b = r.getBoundingClientRect();
      // it goes up and down among the tracks of its kind: pictures on top, sound under them (#399)
      if (!!startRows[row]?.saved?.sound === isSound(el)) startSpans.push({ row, top: b.top, bottom: b.bottom });
      heightByRow.set(row, b.height);
    }
    const startSnap: DragRowSnap[] = startRows.map((sr, ri) => ({
      key: sr.key,
      height: heightByRow.get(ri) ?? heightOf(sr.saved),
      name: sr.name,
      saved: frame.tracks?.[ri] ?? null,
    }));
    const all = [el.id, ...others.map((o) => o.id)];
    // what goes up and down with it; of the other kind, a clip held along only moves in time
    const placed = all.filter((id) => rowOf(id) >= 0 && isSound(doc.elements[id]) === isSound(el));
    let moved = false;
    // an edge dragged with Cmd held, which moves the clips after it too
    let rippled = false;
    let lastMove: PointerEvent | null = null;
    // the timeline scrolled since the drag began counts too, so the clip stays under the pointer (#380)
    const scrollFrom = lanes.current?.scrollLeft ?? 0;
    // up and down too, so it lands on the track the pointer is over, not the one that was there before the scroll
    const part0 = partOf(e.currentTarget);
    const scrollTopFrom = partTop(part0);
    const move = (ev: PointerEvent) => {
      lastMove = ev;
      const by = (ev.clientX - from + (lanes.current?.scrollLeft ?? scrollFrom) - scrollFrom) / pps;
      if (Math.abs(ev.clientX - from) < 2 && (part !== "all" || look !== "cut" || Math.abs(ev.clientY - fromY) < 6) && !moved) return;
      if (!moved && part === "all" && look === "cut") {
        inHand.current = new Map(placed.map((id) => [id, rowOf(id)]));
        setDragSnap(startSnap);
      }
      moved = true;
      const noSnap = snapOff();
      if (part === "all") {
        const rawStart = span.start + by;
        const rawEnd = rawStart + long;
        let start = rawStart;
        let snapTime: number | null = null;
        if (!noSnap) {
          const snapS = findSnap(rawStart, targets);
          const snapE = findSnap(rawEnd, targets);
          if (snapS && snapE) {
            if (snapS.dist <= snapE.dist) {
              start = snapS.time;
              snapTime = snapS.time;
            } else {
              start = snapE.time - long;
              snapTime = snapE.time;
            }
          } else if (snapS) {
            start = snapS.time;
            snapTime = snapS.time;
          } else if (snapE) {
            start = snapE.time - long;
            snapTime = snapE.time;
          }
        }
        // none of the clips moving together goes before the start
        start = Math.max(0, start, ...others.map((o) => span.start - o.span.start));
        // in Edit it goes up and down with the hand, and lands on the nearest track (#505). In Motion a bar only moves in time: a
        // layer goes up or down by its name on the left
        const rolled = partTop(part0) - scrollTopFrom;
        const push = ev.metaKey || ev.ctrlKey;
        const { row: over, by: down } = look === "cut" ? heldAt(startSpans, placed.map(rowOf), rowOf(el.id), ev.clientY - fromY + rolled) : { row: rowOf(el.id), by: 0 };
        // with Cmd held it pushes what is after it, and there is nothing to push before it: on its own track it
        // stops at the clip before it instead of covering it (#452)
        if (push && look === "cut" && over === rowOf(el.id)) start = Math.max(start, floor);
        if (snapTime !== null) {
          const edgeHolding = Math.abs((start - snapTime) * pps) <= 0.5 || Math.abs((start + long - snapTime) * pps) <= 0.5;
          if (!edgeHolding) snapTime = null;
        }
        setSnap(snapTime);
        // dragged past the end, the frame grows to hold it
        const shift = start - span.start;
        const last = Math.max(start + long, ...others.map((o) => o.span.end + shift));
        // one change from start to end: where things are on the tracks is looked at once the clip has landed
        const done = runTogether(dragBase(), (base, run) => {
          let next = last > length ? run(base, "set_duration", { id: frame.id, seconds: last }) : base;
          if (look === "cut") {
            // over another track, it goes there, and the clips moving with it go up or down as many tracks; all are
            // put on their tracks together before they move
            next = run(next, "set_track", { ids: placed, track: placed.map((id) => startRows[rowOf(id) + over - rowOf(el.id)].track!) });
          }
          next = run(next, "set_timing", { ids: [el.id], start, end: start + long });
          for (const o of others) next = run(next, "set_timing", { ids: [o.id], start: o.span.start + shift, end: o.span.end + shift });
          // it covers what it lands on; with Cmd held, what is later on the track moves along instead
          const landed = next;
          // moved along its own track, it pushes what was after it ahead of it, never landing inside one (#452)
          const ownRow = over === rowOf(el.id);
          if (look === "cut") next = run(next, "make_room", { ids: all, push, ...(push && ownRow && !others.length ? { after: span.end } : {}) });
          // the hint shows only while it is over another clip, to say what will happen to that one
          setDragHint(look === "cut" && next !== landed ? (push ? "push" : "cover") : null);
          return next;
        });
        dragPreviewDoc(done);
        showInHand(down);
      } else if (stretch) {
        const raw = (part === "start" ? span.start : span.end) + by;
        let to = raw;
        let snapTime: number | null = null;
        if (!noSnap) {
          const s = findSnap(raw, targets);
          if (s) {
            to = s.time;
            snapTime = s.time;
          }
        }
        to = part === "start" ? Math.max(0, floor, Math.min(span.end - SHORTEST, to)) : Math.max(span.start + SHORTEST, Math.min(length, ceiling, to));
        if (snapTime !== null && Math.abs((to - snapTime) * pps) > 0.5) snapTime = null;
        setSnap(snapTime);
        dragPreview("stretch_clip", { id: el.id, edge: part, to });
      } else if (look === "cut" && (ev.metaKey || ev.ctrlKey)) {
        // with Cmd held, the clips after it on its track move with the edge, so no gap opens and none is covered (#236)
        rippled = true;
        const edge = part === "start" ? span.start : span.end;
        let to = edge + by;
        let snapTime: number | null = null;
        if (!noSnap) {
          const s = findSnap(to, targets);
          if (s) {
            to = s.time;
            snapTime = s.time;
          }
        }
        // the start shows no more than the start of its file, the end no more than its end
        if (part === "start") to = Math.max(playsFile(el) ? frameTimeAt(el, span.start, 0) : -Infinity, Math.min(span.end - SHORTEST, to));
        else to = Math.max(span.start + SHORTEST, file ? Math.min(frameTimeAt(el, span.start, file), to) : to);
        if (snapTime !== null && Math.abs((to - snapTime) * pps) > 0.5) snapTime = null;
        setSnap(snapTime);
        dragPreview("ripple_trim", { id: el.id, edge: part, by: to - edge });
      } else if (part === "start") {
        rippled = false;
        const least = playsFile(el) ? frameTimeAt(el, span.start, 0) : 0;
        const rawStart = span.start + by;
        let start = rawStart;
        let snapTime: number | null = null;
        if (!noSnap) {
          const s = findSnap(rawStart, targets);
          if (s) {
            start = s.time;
            snapTime = s.time;
          }
        }
        start = Math.max(0, least, floor, Math.min(span.end - SHORTEST, start));
        if (snapTime !== null && Math.abs((start - snapTime) * pps) > 0.5) snapTime = null;
        setSnap(snapTime);
        dragPreview("set_timing", { ids: [el.id], start, end: span.end, ...(slipsInside(el) ? { clipFrom: fileTimeAt(el, span.start, start) } : {}) });
      } else {
        rippled = false;
        const most = file ? frameTimeAt(el, span.start, file) : length;
        const rawEnd = span.end + by;
        let end = rawEnd;
        let snapTime: number | null = null;
        if (!noSnap) {
          const s = findSnap(rawEnd, targets);
          if (s) {
            end = s.time;
            snapTime = s.time;
          }
        }
        end = Math.max(span.start + SHORTEST, Math.min(length, most, ceiling, end));
        if (snapTime !== null && Math.abs((end - snapTime) * pps) > 0.5) snapTime = null;
        setSnap(snapTime);
        dragPreview("set_timing", { ids: [el.id], start: span.start, end });
      }
    };
    // held near the left or right edge, the timeline scrolls that way, faster the nearer the edge (#380)
    let edgeRaf = 0;
    let edgeAt = 0;
    const edgeScroll = () => {
      edgeRaf = 0;
      const last = edgeAt;
      edgeAt = 0;
      const box = lanes.current;
      const ev = lastMove;
      if (!box || !ev || !moved) return;
      const r = box.getBoundingClientRect();
      const zone = 48;
      const left = r.left + NAMES + zone;
      const right = r.right - zone;
      const push = ev.clientX < left ? ev.clientX - left : ev.clientX > right ? ev.clientX - right : 0;
      if (!push) return;
      const was = box.scrollLeft;
      edgeAt = performance.now();
      box.scrollLeft = Math.max(0, was + edgeStep(push, last ? edgeAt - last : 0));
      if (box.scrollLeft === was) return;
      edgeRaf = requestAnimationFrame(edgeScroll);
      move(ev);
    };
    // scrolled up or down with the wheel while the pointer holds still: the track under it is another one now
    let seenTop = scrollTopFrom;
    const scrolledOver = () => {
      const top = partTop(part0);
      if (top === seenTop || !moved || !lastMove) return;
      seenTop = top;
      move(lastMove);
    };
    const nearEdge = () => {
      if (!edgeRaf) edgeRaf = requestAnimationFrame(edgeScroll);
    };
    const finish = () => {
      cancelAnimationFrame(edgeRaf);
      window.removeEventListener("pointermove", nearEdge);
      part0?.removeEventListener("scroll", scrolledOver);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      setSnap(null);
      setDragHint(null);
      setDragSnap(null);
      letDown();
    };
    const cancel = () => {
      finish();
      if (moved) dragCancel();
    };
    // pressing or letting go of Cmd mid-drag switches between covering and pushing without a move
    const key = (ev: KeyboardEvent) => {
      if (stretch || !moved || !lastMove || (ev.key !== "Meta" && ev.key !== "Control")) return;
      const { clientX, clientY } = lastMove;
      move(new PointerEvent("pointermove", { clientX, clientY, metaKey: ev.metaKey, ctrlKey: ev.ctrlKey }));
    };
    const up = () => {
      finish();
      if (!moved && cmdClick) return pick(e, el.id);
      if (moved) dragCommit(stretch ? "Stretch to change speed" : rippled ? "Trim and move the rest along" : others.length ? `Move ${others.length + 1} clips in time` : "Change when it shows");
      // a click without a drag picks just this one
      else if (others.length) select([el.id]);
      if (!moved) anchor.current = el.id;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointermove", nearEdge);
    part0?.addEventListener("scroll", scrolledOver);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
  };

  const bring = async () => {
    setNote("");
    const problems = await addMedia(frame.id).catch((e) => [String(e)]);
    if (problems.length) setNote(problems.join(" "));
  };

  const marks: number[] = [];
  // marks far enough apart to read, whatever the length and the zoom
  const every = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].find((n) => n * pps >= 64) ?? 3600;
  for (let t = 0; t <= length + 0.001; t += every) marks.push(t);


  const dragMark = (e: React.PointerEvent, el: El, t: number, props?: Moving[]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // a keyframe that is one of several picked moves with all of them
    const together = picked.length > 1 && picked.some((p) => p.id === el.id && p.t === t && p.props === props) ? picked : null;
    if (!together) select([el.id]);
    const adding = e.shiftKey || e.metaKey || e.ctrlKey;
    let shifted = 0;
    const from = e.clientX;
    const targets = getSnapTargets(el.id);
    let moved = false;
    const move = (ev: PointerEvent) => {
      const by = (ev.clientX - from) / pps;
      if (Math.abs(ev.clientX - from) < 2 && !moved) return;
      moved = true;
      draggedMark.current = true;
      const noSnap = snapOff();
      const rawT = t + by;
      let to = rawT;
      let snapTime: number | null = null;
      if (!noSnap) {
        const s = findSnap(rawT, targets);
        if (s) {
          to = s.time;
          snapTime = s.time;
        }
      }
      setSnap(snapTime);
      if (together) {
        shifted = Math.max(-Math.min(...together.map((p) => p.t)), to - t);
        // the ones ahead go first, so none lands on another that has not moved yet
        const order = [...together].sort((a, b) => (shifted > 0 ? b.t - a.t : a.t - b.t));
        let next = dragBase();
        for (const p of order) next = runCommand(next, "move_key", { id: p.id, from: p.t, to: Math.max(0, p.t + shifted), props: p.props });
        dragPreviewDoc(next);
      } else dragPreview("move_key", { id: el.id, from: t, to, props });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSnap(null);
      if (moved) {
        dragCommit(together ? `Move ${together.length} keyframes` : "Move a moment");
        setPicked(together ? together.map((p) => ({ ...p, t: Math.max(0, Math.round((p.t + shifted) * 1000) / 1000) })) : []);
      } else {
        setKeyFocus({ id: el.id, t });
        const mine = { id: el.id, t, props };
        const has = picked.some((p) => p.id === el.id && p.t === t && p.props === props);
        // Shift or Cmd adds a keyframe to the picked ones, or takes it away
        setPicked(adding ? (has ? picked.filter((p) => !(p.id === el.id && p.t === t && p.props === props)) : [...picked, mine]) : [mine]);
        seek(t);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Pull either end of the work area along the ruler, or drag the whole bar. */
  const dragWork = (e: React.PointerEvent, which: "start" | "end" | "bar") => {
    if (e.button !== 0 || !frame?.workArea) return;
    e.preventDefault();
    e.stopPropagation();
    const from = e.clientX;
    const baseStart = frame.workArea.start;
    const baseEnd = frame.workArea.end;
    const span = baseEnd - baseStart;
    const targets = getSnapTargets();
    let moved = false;
    const move = (ev: PointerEvent) => {
      moved = true;
      const dx = (ev.clientX - from) / pps;
      let snapTime: number | null = null;
      if (which === "bar") {
        let toStart = baseStart + dx;
        let toEnd = baseEnd + dx;
        if (toStart < 0) {
          toStart = 0;
          toEnd = span;
        } else if (toEnd > length) {
          toEnd = length;
          toStart = Math.max(0, length - span);
        }
        if (!snapOff()) {
          const sStart = findSnap(toStart, targets);
          const sEnd = findSnap(toEnd, targets);
          if (sStart && sEnd) {
            if (sStart.dist <= sEnd.dist) {
              toStart = sStart.time;
              toEnd = toStart + span;
              snapTime = sStart.time;
            } else {
              toEnd = sEnd.time;
              toStart = toEnd - span;
              snapTime = sEnd.time;
            }
          } else if (sStart) {
            toStart = sStart.time;
            toEnd = toStart + span;
            snapTime = sStart.time;
          } else if (sEnd) {
            toEnd = sEnd.time;
            toStart = toEnd - span;
            snapTime = sEnd.time;
          }
        }
        toStart = Math.max(0, Math.min(length - span, toStart));
        toEnd = toStart + span;
        setSnap(snapTime);
        dragPreview("set_work_area", { id: frame.id, start: toStart, end: toEnd });
      } else {
        const base = which === "start" ? baseStart : baseEnd;
        let to = Math.max(0, Math.min(length, base + dx));
        if (which === "start") to = Math.min(baseEnd - 0.05, to);
        else to = Math.max(baseStart + 0.05, to);
        if (!snapOff()) {
          const s = findSnap(to, targets);
          if (s) {
            to = which === "start" ? Math.min(baseEnd - 0.05, s.time) : Math.max(baseStart + 0.05, s.time);
            snapTime = s.time;
          }
        }
        setSnap(snapTime);
        dragPreview("set_work_area", { id: frame.id, [which]: to });
      }
    };
    const up = () => {
      setSnap(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) dragCommit("Change the work area");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /**
   * Pull a track's far edge to make it taller or shorter: the top of what is seen, the bottom of a sound, so it grows away from the
   * line between the two parts. It keeps that height whatever is put on it.
   */
  const dragTrackHeight = (e: React.PointerEvent, track: Track, startH: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const row = e.currentTarget.closest<HTMLElement>("[data-row]")!;
    const part = partOf(row)!;
    // the edge that stays where it is: the line between the parts may not move either, or the track would slip from the hand
    const still = () => row.getBoundingClientRect()[track.sound ? "top" : "bottom"];
    const [fromY, at] = [e.clientY, still()];
    const soundPart = lanes.current?.querySelector<HTMLElement>('[data-part="sound"]');
    const move = (ev: PointerEvent) => {
      const nextH = Math.max(TRACK_MIN_H, Math.min(TRACK_MAX_H, startH + (track.sound ? ev.clientY - fromY : fromY - ev.clientY)));
      flushSync(() => setLayout({ soundH: getLayout().soundH ?? soundPart?.offsetHeight, rowH: { ...getLayout().rowH, [track.id]: nextH / trackSize } }));
      scrollPart(part, partTop(part) + still() - at);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const resetTrackHeight = (track: Track) => {
    const { [track.id]: _, ...rest } = getLayout().rowH ?? {};
    setLayout({ rowH: rest });
  };

  /** Pull the line between pictures and sound to give one more room and the other less. */
  const dragSplit = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const [pics, sound] = ["picture", "sound"].map((name) => lanes.current?.querySelector<HTMLElement>(`[data-part="${name}"]`)?.offsetHeight ?? 0);
    const fromY = e.clientY;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientY - fromY) < 2) return;
      setLayout({ soundH: Math.round(Math.max(24, Math.min(pics + sound - 24, sound + fromY - ev.clientY))) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Pull a marker's right edge along the ruler (#344): a moment becomes a range, a range grows or shrinks, and pulled back to nothing it is a moment again. */
  const dragMarkerEnd = (e: React.PointerEvent, m: Marker) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setMarkerPick(m.id);
    const from = e.clientX;
    const base = m.end ?? m.t;
    const targets = getSnapTargets().filter((t) => t !== m.end && t !== m.t);
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - from) < 3 && !moved) return;
      moved = true;
      let to = Math.max(m.t, Math.min(length, base + (ev.clientX - from) / pps));
      let snapTime: number | null = null;
      if (!snapOff()) {
        const s = findSnap(to, targets);
        if (s && s.time > m.t + 0.1) {
          to = s.time;
          snapTime = s.time;
        }
      }
      setSnap(snapTime);
      dragPreview("update_marker", { id: frame!.id, markerId: m.id, end: to });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSnap(null);
      if (moved) dragCommit("Change a range marker");
      else dragCancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Pull a range's left edge along the ruler (#344): its start moves, its end stays. */
  const dragMarkerStart = (e: React.PointerEvent, m: Marker) => {
    if (e.button !== 0 || m.end === undefined) return;
    e.stopPropagation();
    setMarkerPick(m.id);
    const from = e.clientX;
    const end = m.end;
    const targets = getSnapTargets().filter((t) => t !== m.t && t !== end);
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - from) < 3 && !moved) return;
      moved = true;
      let to = Math.max(0, Math.min(end - 0.1, m.t + (ev.clientX - from) / pps));
      let snapTime: number | null = null;
      if (!snapOff()) {
        const s = findSnap(to, targets);
        if (s && s.time < end - 0.1) {
          to = s.time;
          snapTime = s.time;
        }
      }
      setSnap(snapTime);
      dragPreview("update_marker", { id: frame!.id, markerId: m.id, t: to, end });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSnap(null);
      if (moved) dragCommit("Change a range marker");
      else dragCancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Drag a marker along the ruler. A click on it picks it, and never moves the playhead (#344). */
  const dragMarker = (e: React.PointerEvent, m: Marker) => {
    if (e.button !== 0 || markerEdit === m.id) return;
    e.stopPropagation();
    setMarkerPick(m.id);
    const from = e.clientX;
    const targets = getSnapTargets().filter((t) => t !== m.t);
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - from) < 3 && !moved) return;
      moved = true;
      draggedMarker.current = true;
      // a range moves whole, and stays inside the scene (#344)
      const span = m.end !== undefined ? m.end - m.t : 0;
      let to = Math.max(0, Math.min(length - span, m.t + (ev.clientX - from) / pps));
      let snapTime: number | null = null;
      if (!snapOff()) {
        const s = findSnap(to, targets);
        if (s) {
          to = s.time;
          snapTime = s.time;
        }
      }
      setSnap(snapTime);
      dragPreview("update_marker", { id: frame!.id, markerId: m.id, t: to, ...(m.end !== undefined ? { end: to + span } : {}) });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSnap(null);
      if (moved) dragCommit("Move a marker");
      else setMarkerPick(m.id);
      draggedMarker.current = false;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const moves = (el: El) => MOVING.some((p) => (el.keys[p]?.length ?? 0) > 0);
  // Option U opens everything that moves; the arrow opens any layer, moving or not
  // Option and a letter shows only that kind of change, on the picked layers or on every layer
  const revealed = (el: El) => !!keyReveal && (!keyReveal.ids || keyReveal.ids.includes(el.id));
  const opened = (el: El) => folds[el.id] ?? (revealed(el) || (!keyReveal && keysOpen && moves(el)));
  const isPicked = (el: El, t: number, props?: Moving[]) => picked.some((p) => p.id === el.id && p.t === t && p.props === props);

  /**
   * As in After Effects: pulling across empty room in Motion draws a box and picks the keyframes it
   * touches, and a plain click there lets go of them. The playhead moves only from the ruler.
   */
  const sweep = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const keep = e.shiftKey || e.metaKey || e.ctrlKey ? picked : [];
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return;
      moved = true;
      const box = { x: Math.min(x0, ev.clientX), y: Math.min(y0, ev.clientY), w: Math.abs(ev.clientX - x0), h: Math.abs(ev.clientY - y0) };
      setSweepBox(box);
      const hits: Picked[] = [...keep];
      lanes.current?.querySelectorAll<HTMLElement>("[data-key-id]").forEach((n) => {
        const r = n.getBoundingClientRect();
        if (r.right < box.x || r.left > box.x + box.w || r.bottom < box.y || r.top > box.y + box.h) return;
        const id = n.dataset.keyId!;
        const t = Number(n.dataset.keyT);
        const props = KEY_GROUPS.find((g) => g.name === n.dataset.keyGroup)?.props;
        if (!hits.some((p) => p.id === id && p.t === t && p.props === props)) hits.push({ id, t, props });
      });
      setPicked(hits);
      select([...new Set(hits.map((p) => p.id))]);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSweepBox(null);
      if (!moved && !keep.length) setPicked([]);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const markMenu = (e: React.MouseEvent, el: El, t: number, props?: Moving[]) => {
    // a keyframe on one of several picked layers keeps them all picked, as a right click on the bar does
    select(pickedOnRightClick(selection, el.id));
    setPicked([{ id: el.id, t, props }]);
    rightClick(e, clipMenu(el, { mark: { id: el.id, t, props }, unpick: () => setPicked([]), transcribe: () => setAskWords("open") }));
  };

  /** Pull the right edge of the names to read more of them, or give the lanes more room. */
  const pullNames = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const from = e.clientX;
    const start = NAMES;
    const move = (ev: PointerEvent) => setLayout({ namesW: Math.round(Math.max(110, Math.min(480, start + ev.clientX - from))) });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Pull the top edge of the timeline to give its rows more room or less. */
  const grow = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = e.clientY;
    const start = timeH;
    const at = (y: number) => Math.round(Math.max(TIME_MIN_H, Math.min(window.innerHeight * 0.7, start + from - y)));
    const move = (ev: PointerEvent) => setGrowing(at(ev.clientY));
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setGrowing(null);
      setLayout({ timeH: at(ev.clientY) });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const renderBar = (el: El, rowH?: number, push?: { at: number; by: number }) => {
    const whole = spanOf(el, frame);
    // footage on its way in: things after it slide right, and one it lands inside shows cut there
    const span = !push || whole.end <= push.at + 0.001 ? whole : whole.start >= push.at - 0.001 ? { start: whole.start + push.by, end: whole.end + push.by } : { start: whole.start, end: push.at };
    // in Cut the bars stay clean: a thing's marks are listed in the panel on the right
    const keyTimes = look === "cut" ? [] : [...new Set(MOVING.flatMap((p) => (el.keys[p] ?? []).map((k) => k.t)))];
    const isSelected = selection.includes(el.id);
    const sounds = hasSound(doc, el);
    const off = sounds && soundOff(el);
    const rH = look === "cut" ? rowH : undefined;
    const spanH = rH !== undefined ? Math.max(8, rH - (playsFile(el) || isSound(el) ? 8 : 4)) : undefined;
    const faceH = rH !== undefined ? Math.max(12, rH - 10) : el.type === "video" ? VIDEO_BAR : FOOTAGE_BAR;
    // a thin track has no room for pictures and waves: its clips are strips of colour, with their name as long as it fits
    const face = look === "cut" && !(rH !== undefined && rH < TRACK_THIN);
    return (
      <div
        key={el.id}
        className={`time-span ${isSound(el) ? "sound" : el.type} ${nestedScene(doc, el) ? "nest" : ""} ${isSelected ? "on" : ""} ${playsFile(el) && isMissing(el.src) ? "missing" : ""} ${off ? "sound-off" : ""} ${look === "layers" && sounds && layerSound(doc, el) === "track" ? "track-off" : ""}`}
        data-clip-id={el.id}
        data-name={`span-${el.name}`}
        style={{
          left: span.start * pps,
          width: Math.max(4, (span.end - span.start) * pps),
          ...(spanH !== undefined ? { height: spanH } : {}),
        }}
        onPointerDownCapture={
          bladeTool
            ? (e) => {
                // the blade cuts the clip where it is clicked, before its handles or volume line can take the click
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                const t = Math.round((span.start + (e.clientX - r.left) / pps) * 1000) / 1000;
                if (t > span.start + 0.01 && t < span.end - 0.01) dispatch("split_at", { sceneId: frame.id, t, ids: [el.id] });
              }
            : undefined
        }
        onPointerDown={(e) => drag(e, el, "all")}
        onDoubleClick={nestedScene(doc, el) ? () => openNested(el) : undefined}
        onContextMenu={(e) => {
          // a right click on one of several picked clips keeps them all picked, so its menu acts on them all
          select(pickedOnRightClick(selection, el.id));
          rightClick(e, clipMenu(el, { unpick: () => setPicked([]), transcribe: () => setAskWords("open") }));
        }}
      >
        {face && playsFile(el) && <ClipFace el={el} from={span.start} pps={pps} width={Math.max(4, (span.end - span.start) * pps) - 2} height={faceH} on={isSelected} off={off} />}
        {face && sounds && nestedScene(doc, el) && <NestFace doc={doc} el={el} from={span.start} pps={pps} width={Math.max(4, (span.end - span.start) * pps) - 2} height={faceH} on={isSelected} off={off} />}
        {/* a masked clip still shows its pictures and sound on its bar (#381) */}
        {face && maskedClip(doc, el) && <ClipFace el={maskedClip(doc, el)!} from={spanOf(maskedClip(doc, el)!, frame).start} pps={pps} width={Math.max(4, (span.end - span.start) * pps) - 2} height={faceH} on={isSelected} />}
        {face && sounds && <VolumeLine el={el} scene={frame} pps={pps} width={Math.max(4, (span.end - span.start) * pps) - 2} height={faceH} on={isSelected && selection.length === 1} />}
        {look === "cut" && (face || rH! >= TRACK_NAMED) && (
          <span className="time-span-name">
            {nestedScene(doc, el) && <em className="time-nest-mark" title="A scene of its own. Double-click to open it">Scene</em>}
            {off && <Icon name="sound-off" size={11} />}
            {el.name}
            {playsFile(el) && el.speed && el.speed !== 1 ? ` · ${Math.round(el.speed * 100)}%` : ""}
            {playsFile(el) && doc.words?.[el.src] && <em className="time-words-mark" title="Its words are known: an AI can cut it by words">Words</em>}
          </span>
        )}
        {playsFile(el) && <HearingLine src={el.src} />}
        {playsFile(el) && isMissing(el.src) && <span className="time-missing">Missing</span>}
        <b className="l" onPointerDown={(e) => drag(e, el, "start")} />
        {keyTimes.map((t) => (
          <u
            key={t}
            className={isPicked(el, t) ? "picked" : ""}
            data-name="mark"
            data-key-id={el.id}
            data-key-t={t}
            title={`${timeText(t)}. Click to pick, Delete to remove`}
            onContextMenu={(e) => markMenu(e, el, t)}
            style={{ left: (t - span.start) * pps, cursor: "ew-resize" }}
            onPointerDown={(e) => dragMark(e, el, t)}
            onClick={(e) => {
              e.stopPropagation();
              if (draggedMark.current) {
                draggedMark.current = false;
                return;
              }
              seek(t);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              dispatch("remove_key", { ids: [el.id], t });
            }}
          />
        ))}
        <b className="r" onPointerDown={(e) => drag(e, el, "end")} />
      </div>
    );
  };

  /** One row for each kind of change a thing has marks for: where its marks are, and nothing else. */
  const renderKindRows = (el: El) => {
    // its numbers where the playhead is, to read and change without the right panel (#503)
    const seen = posed.elements[el.id] ?? el;
    // a group or a frame has no anchor point of its own, so no row for it
    const groups = KEY_GROUPS.filter((g) => ((g.name !== "Anchor point" && g.name !== "Scale") || hasAnchor(doc, el.id)) && usesGroup(el, g));
    return groups.filter((g) => !revealed(el) || !!keyReveal?.groups.includes(g.name)).map((g) => {
      const times = [...new Set(g.props.flatMap((p) => (el.keys[p] ?? []).map((k) => k.t)))].sort((a, b) => a - b);
      const first = times[0] ?? 0;
      const last = times[times.length - 1] ?? 0;
      const now = Math.round(clock.t * 1000) / 1000;
      const here = times.some((k) => Math.abs(k - now) < 0.004);
      return (
        <div key={`${el.id}-${g.name}`} className={`time-row kind ${selection.includes(el.id) ? "on" : ""} ${soloDims([el]) ? "solo-dim" : ""}`} data-name={`kind-${g.name}`}>
          <span className="time-name" onClick={() => select([el.id])} title={`${el.name}, ${g.name}`}>
            <button
              className={`time-key ${here ? "on" : ""}`}
              data-name={`key-${g.name}`}
              title={here ? `Take away the ${g.name.toLowerCase()} keyframe at the playhead` : `Add ${/^[aeiou]/i.test(g.name) ? "an" : "a"} ${g.name.toLowerCase()} keyframe at the playhead`}
              onClick={(e) => {
                e.stopPropagation();
                select([el.id]);
                dispatch(here ? "remove_key" : "key_now", { ids: [el.id], props: g.props, t: now });
              }}
            >
              <svg width="9" height="9" viewBox="0 0 12 12" aria-hidden="true">
                <path d="M6 1 11 6 6 11 1 6Z" fill={here ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              </svg>
            </button>
            <span className="time-name-text">{g.name}</span>
            <span className="time-vals" data-name={`vals-${g.name}`}>
              {/* the chain sits before X and Y, so they line up with the numbers of the other rows (#519) */}
              {g.name === "Scale" && <ScaleChain />}
              {(g.props as FieldProp[])
                .filter((p) => p !== "rotation" || canTurn(doc, el.id))
                .map((p) => (
                  <NumField
                    key={p}
                    label={FIELD_LABELS[p]}
                    value={fieldValue(seen, p)}
                    min={p === "width" || p === "height" ? 1 : p === "opacity" ? 0 : undefined}
                    max={p === "opacity" ? 100 : undefined}
                    onCommit={(n) => setField([el.id], seen, p, n)}
                    onDrag={(n) => setField([el.id], seen, p, n, true)}
                  />
                ))}
            </span>
          </span>
          <div className="time-lane" style={{ width: laneWidth }} onPointerDown={sweep}>
            <div className="time-kindspan" style={{ left: first * pps, width: Math.max(0, (last - first) * pps) }} />
            {times.map((t) => (
              <u
                key={t}
                className={`kind-mark ${isPicked(el, t, g.props) ? "picked" : ""}`}
                data-name="mark"
                data-key-id={el.id}
                data-key-t={t}
                data-key-group={g.name}
                title={`${g.name}, ${timeText(t)}. Click to pick, Delete to remove`}
                onContextMenu={(e) => markMenu(e, el, t, g.props)}
                style={{ left: t * pps, cursor: "ew-resize" }}
                onPointerDown={(e) => dragMark(e, el, t, g.props)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (draggedMark.current) {
                    draggedMark.current = false;
                    return;
                  }
                  seek(t);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  dispatch("remove_key", { ids: [el.id], props: g.props, t });
                }}
              />
            ))}
          </div>
        </div>
      );
    });
  };

  return (
    <section className={`time ${look === "cut" ? "cut" : ""} ${stretchTool ? "stretching" : ""} ${bladeTool ? "blading" : ""}`} style={{ "--names": `${NAMES}px`, "--wide": `${NAMES + wide + 16}px` } as React.CSSProperties} data-name="time-strip">
      <HearingCard />
      <div className="time-bar">
        <button className="pill play-btn" data-name="play" onClick={togglePlay} title={clock.playing ? "Pause" : "Play"} aria-label={clock.playing ? "Pause" : "Play"}>
          <Icon name={clock.playing ? "pause" : "play"} size={15} />
        </button>
        <button className={`pill loop-btn${loop ? " on" : ""}`} data-name="loop" onClick={() => setLayout({ loop: !loop })} title={loop ? `Loop is on: playing starts again at the end. ${keyWords("Cmd L")}` : `Loop: play round and round. ${keyWords("Cmd L")}`} aria-label="Loop" aria-pressed={loop}>
          <Icon name="loop" size={14} />
        </button>
        {/* the scene this timeline shows, so it is always clear where dropped clips land */}
        {outsideOf(frame.id) && (
          <button className="time-back" data-name="nest-back" title="Back to the scene this one is nested in" onClick={backOut}>
            {doc.elements[outsideOf(frame.id)!.from].name}
            <span className="time-back-sep">›</span>
          </button>
        )}
        <SceneName scene={frame} />
        <span className="time-now" data-name="time-now">
          {timecode(clock.t, fpsOf(frame))} / {timecode(length, fpsOf(frame))}
        </span>
        <label className="time-length" title="How long this frame plays, in seconds">
          <span
            className="time-label"
            onPointerDown={(e) => {
              if (e.button !== 0 || !frame || follows) return;
              e.preventDefault();
              const target = e.currentTarget;
              target.setPointerCapture(e.pointerId);
              const startX = e.clientX;
              const startVal = length;
              let hasDragged = false;
              let currentVal = startVal;

              const onMove = (ev: PointerEvent) => {
                if (ev.pointerId !== e.pointerId) return;
                const dx = ev.clientX - startX;
                if (!hasDragged) {
                  if (Math.abs(dx) < 3) return;
                  hasDragged = true;
                }
                ev.preventDefault();
                const mult = ev.shiftKey ? 1.0 : 0.1;
                const next = Math.max(0, Math.round((startVal + dx * mult) * 10) / 10);
                currentVal = next;
                dragPreview("set_duration", { id: frame.id, seconds: next });
              };

              const onUp = (ev: PointerEvent) => {
                if (ev.pointerId !== e.pointerId) return;
                target.removeEventListener("pointermove", onMove);
                target.removeEventListener("pointerup", onUp);
                target.removeEventListener("pointercancel", onCancel);
                try {
                  target.releasePointerCapture(ev.pointerId);
                } catch {}
                if (hasDragged) {
                  dragCancel();
                  if (currentVal !== startVal) {
                    dispatch("set_duration", { id: frame.id, seconds: currentVal });
                  }
                }
              };

              const onCancel = (ev: PointerEvent) => {
                if (ev.pointerId !== e.pointerId) return;
                target.removeEventListener("pointermove", onMove);
                target.removeEventListener("pointerup", onUp);
                target.removeEventListener("pointercancel", onCancel);
                try {
                  target.releasePointerCapture(ev.pointerId);
                } catch {}
                if (hasDragged) {
                  dragCancel();
                }
              };

              target.addEventListener("pointermove", onMove);
              target.addEventListener("pointerup", onUp);
              target.addEventListener("pointercancel", onCancel);
            }}
          >
            Length
          </span>
          <input
            key={length}
            data-name="length"
            readOnly={follows}
            title={follows ? "In Edit the video ends where its footage ends. Switch to Motion to set a length." : undefined}
            type="number"
            min={0}
            step={0.5}
            defaultValue={Math.round(length * 10) / 10}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            onBlur={(e) => {
              const n = Number(e.currentTarget.value);
              if (Number.isFinite(n) && n !== Math.round(length * 10) / 10) dispatch("set_duration", { id: frame.id, seconds: n });
            }}
          />
          <span className="time-unit">s</span>
        </label>
        <div className="pill time-look">
          <button
            className={look === "layers" ? "active" : ""}
            data-name="look-layers"
            onClick={() => goTo("layers")}
          >
            Motion
          </button>
          <button
            className={look === "cut" ? "active" : ""}
            data-name="look-cut"
            onClick={() => goTo("cut")}
          >
            Edit
          </button>
        </div>
        {colorOpen && (
          <div className="pill time-look grade-every" title="Where a colour change goes">
            <button className={gradeEvery ? "" : "active"} data-name="grade-this" onClick={() => setLayout({ gradeEvery: false })} title="Change only the picked clips">
              This clip
            </button>
            <button className={gradeEvery ? "active" : ""} data-name="grade-every" onClick={() => setLayout({ gradeEvery: true })} title="Change every clip in this scene at once">
              Every clip
            </button>
          </div>
        )}
        <span className="spacer" />
        <SceneSettings scene={frame} />
        <button
          className={`time-quiet-btn time-magnet ${snapping ? "on" : ""}`}
          data-name="timeline-snapping"
          aria-pressed={snapping}
          title={snapping ? "Snapping on: clips catch on edges, markers and the playhead. Click to turn it off" : "Snapping off: clips go exactly where you let go. Click to turn it on"}
          onClick={() => setLayout({ snapping: !snapping })}
        >
          <Icon name="magnet" size={17} />
        </button>
        <div className="time-zoom" title="Zoom: far left shows the whole video (\\), right comes closer (- and =)">
          <button className="time-quiet-btn" data-name="zoom-out" onClick={() => zoomStep(1 / 1.5)} aria-label="Zoom out">
            −
          </button>
          <input
            type="range"
            className="time-zoom-slider"
            data-name="zoom-slider"
            min={0}
            max={100}
            step={1}
            value={Math.round((Math.log(zoom) / Math.log(MOST_ZOOM)) * 100)}
            onChange={(e) => {
              const next = Math.pow(MOST_ZOOM, Number(e.currentTarget.value) / 100);
              zoomStep(next / zoomNow.current.zoom);
            }}
            aria-label="Zoom"
          />
          <button className="time-quiet-btn" data-name="zoom-in" onClick={() => zoomStep(1.5)} aria-label="Zoom in">
            +
          </button>
        </div>
        {note && <span className="time-note">{note}</span>}
      </div>

      {sweepBox && <div className="time-sweep" style={{ left: sweepBox.x, top: sweepBox.y, width: sweepBox.w, height: sweepBox.h }} />}
      <div className="time-grip" data-name="timeline-height" onPointerDown={grow} title="Pull to make the timeline taller or shorter" />
      <div className="time-body">
      {(dragHint || ghost?.free) && (
        <div className="time-drag-hint" data-name="timeline-drag-hint">
          {!dragHint ? (ghost!.ri !== null ? `Lands on ${trackName(frame.tracks!, ghost!.ri)}` : draggedFootage().every((it) => it.kind === "sound") ? "Lands on a new audio track" : "Lands on a new video track") : dragHint === "push" ? "Pushing clips along" : `Covers the clip under it · hold ${MAC ? "⌘" : "Ctrl"} to push it along`}
        </div>
      )}
      <div
        className="time-lanes"
        ref={lanes}
        style={{ height: growing ?? timeH, maxHeight: "none" }}
        // the playhead is cut off at the names, by how far this has scrolled, so it never depends on what is drawn over it (#327)
        onScroll={(e) => e.currentTarget.style.setProperty("--sl", `${e.currentTarget.scrollLeft}px`)}
        // a click on empty room in the timeline lets go of what is picked, and in Edit a box can be pulled from there
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const room = roomUnder(e.target as HTMLElement, e.target === e.currentTarget);
          if (!room) return;
          // before letting go, so Shift or Cmd keeps what was picked
          if (room === "outside" && look === "cut") sweepClips(e);
          letGoInTimeline(frame.id);
        }}
        // a right click on the empty room under the tracks makes a text or a solid: in Edit on a new track on top (#526)
        onContextMenu={(e) => {
          if (roomUnder(e.target as HTMLElement, e.target === e.currentTarget) !== "outside") return;
          if (look !== "cut") return rightClick(e, newMenu(frame.id));
          const t = Math.max(0, dropTime(e.clientX));
          rightClick(e, newMenu(frame.id, { start: t, end: t + NEW_SECONDS }));
        }}
        // video and sound dropped from the computer land at the moment under the pointer
        onDragOver={(e) => {
          const types = Array.from(e.dataTransfer.types);
          if (!types.includes("Files") && !types.includes(CLIP_DRAG) && !types.includes(LAYER_DRAG)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          const place = landing({ ...dropPlace(e), push: e.metaKey || e.ctrlKey });
          setSnap(place.at);
          if ((types.includes(CLIP_DRAG) || types.includes(LAYER_DRAG)) && look === "cut") setGhost((g) => (g && g.ri === place.ri && g.above === place.above && g.at === place.at && g.push === place.push && g.free === place.free ? g : place));
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) (setSnap(null), setGhost(null));
        }}
        onDrop={(e) => {
          // a clip, sound or picture dragged from Clips, Layers or the computer lands at the moment under the pointer
          const fromLayers = e.dataTransfer.getData(LAYER_DRAG);
          const fromClips = fromLayers ? "" : e.dataTransfer.getData(CLIP_DRAG);
          const hasFiles = !fromLayers && !fromClips && (Array.from(e.dataTransfer.files).some((f) => mediaKind(f.name)) || droppedPaths(e.dataTransfer).some((p) => mediaKind(p)));
          if (!fromLayers && !fromClips && !hasFiles) return;
          e.preventDefault();
          e.stopPropagation();
          setSnap(null);
          setGhost(null);
          const place = dropPlace(e);
          seek(place.at);
          const where = dropWhere(place, e.metaKey || e.ctrlKey);
          if (fromLayers) {
            const ids: string[] = JSON.parse(fromLayers);
            if (!placeLayerPictures(frame.id, ids, place.at, where).length) setNote("Only pictures can be dropped here from Layers.");
            return;
          }
          if (fromClips) {
            void placeFromClips(frame.id, JSON.parse(fromClips), place.at, where).then((problems) => problems.length && setNote(problems.join(" ")));
            return;
          }
          const pathsPromise = droppedFilesPaths(e.dataTransfer, mediaKind);
          void (async () => {
            try {
              const paths = await pathsPromise;
              const problems = await dropFilesOnTimeline(frame.id, paths, place.at, where);
              if (problems.length) setNote(problems.join(" "));
            } catch (err) {
              setNote(String(err instanceof Error ? err.message : err));
            }
          })();
        }}
      >
        <div className="time-inner">
        <div className="time-row ruler">
          <span className="time-name">
            {look === "cut" && <TrackSize />}
            <i className="names-grip" onPointerDown={pullNames} title="Pull to make the names wider or narrower" />
          </span>
          <div className="time-lane" onPointerDown={scrub} style={{ width: laneWidth }}>
            {marks.map((t) => (
              <i key={t} style={{ left: t * pps }}>
                {timeText(t).replace(/\.0$/, "")}
              </i>
            ))}
            {frame.workArea && (
              <div
                className="time-work"
                data-name="work-area"
                style={{ left: frame.workArea.start * pps, width: Math.max(2, (frame.workArea.end - frame.workArea.start) * pps) }}
                title="The work area: playing starts and stops here. B and N set its ends at the playhead. Right-click to clear it."
                onPointerDown={(e) => dragWork(e, "bar")}
                onContextMenu={(e) => rightClick(e, workAreaMenu(frame.id))}
              >
                <em className="work-l" onPointerDown={(e) => dragWork(e, "start")} />
                <em className="work-r" onPointerDown={(e) => dragWork(e, "end")} />
              </div>
            )}
            {(frame.markers ?? [])
              .filter((m) => m.end !== undefined)
              .map((m) => (
                <i key={`range-${m.id}`} className="time-marker-range" data-name="marker-range" style={{ left: m.t * pps, width: (m.end! - m.t) * pps, "--marker": m.color } as React.CSSProperties} />
              ))}
            {(frame.markers ?? []).map((m) => (
              <b
                key={m.id}
                className={`time-marker${markerPick === m.id ? " picked" : ""}`}
                data-name="marker"
                style={{ left: m.t * pps, "--marker": m.color } as React.CSSProperties}
                title={`${m.name || "Marker"}, ${m.end !== undefined ? `${timeText(m.t)} to ${timeText(m.end)}` : timeText(m.t)}. Drag to move it. Pull its edge to make it longer or shorter. Double-click to rename, right-click for more`}
                onPointerDown={(e) => dragMarker(e, m)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setMarkerEdit(m.id);
                }}
                onContextMenu={(e) => rightClick(e, markerMenu(frame.id, m.id, () => setMarkerEdit(m.id)))}
              >
                {m.end !== undefined && <em className="time-marker-grip start" data-name="marker-start" title="Pull to change where it starts" onPointerDown={(e) => dragMarkerStart(e, m)} />}
                {markerEdit === m.id ? (
                  <input
                    className="time-marker-name"
                    autoFocus
                    defaultValue={m.name}
                    placeholder="Name"
                    onFocus={(e) => e.currentTarget.select()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onBlur={(e) => {
                      setMarkerEdit(null);
                      if (e.currentTarget.value !== m.name) dispatch("update_marker", { id: frame.id, markerId: m.id, name: e.currentTarget.value.trim() });
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") setMarkerEdit(null);
                    }}
                  />
                ) : (
                  m.name && <span>{m.name}</span>
                )}
                <em
                  className="time-marker-grip end"
                  data-name="marker-end"
                  style={m.end !== undefined ? ({ left: (m.end - m.t) * pps } as React.CSSProperties) : undefined}
                  title={m.end !== undefined ? `Ends at ${timeText(m.end)}. Pull to change` : "Pull to make it last longer"}
                  onPointerDown={(e) => dragMarkerEnd(e, m)}
                />
              </b>
            ))}
            {/* a comment made at a moment is a marker too, with its number for a head */}
            {liveComments
              .filter(({ c }) => c.scene === frame.id && typeof c.t === "number")
              .map(({ c, n }) => (
                <b
                  key={c.id}
                  className={`time-comment ${c.by === "ai" ? "ai" : ""}`}
                  data-name="comment-marker"
                  style={{ left: c.t! * pps }}
                  title={`${timeText(c.t!)} · ${c.text}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    pause();
                    seek(c.t!);
                    showComment(c.id);
                  }}
                >
                  {n}
                </b>
              ))}
          </div>
        </div>
        {(() => {
          const drawRow = (row: DisplayRow, ri: number) => {
          const part = row.saved?.sound ? "sound" : "picture";
          const rowH = look === "cut" ? (row.height ?? heightOf(row.saved)) : undefined;
          return (
            <Fragment key={row.key}>
              <div
                data-row={ri}
                data-kind={look === "cut" ? part : undefined}
                data-track-key={row.track ? row.key : undefined}
                className={`time-row ${rowH !== undefined && rowH < TRACK_THIN ? "row-compact" : ""} ${(row.target ?? row.items.some((el) => selection.includes(el.id))) ? "on" : ""} ${allHidden(row) ? "is-hidden" : ""} ${look === "layers" && soloDims(row.items) ? "solo-dim" : ""} ${trackPicked(row) ? "picked" : ""} ${rowDrop === ri ? "drop-above" : ""} ${rowDrop === displayRows.length && ri === displayRows.length - 1 ? "drop-below" : ""}`}
                style={rowH !== undefined ? { height: rowH } : undefined}
              >
              <span
                className="time-name"
                onPointerDown={(e) => look === "layers" && renaming !== row.key && pullRow(e, row.items[0])}
                onClick={(e) => {
                  if (pulled.current) return void (pulled.current = false);
                  // the second click of a double click is the one that renames, so it picks nothing
                  if (renaming === row.key || (row.track && e.detail > 1)) return;
                  row.onClick?.(e);
                }}
                onDoubleClick={() => (look === "layers" || row.track) && setRenaming(row.key)}
                onContextMenu={(e) => {
                  if (!row.track || !frame) return;
                  rightClick(e, trackMenu(frame.id, row.track.index, row.items.length, () => setRenaming(row.key)));
                }}
                title={look === "layers" ? `${row.name}. Double-click to rename, drag up or down to reorder` : row.track ? `${row.name}. Click to paste onto it, double-click to rename, right click for more` : row.name}
              >
                <button
                  className={`time-eye ${allHidden(row) ? "off" : ""}`}
                  data-name={`eye-${row.name}`}
                  disabled={!row.track && !row.items.length}
                  title={!row.track && !row.items.length ? "Nothing on it yet" : allHidden(row) ? "Show" : row.track ? "Hide this track, with everything on it now and later" : "Hide, so it is not drawn or exported"}
                  onClick={(e) => {
                    e.stopPropagation();
                    const show = allHidden(row);
                    if (row.track) dispatch("set_track_switch", { id: frame.id, track: row.track, hidden: !show });
                    else dispatch("set_props", { ids: row.items.map((el) => el.id), props: { hidden: !show }, label: show ? "Show" : "Hide" });
                  }}
                >
                  <Icon name={allHidden(row) ? "eye-off" : "eye"} size={12} />
                </button>
                {(row.track || heardOn(row).length > 0) && (
                  <button
                    className={`time-eye time-sound ${quiet(row) || trackOff(row) ? "off" : ""}`}
                    aria-disabled={trackOff(row)}
                    data-name={`sound-${row.name}`}
                    title={trackOff(row) ? "Track is off in Edit" : quiet(row) ? "Turn its sound on" : row.track ? "Turn this track's sound off, for everything on it now and later, in playing and in export" : "Turn its sound off, in playing and in the video you export"}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (trackOff(row)) return;
                      if (row.track) dispatch("set_track_switch", { id: frame.id, track: row.track, silent: !quiet(row) });
                      else switchSound(heardOn(row));
                    }}
                  >
                    <Icon name={quiet(row) || trackOff(row) ? "sound-off" : "sound"} size={12} />
                  </button>
                )}
                {rowH !== undefined && rowH >= TRACK_THIN && row.track && heardOn(row).length > 0 && (
                  <input
                    type="range"
                    className="track-volume"
                    data-name={`track-volume-${row.name}`}
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(toLevel(row.saved?.volume ?? 1) * 100)}
                    title={`Track volume: ${levelText(row.saved?.volume ?? 1)}. Drag to make everything on this track louder or quieter`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      dispatch("set_track_switch", { id: frame.id, track: row.track!, volume: 1 });
                    }}
                    onChange={(e) => dragPreview("set_track_switch", { id: frame.id, track: row.track!, volume: fromLevel(parseFloat(e.currentTarget.value) / 100) })}
                    onPointerUp={(e) => {
                      dragCancel();
                      dispatch("set_track_switch", { id: frame.id, track: row.track!, volume: fromLevel(parseFloat(e.currentTarget.value) / 100) });
                    }}
                    onKeyUp={(e) => {
                      dragCancel();
                      dispatch("set_track_switch", { id: frame.id, track: row.track!, volume: fromLevel(parseFloat(e.currentTarget.value) / 100) });
                    }}
                  />
                )}
                {!(row.track || heardOn(row).length > 0) && (
                  <button className="time-eye time-sound" disabled title="Nothing here has sound">
                    <Icon name="sound-off" size={12} />
                  </button>
                )}
                {look === "layers" && row.items.length > 0 && (
                  <button
                    className={`time-eye time-solo ${row.items.every((el) => solo.has(el.id)) ? "on" : ""}`}
                    data-name={`solo-${row.name}`}
                    title={row.items.every((el) => solo.has(el.id)) ? "Stop seeing it by itself" : "Solo: see only this, and any other soloed layer, while you animate. The exported video keeps every layer"}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSolo(row.items.map((el) => el.id));
                    }}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                      <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
                      {row.items.every((el) => solo.has(el.id)) && <circle cx="6" cy="6" r="2.2" fill="currentColor" />}
                    </svg>
                  </button>
                )}
                {look === "layers" && (
                  <span className="time-fold-room">
                    {row.items.length === 1 && (
                      <button
                        className={`time-fold ${opened(row.items[0]) ? "open" : ""}`}
                        data-name={`keys-${row.name}`}
                        title={opened(row.items[0]) ? "Hide its keyframes" : "Show its keyframes"}
                        onClick={(e) => {
                          e.stopPropagation();
                          const el = row.items[0];
                          setFolds((f) => ({ ...f, [el.id]: !opened(el) }));
                        }}
                      >
                        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                          <path d="M2.5 1.5 5.5 4 2.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    )}
                  </span>
                )}
                {renaming === row.key ? (
                  <input
                    className="rename time-rename"
                    autoFocus
                    defaultValue={row.name}
                    onFocus={(e) => e.currentTarget.select()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => {
                      const name = e.currentTarget.value.trim();
                      setRenaming(null);
                      if (!name || name === row.name) return;
                      if (row.track) dispatch("rename_track", { id: frame.id, track: row.track, name });
                      else dispatch("set_props", { ids: [row.items[0].id], props: { name }, label: "Rename" });
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <span className="time-name-text">
                    {row.name}
                    {trackPicked(row) && <small className="track-paste">Paste lands here</small>}
                  </span>
                )}
                <i className="names-grip" onPointerDown={pullNames} title="Pull to make the names wider or narrower" />
              </span>
              <div
                className="time-lane"
                style={{ width: laneWidth }}
                onPointerDown={(e) => (look === "layers" ? sweep(e) : sweepClips(e, row))}
                onContextMenu={(e) => {
                  // only the lane's own empty room: a clip or a bar has its own menu
                  if (e.target !== e.currentTarget) return;
                  if (look !== "cut") return rightClick(e, newMenu(frame.id));
                  const t = (e.clientX - e.currentTarget.getBoundingClientRect().left) / pps;
                  const g = gapAt(row, t);
                  if (!g) return rightClick(e, newMenu(frame.id, { start: t, end: t + NEW_SECONDS, track: row.track }));
                  setGap(g);
                  select([]);
                  // made in a gap, it fills the gap
                  rightClick(e, [...gapMenu(closeGapNow), "line", ...newMenu(frame.id, { start: g.start, end: g.end, track: row.track })]);
                }}
              >
                {gap && row.saved?.id === gap.track && (
                  <div className="time-gap" data-name="picked-gap" style={{ left: gap.start * pps, width: (gap.end - gap.start) * pps }} />
                )}
                {(() => {
                  const g = ghostOn(ri);
                  const push = g && g.push ? { at: g.at, by: g.push } : undefined;
                  return (
                    <>
                      {moveSeams.length > 0 && <CutLinks seams={moveSeams} rowOf={rowOf} ri={ri} scene={frame} pps={pps} layer="under" />}
                      {row.items.map((el) => renderBar(el, rowH, push))}
                      {look === "cut" && !push && <CutSeams doc={doc} frame={frame} items={row.items} pps={pps} />}
                      {moveSeams.length > 0 && <CutLinks seams={moveSeams} rowOf={rowOf} ri={ri} scene={frame} pps={pps} layer="over" />}
                      {push &&
                        row.items
                          .map((el) => spanOf(el, frame))
                          .filter((sp) => sp.start < g!.at - 0.001 && sp.end > g!.at + 0.001)
                          .map((sp, i) => <div key={`tail-${i}`} className="time-ghost tail" style={{ left: (g!.at + g!.push) * pps, width: (sp.end - g!.at) * pps }} />)}
                      {g && (
                        <div className={`time-ghost ${g.above ? "above" : ""}`} style={{ left: g.at * pps, width: g.total * pps }}>
                          <span>{g.free ? "lands here" : g.above ? "above" : g.pushing ? "push" : `${MAC ? "⌘" : "Ctrl"} to push`}</span>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
              {row.saved && rowH !== undefined && (
                <div
                  className={`time-row-grip ${part}`}
                  data-name={`resize-track-${part}`}
                  title="Pull to make this track taller or shorter. Double-click to put it back"
                  onPointerDown={(e) => dragTrackHeight(e, row.saved!, rowH)}
                  onDoubleClick={() => resetTrackHeight(row.saved!)}
                />
              )}
            </div>
            {look === "layers" && row.items.filter(opened).map((el) => renderKindRows(el))}
          </Fragment>
          );
          };
          if (look === "layers") return displayRows.map(drawRow);
          // Edit: pictures on top and sound under them, each going up and down by itself (#399)
          const rows = (sound: boolean) => displayRows.map((row, ri) => (!!row.saved?.sound === sound ? drawRow(row, ri) : null));
          // until the line between them is pulled, each has the room its tracks need; short of room, neither is squeezed under near half
          const room = (sound: boolean) => `min(${displayRows.filter((r) => !!r.saved?.sound === sound).reduce((sum, r) => sum + (r.height ?? heightOf(r.saved)), 0)}px, 42%)`;
          const newTrack = (sound: boolean) => () => {
            dispatch("add_track", { id: frame.id, sound });
            pickTrack({ frameId: frame.id, index: sound ? displayRows.length : 0 });
            select([frame.id]);
          };
          return (
            <>
              <TimePart name="picture" style={soundH === undefined ? { minHeight: room(false) } : { flex: "1 1 0", minHeight: 24 }}>
                {rows(false)}
              </TimePart>
              <div className="time-row time-split" data-name="sound-split" title="Pull up to see more audio, down to see more video. Double-click to put it back" onPointerDown={dragSplit} onDoubleClick={() => setLayout({ soundH: undefined })}>
                <span className="time-name" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                  <button className="pill track-add" data-name="new-track" title="A new video track on top of the others, picked, so what you paste goes on it" onClick={newTrack(false)}>
                    + Video
                  </button>
                  <button className="pill track-add" data-name="new-sound-track" title="A new audio track under the others, picked, so what you paste goes on it" onClick={newTrack(true)}>
                    + Audio
                  </button>
                </span>
                <i className="split-grip" />
              </div>
              <TimePart name="sound" style={soundH === undefined ? { minHeight: room(true) } : { flex: `0 1 ${soundH}px`, minHeight: 24 }}>
                {rows(true)}
              </TimePart>
            </>
          );
        })()}
        {/* in Motion, a names cell that fills the room under the last row, so the playhead never shows through the names when the lanes slide under them */}
        {look === "layers" && (
          <div className="time-row time-fill">
            <span className="time-name" />
          </div>
        )}
        {frame.workArea && (
          <>
            <div className="time-work-dim" style={{ left: NAMES, width: frame.workArea.start * pps }} />
            <div className="time-work-dim" style={{ left: NAMES + frame.workArea.end * pps, width: Math.max(0, (length - frame.workArea.end) * pps) }} />
          </>
        )}
        {hushing &&
          silences.map((r) => (
            <Fragment key={r.start}>
              <div className={`time-silence${keptPause(r) ? " kept" : ""}`} style={{ left: NAMES + r.start * pps, width: Math.max(1, (r.end - r.start) * pps) }} />
              {/* a tab in the ruler: click it to keep this pause, or to cut it again (#348) */}
              <button
                type="button"
                className={`time-silence-tab${keptPause(r) ? " kept" : ""}`}
                data-name="pause-tab"
                aria-label={keptPause(r) ? "Kept pause: cut it" : "Pause: keep it"}
                title={keptPause(r) ? "This pause stays. Click to cut it" : "Click to keep this pause"}
                style={{ left: NAMES + r.start * pps, width: Math.max(6, (r.end - r.start) * pps) }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setKeptPauses((k) => (keptPause(r) ? k.filter((s) => Math.abs(s - r.start) >= 0.01) : [...k, r.start]))}
              />
            </Fragment>
          ))}
        {liveComments
          .filter(({ c }) => c.scene === frame.id && typeof c.t === "number")
          .map(({ c }) => (
            <div key={c.id} className={`time-marker-line comment ${c.by === "ai" ? "ai" : ""}`} style={{ left: NAMES + c.t! * pps }} />
          ))}
        {(frame.markers ?? [])
          .filter((m) => m.end !== undefined)
          .map((m) => (
            <div key={`band-${m.id}`} className="time-marker-band" style={{ left: NAMES + m.t * pps, width: (m.end! - m.t) * pps, "--marker": m.color } as React.CSSProperties} />
          ))}
        {(frame.markers ?? []).map((m) => (
          <div key={m.id} className="time-marker-line" style={{ left: NAMES + m.t * pps, "--marker": m.color } as React.CSSProperties} />
        ))}
        {/* one playhead line from the handle to the bottom, on a whole pixel, so it never looks broken (#389) */}
        <div className="time-head-clip" style={{ clipPath: HEAD_WINDOW }}>
          <div className="time-head" style={{ left: headX(NAMES, clock.t, pps) }} />
        </div>
        {snap !== null && <div className="time-snap" style={{ left: NAMES + snap * pps }} />}
        </div>
      </div>
      </div>
      {/* the actions, under the timeline: only the ones that fit what is picked */}
      <div className="time-actions" data-name="time-actions">
        {pickedHere.length ? (
          <>
            <ActButton icon="cut-here" label="Split" hint="S" name="act-split" onClick={() => cutNow("split")} />
            <ActButton icon="trash" label="Delete" hint="Delete. D also closes the gap" name="act-delete" onClick={() => dispatch("delete_elements", { ids: pickedHere.map((el) => el.id) })} />
            {pickedPlays.length > 0 && <SpeedCard els={pickedPlays} />}
            {pickedSounds.length > 0 && <VolumeCard els={pickedSounds} scene={frame} />}
          </>
        ) : (
          <>
            <ActButton icon="plus" label="Add" name="add-media" hint="Bring in video, music or a voice, at the playhead" onClick={() => void bring()} />
            <ActButton icon="marker" label="Marker" hint="M" name="add-marker" onClick={() => dispatch("add_marker", { id: frame.id, t: clock.t })} />
            {/* a picked gap shows its one action, for those who never right-click (the creator, 26 Dec) */}
            {gap && <ActButton icon="cut-close" label="Close gap" hint="D" name="act-close-gap" onClick={closeGapNow} />}
          </>
        )}
        {look === "cut" && (
          <div className="time-act-anchor" data-card="act-silences">
            <ActButton icon="silence" label="Cut silences" name="cut-silences" on={hushing} hint={pickedHeard.length ? "Find the pauses in the picked clips and cut them away" : "Find the pauses in the whole video and cut them away"} onClick={() => {
                setCaptioning(false);
                setHushing(!hushing);
              }} />
            {hushing && (
              <ActPop className="hush-pop" name="silence-settings" card="act-silences">
                <label>
                  Quieter than
                  <input type="range" min={5} max={120} value={hush.quiet} onChange={(e) => setHush({ ...hush, quiet: Number(e.target.value) })} />
                </label>
                <label>
                  Pauses longer than
                  <select value={hush.shortest} onChange={(e) => setHush({ ...hush, shortest: Number(e.target.value) })}>
                    {[0.3, 0.5, 0.75, 1, 1.5, 2].map((n) => (
                      <option key={n} value={n}>
                        {n} s
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Keep around words
                  <select value={hush.keep} onChange={(e) => setHush({ ...hush, keep: Number(e.target.value) })}>
                    {[0, 0.05, 0.1, 0.2, 0.3].map((n) => (
                      <option key={n} value={n}>
                        {n} s
                      </option>
                    ))}
                  </select>
                </label>
                <div className="time-quiet">
                  {!hushPeaks
                    ? "Listening…"
                    : !silences.length
                      ? "No pauses found. Try a higher quiet level."
                      : `${toCut.length < silences.length ? `${toCut.length} of ${silences.length}` : silences.length} ${silences.length === 1 ? "pause" : "pauses"}, ${Math.round(toCut.reduce((t, r) => t + r.end - r.start, 0) * 10) / 10} s, marked on the timeline. Click a pause's tab to keep it.${hushIds ? " Only the picked clips are listened to." : ""}`}
                </div>
                <button
                  className="pill primary"
                  data-name="cut-silences-go"
                  disabled={!toCut.length}
                  onClick={() => {
                    dispatch("cut_ranges", { sceneId: frame.id, ranges: toCut });
                    setKeptPauses([]);
                    setHushing(false);
                  }}
                >
                  Cut them
                </button>
              </ActPop>
            )}
          </div>
        )}
        {frame && heard.length > 0 && (
          <div className="time-act-anchor" data-card="act-transcribe">
            <ActButton
              icon="plugin-voice"
              label={listening ? "Listening…" : "Transcribe"}
              name="act-transcribe"
              busy={listening}
              hint={pickedHeard.length ? "Turn the speech in the picked clips into words" : "Turn the speech in the whole video into words"}
              on={!!askWords}
              onClick={() => {
                setCaptioning(false);
                setAskWords(askWords ? null : "open");
              }}
            />
            {askWords && (
              <TranscribeBox
                els={pickedHeard.length ? heard.filter((el) => pickedHeard.includes(el.id)) : heard}
                scene={frame}
                picked={pickedHeard.length > 0}
                onClose={() => setAskWords(null)}
                onError={setNote}
              />
            )}
          </div>
        )}
        {look === "cut" && frame && (
          <div className="time-act-anchor" data-card="act-captions">
            <ActButton
              icon="captions"
              label="Auto captions"
              name="auto-captions"
              busy={makingCaptions}
              on={captioning}
              hint={pickedHeard.length ? "Make captions from what is said in the picked clips" : "Make captions from what is said in the whole video"}
              onClick={() => {
                setHushing(false);
                setAskWords(null);
                setCaptioning(!captioning);
              }}
            />
            {captioning && (
              <AutoCaptionsBox
                scene={frame}
                clips={pickedHeard.length ? heard.filter((el) => pickedHeard.includes(el.id)) : heard}
                picked={pickedHeard.length > 0}
                onClose={() => setCaptioning(false)}
                onError={setNote}
              />
            )}
          </div>
        )}
      </div>
      <CutMenu doc={doc} />
    </section>
  );
}
