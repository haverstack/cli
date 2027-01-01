import { describe, expect, it } from 'vitest';
import type { FieldDef, TypeSchema } from '@haverstack/core';
import { validateAgainstSchema } from '../src/record/validate.js';

const paths = (schema: TypeSchema, content: Record<string, unknown>) =>
  validateAgainstSchema(content, schema).map((i) => `${i.path}: ${i.message}`);

describe('validateAgainstSchema', () => {
  it('accepts content that matches the schema', () => {
    const schema: TypeSchema = {
      title: { kind: 'string', required: true },
      count: { kind: 'number' },
      done: { kind: 'boolean' },
      when: { kind: 'date' },
    };
    expect(
      validateAgainstSchema({ title: 'x', count: 2, done: true, when: '2026-01-02' }, schema),
    ).toEqual([]);
  });

  it('flags a missing required field', () => {
    expect(paths({ title: { kind: 'string', required: true } }, {})).toContain(
      'title: required field is missing',
    );
  });

  it('flags scalar kind mismatches by path', () => {
    const schema: TypeSchema = { n: { kind: 'number' }, b: { kind: 'boolean' } };
    const out = paths(schema, { n: 'seven', b: 1 });
    expect(out).toContain('n: expected number, got string');
    expect(out).toContain('b: expected boolean, got number');
  });

  it('checks the ISO 8601 shape for date fields', () => {
    const schema: TypeSchema = { d: { kind: 'date' } };
    expect(validateAgainstSchema({ d: '2026-01-02' }, schema)).toEqual([]);
    expect(validateAgainstSchema({ d: '2026-01-02T10:30:00Z' }, schema)).toEqual([]);
    expect(paths(schema, { d: 'March 1' })[0]).toMatch(/^d: expected an ISO 8601 date/);
    expect(paths(schema, { d: '2026-13-40' })[0]).toMatch(/ISO 8601/);
  });

  it('requires a 64-hex fileId for file-ref', () => {
    const schema: TypeSchema = { f: { kind: 'file-ref' } };
    expect(validateAgainstSchema({ f: 'a'.repeat(64) }, schema)).toEqual([]);
    expect(paths(schema, { f: 'nope' })[0]).toMatch(/64-character lowercase hex/);
  });

  it('recurses into arrays and objects with indexed paths', () => {
    const schema: TypeSchema = {
      emails: {
        kind: 'array',
        items: { kind: 'object', properties: { value: { kind: 'string', required: true } } },
      },
    };
    const out = paths(schema, { emails: [{ value: 'a@b' }, { label: 'home' }] });
    expect(out).toContain('emails[1].value: required field is missing');
  });

  it('rejects reserved keys and field names with metacharacters', () => {
    // Computed keys create own properties even for "__proto__" (the literal
    // form would invoke the prototype setter instead).
    const content: Record<string, unknown> = { ['__proto__']: 1, ['a.b']: 2 };
    const out = validateAgainstSchema(content, {}).map((i) => i.path);
    expect(out).toContain('__proto__');
    expect(out).toContain('a.b');
  });

  it('rejects a field the schema does not declare, at every depth', () => {
    const schema: TypeSchema = {
      title: { kind: 'string' },
      address: { kind: 'object', properties: { city: { kind: 'string' } } },
    };
    const out = paths(schema, { title: 'x', extra: 1, address: { city: 'NYC', zip: '10001' } });
    expect(out).toContain('extra: not declared in the type’s schema');
    expect(out).toContain('address.zip: not declared in the type’s schema');
  });

  it('holds an open container to its own kind but not its interior', () => {
    const schema: TypeSchema = {
      blob: { kind: 'object', open: true },
      list: { kind: 'array', open: true },
    };
    expect(
      validateAgainstSchema(
        { blob: { anything: 'goes', nested: { ok: true } }, list: [1, 'x', null] },
        schema,
      ),
    ).toEqual([]);
    expect(paths(schema, { blob: [1, 2] })[0]).toMatch(/blob: expected a mapping/);
    expect(paths(schema, { list: { not: 'a list' } })[0]).toMatch(/list: expected a list/);
  });

  it('still checks field-name metacharacters inside an open container', () => {
    const schema: TypeSchema = { blob: { kind: 'object', open: true } };
    const out = paths(schema, { blob: { ['a.b']: 1 } });
    expect(out.some((m) => m.startsWith('blob.a.b:'))).toBe(true);
  });
});

