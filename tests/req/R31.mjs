// R31 (H1, DESIGN_V2 4.5): the v2 hero car asset. assets/cars/hero_v2.glb carries every part the game reads (names and hinge pivots in node extras), is under 70K triangles
// and 12 MB, has one texture at most 2048, is credited; AND game/src/car/models.js, unchanged, builds it (every part, the pivots it was given, the car's real length).
// The plant sends the dev page's loader to the old sedan instead: the part names are the same, the pivots and the length are not.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NEED = ['body', 'hood', 'trunk', 'bumper_F', 'bumper_R', 'door_FL', 'door_FR', 'door_RL', 'door_RR', 'glass_FL', 'glass_FR', 'glass_RL', 'glass_RR', 'glass_front', 'glass_rear', 'light_FL', 'light_FR', 'light_RL', 'light_RR', 'mirror_L', 'mirror_R',
  'tire_FL', 'tire_FR', 'tire_RL', 'tire_RR', 'caliper_FL', 'caliper_FR', 'caliper_RL', 'caliper_RR'];
function readGlb(f) { const b = fs.readFileSync(f); const n = b.readUInt32LE(12); return { json: JSON.parse(b.slice(20, 20 + n).toString()), bytes: b.length }; }
// the texture budget (H1 round 1): every image's size from its own header; GPU memory = RGBA8 with mips counted once (w*h*4*4/3); under 16 MB in all, the file under 4 MB, no image over 1024 on a side
function dims(buf, mime) {
  if (mime === 'image/png') return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (mime === 'image/webp') { const t = buf.toString('ascii', 12, 16);
    if (t === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
    if (t === 'VP8L') { const v = buf.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
    return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff]; }
  for (let i = 2; i < buf.length;) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1]; if (m >= 0xc0 && m <= 0xc3) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]; i += 2 + buf.readUInt16BE(i + 2); }
  return [0, 0];
}
export function textureBudget(file) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + n).toString()), bin = b.slice(20 + n + 8);
  let gpuMB = 0, maxSide = 0;
  for (const im of j.images || []) { const v = j.bufferViews[im.bufferView]; const [w, h] = dims(bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), im.mimeType); gpuMB += w * h * 4 * 4 / 3 / 1048576; maxSide = Math.max(maxSide, w, h); }
  return { images: (j.images || []).length, gpuMB: +gpuMB.toFixed(2), maxSide, fileMB: +(b.length / 1e6).toFixed(2), ok: gpuMB < 16 && b.length < 4e6 && maxSide <= 1024 };
}
export default {
  id: 'R31', owner: 'H1',
  plant: { file: 'game/pages/car/hero_v2.html', find: "model: OLD ? 'saloon' : 'hero_v2'", replace: "model: 'saloon'   /* PLANT: the old sedan is the hero */" },
  async run({ baseUrl, page }) {
    const { json: j, bytes } = readGlb(path.join(ROOT, 'assets/cars/hero_v2.glb'));
    const ex = {}; for (const n of j.nodes) if (n.extras && n.extras.part_name) ex[n.extras.part_name] = n.extras.chassis_pivot;
    const missing = NEED.filter((n) => !ex[n] || ex[n].length !== 3);
    let tris = 0; for (const m of j.meshes) for (const p of m.primitives) tris += (p.indices !== undefined ? j.accessors[p.indices].count : j.accessors[p.attributes.POSITION].count) / 3;
    const tex = textureBudget(path.join(ROOT, 'assets/cars/hero_v2.glb')); const texBig = !tex.ok;
    const credit = /Generic Sedan Car/.test(fs.readFileSync(path.join(ROOT, 'CREDITS.md'), 'utf8')) && fs.existsSync(path.join(ROOT, 'vendor/hero_src/LICENSE.txt'));
    const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/cars/hero_v2.meta.json'), 'utf8'));
    const hingeOk = ex.door_FL && ex.door_RL && ex.door_FL[0] > 0.8 && ex.door_FR[0] < -0.8 && ex.door_FL[2] > ex.door_RL[2] && ex.hood && ex.hood[2] > 0.5 && ex.trunk && ex.trunk[2] < -1;
    await page.goto(baseUrl + '/pages/car/hero_v2.html'); await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
    const loaded = await page.evaluate(() => { const H = window.__HERO; const b = H.bounds(); return { parts: Object.keys(H.parts), pivots: H.parts, length: b.max[2] - b.min[2] }; });
    const lost = NEED.filter((n) => !/^(tire|caliper)_/.test(n) && !loaded.parts.includes(n));
    // models.js flips the frame: the pivot it holds is (-x, y, -z) of the file's
    const pivotBad = ['door_FL', 'door_RL', 'hood', 'trunk', 'bumper_F'].filter((n) => !loaded.pivots[n] || [0, 1, 2].some((i) => Math.abs(loaded.pivots[n].pivot[i] - (i === 1 ? 1 : -1) * ex[n][i]) > 0.01));
    const lenOk = Math.abs(loaded.length - meta.length) < 0.25;
    const ok = !missing.length && tris < 70000 && bytes < 4e6 && !texBig && credit && hingeOk && !lost.length && !pivotBad.length && lenOk;
    return { pass: ok, measured: { missing, tris: Math.round(tris), mb: +(bytes / 1e6).toFixed(2), tex, credit, hingeOk, lost, pivotBad, loadedLength: +loaded.length.toFixed(2), fileLength: meta.length } };
  },
};
