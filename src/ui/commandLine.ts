/**
 * Command line (AutoCAD style). Handlers are tried in registration order; the first to
 * return true has consumed the input. Built-in handlers (tools, undo, zoom, toggles) are
 * registered last, so extensions registered with `registerCommandHandler` can override
 * them and parse coordinates ("1000,2000", "@500<90") while a drawing tool is active.
 */
import { useUiStore, type ToolId } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { deleteElements } from '@/commands/elements';
import { t } from '@/i18n';
import { useShellStore } from './shellStore';
import { scaleToRatio } from './format';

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

const TOOL_ALIASES: Record<ToolId, string[]> = {
  select: ['select', 'markera', 'välj', 'valj', 'v'],
  pan: ['pan', 'panorera', 'h'],
  wall: ['wall', 'vägg', 'vagg', 'w'],
  room: ['room', 'rum', 'r'],
  opening: ['opening', 'öppning', 'oppning', 'door', 'dörr', 'o'],
  obstacle: ['obstacle', 'hinder'],
  component: ['component', 'komponent', 'c'],
  route: ['route', 'ledning', 'rutt', 'pipe', 'rör', 'p'],
  measure: ['measure', 'mät', 'mat', 'dist', 'm'],
  dimension: ['dimension', 'mått', 'matt', 'dim', 'd'],
  calibrate: ['calibrate', 'kalibrera'],
};

function canvasSize() {
  const el = document.querySelector('[data-canvas]');
  return { w: el?.clientWidth || 1000, h: el?.clientHeight || 700 };
}

function zoomExtents(): boolean {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  };
  for (const el of Object.values(project.elements)) {
    switch (el.type) {
      case 'room': el.outline.forEach((p) => add(p.x, p.y)); break;
      case 'wall': add(el.start.x, el.start.y); add(el.end.x, el.end.y); break;
      case 'dimension': add(el.a.x, el.a.y); add(el.b.x, el.b.y); break;
      case 'route': el.points.forEach((p) => add(p.x, p.y)); break;
      case 'obstacle': case 'component': case 'reference-image': add(el.position.x, el.position.y); break;
      case 'opening': break;
    }
  }
  if (!isFinite(minX)) return false;
  const { w, h } = canvasSize();
  const pad = 1.1;
  const spanX = Math.max(maxX - minX, 1000) * pad;
  const spanY = Math.max(maxY - minY, 1000) * pad;
  useUiStore.getState().setCamera({
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    scale: Math.min(w / spanX, h / spanY),
  });
  return true;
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
      proj.execute(deleteElements(ui.selection));
      ui.select([]);
      ctx.print(t('shell.cmd.deleted'));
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