describe('values core would refuse', () => {
  it('holds an enum to its declared values', () => {
    const schema = { state: { kind: 'enum' as const, values: ['open', 'done'] } };
    expect(validateAgainstSchema({ state: 'done' }, schema)).toEqual([]);
    expect(validateAgainstSchema({ state: 'later' }, schema)).toEqual([
      { path: 'state', message: 'expected one of "open", "done", got "later"' },
    ]);
  });

  it('names the path and allowed values of an enum inside arrays and objects', () => {
    const schema: TypeSchema = {
      tasks: {
        kind: 'array',
        items: { kind: 'object', properties: { state: { kind: 'enum', values: ['open'] } } },
      },
    };
    expect(paths(schema, { tasks: [{ state: 'shut' }] })).toEqual([
      'tasks[0].state: expected one of "open", got "shut"',
    ]);
  });

  it.each([NaN, Infinity, -Infinity])('refuses %s, declared or inside an open container', (n) => {
    const schema: TypeSchema = {
      n: { kind: 'number' },
      blob: { kind: 'object', open: true },
      list: { kind: 'array', open: true },
    };
    expect(paths(schema, { n, blob: { a: { b: n } }, list: [0, [n]] })).toEqual([
      `n: expected a finite number, got ${n}`,
      `blob.a.b: expected a finite number, got ${n}`,
      `list[1][0]: expected a finite number, got ${n}`,
    ]);
  });

  // `levels` lists around a scalar put that scalar `levels` deep.
  const nest = (levels: number): unknown => (levels === 0 ? 1 : [nest(levels - 1)]);

  it('holds an open container to core’s nesting limit', () => {
    const schema: TypeSchema = {
      list: { kind: 'array', open: true },
      blob: { kind: 'object', open: true },
    };
    expect(validateAgainstSchema({ list: nest(32), blob: { a: nest(31) } }, schema)).toEqual([]);
    expect(paths(schema, { list: nest(33), blob: { a: nest(32) } })).toEqual([
      `list${'[0]'.repeat(33)}: nested deeper than 32 levels`,
      `blob.a${'[0]'.repeat(32)}: nested deeper than 32 levels`,
    ]);
  });

  it('holds declared containers to the same limit', () => {
    let def: FieldDef = { kind: 'number' };
    for (let i = 0; i < 33; i++) def = { kind: 'array', items: def };
    expect(paths({ deep: def }, { deep: nest(33) })).toEqual([
      `deep${'[0]'.repeat(33)}: nested deeper than 32 levels`,
    ]);
  });

  it('reports a container that holds itself more than once without walking it forever', () => {
    const loop: unknown[] = [];
    loop.push(loop, loop);
    expect(paths({ blob: { kind: 'array', open: true } }, { blob: loop })).toEqual([
      'blob[0]: expected a JSON value, got a circular reference',
      'blob[1]: expected a JSON value, got a circular reference',
    ]);
  });

  it('refuses values YAML can express that are not plain JSON', () => {
    const schema: TypeSchema = {
      blob: { kind: 'object', open: true },
      shape: { kind: 'object', properties: {} },
    };
    const loop: unknown[] = [];
    loop.push(loop);
    const content = { blob: { tags: new Set(['a']), when: new Date(0), loop }, shape: new Set() };
    expect(paths(schema, content)).toEqual([
      'blob.tags: expected a JSON value, got Set',
      'blob.when: expected a JSON value, got Date',
      'blob.loop[0]: expected a JSON value, got a circular reference',
      'shape: expected a mapping, got Set',
    ]);
  });
});
