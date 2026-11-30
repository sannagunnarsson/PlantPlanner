/**
 * Interactive canvas tool contract (Milestone 2).
 *
 * The viewport owns pointer handling, snapping and camera. When the active ToolId has a
 * registered InteractiveTool, the viewport forwards events to it with points already
 * snapped (and ortho/angle constrained relative to `tool.anchor(ctx)`), renders
 * `tool.preview(ctx)` inside the world-space <g> (Y-up, mm), and routes command-line
 * input to `tool.onInput` before the built-in handlers.
 *
 * Tools are plain objects created by a factory; they keep their own mutable state and
 * call `ctx.refresh()` when their preview changes. They mutate the project ONLY through
 * `ctx.execute(command)` (one command per completed operation, never per mouse move).
 *
 * Every tool must also be fully operable from the command line (exact coordinates,
 * relative "@dx;dy", polar "@len<angle", plain length along the current direction),
 * using geometry.parseCoordinateInput / parseLength / parseAngle.
 */
import type { ReactNode } from 'react';
import type { Command } from '@/store/projectStore';
import type { Element, Id, Project, Vec2 } from '@/domain/schema';
import type { SnapResult } from '@/geometry/snapping';
import type { ToolId } from '@/store/uiStore';

export interface ToolPoint {
  /** Final world point (snapped/constrained) in mm. */
  world: Vec2;
  /** Raw cursor world point before snapping. */
  raw: Vec2;
  snap: SnapResult | null;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
}

export interface ToolContext {
  project: Project;
  /** Screen pixels per mm (for hit tolerances and preview sizes). */
  scale: number;
  /** Currently selected ids (read-only snapshot). */
  selection: Id[];
  /** Active level and the layer new elements of a given type should go on. */
  levelId: Id;
  layerFor: (type: Element['type']) => Id;
  /** Active alternative id or null (new proposed elements may be assigned to it). */
  activeAlternativeId: Id | null;
  execute: (command: Command) => void;
  select: (ids: Id[]) => void;
  /** Command-line output (already translated text). */
  print: (text: string) => void;
  error: (text: string) => void;
  /** Re-render the preview. */
  refresh: () => void;
  /** Leave this tool and return to 'select'. */
  exit: () => void;
  /** Hit-test the topmost element at a world point (same priority as selection). */
  pick: (world: Vec2) => Element | null;
}

export interface InteractiveTool {
  id: ToolId;
  /** Command-line prompt for the current step (translated), e.g. "Ange startpunkt". */
  prompt: (ctx: ToolContext) => string;
  /** Point that ortho/angle snapping and relative input are measured from, if any. */
  anchor: (ctx: ToolContext) => Vec2 | null;
  /** Snap candidates to exclude (e.g. the element being edited). */
  excludeFromSnap?: (ctx: ToolContext) => Id[];
  /** Rank wall face corners above centreline endpoints (room outline on the inner face). */
  preferFaceCorners?: () => boolean;
  /** True when the next point is free (opposite rectangle corner): no ortho/angle/perpendicular from the anchor. */
  freePoint?: () => boolean;
  onActivate?: (ctx: ToolContext) => void;
  /** Called when the tool is left (Esc, other tool). Must discard uncommitted state. */
  onDeactivate?: (ctx: ToolContext) => void;
  onPointerDown: (p: ToolPoint, ctx: ToolContext) => void;
  onPointerMove: (p: ToolPoint, ctx: ToolContext) => void;
  onPointerUp?: (p: ToolPoint, ctx: ToolContext) => void;
  /** Double-click (e.g. finish polyline). */
  onDoubleClick?: (p: ToolPoint, ctx: ToolContext) => void;
  /** Return true if handled. Enter/Escape/Backspace are forwarded here first. */
  onKey?: (key: string, ctx: ToolContext) => boolean;
  /** Command-line text while the tool is active. Return true if consumed. */
  onInput?: (text: string, ctx: ToolContext) => boolean;
  /** True when the tool draws its own live dimension label, so the viewport's length/angle readout is hidden. */
  ownLabel?: (ctx: ToolContext) => boolean;
  /** World-space SVG preview (inside the Y-up world <g>). */
  preview?: (ctx: ToolContext) => ReactNode;
}

export type ToolFactory = () => InteractiveTool;
