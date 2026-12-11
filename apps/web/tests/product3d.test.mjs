/* The 3D product system, tested where it is decidable without a GPU.
 *
 * Two layers are covered: the pure maths and policy in src/product3d-math.ts and
 * src/product3d-policy.ts, and the shipped assets themselves. The manifest is checked against the
 * API's own catalogue, so a model can never be attached to the wrong product or to a product that no
 * longer exists, and every model must be a real binary glTF file with geometry in it.
 */

import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { transformSync } from "esbuild";

const compile = (relative) => {
  const source = readFileSync(new URL(relative, import.meta.url), "utf8");
  return transformSync(source, { loader: "ts", format: "esm", target: "es2020" }).code;
};
const load = async (relative) =>
  import("data:text/javascript;base64," + Buffer.from(compile(relative)).toString("base64"));

const math = await load("../src/product3d-math.ts");
const policy = await load("../src/product3d-policy.ts");

const manifestPath = new URL("../static/models/catalogue.json", import.meta.url);
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

/** The API's catalogue, read from its own source, so the two cannot drift. */
function catalogueProducts() {
  const source = readFileSync(new URL("../../api/app/products.py", import.meta.url), "utf8");
  const products = [];
  const idPattern = /"id":\s*"(p\d+)"/g;
  let match = idPattern.exec(source);
  while (match) {
    const slice = source.slice(match.index, match.index + 600);
    const name = /"name":\s*"([^"]+)"/.exec(slice);
    const cat = /"cat":\s*"([^"]+)"/.exec(slice);
    products.push({ id: match[1], name: name ? name[1] : "", cat: cat ? cat[1] : "" });
    match = idPattern.exec(source);
  }
  return products;
}

// ---------- maths ----------

test("a drag turns the product a full circle and never wraps past 180 degrees", () => {
  let yaw = 0;
  let pitch = 0;
  for (let i = 0; i < 400; i += 1) {
    const next = math.applyDrag(yaw, pitch, 10, 0);
    yaw = next.yaw;
    pitch = next.pitch;
    assert.ok(Math.abs(yaw) <= Math.PI + 1e-9, `yaw stayed bounded, got ${yaw}`);
  }
  // A quarter turn of 400px at 0.0095 rad/px is well past one revolution.
  const oneTurn = math.applyDrag(0, 0, (Math.PI * 2) / 0.0095, 0);
  assert.ok(Math.abs(oneTurn.yaw) < 1e-6, "a full revolution returns to the start");
});

test("vertical inspection stops short of the poles", () => {
  assert.equal(math.clampPitch(10), math.MAX_PITCH);
  assert.equal(math.clampPitch(-10), -math.MAX_PITCH);
  assert.ok(Math.abs(math.MAX_PITCH - Math.PI / 3) < 1e-9, "60 degrees, so the model never flips");
  const pulled = math.applyDrag(0, 0, 0, 5000);
  assert.equal(pulled.pitch, math.MAX_PITCH);
});

test("zoom is bounded and a pinch scales it by how much closer the fingers got", () => {
  assert.equal(math.clampZoom(0.0001), math.MIN_ZOOM);
  assert.equal(math.clampZoom(99), math.MAX_ZOOM);
  assert.equal(math.zoomFromPinch(1, 100, 100), 1);
  assert.ok(math.zoomFromPinch(1, 100, 50) > 1, "fingers closer, product closer");
  assert.ok(math.zoomFromPinch(1, 100, 200) < 1, "fingers apart, product further");
  assert.equal(math.zoomFromPinch(1, 0, 10), 1, "a zero start distance is ignored");
  assert.equal(math.zoomFromPinch(math.MAX_ZOOM, 100, 10), math.MAX_ZOOM, "never past the limit");
});

test("scrolling zooms in and out and stays within the limits", () => {
  assert.ok(math.zoomFromWheel(1, -120) > 1, "scroll up zooms in");
  assert.ok(math.zoomFromWheel(1, 120) < 1, "scroll down zooms out");
  assert.equal(math.zoomFromWheel(1, -100000), math.MAX_ZOOM);
  assert.equal(math.zoomFromWheel(1, 100000), math.MIN_ZOOM);
});

test("the camera distance frames the model without clipping it", () => {
  const near = math.fitDistance(0.5, 34);
  const far = math.fitDistance(1, 34);
  assert.ok(far > near, "a bigger model needs more distance");
  const halfFov = (34 * Math.PI) / 360;
  assert.ok(near * Math.sin(halfFov) >= 0.5, "the model fits inside the vertical field of view");
});

