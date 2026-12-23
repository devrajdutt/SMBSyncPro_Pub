export const PHONE_SNAPSHOT_ENC_SCHEMA = 'smbsyncpro.phone_snapshot.enc.v1';
export const PHONE_SNAPSHOT_ENC_AAD = 'SMB_PHONE_SNAPSHOT_V1';
export const PHONE_SNAPSHOT_KDF_ITERATIONS = 250000;

export interface EncryptedPhoneSnapshotEnvelope {
  schema: typeof PHONE_SNAPSHOT_ENC_SCHEMA;
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // Base64 16-byte random salt
  iv: string; // Base64 12-byte random IV
  ciphertext: string; // Base64 AES-256-GCM ciphertext + tag
  encryptedAt: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return c.subtle;
}

async function deriveSnapshotKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export function isEncryptedPhoneSnapshot(rawJson: string): boolean {
  try {
    const parsed = JSON.parse(rawJson || '{}');
    return Boolean(parsed && typeof parsed === 'object' && parsed.schema === PHONE_SNAPSHOT_ENC_SCHEMA);
  } catch {
    return false;
  }
}

export async function encryptPhoneSnapshot(
  plaintextJson: string,
  passphrase: string
): Promise<EncryptedPhoneSnapshotEnvelope> {
  const trimmed = (passphrase || '').trim();
  if (trimmed.length < 6) {
    throw new Error('Snapshot encryption password must be at least 6 characters.');
  }
  const subtle = getSubtle();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveSnapshotKey(trimmed, salt, PHONE_SNAPSHOT_KDF_ITERATIONS, ['encrypt']);
  const ciphertext = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: new TextEncoder().encode(PHONE_SNAPSHOT_ENC_AAD) as BufferSource,
    },
    key,
    new TextEncoder().encode(plaintextJson) as BufferSource
  );

  return {
    schema: PHONE_SNAPSHOT_ENC_SCHEMA,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PHONE_SNAPSHOT_KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    encryptedAt: Date.now(),
  };
}

export async function decryptPhoneSnapshot(
  envelopeOrJson: EncryptedPhoneSnapshotEnvelope | string,
  passphrase: string
): Promise<string> {
  const envelope: EncryptedPhoneSnapshotEnvelope =
    typeof envelopeOrJson === 'string' ? JSON.parse(envelopeOrJson) : envelopeOrJson;

  if (
    !envelope ||
    envelope.schema !== PHONE_SNAPSHOT_ENC_SCHEMA ||
    envelope.alg !== 'AES-256-GCM' ||
    envelope.kdf !== 'PBKDF2-SHA256'
  ) {
    throw new Error('Unsupported encrypted phone snapshot format.');
  }
  const trimmed = (passphrase || '').trim();
  if (!trimmed) {
    throw new Error('Enter the snapshot password to decrypt this backup.');
  }

  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ct = base64ToBytes(envelope.ciphertext);
  const iterations = Math.max(100000, Number(envelope.iterations) || PHONE_SNAPSHOT_KDF_ITERATIONS);

  const key = await deriveSnapshotKey(trimmed, salt, iterations, ['decrypt']);
  try {
    const plainBytes = await getSubtle().decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: new TextEncoder().encode(PHONE_SNAPSHOT_ENC_AAD) as BufferSource,
      },
      key,
      ct as BufferSource
    );
    return new TextDecoder().decode(plainBytes);
  } catch {
    throw new Error('Incorrect snapshot password or corrupted backup file.');
  }
}
