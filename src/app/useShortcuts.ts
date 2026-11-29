import { useEffect } from 'react';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { deleteElements } from '@/commands/elements';
import { TOOLS } from '@/ui/tools';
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
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) proj.redo(); else proj.undo(); return; }
      if (mod && key === 'y') { e.preventDefault(); proj.redo(); return; }
      if (mod && key === 'b') { e.preventDefault(); ui.setPanels({ left: !ui.panels.left }); return; }
      if (mod && key === 'j') { e.preventDefault(); ui.setPanels({ bottom: !ui.panels.bottom }); return; }
      if (mod || e.altKey) return;
      if (e.key === 'F3') { e.preventDefault(); ui.setSnap({ enabled: !ui.snap.enabled }); return; }
      if (e.key === 'F8') { e.preventDefault(); ui.setSnap({ ortho: !ui.snap.ortho }); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (ui.selection.length) { proj.execute(deleteElements(ui.selection)); ui.select([]); }
        return;
      }
      if (e.key === 'Escape') { ui.setTool('select'); ui.select([]); return; }
      if (!proj.project) return;
      const tool = TOOLS.find((x) => x.key.toLowerCase() === key);
      if (tool && !e.shiftKey) { e.preventDefault(); ui.setTool(tool.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
