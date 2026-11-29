import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { isEditable, setLocked, updateElement } from '@/commands/elements';
import type { Element, Project } from '@/domain/schema';
import { fmtMm } from './format';
import { patchElements } from './layerCommands';
import { layerName } from './layerNames';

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
    if (n !== value) onCommit(n);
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
      const len = Math.hypot(el.end.x - el.start.x, el.end.y - el.start.y);
      geometry = (
        <>
          {vec(t('shell.f.start'), 'start', el.start)}
          {vec(t('shell.f.end'), 'end', el.end)}
          <ReadOnly label={t('shell.f.length')} value={fmtMm(lang, len)} unit={MM} />
          {num(t('shell.f.thickness'), el.thicknessMm, 'thicknessMm', { min: 1 })}
          {num(t('shell.f.height'), el.heightMm, 'heightMm', { min: 1 })}
          {num(t('shell.f.baseElevation'), el.baseElevationMm, 'baseElevationMm')}
          <TextField label={t('shell.f.material')} value={el.material} disabled={!editable} onCommit={(v) => set({ material: v } as Partial<Element>)} />
        </>
      );
      break;
    }
    case 'room': {
      let a = 0;
      el.outline.forEach((p, i) => { const q = el.outline[(i + 1) % el.outline.length]!; a += p.x * q.y - q.x * p.y; });
      geometry = (
        <>
          {sel(t('shell.f.roomKind'), 'roomKind', el.roomKind, 'shell.roomKind', ['room', 'storage', 'culvert', 'shaft', 'outdoor'])}
          {num(t('shell.f.floorElevation'), el.floorElevationMm, 'floorElevationMm')}
          {num(t('shell.f.ceilingHeight'), el.ceilingHeightMm, 'ceilingHeightMm', { min: 1 })}
          <ReadOnly label={t('shell.f.area')} value={fmtMm(lang, Math.abs(a) / 2 / 1e6, 2)} unit="m²" />
          <ReadOnly label={t('shell.f.points')} value={String(el.outline.length)} />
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
          {vec(t('shell.f.position'), 'position', el.position)}
          {num(t('shell.f.baseElevation'), el.baseElevationMm, 'baseElevationMm')}
          {num(t('shell.f.rotation'), el.rotationDeg, 'rotationDeg', { unit: '°', decimals: 1 })}
          <CheckField label={t('shell.f.mirrored')} value={el.mirrored} disabled={!editable} onCommit={(v) => set({ mirrored: v } as Partial<Element>)} />
        </>
      );
      break;
    case 'route':
      geometry = (
        <>
          {sel(t('shell.f.network'), 'network', el.network, 'shell.network', ['fuel', 'water-supply', 'water-return', 'ventilation', 'flue-gas', 'electrical', 'custom'])}
          {num(t('shell.f.diameter'), el.diameterMm, 'diameterMm', { min: 1 })}
          <ReadOnly label={t('shell.f.points')} value={String(el.points.length)} />
        </>
      );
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
      geometry = (
        <>
          {vec(t('shell.f.position'), 'position', el.position)}
          {num(t('shell.f.rotation'), el.rotationDeg, 'rotationDeg', { unit: '°', decimals: 1 })}
          {num(t('shell.f.mmPerPixel'), el.mmPerPixel, 'mmPerPixel', { unit: 'mm/px', decimals: 3, min: 0.001 })}
          {num(t('shell.f.opacity'), el.opacity, 'opacity', { unit: '', decimals: 2, min: 0 })}
          <ReadOnly label={t('shell.f.calibrated')} value={el.calibrated ? t('shell.yes') : t('shell.no')} />
        </>
      );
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
        <SelectField label={t('shell.f.phase')} value={el.phase} disabled={!editable} onCommit={(v) => set({ phase: v as Element['phase'] })}
          options={(['existing', 'proposed', 'demolish'] as const).map((p) => [p, t(`shell.phase.${p}`)])} />
      </Group>
      <Group title={t('shell.props.geometry')}>{geometry}</Group>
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
      </Group>
      <Group title={t('shell.props.constraints')}>
        <CheckField label={t('shell.f.locked')} value={allLocked} mixed={someLocked && !allLocked} onCommit={(v) => execute(setLocked(ids, v))} />
      </Group>
    </div>
  );
}
