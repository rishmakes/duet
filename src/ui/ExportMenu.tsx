import { useEffect, useState } from "react";
import { useDismiss } from "./useDismiss";
import Icon from "./Icons";
import { exportTargets, pickedTargets, videoTarget } from "../project/exporter";
import { KIND_NAMES, countFiles, designFileName, queueDesign, screensFrom, standardEnding, takesSize } from "../project/designExport";
import type { DesignFile, DesignKind } from "../project/designExport";
import { pictureOf } from "../project/project";
import FpsPick from "./FpsPick";
import { ratioOf } from "./homeLogic";
import { currentDoc, useStore } from "../state/store";
import type { Doc } from "../document/types";
import { svgLeavesOut } from "../document/svg";
import { useLayout } from "./layout";
import { JobBar, useJobs } from "./ExportPage";
import LiquidBar from "./LiquidBar";
import { exportingJob, putFirst } from "../ai/jobs";
import type { Job } from "../ai/jobs";
import { SIZES, exportSize, queueVideo, sceneFrom } from "../video/scene";
import type { ExportChoice } from "../video/scene";
import { lastChoice, lastDesign, rememberDesign, rememberExport } from "../video/exportPrefs";
import { chooseFolder, folderName } from "./exportFolder";
import { openExport } from "./pages";

/** The top-bar Export: makes a file the way the last one was made. The queue lives on the Export page. While that page is open it takes you back to your work instead. */
export default function ExportMenu({ pageOpen, onBack }: { pageOpen: boolean; onBack: () => void }) {
  const [open, setOpen] = useState(false);
  useDismiss(open, () => setOpen(false), ".zoomwrap.exportwrap");
  const [note, setNote] = useState("");
  const mode = useLayout((d) => d.mode);
  const jobs = useJobs();
  const busy = jobs.filter((j) => j.state === "running" || j.state === "waiting").length;
  // a video when what is picked is a scene or in one (any view), or the open scene in Video mode when nothing is picked
  const sceneId = useStore((s) => videoTarget(currentDoc(s), s.selection, mode === "motion" ? s.clock.scene : null));
  // something to make: a scene, or a screen or a picked thing
  const anything = useStore((s) => exportTargets(currentDoc(s), s.selection).length > 0);
  const canMake = !!sceneId || anything;
  // nothing picked: nothing to export, whatever view or scene is open (#494)
  const picked = useStore((s) => pickedTargets(currentDoc(s), s.selection).length > 0);
  const close = () => setOpen(false);
  const toggle = () => {
    setNote("");
    // nothing to make but files in the queue: the queue itself is what there is to see
    if (!canMake) return openExport("queue");
    setOpen(!open);
  };

  if (pageOpen)
    return (
      <div className="zoomwrap exportwrap">
        <button className="pill" data-name="export-back" onClick={onBack} title="Close the Export page (Esc)">
          <Icon name="back" size={14} />
          Back
        </button>
      </div>
    );
  return (
    <div className="zoomwrap exportwrap">
      <button className="pill primary" data-name="export-menu" disabled={!canMake && !jobs.length} title={!canMake && !jobs.length ? (mode === "motion" ? "Open a scene to export it" : "Draw a frame to export it") : undefined} onClick={toggle}>
        Export
      </button>
      {open && canMake && (
        <div className="zmenu export" data-name="export-dropdown">
          {sceneId ? (
            <VideoPart sceneId={sceneId} setNote={setNote} close={close} busy={busy} />
          ) : picked ? (
            <DesignPart photo={mode === "photo"} setNote={setNote} close={close} busy={busy} />
          ) : (
            <div className="x-nothing" data-name="export-nothing">
              <span>Nothing is picked. Pick a scene, a clip or a frame to export it.</span>
              <button className="x-queue" data-name="export-open-queue" onClick={() => (close(), openExport("queue"))}>
                Queue{busy > 0 ? ` (${busy})` : ""}
              </button>
            </div>
          )}
          {note && <div className="hint2">{note}</div>}
        </div>
      )}
    </div>
  );
}

