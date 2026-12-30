// What the home page's two WebGL scenes share: the planet (planet.ts) and the
// figure standing on it (figure.ts).

/** What the planet tells the figure, so he can keep his feet when it is spun. */
export const world = {
  /** Turn the hand has given the planet, rad/s, positive as its face goes
      right. The slow resting turn is not in it. */
  speed: 0,
};

/**
 * Says how a scene turned out. The page holds the whole picture back until both
 * have reported, then shows for each either its canvas or the plain drawing it
 * replaces — never one and then the other. See the head script in index.astro.
 */
export function report(scene: "planet" | "figure", drawn: boolean) {
  const { classList } = document.documentElement;
  classList.toggle(`${scene}-ready`, drawn);
  classList.remove(`${scene}-pending`);
}

const POLL = 10; // How often a compiling program is asked whether it is done, ms

/**
 * Compiles a program without stopping the page for it.
 *
 * Asking for a link status makes the browser finish the job there and then, and
 * a shader this size can take a good part of a second on some drivers. Where
 * the browser can compile on the side it is left to, and asked afterwards; the
 * rest of the page is up and usable meanwhile.
 */
export async function program(
  gl: WebGLRenderingContext,
  vertex: string,
  fragment: string,
): Promise<WebGLProgram | null> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const p = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p);
  while (
    parallel &&
    !gl.isContextLost() &&
    !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)
  ) {
    await new Promise((done) => setTimeout(done, POLL));
  }
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
  if (!gl.isContextLost()) {
    console.warn(
      "WebGL:",
      gl.getProgramInfoLog(p),
      ...(gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)),
    );
  }
  return null;
}

/** A custom property holding a colour, as three numbers from 0 to 1. */
export function token(name: string): [number, number, number] {
  const probe = document.createElement("i");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const [r, g, b] = (getComputedStyle(probe).color.match(/[\d.]+/g) ?? []).map(
    (v) => Number(v) / 255,
  );
  probe.remove();
  return [r ?? 0, g ?? 0, b ?? 0];
}

const WINDOW = 40; // Frames averaged before anything is decided
const SLOW = 24; // Mean gap that counts as falling behind, ms

/**
 * How much of full resolution both scenes draw at, decided for them together.
 *
 * A long gap between frames has two causes that look the same from here: the
 * GPU cannot keep up, or the browser is not offering frames any faster — which
 * is what a phone in Low Power Mode does, at 30 a second, however little there
 * is to draw. Fewer pixels cure the first and only blur the second. So the cut
 * is a trial: if it does not buy frames, it is taken back and never retried.
 */
export const quality = {
  factor: 1,
  /** How far the page is pinched in. A canvas is a picture to the browser, so
      zooming only enlarges its pixels until it is drawn again with more. */
  zoom: 1,
  onChange: [] as (() => void)[],
};

const viewport = window.visualViewport;
let settling = 0;
viewport?.addEventListener("resize", () => {
  // Once the fingers are done, not at every step of the pinch.
  clearTimeout(settling);
  settling = window.setTimeout(() => {
    if (Math.abs(viewport.scale - quality.zoom) < 0.05) return;
    quality.zoom = Math.max(1, viewport.scale);
    for (const notify of quality.onChange) notify();
  }, 160);
});

let counted = 0;
let total = 0;
let last = 0;
let baseline = 0;
let stage: "watching" | "halved" | "raised" | "settled" = "watching";

function set(factor: number) {
  quality.factor = factor;
  for (const notify of quality.onChange) notify();
}

/** Called by every scene on every frame; both share a timestamp, so the second
    call of a frame is ignored. */
export function pace(now: number) {
  if (stage === "settled" || now === last) return;
  const gap = now - last;
  last = now;
  // A pause — a hidden tab, a scene scrolled away — is not a slow frame.
  if (gap > 250) {
    counted = total = 0;
    return;
  }
  total += gap;
  if (++counted < WINDOW) return;
  const mean = total / counted;
  counted = total = 0;

  if (stage === "watching") {
    if (mean < SLOW) return;
    baseline = mean;
    stage = "halved";
    set(0.5);
  } else if (stage === "halved") {
    if (mean > baseline * 0.85) {
      stage = "settled";
      set(1);
    } else if (mean > SLOW) {
      stage = "settled";
      set(0.4);
    } else {
      stage = "raised";
      baseline = mean;
      set(0.72);
    }
  } else {
    stage = "settled";
    if (mean > baseline * 1.2) set(0.5);
  }
}
