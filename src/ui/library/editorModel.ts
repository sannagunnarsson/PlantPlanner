/**
 * Form model for the component type editor. Numbers are kept as strings while editing so
 * that "empty" can mean "unknown" (null) and half-typed values do not get rewritten.
 * Pure (no React); converted to/from ComponentDefinition and validated with Zod on save.
 */
import { ComponentDefinition, type NetworkKind, type PortDef, type SourcedValue, type ZoneDef } from '@/domain/schema';

export type Vertical = 'horizontal' | 'up' | 'down';
export type Source = SourcedValue['source'];

export interface FormPort {
  id: string;
  name: string;
  network: NetworkKind;
  flow: PortDef['flow'];
  x: string; y: string; z: string;
  angleDeg: string;
  vertical: Vertical;
  diameterMm: string;
  compatibleWith: NetworkKind[];
  /** Preserved untouched. */
  parameters: PortDef['parameters'];
}
export interface FormZone {
  id: string; name: string; kind: ZoneDef['kind'];
  cx: string; cy: string; width: string; depth: string; minZ: string; maxZ: string;
}
export interface FormParam { key: string; value: string; unit: string; source: Source }
export interface FormDoc { title: string; url: string }

export interface FormModel {
  id: string;
  isDemo: boolean;
  name: string;
  category: ComponentDefinition['category'];
  manufacturer: string;
  model: string;
  notes: string;
  widthMm: string; depthMm: string; heightMm: string;
  shape: ComponentDefinition['shape'];
  weightKg: string;
  ports: FormPort[];
  zones: FormZone[];
  params: FormParam[];
  purchaseCostSek: string;
  installationCostSek: string;
  docs: FormDoc[];
}

/** Boiler keys pre-listed in the technical data tab. Values stay empty: we never invent manufacturer data. */
export const BOILER_PARAMS: { key: string; unit: string }[] = [
  { key: 'nominalPowerKw', unit: 'kW' },
  { key: 'minPowerKw', unit: 'kW' },
  { key: 'efficiencyPct', unit: '%' },
  { key: 'fuelMoistureMaxPct', unit: '%' },
  { key: 'fuelTypes', unit: '' },
  { key: 'flueConnection', unit: '' },
  { key: 'supplyConnection', unit: '' },
  { key: 'returnConnection', unit: '' },
  { key: 'fuelInletConnection', unit: '' },
];

export const SOURCES: Source[] = ['manufacturer', 'user-estimate', 'demo', 'unknown'];

const num = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(round(n)));
const round = (n: number) => Math.round(n * 1000) / 1000;

export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(',', '.');
  if (t === '') return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** Direction vector from plan angle + vertical choice. */
export function directionFrom(angleDeg: number, vertical: Vertical): { x: number; y: number; z: number } {
  if (vertical === 'up') return { x: 0, y: 0, z: 1 };
  if (vertical === 'down') return { x: 0, y: 0, z: -1 };
  const a = (angleDeg * Math.PI) / 180;
  return { x: round(Math.cos(a)), y: round(Math.sin(a)), z: 0 };
}

export function directionToForm(d: { x: number; y: number; z: number }): { angleDeg: number; vertical: Vertical } {
  if (d.z > 0.7) return { angleDeg: 0, vertical: 'up' };
  if (d.z < -0.7) return { angleDeg: 0, vertical: 'down' };
  const a = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  return { angleDeg: round(a), vertical: 'horizontal' };
}

export function toForm(def: ComponentDefinition): FormModel {
  return {
    id: def.id, isDemo: def.isDemo, name: def.name, category: def.category, manufacturer: def.manufacturer, model: def.model, notes: def.notes,
    widthMm: num(def.widthMm), depthMm: num(def.depthMm), heightMm: num(def.heightMm), shape: def.shape, weightKg: num(def.weightKg),
    ports: def.ports.map((p) => {
      const d = directionToForm(p.direction);
      return {
        id: p.id, name: p.name, network: p.network, flow: p.flow, x: num(p.local.x), y: num(p.local.y), z: num(p.local.z),
        angleDeg: String(d.angleDeg), vertical: d.vertical, diameterMm: num(p.diameterMm), compatibleWith: [...p.compatibleWith], parameters: { ...p.parameters },
      };
    }),
    zones: def.zones.map((z) => ({
      id: z.id, name: z.name, kind: z.kind, cx: num(z.center.x), cy: num(z.center.y), width: num(z.widthMm), depth: num(z.depthMm), minZ: num(z.minZMm), maxZ: num(z.maxZMm),
    })),
    params: Object.entries(def.parameters).map(([key, v]) => ({ key, value: v.value === null ? '' : String(v.value), unit: v.unit, source: v.source })),
    purchaseCostSek: num(def.purchaseCostSek), installationCostSek: num(def.installationCostSek),
    docs: def.documentation.map((d) => ({ ...d })),
  };
}

/** Ensure the boiler keys are listed (empty, source unknown) when the category is boiler. */
export function withBoilerParams(params: FormParam[]): FormParam[] {
  const have = new Set(params.map((p) => p.key));
  return [...params, ...BOILER_PARAMS.filter((b) => !have.has(b.key)).map((b) => ({ key: b.key, value: '', unit: b.unit, source: 'unknown' as Source }))];
}

function paramValue(s: string): number | string | null {
  const t = s.trim();
  if (t === '') return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) && /^[-+]?[\d.,]+(e[-+]?\d+)?$/i.test(t) ? n : t;
}

