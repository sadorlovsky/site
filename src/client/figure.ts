// Zach, in the round: the avatar's drawing rebuilt as a solid figure.
//
// Same approach as the planet under him and for the same reason — no 3D library
// and no model file. He is a few dozen soft shapes described by their distance,
// and one fragment shader walks a ray into them. The proportions are the
// drawing's own: one unit here is a hundred of its, measured up from his soles.
//
// The drawing stays in the page, unseen. It is what shows if this never runs.
//
// The skeleton is worked out here and handed over as joint positions, so the
// shader knows nothing about walking. He looks at the cursor, blinks, breathes,
// hops when poked, takes a sip now and then — and when somebody spins the
// planet, he runs to stay on it, keeping the coffee level.

import { pace, program, quality, report, token, world } from "./gl";
import { prefersReducedMotion } from "./magnet";

// The canvas's box in figure units; the stylesheet gives it the same shape.
const WIDE = 4.6;
const TALL = 7;
const BELOW = 0.5; // Of which this much is under his soles

const THIGH = 0.62;
const SHIN = 0.62;
const HIP = 1.6;
const MAX_SCALE = 2;

type Vec = [number, number, number];
type Mat = [...Vec, ...Vec, ...Vec]; // By columns

// The arm with the cup, as it hangs. The shader draws forearm, watch, hand and
// cup only ever like this; to drink, it is the space around them that is moved.
const ELBOW: Vec = [-0.8, 2.08, 0.1];
const WRIST: Vec = [-0.33, 2.14, 0.56];
const CUP: Vec = [-0.1, 2.27, 0.74];
const SHOULDER: Vec = [-0.42, 2.74, 0];

// The other arm is worked out from its angles, so its bones keep their length
// whatever it is doing.
const FREE_SHOULDER: Vec = [0.42, 2.74, 0];
const UPPER_ARM = 0.67;
const FOREARM = 0.4;

const vec3 = (v: Vec) => `vec3(${v.map((n) => n.toFixed(3)).join(", ")})`;

const VERTEX = `
attribute vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`;

