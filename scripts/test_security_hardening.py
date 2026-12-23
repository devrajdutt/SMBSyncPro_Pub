import os
import re
import unittest


ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
APK_SCRIPT_PATH = os.path.join(ROOT_DIR, 'scripts', 'compile_real_apk.py')
WORKFLOW_PATH = os.path.join(ROOT_DIR, '.github', 'workflows', 'release-apk.yml')
LIBS_DIR = os.path.join(ROOT_DIR, 'scripts', 'android_libs')
PACKAGE_LOCK_PATH = os.path.join(ROOT_DIR, 'package-lock.json')


class SecurityHardeningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(APK_SCRIPT_PATH, 'r', encoding='utf-8') as f:
            cls.apk_src = f.read()
        with open(WORKFLOW_PATH, 'r', encoding='utf-8') as f:
            cls.workflow_src = f.read()

    def test_1_shared_storage_removed_and_legacy_file_deleted(self):
        self.assertIn('deleteLegacyPublicPersistentFile', self.apk_src)
        self.assertIn('res.put("externalWritten", false)', self.apk_src)
        self.assertIn('obj.put("externalWritable", false)', self.apk_src)
        self.assertIn('obj.put("needsStoragePermission", false)', self.apk_src)
        # Ensure readPersistentConfigJson and writePersistentFilesInternal do not read/write public file
        self.assertNotIn('writeTextAtomically(publicFile', self.apk_src)
        self.assertNotIn('readFileText(publicFile)', self.apk_src)

    def test_3_smb_signing_encryption_and_no_smb_2_0_2(self):
        self.assertNotIn('SMB_2_0_2', self.apk_src)
        self.assertGreaterEqual(self.apk_src.count('.withSigningRequired(true)'), 2)
        self.assertGreaterEqual(self.apk_src.count('.withEncryptData(!allowUnencryptedSmb)'), 2)
        self.assertGreaterEqual(self.apk_src.count('allowUnencryptedSmb'), 4)

    def test_4_smb_trash_paths_no_overwrite_and_mirror_guard(self):
        self.assertIn('buildUniqueTrashPath', self.apk_src)
        self.assertIn('rf.rename(trashPath, false)', self.apk_src)
        self.assertIn('pendingDeletes.size() * 10 > remoteMap.size()', self.apk_src)
        self.assertIn('yyyyMMdd', self.apk_src)

    def test_5_trusted_wifi_list_enforced_in_background_sync(self):
        self.assertIn('getConnectedWifiSsid', self.apk_src)
        self.assertIn('isWifiTrustedForBackground', self.apk_src)
        self.assertIn('trustedWifiSsids', self.apk_src)

    def test_6_apk_installer_verifies_package_and_signing_cert(self):
        self.assertIn('extractSigningCertSha256', self.apk_src)
        self.assertIn('getSigningFlagsCompat', self.apk_src)
        self.assertIn('archiveInfo.packageName', self.apk_src)
        self.assertIn('MessageDigest.isEqual', self.apk_src)
        self.assertIn('tmpApk.delete()', self.apk_src)

    def test_7_bouncycastle_upgraded_to_jdk18on(self):
        jars = os.listdir(LIBS_DIR)
        self.assertFalse(any(j.startswith('bcprov-jdk15on-') for j in jars), 'Legacy bcprov-jdk15on jar still present')
        jdk18_jars = [j for j in jars if j.startswith('bcprov-jdk18on-') and j.endswith('.jar')]
        self.assertTrue(jdk18_jars, 'bcprov-jdk18on jar missing from scripts/android_libs/')
        self.assertNotIn('bcprov-jdk15on-1.70.jar', self.apk_src)
        for jar in jdk18_jars:
            self.assertIn(jar, self.apk_src)

    def test_8_lockfile_npm_ci_and_pinned_github_actions(self):
        self.assertTrue(os.path.isfile(PACKAGE_LOCK_PATH), 'package-lock.json must exist')
        self.assertIn('npm ci --legacy-peer-deps', self.workflow_src)
        self.assertNotIn('npm install --legacy-peer-deps', self.workflow_src)
        uses_lines = re.findall(r'uses:\s*([^\s#]+)', self.workflow_src)
        self.assertGreaterEqual(len(uses_lines), 4)
        for ref in uses_lines:
            self.assertRegex(ref, r'^[^@]+@[0-9a-f]{40}$', f'GitHub Action not pinned to 40-char SHA: {ref}')

    def test_9_phone_snapshot_encryption_parity_in_java(self):
        self.assertIn('smbsyncpro.phone_snapshot.enc.v1', self.apk_src)
        self.assertIn('SMB_PHONE_SNAPSHOT_V1', self.apk_src)
        self.assertIn('PKCS5S2ParametersGenerator', self.apk_src)
        self.assertIn('encryptPhoneSnapshotJson', self.apk_src)
        self.assertIn('decryptPhoneSnapshotJson', self.apk_src)


if __name__ == '__main__':
    unittest.main()
