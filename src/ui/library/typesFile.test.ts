import { describe, expect, it } from 'vitest';
import { ComponentDefinition } from '@/domain/schema';
import { findCollisions, parseTypesFile, resolveImport, serializeTypes } from './typesFile';

const def = (id: string) => ComponentDefinition.parse({ id, category: 'pump', name: 'P ' + id, widthMm: 500, depthMm: 400, heightMm: 600 });

describe('types file', () => {
  it('round-trips a valid file', () => {
    const r = parseTypesFile(serializeTypes([def('a'), def('b')]));
    expect(r.ok && r.definitions.map((d) => d.id)).toEqual(['a', 'b']);
    expect(r.ok && r.skipped).toEqual([]);
  });
  it('rejects non-JSON and wrong envelopes', () => {
    expect(parseTypesFile('{oops').ok).toBe(false);
    expect(parseTypesFile(JSON.stringify({ format: 'other', version: 1, definitions: [] })).ok).toBe(false);
    expect(parseTypesFile(JSON.stringify({ format: 'plantplanner-component-types', version: 2, definitions: [] })).ok).toBe(false);
  });
  it('skips invalid and duplicate entries but keeps valid ones', () => {
    const text = JSON.stringify({ format: 'plantplanner-component-types', version: 1, definitions: [def('a'), { id: 'x', name: 'bad' }, def('a')] });
    const r = parseTypesFile(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.definitions).toHaveLength(1);
      expect(r.skipped.map((s) => s.index)).toEqual([1, 2]);
    }
  });
  it('resolves collisions: replace, copy, skip', () => {
    const incoming = [def('a'), def('b'), def('c'), def('d')];
    expect(findCollisions(['a', 'b', 'c'], incoming)).toEqual(['a', 'b', 'c']);
    const out = resolveImport(['a', 'b', 'c'], incoming, { a: 'replace', b: 'copy', c: 'skip' });
    expect(out.map((d) => d.id).filter((i) => ['a', 'd'].includes(i))).toEqual(['a', 'd']);
    expect(out).toHaveLength(3);
    const copy = out.find((d) => d.name.endsWith('(kopia)'))!;
    expect(copy.id).not.toBe('b');
  });
});