const FRAGMENT = `
precision highp float;
uniform vec2 uSize;
uniform vec3 uRoot;       // yaw, height off the ground, breath
uniform vec3 uHead;       // yaw, pitch, roll, against the body
uniform vec2 uGaze;       // where the eyes point, against the head
uniform float uBlink;
uniform vec3 uKnee[2], uAnkle[2];
uniform float uToe[2];
uniform vec3 uElbow, uWrist;
uniform mat3 uHand;       // turns the free hand back to hanging straight down
uniform vec3 uBend;       // the other elbow, the one that lifts the cup
uniform mat3 uFore;       // and how its forearm is turned back to where it hangs
uniform vec4 uCup;        // where the cup is, and its tilt toward the mouth
uniform float uReach;     // 0 arms by the body, 1 one of them well away from it
uniform vec3 uRose, uCoral;
uniform float uDark;

const float SKIN = 1., EYE = 2., BROW = 3., CAP = 4., HOODIE = 5., PANTS = 6.,
  SOCK = 7., SHOE = 8., POD = 9., CUP = 10., STRAP = 11., CORD = 12., BRIM = 13., WATCH = 14., TEE = 15.;

vec3 turnY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z); }
vec3 turnX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
vec3 turnZ(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.y, -s * p.x + c * p.y, p.z); }

const vec3 ELBOW = ${vec3(ELBOW)}, WRIST = ${vec3(WRIST)}, CUP_AT = ${vec3(CUP)};
vec3 foreSpace(vec3 q) { return uFore * (q - uBend) + ELBOW; }
vec3 gripSpace(vec3 q) { return turnX(q - uCup.xyz, uCup.w) + CUP_AT; }
vec3 watchSpace(vec3 q) { q = foreSpace(q); return turnY(q - mix(ELBOW, WRIST, .78) - vec3(-.078, .012, .108), -.58); }

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.) / k;
  return min(a, b) - h * h * k * .25;
}
float egg(vec3 p, vec3 r) {
  float a = length(p / r), b = length(p / (r * r));
  return a * (a - 1.) / max(b, .001);
}
// A limb: a rod whose thickness runs from one end to the other.
float limb(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - mix(ra, rb, h);
}
// A finger bent round the cup's axis: mid is the angle its middle is at, span
// how far it goes either way, both counted from the front toward +x.
float curl(vec3 k, float mid, float span, float ring, float thick) {
  float a = atan(k.x, k.z) - mid;
  a -= 6.2831853 * floor(a / 6.2831853 + .5);
  float c = clamp(a, -span, span), way = c / span;
  vec3 on = vec3(sin(c + mid) * ring, 0., cos(c + mid) * ring);
  // Thinner toward the tip, and a little fuller at the joints.
  return length(k - on) - thick * (.94 - .1 * way + .05 * cos(way * 8.));
}
float slab(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r;
}

// How far outside the outline of the hoodie's pocket, seen from the front.
float pocketEdge(vec3 q) {
  return max(abs(q.y - 1.99) - .2, (abs(q.x) - .4 + max(q.y - 1.93, 0.) * .75) * .8);
}
vec3 bodySpace(vec3 p) { p.y -= uRoot.y; return turnY(p, uRoot.x); }
vec3 headSpace(vec3 q) {
  q -= vec3(0., 3.2 + uRoot.z, 0.);
  return turnZ(turnX(turnY(q, uHead.x), uHead.y), uHead.z) - vec3(0., .8, 0.);
}
vec3 footSpace(vec3 q, int i, float side) {
  vec3 f = q - (i == 0 ? uAnkle[0] : uAnkle[1]);
  return turnX(turnY(f, side * .5), i == 0 ? uToe[0] : uToe[1]);
}
const vec3 POD_AT = vec3(1.07, -.13, .1), POD_END = vec3(1.035, -.36, .2);

void add(inout vec2 r, float d, float id) { if (d < r.x) r = vec2(d, id); }

vec2 head(vec3 h) {
  float away = length(h - vec3(0., .25, .1)) - 1.75;
  if (away > .5) return vec2(away, SKIN);
  vec3 m = vec3(abs(h.x), h.yz); // Mirrored: everything on a face comes twice

  float skull = egg(h, vec3(1., .84, .88));
  skull = smin(skull, egg(h - vec3(0., -.3, .1), vec3(.8, .53, .7)), .3);
  skull = smin(skull, egg(h - vec3(0., -.24, .86), vec3(.115, .075, .1)), .07);
  skull = smin(skull, egg(m - vec3(1.0, -.14, -.02), vec3(.17, .22, .1)), .05);
  vec2 r = vec2(skull, SKIN);

  vec3 e = m - vec3(.5, .0, .6);
  float ball = length(e) - .305;
  add(r, ball, EYE);
  // The lid is a slightly larger shell, swung down over the ball to shut it.
  float swing = mix(-1.15, 1.35, uBlink);
  add(r, max(length(e) - .32, -dot(e, vec3(0., cos(swing), sin(swing)))), SKIN);

  add(r, limb(m, vec3(.29, .47, .78), vec3(.66, .35, .62), .06, .022), BROW);

  // AirPods Pro: a fat bud, and a stem that is short, thick and tipped forward.
  float pod = egg(m - POD_AT, vec3(.105, .115, .11));
  add(r, smin(pod, limb(m, POD_AT + vec3(.015, -.05, .05), POD_END, .054, .05), .05), POD);

  // The cap sits back on the head, so its edge runs high over the forehead and
  // low behind. x, v and w are the plane of that edge: across, forward, off it.
  float v = dot(h, vec3(0., .53, .85)), w = dot(h, vec3(0., .85, -.53)) - .25;
  float dome = max(egg(h - vec3(0., .27, -.08), vec3(1.08, .93, 1.05)), -w);
  dome = min(dome, length(h - vec3(0., 1.2, -.12)) - .07);
  add(r, dome - .012, CAP);
  // The peak grows out of the edge itself: its height is a multiple of how far
  // out it has got, so it meets the cap all the way round and only then bends.
  float past = length(vec2(h.x / 1.09, (v - .08) / 1.02)) - 1.;
  float sheet = abs(w - .02 + clamp(past, 0., .75) * (.12 + .95 * min(h.x * h.x, .95))) - .008;
  vec2 o = vec2(h.x / .96, (v - .78) / .98);
  float peak = max(max(sheet, (length(o) - 1.) * .95), -past - .06);
  // Halved, because the bend is steep at the sides: any bolder and a ray steps
  // clean through the peak and leaves a bite out of its corner.
  add(r, (peak - .016) * .48, BRIM);
  return r;
}

vec2 body(vec3 q) {
  vec2 r = vec2(1e3, HOODIE);
  float breath = uRoot.z;

  // --- hoodie
  float upper = length((q - vec3(0., 2.4, 0.)) * vec3(1., .85, 1.)) - 1.45 - uReach * .45;
  if (upper > .5) r.x = upper;
  else {
    vec3 t = vec3(q.x, q.y - breath * .5, q.z / .84);
    float torso = limb(t, vec3(0., 1.98, 0.), vec3(0., 2.72, 0.), .53 + breath * .3, .4) * .84;
    torso = max(torso, 1.62 - q.y);
    vec3 c = vec3(abs(q.x), q.yz);
    // A tee in the open neck. The hood's edges lie over where it stops.
    float tee = max(max(torso - .012, (c.x - (q.y - 2.6 - breath) * .8) * .78), -q.z);
    // The pocket across the belly, cut away at the slant where hands go in.
    float pocket = max(max(torso - .03, pocketEdge(q)), -q.z);
    torso = smin(torso, length(vec2(length(t.xz) - .5, q.y - 1.68)) - .055, .06);
    // The hood, thrown back: one soft roll that comes from behind the neck,
    // over the shoulders and down to a point in front, and the bag of it behind.
    vec3 h = c - vec3(0., breath, 0.);
    float hood = smin(
      limb(h, vec3(0., 3., -.4), vec3(.37, 2.95, -.1), .17, .14),
      limb(h, vec3(.37, 2.95, -.1), vec3(.29, 2.85, .24), .14, .105), .1);
    hood = smin(hood, limb(h, vec3(.29, 2.85, .24), vec3(.02, 2.62, .41), .105, .06), .08);
    hood = smin(hood, egg(h - vec3(0., 2.82, -.46), vec3(.46, .27, .2)), .14);
    hood = smin(hood, limb(h, vec3(0., 2.72, -.5), vec3(0., 2.42, -.47), .17, .07), .2);
    torso = min(smin(torso, hood, .05), pocket);
    // The arm that holds the cup, then the one that swings.
    vec3 a = foreSpace(q), g = gripSpace(q);
    float sleeves = limb(q, ${vec3(SHOULDER)} + vec3(0., breath, 0.), uBend, .19, .185);
    sleeves = smin(sleeves, limb(a, ELBOW, mix(ELBOW, WRIST, .3), .185, .16), .05);
    sleeves = min(sleeves, smin(
      limb(q, vec3(.42, 2.74 + breath, 0.), uElbow, .19, .185),
      limb(q, uElbow, mix(uElbow, uWrist, .62), .185, .15), .05));
    add(r, smin(torso, sleeves, .07), HOODIE);

    add(r, limb(q, vec3(0., 2.85, 0.), vec3(0., 3.4, .02), .24, .24), SKIN);
    add(r, tee, TEE);
    add(r, limb(h, vec3(.115, 2.71, .45), vec3(.14, 2.36, .405), .018, .018), CORD);

    float arm = limb(a, ELBOW, WRIST, .11, .085);
    // The palm lies along the cup's side, four fingers go round the front of it
    // and the thumb goes up the back, toward him.
    vec3 k = g - CUP_AT;
    float grip = egg(turnY(k - vec3(-.195, -.105, -.045), -.3), vec3(.065, .145, .115));
    grip = smin(grip, min(
      limb(k, vec3(-.215, -.07, -.07), vec3(-.215, .05, -.085), .05, .042),
      limb(k, vec3(-.215, .05, -.085), vec3(-.17, .15, -.11), .042, .034)), .04);
    float fingers = 1e3;
    for (int i = 0; i < 4; i++) {
      float n = float(i), y = -.008 - n * .067;
      // The middle one reaches furthest and the little one gives up early.
      float tip = i == 0 ? .38 : i == 1 ? .56 : i == 2 ? .42 : .08;
      float thick = i == 3 ? .032 : .037;
      fingers = min(fingers, curl(k - vec3(0., y, 0.), (tip - 1.75) * .5, (tip + 1.75) * .5, .15 + y * .12 + thick * .75, thick));
    }
    arm = smin(arm, smin(grip, fingers, .025), .06);
    vec3 hand = uHand * (q - uWrist);
    // Only the finger nearest the point is measured; the rest are its copies.
    float which = clamp(floor(hand.z / .054 + 2.), 0., 3.);
    float longer = which == 0. ? -.045 : which == 2. ? .015 : 0.;
    vec3 f = hand - vec3(0., 0., (which - 1.5) * .054);
    vec3 joint = vec3(-.012, -.235, 0.);
    float loose = min(limb(f, vec3(0., -.13, 0.), joint, .036, .034),
      limb(f, joint, vec3(-.05, -.305 - longer, 0.), .034, .028));
    loose = smin(loose, egg(hand - vec3(0., -.1, 0.), vec3(.062, .12, .1)), .03);
    loose = smin(loose, limb(hand, vec3(-.01, -.07, .06), vec3(-.04, -.17, .14), .04, .031), .03);
    arm = min(arm, smin(limb(q, mix(uElbow, uWrist, .5), uWrist, .1, .075), loose, .05));
    add(r, arm, SKIN);

    vec3 w = a - mix(ELBOW, WRIST, .78);
    vec3 along = normalize(WRIST - ELBOW);
    add(r, max(length(w - along * dot(w, along)) - .134, abs(dot(w, along)) - .066), STRAP);
    // Apple Watch Ultra: a slab of titanium with a flat crystal standing proud
    // of it, the crown behind its guard and the action button opposite.
    vec3 u = watchSpace(q);
    float watch = slab(u, vec3(.105, .12, .042), .04);
    watch = min(watch, slab(u - vec3(0., 0., .012), vec3(.088, .103, .04), .03));
    watch = smin(watch, slab(u - vec3(.108, .02, 0.), vec3(.02, .066, .03), .016), .015);
    watch = min(watch, max(length(u.yz - vec2(.036, .0)) - .031, abs(u.x - .12) - .021));
    watch = min(watch, slab(u - vec3(-.108, 0., 0.), vec3(.012, .042, .017), .01));
    add(r, watch, WATCH);

    float girth = .15 + k.y * .12;
    float cup = max(length(k.xz) - girth, abs(k.y) - .29) * .95;
    cup = min(cup, max(length(k.xz) - .2, abs(k.y - .24) - .022) - .008);
    cup = min(cup, max(length(k.xz) - .165, abs(k.y - .3) - .045) - .01);
    add(r, cup, CUP);
  }

  // --- legs
  float lower = q.y - 1.9;
  if (lower > .5) { add(r, lower, PANTS); return r; }
  vec3 hip = vec3(.23, ${HIP.toFixed(2)}, 0.);
  float legs = min(
    smin(limb(q, hip * vec3(-1., 1., 1.), uKnee[0], .285, .225), limb(q, uKnee[0], mix(uAnkle[0], uKnee[0], .4), .225, .185), .06),
    smin(limb(q, hip, uKnee[1], .285, .225), limb(q, uKnee[1], mix(uAnkle[1], uKnee[1], .4), .225, .185), .06));
  legs = smin(legs, egg(q - vec3(0., 1.68, 0.), vec3(.5, .24, .4)), .12);
  add(r, legs, PANTS);
  for (int i = 0; i < 2; i++) {
    vec3 f = footSpace(q, i, i == 0 ? -1. : 1.);
    add(r, limb(f, vec3(0., .2, 0.), vec3(0., -.2, 0.), .12, .11), SOCK);
    float shoe = egg(f - vec3(0., -.26, .1), vec3(.175, .17, .33));
    shoe = smin(shoe, egg(f - vec3(0., -.17, -.04), vec3(.15, .13, .16)), .08);
    add(r, max(shoe, -.36 - f.y), SHOE);
  }
  return r;
}

vec2 map(vec3 p) {
  vec3 q = bodySpace(p);
  vec2 r = body(q);
  vec2 h = head(headSpace(q));
  return h.x < r.x ? h : r;
}

vec3 normal(vec3 p) {
  // Four samples in a loop and not written out: unrolled by hand, this is four
  // more copies of him for the driver to compile.
  vec3 n = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec3 e = i == 0 ? vec3(1., -1., -1.) : i == 1 ? vec3(-1., -1., 1.) : i == 2 ? vec3(-1., 1., -1.) : vec3(1.);
    n += e * map(p + e * .003).x;
  }
  return normalize(n);
}

// Even steps, not steps sized by the distance found: those land differently for
// neighbouring pixels, and every difference is a contour line on his cheek. The
// far end fades out so that neither the last step nor the bounds in head() and
// body(), which answer .5 for "far", can draw an edge of their own. The start is dithered, or the peak, which is
// thinner than a step, comes out with a serrated shadow.
float shadow(vec3 p, vec3 l) {
  float s = 1.;
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  for (int i = 0; i < 40; i++) {
    float t = .03 + (float(i) + dither) * .034;
    float d = map(p + l * t).x;
    s = min(s, 4.5 * d / t + smoothstep(.85, 1.35, t));
    if (s < .005) break;
  }
  return smoothstep(0., 1., s);
}

float line(float d, float w) { return 1. - smoothstep(w, w + .014, abs(d)); }

// Three stripes down the outside of each leg, as on the tracksuit bottoms. They
// sit a little forward of the seam, or from the front there would be none to see.
float stripes(vec3 q) {
  float side = q.x < 0. ? -1. : 1., near = 1e3;
  vec3 hip = vec3(side * .23, ${HIP.toFixed(2)}, 0.), knee, ankle;
  for (int i = 0; i < 2; i++) {
    // The leg the point is on, not the half of him: at a run they cross over.
    float s = i == 0 ? -1. : 1.;
    vec3 h = vec3(s * .23, ${HIP.toFixed(2)}, 0.);
    float d = min(limb(q, h, uKnee[i], .285, .225), limb(q, uKnee[i], uAnkle[i], .225, .16));
    if (d < near) { near = d; side = s; hip = h; knee = uKnee[i]; ankle = uAnkle[i]; }
  }
  vec3 thigh = knee - hip, shin = ankle - knee;
  float a = clamp(dot(q - hip, thigh) / dot(thigh, thigh), 0., 1.);
  float b = clamp(dot(q - knee, shin) / dot(shin, shin), 0., 1.);
  vec3 u = q - hip - thigh * a, l = q - knee - shin * b;
  // Handed from one bone to the other over the knee, so they bend and don't break.
  float k = smoothstep(-.12, .12, length(u) - length(l));
  vec3 off = mix(u, l, k);
  vec3 down = normalize(mix(normalize(thigh), normalize(shin), k));
  vec3 ahead = normalize(cross(down, vec3(1., 0., 0.)));
  vec2 o = vec2(off.x * side, dot(off, ahead));
  float across = (atan(o.y, o.x) - .72) * length(o);
  return line(abs(abs(across) - .041) - .041, .015) * step(q.y, 1.66); // None above the hem
}

// Colour, and how glossy it is.
vec4 paint(vec3 p, float id) {
  vec3 q = bodySpace(p);
  if (id == SKIN) {
    vec3 c = vec3(.96, .775, .7);
    vec3 h = headSpace(q);
    if (h.z > .3 && q.y > 3.1) {
      float smile = line(h.y + .54 - h.x * h.x * 1.6, .012) * (1. - smoothstep(.13, .17, abs(h.x)));
      c = mix(c, vec3(.7, .42, .4), smile);
      float blush = length((vec2(abs(h.x), h.y) - vec2(.62, -.36)) * vec2(1., 1.3));
      c = mix(c, vec3(.95, .6, .57), .4 * (1. - smoothstep(.05, .28, blush)));
      float nostril = length((vec2(abs(h.x), h.y) - vec2(.05, -.3)) * vec2(1., 1.7));
      c = mix(c, vec3(.76, .52, .49), .8 * (1. - smoothstep(.02, .04, nostril)));
    }
    return vec4(c, .18);
  }
  if (id == EYE) {
    vec3 h = headSpace(q);
    vec3 e = normalize(h - vec3(sign(h.x) * .5, .0, .6));
    vec3 g = turnY(e, uGaze.x);
    g = turnX(g, uGaze.y);
    float a = acos(clamp(g.z, -1., 1.));
    vec3 c = vec3(.97);
    c = mix(vec3(.26, .5, .49), c, smoothstep(.64, .67, a));
    c = mix(vec3(.47, .7, .71) * (1.1 - .25 * smoothstep(-.3, .4, g.y)), c, smoothstep(.55, .58, a));
    c = mix(vec3(.02), c, smoothstep(.37, .4, a));
    c = mix(vec3(1.), c, smoothstep(.13, .155, length(g.xy - vec2(-.13, .16))));
    return vec4(c, 1.);
  }
  if (id == BROW) return vec4(.56, .44, .31, .05);
  if (id == CAP) {
    vec3 h = headSpace(q);
    float seam = min(abs(h.x), min(abs(h.x * .5 + h.z * .87 + .07), abs(h.x * .5 - h.z * .87 - .07)));
    if (dot(h, vec3(0., .85, -.53)) < .25) seam = 1.; // None on the inside
    return vec4(vec3(.1, .095, .1) * mix(.45, 1., smoothstep(.006, .02, seam)), .12);
  }
  if (id == BRIM) return vec4(.1, .094, .092, .1);
  if (id == HOODIE) {
    vec3 c = vec3(.13, .123, .13);
    // The hem is knitted in ribs.
    if (q.y < 1.74) c *= .72 + .22 * sin(atan(q.x, q.z / .84) * 46.);
    // Stitching round the pocket: black on black, its edge alone does not show.
    float inside = pocketEdge(q);
    if (q.z > .2 && abs(q.x) < .42) c += .1 * line(inside + .035, .004) + .05 * line(inside, .006);
    return vec4(c, .06);
  }
  if (id == TEE) return vec4(.86, .85, .84, .05);
  if (id == PANTS) return vec4(mix(vec3(.092, .088, .096), vec3(.93), stripes(q)), .05);
  if (id == SOCK) return vec4(1., .4, .03, .08);
  if (id == POD) {
    vec3 h = headSpace(q);
    vec3 m = vec3(abs(h.x), h.yz);
    vec3 c = vec3(1.08);
    // The black mesh over the outer microphone, turned out and a little up.
    vec3 o = normalize(m - POD_AT);
    vec3 out_ = normalize(vec3(.5, .42, .76));
    vec3 across = normalize(cross(out_, vec3(0., 1., 0.)));
    vec2 vent = vec2(dot(o, across), dot(o, cross(across, out_)));
    float mesh = length(vent * vec2(1., 1.9));
    if (m.y > -.2 && dot(o, out_) > 0.) c = mix(vec3(.05), c, smoothstep(.5, .58, mesh));
    // And down the stem: the pressed flat you squeeze, then the metal contact.
    vec3 axis = normalize(POD_END - POD_AT);
    float down = dot(m - POD_END, axis);
    vec3 off = m - POD_END - axis * down;
    if (down > -.13 && down < -.035 && off.z > 0.) c *= mix(.72, 1., smoothstep(.01, .02, abs(off.x)));
    if (down > .012) c = vec3(.62, .63, .66);
    return vec4(c, .9);
  }
  // The Alpine loop, woven, in the orange of his socks.
  if (id == STRAP) return vec4(vec3(1., .42, .06) * (.82 + .18 * sin(foreSpace(q).y * 190.)), .05);
  if (id == WATCH) {
    vec3 u = watchSpace(q);
    vec3 c = vec3(.6, .57, .53);
    vec3 orange = vec3(1., .42, .05);
    if (u.x < -.11) c = orange;
    if (u.x > .131 && length(u.yz - vec2(.036, 0.)) > .021) c = orange;
    vec2 f = u.xy;
    if (u.z > .043 && max(abs(f.x) - .08, abs(f.y) - .094) < 0.) {
      c = vec3(.025);
      float far = length(f);
      float hour = abs(fract(atan(f.x, f.y) / 6.2831853 * 12. + .5) - .5) * far;
      if (far > .058 && far < .073 && hour < .05 * far) c = vec3(.92);
      // Ten past ten, as on every watch that has ever been photographed.
      vec2 a = vec2(-.031, .021), b = vec2(.045, .03), s = vec2(.01, -.062);
      float ha = length(f - a * clamp(dot(f, a) / dot(a, a), 0., 1.));
      float hb = length(f - b * clamp(dot(f, b) / dot(b, b), 0., 1.));
      float hs = length(f - s * clamp(dot(f, s) / dot(s, s), 0., 1.));
      if (min(ha, hb) < .006) c = vec3(.97);
      if (hs < .0035 || far < .008) c = orange;
    }
    return vec4(c, 1.);
  }
  if (id == CORD) return vec4(q.y < 2.41 ? vec3(.62) : vec3(.3), .3);
  if (id == CUP) {
    vec3 k = gripSpace(q) - CUP_AT;
    vec3 c = vec3(.96, .95, .94);
    if (k.y < .1 && k.y > -.16) {
      c = vec3(.47, .35, .27);
      c = mix(vec3(.1, .36, .25), c, smoothstep(.07, .08, length(k.xy - vec2(.04, -.02))));
    }
    if (k.y > .21) c = vec3(.88);
    return vec4(c, .35);
  }
  // Shoes: a white sole with a dark line in it, the stripe and the laces.
  float left = step(q.x, 0.);
  vec3 f = left > .5 ? footSpace(q, 0, -1.) : footSpace(q, 1, 1.);
  vec3 c = vec3(.06, .058, .064);
  float wave = line(f.y + .215 + .045 * sin(f.z * 13. + .4), .012) * step(.07, abs(f.x)) * step(-.12, f.z) * step(f.z, .26);
  float laces = line(fract(f.z * 16.) / 16. - .03, .008) * step(abs(f.x), .062) * step(.09, f.z) * step(f.z, .25) * step(-.2, f.y);
  c = mix(c, vec3(.95), max(wave, laces));
  if (f.y < -.285) c = abs(f.y + .31) < .007 ? vec3(.08) : vec3(.94);
  return vec4(c, .2);
}

vec3 shade(vec3 p, float id) {
  vec3 n = normal(p);
  vec3 sun = normalize(vec3(-.5, .62, .75));
  vec4 m = paint(p, id);
  float key = max(dot(n, sun), 0.);
  if (key > 0.) key *= shadow(p + n * .035, sun);

  float open = 0.;
  for (int i = 1; i <= 4; i++) {
    float s = float(i) * .07;
    open += (s - map(p + n * s).x) / float(i);
  }
  open = clamp(1. - open * 1.5, 0., 1.);

  float sky = .5 + .5 * n.y;
  vec3 dawn = mix(uRose, uCoral, clamp(.5 + p.x * .7, 0., 1.));
  // The planet throws its own colour back up at him, more the lower you look.
  float bounce = max(-n.y * .7 + .3, 0.) * exp(-max(p.y, 0.) * .55);
  vec3 c = m.rgb * (mix(vec3(.5, .47, .52), vec3(.68, .68, .73), sky) * open
    + key * vec3(.6, .55, .48));
  c += (m.rgb + .05) * dawn * bounce * .8 * open;

  float edge = 1. - max(n.z, 0.);
  // Cloth catches light at a glancing angle; it is what keeps black readable.
  c += vec3(.16, .15, .17) * pow(edge, 2.) * (.35 + .65 * sky) * open * (1. - m.a) * .8;
  // And the dawn is behind him.
  float rim = pow(edge, 3.5) * (.4 + .6 * smoothstep(-.4, .7, abs(n.x) + n.y * .5));
  c += dawn * rim * mix(.4, 1.05, uDark) * mix(1., .55, smoothstep(0., 5.5, p.y)) * (.35 + .65 * open);

  vec3 mid = normalize(sun + vec3(0., 0., 1.));
  float sp = max(dot(n, mid), 0.);
  c += (pow(sp, 60.) * .55 + pow(sp, 12.) * .1) * m.a * (.3 + .7 * key);
  return c;
}

// One ray: how deep it went, what it met, and how much of the ray that is. One
// that only grazed him still belongs to him in part.
vec3 trace(vec2 s, float px) {
  // Nothing of him is out here, so nothing is marched.
  if (abs(s.x) > 1.95 && s.y > 2.) return vec3(0.);
  float t = 0.;
  vec3 best = vec3(0., 0., 1e3);
  for (int i = 0; i < 72; i++) {
    vec2 r = map(vec3(s, 2.4 - t));
    if (r.x < best.z) best = vec3(t, r.y, r.x);
    if (r.x < px * .15) return vec3(t, r.y, 1.);
    t += r.x * .92;
    if (t > 4.6) break;
  }
  return vec3(best.xy, 1. - smoothstep(px * .15, px * .7, best.z));
}

void main() {
  float unit = uSize.y / ${TALL.toFixed(1)};
  float px = 1. / unit;
  vec2 s = vec2((gl_FragCoord.x - uSize.x * .5) * px, gl_FragCoord.y * px - ${BELOW.toFixed(2)});

  // Four rays to a pixel, but not four times the light: they are sorted into
  // what is in front and what shows past it, and each of the two is lit once.
  // Finding a surface is cheap and shading it is not, and a pixel holding more
  // than two surfaces is too rare to be worth a third.
  vec3 one = vec3(0.), two = vec3(0.);
  vec2 atOne = s, atTwo = s;
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(-.125, -.375) : i == 1 ? vec2(.375, -.125) : i == 2 ? vec2(-.375, .125) : vec2(.125, .375);
    vec2 at = s + o * px;
    vec3 r = trace(at, px);
    if (r.z < .004) continue;
    if (one.z == 0.) { one = r; atOne = at; }
    else if (r.y == one.y && abs(r.x - one.x) < .1) one.z += r.z;
    else {
      if (two.z == 0.) { two.xy = r.xy; atTwo = at; }
      two.z += r.z;
    }
  }

  float ground = exp(-(s.x * s.x) / (.42 + uRoot.y) - s.y * s.y / .006) * .5 / (1. + uRoot.y * 5.);
  vec4 color = vec4(vec3(.12, .02, .05) * ground, ground);
  float cover = (one.z + two.z) * .25;
  if (cover > .003) {
    vec3 c = clamp(shade(vec3(atOne, 2.4 - one.x), one.y), 0., 1.) * one.z;
    if (two.z > 0.) c += clamp(shade(vec3(atTwo, 2.4 - two.x), two.y), 0., 1.) * two.z;
    color = vec4(c * .25, cover) + color * (1. - cover);
  }
  gl_FragColor = color;
}`;

