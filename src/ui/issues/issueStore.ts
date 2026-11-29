import { create } from 'zustand';
import type { IssueSeverity } from '@/analysis/types';
import { ALL_SEVERITIES, type IssueSource, type SeverityFilter } from './issueModel';

interface IssueUiState {
  focusedIssueId: string | null;
  severities: SeverityFilter;
  source: IssueSource;
  onlySelection: boolean;
  /** "Visa problemmarkörer": markers and focus outline in the 2D plan. */
  showMarkers: boolean;
  setFocused: (id: string | null) => void;
  toggleSeverity: (s: IssueSeverity) => void;
  setSource: (s: IssueSource) => void;
  setOnlySelection: (v: boolean) => void;
  setShowMarkers: (v: boolean) => void;
}

export const useIssueStore = create<IssueUiState>((set) => ({
  focusedIssueId: null,
  severities: { ...ALL_SEVERITIES },
  source: 'all',
  onlySelection: false,
  showMarkers: true,
  setFocused: (focusedIssueId) => set({ focusedIssueId }),
  toggleSeverity: (s) => set((st) => ({ severities: { ...st.severities, [s]: !st.severities[s] } })),
  setSource: (source) => set({ source }),
  setOnlySelection: (onlySelection) => set({ onlySelection }),
  setShowMarkers: (showMarkers) => set({ showMarkers }),
}));