/** A small picture of what is made, drawn again when the design changes. */
function Thumb({ doc, id, more, film }: { doc: Doc; id?: string; more: number; film?: boolean }) {
  const [png, setPng] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (id) void pictureOf(doc, id, 96).then((p) => live && setPng(p));
    else setPng(null);
    return () => {
      live = false;
    };
  }, [doc, id]);
  return (
    <span className={`x-thumb${film ? " film" : ""}`}>
      {png && <img src={`data:image/png;base64,${png}`} alt="" />}
      {more > 0 && <span className="x-plus">+{more}</span>}
    </span>
  );
}

/** A size, and its shape when it has a simple one: "1080 × 1920 · 9:16". */
function sizeText(el: { width: number; height: number }) {
  const w = Math.round(el.width);
  const h = Math.round(el.height);
  const shape = ratioOf(w, h);
  return shape ? `${w} × ${h} · ${shape}` : `${w} × ${h}`;
}

/** The top of the menu: a picture of what is made, its name and size, and the queue on the Export page with how many files are being made. */
function Head({ doc, id, more = 0, name, size, busy, close, film }: { doc: Doc; id?: string; more?: number; film?: boolean; name: string; size?: string; busy: number; close: () => void }) {
  return (
    <div className="x-head">
      <Thumb doc={doc} id={id} more={more} film={film} />
      <span className="x-name">
        <b>{name}</b>
        {size && <span className="x-dim">{size}</span>}
      </span>
      <button className="x-queue" data-name="export-open-queue" title="Every file being made, on the Export page" onClick={() => (close(), openExport("queue"))}>
        <Icon name="queue" size={13} />
        Queue
        {busy > 0 && <span className="x-count">{busy}</span>}
      </button>
    </div>
  );
}

/** One line of the menu: what it is on the left, the choice on the right. */
const Line = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <span className="x-line">
    <span className="x-key">{label}</span>
    <span className="x-val">{children}</span>
  </span>
);

/** A row of choices side by side, the chosen one lit. */
function Seg<T extends string | number>({ name, value, items, onPick, disabled }: { name: string; value: T; items: { value: T; label: string; off?: string }[]; onPick: (v: T) => void; disabled?: boolean }) {
  return (
    <span className="kind-quiet x-seg">
      {items.map((it) => (
        <button key={String(it.value)} className={it.value === value ? "on" : ""} data-name={`${name}-${it.value}`} disabled={disabled || !!it.off} title={it.off} onClick={() => onPick(it.value)}>
          {it.label}
        </button>
      ))}
    </span>
  );
}

/** The way to every setting, on the Export page. */
const MoreSettings = ({ onMore }: { onMore: () => void }) => (
  <button className="x-link x-more" data-name="export-more" title="Every setting, on the Export page" onClick={onMore}>
    <Icon name="tune" size={13} />
    More settings
  </button>
);

/** Where the files go, and the way to change it. Duet remembers it for this project. */
function SavesTo({ dir, onPick, disabled }: { dir?: string; onPick: (dir: string) => void; disabled?: boolean }) {
  return (
    <Line label="Saves to">
      <span className="x-folder" title={dir ?? folderName()}>
        {folderName(dir)}
      </span>
      <button className="x-link" data-name="export-folder" disabled={disabled} onClick={async () => {
        const picked = await chooseFolder("Where this project's files go", dir);
        if (picked) onPick(picked);
      }}>
        Change folder
      </button>
    </Line>
  );
}

/**
 * The foot of the menu. Nothing being made: Export now. This one being made: its liquid bar, Export now
 * disabled with "Exporting this now", and Add to queue still working. Another one being made: a short bar
 * for that one, and Add to queue, which makes this one right after it.
 */
