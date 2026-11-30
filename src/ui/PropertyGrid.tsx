import { StorageSection } from './storage/StorageSection';
import { ReferenceImageProps } from '@/import/ReferenceImageProps';
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import { useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { setElementAlternatives } from '@/commands/alternatives';
import { isEditable, setLocked, updateElement } from '@/commands/elements';
import { setRoomOutline, setWallLengthAngle, validateOutline } from '@/commands/modify';
import { angleDeg, area, perimeter, wallDirection, wallLength } from '@/geometry';
import type { Vec2 } from '@/domain/schema';
import type { Element, Project } from '@/domain/schema';
import { fmtMm } from './format';
import { patchElements } from './layerCommands';
import { layerName } from './layerNames';
import { RouteProps } from './props/RouteProps';

type T = (k: string, v?: Record<string, string | number>) => string;

export function PropertyGrid() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const selection = useUiStore((s) => s.selection);
  const els = project ? selection.map((id) => project.elements[id]).filter((e): e is Element => !!e) : [];

  return (
    <>
      <div className="pp-panel-head"><div className="pp-panel-title">{t('shell.props.title')}</div></div>
      <div className="pp-scroll">
        {!project || els.length === 0 ? <div className="pp-empty">{t('shell.props.none')}</div>
          : els.length === 1 ? <SingleProps project={project} el={els[0]!} />
          : <MultiProps project={project} els={els} />}
      </div>
    </>
  );
}

/* ---------- primitives ---------- */

function Group({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="pp-grid-group">
      <div className="pp-row" role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!open); } }}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="pp-label">{title}</span>
      </div>
      {open && <div>{children}</div>}
    </div>
  );
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pp-prop">
      <div className="pp-prop-label" title={label}>{label}</div>
      <div className="pp-prop-val">{children}</div>
    </div>
  );
}

function ReadOnly({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return <Prop label={label}><span className="pp-ro" style={{ flex: 1 }}>{value}</span>{unit && <span className="pp-unit">{unit}</span>}</Prop>;
}

/** Numeric field: commits on Enter/blur, Esc reverts. */
function NumField({ label, value, unit, onCommit, disabled, decimals = 0, min }: {
  label: string; value: number; unit?: string; onCommit: (v: number) => void; disabled?: boolean; decimals?: number; min?: number;
}) {
  const fmt = (v: number) => String(Math.round(v * 10 ** decimals) / 10 ** decimals);
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(fmt(value)); }, [value, focused]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    const n = Number(text.replace(',', '.').replace(/\s/g, ''));
    if (!text.trim() || !isFinite(n) || (min !== undefined && n < min)) { setText(fmt(value)); return; }
    // Compare at display precision so re-blurring a derived value (length, angle) never perturbs geometry.
    if (fmt(n) !== fmt(value)) onCommit(n);
    else setText(fmt(value));
  };
  return (
    <Prop label={label}>
      <input
        className="pp-input is-num" inputMode="decimal" aria-label={label} value={text} disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
        onBlur={() => { setFocused(false); commit(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur(); // blur commits exactly once
          else if (e.key === 'Escape') { e.stopPropagation(); setText(fmt(value)); e.currentTarget.blur(); }
        }}
      />
      {unit && <span className="pp-unit">{unit}</span>}
    </Prop>
  );
}

function TextField({ label, value, onCommit, disabled }: { label: string; value: string; onCommit: (v: string) => void; disabled?: boolean }) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(value); }, [value, focused]);
  const commit = () => { if (text !== value) onCommit(text); };
  return (
    <Prop label={label}>
      <input
        className="pp-input" aria-label={label} value={text} disabled={disabled}
        onChange={(e) => setText(e.target.value)} onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); commit(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur(); // blur commits exactly once
          else if (e.key === 'Escape') { e.stopPropagation(); setText(value); e.currentTarget.blur(); }
        }}
      />
    </Prop>
  );
}

