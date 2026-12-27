import { hasActiveEffects } from "../document/effects";
import type { Effect } from "../document/effects";
import type { El } from "../document/types";
import { logError } from "../errorLog";
import { getPicture } from "../project/assets";

/**
 * Live effects on pictures and video clips.
 *
 * Runs WebGL2 shaders after colour grading. A still picture is cached so it is
 * drawn once and not on every repaint; video clip frames run live per frame.
 * Blur, sharpen, glow and pixelate sizes are in design pixels.
 */

const PREVIEW_SIDE = 2048;

function fit(w: number, h: number): [number, number] {
  const k = Math.min(1, PREVIEW_SIDE / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

const VERTEX = `#version 300 es
in vec2 at;
out vec2 uv;
void main() {
  uv = at * 0.5 + 0.5;
  gl_Position = vec4(at, 0.0, 1.0);
}`;

const FRAG_COPY = `#version 300 es
precision highp float;
uniform sampler2D src;
in vec2 uv;
out vec4 color;
void main() {
  color = texture(src, uv);
}`;

const FRAG_BLUR = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 direction;
uniform float radius;
in vec2 uv;
out vec4 color;
void main() {
  if (radius <= 0.001) {
    color = texture(src, uv);
    return;
  }
  float sigma = max(0.5, radius * 0.4);
  vec4 sum = vec4(0.0);
  float totalWeight = 0.0;
  for (int i = -12; i <= 12; i++) {
    float fi = float(i);
    float offset = fi * (radius / 12.0);
    float weight = exp(-(offset * offset) / (2.0 * sigma * sigma));
    vec2 sampleUv = uv + direction * offset;
    sum += texture(src, clamp(sampleUv, 0.0, 1.0)) * weight;
    totalWeight += weight;
  }
  color = sum / totalWeight;
}`;

const FRAG_SHARPEN = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 texelSize;
uniform float amount;
uniform float radius;
in vec2 uv;
out vec4 color;
void main() {
  vec4 c = texture(src, uv);
  if (amount <= 0.0 || radius <= 0.001) {
    color = c;
    return;
  }
  vec2 off = texelSize * radius;
  vec4 blur = (
    texture(src, clamp(uv + vec2(-off.x, 0.0), 0.0, 1.0)) +
    texture(src, clamp(uv + vec2(off.x, 0.0), 0.0, 1.0)) +
    texture(src, clamp(uv + vec2(0.0, -off.y), 0.0, 1.0)) +
    texture(src, clamp(uv + vec2(0.0, off.y), 0.0, 1.0)) +
    0.707 * (
      texture(src, clamp(uv + vec2(-off.x, -off.y) * 0.707, 0.0, 1.0)) +
      texture(src, clamp(uv + vec2(off.x, -off.y) * 0.707, 0.0, 1.0)) +
      texture(src, clamp(uv + vec2(-off.x, off.y) * 0.707, 0.0, 1.0)) +
      texture(src, clamp(uv + vec2(off.x, off.y) * 0.707, 0.0, 1.0))
    )
  ) / 6.828;
  vec3 detail = c.rgb - blur.rgb;
  float strength = (amount / 100.0) * 2.5;
  vec3 sharp = clamp(c.rgb + detail * strength, 0.0, 1.0);
  color = vec4(sharp, c.a);
}`;

const FRAG_GRAIN = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 resolution;
uniform float amount;
uniform float size;
in vec2 uv;
out vec4 color;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 px = texture(src, uv);
  if (amount <= 0.0) {
    color = px;
    return;
  }
  float s = max(1.0, floor(size));
  vec2 coord = floor(gl_FragCoord.xy / s);
  float noise = hash(coord) - 0.5;
  float lum = dot(px.rgb, vec3(0.2126, 0.7152, 0.0722));
  float midtone = 1.0 - 2.0 * abs(lum - 0.5);
  float response = mix(0.4, 1.0, clamp(midtone, 0.0, 1.0));
  float str = (amount / 100.0) * 0.35 * response;
  vec3 o = clamp(px.rgb + vec3(noise * str), 0.0, 1.0);
  color = vec4(o, px.a);
}`;

const FRAG_GLOW_EXTRACT = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 direction;
uniform float radius;
in vec2 uv;
out vec4 color;
void main() {
  if (radius <= 0.001) {
    vec4 px = texture(src, uv);
    float lum = dot(px.rgb, vec3(0.2126, 0.7152, 0.0722));
    float bloomWeight = smoothstep(0.45, 0.85, lum);
    color = vec4(px.rgb * bloomWeight, px.a);
    return;
  }
  float sigma = max(0.5, radius * 0.4);
  vec4 sum = vec4(0.0);
  float totalWeight = 0.0;
  for (int i = -12; i <= 12; i++) {
    float fi = float(i);
    float offset = fi * (radius / 12.0);
    float weight = exp(-(offset * offset) / (2.0 * sigma * sigma));
    vec2 sampleUv = uv + direction * offset;
    vec4 s = texture(src, clamp(sampleUv, 0.0, 1.0));
    float lum = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722));
    float bloomWeight = smoothstep(0.45, 0.85, lum);
    sum += vec4(s.rgb * bloomWeight, s.a) * weight;
    totalWeight += weight;
  }
  color = sum / totalWeight;
}`;

const FRAG_GLOW_COMPOSITE = `#version 300 es
precision highp float;
uniform sampler2D orig;
uniform sampler2D bloom;
uniform vec2 direction;
uniform float radius;
uniform float amount;
in vec2 uv;
out vec4 color;
void main() {
  vec4 basePx = texture(orig, uv);
  if (amount <= 0.0) {
    color = basePx;
    return;
  }
  vec4 bloomSum = vec4(0.0);
  float totalWeight = 0.0;
  if (radius <= 0.001) {
    bloomSum = texture(bloom, uv);
    totalWeight = 1.0;
  } else {
    float sigma = max(0.5, radius * 0.4);
    for (int i = -12; i <= 12; i++) {
      float fi = float(i);
      float offset = fi * (radius / 12.0);
      float weight = exp(-(offset * offset) / (2.0 * sigma * sigma));
      vec2 sampleUv = uv + direction * offset;
      bloomSum += texture(bloom, clamp(sampleUv, 0.0, 1.0)) * weight;
      totalWeight += weight;
    }
  }
  vec4 bloomFinal = bloomSum / totalWeight;
  float strength = (amount / 100.0) * 1.5;
  vec3 res = clamp(basePx.rgb + bloomFinal.rgb * strength, 0.0, 1.0);
  color = vec4(res, basePx.a);
}`;

const FRAG_PIXELATE = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform vec2 resolution;
uniform float pixelSize;
in vec2 uv;
out vec4 color;
void main() {
  if (pixelSize <= 1.001) {
    color = texture(src, uv);
    return;
  }
  vec2 coord = gl_FragCoord.xy;
  vec2 blockCenter = (floor(coord / pixelSize) + 0.5) * pixelSize;
  vec2 blockUv = blockCenter / resolution;
  color = texture(src, clamp(blockUv, 0.0, 1.0));
}`;

const FRAG_MASK_MIX = `#version 300 es
precision highp float;
uniform sampler2D effected;
uniform sampler2D original;
uniform sampler2D mask;
uniform bool invert;
in vec2 uv;
out vec4 color;
void main() {
  vec4 eff = texture(effected, uv);
  vec4 orig = texture(original, uv);
  float m = texture(mask, uv).r;
  if (invert) m = 1.0 - m;
  color = mix(orig, eff, m);
}`;

/**
 * Two pictures mixed as light (a film dissolve): each is turned from screen values into amounts of light, the
 * amounts are mixed by their shares (`wa`, `wb`) and turned back. Where a picture is see-through it counts less.
 */
const FRAG_LIGHT_MIX = `#version 300 es
precision highp float;
uniform sampler2D a;
uniform sampler2D b;
uniform float wa;
uniform float wb;
in vec2 uv;
out vec4 color;
vec3 toLight(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec4 pa = texture(a, uv);
  vec4 pb = texture(b, uv);
  float ka = pa.a * wa;
  float kb = pb.a * wb;
  float alpha = ka + kb;
  vec3 light = alpha > 0.0 ? (toLight(pa.rgb) * ka + toLight(pb.rgb) * kb) / alpha : vec3(0.0);
  color = vec4(clamp(toScreen(light), 0.0, 1.0), min(alpha, 1.0));
}`;

// A quick camera move: the picture `scale` times as big around its middle, bent like a fisheye by `warp`, pulled wider by `stretch`, rippled by `wave`, melted by `melt`, broken up by `glitch`, under static by `snow`, turned `turn` degrees clockwise and
// slid by `shift` (shares of the picture, right and down), smeared during one picture back along the way it
// moved: the zoom down to `scale * (1 - blur)` (outward when blur is below 0), the turn back by `spin` degrees,
// the slide back by `smear`. The edges are mirrored past
// the picture, so a move never shows black, or see-through with `clear` where another clip shows there
const FRAG_CAMERA = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform float scale;
uniform float blur;
uniform vec2 shift;
uniform vec2 smear;
uniform float turn;
uniform float spin;
uniform float aspect;
uniform float warp;
uniform vec2 stretch;
uniform vec2 wave;
uniform vec2 waveShape;
uniform float melt;
uniform float glitch;
uniform float snow;
uniform float seed;
uniform bool clear;
uniform vec2 reveal;
uniform int by;
uniform bool flip;
uniform vec2 toward;
uniform float pieces;
in vec2 uv;
out vec4 color;
vec2 mirrored(vec2 p) { vec2 m = mod(p, 2.0); return mix(m, 2.0 - m, step(1.0, m)); }
float hash(float n) { return fract(sin(n * 12.9898 + seed * 78.233) * 43758.5453); }
// a smooth wobble from 0 to 1 along a line, the same every time
float lumpy(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(fract(sin(i * 91.7) * 4375.85), fract(sin((i + 1.0) * 91.7) * 4375.85), f); }
void main() {
  vec4 sum = vec4(0.0);
  // water ripples, each waveShape.x of the picture long, the same size both ways on a wide or a tall picture,
  // swaying sideways, or up and down when waveShape.y is 1. Each way sways by where it is along the other way,
  // so the picture slides past itself and never folds over
  float rip = 6.2832 / waveShape.x;
  vec2 across = vec2(sin(uv.y * rip + wave.y), 0.6 * sin(uv.x * aspect * rip + wave.y * 1.3));
  vec2 upright = vec2(0.6 * sin(uv.y * rip + wave.y * 1.3), sin(uv.x * aspect * rip + wave.y));
  vec2 p = uv + wave.x * (waveShape.y > 0.5 ? upright : across);
  // drips: each part of the picture runs down by its own amount, so it melts unevenly, and wobbles a little sideways
  if (melt > 0.0) {
    float drip = 0.35 + 0.65 * lumpy(uv.x * 9.0) * lumpy(uv.x * 23.0 + 5.0);
    p.y += melt * drip;
    p.x += melt * 0.03 * sin(uv.y * 9.0 + drip * 6.0);
  }
  // a bad signal: some of the slices (24, usually) across the picture jump sideways, more of them the stronger it is, and red
  // and blue are pulled apart; split is how far, as a share of the width
  float split = 0.0;
  if (glitch > 0.0) {
    float row = floor(uv.y * pieces);
    if (hash(row) < glitch * 0.6) p.x += (hash(row + 50.0) - 0.5) * 0.25 * glitch;
    split = 0.02 * glitch;
  }
  // an old television's lines each jitter a little sideways
  if (snow > 0.0) p.x += (hash(floor(uv.y * 270.0)) - 0.5) * 0.012 * snow;
  const int TAPS = 32;
  for (int i = 0; i < TAPS; i++) {
    float k = float(i) / float(TAPS - 1);
    float s = scale * (1.0 - blur * k);
    // the picture is drawn upside down here, so down is minus
    vec2 o = (shift - smear * k) * vec2(1.0, -1.0);
    // turned in pixels, not in shares, so a wide picture keeps its shape; up is plus here, so clockwise is plus too
    float a = radians(turn - spin * k);
    vec2 q = (p - 0.5 - o) * vec2(aspect, 1.0);
    q /= stretch;
    // a fisheye reaches further out the further from the middle, counted so a corner is 1
    q *= 1.0 + warp * dot(q, q) / (0.25 * (aspect * aspect + 1.0));
    q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
    vec2 at = 0.5 + q / vec2(aspect, 1.0) / s;
    bool out_ = any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)));
    vec4 c = clear && out_ ? vec4(0.0) : texture(src, mirrored(at));
    if (split > 0.0) {
      c.r = texture(src, mirrored(at + vec2(split, 0.0))).r;
      c.b = texture(src, mirrored(at - vec2(split, 0.0))).b;
    }
    // added up by its light, so a streak into see-through fades out without going dark
    sum += vec4(c.rgb * c.a, c.a);
  }
  color = sum.a > 0.0 ? vec4(sum.rgb / sum.a, sum.a / float(TAPS)) : vec4(0.0);
  // and its snow and dark scanlines over the picture, the snow different at every seed
  if (snow > 0.0) {
    float grain = fract(sin(dot(floor(uv * vec2(aspect, 1.0) * 400.0), vec2(12.9898, 78.233)) + seed * 3.1) * 43758.5453);
    color.rgb = mix(color.rgb, vec3(grain), 0.45 * snow);
    color.rgb *= 1.0 - 0.35 * snow * step(0.5, fract(uv.y * 270.0));
  }
  // a luma fade shows only what is brighter than reveal.x, fading over reveal.y (no fade when reveal.y is 0);
  // a gradient wipe counts across the picture instead, 1 at the edge it leaves from, toward "toward" (right and
  // down, so down is minus here, where up is plus); split panels count along each panel the same way, upright
  // panels the left first, flat ones the top first; flip counts the other way round
  vec2 tw = toward * vec2(1.0, -1.0);
  float along = 0.5 - dot(uv - 0.5, tw);
  float panel = min(floor((abs(tw.y) > 0.5 ? uv.x : 1.0 - uv.y) * pieces), pieces - 1.0);
  // a circle counts from 1 in the middle to 0 at the corners, round on a wide or a tall picture
  float round_ = 1.0 - length((uv - 0.5) * vec2(aspect, 1.0)) / (0.5 * sqrt(aspect * aspect + 1.0));
  float v = by == 1 ? along : by == 2 ? along * 0.65 + (1.0 - panel / (pieces - 1.0)) * 0.35 : by == 3 ? round_ : dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  if (flip) v = 1.0 - v;
  if (reveal.y > 0.0) color.a *= smoothstep(reveal.x - reveal.y, reveal.x + reveal.y, v);
}`

let gl: WebGL2RenderingContext | null | undefined;
let sheet: HTMLCanvasElement;
let quadBuffer: WebGLBuffer;

let progCopy: WebGLProgram;
let progBlur: WebGLProgram;
let progSharpen: WebGLProgram;
let progGrain: WebGLProgram;
let progGlowExtract: WebGLProgram;
let progGlowComposite: WebGLProgram;
let progPixelate: WebGLProgram;
let progMaskMix: WebGLProgram;
let progLightMix: WebGLProgram;
let progCamera: WebGLProgram;

let texA: WebGLTexture;
let texB: WebGLTexture;
let texOrig: WebGLTexture;
let texMask: WebGLTexture;
let fboA: WebGLFramebuffer;
let fboB: WebGLFramebuffer;
let allocatedW = 0;
let allocatedH = 0;
let lastMaskSrc: string | null = null;
let lastMaskImg: CanvasImageSource | null = null;

function compileShader(g: WebGL2RenderingContext, kind: number, text: string) {
  const s = g.createShader(kind)!;
  g.shaderSource(s, text);
  g.compileShader(s);
  if (!g.getShaderParameter(s, g.COMPILE_STATUS))
    throw new Error(g.getShaderInfoLog(s) ?? "shader");
  return s;
}

function createProgram(
  g: WebGL2RenderingContext,
  fragText: string,
): WebGLProgram {
  const p = g.createProgram()!;
  g.attachShader(p, compileShader(g, g.VERTEX_SHADER, VERTEX));
  g.attachShader(p, compileShader(g, g.FRAGMENT_SHADER, fragText));
  g.linkProgram(p);
  if (!g.getProgramParameter(p, g.LINK_STATUS))
    throw new Error(g.getProgramInfoLog(p) ?? "link");
  return p;
}

function initContext(): WebGL2RenderingContext | null {
  if (gl !== undefined) return gl;
  try {
    sheet = document.createElement("canvas");
    const g = sheet.getContext("webgl2", {
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: false,
    });
    if (!g) return (gl = null);

    quadBuffer = g.createBuffer()!;
    g.bindBuffer(g.ARRAY_BUFFER, quadBuffer);
    g.bufferData(
      g.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      g.STATIC_DRAW,
    );

    progCopy = createProgram(g, FRAG_COPY);
    progBlur = createProgram(g, FRAG_BLUR);
    progSharpen = createProgram(g, FRAG_SHARPEN);
    progGrain = createProgram(g, FRAG_GRAIN);
    progGlowExtract = createProgram(g, FRAG_GLOW_EXTRACT);
    progGlowComposite = createProgram(g, FRAG_GLOW_COMPOSITE);
    progPixelate = createProgram(g, FRAG_PIXELATE);
    progMaskMix = createProgram(g, FRAG_MASK_MIX);
    progLightMix = createProgram(g, FRAG_LIGHT_MIX);
    progCamera = createProgram(g, FRAG_CAMERA);

    texA = g.createTexture()!;
    texB = g.createTexture()!;
    texOrig = g.createTexture()!;
    texMask = g.createTexture()!;
    fboA = g.createFramebuffer()!;
    fboB = g.createFramebuffer()!;

    for (const t of [texA, texB, texOrig, texMask]) {
      g.bindTexture(g.TEXTURE_2D, t);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    }

    return (gl = g);
  } catch (e) {
    logError("effects webgl context", e);
    return (gl = null);
  }
}

function ensureBuffers(g: WebGL2RenderingContext, w: number, h: number) {
  if (sheet.width !== w || sheet.height !== h) {
    sheet.width = w;
    sheet.height = h;
  }
  if (allocatedW !== w || allocatedH !== h) {
    allocatedW = w;
    allocatedH = h;
    for (const [t, fbo] of [
      [texA, fboA],
      [texB, fboB],
    ] as const) {
      g.bindTexture(g.TEXTURE_2D, t);
      g.texImage2D(
        g.TEXTURE_2D,
        0,
        g.RGBA,
        w,
        h,
        0,
        g.RGBA,
        g.UNSIGNED_BYTE,
        null,
      );
      g.bindFramebuffer(g.FRAMEBUFFER, fbo);
      g.framebufferTexture2D(
        g.FRAMEBUFFER,
        g.COLOR_ATTACHMENT0,
        g.TEXTURE_2D,
        t,
        0,
      );
    }
    g.bindTexture(g.TEXTURE_2D, texOrig);
    g.texImage2D(
      g.TEXTURE_2D,
      0,
      g.RGBA,
      w,
      h,
      0,
      g.RGBA,
      g.UNSIGNED_BYTE,
      null,
    );
  }
}

function setupQuad(g: WebGL2RenderingContext, prog: WebGLProgram) {
  g.useProgram(prog);
  g.bindBuffer(g.ARRAY_BUFFER, quadBuffer);
  const at = g.getAttribLocation(prog, "at");
  if (at >= 0) {
    g.enableVertexAttribArray(at);
    g.vertexAttribPointer(at, 2, g.FLOAT, false, 0, 0);
  }
}

const stills = new Map<string, HTMLCanvasElement>();

export function clearEffectsCache() {
  stills.clear();
  lastMaskSrc = null;
  lastMaskImg = null;
}

function picDimensions(
  pic: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
): [number, number] {
  if (
    typeof HTMLVideoElement !== "undefined" &&
    pic instanceof HTMLVideoElement
  )
    return [pic.videoWidth, pic.videoHeight];
  if (
    typeof HTMLCanvasElement !== "undefined" &&
    pic instanceof HTMLCanvasElement
  )
    return [pic.width, pic.height];
  if ("videoWidth" in pic)
    return [
      (pic as HTMLVideoElement).videoWidth || 0,
      (pic as HTMLVideoElement).videoHeight || 0,
    ];
  if ("naturalWidth" in pic)
    return [
      (pic as HTMLImageElement).naturalWidth || 0,
      (pic as HTMLImageElement).naturalHeight || 0,
    ];
  if ("width" in pic)
    return [
      (pic as HTMLCanvasElement).width || 0,
      (pic as HTMLCanvasElement).height || 0,
    ];
  return [0, 0];
}

/** A picture blurred by this many of its own pixels, with the same blur as the Blur effect: what glass shows through it (#14). */
export function blurredCopy(pic: HTMLCanvasElement, px: number): CanvasImageSource {
  const box = { width: pic.width, height: pic.height } as El;
  return applyEffects(pic, [{ id: "blur-behind", kind: "blur", on: true, values: { amount: px } } as Effect], box, null);
}

/**
 * Runs active effects on the input picture with WebGL2 and returns the modified CanvasImageSource.
 */
export function applyEffects(
  pic: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  effects: Effect[] | undefined | null,
  el: El,
  still: string | null,
): CanvasImageSource {
  if (!hasActiveEffects(effects)) return pic;

  const [nw, nh] = picDimensions(pic);
  if (!nw || !nh) return pic;

  const key = still
    ? `${still}|${Math.round(el.width)}x${Math.round(el.height)}|${JSON.stringify(effects)}|${JSON.stringify(el.grade)}|${el.effectMask ?? ""}|${el.effectMaskInvert ? 1 : 0}`
    : "";
  if (key && stills.has(key)) return stills.get(key)!;

  const g = initContext();
  if (!g) return pic;

  const [w, h] = fit(nw, nh);

  try {
    ensureBuffers(g, w, h);
    g.viewport(0, 0, w, h);

    // Upload initial picture into texA
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, texA);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, pic);

    const maskImg = el.effectMask ? getPicture(el.effectMask) : null;
    if (maskImg) {
      g.bindTexture(g.TEXTURE_2D, texOrig);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, pic);
    }
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);

    // Track ping-pong textures and framebuffers
    let readTex = texA;
    let writeTex = texB;
    let writeFbo = fboB;

    const swap = () => {
      const prevRead = readTex;
      readTex = writeTex;
      writeTex = prevRead;
      writeFbo = readTex === texA ? fboB : fboA;
    };

    // scale: design pixel size to texture pixel size
    const scale = Math.max(el.width / w, el.height / h) || 1;
    const toTexPx = (designPx: number) => Math.max(0, designPx / scale);

    const active = (effects ?? []).filter((e) => e.on);

    for (const eff of active) {
      if (eff.kind === "blur") {
        const amount = eff.values.amount ?? 20;
        if (amount > 0) {
          // 25 taps leave gaps on a big blur, so a big one is several smaller ones in a row (they add up as the square root)
          const passes = Math.min(
            16,
            Math.max(1, Math.ceil((toTexPx(amount) / 24) ** 2)),
          );
          const rTex = toTexPx(amount) / Math.sqrt(passes);
          for (let p = 0; p < passes; p++) {
            // Pass 1: horizontal blur
            g.bindFramebuffer(g.FRAMEBUFFER, writeFbo);
            setupQuad(g, progBlur);
            g.activeTexture(g.TEXTURE0);
            g.bindTexture(g.TEXTURE_2D, readTex);
            g.uniform1i(g.getUniformLocation(progBlur, "src"), 0);
            g.uniform2f(g.getUniformLocation(progBlur, "direction"), 1 / w, 0);
            g.uniform1f(g.getUniformLocation(progBlur, "radius"), rTex);
            g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
            swap();

            // Pass 2: vertical blur
            g.bindFramebuffer(g.FRAMEBUFFER, writeFbo);
            setupQuad(g, progBlur);
            g.activeTexture(g.TEXTURE0);
            g.bindTexture(g.TEXTURE_2D, readTex);
            g.uniform1i(g.getUniformLocation(progBlur, "src"), 0);
            g.uniform2f(g.getUniformLocation(progBlur, "direction"), 0, 1 / h);
            g.uniform1f(g.getUniformLocation(progBlur, "radius"), rTex);
            g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
            swap();
          }
        }
      } else if (eff.kind === "sharpen") {
        const amount = eff.values.amount ?? 50;
        const radius = eff.values.radius ?? 1;
        if (amount > 0) {
          const rTex = toTexPx(radius);
          g.bindFramebuffer(g.FRAMEBUFFER, writeFbo);
          setupQuad(g, progSharpen);
          g.activeTexture(g.TEXTURE0);
          g.bindTexture(g.TEXTURE_2D, readTex);
          g.uniform1i(g.getUniformLocation(progSharpen, "src"), 0);
          g.uniform2f(
            g.getUniformLocation(progSharpen, "texelSize"),
            1 / w,
            1 / h,
          );
          g.uniform1f(g.getUniformLocation(progSharpen, "amount"), amount);
          g.uniform1f(g.getUniformLocation(progSharpen, "radius"), rTex);
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
          swap();
        }
      } else if (eff.kind === "grain") {
        const amount = eff.values.amount ?? 25;
        const size = eff.values.size ?? 1;
        if (amount > 0) {
          g.bindFramebuffer(g.FRAMEBUFFER, writeFbo);
          setupQuad(g, progGrain);
          g.activeTexture(g.TEXTURE0);
          g.bindTexture(g.TEXTURE_2D, readTex);
          g.uniform1i(g.getUniformLocation(progGrain, "src"), 0);
          g.uniform2f(g.getUniformLocation(progGrain, "resolution"), w, h);
          g.uniform1f(g.getUniformLocation(progGrain, "amount"), amount);
          g.uniform1f(g.getUniformLocation(progGrain, "size"), size);
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
          swap();
        }
      } else if (eff.kind === "glow") {
        const amount = eff.values.amount ?? 50;
        const radius = eff.values.radius ?? 20;
        if (amount > 0) {
          const rTex = toTexPx(radius);
          const origTex = readTex;

          // Pass 1: Extract bright highlights and horizontal blur into writeFbo
          g.bindFramebuffer(g.FRAMEBUFFER, writeFbo);
          setupQuad(g, progGlowExtract);
          g.activeTexture(g.TEXTURE0);
          g.bindTexture(g.TEXTURE_2D, origTex);
          g.uniform1i(g.getUniformLocation(progGlowExtract, "src"), 0);
          g.uniform2f(
            g.getUniformLocation(progGlowExtract, "direction"),
            1 / w,
            0,
          );
          g.uniform1f(g.getUniformLocation(progGlowExtract, "radius"), rTex);
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

          const bloomHTex = writeTex;

          // Pass 2: Vertical blur of bloom and composite onto origTex
          // Target is origTex's FBO (which is now available since origTex is only read)
          const targetFbo = origTex === texA ? fboA : fboB;
          g.bindFramebuffer(g.FRAMEBUFFER, targetFbo);
          setupQuad(g, progGlowComposite);
          g.activeTexture(g.TEXTURE0);
          g.bindTexture(g.TEXTURE_2D, origTex);
          g.uniform1i(g.getUniformLocation(progGlowComposite, "orig"), 0);
          g.activeTexture(g.TEXTURE1);
          g.bindTexture(g.TEXTURE_2D, bloomHTex);
          g.uniform1i(g.getUniformLocation(progGlowComposite, "bloom"), 1);
          g.uniform2f(
            g.getUniformLocation(progGlowComposite, "direction"),
            0,
            1 / h,
          );
          g.uniform1f(g.getUniformLocation(progGlowComposite, "radius"), rTex);
          g.uniform1f(
            g.getUniformLocation(progGlowComposite, "amount"),
            amount,
          );
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

          // Result is in origTex
          readTex = origTex;
          writeTex = bloomHTex;
          writeFbo = targetFbo === fboA ? fboB : fboA;
        }
      } else if (eff.kind === "pixelate") {
        const size = eff.values.size ?? 10;
        if (size > 1) {
          const pTex = toTexPx(size);
          g.bindFramebuffer(g.FRAMEBUFFER, writeFbo);
          setupQuad(g, progPixelate);
          g.activeTexture(g.TEXTURE0);
          g.bindTexture(g.TEXTURE_2D, readTex);
          g.uniform1i(g.getUniformLocation(progPixelate, "src"), 0);
          g.uniform2f(g.getUniformLocation(progPixelate, "resolution"), w, h);
          g.uniform1f(g.getUniformLocation(progPixelate, "pixelSize"), pTex);
          g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
          swap();
        }
      }
    }

    if (maskImg) {
      g.activeTexture(g.TEXTURE2);
      g.bindTexture(g.TEXTURE_2D, texMask);
      if (lastMaskImg !== maskImg || lastMaskSrc !== el.effectMask) {
        g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
        g.texImage2D(
          g.TEXTURE_2D,
          0,
          g.RGBA,
          g.RGBA,
          g.UNSIGNED_BYTE,
          maskImg,
        );
        g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
        lastMaskImg = maskImg;
        lastMaskSrc = el.effectMask;
      }

      g.bindFramebuffer(g.FRAMEBUFFER, writeFbo);
      setupQuad(g, progMaskMix);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, readTex);
      g.uniform1i(g.getUniformLocation(progMaskMix, "effected"), 0);

      g.activeTexture(g.TEXTURE1);
      g.bindTexture(g.TEXTURE_2D, texOrig);
      g.uniform1i(g.getUniformLocation(progMaskMix, "original"), 1);

      g.activeTexture(g.TEXTURE2);
      g.bindTexture(g.TEXTURE_2D, texMask);
      g.uniform1i(g.getUniformLocation(progMaskMix, "mask"), 2);

      g.uniform1i(
        g.getUniformLocation(progMaskMix, "invert"),
        el.effectMaskInvert ? 1 : 0,
      );
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      swap();
    }

    // Final blit to sheet canvas (framebuffer null)
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    setupQuad(g, progCopy);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, readTex);
    g.uniform1i(g.getUniformLocation(progCopy, "src"), 0);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);

    if (!key) return sheet;

    const copy = document.createElement("canvas");
    copy.width = w;
    copy.height = h;
    copy.getContext("2d")?.drawImage(sheet, 0, 0);
    if (stills.size > 30) stills.clear();
    stills.set(key, copy);
    return copy;
  } catch (e) {
    logError("effects render", e);
    return pic;
  }
}