function Foot({ from, locked, disabled, title, onGo }: { from: string; locked?: Job; disabled?: boolean; title?: string; onGo: () => void }) {
  const project = useStore((s) => s.project.name);
  const jobs = useJobs();
  const [, tick] = useState(0);
  const running = jobs.find((j) => j.state === "running");
  // a finished one shows Done for a moment, then the button comes back
  const done = !disabled && !running ? [...jobs].reverse().find((j) => j.from === from && j.project === project && j.state === "done" && !!j.ended && Date.now() - j.ended < 2500) : undefined;
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => tick((n) => n + 1), 2600);
    return () => clearTimeout(t);
  }, [done]);
  if (locked)
    return (
      // its liquid bar takes the place of Export now; Add to queue beside it makes another one right after
      <span className="x-busy">
        <JobBar job={locked} name="export-progress" />
        <button className="x-add" data-name="export-add-queue" title="Add to queue makes this one again right after." onClick={onGo}>
          Add to queue
        </button>
      </span>
    );
  if (done) return <JobBar job={done} name="export-progress" done={1} word="Done" />;
  if (running)
    return (
      <>
        <span className="x-busy">
          <LiquidBar done={running.done} name="export-other">
            <b className="liquid-name">{running.what}</b>
            <b className="liquid-pct">{Math.round(running.done * 100)}%</b>
          </LiquidBar>
          <button className="x-add" data-name="export-add-queue" disabled={disabled} title={title} onClick={onGo}>
            Add to queue
          </button>
        </span>
        <span className="x-ahead">Add to queue makes this one right after.</span>
      </>
    );
  return (
    <button className="x-go" data-name="export-now" disabled={disabled} title={title} onClick={onGo}>
      Export now
    </button>
  );
}

/** Video: the open scene, the way the last one was made: its resolution, frame rate, part, format and folder. */
function VideoPart({ sceneId, setNote, close, busy }: { sceneId: string; setNote: (s: string) => void; close: () => void; busy: number }) {
  const doc = useStore((s) => currentDoc(s));
  const projectFile = useStore((s) => s.project.file);
  const projectName = useStore((s) => s.project.name);
  const jobs = useJobs();
  const [last, setLast] = useState(() => lastChoice(projectFile, doc.elements[sceneId]));
  const scene = doc.elements[sceneId];
  if (!scene?.duration) return <div className="hint2">Open a scene first.</div>;
  const locked = exportingJob([scene.id], jobs, projectName);
  const change = (c: Partial<ExportChoice>) => {
    const next = { ...last, ...c };
    setLast(next);
    rememberExport(projectFile, next);
  };
  const long = Math.max(scene.width, scene.height);
  // a size as big as the scene or bigger is the scene's own: a video is never blown up
  const longSide = last.longSide >= long ? 0 : last.longSide;
  const [w, h] = exportSize(scene, longSide);
  const whole = last.whole || !scene.workArea;
  return (
    <>
      <Head doc={doc} id={scene.id} film name={scene.name} size={sizeText(scene)} busy={busy} close={close} />
      <Line label="Resolution">
        <Seg
          name="export-size"
          value={longSide}
          disabled={!!locked}
          items={SIZES.map((z) => ({ value: z.longSide, label: z.longSide ? z.name : "Scene", off: z.longSide >= long ? "Bigger than the scene" : undefined }))}
          onPick={(v) => change({ longSide: v })}
        />
        <span className="x-dim x-under">
          {w} × {h}
        </span>
      </Line>
      <Line label="Frame rate">
        <FpsPick fps={last.fps} disabled={!!locked} onChange={(fps) => change({ fps })} />
      </Line>
      <Line label="Part">
        <Seg
          name="export-part"
          value={whole ? "whole" : "area"}
          disabled={!!locked}
          items={[
            { value: "whole", label: "Whole scene" },
            { value: "area", label: "Work area", off: scene.workArea ? undefined : "Mark a work area on the timeline first" },
          ]}
          onPick={(v) => change({ whole: v === "whole" })}
        />
      </Line>
      <Line label="Format">
        <span>
          {last.master ? "ProRes MOV" : "MP4"}, {last.mute ? "no sound" : "with sound"}
        </span>
        <MoreSettings onMore={() => (close(), openExport("export", scene.id))} />
      </Line>
      <SavesTo dir={last.dir} disabled={!!locked} onPick={(dir) => change({ dir })} />
      <Foot
        from={sceneFrom(scene.id)}
        locked={locked}
        onGo={() => {
          const job = queueVideo(scene.id, last, { project: projectName }, doc);
          setNote("n" in job ? "" : job.error);
          if ("n" in job) putFirst([job.n]);
        }}
      />
    </>
  );
}

