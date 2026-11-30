/**
 * Command line (AutoCAD style). Handlers are tried in registration order; the first to
 * return true has consumed the input. Built-in handlers (tools, undo, zoom, toggles) are
 * registered last, so extensions registered with `registerCommandHandler` can override
 * them and parse coordinates ("1000,2000", "@500<90") while a drawing tool is active.
 */
import { fitToExtents } from '@/render2d/fit';
import { useUiStore, type ToolId } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { t } from '@/i18n';
import { useShellStore } from './shellStore';
import { scaleToRatio } from './format';
import { isToolImplemented, plannedToolText } from './tools';
import { deleteSelection, zoomToSelection } from './selectionActions';

export interface CommandContext {
  /** Write an output line to the command log. */
  print: (text: string) => void;
  /** Write an error line to the command log. */
  error: (text: string) => void;
}

/** Return true if the input was handled. May be async. */
export type CommandHandler = (input: string, ctx: CommandContext) => boolean | Promise<boolean>;

const extra: CommandHandler[] = [];

/** Register an extension handler. Returns an unregister function. */
export function registerCommandHandler(handler: CommandHandler): () => void {
  extra.push(handler);
  return () => {
    const i = extra.indexOf(handler);
    if (i >= 0) extra.splice(i, 1);
  };
}

const TOOL_ALIASES: Partial<Record<ToolId, string[]>> = {
  select: ['select', 'markera', 'välj', 'valj', 'v'],
  pan: ['pan', 'panorera', 'h'],
  wall: ['wall', 'vägg', 'vagg', 'w'],
  room: ['room', 'rum', 'r'],
  opening: ['opening', 'öppning', 'oppning', 'door', 'dörr', 'o'],
  obstacle: ['obstacle', 'hinder', 'b'],
  component: ['component', 'komponent', 'c'],
  route: ['route', 'ledning', 'rutt', 'pipe', 'rör', 'p'],
  measure: ['measure', 'mät', 'mat', 'dist', 'm'],
  dimension: ['dimension', 'mått', 'matt', 'dim', 'd'],
  calibrate: ['calibrate', 'kalibrera'],
  move: ['move', 'flytta'],
  copy: ['copy', 'kopiera', 'co'],
  rotate: ['rotate', 'rotera', 'ro'],
  mirror: ['mirror', 'spegla', 'mi'],
  offset: ['offset', 'förskjut', 'forskjut', 'of'],
  trim: ['trim', 'trimma', 'tr'],
  extend: ['extend', 'förläng', 'forlang', 'ex'],
  align: ['align', 'justera'],
};

/** Fit the view to the real geometry of all visible elements (render2d owns the extents logic). */
function zoomExtents(): boolean {
  return fitToExtents();
}

export function zoomBy(factor: number) {
  const { camera, setCamera } = useUiStore.getState();
  setCamera({ scale: Math.min(Math.max(camera.scale * factor, 0.001), 20) });
}
export { zoomExtents };

const builtin: CommandHandler = (input, ctx) => {
  const [head = '', ...rest] = input.trim().toLowerCase().split(/\s+/);
  const ui = useUiStore.getState();
  const proj = useProjectStore.getState();

  for (const [tool, names] of Object.entries(TOOL_ALIASES) as [ToolId, string[]][]) {
    if (names.includes(head) && rest.length === 0) {
      if (!isToolImplemented(tool)) {
        ctx.print(plannedToolText(tool));
        return true;
      }
      ui.setTool(tool);
      ctx.print(t('shell.cmd.tool', { name: t(`shell.tool.${tool}`) }));
      return true;
    }
  }
  switch (head) {
    case 'undo': case 'ångra': case 'angra': case 'u':
      if (proj.undoStack.length) { proj.undo(); ctx.print(t('shell.cmd.undo')); } else ctx.print(t('shell.cmd.nothing'));
      return true;
    case 'redo': case 'gör': case 'gorom': case 'görom': case 'y':
      if (proj.redoStack.length) { proj.redo(); ctx.print(t('shell.cmd.redo')); } else ctx.print(t('shell.cmd.nothing'));
      return true;
    case 'zoom': case 'z': {
      const arg = rest[0] ?? 'e';
      if (arg === 'in' || arg === '+') zoomBy(1.25);
      else if (arg === 'out' || arg === 'ut' || arg === '-') zoomBy(0.8);
      else if (arg === 's' || arg === 'sel' || arg === 'markering' || arg === 'o') { if (!ui.selection.length || !zoomToSelection()) { ctx.print(t('shell.cmd.nothing')); return true; } }
      else if (!zoomExtents()) { ctx.print(t('shell.cmd.nothing')); return true; }
      ctx.print(t('shell.cmd.zoom', { n: scaleToRatio(useUiStore.getState().camera.scale).toLocaleString(ui.language === 'sv' ? 'sv-SE' : 'en-GB') }));
      return true;
    }
    case 'snap': case 'snappa': case 'grid': case 'rutnät': case 'rutnat': case 'ortho': {
      const key = head.startsWith('sn') ? 'enabled' : head.startsWith('ort') ? 'ortho' : 'grid';
      const next = !ui.snap[key];
      ui.setSnap({ [key]: next });
      const name = t(key === 'enabled' ? 'shell.snap' : key === 'grid' ? 'shell.grid' : 'shell.ortho');
      ctx.print(t('shell.cmd.toggle', { name, state: t(next ? 'shell.cmd.on' : 'shell.cmd.off') }));
      return true;
    }
    case 'delete': case 'del': case 'erase': case 'radera': case 'ta': {
      if (!ui.selection.length) { ctx.print(t('shell.cmd.nothing')); return true; }
      const outcome = deleteSelection();
      if (outcome === 'deleted') ctx.print(t('shell.cmd.deleted'));
      else if (outcome === 'pending') ctx.print(t('shell.del.title'));
      else ctx.print(t('canvas.locked'));
      return true;
    }
    case 'save': case 'spara':
      void import('@/app/projectSession').then((m) => m.saveNow()).then(() => ctx.print(t('shell.cmd.saved')));
      return true;
    case 'clear': case 'cls': case 'rensa':
      useShellStore.getState().clearLog();
      return true;
  }
  return false;
};

/** Run one line of input: echoes it, then dispatches to handlers. */
export async function runCommand(input: string): Promise<void> {
  const text = input.trim();
  if (!text) return;
  const shell = useShellStore.getState();
  shell.pushLog('in', text);
  const ctx: CommandContext = {
    print: (s) => useShellStore.getState().pushLog('out', s),
    error: (s) => useShellStore.getState().pushLog('err', s),
  };
  for (const h of [...extra, builtin]) {
    try {
      if (await h(text, ctx)) return;
    } catch (e) {
      ctx.error(e instanceof Error ? e.message : String(e));
      return;
    }
  }
  ctx.error(t('shell.cmd.unknown', { cmd: text }));
}