test("the idle turn is time-based and cannot jump after a long pause", () => {
  assert.equal(math.idleTurn(0.2, 0), 0);
  assert.ok(Math.abs(math.idleTurn(0.2, 0.05) - 0.01) < 1e-9);
  assert.ok(Math.abs(math.idleTurn(0.2, 30) - 0.02) < 1e-9, "a 30 s pause is clamped to a 100 ms step");
});

// ---------- policy ----------

test("3D is offered only where it will not cost the customer data", () => {
  assert.equal(policy.shouldOffer3D({ webgl: true, saveData: false }), true);
  assert.equal(policy.shouldOffer3D({ webgl: false, saveData: false }), false, "no WebGL");
  assert.equal(policy.shouldOffer3D({ webgl: true, saveData: true }), false, "Save-Data on");
  assert.equal(policy.shouldOffer3D({ webgl: true, saveData: false, slowNetwork: true }), false, "2G");
});

test("the shelf shows one product per category", () => {
  const picked = policy.pickShelfItems(manifest, 6);
  const categories = picked.map((entry) => entry.category);
  assert.equal(new Set(categories).size, categories.length, "no category repeats");
  assert.ok(picked.length >= 5, `at least five categories on the shelf, got ${picked.length}`);
  assert.ok(picked.length <= 6);
});

test("a missing manifest or unknown product yields no model", () => {
  assert.equal(policy.modelFor(null, "p1"), null);
  assert.equal(policy.modelFor(manifest, "nope"), null);
  assert.equal(policy.modelFor(manifest, "p1").product, "p1");
});

test("a model is never offered for a product with a different name", () => {
  const entry = policy.modelFor(manifest, "p1");
  assert.equal(policy.isModelForProduct(entry, "Local Rice"), true);
  assert.equal(policy.isModelForProduct(entry, "Beans (Oloyin)"), false);
  assert.equal(policy.isModelForProduct(entry, "  local   rice "), true, "whitespace and case are ignored");
});

// ---------- the shipped assets ----------

test("every model maps to a real catalogue product with the same name and category", () => {
  const products = catalogueProducts();
  assert.ok(products.length >= 28, `read the catalogue, got ${products.length} products`);
  for (const entry of manifest.models) {
    const product = products.find((p) => p.id === entry.product);
    assert.ok(product, `${entry.product} exists in the catalogue`);
    assert.equal(entry.productName, product.name, `${entry.product} name matches the catalogue`);
    assert.equal(entry.category, product.cat, `${entry.product} category matches the catalogue`);
  }
});

test("every product appears at most once and every model declares its licence", () => {
  const ids = manifest.models.map((entry) => entry.product);
  assert.equal(new Set(ids).size, ids.length, "no duplicate product mappings");
  for (const entry of manifest.models) {
    assert.ok(entry.licence && entry.licence.length > 10, `${entry.product} declares a licence`);
    assert.ok(/^\/static\/models\/[a-z0-9-]+\.glb$/.test(entry.src), `${entry.src} is a local glb path`);
    assert.ok(!/^https?:/.test(entry.src), "no external asset host");
  }
});

test("every product in the catalogue has its own model, and no model is a copy", () => {
  const products = catalogueProducts();
  const ids = new Set(manifest.models.map((entry) => entry.product));
  const missing = products.filter((p) => !ids.has(p.id)).map((p) => p.id);
  assert.deepEqual(missing, [], "every catalogue product is mapped");
  assert.equal(manifest.models.length, products.length, "one model per product");
  const categories = new Set(manifest.models.map((entry) => entry.category));
  assert.ok(categories.size >= 6, `models span every category, got ${categories.size}`);
  const shapes = new Set(manifest.models.map((entry) => entry.src.replace("/static/models/", "").replace(".glb", "")));
  assert.equal(shapes.size, manifest.models.length, "each product has a distinct model file");
});

test("a branded product says its model is generic, and no model claims a brand", () => {
  // The store cannot reproduce a manufacturer's pack without their artwork, so those products carry
  // a neutral model of the pack type and the storefront says so. Nothing else may be flagged.
  const neutral = manifest.models.filter((entry) => entry.neutral).map((entry) => entry.product).sort();
  assert.deepEqual(neutral, ["p11", "p13", "p24", "p25", "p27", "p7"], "only the branded products are neutral");
  for (const entry of manifest.models) {
    assert.ok(/no brand artwork/i.test(entry.licence), `${entry.product} states there is no brand artwork`);
  }
  // A neutral model still carries the catalogue's own product name, never a made-up variant.
  const names = new Set(catalogueProducts().map((p) => p.name));
  for (const entry of manifest.models) assert.ok(names.has(entry.productName), `${entry.productName} is the catalogue's name`);
});

