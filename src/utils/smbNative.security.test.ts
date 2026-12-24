import test from 'node:test';
import assert from 'node:assert/strict';
import type { SMBDriveConfig } from '../types/sync';
import {
  deleteNativeSmbFile,
  getWifiSsidPermissionStatusNative,
  moveNativeSmbFileToTrash,
  requestWifiSsidPermissionsNative,
  exportPhoneSystemSnapshotNative,
} from './smbNative';

const TEST_DRIVE: SMBDriveConfig = {
  id: 'drv-1',
  name: 'NAS',
  host: '192.168.1.10',
  share: 'Backups',
  folderPath: '/PhoneSync',
  port: 445,
  domain: 'WORKGROUP',
  username: 'alice',
  isGuest: false,
  smbDialect: 'SMB 3.1.1',
  connected: true,
  latencyMs: 5,
  totalSpaceBytes: 1e12,
  freeSpaceBytes: 5e11,
};

function withMockBridge<T>(bridge: Record<string, unknown>, fn: () => Promise<T> | T): Promise<T> | T {
  const g = globalThis as any;
  const prevWindow = g.window;
  g.window = { ...(prevWindow || {}), AndroidBridge: bridge };
  const cleanup = () => {
    g.window = prevWindow;
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<T>).then === 'function') {
      return (out as Promise<T>).finally(cleanup);
    }
    cleanup();
    return out;
  } catch (err) {
    cleanup();
    throw err;
  }
}

test('moveNativeSmbFileToTrash invokes trash bridge (never permanent delete) and defaults allowUnencryptedSmb to false', async () => {
  const calls: string[] = [];
  let capturedDriveJson = '';
  let capturedBase = '';
  let capturedRel = '';

  const res = await withMockBridge(
    {
      isNativeAndroid: () => true,
      smbDeleteRemoteFile: () => {
        calls.push('permanent_delete');
        return JSON.stringify({ success: true });
      },
      smbMoveRemoteFileToTrash: (driveJson: string, baseFolder: string, shareRelPath: string) => {
        calls.push('trash_move');
        capturedDriveJson = driveJson;
        capturedBase = baseFolder;
        capturedRel = shareRelPath;
        return JSON.stringify({
          success: true,
          trashPath: 'PhoneSync/.smb_trash/DCIM/photo.20261224T000000Z.jpg',
        });
      },
    },
    () => moveNativeSmbFileToTrash(TEST_DRIVE, 'pw123', '/DCIM/photo.jpg', false)
  );

  assert.deepEqual(calls, ['trash_move']);
  assert.equal(res.success, true);
  assert.equal(res.trashPath, 'PhoneSync/.smb_trash/DCIM/photo.20261224T000000Z.jpg');
  assert.equal(capturedBase, 'PhoneSync');
  assert.equal(capturedRel, 'PhoneSync/DCIM/photo.jpg');
  const parsedDrive = JSON.parse(capturedDriveJson);
  assert.equal(parsedDrive.allowUnencryptedSmb, false);
});

test('deleteNativeSmbFile invokes permanent delete bridge and propagates explicit allowUnencryptedSmb opt-out', async () => {
  let capturedDriveJson = '';
  let capturedPath = '';
  const optedOutDrive: SMBDriveConfig = { ...TEST_DRIVE, allowUnencryptedSmb: true };

  const res = await withMockBridge(
    {
      isNativeAndroid: () => true,
      smbDeleteRemoteFile: (driveJson: string, shareRelPath: string) => {
        capturedDriveJson = driveJson;
        capturedPath = shareRelPath;
        return JSON.stringify({ success: true });
      },
    },
    () => deleteNativeSmbFile(optedOutDrive, 'pw123', 'PhoneSync/Full_Backup_Old/System_Snapshot/Contacts.vcf', true)
  );

  assert.equal(res.success, true);
  assert.equal(capturedPath, 'PhoneSync/Full_Backup_Old/System_Snapshot/Contacts.vcf');
  assert.equal(JSON.parse(capturedDriveJson).allowUnencryptedSmb, true);
});

test('Wi-Fi SSID location permission wrappers read status and trigger foreground then background steps', () => {
  const requested: boolean[] = [];
  withMockBridge(
    {
      isNativeAndroid: () => true,
      getWifiSsidPermissionStatus: () =>
        JSON.stringify({
          isNative: true,
          sdkInt: 33,
          fineLocationGranted: true,
          coarseLocationGranted: true,
          backgroundLocationGranted: false,
          readyForBackground: false,
        }),
      requestWifiSsidPermissions: (bg: boolean) => {
        requested.push(bg);
      },
    },
    () => {
      const status = getWifiSsidPermissionStatusNative();
      assert.equal(status.isNative, true);
      assert.equal(status.fineLocationGranted, true);
      assert.equal(status.backgroundLocationGranted, false);
      assert.equal(status.readyForBackground, false);

      assert.equal(requestWifiSsidPermissionsNative(false), true);
      assert.equal(requestWifiSsidPermissionsNative(true), true);
    }
  );
  assert.deepEqual(requested, [false, true]);
});

test('exportPhoneSystemSnapshotNative passes encryptionPassword in options only and surfaces encrypted flag', async () => {
  let capturedOpts = '';
  let capturedDrive = '';

  const res = await withMockBridge(
    {
      isNativeAndroid: () => true,
      exportPhoneSystemSnapshotToSmb: (driveJson: string, _dir: string, optsJson: string) => {
        capturedDrive = driveJson;
        capturedOpts = optsJson;
        return JSON.stringify({
          success: true,
          encrypted: true,
          snapshotPath: 'PhoneSync/Full_Backup_1/System_Snapshot/Phone_System_Snapshot.json',
          vcfPath: '',
        });
      },
    },
    () =>
      exportPhoneSystemSnapshotNative(TEST_DRIVE, 'pw123', '/Full_Backup_1', {
        includeContacts: true,
        encryptSnapshot: true,
        encryptionPassword: 'SnapshotSecretPassword!',
      })
  );

  assert.equal(res.success, true);
  assert.equal(res.encrypted, true);
  assert.equal(res.vcfPath, '');
  assert.equal(JSON.parse(capturedOpts).encryptionPassword, 'SnapshotSecretPassword!');
  assert.ok(!capturedDrive.includes('SnapshotSecretPassword!'));
});
