/**
 * Draws the coastline the home page's planet is modelled from.
 *
 *   bun scripts/home/land-sdf.ts
 *
 * The output is src/assets/planet-land.webp and is committed: this runs when
 * the map should change, not on every build. The source is Natural Earth's
 * 1:50m land, which is public domain.
 *
 * What it writes is not a picture of land but the distance to the nearest
 * coast, positive inland, in degrees of arc. A plain black-and-white mask at
 * this size would give the shader a staircase for a coastline; a distance is
 * smooth across the shore, so the shader can cut a clean edge at any zoom and
 * read a bevel, a shadow and a beach out of the same number.
 */
import sharp from "sharp";

const SOURCE =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_land.geojson";
const OUT = new URL("../../src/assets/planet-land.webp", import.meta.url)
  .pathname;

const W = 1024; // Power of two, which is what lets WebGL 1 wrap it in longitude
const H = 512;
const RANGE = 3; // Degrees either side of the coast; the shader has the same

type Ring = [number, number][];
const land = (await (await fetch(SOURCE)).json()) as {
  features: {
    geometry:
      | { type: "Polygon"; coordinates: Ring[] }
      | { type: "MultiPolygon"; coordinates: Ring[][] };
  }[];
};

const path = land.features
  .flatMap(({ geometry: g }) =>
    g.type === "Polygon" ? g.coordinates : g.coordinates.flat(),
  )
  .map(
    (ring) =>
      "M" +
      ring
        .map(
          ([lon, lat]) =>
            `${(((lon + 180) / 360) * W).toFixed(2)} ${(((90 - lat) / 180) * H).toFixed(2)}`,
        )
        .join("L") +
      "Z",
  )
  .join("");

const mask = await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%"/><path fill="#fff" fill-rule="evenodd" d="${path}"/></svg>`,
  ),
)
  .extractChannel(0)
  .raw()
  .toBuffer();

const step = 180 / H;
const out = Buffer.alloc(W * H);
for (let y = 0; y < H; y++) {
  // A degree of longitude shrinks toward the poles, and the Arctic is the part
  // of this planet that sits on its horizon.
  const squeeze = Math.max(Math.cos(((90 - (y + 0.5) * step) * Math.PI) / 180), 0.08);
  const reachY = Math.ceil(RANGE / step);
  const reachX = Math.ceil(RANGE / step / squeeze);
  for (let x = 0; x < W; x++) {
    const inside = mask[y * W + x] > 127;
    let best = RANGE;
    for (let dy = -reachY; dy <= reachY; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= H || Math.abs(dy) * step >= best) continue;
      for (let dx = -reachX; dx <= reachX; dx++) {
        const d = Math.hypot(dy, dx * squeeze) * step;
        if (d >= best) continue;
        const value = mask[yy * W + ((x + dx + W) % W)];
        if (value > 127 !== inside) best = d;
      }
    }
    // Half a texel back, because the coast lies between two of them.
    const signed = (inside ? 1 : -1) * Math.max(best - step / 2, 0);
    out[y * W + x] = Math.round((signed / RANGE) * 127 + 128);
  }
}

const { size } = await sharp(out, { raw: { width: W, height: H, channels: 1 } })
  .blur(0.7)
  .webp({ quality: 82, effort: 6 })
  .toFile(OUT);
console.log(`${OUT}: ${(size / 1024).toFixed(1)} KB`);