test("every glb is a real binary glTF with geometry inside", () => {
  for (const entry of manifest.models) {
    const path = new URL(`..${entry.src}`, import.meta.url);
    const bytes = readFileSync(path);
    assert.equal(bytes.toString("utf8", 0, 4), "glTF", `${entry.src} has the glTF magic`);
    assert.equal(bytes.readUInt32LE(4), 2, `${entry.src} is glTF version 2`);
    assert.equal(bytes.readUInt32LE(8), bytes.length, `${entry.src} declares its full length`);
    const jsonLength = bytes.readUInt32LE(12);
    const json = JSON.parse(bytes.toString("utf8", 20, 20 + jsonLength));
    assert.equal(json.asset.version, "2.0");
    assert.ok(Array.isArray(json.meshes) && json.meshes.length >= 1, `${entry.src} contains meshes`);
    assert.ok(Array.isArray(json.buffers) && json.buffers[0].byteLength > 0, `${entry.src} has buffer data`);
    assert.ok(statSync(path).size === bytes.length);
    assert.ok(bytes.length < 200_000, `${entry.src} stays under 200 KB, got ${bytes.length}`);
  }
});

test("a card's model is drawn inside that card, in the canvas's bottom-up coordinates", () => {
  const viewport = { width: 1440, height: 1000 };
  const band = { top: 64, bottom: 1000 };
  // a card 185px square whose top is 130px down the page
  const frame = policy.cardFrame({ left: 113, top: 130, right: 298, bottom: 315 }, band, viewport);
  assert.deepEqual(frame, { x: 113, y: 1000 - 315, width: 185, height: 185 });
});

test("a card half under the sticky header is clipped, not moved", () => {
  const viewport = { width: 1440, height: 1000 };
  const band = { top: 64, bottom: 1000 };
  const frame = policy.cardFrame({ left: 100, top: 0, right: 300, bottom: 200 }, band, viewport);
  assert.equal(frame.y, 1000 - 200, "the bottom edge is untouched");
  assert.equal(frame.height, 136, "only the part under the header is dropped");
});

test("a card that is off screen, or too small to see, draws nothing", () => {
  const viewport = { width: 1440, height: 1000 };
  const band = { top: 0, bottom: 1000 };
  assert.equal(policy.cardFrame({ left: 10, top: -300, right: 200, bottom: -120 }, band, viewport), null);
  assert.equal(policy.cardFrame({ left: 10, top: 1200, right: 200, bottom: 1380 }, band, viewport), null);
  assert.equal(policy.cardFrame({ left: 0, top: 0, right: 0, bottom: 0 }, band, viewport), null);
  assert.equal(policy.cardFrame({ left: 1500, top: 100, right: 1700, bottom: 300 }, band, viewport), null);
});

test("cards get a budget, and a device that cannot afford 3D gets none", () => {
  const desktop = policy.cardBudget({ webgl: true, saveData: false, memoryGb: 8, cores: 8 });
  assert.ok(desktop >= 8, `a desktop may hold a row of models, got ${desktop}`);
  assert.equal(policy.cardBudget({ webgl: false, saveData: false }), 0, "no WebGL, no models");
  assert.equal(policy.cardBudget({ webgl: true, saveData: true }), 0, "Save-Data keeps the photographs");
  assert.equal(policy.cardBudget({ webgl: true, saveData: false, slowNetwork: true }), 0, "a 2G connection keeps them too");
  assert.equal(policy.cardBudget({ webgl: true, saveData: false, memoryGb: 2 }), 0, "a 2 GB phone keeps them");
  const phone = policy.cardBudget({ webgl: true, saveData: false, memoryGb: 4, cores: 8, touchFirst: true });
  assert.ok(phone > 0 && phone < desktop, `a phone holds fewer models than a desktop, got ${phone}`);
});

test("scrolling to the end of the catalogue still finds a free model slot", () => {
  const budget = 12;
  const staged = Array.from({ length: 12 }, (_, i) => `p${i + 1}`);
  // the first twelve cards scrolled away, four new ones arrived
  const plan = policy.planCards(staged, ["p13", "p14", "p15", "p16"], budget);
  assert.deepEqual(plan.evict, staged, "the twelve cards that left give their slots back");
  assert.deepEqual(plan.fill, ["p13", "p14", "p15", "p16"], "and the new cards take them");
});

test("the cards filling the screen are served before the sliver at the top edge", () => {
  // a 1000px viewport over a grid that is barely taller: every card intersects, only some are looked at
  const coverage = new Map([
    ["p1", 0.02], ["p2", 0.02], ["p7", 0.5], ["p8", 1], ["p13", 1], ["p14", 0.75], ["p25", 0.01],
  ]);
  const ranked = policy.rankCards(["p1", "p2", "p7", "p8", "p13", "p14", "p25"], coverage);
  assert.deepEqual(ranked, ["p8", "p13", "p14", "p7", "p1", "p2", "p25"], "most visible first, catalogue order on ties");
  assert.equal(policy.rankCards(["p3", "p4"], new Map())[0], "p3", "a card never observed keeps catalogue order");
});

