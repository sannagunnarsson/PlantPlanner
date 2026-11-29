/** Measure tool: distance / angle / area / radius. Results go to the command line only. */
import type { ReactNode } from 'react';
import { midpoint, type Vec2 } from '@/geometry';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext, ToolPoint } from '../types';
import { measureAngle, measureArea, measureDistance, measureRadius } from './math';
import { Dot, OVERLAY, NS, Seg, Tag, fmtAreaM2, fmtDeg, fmtLen, matchKeyword, parsePointText } from './common';

type Mode = 'distance' | 'angle' | 'area' | 'radius';
const KEYWORDS: Record<Mode, string[]> = {
  distance: ['distance', 'dist', 'avstånd', 'avstand', 'd'],
  angle: ['angle', 'vinkel', 'a'],
  area: ['area', 'yta', 'ar'],
  radius: ['radius', 'radie', 'r'],
};
const NEEDED: Record<Mode, number> = { distance: 2, angle: 3, area: Infinity, radius: 2 };

export function createMeasureTool(): InteractiveTool {
  let mode: Mode = 'distance';
  let pts: Vec2[] = [];
  let cursor: Vec2 | null = null;
  let done: Vec2[] | null = null; // finished measurement kept as overlay until the next click
  let doneMode: Mode = 'distance';

  const reset = () => { pts = []; cursor = null; };

  function finish(ctx: ToolContext) {
    const p = pts;
    if (mode === 'distance') {
      const r = measureDistance(p[0]!, p[1]!);
      ctx.print(t('meas.out.distance', { len: fmtLen(r.length), dx: fmtLen(r.dx), dy: fmtLen(r.dy), ang: fmtDeg(r.angleDeg) }));
    } else if (mode === 'angle') {
      const a = measureAngle(p[0]!, p[1]!, p[2]!);
      if (a === null) { ctx.error(t('meas.err.degenerate')); reset(); ctx.refresh(); return; }
      ctx.print(t('meas.out.angle', { ang: fmtDeg(a) }));
    } else if (mode === 'area') {
      const r = measureArea(p);
      if (!r) { ctx.error(t('meas.err.needThree')); return; }
      ctx.print(t('meas.out.area', { area: fmtAreaM2(r.areaMm2), per: fmtLen(r.perimeterMm) }));
    } else {
      const r = measureRadius(p[0]!, p[1]!);
      ctx.print(t('meas.out.radius', { r: fmtLen(r.radius), d: fmtLen(r.diameter), c: fmtLen(r.circumference), area: fmtAreaM2(r.areaMm2) }));
    }
    done = [...p];
    doneMode = mode;
    reset();
    ctx.refresh();
  }

  function add(world: Vec2, ctx: ToolContext) {
    if (done) done = null;
    pts.push(world);
    if (pts.length >= NEEDED[mode]) finish(ctx);
    else ctx.refresh();
  }

  function shape(ps: Vec2[], m: Mode, closed: boolean, live: Vec2 | null): ReactNode {
    const all = live ? [...ps, live] : ps;
    if (all.length === 0) return null;
    const dots = ps.map((p, i) => <Dot key={i} p={p} />);
    let lines: ReactNode = null;
    let tag: ReactNode = null;
    if (m === 'distance' && all.length >= 2) {
      const [a, b] = [all[0]!, all[1]!];
      lines = <Seg a={a} b={b} />;
      tag = <Tag at={midpoint(a, b)} text={fmtLen(measureDistance(a, b).length)} />;
    } else if (m === 'angle' && all.length >= 2) {
      lines = <>{all.slice(1).map((p, i) => <Seg key={i} a={all[0]!} b={p} />)}</>;
      if (all.length === 3) {
        const a = measureAngle(all[0]!, all[1]!, all[2]!);
        if (a !== null) tag = <Tag at={all[0]!} text={fmtDeg(a)} />;
      }
    } else if (m === 'area' && all.length >= 2) {
      const d = all.map((p) => `${p.x},${p.y}`).join(' ');
      lines = closed || all.length >= 3
        ? <polygon points={d} fill={OVERLAY} fillOpacity={0.12} stroke={OVERLAY} strokeWidth={1.25} vectorEffect={NS} strokeDasharray={closed ? undefined : '6 4'} />
        : <polyline points={d} fill="none" stroke={OVERLAY} strokeWidth={1.25} vectorEffect={NS} />;
      const r = measureArea(all);
      if (r) {
        const c = all.reduce((s, p) => ({ x: s.x + p.x / all.length, y: s.y + p.y / all.length }), { x: 0, y: 0 });
        tag = <Tag at={c} text={fmtAreaM2(r.areaMm2)} />;
      }
    } else if (m === 'radius' && all.length >= 2) {
      const r = measureRadius(all[0]!, all[1]!);
      lines = (
        <>
          <circle cx={all[0]!.x} cy={all[0]!.y} r={r.radius} fill="none" stroke={OVERLAY} strokeWidth={1} vectorEffect={NS} strokeDasharray="6 4" />
          <Seg a={all[0]!} b={all[1]!} />
        </>
      );
      tag = <Tag at={midpoint(all[0]!, all[1]!)} text={`R ${fmtLen(r.radius)}`} />;
    }
    return <g pointerEvents="none">{lines}{dots}{tag}</g>;
  }

  return {
    id: 'measure',
    prompt: () => {
      const step = pts.length;
      const base = t(`meas.prompt.${mode}.${Math.min(step, mode === 'area' ? 2 : NEEDED[mode] - 1)}`);
      return `${t(`meas.mode.${mode}`)}: ${base}`;
    },
    anchor: () => (pts.length ? pts[pts.length - 1]! : null),
    onActivate: (ctx) => { ctx.print(t('meas.hint')); },
    onDeactivate: () => { reset(); done = null; },
    onPointerDown: (p: ToolPoint, ctx) => add(p.world, ctx),
    onPointerMove: (p, ctx) => { cursor = p.world; if (pts.length) ctx.refresh(); },
    onDoubleClick: (_p, ctx) => {
      if (mode === 'area' && pts.length >= 3) finish(ctx);
    },
    onKey: (key, ctx) => {
      if (key === 'Enter' && mode === 'area') {
        if (pts.length >= 3) finish(ctx); else if (pts.length) ctx.error(t('meas.err.needThree'));
        return true;
      }
      if (key === 'Backspace' && pts.length) { pts.pop(); ctx.refresh(); return true; }
      if (key === 'Escape' && (pts.length || done)) { reset(); done = null; ctx.refresh(); return true; }
      return false;
    },
    onInput: (text, ctx) => {
      for (const m of Object.keys(KEYWORDS) as Mode[]) {
        if (matchKeyword(text, KEYWORDS[m])) {
          mode = m; reset(); done = null;
          ctx.print(t('meas.modeSet', { mode: t(`meas.mode.${m}`) }));
          ctx.refresh();
          return true;
        }
      }
      if (mode === 'area' && text.trim() === '') {
        if (pts.length >= 3) finish(ctx);
        return true;
      }
      const pt = parsePointText(text, pts.length ? pts[pts.length - 1]! : null);
      if (!pt) return false;
      add(pt, ctx);
      return true;
    },
    preview: () => (
      <>
        {done && shape(done, doneMode, doneMode === 'area', null)}
        {shape(pts, mode, false, cursor && pts.length ? cursor : null)}
      </>
    ),
  };
}
