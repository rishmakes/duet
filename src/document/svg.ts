import { paintedUrl } from "../project/assets";
import { layoutText, lineStep, lineWidth } from "../canvas/text";
import { isLooseCopy } from "./components";
import { anchorOf, boundsOf, descendants, isPlaced, maskOf, pivotOf, placementOf, scaleOf, turnOf } from "./geometry";
import { pathData, toAbs } from "./path";
import { outlineLength, trimDash } from "./trim";
import { copyCount, copyPlaces } from "./repeat";
import { gradientPlace, gradientStops } from "./types";
import type { Doc, El, Gradient } from "./types";

/** Trim Paths (#527) as an SVG dash, the same one the canvas draws. */
function trimmed(el: El): string {
  const cut = trimDash(el, outlineLength(el));
  return cut ? ` stroke-dasharray="${cut.dash.map((v) => Math.round(v * 1000) / 1000).join(" ")}" stroke-dashoffset="${Math.round(cut.offset * 1000) / 1000}"` : "";
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif";

const esc = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (n: number) => String(Math.round(n * 1000) / 1000);

/** A gradient as SVG: in a line or round, with all its colours, placed on the page like the canvas draws it (#15). */
function svgGradient(id: string, g: Gradient, x: number, y: number, w: number, h: number): string {
  const p = gradientPlace(g, x, y, w, h);
  const stops = gradientStops(g).map((s) => `<stop offset="${num(s.at)}" stop-color="${esc(s.color)}"/>`).join("");
  return p.radial
    ? `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(p.cx)}" cy="${num(p.cy)}" r="${num(p.r)}">${stops}</radialGradient>`
    : `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(p.x1)}" y1="${num(p.y1)}" x2="${num(p.x2)}" y2="${num(p.y2)}">${stops}</linearGradient>`;
}

/** A colour like #00000040 (colour plus transparency) as SVG wants it. */
function colour(c: string): { color: string; opacity: number } {
  if (/^#[0-9a-f]{8}$/i.test(c)) return { color: c.slice(0, 7), opacity: parseInt(c.slice(7), 16) / 255 };
  return { color: c, opacity: 1 };
}

/** A colour as an SVG attribute, with its see-through part written separately so older vector tools keep it. */
function paint(kind: "fill" | "stroke", c: string | null | undefined): string {
  // an outline with no fill, as an AI may draw one: nothing painted inside
  if (!c) return `${kind}="none"`;
  const { color, opacity } = colour(c);
  return `${kind}="${esc(color)}"${opacity < 1 ? ` ${kind}-opacity="${num(opacity)}"` : ""}`;
}

/** Turn one element, with everything inside it, into a standalone SVG picture. */
/** What an SVG file of these screens cannot hold, said plainly before it is made: glass blur is left out (#14). */
export function svgLeavesOut(doc: Doc, ids: string[]): string | null {
  const glass = ids.some((id) => [id, ...descendants(doc, id)].some((d) => (doc.elements[d]?.blurBehind ?? 0) > 0));
  return glass ? "SVG files leave out the glass blur: the shape keeps its see-through fill. PNG keeps it." : null;
}

export function toSvg(doc: Doc, id: string): string {
  const root = doc.elements[id];
  if (!root) throw new Error("Nothing to export.");
  const defs: string[] = [];
  let n = 0;

  // a turned thing is drawn upright, then placed: turned around its anchor point
  const placedAt = (el: El, x: number, y: number) => {
    if (!isPlaced(el)) return "";
    const sc = scaleOf(el);
    if (sc.x !== 1 || sc.y !== 1) {
      const m = placementOf(el, x, y);
      return ` transform="matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(num).join(" ")})"`;
    }
    const p = pivotOf({ x, y, width: el.width, height: el.height }, anchorOf(el));
    return ` transform="rotate(${num(turnOf(el))} ${num(p.x)} ${num(p.y)})"`;
  };
  const draw = (el: El, dx: number, dy: number): string => {
    if (el.hidden) return "";
    const body = shape(el, dx, dy);
    const once = !isPlaced(el) || !body ? body : `<g${placedAt(el, dx + el.x, dy + el.y)}>${body}</g>`;
    if (!once || copyCount(el) < 2) return once;
    // Copies (#528), placed the way the canvas places them
    return copyPlaces(el, dx + el.x, dy + el.y)
      .map((c) => `<g transform="matrix(${[c.m.a, c.m.b, c.m.c, c.m.d, c.m.e, c.m.f].map(num).join(" ")})"${c.alpha < 1 ? ` opacity="${num(c.alpha)}"` : ""}>${once}</g>`)
      .join("");
  };

  const shape = (el: El, dx: number, dy: number): string => {
    const x = dx + el.x;
    const y = dy + el.y;
    const op = (el.opacity < 1 ? ` opacity="${num(el.opacity)}"` : "") + (el.blend && el.blend !== "normal" ? ` style="mix-blend-mode:${el.blend === "add" ? "plus-lighter" : el.blend}"` : "");

    if (el.type === "text") {
      const { lines } = layoutText(el);
      const step = lineStep(el);
      const spans = lines
        .map((l, i) => {
          const w = lineWidth(l, el);
          const dx = el.textAlign === "center" ? (el.width - w) / 2 : el.textAlign === "right" ? el.width - w : 0;
          return `<tspan x="${num(x + dx)}" y="${num(y + i * step)}">${esc(l)}</tspan>`;
        })
        .join("");
      const family = el.fontFamily.trim() ? `"${el.fontFamily.replace(/"/g, "")}", ${FONT}` : FONT;
      const spacing = el.letterSpacing ? ` letter-spacing="${num(el.letterSpacing)}"` : "";
      return `<text font-family="${esc(family)}" font-weight="${el.fontWeight || 400}" font-size="${num(el.fontSize)}" ${paint("fill", el.fill)}${spacing} dominant-baseline="text-before-edge"${op}>${spans}</text>`;
    }

    if (el.type === "image") {
      const url = paintedUrl(el);
      const r0 = Math.max(0, Math.min(el.radius, el.width / 2, el.height / 2));
      const cid = `c${n++}`;
      defs.push(`<clipPath id="${cid}"><rect x="${num(x)}" y="${num(y)}" width="${num(el.width)}" height="${num(el.height)}"${r0 ? ` rx="${num(r0)}"` : ""}/></clipPath>`);
      if (!url) return "";
      return `<g${op}><image href="${esc(url)}" x="${num(x)}" y="${num(y)}" width="${num(el.width)}" height="${num(el.height)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${cid})"/></g>`;
    }

    const mask = maskOf(doc, el);
    if (el.type === "group" || mask || isLooseCopy(doc, el)) {
      const kids = el.childIds
        .map((c) => doc.elements[c])
        .filter((c) => c && c !== mask)
        .map((c) => draw(c, x, y))
        .join("");
      if (!mask) return `<g${op}>${kids}</g>`;
      // a mask: everything else in the group is cut to the outline of its shape
      const mx = x + mask.x;
      const my = y + mask.y;
      const turn = placedAt(mask, mx, my);
      const mr = Math.max(0, Math.min(mask.radius, mask.width / 2, mask.height / 2));
      const outline =
        mask.type === "ellipse"
          ? `<ellipse cx="${num(mx + mask.width / 2)}" cy="${num(my + mask.height / 2)}" rx="${num(mask.width / 2)}" ry="${num(mask.height / 2)}"${turn}/>`
          : mask.type === "path"
            ? `<path d="${pathData(toAbs(mask, mx, my), true)}"${turn}/>`
            : `<rect x="${num(mx)}" y="${num(my)}" width="${num(mask.width)}" height="${num(mask.height)}"${mr ? ` rx="${num(mr)}"` : ""}${turn}/>`;
      const cid = `c${n++}`;
      defs.push(`<clipPath id="${cid}">${outline}</clipPath>`);
      return `<g${op} clip-path="url(#${cid})">${kids}</g>`;
    }

    if (el.type === "path") {
      const nodes = toAbs(el, x, y);
      if (nodes.length < 2) return "";
      const stroke = el.stroke && el.strokeWidth > 0 ? ` ${paint("stroke", el.stroke)} stroke-width="${num(el.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"${trimmed(el)}` : "";
      let pfill = el.closed ? paint("fill", el.fill) : `fill="none"`;
      if (el.closed && el.gradient) {
        const gid = `g${n++}`;
        defs.push(svgGradient(gid, el.gradient, x, y, el.width, el.height));
        pfill = `fill="url(#${gid})"`;
      }
      let pfilter = "";
      if (el.shadow) {
        const c = colour(el.shadow.color);
        const fid = `s${n++}`;
        defs.push(
          `<filter id="${fid}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${num(el.shadow.x)}" dy="${num(el.shadow.y)}" stdDeviation="${num(el.shadow.blur / 2)}" flood-color="${esc(c.color)}" flood-opacity="${num(c.opacity)}"/></filter>`,
        );
        pfilter = ` filter="url(#${fid})"`;
      }
      const holes = el.closed ? (el.holes ?? []) : [];
      const d = pathData(nodes, el.closed) + holes.map((h) => pathData(toAbs({ ...el, nodes: h }, x, y), true)).join("");
      return `<path d="${d}" ${pfill}${holes.length ? ' fill-rule="evenodd"' : ""}${stroke}${pfilter}${op}/>`;
    }

    let fill = paint("fill", el.fill);
    if (el.gradient) {
      const gid = `g${n++}`;
      defs.push(svgGradient(gid, el.gradient, x, y, el.width, el.height));
      fill = `fill="url(#${gid})"`;
    }
    let filter = "";
    if (el.shadow) {
      const c = colour(el.shadow.color);
      const fid = `s${n++}`;
      defs.push(
        `<filter id="${fid}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${num(el.shadow.x)}" dy="${num(el.shadow.y)}" stdDeviation="${num(el.shadow.blur / 2)}" flood-color="${esc(c.color)}" flood-opacity="${num(c.opacity)}"/></filter>`,
      );
      filter = ` filter="url(#${fid})"`;
    }
    const stroke = el.stroke && el.strokeWidth > 0 ? ` ${paint("stroke", el.stroke)} stroke-width="${num(el.strokeWidth)}"${trimmed(el)}` : "";
    const r = Math.max(0, Math.min(el.radius, el.width / 2, el.height / 2));
    const own =
      el.type === "ellipse"
        ? `<ellipse cx="${num(x + el.width / 2)}" cy="${num(y + el.height / 2)}" rx="${num(el.width / 2)}" ry="${num(el.height / 2)}" ${fill}${stroke}${filter}/>`
        : `<rect x="${num(x)}" y="${num(y)}" width="${num(el.width)}" height="${num(el.height)}"${r ? ` rx="${num(r)}"` : ""} ${fill}${stroke}${filter}/>`;

    if (!el.childIds.length) return op ? `<g${op}>${own}</g>` : own;

    const cid = `c${n++}`;
    defs.push(
      el.type === "ellipse"
        ? `<clipPath id="${cid}"><ellipse cx="${num(x + el.width / 2)}" cy="${num(y + el.height / 2)}" rx="${num(el.width / 2)}" ry="${num(el.height / 2)}"/></clipPath>`
        : `<clipPath id="${cid}"><rect x="${num(x)}" y="${num(y)}" width="${num(el.width)}" height="${num(el.height)}"${r ? ` rx="${num(r)}"` : ""}/></clipPath>`,
    );
    const kids = el.childIds
      .map((c) => doc.elements[c])
      .filter(Boolean)
      .map((c) => draw(c, x, y))
      .join("");
    return `<g${op}>${own}<g clip-path="url(#${cid})">${kids}</g></g>`;
  };

  // draw the element at the top-left corner of the picture, with room for all of it when it is turned
  const box = boundsOf(root, { x: 0, y: 0, width: root.width, height: root.height });
  const body = draw({ ...root, x: 0 - box.x, y: 0 - box.y }, 0, 0);
  const w = num(box.width);
  const h = num(box.height);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs.length ? `<defs>${defs.join("")}</defs>` : ""}${body}</svg>\n`;
}