/** Design and Photo: what is picked, or the whole board when nothing is, as one file type picked here, with its resolution, what it makes and the folder. */
function DesignPart({ photo, setNote, close, busy }: { photo: boolean; setNote: (s: string) => void; close: () => void; busy: number }) {
  const selection = useStore((s) => s.selection);
  const doc = useStore((s) => currentDoc(s));
  const projectFile = useStore((s) => s.project.file);
  const projectName = useStore((s) => s.project.name);
  const jobs = useJobs();
  // starts as the first file type made last time; the rest stay remembered for the Export panel
  const [file, setFile] = useState<DesignFile>(() => lastDesign(photo)[0]);
  const [dir, setDir] = useState(() => lastChoice(projectFile).dir);
  const picked = pickedTargets(doc, selection).length > 0;
  const ids = exportTargets(doc, selection);
  const locked = exportingJob(picked ? ids : [], jobs, projectName);
  const first = doc.elements[ids[0]];
  const change = (c: Partial<DesignFile>) => {
    const next = { ...file, ...c };
    setFile(file.ending === standardEnding(file) ? { ...next, ending: standardEnding(next) } : next);
  };
  const files = countFiles(doc, ids, [file]);
  const sized = takesSize(file.kind);
  const kinds: DesignKind[] = photo ? ["png", "jpg", "psd"] : ["png", "jpg", "svg", "pdf"];
  // the size each file comes out at, when every one is the same
  const sameSize = ids.every((i) => doc.elements[i].width === first.width && doc.elements[i].height === first.height);
  const k = sized ? file.scale : 1;
  const makes =
    file.kind === "pdf"
      ? `1 PDF · ${ids.length} ${ids.length === 1 ? "page" : "pages"}`
      : `${files} ${file.kind === "psd" ? "Photoshop file" : KIND_NAMES[file.kind]}${files === 1 ? "" : "s"}${sameSize && file.kind !== "svg" ? ` · ${Math.round(first.width * k)} × ${Math.round(first.height * k)}` : ""}`;
  return (
    <>
      <Head
        doc={doc}
        id={first.id}
        more={ids.length - 1}
        name={picked || ids.length === 1 ? first.name : "Whole board"}
        size={picked || ids.length === 1 ? sizeText(first) : `${ids.length} screens · nothing picked`}
        busy={busy}
        close={close}
      />
      <Line label="File type">
        <Seg name="export-kind" value={file.kind} disabled={!!locked} items={kinds.map((kd) => ({ value: kd, label: KIND_NAMES[kd] }))} onPick={(kd) => change({ kind: kd })} />
      </Line>
      <Line label="Resolution">
        <Seg
          name="export-scale"
          value={sized ? file.scale : 0}
          disabled={!!locked}
          items={[1, 2, 3, 4].map((n) => ({ value: n, label: `${n}x`, off: sized ? undefined : `${KIND_NAMES[file.kind]} files have no pixel size` }))}
          onPick={(n) => change({ scale: n })}
        />
      </Line>
      <Line label="Makes">
        <b>{makes}</b>
        <MoreSettings onMore={() => (close(), openExport("export"))} />
      </Line>
      {file.kind === "svg" && svgLeavesOut(doc, ids) && <div className="hint2">{svgLeavesOut(doc, ids)}</div>}
      <SavesTo dir={dir} disabled={!!locked} onPick={setDir} />
      <Foot
        from={screensFrom(ids)}
        locked={locked}
        disabled={!picked}
        title={!picked ? "Pick a frame to export" : `Make ${designFileName(file)} files`}
        onGo={() => {
          const job = queueDesign(ids, file, { project: projectName }, dir, doc);
          if (!("n" in job)) return setNote(job.error);
          putFirst([job.n]);
          rememberDesign(projectFile, [file, ...lastDesign(photo).slice(1)], dir);
          setNote("");
        }}
      />
    </>
  );
}
