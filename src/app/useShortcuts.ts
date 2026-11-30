import { useEffect } from 'react';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { TOOLS, requestTool } from '@/ui/tools';
import { deleteSelection, duplicateSelection, focusCommandInput, redoWithLog, selectAllVisible, undoWithLog, zoomToSelection } from '@/ui/selectionActions';
import { forwardToolKey, hasActiveTool } from '@/render2d/Viewport2D';
import { zoomExtents } from '@/ui/commandLine';
import { useShellStore } from '@/ui/shellStore';
import { saveNow } from './projectSession';

function inField(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useShellStore.getState().dialog) return;
      const ui = useUiStore.getState();
      const proj = useProjectStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 's') { e.preventDefault(); void saveNow(); return; }
      if (inField(e.target)) return;
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) redoWithLog(); else undoWithLog(); return; }
      if (mod && key === 'y') { e.preventDefault(); redoWithLog(); return; }
      if (mod && key === 'b') { e.preventDefault(); ui.setPanels({ left: !ui.panels.left }); return; }
      if (mod && key === 'j') { e.preventDefault(); ui.setPanels({ bottom: !ui.panels.bottom }); return; }
      if (mod && key === 'd') { e.preventDefault(); if (ui.selection.length && proj.project) duplicateSelection(); return; }
      if (mod && key === 'a') { e.preventDefault(); if (proj.project && !hasActiveTool()) selectAllVisible(); return; }
      if (mod && key === '0') { e.preventDefault(); void zoomExtents(); return; }
      if (mod || e.altKey) return;
      if (e.key === 'Home') { e.preventDefault(); if (e.shiftKey) { if (ui.selection.length) zoomToSelection(); } else void zoomExtents(); return; }
      if (e.key === 'F3') { e.preventDefault(); ui.setSnap({ enabled: !ui.snap.enabled }); return; }
      if (e.key === 'F8') { e.preventDefault(); ui.setSnap({ ortho: !ui.snap.ortho }); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (ui.selection.length) deleteSelection();
        return;
      }
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); if (ui.selection.length) zoomToSelection(); return; }
      if (e.key === 'Escape') { ui.setTool('select'); ui.select([]); return; }
      if (!proj.project) return;
      if (hasActiveTool()) {
        // Dynamic input: numbers / relative / polar prefixes go to the command line.
        if (/^[0-9\-@<]$/.test(e.key)) { e.preventDefault(); focusCommandInput(e.key); return; }
        // A draw tool gets the key first (e.g. 'c' = close); only unused keys act as tool shortcuts.
        if (e.key.length === 1 && forwardToolKey(e.key)) { e.preventDefault(); return; }
      }
      const tool = TOOLS.find((x) => x.key.toLowerCase() === key);
      if (tool && !e.shiftKey) { e.preventDefault(); requestTool(tool.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