function SelectField({ label, value, options, onCommit, disabled, mixed }: {
  label: string; value: string; options: [string, string][]; onCommit: (v: string) => void; disabled?: boolean; mixed?: string;
}) {
  return (
    <Prop label={label}>
      <select className="pp-input" aria-label={label} value={value} disabled={disabled} onChange={(e) => onCommit(e.target.value)}>
        {mixed && <option value="" disabled>{mixed}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </Prop>
  );
}

function CheckField({ label, value, onCommit, disabled, mixed }: { label: string; value: boolean; onCommit: (v: boolean) => void; disabled?: boolean; mixed?: boolean }) {
  return (
    <Prop label={label}>
      <input
        type="checkbox" aria-label={label} checked={value} disabled={disabled} style={{ margin: '0 6px' }}
        ref={(el) => { if (el) el.indeterminate = !!mixed; }}
        onChange={(e) => onCommit(e.target.checked)}
      />
    </Prop>
  );
}

function AlternativeField({ project, els, disabled }: { project: Project; els: Element[]; disabled?: boolean }) {
  const t: T = useT();
  const execute = useProjectStore((s) => s.execute);
  if (project.alternatives.length === 0) return null;
  const ids = els.map((e) => e.id);
  const count = (altId: string) => els.filter((e) => e.alternativeIds.includes(altId)).length;
  const allShared = els.every((e) => e.alternativeIds.length === 0);
  return (
    <Prop label={t('shell.alt.memberOf')}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '2px 0' }} data-testid="prop-alternatives">
        {project.alternatives.map((a) => {
          const n = count(a.id);
          return (
            <label key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox" aria-label={a.name} checked={n === els.length} disabled={disabled}
                ref={(el) => { if (el) el.indeterminate = n > 0 && n < els.length; }}
                onChange={(e) => {
                  // Per element: add/remove this alternative, keeping its other memberships.
                  const cur = els.map((x) => x.alternativeIds);
                  const next = e.target.checked ? cur.map((c) => (c.includes(a.id) ? c : [...c, a.id])) : cur.map((c) => c.filter((x) => x !== a.id));
                  // Group elements with identical resulting lists into one command each.
                  const groups = new Map<string, { ids: string[]; alts: string[] }>();
                  next.forEach((alts, i) => {
                    const k = alts.slice().sort().join('|');
                    const g = groups.get(k) ?? { ids: [], alts };
                    g.ids.push(ids[i]!);
                    groups.set(k, g);
                  });
                  for (const g of groups.values()) execute(setElementAlternatives(g.ids, g.alts));
                }}
              />
              {a.name}
            </label>
          );
        })}
        {allShared && <span className="pp-muted">{t('shell.alt.shared')}</span>}
      </div>
    </Prop>
  );
}

/* ---------- room vertex table ---------- */

function Cell({ value, onCommit, disabled, label }: { value: number; onCommit: (v: number) => void; disabled?: boolean; label: string }) {
  const fmt = (v: number) => String(Math.round(v * 10) / 10);
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(fmt(value)); }, [value, focused]);
  const commit = () => {
    const n = Number(text.replace(',', '.').replace(/\s/g, ''));
    if (!text.trim() || !isFinite(n)) { setText(fmt(value)); return; }
    if (n !== value) onCommit(n); else setText(fmt(value));
  };
  return (
    <input
      className="pp-input is-num" inputMode="decimal" aria-label={label} value={text} disabled={disabled} style={{ minWidth: 0 }}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') { e.stopPropagation(); setText(fmt(value)); e.currentTarget.blur(); }
      }}
    />
  );
}

