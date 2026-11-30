/** Transient state of the export dialog (not part of the project). */
import { create } from 'zustand';
import type { PlanScale } from '@/export/planSvg';
import type { ScheduleKind } from '@/export/schedules';
import { useProjectStore } from '@/store/projectStore';

export type ExportKind = 'svg' | 'png' | 'csv' | 'report';
export const EXPORT_KINDS: readonly ExportKind[] = ['svg', 'png', 'csv', 'report'];

export interface ExportState {
  open: boolean;
  kind: ExportKind;
  /** null = all alternatives / whole project. */
  alternativeId: string | null;
  scale: PlanScale;
  dpi: 150 | 300;
  schedule: ScheduleKind;
  includeDimensions: boolean;
  includeIssues: boolean;
  busy: boolean;
  error: string | null;
  set: (patch: Partial<Omit<ExportState, 'set'>>) => void;
}

export const useExportStore = create<ExportState>((set) => ({
  open: false,
  kind: 'svg',
  alternativeId: null,
  scale: 'fit-A3',
  dpi: 150,
  schedule: 'components',
  includeDimensions: true,
  includeIssues: true,
  busy: false,
  error: null,
  set: (patch) => set(patch),
}));

/** Open the export dialog, optionally on a given format. Defaults to the active alternative. */
export function openExportDialog(kind?: ExportKind): void {
  const project = useProjectStore.getState().project;
  if (!project) return;
  const prev = useExportStore.getState();
  const known = prev.alternativeId !== null && project.alternatives.some((a) => a.id === prev.alternativeId);
  const alt = known ? prev.alternativeId : (project.activeAlternativeId ?? project.alternatives[0]?.id ?? null);
  useExportStore.setState({ open: true, kind: kind ?? prev.kind, alternativeId: alt, busy: false, error: null });
}

export function closeExportDialog(): void {
  useExportStore.setState({ open: false, busy: false, error: null });
}
