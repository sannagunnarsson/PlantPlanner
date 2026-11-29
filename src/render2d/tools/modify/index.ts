/** Registers the modify tools and the non-tool modify commands on the command line. */
import { registerTool } from '../registry';
import { registerCommandHandler } from '@/ui/commandLine';
import {
  alignSelection, distributeSelection, groupSelection, rotateSelectionBy, toggleIsolate, ungroupSelection,
} from '@/ui/modifyActions';
import { t } from '@/i18n';
import { createMoveTool, createCopyTool } from './deltaTool';
import { createRotateTool } from './rotateTool';
import { createMirrorTool } from './mirrorTool';
import { createOffsetTool } from './offsetTool';
import { createTrimTool, createExtendTool } from './trimExtendTool';
import { createAlignTool, ALIGN_KEYWORDS } from './alignTool';

registerTool('move', createMoveTool);
registerTool('copy', createCopyTool);
registerTool('rotate', createRotateTool);
registerTool('mirror', createMirrorTool);
registerTool('offset', createOffsetTool);
registerTool('trim', createTrimTool);
registerTool('extend', createExtendTool);
registerTool('align', createAlignTool);

/**
 * One-shot commands: group/ungroup/isolate, "rotate90", "align <mode>" and "distribute x|y".
 * Registered on a microtask: commandLine.ts imports the tool registry, so calling it during module
 * evaluation could run before its handler list exists.
 */
queueMicrotask(() => {
  registerCommandHandler((input, ctx) => {
    const [head = '', arg = ''] = input.trim().toLowerCase().split(/\s+/);
    switch (head) {
      case 'gruppera': case 'group':
        groupSelection();
        return true;
      case 'avgruppera': case 'ungroup': case 'delaupp':
        ungroupSelection();
        return true;
      case 'isolera': case 'isolate':
        toggleIsolate();
        return true;
      case 'rotera90': case 'rotate90':
        rotateSelectionBy(90);
        return true;
      case 'fördela': case 'fordela': case 'distribute':
        if (arg !== 'x' && arg !== 'y') {
          ctx.error(t('mod.distributeUsage'));
          return true;
        }
        distributeSelection(arg);
        return true;
      case 'justera': case 'align': {
        if (!arg) return false; // plain "align" starts the tool
        const mode = ALIGN_KEYWORDS[arg];
        if (!mode) {
          ctx.error(t('mod.alignUsage'));
          return true;
        }
        alignSelection(mode);
        return true;
      }
    }
    return false;
  });
});
