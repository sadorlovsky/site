// The planet the avatar stands on: a modelled globe, drawn in one fragment
// shader, with every city from the travel log lit on it and real legs of real
// trips flown between them.
//
// No 3D library. A sphere seen straight on needs no meshes and no camera — the
// shader marches each pixel's ray into a height field, which is what gives the
// continents actual thickness, a shadow on the water and a silhouette against
// the sky. three.js would have cost more than everything else on the page put
// together, to do the same thing less directly.
//
// CSS owns the geometry. `.planet` is an ordinary element, sized and placed by
// the page's stylesheet and shaded well enough to stand in for this if WebGL is
// missing; the canvas reads its box and draws over it.

import landUrl from "@assets/planet-land.webp?url";
import { pace, program, quality, report, token, world } from "./gl";
import { prefersReducedMotion } from "./magnet";

const RELIEF = 0.017; // How far land stands out of the water, in radii
const SPIN = 0.05; // Resting turn, rad/s — about two minutes a revolution
const TILT = 0.2; // Tips the pole back over the horizon, and the cities up
const ROLL = -0.2; // And the axis off vertical, as on any globe on a desk
const START_LON = 70; // Faces Central Asia first, with Europe coming round
const LEAN = 0.05; // How far the pointer may tip the planet, rad
const FRICTION = 2.2; // How quickly a throw settles back to SPIN, 1/s
const FLIGHT = 3.2; // Seconds a leg is in the air
const FLIGHT_DOTS = 160;
const MAX_SCALE = 2; // Pixel ratio ceiling; the shader pays per pixel

type Vec3 = [number, number, number];

const VERTEX = `
attribute vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`;