test("cards on screen are served before cards that are only near the viewport", () => {
  const budget = 3;
  const priority = ["p20", "p21", "p22", "p1", "p2", "p3"]; // on screen first, then the margin
  const plan = policy.planCards(["p1", "p2", "p3"], priority, budget);
  assert.deepEqual(plan.fill, ["p20", "p21", "p22"], "the visible cards take the slots");
  assert.deepEqual(plan.evict, ["p1", "p2", "p3"], "the cards that scrolled away give them up");
});

test("a slot is never left empty when the customer keeps scrolling", () => {
  const budget = 6;
  let staged = [];
  for (let page = 0; page < 6; page += 1) {
    const onScreen = Array.from({ length: 6 }, (_, i) => `p${page * 6 + i + 1}`);
    const plan = policy.planCards(staged, onScreen, budget);
    staged = staged.filter((id) => !plan.evict.includes(id)).concat(plan.fill);
    assert.equal(staged.length, budget, `page ${page}: the grid is full`);
    assert.deepEqual(staged, onScreen.slice(0, budget), `page ${page}: the models follow the viewport`);
  }
});

test("the card under a finger is never torn down, and a settled grid does nothing", () => {
  const staged = ["p1", "p2", "p3"];
  const plan = policy.planCards(staged, ["p1", "p2", "p3"], 3);
  assert.deepEqual(plan, { evict: [], fill: [] }, "nothing moves when nothing changed");
  const dragging = policy.planCards(staged, ["p4"], 3, "p1");
  assert.deepEqual(dragging.evict, ["p2", "p3"], "the cards that are not being turned give way");
  assert.deepEqual(dragging.fill, ["p4"]);
  assert.ok(!dragging.evict.includes("p1"), "the card under the finger survives");
});

test("every card shares one renderer instead of opening one per card", () => {
  const source = readFileSync(new URL("../src/product3d.ts", import.meta.url), "utf8");
  const cardSection = source.slice(source.indexOf("export function mountCatalogueCards"));
  assert.ok(/new THREE\.WebGLRenderer/.test(cardSection), "the card layer builds a renderer");
  assert.equal(cardSection.match(/new THREE\.WebGLRenderer/g).length, 1, "exactly one renderer for all the cards");
  assert.ok(/setScissor\(/.test(source) && /setViewport\(/.test(source), "each card gets a viewport and a scissor");
  assert.ok(/requestAnimationFrame/.test(cardSection), "frames are scheduled on demand");
  assert.ok(!/setInterval/.test(cardSection), "no timer drives the cards");
  assert.ok(/pointer-events: none|v3d-cards-canvas/.test(source), "the overlay never takes a pointer event");
  assert.ok(/capture: true|, true\)/.test(cardSection), "the click that follows a drag is swallowed in the capture phase");
});

test("the manifest is small enough to fetch on every page", () => {
  const bytes = statSync(manifestPath).size;
  assert.ok(bytes < 24_000, `manifest is ${bytes} bytes`);
});

test("the loader never bundles Three.js into the first paint", () => {
  const loader = readFileSync(new URL("../static/js/product3d-loader.js", import.meta.url), "utf8");
  assert.ok(!/three/i.test(loader.replace(/Three\.js and no models/g, "")), "the loader contains no Three.js");
  assert.ok(/product3d\.js/.test(loader), "it loads the engine as a separate file");
  assert.ok(/saveData/.test(loader) && /webgl/i.test(loader), "it checks Save-Data and WebGL first");
  assert.ok(/IntersectionObserver/.test(loader), "the shelf waits until it is near the viewport");
  const engine = statSync(new URL("../static/js/product3d.js", import.meta.url)).size;
  assert.ok(engine > 100_000, "the engine is a real Three.js bundle");
});

test("the viewer's interactions are wired for mouse, touch and keyboard", () => {
  const source = readFileSync(new URL("../src/product3d.ts", import.meta.url), "utf8");
  assert.ok(/pointerdown/.test(source) && /pointermove/.test(source), "pointer drag");
  assert.ok(/pointers\.size >= 2/.test(source), "two-finger pinch");
  assert.ok(/wheel/.test(source), "wheel zoom");
  assert.ok(/ArrowLeft/.test(source) && /ArrowRight/.test(source), "keyboard turning");
  assert.ok(/prefers-reduced-motion/.test(source), "reduced motion is honoured");
  assert.ok(/forceContextLoss/.test(source), "contexts are released");
  assert.ok(/MAX_CONTEXTS/.test(source), "a cap on live renderers");
  assert.ok(/Escape/.test(source), "the viewer closes with Escape");
});
