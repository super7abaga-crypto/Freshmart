/** Decisions about when the storefront offers 3D, kept pure so they can be tested without a browser. */

export interface ModelEntry {
  product: string;
  productName: string;
  category: string;
  src: string;
  accent?: string;
  spin?: number;
}

export interface CatalogueManifest {
  version: number;
  models: ModelEntry[];
}

export interface DeviceFacts {
  /** A WebGL context could be created. */
  webgl: boolean;
  /** The browser is asking to save data. */
  saveData: boolean;
  /** The connection reports itself as slow. */
  slowNetwork?: boolean;
}

/**
 * 3D is an enhancement: it is offered only where the device can render it without costing the
 * customer their data plan. Everything else keeps the product photographs.
 */
export function shouldOffer3D(facts: DeviceFacts): boolean {
  if (!facts.webgl) return false;
  if (facts.saveData) return false;
  if (facts.slowNetwork) return false;
  return true;
}

export function modelFor(manifest: CatalogueManifest | null, productId: string): ModelEntry | null {
  if (!manifest || !Array.isArray(manifest.models)) return null;
  return manifest.models.find((entry) => entry.product === productId) ?? null;
}

/**
 * The homepage shelf shows one product per category, so the storefront reads as a supermarket rather
 * than a pile of one kind of item.
 */
export function pickShelfItems(manifest: CatalogueManifest | null, limit = 6): ModelEntry[] {
  if (!manifest || !Array.isArray(manifest.models)) return [];
  const seen = new Set<string>();
  const picked: ModelEntry[] = [];
  for (const entry of manifest.models) {
    if (seen.has(entry.category)) continue;
    seen.add(entry.category);
    picked.push(entry);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** A model is only ever shown for the product it was built for: the names must agree. */
export function isModelForProduct(entry: ModelEntry, productName: string): boolean {
  const norm = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, " ");
  return norm(entry.productName) === norm(productName);
}

/** What the browser can tell us about the device the catalogue is being read on. */
export interface CardFacts {
  webgl: boolean;
  saveData: boolean;
  slowNetwork?: boolean;
  /** navigator.deviceMemory, in GB, when the browser reports it. */
  memoryGb?: number;
  /** navigator.hardwareConcurrency, when the browser reports it. */
  cores?: number;
  /** A coarse pointer, i.e. a phone or a tablet. */
  touchFirst?: boolean;
}

/**
 * How many product cards may hold a live model at once. Zero means the catalogue keeps its
 * photographs: a device that is short of memory, saving data or without WebGL must not pay for 3D.
 */
export function cardBudget(facts: CardFacts): number {
  if (!facts.webgl) return 0;
  if (facts.saveData) return 0;
  if (facts.slowNetwork) return 0;
  if (facts.memoryGb !== undefined && facts.memoryGb > 0 && facts.memoryGb <= 2) return 0;
  if (facts.cores !== undefined && facts.cores > 0 && facts.cores <= 2) return 4;
  return facts.touchFirst ? 6 : 12;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a card's model is drawn on the shared overlay canvas. The rect arrives in page coordinates
 * (from getBoundingClientRect) and the answer is in canvas coordinates, where y counts up from the
 * bottom, which is what WebGL's viewport and scissor rectangles expect.
 */
export function cardFrame(
  rect: Box,
  band: { top: number; bottom: number },
  viewport: { width: number; height: number },
  minimum = 8
): { x: number; y: number; width: number; height: number } | null {
  const top = Math.max(rect.top, band.top, 0);
  const bottom = Math.min(rect.bottom, band.bottom, viewport.height);
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, viewport.width);
  const height = Math.round(bottom - top);
  const width = Math.round(right - left);
  if (height < minimum || width < minimum) return null;
  return { x: Math.round(left), y: Math.round(viewport.height - Math.round(bottom)), width, height };
}

export interface CardSlotPlan {
  /** Cards that give their slot back, oldest first. */
  evict: string[];
  /** Cards that take a free slot, in the order they were asked for. */
  fill: string[];
}

/**
 * Decide which cards hold a live model. The catalogue can show twenty-eight cards and a phone may only
 * afford six models, so the slots go to the cards that are asking for one, best first: `priority` is
 * ordered, on-screen cards ahead of cards that are merely near the viewport.
 *
 * Eviction is decided before filling, and a card that is not in the wanted set loses its slot: deciding
 * this the other way round leaves the freed slot empty until some other event comes along, which is how
 * a customer who scrolls to the end of the catalogue ends up looking at photographs. `keep` is the card
 * a finger is turning, which must not be torn down mid-drag.
 */
export function planCards(order: string[], priority: string[], budget: number, keep?: string): CardSlotPlan {
  const target = priority.slice(0, Math.max(0, budget));
  if (keep && order.includes(keep) && !target.includes(keep)) target.push(keep);
  const wanted = new Set(target);
  const evict = order.filter((id) => !wanted.has(id));
  const kept = order.filter((id) => wanted.has(id));
  const fill = target.filter((id) => !kept.includes(id));
  return { evict, fill };
}

/**
 * Order the cards that want a model, the one filling the most of the screen first. `coverage` is the
 * share of a card that is visible, as the browser's IntersectionObserver reports it: on a page where the
 * whole grid fits in the viewport every card intersects it, and only the coverage tells the card the
 * customer is looking at from the sliver at the top edge. Ties keep catalogue order.
 */
export function rankCards(ids: string[], coverage: Map<string, number>): string[] {
  return ids
    .map((id, index) => ({ id, index, share: coverage.get(id) ?? 0 }))
    .sort((a, b) => b.share - a.share || a.index - b.index)
    .map((entry) => entry.id);
}