/** Editable vertex list. Edits that would leave fewer than 3 vertices or a self-intersecting outline are rejected. */
function VertexTable({ outline, onChange, disabled }: { outline: Vec2[]; onChange: (o: Vec2[]) => void; disabled?: boolean }) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const tryChange = (next: Vec2[]) => {
    const err = validateOutline(next);
    if (err) { setError(t(`mod.room.err.${err}`)); return; }
    setError(null);
    onChange(next);
  };
  const setPt = (i: number, patch: Partial<Vec2>) => tryChange(outline.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const insertAfter = (i: number) => {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    const next = outline.slice();
    next.splice(i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    tryChange(next);
  };
  const remove = (i: number) => tryChange(outline.filter((_, k) => k !== i));
  return (
    <div style={{ padding: '2px 8px 6px' }} data-testid="room-vertices">
      <div style={{ display: 'grid', gridTemplateColumns: '18px 1fr 1fr 48px', gap: 3, alignItems: 'center' }}>
        <span className="pp-unit">#</span><span className="pp-unit">X (mm)</span><span className="pp-unit">Y (mm)</span><span />
        {outline.map((p, i) => (
          <VertexRow key={i} i={i} p={p} disabled={disabled} canRemove={outline.length > 3}
            onX={(v) => setPt(i, { x: v })} onY={(v) => setPt(i, { y: v })} onAdd={() => insertAfter(i)} onRemove={() => remove(i)} />
        ))}
      </div>
      {error && <div role="alert" style={{ color: 'var(--color-danger)', paddingTop: 4 }}>{error}</div>}
    </div>
  );
}

function VertexRow({ i, p, disabled, canRemove, onX, onY, onAdd, onRemove }: {
  i: number; p: Vec2; disabled?: boolean; canRemove: boolean; onX: (v: number) => void; onY: (v: number) => void; onAdd: () => void; onRemove: () => void;
}) {
  const t = useT();
  return (
    <>
      <span className="pp-unit">{i + 1}</span>
      <Cell value={p.x} onCommit={onX} disabled={disabled} label={`${t('mod.prop.vertex')} ${i + 1} X`} />
      <Cell value={p.y} onCommit={onY} disabled={disabled} label={`${t('mod.prop.vertex')} ${i + 1} Y`} />
      <span style={{ display: 'inline-flex' }}>
        <button type="button" className="pp-btn pp-icon-btn" disabled={disabled} title={t('mod.prop.addVertex')} aria-label={`${t('mod.prop.addVertex')} ${i + 1}`} onClick={onAdd}><Plus size={12} /></button>
        <button type="button" className="pp-btn pp-icon-btn" disabled={disabled || !canRemove} title={t('mod.prop.removeVertex')} aria-label={`${t('mod.prop.removeVertex')} ${i + 1}`} onClick={onRemove}><Minus size={12} /></button>
      </span>
    </>
  );
}

/* ---------- single selection ---------- */

const MM = 'mm';

function SingleProps({ project, el }: { project: Project; el: Element }) {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const execute = useProjectStore((s) => s.execute);
  const editable = isEditable(project, el);
  const set = (patch: Partial<Element>) => execute(updateElement(el.id, patch));
  const num = (label: string, value: number, key: string, o: { unit?: string; min?: number; decimals?: number } = {}) => (
    <NumField label={label} value={value} unit={o.unit ?? MM} min={o.min} decimals={o.decimals} disabled={!editable}
      onCommit={(v) => set({ [key]: v } as Partial<Element>)} />
  );
  const vec = (label: string, key: string, p: { x: number; y: number }) => (
    <>
      <NumField label={`${label} X`} value={p.x} unit={MM} disabled={!editable} onCommit={(v) => set({ [key]: { ...p, x: v } } as Partial<Element>)} />
      <NumField label={`${label} Y`} value={p.y} unit={MM} disabled={!editable} onCommit={(v) => set({ [key]: { ...p, y: v } } as Partial<Element>)} />
    </>
  );
  const sel = (label: string, key: string, value: string, prefix: string, options: string[]) => (
    <SelectField label={label} value={value} disabled={!editable} onCommit={(v) => set({ [key]: v } as Partial<Element>)}
      options={options.map((o) => [o, t(`${prefix}.${o}`)])} />
  );

  let geometry: ReactNode = null;
  switch (el.type) {
    case 'wall': {
      const len = wallLength(el);
      const ang = len > 0 ? angleDeg(wallDirection(el)) : 0;
      geometry = (
        <>
          {vec(t('shell.f.start'), 'start', el.start)}
          {vec(t('shell.f.end'), 'end', el.end)}
          <NumField label={t('shell.f.length')} value={len} unit={MM} min={1} decimals={1} disabled={!editable}
            onCommit={(v) => execute(setWallLengthAngle(el.id, v, ang))} />
          <NumField label={t('mod.prop.angle')} value={ang} unit="°" decimals={2} disabled={!editable}
            onCommit={(v) => execute(setWallLengthAngle(el.id, len, v))} />
          {num(t('shell.f.thickness'), el.thicknessMm, 'thicknessMm', { min: 1 })}
          {num(t('shell.f.height'), el.heightMm, 'heightMm', { min: 1 })}
          {num(t('shell.f.baseElevation'), el.baseElevationMm, 'baseElevationMm')}
          <TextField label={t('shell.f.material')} value={el.material} disabled={!editable} onCommit={(v) => set({ material: v } as Partial<Element>)} />
        </>
      );
      break;
    }
    case 'room': {
      geometry = (
        <>
          {sel(t('shell.f.roomKind'), 'roomKind', el.roomKind, 'shell.roomKind', ['room', 'storage', 'culvert', 'shaft', 'outdoor'])}
          {num(t('shell.f.floorElevation'), el.floorElevationMm, 'floorElevationMm')}
          {num(t('shell.f.ceilingHeight'), el.ceilingHeightMm, 'ceilingHeightMm', { min: 1 })}
          <ReadOnly label={t('shell.f.area')} value={fmtMm(lang, area(el.outline) / 1e6, 2)} unit="m²" />
          <ReadOnly label={t('mod.prop.perimeter')} value={fmtMm(lang, perimeter(el.outline) / 1000, 2)} unit="m" />
          <ReadOnly label={t('shell.f.points')} value={String(el.outline.length)} />
          <VertexTable outline={el.outline} disabled={!editable} onChange={(o) => execute(setRoomOutline(el.id, o))} />
        </>
      );
      break;
    }
    case 'opening':
      geometry = (
        <>
          {sel(t('shell.f.openingKind'), 'openingKind', el.openingKind, 'shell.openingKind', ['door', 'window', 'opening', 'hatch'])}
          {num(t('shell.f.offsetAlong'), el.offsetAlongMm, 'offsetAlongMm')}
          {num(t('shell.f.width'), el.widthMm, 'widthMm', { min: 1 })}
          {num(t('shell.f.height'), el.heightMm, 'heightMm', { min: 1 })}
          {num(t('shell.f.sill'), el.sillHeightMm, 'sillHeightMm', { min: 0 })}
          {sel(t('shell.f.swing'), 'swing', el.swing, 'shell.swing', ['none', 'left-in', 'right-in', 'left-out', 'right-out'])}
        </>
      );
      break;
    case 'obstacle':
      geometry = (
        <>
          {sel(t('shell.f.obstacleKind'), 'obstacleKind', el.obstacleKind, 'shell.obstacleKind', ['column', 'beam', 'obstacle', 'stair', 'slope'])}
          {vec(t('shell.f.position'), 'position', el.position)}
          {num(t('shell.f.rotation'), el.rotationDeg, 'rotationDeg', { unit: '°', decimals: 1 })}
          {num(t('shell.f.width'), el.widthMm, 'widthMm', { min: 1 })}
          {num(t('shell.f.depth'), el.depthMm, 'depthMm', { min: 1 })}
          {num(t('shell.f.height'), el.heightMm, 'heightMm', { min: 1 })}
          {num(t('shell.f.baseElevation'), el.baseElevationMm, 'baseElevationMm')}
        </>
      );
      break;
    case 'component':
      geometry = (
        <>
          <ReadOnly label={t('shell.f.definition')} value={project.componentDefinitions[el.definitionId]?.name ?? el.definitionId} />
          {project.componentDefinitions[el.definitionId] && (
            <>
              <ReadOnly label={t('shell.f.width')} value={fmtMm(lang, project.componentDefinitions[el.definitionId]!.widthMm)} unit={MM} />
              <ReadOnly label={t('shell.f.depth')} value={fmtMm(lang, project.componentDefinitions[el.definitionId]!.depthMm)} unit={MM} />
              <ReadOnly label={t('shell.f.height')} value={fmtMm(lang, project.componentDefinitions[el.definitionId]!.heightMm)} unit={MM} />
              <div className="pp-empty" style={{ padding: '2px 8px 4px' }}>{t('mod.prop.sizeFromDefinition')}</div>
            </>
          )}
          {vec(t('shell.f.position'), 'position', el.position)}
          {num(t('shell.f.baseElevation'), el.baseElevationMm, 'baseElevationMm')}
          {num(t('shell.f.rotation'), el.rotationDeg, 'rotationDeg', { unit: '°', decimals: 1 })}
          <CheckField label={t('shell.f.mirrored')} value={el.mirrored} disabled={!editable} onCommit={(v) => set({ mirrored: v } as Partial<Element>)} />
        </>
      );
      break;
    case 'route':
      geometry = <RouteProps project={project} el={el} />;
      break;
    case 'dimension': {
      const len = Math.hypot(el.b.x - el.a.x, el.b.y - el.a.y);
      geometry = (
        <>
          {vec(t('shell.f.pointA'), 'a', el.a)}
          {vec(t('shell.f.pointB'), 'b', el.b)}
          <ReadOnly label={t('shell.f.length')} value={fmtMm(lang, len)} unit={MM} />
          {num(t('shell.f.dimOffset'), el.offsetMm, 'offsetMm')}
        </>
      );
      break;
    }
    case 'reference-image':
      geometry = <ReferenceImageProps el={el} />;
      break;
  }

  return (
    <div>
      {!editable && <div className="pp-empty" style={{ padding: '4px 8px', borderBottom: '1px solid var(--color-rule)' }}>{t('shell.props.lockedHint')}</div>}
      <Group title={t('shell.props.identity')}>
        <ReadOnly label={t('shell.f.type')} value={t(`shell.type.${el.type}`)} />
        <TextField label={t('shell.f.name')} value={el.name} disabled={!editable} onCommit={(v) => set({ name: v })} />
        <SelectField label={t('shell.f.level')} value={el.levelId} disabled={!editable} onCommit={(v) => set({ levelId: v })} options={project.levels.map((l) => [l.id, l.name])} />
        <SelectField label={t('shell.f.layer')} value={el.layerId} disabled={!editable} onCommit={(v) => set({ layerId: v })} options={project.layers.map((l) => [l.id, layerName(l, t)])} />
        <AlternativeField project={project} els={[el]} disabled={!editable} />
        <SelectField label={t('shell.f.phase')} value={el.phase} disabled={!editable} onCommit={(v) => set({ phase: v as Element['phase'] })}
          options={(['existing', 'proposed', 'demolish'] as const).map((p) => [p, t(`shell.phase.${p}`)])} />
      </Group>
      <Group title={t('shell.props.geometry')}>{geometry}</Group>
      {el.type === 'room' && <StorageSection el={el} />}
      <Group title={t('shell.props.constraints')}>
        <CheckField label={t('shell.f.locked')} value={el.locked} onCommit={(v) => execute(setLocked([el.id], v))} />
        <CheckField label={t('shell.f.hidden')} value={el.hidden} onCommit={(v) => set({ hidden: v })} />
      </Group>
      <Group title={t('shell.props.notes')} defaultOpen={!!el.notes}>
        <TextField label={t('shell.f.notes')} value={el.notes} disabled={!editable} onCommit={(v) => set({ notes: v })} />
      </Group>
    </div>
  );
}

/* ---------- multi selection ---------- */

function MultiProps({ project, els }: { project: Project; els: Element[] }) {
  const t: T = useT();
  const execute = useProjectStore((s) => s.execute);
  const ids = els.map((e) => e.id);
  const common = <K extends 'phase' | 'layerId'>(k: K) => (els.every((e) => e[k] === els[0]![k]) ? (els[0]![k] as string) : '');
  const allLocked = els.every((e) => e.locked);
  const someLocked = els.some((e) => e.locked);
  const mixedStr = t('shell.mixed');
  return (
    <div>
      <div className="pp-empty" style={{ paddingBottom: 6 }}>
        <div style={{ fontWeight: 600, color: 'var(--color-ink)' }}>{t('shell.props.multi', { count: els.length })}</div>
        <div>{t('shell.props.multiHint')}</div>
      </div>
      <Group title={t('shell.props.identity')}>
        <SelectField label={t('shell.f.phase')} value={common('phase')} mixed={mixedStr}
          options={(['existing', 'proposed', 'demolish'] as const).map((p) => [p, t(`shell.phase.${p}`)])}
          onCommit={(v) => execute(patchElements(ids, { phase: v as Element['phase'] }))} />
        <SelectField label={t('shell.f.layer')} value={common('layerId')} mixed={mixedStr}
          options={project.layers.map((l) => [l.id, layerName(l, t)])}
          onCommit={(v) => execute(patchElements(ids, { layerId: v }))} />
        <AlternativeField project={project} els={els} disabled={els.every((e) => !isEditable(project, e))} />
      </Group>
      <Group title={t('shell.props.constraints')}>
        <CheckField label={t('shell.f.locked')} value={allLocked} mixed={someLocked && !allLocked} onCommit={(v) => execute(setLocked(ids, v))} />
      </Group>
    </div>
  );
}
