/**
 * Simple fictional example (built through the UI by QA and exported): a ~6 × 4 m boiler room,
 * storage room, door, boiler resized to 2000×1200×1800, fuel and water routes and an obstacle.
 */
import type { Project } from '@/domain/schema';
import { parseProject } from '@/persistence/migrations';
import data from './exampleSimpleBoilerRoom.json';

/** A fresh copy with its own id, so opening the example never overwrites an existing project. */
export function createExampleProject(id: string): Project {
  const now = new Date().toISOString();
  return { ...parseProject(structuredClone(data)), id, isDemo: true, createdAt: now, updatedAt: now };
}
