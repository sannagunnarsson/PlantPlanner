/** Every analysis for the active alternative: geometric route checks + layout rules. */
import type { Project } from '@/domain/schema';
import { checkAllRoutes } from '@/networks/routes';
import { analyzeLayout } from './layout';
import type { Issue } from './types';

export type { Issue, IssueSeverity } from './types';
export { analyzeLayout } from './layout';

export function analyzeAll(project: Project): Issue[] {
  return [...analyzeLayout(project), ...checkAllRoutes(project)];
}