const FRAGMENT = `
precision highp float;
uniform vec3 uBall;      // centre x, centre y from the bottom, radius; px
uniform mat3 uTurn;      // view space to planet space
uniform sampler2D uLand;
uniform vec3 uRose, uCoral;
uniform float uDark;

const float H = ${RELIEF.toFixed(4)};
const vec3 SUN = vec3(-.52, .62, .59);

// Degrees to the coast, positive inland. See scripts/home/land-sdf.ts.
float coast(vec3 view) {
  vec3 p = uTurn * view;
  vec2 uv = vec2(atan(p.x, p.z) / 6.2831853 + .5, acos(clamp(p.y, -1., 1.)) / 3.1415927);
  return (texture2D(uLand, uv).r * 255. - 128.) / 127. * 3.;
}
// A cliff with a rounded shoulder, still climbing gently a few degrees inland.
float height(vec3 n) {
  float d = coast(n);
  float t = clamp((d + .12) / 1.15, 0., 1.);
  return H * (sqrt(t * (2. - t)) * .8 + smoothstep(.6, 3., d) * .2);
}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }

void main() {
  vec2 p = (gl_FragCoord.xy - uBall.xy) / uBall.z;
  float r = length(p);
  float px = 1. / uBall.z;

  // Dawn behind the horizon. It is what the figure is seen against, which on
  // the dark page is the only reason a black hoodie is visible at all.
  float up = p.y / max(r, .001);
  float off = max(r - 1., 0.);
  float arc = pow(max(up, 0.), 3.);
  float dawn = arc * (exp(-off * 26.) * .5 + exp(-off * 5.) * mix(.24, .6, uDark));
  dawn += exp(-off * 60.) * .22 * max(up, 0.);
  vec3 dawnColor = mix(uRose, uCoral, clamp(.5 + p.x * 1.1 + exp(-off * 14.) * .25, 0., 1.));
  vec4 sky = vec4(dawnColor * dawn, dawn);

  vec4 color = sky;
  if (r < 1. + H + px) {
    float top = sqrt(max((1. + H) * (1. + H) - r * r, 0.));
    float floorZ = r < 1. ? sqrt(1. - r * r) : 0.;
    float stride = (top - floorZ) / 22.;
    float z = top, last = top;
    bool hit = false;
    // How near a ray that clears the hills came to them: under a pixel, and the
    // skyline has it in part instead of in steps.
    float gap = 1e3, gapZ = 0., edge = 1.;
    for (int i = 0; i < 23; i++) {
      vec3 q = vec3(p, z);
      float d = length(q);
      float over = d - 1. - height(q / d);
      if (over < 0.) { hit = true; break; }
      if (over < gap) { gap = over; gapZ = z; }
      last = z;
      z -= stride;
    }
    if (hit) {
      for (int i = 0; i < 4; i++) {
        float mid = (z + last) * .5;
        vec3 q = vec3(p, mid);
        float d = length(q);
        if (d < 1. + height(q / d)) z = mid; else last = mid;
      }
    } else if (r < 1.) {
      z = floorZ;
      hit = true;
    } else if (gap < px) {
      z = gapZ;
      hit = true;
      edge = 1. - gap / px;
    }

    if (hit) {
      vec3 n = normalize(vec3(p, z));
      float d = coast(n);
      float h = height(n);
      vec3 sun = normalize(SUN);

      // The surface's own slope, by leaning the sphere's normal down the hill.
      vec3 tx = normalize(cross(vec3(0., 1., .001), n));
      vec3 ty = cross(n, tx);
      const float E = .006;
      vec3 slope = tx * (height(normalize(n + tx * E)) - height(normalize(n - tx * E)))
                 + ty * (height(normalize(n + ty * E)) - height(normalize(n - ty * E)));
      vec3 m = normalize(n - slope / (2. * E));

      float land = smoothstep(-.14, .06, d);
      float lit = max(dot(m, sun), 0.);
      float wrap = dot(m, sun) * .5 + .5;
      float fresnel = pow(1. - max(n.z, 0.), 3.);
      vec3 mid = normalize(sun + vec3(0., 0., 1.));

      // What stands between this point and the sun: the land up-light of it.
      vec3 along = normalize(sun - n * dot(sun, n));
      float shade = 0.;
      for (int i = 1; i <= 5; i++) {
        float s = float(i) * .008;
        shade = max(shade, smoothstep(0., .007, height(normalize(n + along * s)) - h - s * .32));
      }
      float beach = smoothstep(-1.6, 0., d) * (1. - land);

      // Water is glass over depth: dark or porcelain by scheme, with the
      // hillside's colour bleeding into it at the shore.
      vec3 deep = mix(vec3(.90, .895, .95), vec3(.075, .066, .082), uDark);
      vec3 lift = mix(vec3(1.), vec3(.19, .15, .18), uDark);
      vec3 water = mix(deep, lift, wrap * wrap);
      water = mix(water, mix(uRose, uCoral, .5) * mix(1.1, .55, uDark), beach * .28);
      water *= 1. - shade * mix(.2, .6, uDark);
      float glint = pow(max(dot(n, mid), 0.), 90.) * .5 + pow(max(dot(n, mid), 0.), 14.) * .13;
      water += glint * (1. - shade) * mix(.5, .7, uDark);

      // Land is matte and carries the accent, swept across the face of the
      // ball rather than pinned to the map, so it holds as the planet turns.
      vec3 base = mix(uRose, uCoral, clamp(.5 + p.x * .75 - (p.y - .7) * .4, 0., 1.));
      vec3 soil = base * (mix(.86, .36, uDark) + lit * mix(.26, .82, uDark));
      soil += pow(max(dot(m, mid), 0.), 22.) * vec3(1., .85, .8) * .24;
      soil *= 1. - shade * .3;

      vec3 c = mix(water, soil, land);
      // The dawn catches the limb.
      vec3 rim = mix(uRose, uCoral, clamp(.5 + p.x, 0., 1.)) + .12;
      c = mix(c, rim, fresnel * clamp(.25 + n.y, 0., 1.) * mix(.45, .8, uDark));

      // And the near side falls away into the page.
      float fall = smoothstep(uBall.y + uBall.z * .92, -40., gl_FragCoord.y);
      float a = (1. - fall * fall * .65) * edge;
      a *= mix(smoothstep(1. + px, 1. - px, r), 1., land);
      color = vec4(c * a, a) + sky * (1. - a) * step(1. - px * 2., r);
    }
  }
  // Eight bits are not enough for a glow this slow; without this it bands.
  color.rgb += (noise(gl_FragCoord.xy) - .5) / 255. * step(.002, color.a);
  gl_FragColor = clamp(color, 0., 1.);
}`;

