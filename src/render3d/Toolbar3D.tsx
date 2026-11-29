/** Compact overlay toolbar inside the 3D pane: fit, view presets, zones, sections. */
import { useEffect, useState } from 'react';
import { BoxDashed, FlipHorizontal2, Maximize, ScissorsLineDashed, SquareSplitHorizontal } from 'lucide-react';
import { useT } from '@/i18n';
import { sceneBounds, type SceneItem, type ViewPreset } from './sceneModel';
import { useView3DStore } from './view3dStore';

const PRESETS: ViewPreset[] = ['iso', 'top', 'front', 'side'];

/** Integer mm field committing on Enter/blur. */
function MmInput({ value, onCommit, label, testId, disabled = false }: { value: number; onCommit: (v: number) => void; label: string; testId: string; disabled?: boolean }) {
  const [text, setText] = useState(String(Math.round(value)));
  useEffect(() => setText(String(Math.round(value))), [value]);
  const commit = () => {
    const v = Number(text.replace(',', '.').replace(/\s/g, ''));
    if (Number.isFinite(v)) onCommit(Math.round(v));
    else setText(String(Math.round(value)));
  };
  return (
    <input
      className="pp-v3d-num"
      inputMode="numeric"
      aria-label={label}
      title={label}
      data-testid={testId}
      disabled={disabled}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') commit(); }}
    />
  );
}

export function Toolbar3D({ items }: { items: SceneItem[] }) {
  const t = useT();
  const { section, showZones, setHorizontal, setVertical, setShowZones, requestView } = useView3DStore();
  const b = sceneBounds(items);
  const axisMin = b ? (section.vertical.axis === 'x' ? b.min.x : b.min.y) : 0;
  const axisMax = b ? (section.vertical.axis === 'x' ? b.max.x : b.max.y) : 10000;

  const toggleVertical = () => {
    if (!section.vertical.enabled && b) {
      // Start in the middle of the model so the cut is visible immediately.
      setVertical({ enabled: true, positionMm: Math.round((axisMin + axisMax) / 2) });
    } else setVertical({ enabled: !section.vertical.enabled });
  };
  const setAxis = (axis: 'x' | 'y') => {
    if (!b) return setVertical({ axis });
    setVertical({ axis, positionMm: Math.round(axis === 'x' ? (b.min.x + b.max.x) / 2 : (b.min.y + b.max.y) / 2) });
  };

  return (
    <div className="pp-v3d-bar" role="toolbar" aria-label={t('v3d.toolbar')} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="pp-btn pp-icon-btn" title={t('v3d.fit')} aria-label={t('v3d.fit')} onClick={() => requestView(null)} data-testid="v3d-fit">
        <Maximize size={15} strokeWidth={1.75} />
      </button>
      <div className="pp-seg" role="group" aria-label={t('v3d.presets')}>
        {PRESETS.map((p) => (
          <button key={p} type="button" title={t(`v3d.preset.${p}Full`)} aria-label={t(`v3d.preset.${p}Full`)} onClick={() => requestView(p)} data-testid={`v3d-preset-${p}`}>
            {t(`v3d.preset.${p}`)}
          </button>
        ))}
      </div>
      <div className="pp-v3d-sep" />
      <button
        type="button" className="pp-btn pp-icon-btn" aria-pressed={showZones} title={t('v3d.zones')} aria-label={t('v3d.zones')}
        onClick={() => setShowZones(!showZones)} data-testid="v3d-zones"
      >
        <BoxDashed size={15} strokeWidth={1.75} />
      </button>
      <div className="pp-v3d-sep" />
      <button
        type="button" className="pp-btn pp-icon-btn" aria-pressed={section.horizontal.enabled} title={t('v3d.hsectionHint')} aria-label={t('v3d.hsection')}
        onClick={() => setHorizontal({ enabled: !section.horizontal.enabled })} data-testid="v3d-hsection"
      >
        <ScissorsLineDashed size={15} strokeWidth={1.75} />
      </button>
      {/* Always rendered (disabled when off) so the toolbar does not shift. */}
      <MmInput value={section.horizontal.heightMm} label={t('v3d.cutHeight')} testId="v3d-cut-height" disabled={!section.horizontal.enabled} onCommit={(v) => setHorizontal({ heightMm: v })} />
      <div className="pp-v3d-sep" />
      <button
        type="button" className="pp-btn pp-icon-btn" aria-pressed={section.vertical.enabled} title={t('v3d.vsectionHint')} aria-label={t('v3d.vsection')}
        onClick={toggleVertical} data-testid="v3d-vsection"
      >
        <SquareSplitHorizontal size={15} strokeWidth={1.75} />
      </button>
      {section.vertical.enabled && (
        <>
          <div className="pp-seg" role="group" aria-label={t('v3d.axis')}>
            {(['x', 'y'] as const).map((a) => (
              <button key={a} type="button" aria-pressed={section.vertical.axis === a} onClick={() => setAxis(a)} title={t('v3d.axis')}>
                {t(a === 'x' ? 'v3d.axisX' : 'v3d.axisY')}
              </button>
            ))}
          </div>
          <input
            type="range" className="pp-v3d-range" aria-label={t('v3d.position')} title={t('v3d.position')}
            min={Math.floor(axisMin)} max={Math.ceil(axisMax)} step={10} value={section.vertical.positionMm}
            onChange={(e) => setVertical({ positionMm: Number(e.target.value) })}
          />
          <MmInput value={section.vertical.positionMm} label={t('v3d.position')} testId="v3d-position" onCommit={(v) => setVertical({ positionMm: v })} />
          <button
            type="button" className="pp-btn pp-icon-btn" aria-pressed={section.vertical.flip} title={t('v3d.flip')} aria-label={t('v3d.flip')}
            onClick={() => setVertical({ flip: !section.vertical.flip })}
          >
            <FlipHorizontal2 size={15} strokeWidth={1.75} />
          </button>
        </>
      )}
    </div>
  );
}
