import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptPhoneSnapshot } from './phoneSnapshotCrypto';
import {
  evaluateTrustedWifiReadiness,
  findSnapshotArtifacts,
  identifyPlaintextSnapshotArtifacts,
} from './snapshotSecurity';
import type { NativeSmbRemoteEntry } from './smbNative';

test('findSnapshotArtifacts ignores .smb_trash and finds snapshot JSON and Contacts.vcf', () => {
  const entries: NativeSmbRemoteEntry[] = [
    {
      name: 'Phone_System_Snapshot.json',
      path: 'PhoneSync/Full_Backup_1/System_Snapshot/Phone_System_Snapshot.json',
      smbPath: 'PhoneSync\\Full_Backup_1\\System_Snapshot\\Phone_System_Snapshot.json',
      size: 2048,
      modifiedAt: 1000,
      isDirectory: false,
    },
    {
      name: 'Contacts.vcf',
      path: 'PhoneSync/Full_Backup_1/System_Snapshot/Contacts.vcf',
      smbPath: 'PhoneSync\\Full_Backup_1\\System_Snapshot\\Contacts.vcf',
      size: 512,
      modifiedAt: 1000,
      isDirectory: false,
    },
    {
      name: 'Contacts.vcf',
      path: 'PhoneSync/.smb_trash/Full_Backup_0/System_Snapshot/Contacts.20261223T000000Z.vcf',
      smbPath: 'PhoneSync\\.smb_trash\\Full_Backup_0\\System_Snapshot\\Contacts.20261223T000000Z.vcf',
      size: 512,
      modifiedAt: 500,
      isDirectory: false,
    },
  ];

  const found = findSnapshotArtifacts(entries);
  assert.equal(found.length, 2);
  assert.equal(found[0].kind, 'snapshot_json');
  assert.equal(found[1].kind, 'contacts_vcf');
});

test('identifyPlaintextSnapshotArtifacts preserves encrypted snapshots and flags only plaintext snapshots and Contacts.vcf', async () => {
  const encryptedEnvelope = JSON.stringify(
    await encryptPhoneSnapshot(JSON.stringify({ schema: 'smbsyncpro.phone_snapshot.v1', contacts: [] }), 'StrongPass!9')
  );
  const plaintextSnapshot = JSON.stringify({ schema: 'smbsyncpro.phone_snapshot.v1', contacts: [{ displayName: 'Bob' }] });

  const entries: NativeSmbRemoteEntry[] = [
    {
      name: 'Phone_System_Snapshot.json',
      path: 'PhoneSync/Full_Backup_Old/System_Snapshot/Phone_System_Snapshot.json',
      smbPath: 'PhoneSync\\Full_Backup_Old\\System_Snapshot\\Phone_System_Snapshot.json',
      size: plaintextSnapshot.length,
      modifiedAt: 1000,
      isDirectory: false,
    },
    {
      name: 'Contacts.vcf',
      path: 'PhoneSync/Full_Backup_Old/System_Snapshot/Contacts.vcf',
      smbPath: 'PhoneSync\\Full_Backup_Old\\System_Snapshot\\Contacts.vcf',
      size: 300,
      modifiedAt: 1000,
      isDirectory: false,
    },
    {
      name: 'Phone_System_Snapshot.json',
      path: 'PhoneSync/Full_Backup_New/System_Snapshot/Phone_System_Snapshot.json',
      smbPath: 'PhoneSync\\Full_Backup_New\\System_Snapshot\\Phone_System_Snapshot.json',
      size: encryptedEnvelope.length,
      modifiedAt: 2000,
      isDirectory: false,
    },
  ];

  const contents: Record<string, string> = {
    'PhoneSync/Full_Backup_Old/System_Snapshot/Phone_System_Snapshot.json': plaintextSnapshot,
    'PhoneSync/Full_Backup_New/System_Snapshot/Phone_System_Snapshot.json': encryptedEnvelope,
  };

  const scan = await identifyPlaintextSnapshotArtifacts({
    entries,
    readText: async (sharePath) => ({ success: true, text: contents[sharePath] }),
  });

  assert.equal(scan.encryptedSnapshotCount, 1);
  assert.deepEqual(
    scan.plaintextArtifacts.map(a => a.sharePath),
    [
      'PhoneSync/Full_Backup_Old/System_Snapshot/Phone_System_Snapshot.json',
      'PhoneSync/Full_Backup_Old/System_Snapshot/Contacts.vcf',
    ]
  );
  assert.equal(scan.unreadablePaths.length, 0);
});

test('evaluateTrustedWifiReadiness warns when foreground or background Location permission is missing on Android', () => {
  // No trusted SSIDs configured -> no permission warning
  assert.equal(
    evaluateTrustedWifiReadiness({
      trustedWifiSsids: [],
      isNative: true,
      sdkInt: 33,
      fineLocationGranted: false,
      backgroundLocationGranted: false,
    }).requiresPermission,
    false
  );

  // Android 13 missing foreground precise location -> Step 1 warning
  const step1 = evaluateTrustedWifiReadiness({
    trustedWifiSsids: ['HomeWiFi'],
    isNative: true,
    sdkInt: 33,
    fineLocationGranted: false,
    backgroundLocationGranted: false,
  });
  assert.equal(step1.requiresPermission, true);
  assert.equal(step1.needsForegroundStep, true);
  assert.match(step1.warning || '', /Precise Location/i);

  // Foreground granted, background missing on Android 13 -> Step 2 warning
  const step2 = evaluateTrustedWifiReadiness({
    trustedWifiSsids: ['HomeWiFi'],
    isNative: true,
    sdkInt: 33,
    fineLocationGranted: true,
    backgroundLocationGranted: false,
  });
  assert.equal(step2.requiresPermission, true);
  assert.equal(step2.needsForegroundStep, false);
  assert.equal(step2.needsBackgroundStep, true);
  assert.match(step2.warning || '', /Allow all the time/i);

  // Both granted -> ready
  assert.equal(
    evaluateTrustedWifiReadiness({
      trustedWifiSsids: ['HomeWiFi'],
      isNative: true,
      sdkInt: 33,
      fineLocationGranted: true,
      backgroundLocationGranted: true,
    }).requiresPermission,
    false
  );

  // Android 9 only needs foreground location
  assert.equal(
    evaluateTrustedWifiReadiness({
      trustedWifiSsids: ['HomeWiFi'],
      isNative: true,
      sdkInt: 28,
      fineLocationGranted: true,
      backgroundLocationGranted: false,
    }).requiresPermission,
    false
  );
});