// Cities and flights: points already projected on the CPU, there being few.
const DOT_VERTEX = `
attribute vec4 a;        // clip x, clip y, size in px, opacity
varying float vA;
void main() { gl_Position = vec4(a.xy, 0., 1.); gl_PointSize = a.z; vA = a.w; }`;

const DOT_FRAGMENT = `
precision mediump float;
varying float vA;
uniform vec3 uCore, uHalo;
void main() {
  float d = length(gl_PointCoord - .5) * 2.;
  float core = smoothstep(.36, .24, d);
  float halo = pow(max(1. - d, 0.), 2.) * .6;
  float a = max(core, halo) * vA;
  gl_FragColor = vec4(mix(uHalo, uCore, core) * a, a);
}`;

const canvas = document.querySelector<HTMLCanvasElement>(".planet-canvas");
const ball = document.querySelector<HTMLElement>(".planet");
const gl = canvas?.getContext("webgl", {
  alpha: true,
  antialias: false,
  premultipliedAlpha: true,
});

if (canvas && ball && gl) void start(canvas, ball, gl);
else report("planet", false);

function toVector([lon, lat]: [number, number]): Vec3 {
  const l = (lon * Math.PI) / 180;
  const f = (lat * Math.PI) / 180;
  return [Math.cos(f) * Math.sin(l), Math.sin(f), Math.cos(f) * Math.cos(l)];
}

