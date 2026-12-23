import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHONE_SNAPSHOT_ENC_SCHEMA,
  PHONE_SNAPSHOT_KDF_ITERATIONS,
  decryptPhoneSnapshot,
  encryptPhoneSnapshot,
  isEncryptedPhoneSnapshot,
} from './phoneSnapshotCrypto';

test('encryptPhoneSnapshot and decryptPhoneSnapshot round-trip sensitive phone backup JSON', async () => {
  const sample = JSON.stringify({
    schema: 'smbsyncpro.phone_snapshot.v1',
    deviceModel: 'Pixel 9',
    contacts: [{ displayName: 'Alice Example', phones: [{ number: '+15550100' }] }],
  });

  const envelope = await encryptPhoneSnapshot(sample, 'MyStrongBackupPass!');
  assert.equal(envelope.schema, PHONE_SNAPSHOT_ENC_SCHEMA);
  assert.equal(envelope.alg, 'AES-256-GCM');
  assert.equal(envelope.kdf, 'PBKDF2-SHA256');
  assert.equal(envelope.iterations, PHONE_SNAPSHOT_KDF_ITERATIONS);

  const rawEnvelope = JSON.stringify(envelope);
  assert.equal(isEncryptedPhoneSnapshot(rawEnvelope), true);
  assert.equal(isEncryptedPhoneSnapshot(sample), false);
  assert.ok(!rawEnvelope.includes('Alice Example'));

  const decrypted = await decryptPhoneSnapshot(rawEnvelope, 'MyStrongBackupPass!');
  assert.equal(decrypted, sample);
});

test('encryptPhoneSnapshot rejects short passwords and decryptPhoneSnapshot rejects wrong password or tampering', async () => {
  await assert.rejects(
    () => encryptPhoneSnapshot('{"ok":true}', '12345'),
    /at least 6 characters/i
  );

  const envelope = await encryptPhoneSnapshot('{"secret":"value"}', 'CorrectHorse!');
  await assert.rejects(
    () => decryptPhoneSnapshot(envelope, 'WrongPassword!'),
    /Incorrect snapshot password/i
  );

  const tamperedBytes = Buffer.from(envelope.ciphertext, 'base64');
  tamperedBytes[0] ^= 0xff;
  const tampered = { ...envelope, ciphertext: tamperedBytes.toString('base64') };
  await assert.rejects(
    () => decryptPhoneSnapshot(tampered, 'CorrectHorse!'),
    /Incorrect snapshot password/i
  );
});
