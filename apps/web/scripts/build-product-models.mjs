/**
 * Builds the storefront's 3D product models as binary glTF (.glb) files.
 *
 * Every model is original geometry authored here, so the assets are owned by this project and carry
 * no third-party licence obligations and no brand artwork: no logos, no invented brand names and no
 * printed labels. Each model depicts the product's real packaging shape, colour and proportion as it
 * appears in the catalogue (a rice sack, a PET water bottle, a tub, a roll and so on), and the
 * product's actual name, price and stock stay in the database and are shown by the page around the
 * model.
 *
 * Run with `node scripts/build-product-models.mjs` from apps/web. The output is deterministic, so a
 * rebuild produces byte-identical files and the committed assets can be verified.
 */

import { mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

// GLTFExporter reads its binary blob through FileReader, which Node does not provide.
class NodeFileReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      if (this.onloadend) this.onloadend();
    });
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString("base64")}`;
      if (this.onloadend) this.onloadend();
    });
  }
}
globalThis.FileReader = globalThis.FileReader ?? NodeFileReader;

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "static", "models");
mkdirSync(outDir, { recursive: true });

// ---------- small modelling helpers ----------

const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0, flatShading: false, ...extra });

function put(group, geometry, material, transform = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = transform;
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  group.add(mesh);
  return mesh;
}

/** A rounded rectangle in the XY plane, extruded along Z: the base shape of most packaging. */
function roundedPanel(width, height, depth, radius = 0.08) {
  const w = width / 2;
  const h = height / 2;
  const r = Math.min(radius, w, h);
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);
  return new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: Math.min(0.02, depth / 4),
    bevelThickness: Math.min(0.02, depth / 4),
    bevelSegments: 2,
    curveSegments: 10,
  });
}

/** Narrows or widens an extruded panel towards its top, which turns a panel into a sack or a pouch. */
function taperTop(geometry, topScale, pivotY) {
  const position = geometry.attributes.position;
  const box = new THREE.Box3().setFromBufferAttribute(position);
  const span = Math.max(0.0001, box.max.y - box.min.y);
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    const t = Math.min(1, Math.max(0, (y - box.min.y) / span));
    const eased = t * t * (3 - 2 * t);
    const factor = 1 + (topScale - 1) * eased;
    position.setX(i, position.getX(i) * factor);
    position.setZ(i, position.getZ(i) * factor);
    position.setY(i, y + (pivotY ?? 0));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/** A lathed profile: points are [radius, height] pairs, so bottles and cans keep their real shape. */
function lathe(points, segments = 24) {
  return new THREE.LatheGeometry(
    points.map(([radius, height]) => new THREE.Vector2(Math.max(0.0005, radius), height)),
    segments
  );
}

/** A crimped seal along the top or bottom edge of a pouch. */
function crimp(group, width, y, z, material) {
  put(group, new THREE.BoxGeometry(width, 0.045, z * 2 + 0.012), material, { y });
  for (let i = -3; i <= 3; i += 1) {
    put(group, new THREE.BoxGeometry(width * 0.82, 0.05, 0.006), material, {
      x: i * (width / 9),
      y,
      z: z + 0.008,
    });
  }
}

// ---------- the models ----------

function riceSack() {
  const g = new THREE.Group();
  const paper = mat(0xf1e7d3, { roughness: 0.92 });
  const body = taperTop(roundedPanel(0.92, 1.12, 0.44, 0.1), 0.82, 0.18);
  put(g, body, paper);
  // the folded, stitched top of a woven sack
  put(g, new THREE.BoxGeometry(0.74, 0.1, 0.34), mat(0xe4d7bd), { y: 0.72 });
  put(g, new THREE.BoxGeometry(0.78, 0.045, 0.38), mat(0xcfbf9f), { y: 0.78 });
  // a woven band across the middle, the way the store's sacks are labelled
  put(g, new THREE.BoxGeometry(0.9, 0.24, 0.46), mat(0x2f6b3f, { roughness: 0.85 }), { y: 0.06 });
  put(g, new THREE.BoxGeometry(0.5, 0.05, 0.47), mat(0xf6f1e3), { y: 0.14 });
  // side gusset seams
  for (const side of [-1, 1]) {
    put(g, new THREE.BoxGeometry(0.03, 1.0, 0.4), mat(0xdccbb0), { x: side * 0.45, y: 0.18 });
  }
  return g;
}

function beansSack() {
  const g = new THREE.Group();
  const body = taperTop(roundedPanel(0.82, 0.94, 0.4, 0.09), 0.84, 0.12);
  put(g, body, mat(0xefe3cb, { roughness: 0.92 }));
  put(g, new THREE.BoxGeometry(0.66, 0.09, 0.3), mat(0xe0d2b6), { y: 0.58 });
  put(g, new THREE.BoxGeometry(0.7, 0.04, 0.34), mat(0xc9b795), { y: 0.64 });
  put(g, new THREE.BoxGeometry(0.8, 0.2, 0.42), mat(0x7b3f2a), { y: 0.0 });
  // a window of beans, so the sack reads as beans rather than a plain bag
  put(g, new THREE.BoxGeometry(0.42, 0.16, 0.43), mat(0x4b2b18, { roughness: 0.55 }), { y: 0.0 });
  for (let i = -1; i <= 1; i += 1) {
    for (let j = -1; j <= 1; j += 1) {
      put(g, new THREE.SphereGeometry(0.03, 6, 5), mat(0x6b3f24, { roughness: 0.5 }), {
        x: i * 0.1,
        y: j * 0.06,
        z: 0.216,
        sy: 0.75,
      });
    }
  }
  return g;
}

function milkSachet() {
  const g = new THREE.Group();
  const film = mat(0xf7f9fb, { roughness: 0.5 });
  put(g, roundedPanel(0.56, 0.78, 0.07, 0.05), film);
  put(g, new THREE.BoxGeometry(0.58, 0.2, 0.08), mat(0x1f5fa9, { roughness: 0.45 }), { y: 0.04 });
  put(g, new THREE.BoxGeometry(0.4, 0.06, 0.082), mat(0xf2f6fa), { y: 0.16 });
  crimp(g, 0.6, 0.4, 0.04, mat(0xd8e2ec, { roughness: 0.4 }));
  crimp(g, 0.6, -0.4, 0.04, mat(0xd8e2ec, { roughness: 0.4 }));
  return g;
}

function waterBottle() {
  const g = new THREE.Group();
  const pet = mat(0xdff1fb, { roughness: 0.18, metalness: 0.02, transparent: true, opacity: 0.62 });
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.15, -0.5],
      [0.165, -0.46],
      [0.165, -0.12],
      [0.155, 0.02],
      [0.17, 0.06],
      [0.17, 0.3],
      [0.15, 0.38],
      [0.09, 0.44],
      [0.062, 0.47],
      [0.062, 0.5],
    ]),
    pet
  );
  // ribbed grip ring
  put(g, new THREE.TorusGeometry(0.168, 0.012, 6, 24), mat(0xcfe6f5, { roughness: 0.3 }), {
    rx: Math.PI / 2,
    y: 0.02,
  });
  put(g, new THREE.CylinderGeometry(0.066, 0.066, 0.1, 20), mat(0x2f7dc4, { roughness: 0.35 }), { y: 0.55 });
  put(g, new THREE.CylinderGeometry(0.069, 0.069, 0.03, 20), mat(0x2668a6), { y: 0.51 });
  // water line
  put(g, new THREE.CylinderGeometry(0.161, 0.161, 0.34, 20, 1, true), mat(0xbfe4f7, { roughness: 0.1, transparent: true, opacity: 0.5 }), {
    y: -0.2,
  });
  return g;
}

function yoghurtTub() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.18],
      [0.16, -0.18],
      [0.19, -0.13],
      [0.2, 0.1],
      [0.205, 0.15],
      [0.19, 0.16],
    ]),
    mat(0xe9eef3, { roughness: 0.5 })
  );
  put(g, new THREE.CylinderGeometry(0.205, 0.205, 0.012, 28), mat(0xd9dee3, { metalness: 0.55, roughness: 0.35 }), { y: 0.168 });
  put(g, new THREE.CylinderGeometry(0.212, 0.212, 0.03, 28), mat(0xeef1f4), { y: 0.148 });
  // a band of strawberry at the base, matching the fruit yoghurt
  put(g, new THREE.CylinderGeometry(0.189, 0.176, 0.19, 24), mat(0xc2354a, { roughness: 0.5 }), { y: -0.075 });
  put(g, new THREE.CylinderGeometry(0.19, 0.19, 0.02, 24), mat(0xe8552f, { roughness: 0.45 }), { y: 0.02 });
  return g;
}

function tomatoes() {
  const g = new THREE.Group();
  const skin = mat(0xcf3b2f, { roughness: 0.42 });
  const calyx = mat(0x3f7d3a, { roughness: 0.7 });
  const spots = [
    [-0.2, -0.16, 0.02, 0.19],
    [0.19, -0.2, -0.03, 0.17],
    [0.0, 0.16, 0.0, 0.18],
  ];
  for (const [x, y, z, r] of spots) {
    put(g, new THREE.SphereGeometry(r, 16, 12), skin, { x, y, z, sy: 0.86 });
    for (let i = 0; i < 5; i += 1) {
      const angle = (i / 5) * Math.PI * 2;
      put(g, new THREE.ConeGeometry(0.028, 0.11, 4), calyx, {
        x: x + Math.cos(angle) * 0.055,
        y: y + r * 0.82,
        z: z + Math.sin(angle) * 0.055,
        rx: Math.PI / 2.1,
        ry: angle,
        rz: 0,
      });
    }
    put(g, new THREE.CylinderGeometry(0.014, 0.02, 0.06, 6), calyx, { x, y: y + r * 0.9, z });
  }
  return g;
}

function onions() {
  const g = new THREE.Group();
  const skin = mat(0xb47a45, { roughness: 0.62 });
  const dry = mat(0x8d6238, { roughness: 0.9 });
  const spots = [
    [-0.2, -0.15, 0.03, 0.185],
    [0.19, -0.18, -0.02, 0.17],
    [0.0, 0.15, 0.0, 0.175],
  ];
  for (const [x, y, z, r] of spots) {
    put(
      g,
      lathe(
        [
          [0.0, -r],
          [r * 0.62, -r * 0.92],
          [r * 0.95, -r * 0.4],
          [r, 0],
          [r * 0.82, r * 0.5],
          [r * 0.42, r * 0.82],
          [r * 0.12, r * 0.95],
          [0.0, r],
        ],
        20
      ),
      skin,
      { x, y, z }
    );
    // the papery neck
    put(g, new THREE.ConeGeometry(0.03, 0.12, 6), dry, { x, y: y + r * 1.0, z });
  }
  return g;
}

function dishSoap() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.42],
      [0.13, -0.42],
      [0.155, -0.36],
      [0.16, 0.08],
      [0.15, 0.18],
      [0.1, 0.27],
      [0.07, 0.3],
      [0.07, 0.32],
    ]),
    mat(0x2f8f74, { roughness: 0.4 })
  );
  // the label panel is a slightly lighter band, not printed text
  put(g, new THREE.CylinderGeometry(0.162, 0.162, 0.3, 24), mat(0xe9f5ef, { roughness: 0.45 }), { y: -0.08 });
  // pump head
  put(g, new THREE.CylinderGeometry(0.075, 0.075, 0.06, 18), mat(0xf0f3f5, { roughness: 0.35 }), { y: 0.35 });
  put(g, new THREE.CylinderGeometry(0.028, 0.028, 0.12, 12), mat(0xdfe4e8), { y: 0.42 });
  put(g, new THREE.BoxGeometry(0.16, 0.045, 0.05), mat(0xdfe4e8), { x: 0.06, y: 0.47 });
  return g;
}

function toiletRoll() {
  const g = new THREE.Group();
  const paper = mat(0xf2ece0, { roughness: 0.95 });
  put(g, new THREE.CylinderGeometry(0.23, 0.23, 0.24, 28, 1, true), paper);
  put(g, new THREE.CylinderGeometry(0.075, 0.075, 0.245, 16, 1, true), mat(0xe6dcc8, { roughness: 1 }));
  // the rolled edge
  put(g, new THREE.TorusGeometry(0.23, 0.012, 6, 28), paper, { rx: Math.PI / 2, y: 0.12 });
  put(g, new THREE.TorusGeometry(0.23, 0.012, 6, 28), paper, { rx: Math.PI / 2, y: -0.12 });
  put(g, new THREE.TorusGeometry(0.075, 0.008, 6, 16), mat(0xdccfb6), { rx: Math.PI / 2, y: 0.12 });
  return g;
}

function detergentSachet() {
  const g = new THREE.Group();
  put(g, roundedPanel(0.62, 0.88, 0.1, 0.06), mat(0xf4f6f8, { roughness: 0.45 }));
  put(g, new THREE.BoxGeometry(0.64, 0.34, 0.11), mat(0x1d4f9c, { roughness: 0.4 }), { y: 0.12 });
  put(g, new THREE.BoxGeometry(0.64, 0.16, 0.112), mat(0xe8552f, { roughness: 0.4 }), { y: -0.14 });
  put(g, new THREE.BoxGeometry(0.3, 0.08, 0.114), mat(0xf4f6f8), { y: -0.14 });
  crimp(g, 0.66, 0.45, 0.055, mat(0xd7dee6, { roughness: 0.4 }));
  crimp(g, 0.66, -0.45, 0.055, mat(0xd7dee6, { roughness: 0.4 }));
  return g;
}

function breadLoaf() {
  const g = new THREE.Group();
  const crust = mat(0xc08a4e, { roughness: 0.85 });
  put(g, roundedPanel(0.92, 0.42, 0.46, 0.1), crust, { y: -0.1 });
  // the domed top
  put(g, new THREE.SphereGeometry(0.46, 24, 14), crust, { sy: 0.34, y: 0.1, sx: 1.0, sz: 0.5 });
  put(g, new THREE.BoxGeometry(0.92, 0.12, 0.46), crust, { y: -0.24 });
  // scoring across the crust
  for (const x of [-0.24, 0, 0.24]) {
    put(g, new THREE.BoxGeometry(0.05, 0.03, 0.4), mat(0xa9773f, { roughness: 0.9 }), { x, y: 0.24, rz: 0.08 });
  }
  return g;
}

function bodySpray() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.45],
      [0.1, -0.45],
      [0.11, -0.4],
      [0.11, 0.28],
      [0.095, 0.36],
      [0.06, 0.4],
      [0.055, 0.42],
    ]),
    mat(0x6c4fa8, { roughness: 0.35, metalness: 0.15 })
  );
  put(g, new THREE.CylinderGeometry(0.113, 0.113, 0.2, 24), mat(0xe8e2f4, { roughness: 0.4 }), { y: -0.08 });
  put(g, new THREE.CylinderGeometry(0.058, 0.058, 0.05, 18), mat(0xd8d2e6, { metalness: 0.4, roughness: 0.3 }), { y: 0.44 });
  put(g, new THREE.CylinderGeometry(0.085, 0.085, 0.16, 20), mat(0x2c2536, { roughness: 0.3 }), { y: 0.53 });
  return g;
}

// ---------- the rest of the catalogue ----------
// Same rules as above: original geometry of the real packaging type, in the product's own colours,
// with no logo, no brand name and no printed artwork. Where the catalogue product is a manufacturer's
// brand, the model is deliberately generic and the manifest marks it `neutral`, so the storefront can
// say so and keep the genuine photograph as the honest picture of the pack.

function semovitaBag() {
  const g = new THREE.Group();
  const paper = mat(0xf6f1e2, { roughness: 0.9 });
  put(g, taperTop(roundedPanel(0.72, 1.0, 0.26, 0.07), 0.94, 0.02), paper);
  // the printed band and a plain label block, the way a flour bag is laid out
  put(g, new THREE.BoxGeometry(0.74, 0.22, 0.28), mat(0xdfae2f, { roughness: 0.85 }), { y: 0.12 });
  put(g, new THREE.BoxGeometry(0.46, 0.3, 0.285), mat(0xfbf7ea, { roughness: 0.8 }), { y: -0.16 });
  put(g, new THREE.BoxGeometry(0.3, 0.05, 0.29), mat(0x6f8c3f, { roughness: 0.8 }), { y: -0.16 });
  // the sealed seam across the top
  put(g, new THREE.BoxGeometry(0.6, 0.06, 0.2), mat(0xe6dfcc), { y: 0.5 });
  for (let i = -3; i <= 3; i += 1) {
    put(g, new THREE.BoxGeometry(0.05, 0.07, 0.205), mat(0xd3cab2), { x: i * 0.08, y: 0.5 });
  }
  return g;
}

function garriBag() {
  const g = new THREE.Group();
  // a tied poly bag: the body sags, the neck is gathered and twisted shut
  put(
    g,
    lathe(
      [
        [0.0, -0.44],
        [0.3, -0.44],
        [0.36, -0.36],
        [0.37, 0.02],
        [0.33, 0.28],
        [0.2, 0.38],
        [0.09, 0.42],
        [0.075, 0.46],
      ],
      22
    ),
    mat(0xf2ead3, { roughness: 0.55, transparent: true, opacity: 0.92 })
  );
  // the garri itself, seen through the bag
  put(g, new THREE.SphereGeometry(0.3, 18, 12), mat(0xe4d3a2, { roughness: 0.95 }), { sy: 0.9, y: -0.12 });
  for (let i = 0; i < 14; i += 1) {
    const angle = (i / 14) * Math.PI * 2;
    put(g, new THREE.SphereGeometry(0.018, 5, 4), mat(0xd8c48c, { roughness: 1 }), {
      x: Math.cos(angle) * 0.29,
      y: -0.12 + Math.sin(i) * 0.18,
      z: Math.sin(angle) * 0.29,
    });
  }
  put(g, new THREE.CylinderGeometry(0.055, 0.08, 0.12, 12), mat(0xe6dcbd), { y: 0.5 });
  put(g, new THREE.TorusGeometry(0.06, 0.014, 6, 16), mat(0xcdbf98), { rx: Math.PI / 2, y: 0.55 });
  return g;
}

function palmOilBottle() {
  const g = new THREE.Group();
  const oil = mat(0xb5451f, { roughness: 0.25, transparent: true, opacity: 0.94 });
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.2, -0.5],
      [0.235, -0.44],
      [0.24, 0.02],
      [0.22, 0.24],
      [0.12, 0.34],
      [0.085, 0.4],
      [0.085, 0.46],
    ]),
    oil
  );
  // the handle moulded into the shoulder, as on a palm oil jerry bottle
  put(g, new THREE.TorusGeometry(0.09, 0.022, 8, 18, Math.PI * 1.1), mat(0x9c3a1a, { roughness: 0.3 }), {
    x: 0.2,
    y: 0.28,
    rz: -0.5,
  });
  put(g, new THREE.CylinderGeometry(0.09, 0.09, 0.09, 20), mat(0x8f3417, { roughness: 0.35 }), { y: 0.5 });
  put(g, new THREE.BoxGeometry(0.26, 0.16, 0.27), mat(0xf6ecd9, { roughness: 0.7 }), { y: -0.06 });
  put(g, new THREE.BoxGeometry(0.18, 0.04, 0.275), mat(0xb5451f, { roughness: 0.6 }), { y: -0.06 });
  return g;
}

function groundnutOilBottle() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.52],
      [0.16, -0.52],
      [0.19, -0.46],
      [0.19, -0.06],
      [0.155, 0.1],
      [0.155, 0.3],
      [0.13, 0.4],
      [0.075, 0.46],
      [0.075, 0.52],
    ]),
    mat(0xf2ecd8, { roughness: 0.2, transparent: true, opacity: 0.5 })
  );
  // the golden oil inside, filled to the shoulder
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.15, -0.5],
      [0.178, -0.44],
      [0.178, -0.06],
      [0.145, 0.1],
      [0.145, 0.26],
      [0.0, 0.26],
    ]),
    mat(0xd9a233, { roughness: 0.2, transparent: true, opacity: 0.85 })
  );
  put(g, new THREE.CylinderGeometry(0.078, 0.078, 0.1, 18), mat(0x2f7d4f, { roughness: 0.4 }), { y: 0.56 });
  put(g, new THREE.BoxGeometry(0.22, 0.2, 0.23), mat(0xf8f3e4, { roughness: 0.75 }), { y: -0.06 });
  put(g, new THREE.BoxGeometry(0.16, 0.05, 0.235), mat(0x2f7d4f, { roughness: 0.6 }), { y: -0.02 });
  return g;
}

function noodlePack() {
  const g = new THREE.Group();
  // a flat pillow pack of instant noodles, standing on its crimped base
  const film = mat(0xf7f0dc, { roughness: 0.45 });
  put(g, roundedPanel(0.62, 0.72, 0.13, 0.05), film);
  put(g, new THREE.BoxGeometry(0.64, 0.24, 0.145), mat(0xc23a2a, { roughness: 0.4 }), { y: 0.1 });
  put(g, new THREE.BoxGeometry(0.42, 0.1, 0.15), mat(0xf3d34a, { roughness: 0.45 }), { y: 0.1 });
  // the noodle block showing through a window
  put(g, new THREE.BoxGeometry(0.34, 0.2, 0.152), mat(0xe8c777, { roughness: 0.8 }), { y: -0.16 });
  for (let i = -3; i <= 3; i += 1) {
    put(g, new THREE.BoxGeometry(0.32, 0.012, 0.155), mat(0xd9b463, { roughness: 0.85 }), { y: -0.16 + i * 0.028 });
  }
  crimp(g, 0.66, 0.38, 0.075, mat(0xe3dcc4, { roughness: 0.5 }));
  crimp(g, 0.66, -0.38, 0.075, mat(0xe3dcc4, { roughness: 0.5 }));
  return g;
}

function plantainChips() {
  const g = new THREE.Group();
  const film = mat(0xf4e7b8, { roughness: 0.4 });
  put(g, taperTop(roundedPanel(0.6, 0.8, 0.16, 0.06), 0.9, 0), film);
  put(g, new THREE.BoxGeometry(0.62, 0.26, 0.175), mat(0x3f7a3c, { roughness: 0.4 }), { y: 0.1 });
  put(g, new THREE.BoxGeometry(0.4, 0.07, 0.18), mat(0xf6ecc9, { roughness: 0.45 }), { y: 0.1 });
  // chips visible in the bag
  for (let i = 0; i < 5; i += 1) {
    put(g, new THREE.CylinderGeometry(0.075, 0.075, 0.012, 14), mat(0xd8a53c, { roughness: 0.8 }), {
      x: (i - 2) * 0.055,
      y: -0.18 + (i % 2) * 0.05,
      z: 0.085,
      rx: Math.PI / 2,
      rz: i * 0.5,
    });
  }
  crimp(g, 0.62, 0.42, 0.085, mat(0xe4dcbd, { roughness: 0.45 }));
  crimp(g, 0.62, -0.42, 0.085, mat(0xe4dcbd, { roughness: 0.45 }));
  return g;
}

function chinChinTub() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.26],
      [0.19, -0.26],
      [0.215, -0.2],
      [0.225, 0.14],
      [0.225, 0.2],
    ]),
    mat(0xf3e6c9, { roughness: 0.55 })
  );
  put(g, new THREE.CylinderGeometry(0.235, 0.235, 0.05, 26), mat(0xc9772f, { roughness: 0.5 }), { y: 0.22 });
  put(g, new THREE.CylinderGeometry(0.2, 0.2, 0.012, 26), mat(0xd8c9a6, { roughness: 0.6 }), { y: 0.25 });
  put(g, new THREE.CylinderGeometry(0.228, 0.228, 0.12, 26), mat(0xc9772f, { roughness: 0.45 }), { y: 0.0 });
  put(g, new THREE.CylinderGeometry(0.23, 0.23, 0.03, 26), mat(0xf6efdd, { roughness: 0.5 }), { y: 0.0 });
  return g;
}

function meatPie() {
  const g = new THREE.Group();
  const crust = mat(0xd7a35a, { roughness: 0.8 });
  const baked = mat(0xb87a35, { roughness: 0.85 });
  // a half-moon pie: domed top, flat base, crimped edge
  put(g, new THREE.SphereGeometry(0.3, 22, 14), crust, { sy: 0.42, sz: 0.78, y: 0.02 });
  put(g, new THREE.BoxGeometry(0.56, 0.06, 0.42), baked, { y: -0.1 });
  for (let i = 0; i < 9; i += 1) {
    put(g, new THREE.SphereGeometry(0.028, 8, 6), baked, {
      x: 0.27 * Math.cos((i / 9) * Math.PI * 2),
      y: -0.06,
      z: 0.2 * Math.sin((i / 9) * Math.PI * 2),
      sy: 0.7,
    });
  }
  // a few vents in the top
  for (const x of [-0.08, 0.08]) {
    put(g, new THREE.BoxGeometry(0.06, 0.012, 0.02), baked, { x, y: 0.14, z: 0.02 });
  }
  return g;
}

function colaBottle() {
  const g = new THREE.Group();
  // a plain glass bottle of cola: straight sides, no manufacturer's contour and no artwork
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.13, -0.5],
      [0.145, -0.44],
      [0.145, 0.1],
      [0.13, 0.2],
      [0.075, 0.32],
      [0.062, 0.44],
      [0.062, 0.5],
    ]),
    mat(0x4a1f12, { roughness: 0.18, transparent: true, opacity: 0.92 })
  );
  put(g, new THREE.CylinderGeometry(0.066, 0.066, 0.1, 18), mat(0xb02a26, { roughness: 0.35 }), { y: 0.55 });
  put(g, new THREE.CylinderGeometry(0.148, 0.148, 0.16, 22), mat(0xf3ead9, { roughness: 0.6 }), { y: -0.02 });
  put(g, new THREE.CylinderGeometry(0.149, 0.149, 0.04, 22), mat(0xb02a26, { roughness: 0.5 }), { y: -0.02 });
  return g;
}

function yamTubers() {
  const g = new THREE.Group();
  const bark = mat(0x9c7a4e, { roughness: 0.95 });
  const dark = mat(0x7d5f39, { roughness: 1 });
  const tubers = [
    [-0.18, -0.1, 0.0, 0.42, 0.13],
    [0.16, 0.12, 0.05, 0.5, 0.12],
    [0.02, -0.16, -0.06, 0.34, 0.1],
  ];
  for (const [x, y, z, length, radius] of tubers) {
    put(
      g,
      lathe(
        [
          [0.0, -length / 2],
          [radius * 0.6, -length / 2 + 0.03],
          [radius, -length / 2 + 0.1],
          [radius * 1.05, 0],
          [radius * 0.95, length / 2 - 0.12],
          [radius * 0.5, length / 2 - 0.03],
          [0.0, length / 2],
        ],
        16
      ),
      bark,
      { x, y, z, rz: 0.18 }
    );
    // the rough patches on the skin
    for (let i = 0; i < 4; i += 1) {
      put(g, new THREE.SphereGeometry(radius * 0.28, 6, 5), dark, {
        x: x + Math.cos(i * 1.7) * radius * 0.9,
        y: y + (i - 1.5) * (length / 6),
        z: z + Math.sin(i * 1.7) * radius * 0.9,
        sy: 0.6,
      });
    }
  }
  return g;
}

function pepperMix() {
  const g = new THREE.Group();
  const red = mat(0xc22b23, { roughness: 0.45 });
  const green = mat(0x3f7f38, { roughness: 0.5 });
  const stem = mat(0x4d6b34, { roughness: 0.8 });
  const pods = [
    [-0.16, -0.1, 0.06, 0.24, red, 0.3],
    [0.14, -0.14, -0.04, 0.26, red, -0.4],
    [0.0, 0.02, 0.12, 0.22, green, 0.1],
    [0.2, 0.1, 0.05, 0.2, red, 0.6],
    [-0.06, 0.16, -0.08, 0.19, green, -0.2],
  ];
  for (const [x, y, z, length, material, tilt] of pods) {
    put(
      g,
      lathe(
        [
          [0.0, -length / 2],
          [0.05, -length / 2 + 0.02],
          [0.075, -length / 4],
          [0.07, 0.02],
          [0.045, length / 2 - 0.03],
          [0.0, length / 2],
        ],
        14
      ),
      material,
      { x, y, z, rz: tilt }
    );
    put(g, new THREE.CylinderGeometry(0.012, 0.016, 0.06, 6), stem, { x: x + tilt * 0.1, y: y + length / 2, z, rz: tilt });
  }
  return g;
}

function insectSpray() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.11, -0.5],
      [0.12, -0.44],
      [0.12, 0.3],
      [0.105, 0.38],
      [0.07, 0.42],
      [0.065, 0.44],
    ]),
    mat(0xe9eef2, { roughness: 0.35, metalness: 0.2 })
  );
  put(g, new THREE.CylinderGeometry(0.122, 0.122, 0.26, 22), mat(0x2f6f4f, { roughness: 0.45 }), { y: -0.1 });
  put(g, new THREE.BoxGeometry(0.16, 0.05, 0.17), mat(0xf2f5f7, { roughness: 0.4 }), { y: -0.1 });
  // the spray head and its trigger
  put(g, new THREE.CylinderGeometry(0.055, 0.06, 0.08, 16), mat(0xd7dde2, { metalness: 0.3, roughness: 0.3 }), { y: 0.47 });
  put(g, new THREE.BoxGeometry(0.1, 0.05, 0.12), mat(0x2f6f4f, { roughness: 0.4 }), { y: 0.52 });
  put(g, new THREE.BoxGeometry(0.05, 0.03, 0.1), mat(0x1f4d36, { roughness: 0.5 }), { x: 0.04, y: 0.55 });
  put(g, new THREE.BoxGeometry(0.09, 0.09, 0.03), mat(0xd7dde2, { metalness: 0.3 }), { y: 0.47, z: -0.05 });
  return g;
}

function energyCan() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.11, -0.5],
      [0.115, -0.47],
      [0.115, 0.42],
      [0.105, 0.47],
      [0.09, 0.5],
    ]),
    mat(0x2b2f38, { roughness: 0.3, metalness: 0.55 })
  );
  put(g, new THREE.CylinderGeometry(0.117, 0.117, 0.26, 22), mat(0xd8b23a, { roughness: 0.35, metalness: 0.4 }), { y: 0.02 });
  put(g, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 22), mat(0xc9ced6, { metalness: 0.7, roughness: 0.25 }), { y: 0.5 });
  put(g, new THREE.BoxGeometry(0.06, 0.012, 0.03), mat(0xa8b0ba, { metalness: 0.6 }), { y: 0.51, x: 0.01 });
  put(g, new THREE.TorusGeometry(0.09, 0.008, 6, 20), mat(0xb9c0c9, { metalness: 0.6 }), { rx: Math.PI / 2, y: 0.495 });
  return g;
}

function colaPetBottle() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.52],
      [0.15, -0.52],
      [0.16, -0.46],
      [0.16, -0.1],
      [0.15, 0.0],
      [0.16, 0.1],
      [0.16, 0.3],
      [0.13, 0.4],
      [0.08, 0.46],
      [0.07, 0.52],
    ]),
    mat(0xe9e4d8, { roughness: 0.2, transparent: true, opacity: 0.55 })
  );
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.14, -0.5],
      [0.15, -0.44],
      [0.15, -0.1],
      [0.14, 0.0],
      [0.15, 0.1],
      [0.15, 0.3],
      [0.0, 0.3],
    ]),
    mat(0x3b1a12, { roughness: 0.25, transparent: true, opacity: 0.9 })
  );
  put(g, new THREE.CylinderGeometry(0.073, 0.073, 0.11, 18), mat(0x1f4f9c, { roughness: 0.4 }), { y: 0.57 });
  put(g, new THREE.CylinderGeometry(0.153, 0.153, 0.16, 22), mat(0xf2eee2, { roughness: 0.55 }), { y: 0.02 });
  put(g, new THREE.CylinderGeometry(0.154, 0.154, 0.04, 22), mat(0x1f4f9c, { roughness: 0.5 }), { y: 0.02 });
  return g;
}

function maltBottle() {
  const g = new THREE.Group();
  put(
    g,
    lathe([
      [0.0, -0.5],
      [0.135, -0.5],
      [0.15, -0.44],
      [0.15, 0.14],
      [0.13, 0.24],
      [0.07, 0.38],
      [0.06, 0.48],
      [0.06, 0.5],
    ]),
    mat(0x53301a, { roughness: 0.15, transparent: true, opacity: 0.95 })
  );
  put(g, new THREE.CylinderGeometry(0.063, 0.063, 0.04, 18), mat(0xc8a53c, { metalness: 0.55, roughness: 0.35 }), { y: 0.52 });
  put(g, new THREE.CylinderGeometry(0.153, 0.153, 0.24, 24), mat(0xf1e6cf, { roughness: 0.6 }), { y: -0.06 });
  put(g, new THREE.CylinderGeometry(0.154, 0.154, 0.06, 24), mat(0x8a3b1e, { roughness: 0.5 }), { y: -0.02 });
  return g;
}

function milkCarton() {
  const g = new THREE.Group();
  const board = mat(0xf7f4ec, { roughness: 0.6 });
  // the body
  put(g, new THREE.BoxGeometry(0.42, 0.86, 0.3), board);
  // the gabled top, a wedge folded from the board
  put(g, new THREE.CylinderGeometry(0.0, 0.3, 0.2, 4, 1), board, { y: 0.53, ry: Math.PI / 4, sx: 1.0, sz: 0.72 });
  put(g, new THREE.BoxGeometry(0.3, 0.04, 0.02), mat(0xe3ded0), { y: 0.63 });
  put(g, new THREE.BoxGeometry(0.43, 0.3, 0.31), mat(0x2f6fa8, { roughness: 0.55 }), { y: 0.02 });
  put(g, new THREE.BoxGeometry(0.3, 0.08, 0.315), mat(0xf7f4ec, { roughness: 0.5 }), { y: 0.02 });
  put(g, new THREE.BoxGeometry(0.43, 0.1, 0.31), mat(0xd8e2ec, { roughness: 0.6 }), { y: -0.32 });
  return g;
}

/** The catalogue mapping. `product` must match the catalogue exactly; the tests enforce it. */
const MODELS = [
  { file: "rice-sack", product: "p1", name: "Local Rice", category: "Foodstuff", build: riceSack, accent: "#eef3e9", spin: 0.16 },
  { file: "semovita-bag", product: "p2", name: "Semovita", category: "Foodstuff", build: semovitaBag, accent: "#f8f3e4", spin: 0.16 },
  { file: "garri-bag", product: "p3", name: "Garri (Ijebu)", category: "Foodstuff", build: garriBag, accent: "#f7f1de", spin: 0.16 },
  { file: "beans-sack", product: "p4", name: "Beans (Oloyin)", category: "Foodstuff", build: beansSack, accent: "#f3ece2", spin: 0.16 },
  { file: "palm-oil-bottle", product: "p5", name: "Palm Oil", category: "Foodstuff", build: palmOilBottle, accent: "#f8ece6", spin: 0.18 },
  { file: "groundnut-oil-bottle", product: "p6", name: "Groundnut Oil", category: "Foodstuff", build: groundnutOilBottle, accent: "#fbf5e4", spin: 0.18 },
  { file: "noodle-pack", product: "p7", name: "Indomie Noodles", category: "Snacks", build: noodlePack, accent: "#fbf1e6", spin: 0.2, neutral: true },
  { file: "plantain-chips", product: "p8", name: "Plantain Chips", category: "Snacks", build: plantainChips, accent: "#f8f4e0", spin: 0.2 },
  { file: "chin-chin-tub", product: "p9", name: "Chin Chin", category: "Snacks", build: chinChinTub, accent: "#faf1e2", spin: 0.2 },
  { file: "meat-pie", product: "p10", name: "Meat Pie", category: "Snacks", build: meatPie, accent: "#fbf0e0", spin: 0.18 },
  { file: "milk-sachet", product: "p11", name: "Peak Milk", category: "Drinks & Dairy", build: milkSachet, accent: "#e8f0f9", spin: 0.2, neutral: true },
  { file: "water-bottle", product: "p12", name: "Bottled Water", category: "Drinks & Dairy", build: waterBottle, accent: "#e6f3fb", spin: 0.2 },
  { file: "cola-bottle", product: "p13", name: "Coca-Cola", category: "Drinks & Dairy", build: colaBottle, accent: "#f7ece8", spin: 0.2, neutral: true },
  { file: "yoghurt-tub", product: "p14", name: "Fresh Yoghurt", category: "Drinks & Dairy", build: yoghurtTub, accent: "#f8eef0", spin: 0.2 },
  { file: "tomatoes", product: "p15", name: "Fresh Tomatoes", category: "Fresh Produce", build: tomatoes, accent: "#fbeeea", spin: 0.14 },
  { file: "onions", product: "p16", name: "Onions", category: "Fresh Produce", build: onions, accent: "#f7f0e7", spin: 0.14 },
  { file: "yam-tubers", product: "p17", name: "Yam Tubers", category: "Fresh Produce", build: yamTubers, accent: "#f8f2e8", spin: 0.14 },
  { file: "pepper-mix", product: "p18", name: "Fresh Pepper Mix", category: "Fresh Produce", build: pepperMix, accent: "#fbeee9", spin: 0.14 },
  { file: "dish-soap", product: "p19", name: "Dish Soap", category: "Household", build: dishSoap, accent: "#eaf5f0", spin: 0.18 },
  { file: "toilet-roll", product: "p20", name: "Toilet Rolls", category: "Household", build: toiletRoll, accent: "#f7f6f2", spin: 0.18 },
  { file: "detergent-sachet", product: "p21", name: "Detergent Powder", category: "Household", build: detergentSachet, accent: "#edf1f7", spin: 0.18 },
  { file: "insect-spray", product: "p22", name: "Insecticide Spray", category: "Household", build: insectSpray, accent: "#eef4f0", spin: 0.18 },
  { file: "bread-loaf", product: "p23", name: "Bread", category: "Bakery", build: breadLoaf, accent: "#faf1e4", spin: 0.14 },
  { file: "energy-can", product: "p24", name: "Climax Energy Drink", category: "Drinks & Dairy", build: energyCan, accent: "#f4f1e8", spin: 0.2, neutral: true },
  { file: "cola-pet-bottle", product: "p25", name: "Pepsi", category: "Drinks & Dairy", build: colaPetBottle, accent: "#eef2f8", spin: 0.2, neutral: true },
  { file: "malt-bottle", product: "p26", name: "Malt", category: "Drinks & Dairy", build: maltBottle, accent: "#f7efe4", spin: 0.2 },
  { file: "milk-carton", product: "p27", name: "Dudu (Milky Drink)", category: "Drinks & Dairy", build: milkCarton, accent: "#eef3fa", spin: 0.2, neutral: true },
  { file: "body-spray", product: "p28", name: "Perfumes", category: "Beauty & Personal Care", build: bodySpray, accent: "#f1edf8", spin: 0.18 },
];

function normalise(group) {
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  const centre = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(centre);
  const height = Math.max(size.y, 0.0001);
  const scale = 1 / height;
  const holder = new THREE.Group();
  group.position.set(-centre.x, -centre.y, -centre.z);
  holder.add(group);
  holder.scale.setScalar(scale);
  holder.updateMatrixWorld(true);
  return holder;
}

function exportGlb(group) {
  return new Promise((resolve, reject) => {
    new GLTFExporter().parse(
      group,
      (result) => resolve(Buffer.from(result)),
      (error) => reject(error instanceof Error ? error : new Error(String(error?.message ?? error))),
      { binary: true, onlyVisible: true }
    );
  });
}

const manifest = { version: 1, generatedBy: "apps/web/scripts/build-product-models.mjs", models: [] };
for (const model of MODELS) {
  const scene = normalise(model.build());
  const glb = await exportGlb(scene);
  const file = join(outDir, `${model.file}.glb`);
  writeFileSync(file, glb);
  manifest.models.push({
    product: model.product,
    productName: model.name,
    category: model.category,
    src: `/static/models/${model.file}.glb`,
    bytes: glb.byteLength,
    accent: model.accent,
    spin: model.spin,
    ...(model.neutral ? { neutral: true } : {}),
    licence: "Original geometry authored for this project (CC0-1.0). No third-party assets, no brand artwork.",
    source: "apps/web/scripts/build-product-models.mjs",
  });
  console.log(`${model.file.padEnd(18)} ${model.product}  ${String(glb.byteLength).padStart(6)} bytes  ${statSync(file).size === glb.byteLength ? "ok" : "MISMATCH"}`);
}

writeFileSync(join(outDir, "catalogue.json"), `${JSON.stringify(manifest, null, 2)}\n`);
const total = manifest.models.reduce((sum, m) => sum + m.bytes, 0);
console.log(`\n${manifest.models.length} models, ${total} bytes total, manifest written to static/models/catalogue.json`);
