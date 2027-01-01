/**
 * DID key custody. Core takes a signer and leaves where the private key lives
 * to the app; here that is `@haverstack/keys`' `FileKeyStore`, one `0600` JWK
 * file per key under the keys dir. A profile's `key` field is the filename.
 * See docs/design.md § Identity and key custody.
 */

import { join } from 'node:path';
import { credentialFromStore, KeyStoreError } from '@haverstack/keys/store';
import { FileKeyStore } from '@haverstack/keys/node';
import { keysDir } from './paths.js';

export type StoredKey = {
  did: string;
  /** Value for `Profile.key` — resolvable by `loadSigner`. */
  keyRef: string;
};

/** A signing callback bound to a private key — the shape `DidCredential` wants. */
export type Signer = (payload: Uint8Array) => Promise<Uint8Array>;

const store = new FileKeyStore({ path: (keyRef) => join(keysDir(), keyRef) });

/** A file that isn't a valid key counts: it must not be overwritten either. */
async function keyFileExists(keyRef: string): Promise<boolean> {
  try {
    return (await store.get(keyRef)) !== null;
  } catch (err) {
    if (err instanceof KeyStoreError && err.code === 'invalid-key') return true;
    throw err;
  }
}

/** Generate a did:key for `profileName`, refusing to replace an existing key file. */
export async function generateAndStoreKey(profileName: string): Promise<StoredKey> {
  const keyRef = `${profileName}.jwk.json`;
  // `create` replaces whatever is there, and a lost private key can't be recovered.
  if (await keyFileExists(keyRef)) {
    throw new Error(
      `A key file already exists at ${keyLocation(keyRef)}, and it won't be overwritten. ` +
        'Choose another profile name, or move the file away.',
    );
  }
  const { did } = await store.create(keyRef);
  return { did, keyRef };
}

/** The signer for a profile's stored key. */
export async function loadSigner(keyRef: string): Promise<Signer> {
  if (keyRef === 'keychain') {
    throw new Error('OS-keychain key storage is not implemented yet; re-add the profile.');
  }
  try {
    return (await credentialFromStore(store, keyRef)).sign;
  } catch (err) {
    if (err instanceof KeyStoreError && err.code === 'no-key') {
      throw new Error(`Key file "${keyRef}" not found under ${keysDir()}.`, { cause: err });
    }
    throw err;
  }
}

/** Human-readable location of a profile's key, for messages. */
export function keyLocation(keyRef: string): string {
  return keyRef === 'keychain' ? 'the OS keychain' : join(keysDir(), keyRef);
}
