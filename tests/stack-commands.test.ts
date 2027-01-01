import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stackAdd, stackList, stackRemove, stackUse } from '../src/commands/stack.js';
import { loadConfig } from '../src/config.js';
import { generateAndStoreKey } from '../src/keys.js';
import { keysDir } from '../src/paths.js';
import { withTempEnv, type TempEnv } from './helpers.js';

let env: TempEnv;
beforeEach(async () => {
  env = await withTempEnv();
});
afterEach(() => env.cleanup());

describe('stackAdd', () => {
  it('adds a local profile with an absolute path and makes it the default', async () => {
    const { data, text: msg } = await stackAdd('scratch', { path: 'notes/s.db' });
    expect(data).toEqual({
      name: 'scratch',
      profile: { path: join(process.cwd(), 'notes/s.db') },
      madeDefault: true,
    });
    expect(msg).toMatch(/local file/);
    expect(msg).toMatch(/default profile/);

    const config = await loadConfig();
    expect(config.default).toBe('scratch');
    expect(config.profiles.scratch.path).toBe(join(process.cwd(), 'notes/s.db'));
  });

  it('adds a server profile: generates a key, stores the DID and key ref', async () => {
    const msg = (await stackAdd('work', { url: 'https://stack.example.com' })).text;
    expect(msg).toMatch(/Grant this DID/);

    const { work } = (await loadConfig()).profiles;
    expect(work.url).toBe('https://stack.example.com');
    expect(work.did).toMatch(/^did:key:z/);
    expect(work.key).toBe('work.jwk.json');
    await stat(join(keysDir(), 'work.jwk.json'));
  });

  it.each([
    ['a valid key', undefined],
    ['not a valid key', 'not a key\n'],
  ])('refuses and leaves untouched a key file that is %s', async (_, contents) => {
    const file = join(keysDir(), 'work.jwk.json');
    if (contents === undefined) {
      await generateAndStoreKey('work');
    } else {
      await mkdir(keysDir(), { recursive: true });
      await writeFile(file, contents);
    }
    const before = await readFile(file);

    await expect(stackAdd('work', { url: 'https://x' })).rejects.toThrow(
      `A key file already exists at ${file}, and it won't be overwritten. ` +
        'Choose another profile name, or move the file away.',
    );

    expect(await readFile(file)).toEqual(before);
    expect((await loadConfig()).profiles).toEqual({});
  });

  it('carries --expected-owner into the profile', async () => {
    await stackAdd('work', { url: 'https://x', expectedOwner: 'did:key:zOwner' });
    expect((await loadConfig()).profiles.work.expectedOwner).toBe('did:key:zOwner');
  });

  it('refuses a name that already exists', async () => {
    await stackAdd('work', { url: 'https://x' });
    await expect(stackAdd('work', { url: 'https://y' })).rejects.toThrow(/already exists/);
  });

  it('requires exactly one of --url / --path', async () => {
    await expect(stackAdd('bad', {})).rejects.toThrow(/exactly one/);
    await expect(stackAdd('bad', { url: 'https://x', path: 'y.db' })).rejects.toThrow(
      /exactly one/,
    );
  });

  it('rejects an unusable profile name', async () => {
    await expect(stackAdd('../evil', { path: 'x.db' })).rejects.toThrow(/Invalid profile name/);
  });
});

describe('stackList', () => {
  it('guides the user when there are no profiles', async () => {
    expect((await stackList()).text).toMatch(/No profiles yet/);
  });

  it('marks the default with a star', async () => {
    await stackAdd('work', { url: 'https://stack.example.com' });
    await stackAdd('scratch', { path: 's.db' });
    const listing = (await stackList()).text;
    expect(listing).toMatch(/^\* work /m);
    expect(listing).toMatch(/^ {2}scratch .*local/m);
  });
});

describe('stackUse', () => {
  it('switches the default and rejects an unknown profile', async () => {
    await stackAdd('work', { url: 'https://x' });
    await stackAdd('scratch', { path: 's.db' });
    expect((await stackUse('scratch')).data).toEqual({ default: 'scratch', previous: 'work' });
    expect((await loadConfig()).default).toBe('scratch');
    await expect(stackUse('nope')).rejects.toThrow(/No profile/);
  });
});

describe('stackRemove', () => {
  it('leaves the name unusable for a new key while the old key file is there', async () => {
    await stackAdd('work', { url: 'https://x' });
    const file = join(keysDir(), 'work.jwk.json');
    const before = await readFile(file);
    await stackRemove('work');

    await expect(stackAdd('work', { url: 'https://x' })).rejects.toThrow(file);

    expect(await readFile(file)).toEqual(before);
    expect((await loadConfig()).profiles.work).toBeUndefined();
  });

  it('drops the profile, keeps the key, and clears a stale default', async () => {
    await stackAdd('work', { url: 'https://x' });
    const { data, text: msg } = await stackRemove('work');
    expect(data).toMatchObject({
      name: 'work',
      profile: { url: 'https://x' },
      wasDefault: true,
    });

    expect(msg).toMatch(/left at/);
    expect(msg).toMatch(/was the default/);

    const config = await loadConfig();
    expect(config.profiles.work).toBeUndefined();
    expect(config.default).toBeUndefined();
    // key file is deliberately not deleted
    await stat(join(keysDir(), 'work.jwk.json'));
  });
});