/**
 * Two pictures of the same size mixed as light, `a` at share `wa` and `b` at `wb`, for a film dissolve. Null when
 * this computer cannot do it, so the caller mixes them plainly instead.
 */
export function mixInLight(a: HTMLCanvasElement, b: HTMLCanvasElement, wa: number, wb: number): HTMLCanvasElement | null {
  const g = initContext();
  if (!g) return null;
  try {
    ensureBuffers(g, a.width, a.height);
    g.viewport(0, 0, a.width, a.height);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [unit, tex, pic] of [[0, texA, a], [1, texOrig, b]] as const) {
      g.activeTexture(g.TEXTURE0 + unit);
      g.bindTexture(g.TEXTURE_2D, tex);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, pic);
    }
    setupQuad(g, progLightMix);
    g.uniform1i(g.getUniformLocation(progLightMix, "a"), 0);
    g.uniform1i(g.getUniformLocation(progLightMix, "b"), 1);
    g.uniform1f(g.getUniformLocation(progLightMix, "wa"), wa);
    g.uniform1f(g.getUniformLocation(progLightMix, "wb"), wb);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    g.activeTexture(g.TEXTURE0);
    return sheet;
  } catch (e) {
    logError("mix in light", e);
    return null;
  }
}

/**
 * A picture moved by a quick camera move (see `El.camera`), its edges mirrored, at the same size, and shown only
 * where it is bright enough for a luma fade, or past the edge of a wipe (`El.reveal`). Null when this computer cannot do it, so the caller
 * moves it without the blur.
 */