async function start(
  canvas: HTMLCanvasElement,
  ball: HTMLElement,
  gl: WebGLRenderingContext,
) {
  const [surface, dots] = await Promise.all([
    program(gl, VERTEX, FRAGMENT),
    program(gl, DOT_VERTEX, DOT_FRAGMENT),
  ]);
  if (!surface || !dots) return report("planet", false);

  const data = JSON.parse(ball.dataset.route ?? "{}") as {
    cities?: [number, number][];
    legs?: [number, number][];
  };
  const cities = (data.cities ?? []).map(toVector);
  const legs = data.legs ?? [];

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const points = gl.createBuffer();
  const vertices = new Float32Array((cities.length + FLIGHT_DOTS) * 4);

  const at = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);
  const u = {
    ball: at(surface, "uBall"),
    turn: at(surface, "uTurn"),
    dark: at(surface, "uDark"),
    rose: at(surface, "uRose"),
    coral: at(surface, "uCoral"),
    core: at(dots, "uCore"),
    halo: at(dots, "uHalo"),
  };
  const surfaceA = gl.getAttribLocation(surface, "a");
  const dotsA = gl.getAttribLocation(dots, "a");

  const rose = token("--accent-start");
  const coral = token("--accent-end");
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  // --- geometry, in CSS pixels, y measured up from the canvas's bottom edge
  const full = Math.min(window.devicePixelRatio || 1, MAX_SCALE);
  let scale = full;
  const g = { w: 1, h: 1, x: 0, y: 0, r: 1 };

  function measure() {
    scale = full * quality.factor * Math.min(quality.zoom, 1.5);
    const c = canvas.getBoundingClientRect();
    const b = ball.getBoundingClientRect();
    g.w = c.width;
    g.h = c.height;
    g.r = b.width / 2;
    g.x = b.left + g.r - c.left;
    g.y = c.bottom - (b.top + g.r);
    const w = Math.max(1, Math.round(g.w * scale));
    const h = Math.max(1, Math.round(g.h * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  // --- orientation
  let spin = (START_LON * Math.PI) / 180;
  let velocity = 0; // Added by a throw, on top of the resting turn
  const lean = { x: 0, y: 0, toX: 0, toY: 0 };
  let dragging: { id: number; x: number; time: number } | null = null;
  // Column-major view-to-planet, as uniformMatrix3fv takes it.
  const turn = new Float32Array(9);

  function orient() {
    const tilt = TILT + lean.y;
    const roll = ROLL + lean.x;
    const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
    const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
    const [cs, ss] = [Math.cos(spin), Math.sin(spin)];
    const basis: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    basis.forEach(([x, y, z], column) => {
      const rx = cr * x - sr * y;
      const ry = sr * x + cr * y;
      const ty = ct * ry - st * z;
      const tz = st * ry + ct * z;
      turn[column * 3] = cs * rx + ss * tz;
      turn[column * 3 + 1] = ty;
      turn[column * 3 + 2] = -ss * rx + cs * tz;
    });
  }

  // The inverse of a rotation is its transpose, so this reads across.
  function toView([x, y, z]: Vec3): Vec3 {
    return [
      turn[0]! * x + turn[1]! * y + turn[2]! * z,
      turn[3]! * x + turn[4]! * y + turn[5]! * z,
      turn[6]! * x + turn[7]! * y + turn[8]! * z,
    ];
  }

  // --- flights
  let leg = -1;
  let flown = 0; // Seconds into the current leg

  /** The next leg, in the order travelled, with both ends on this side. */
  function nextLeg() {
    for (let i = 1; i <= legs.length; i++) {
      const candidate = (leg + i) % legs.length;
      const ends = legs[candidate]!;
      if (
        ends.every((city) => {
          const [x, y, z] = toView(cities[city]!);
          return z > 0.2 && Math.abs(x * g.r) < g.w / 2 && y * g.r + g.y > 40;
        })
      ) {
        leg = candidate;
        flown = 0;
        return;
      }
    }
  }

  let count = 0;
  function dot(v: Vec3, size: number, alpha: number) {
    const [x, y, z] = toView(v);
    // Past the limb a point is hidden only while it is behind the disc.
    const near = Math.hypot(x, y) > 1 ? 1 : Math.min(Math.max(z * 9, 0), 1);
    if (near * alpha < 0.01) return;
    vertices[count++] = ((g.x + x * g.r) / g.w) * 2 - 1;
    vertices[count++] = ((g.y + y * g.r) / g.h) * 2 - 1;
    vertices[count++] = size * scale;
    vertices[count++] = near * alpha;
  }

  function plot() {
    count = 0;
    const on = 1 + RELIEF + 0.002;
    const small = g.r < 420 ? 0.8 : 1;
    for (const [x, y, z] of cities) {
      dot([x * on, y * on, z * on], (scheme.matches ? 12 : 11) * small, 1);
    }
    const ends = legs[leg];
    if (!ends || prefersReducedMotion) return;
    const a = cities[ends[0]]!;
    const b = cities[ends[1]]!;
    const angle = Math.acos(
      Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]),
    );
    // The head leaves first and the tail lands last, so the line draws itself
    // in and is reeled in after.
    const t = flown / FLIGHT;
    const ease = (v: number) => {
      const c = Math.min(Math.max(v, 0), 1);
      return c * c * (3 - 2 * c);
    };
    const head = ease(t * 1.5);
    const tail = ease(t * 1.5 - 0.5);
    for (let i = 0; i < FLIGHT_DOTS; i++) {
      const s = tail + ((head - tail) * i) / (FLIGHT_DOTS - 1);
      const ka = Math.sin((1 - s) * angle) / Math.sin(angle);
      const kb = Math.sin(s * angle) / Math.sin(angle);
      const lift = on + Math.sin(Math.PI * s) * angle * 0.22;
      const last = i === FLIGHT_DOTS - 1;
      dot(
        [
          (a[0] * ka + b[0] * kb) * lift,
          (a[1] * ka + b[1] * kb) * lift,
          (a[2] * ka + b[2] * kb) * lift,
        ],
        (last ? 18 : 7) * small,
        last ? 1 : 0.15 + (0.75 * i) / FLIGHT_DOTS,
      );
    }
  }

  // --- drawing
  function draw() {
    orient();
    plot();
    const dark = scheme.matches;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(surface);
    gl.uniform3f(u.ball, g.x * scale, g.y * scale, g.r * scale);
    gl.uniformMatrix3fv(u.turn, false, turn);
    gl.uniform1f(u.dark, dark ? 1 : 0);
    gl.uniform3fv(u.rose, rose);
    gl.uniform3fv(u.coral, coral);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(surfaceA);
    gl.vertexAttribPointer(surfaceA, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(dots);
    // White holds on the coral in both schemes; over porcelain it is the halo
    // that has to carry the line, so there it takes the ink instead.
    gl.uniform3f(u.core, 1, 0.97, 0.94);
    if (dark) gl.uniform3f(u.halo, 1, 0.78, 0.62);
    else gl.uniform3f(u.halo, 0.55, 0.04, 0.24);
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      vertices.subarray(0, count),
      gl.DYNAMIC_DRAW,
    );
    gl.enableVertexAttribArray(dotsA);
    gl.vertexAttribPointer(dotsA, 4, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, count / 4);
  }

  // --- the loop
  let ready = false;
  let visible = true;
  let frame = 0;
  let before = 0;

  function tick(now: number) {
    frame = 0;
    const gap = before ? now - before : 16;
    before = now;
    const dt = Math.min(gap / 1000, 0.05);

    pace(now);

    if (!dragging) {
      // Turning east, the way the real one does.
      spin -= (SPIN + velocity) * dt;
      velocity *= Math.exp(-FRICTION * dt);
    }
    // Held still under a finger, it is not carrying him anywhere.
    if (dragging && now - dragging.time > 80) velocity = 0;
    world.speed = velocity;
    lean.x += (lean.toX - lean.x) * Math.min(1, dt * 3);
    lean.y += (lean.toY - lean.y) * Math.min(1, dt * 3);
    flown += dt;
    if (leg < 0 || flown > FLIGHT) nextLeg();

    draw();
    run();
  }

  function run() {
    if (!ready) return;
    if (prefersReducedMotion) {
      draw();
    } else if (visible && !document.hidden) {
      frame ||= requestAnimationFrame(tick);
    }
  }

  function halt() {
    cancelAnimationFrame(frame);
    frame = 0;
    before = 0;
  }

  const image = new Image();
  image.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.LUMINANCE,
      gl.LUMINANCE,
      gl.UNSIGNED_BYTE,
      image,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    measure();
    ready = true;
    draw();
    report("planet", true);
    run();
  };
  image.onerror = () => report("planet", false);
  image.src = landUrl;

  quality.onChange.push(measure);
  new ResizeObserver(() => {
    measure();
    if (ready) draw();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
    if (visible) run();
    else halt();
  }).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) halt();
    else run();
  });
  scheme.addEventListener("change", () => ready && draw());
  // A lost context leaves the stylesheet's planet, which never went anywhere.
  canvas.addEventListener("webglcontextlost", () => {
    ready = false;
    halt();
    report("planet", false);
  });

  // --- the hand on the globe
  function over(e: PointerEvent) {
    const c = canvas.getBoundingClientRect();
    return (
      Math.hypot(e.clientX - c.left - g.x, c.bottom - e.clientY - g.y) < g.r
    );
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!ready || e.button !== 0 || !over(e)) return;
    dragging = { id: e.pointerId, x: e.clientX, time: e.timeStamp };
    velocity = 0;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", (e) => {
    if (dragging?.id !== e.pointerId) {
      canvas.style.cursor = over(e) ? "grab" : "";
      return;
    }
    const by = (e.clientX - dragging.x) / g.r;
    const dt = Math.max((e.timeStamp - dragging.time) / 1000, 0.004);
    spin -= by;
    velocity = velocity * 0.6 + Math.max(-5, Math.min(5, by / dt)) * 0.4;
    dragging.x = e.clientX;
    dragging.time = e.timeStamp;
    if (prefersReducedMotion) draw();
  });
  for (const type of ["pointerup", "pointercancel"] as const) {
    canvas.addEventListener(type, (e) => {
      if (dragging?.id !== e.pointerId) return;
      // Held still before letting go: that was placing it, not throwing it.
      if (e.timeStamp - dragging.time > 80) velocity = 0;
      dragging = null;
      canvas.style.cursor = "";
    });
  }

  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse") return;
      lean.toX = (0.5 - e.clientX / window.innerWidth) * 2 * LEAN;
      lean.toY = (e.clientY / window.innerHeight - 0.5) * 2 * LEAN;
    },
    { passive: true },
  );
}