const canvas = document.querySelector<HTMLCanvasElement>(".figure-canvas");
const gl = canvas?.getContext("webgl", {
  alpha: true,
  antialias: false,
  premultipliedAlpha: true,
});

if (canvas && gl) void start(canvas, gl);
else report("figure", false);

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(Math.max(v, lo), hi);

/** Moves `from` toward `to` by the same share of the way per second whatever
    the frame rate. */
const ease = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt));

// The shader's own turns, for working out here where a joint ends up there.
const turnX = ([x, y, z]: Vec, a: number): Vec => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x, c * y - s * z, s * y + c * z];
};
const turnY = ([x, y, z]: Vec, a: number): Vec => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c * x - s * z, y, s * x + c * z];
};
const turnZ = ([x, y, z]: Vec, a: number): Vec => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c * x + s * y, -s * x + c * y, z];
};
const add = (a: Vec, b: Vec, k = 1): Vec => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec) => add([0, 0, 0], a, 1 / Math.hypot(...a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => k * k * (3 - 2 * k);

/** Which way a bone points: `out` to the side, then `forward` from hanging
    straight down through level to up. */
const limb = (out: number, forward: number): Vec => [
  Math.sin(out),
  -Math.cos(out) * Math.cos(forward),
  Math.cos(out) * Math.sin(forward),
];

/** Where the elbow goes when the shoulder stays and the wrist is `wrist`,
    bending toward `pole`. */
function bend(wrist: Vec, pole: Vec): Vec {
  const upper = Math.hypot(...add(ELBOW, SHOULDER, -1));
  const fore = Math.hypot(...add(WRIST, ELBOW, -1));
  const reach = add(wrist, SHOULDER, -1);
  const far = Math.min(Math.hypot(...reach), upper + fore - 0.001);
  const to = unit(reach);
  const along = (upper * upper - fore * fore + far * far) / (2 * far);
  const off = Math.sqrt(Math.max(upper * upper - along * along, 0));
  const side = unit(add(pole, to, -dot(pole, to)));
  return add(add(SHOULDER, to, along), side, off);
}

/** The shortest turn that takes direction `a` to `b`, by columns. */
function turnBetween(a: Vec, b: Vec): Mat {
  const v: Vec = [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const c = dot(a, b);
  const k = 1 / (1 + c);
  const [x, y, z] = v;
  return [
    c + x * x * k, x * y * k + z, x * z * k - y,
    x * y * k - z, c + y * y * k, y * z * k + x,
    x * z * k + y, y * z * k - x, c + z * z * k,
  ];
}

async function start(canvas: HTMLCanvasElement, gl: WebGLRenderingContext) {
  const p = await program(gl, VERTEX, FRAGMENT);
  if (!p) return report("figure", false);
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const a = gl.getAttribLocation(p, "a");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);

  const at = (name: string) => gl.getUniformLocation(p, name);
  const u = {
    size: at("uSize"),
    root: at("uRoot"),
    head: at("uHead"),
    gaze: at("uGaze"),
    blink: at("uBlink"),
    knee: at("uKnee"),
    ankle: at("uAnkle"),
    toe: at("uToe"),
    elbow: at("uElbow"),
    wrist: at("uWrist"),
    bend: at("uBend"),
    fore: at("uFore"),
    cup: at("uCup"),
    hand: at("uHand"),
    reach: at("uReach"),
    dark: at("uDark"),
  };
  gl.uniform3fv(at("uRose"), token("--accent-start"));
  gl.uniform3fv(at("uCoral"), token("--accent-end"));
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");

  const full = Math.min(window.devicePixelRatio || 1, MAX_SCALE);
  let scale = full;
  function measure() {
    scale = full * quality.factor * Math.min(quality.zoom, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * scale));
    const h = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  // --- where he is looking. The drawing has its face a little to one side, and
  // that is where his goes when nothing holds it.
  const REST = { yaw: -0.14, pitch: 0.02 };
  const look = { yaw: REST.yaw, pitch: REST.pitch };
  const head = { ...look };
  const eyes = { ...look };

  // --- what he is doing
  let clock = 0;
  let blinkAt = 2.4;
  let stride = 0; // Phase of the run
  let run = 0; // 0 standing, 1 flat out
  let facing = 0; // Body yaw
  let heading = -1;
  let hop = 0; // Height, and the speed it is changing at
  let hopSpeed = 0;
  let fling = 0; // The arms in a hop: 0 down, 1 thrown up, and past either end
  let flingSpeed = 0;
  let sipAt = 5; // When he next fancies some coffee, and how it is going
  let raised = 0;
  let tipped = 0;

  function draw() {
    const breath = Math.sin(clock * 1.7) * 0.012 * (1 - run);

    const knees = new Float32Array(6);
    const ankles = new Float32Array(6);
    const toes = new Float32Array(2);
    let lowest = Infinity;
    for (const i of [0, 1]) {
      const side = i === 0 ? -1 : 1;
      const phase = stride + i * Math.PI;
      const tuck = clamp(hop * 1.2, 0, 0.5);
      const thigh = run * (0.8 * Math.sin(phase) + 0.18) + tuck;
      // Bent while it swings forward, straight while it is under him.
      const bend = run * (0.25 + 1.15 * Math.max(0, Math.cos(phase))) + tuck * 2;
      const spread = 0.07 * (1 - run * 0.8);
      const knee = [
        side * (0.23 + spread),
        HIP - Math.cos(thigh) * THIGH,
        Math.sin(thigh) * THIGH,
      ];
      const ankle = [
        side * (0.23 + spread * 2),
        knee[1]! - Math.cos(thigh - bend) * SHIN,
        knee[2]! + Math.sin(thigh - bend) * SHIN,
      ];
      knees.set(knee, i * 3);
      ankles.set(ankle, i * 3);
      toes[i] = (thigh - bend) * 0.8;
      lowest = Math.min(lowest, ankle[1]!);
    }
    // Whichever foot is lower is the one on the ground.
    const lift =
      HIP - THIGH - SHIN - lowest + run * 0.07 * Math.abs(Math.sin(stride)) + hop;

    // The free arm goes with the leg across from it, which is the first one.
    // Running shuts the elbow, and shuts it further as the hand comes forward;
    // a hop throws the whole arm out to the side, hand up, for balance.
    const swing = Math.sin(stride) * run;
    const out = mix(0.43 - run * 0.16, 1.15, fling);
    const forward = mix(-0.03 - run * 0.12 + swing * 0.75, 0.05, fling);
    const flex = mix(0.35 + run * 1.15 + swing * 0.3, 2.35, fling);
    const across = mix(-0.2 - run * 0.1, 0.8, fling);
    const elbow = add(FREE_SHOULDER, limb(out, forward), UPPER_ARM);
    elbow[1] += breath;
    const fore = limb(across, forward + flex);
    const wrist = add(elbow, fore, FOREARM);

    // Shut and open again inside a sixth of a second.
    const since = clock - blinkAt;
    const blink = since > 0 ? Math.sin(clamp(since / 0.17, 0, 1) * Math.PI) : 0;

    // To drink he turns to the cup, not the cursor, and tips his head back.
    const lift01 = smooth(raised);
    const tip = smooth(tipped);
    const yaw = mix(clamp(head.yaw - facing, -1.1, 1.1), -0.12, lift01);
    const pitch = mix(head.pitch - run * 0.06, 0.02 + tip * 0.2, lift01);
    const roll = mix(-0.05 * (1 - run) + head.yaw * 0.08, 0, lift01);

    // The near edge of the lid goes to his lips, wherever the head has put
    // them; hand, wrist and elbow follow from that.
    const tilt = lift01 * 0.12 + tip * 0.75;
    let lips: Vec = [0, 0.8 - 0.5, 0.79];
    lips = turnY(turnX(turnZ(lips, -roll), -pitch), -yaw);
    lips = add(lips, [0, 3.2 + breath, 0]);
    const there = add(lips, turnX([0, 0.345, -0.13], -tilt), -1);
    // Running, the cup gives against the bob of the body so the coffee stays
    // level; in a hop it goes up with the other arm. It never tips.
    const low = 1 - lift01;
    const float = (-0.035 * run * Math.cos(stride * 2) + 0.16 * fling) * low;
    const cup: Vec = [
      mix(CUP[0], there[0], lift01),
      mix(CUP[1], there[1], lift01) + float,
      mix(CUP[2] - swing * 0.06, there[2], lift01) + Math.sin(lift01 * Math.PI) * 0.1,
    ];
    const grip = add(cup, turnX(add(WRIST, CUP, -1), -tilt));
    const hang = add(ELBOW, SHOULDER, -1);
    const joint = bend(grip, [
      mix(hang[0], -0.75, lift01),
      mix(hang[1], -0.6, lift01),
      mix(hang[2], 0, lift01),
    ]);

    gl.uniform3fv(u.bend, joint);
    gl.uniformMatrix3fv(
      u.fore,
      false,
      turnBetween(unit(add(grip, joint, -1)), unit(add(WRIST, ELBOW, -1))),
    );
    gl.uniform4f(u.cup, ...cup, tilt);
    gl.uniform1f(u.reach, clamp(Math.max(lift01, fling), 0, 1.3));

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.size, canvas.width, canvas.height);
    gl.uniform3f(u.root, facing, lift, breath);
    gl.uniform3f(u.head, yaw, pitch, roll);
    gl.uniform2f(
      u.gaze,
      clamp((eyes.yaw - head.yaw) * 1.4 + eyes.yaw * 0.45, -0.5, 0.5),
      clamp((eyes.pitch - head.pitch) * 1.4 + eyes.pitch * 0.5, -0.4, 0.4),
    );
    gl.uniform1f(u.blink, Math.max(blink, tip * 0.62));
    gl.uniform3fv(u.knee, knees);
    gl.uniform3fv(u.ankle, ankles);
    gl.uniform1fv(u.toe, toes);
    gl.uniform3fv(u.elbow, elbow);
    gl.uniform3fv(u.wrist, wrist);
    // Thrown up, the hand also turns its palm to whoever poked him.
    const [a, b, c, d, e, f, g, h, i] = turnBetween(fore, [0, -1, 0]);
    const palm = fling * 1.2;
    gl.uniformMatrix3fv(u.hand, false, [
      ...turnY([a, b, c], palm),
      ...turnY([d, e, f], palm),
      ...turnY([g, h, i], palm),
    ]);
    gl.uniform1f(u.dark, scheme.matches ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let visible = true;
  let alive = true;
  let frame = 0;
  let before = 0;

  function tick(now: number) {
    frame = 0;
    const gap = before ? now - before : 16;
    before = now;
    const dt = Math.min(gap / 1000, 0.05);
    pace(now);

    clock += dt;
    if (clock - blinkAt > 0.17) {
      // Now and then twice in a row, the way people do.
      blinkAt =
        clock + (Math.random() < 0.18 ? 0.12 : 2.2 + Math.random() * 3.6);
    }

    // The ground goes one way, so he goes the other.
    const speed = Math.abs(world.speed);
    if (speed > 0.25) heading = world.speed > 0 ? -1 : 1;
    run = ease(run, clamp((speed - 0.2) / 1.1, 0, 1), 7, dt);
    stride += dt * (7 + Math.min(speed, 4) * 2.2) * (run > 0.02 ? 1 : 0);
    facing = ease(facing, heading * run * 1.05 + look.yaw * 0.22, 7, dt);

    const yaw = run > 0.3 ? look.yaw * 0.4 + heading * 0.6 : look.yaw;
    eyes.yaw = ease(eyes.yaw, yaw, 16, dt);
    eyes.pitch = ease(eyes.pitch, look.pitch, 16, dt);
    head.yaw = ease(head.yaw, yaw, 6, dt);
    head.pitch = ease(head.pitch, look.pitch, 6, dt);

    if (hop > 0 || hopSpeed > 0) {
      hop += hopSpeed * dt;
      hopSpeed -= 13 * dt;
      if (hop <= 0) hop = hopSpeed = 0;
    }

    // On a spring and not tied to his height, so the arms fly up as he leaves
    // the ground, are still up as he lands, and drop a little too far after.
    flingSpeed += ((hop > 0 ? 1 : 0) - fling) * 190 * dt;
    flingSpeed *= Math.exp(-15 * dt);
    fling += flingSpeed * dt;

    // Up, tip, swallow, and back the way it came. Being poked or having to run
    // puts the cup down early, and nobody starts a sip while running.
    const busy = run > 0.05 || hop > 0;
    const since = clock - sipAt;
    if (since > 0 && (busy || since > 2.6)) sipAt = clock + 12 + Math.random() * 12;
    const sipping = clock > sipAt;
    const hurry = busy ? 2.5 : 1;
    tipped = clamp(
      tipped + (sipping && raised > 0.85 ? dt / 0.45 : (-dt / 0.4) * hurry),
      0,
      1,
    );
    raised = clamp(
      raised + (sipping ? dt / 0.95 : tipped < 0.5 ? (-dt / 0.95) * hurry : 0),
      0,
      1,
    );

    draw();
    wake();
  }

  function wake() {
    if (!alive) return;
    if (prefersReducedMotion) draw();
    else if (visible && !document.hidden) frame ||= requestAnimationFrame(tick);
  }
  function halt() {
    cancelAnimationFrame(frame);
    frame = 0;
    before = 0;
  }

  measure();
  draw();
  report("figure", true);
  wake();

  quality.onChange.push(measure);
  new ResizeObserver(() => {
    measure();
    if (alive) draw();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
    if (visible) wake();
    else halt();
  }).observe(canvas);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) halt();
    else wake();
  });
  scheme.addEventListener("change", () => alive && draw());
  canvas.addEventListener("webglcontextlost", () => {
    alive = false;
    halt();
    report("figure", false);
  });

  if (prefersReducedMotion) return;

  document.addEventListener(
    "pointermove",
    (e) => {
      const box = canvas.getBoundingClientRect();
      const unit = box.height / TALL;
      // From his eyes, which are four units up.
      const dx = e.clientX - (box.left + box.width / 2);
      const dy = box.bottom - (BELOW + 4) * unit - e.clientY;
      // As if the cursor were a little way in front of him.
      const depth = unit * 7;
      look.yaw = clamp(Math.atan2(dx, depth), -0.75, 0.75);
      look.pitch = clamp(Math.atan2(dy, depth) * 0.8, -0.42, 0.32);
    },
    { passive: true },
  );
  const settle = () => Object.assign(look, REST);
  document.addEventListener("pointerleave", settle);
  window.addEventListener("blur", settle);

  canvas.addEventListener("pointerdown", () => {
    if (hop === 0) hopSpeed = 3.3;
  });
}