/** Raw (unvalidated) definition from the form. NaN stays NaN so Zod flags it. */
export function fromForm(f: FormModel): unknown {
  const params: Record<string, SourcedValue> = {};
  for (const p of f.params) {
    const key = p.key.trim();
    if (!key) continue;
    const value = paramValue(p.value);
    params[key] = { value, unit: p.unit.trim(), source: value === null ? 'unknown' : p.source };
  }
  return {
    id: f.id, isDemo: f.isDemo, name: f.name.trim(), category: f.category, manufacturer: f.manufacturer.trim(), model: f.model.trim(), notes: f.notes,
    widthMm: parseNum(f.widthMm), depthMm: parseNum(f.depthMm), heightMm: parseNum(f.heightMm), shape: f.shape,
    weightKg: parseNum(f.weightKg) ?? null,
    ports: f.ports.map((p) => ({
      id: p.id, name: p.name.trim(), network: p.network, flow: p.flow,
      local: { x: parseNum(p.x) ?? 0, y: parseNum(p.y) ?? 0, z: parseNum(p.z) ?? 0 },
      direction: directionFrom(parseNum(p.angleDeg) ?? 0, p.vertical),
      diameterMm: parseNum(p.diameterMm), compatibleWith: p.compatibleWith, parameters: p.parameters,
    })),
    zones: f.zones.map((z) => ({
      id: z.id, name: z.name.trim(), kind: z.kind, center: { x: parseNum(z.cx) ?? 0, y: parseNum(z.cy) ?? 0 },
      widthMm: parseNum(z.width), depthMm: parseNum(z.depth), minZMm: parseNum(z.minZ) ?? 0, maxZMm: parseNum(z.maxZ) ?? 2000,
    })),
    parameters: params,
    purchaseCostSek: parseNum(f.purchaseCostSek) ?? null,
    installationCostSek: parseNum(f.installationCostSek) ?? null,
    documentation: f.docs.filter((d) => d.title.trim() || d.url.trim()).map((d) => ({ title: d.title.trim(), url: d.url.trim() })),
  };
}

export type FormErrors = Record<string, string>;

/** Validate with the domain schema. Keys are dotted Zod paths, e.g. "widthMm" or "ports.0.diameterMm". */
export function validateForm(f: FormModel): { def: ComponentDefinition | null; errors: FormErrors } {
  const errors: FormErrors = {};
  const dup = new Set<string>();
  f.params.forEach((p, i) => {
    const k = p.key.trim();
    if (!k) return;
    if (dup.has(k)) errors[`params.${i}.key`] = 'duplicate';
    dup.add(k);
  });
  if (!f.name.trim()) errors['name'] = 'required';
  const r = ComponentDefinition.safeParse(fromForm(f));
  if (!r.success) {
    for (const i of r.error.issues) {
      const key = i.path.join('.');
      if (errors[key]) continue;
      errors[key] = i.code === 'too_small' ? 'positive' : i.code === 'invalid_type' ? 'number' : 'invalid';
    }
  }
  return { def: Object.keys(errors).length ? null : (r.success ? r.data : null), errors };
}

export type TabId = 'general' | 'geometry' | 'ports' | 'zones' | 'tech' | 'cost';

/** Map an error key to the tab that shows it. */
export function tabForError(key: string): TabId {
  const head = key.split('.')[0]!;
  if (head === 'ports') return 'ports';
  if (head === 'zones') return 'zones';
  if (head === 'parameters' || head === 'params') return 'tech';
  if (head === 'purchaseCostSek' || head === 'installationCostSek' || head === 'documentation') return 'cost';
  if (['widthMm', 'depthMm', 'heightMm', 'weightKg', 'shape'].includes(head)) return 'geometry';
  return 'general';
}

/** Soft warnings for a port: position outside the footprint (+-50 mm) or z outside 0..height. */
export function portWarnings(p: FormPort, f: FormModel): ('outsideXY' | 'outsideZ')[] {
  const w = parseNum(f.widthMm), d = parseNum(f.depthMm), h = parseNum(f.heightMm);
  const x = parseNum(p.x) ?? 0, y = parseNum(p.y) ?? 0, z = parseNum(p.z) ?? 0;
  const out: ('outsideXY' | 'outsideZ')[] = [];
  if (w && d && w > 0 && d > 0 && (Math.abs(x) > w / 2 + 50 || Math.abs(y) > d / 2 + 50)) out.push('outsideXY');
  if (h && h > 0 && (z < 0 || z > h)) out.push('outsideZ');
  return out;
}

/** Quick-add maintenance zones computed from the footprint. Front = -Y side in plan. */
export type QuickZone = 'front800' | 'back600' | 'left600' | 'right600';
export function quickZone(kind: QuickZone, f: FormModel, id: string, name: string): FormZone | null {
  const w = parseNum(f.widthMm), d = parseNum(f.depthMm), h = parseNum(f.heightMm);
  if (!w || !d || !(w > 0) || !(d > 0)) return null;
  const maxZ = h && h > 0 ? h : 2000;
  const base = { id, name, kind: 'maintenance' as const, minZ: '0', maxZ: String(maxZ) };
  switch (kind) {
    case 'front800': return { ...base, cx: '0', cy: String(-(d / 2 + 400)), width: String(w), depth: '800' };
    case 'back600': return { ...base, cx: '0', cy: String(d / 2 + 300), width: String(w), depth: '600' };
    case 'left600': return { ...base, cx: String(-(w / 2 + 300)), cy: '0', width: '600', depth: String(d) };
    case 'right600': return { ...base, cx: String(w / 2 + 300), cy: '0', width: '600', depth: String(d) };
  }
}