export function cameraPicture(pic: HTMLCanvasElement, cam: NonNullable<El["camera"]>, reveal?: El["reveal"]): HTMLCanvasElement | null {
  const g = initContext();
  if (!g) return null;
  try {
    ensureBuffers(g, pic.width, pic.height);
    g.viewport(0, 0, pic.width, pic.height);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, texA);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, pic);
    setupQuad(g, progCamera);
    g.uniform1i(g.getUniformLocation(progCamera, "src"), 0);
    g.uniform1f(g.getUniformLocation(progCamera, "scale"), cam.scale);
    g.uniform1f(g.getUniformLocation(progCamera, "blur"), cam.blur);
    g.uniform2f(g.getUniformLocation(progCamera, "shift"), ...(cam.shift ?? [0, 0]));
    g.uniform2f(g.getUniformLocation(progCamera, "smear"), ...(cam.smear ?? [0, 0]));
    g.uniform1f(g.getUniformLocation(progCamera, "turn"), cam.turn ?? 0);
    g.uniform1f(g.getUniformLocation(progCamera, "spin"), cam.spin ?? 0);
    g.uniform1f(g.getUniformLocation(progCamera, "aspect"), pic.width / pic.height);
    g.uniform1f(g.getUniformLocation(progCamera, "warp"), cam.warp ?? 0);
    g.uniform2f(g.getUniformLocation(progCamera, "stretch"), ...(cam.stretch ?? [1, 1]));
    g.uniform2f(g.getUniformLocation(progCamera, "wave"), cam.wave?.amount ?? 0, cam.wave?.phase ?? 0);
    g.uniform2f(g.getUniformLocation(progCamera, "waveShape"), Math.max(0.05, cam.wave?.size ?? 1 / 3), cam.wave?.upright ? 1 : 0);
    g.uniform1f(g.getUniformLocation(progCamera, "melt"), cam.melt ?? 0);
    g.uniform1f(g.getUniformLocation(progCamera, "glitch"), cam.glitch ?? 0);
    g.uniform1f(g.getUniformLocation(progCamera, "snow"), cam.snow ?? 0);
    g.uniform1f(g.getUniformLocation(progCamera, "seed"), cam.seed ?? 0);
    g.uniform1i(g.getUniformLocation(progCamera, "clear"), cam.clear ? 1 : 0);
    g.uniform2f(g.getUniformLocation(progCamera, "reveal"), reveal?.at ?? 0, reveal?.soft ?? 0);
    g.uniform1i(g.getUniformLocation(progCamera, "by"), reveal?.by === "across" ? 1 : reveal?.by === "panels" ? 2 : reveal?.by === "circle" ? 3 : 0);
    g.uniform1i(g.getUniformLocation(progCamera, "flip"), reveal?.flip ? 1 : 0);
    g.uniform2f(g.getUniformLocation(progCamera, "toward"), ...(reveal?.toward ?? [1, 0]));
    // slices of a glitch, or panels of a split; panels are never fewer than 2
    g.uniform1f(g.getUniformLocation(progCamera, "pieces"), reveal?.by === "panels" ? Math.max(2, reveal.pieces ?? 3) : (cam.pieces ?? 24));
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    return sheet;
  } catch (e) {
    logError("camera picture", e);
    return null;
  }
}
