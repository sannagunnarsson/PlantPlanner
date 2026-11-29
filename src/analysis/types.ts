/**
 * Shared issue model for every analysis (route checks in M3, layout/collision rules in M4).
 * Severity classes are deliberately distinct: a geometric check never claims a layout is
 * safe, approved or compliant.
 */
import type { Id, Vec2 } from '@/domain/schema';

export type IssueSeverity =
  /** Physical overlap / hard geometric conflict. */
  | 'collision'
  /** Clearance, access or recommended-value violation. */
  | 'warning'
  /** Required data is missing, so the check could not be completed. */
  | 'missing-info'
  /** Geometrically fine, but a technical requirement must be verified by a qualified person. */
  | 'unverified';

export interface Issue {
  /** Stable id: `${ruleId}:${sorted element ids}` so issues can be tracked across re-runs. */
  id: string;
  ruleId: string;
  severity: IssueSeverity;
  /** i18n key + vars for the message. */
  messageKey: string;
  messageVars?: Record<string, string | number>;
  elementIds: Id[];
  /** Optional world location to zoom to / mark. */
  at?: Vec2;
}
