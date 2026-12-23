import os
import re
import unittest


ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
TS_VAULT_PATH = os.path.join(ROOT_DIR, 'src', 'utils', 'credentialVault.ts')
APK_SCRIPT_PATH = os.path.join(ROOT_DIR, 'scripts', 'compile_real_apk.py')


class VaultAadParityTests(unittest.TestCase):
    def test_java_and_ts_vault_keycheck_and_drive_aad_match(self):
        with open(TS_VAULT_PATH, 'r', encoding='utf-8') as f:
            ts_src = f.read()
        with open(APK_SCRIPT_PATH, 'r', encoding='utf-8') as f:
            java_src = f.read()

        aad_match = re.search(r"const\s+VAULT_KEYCHECK_AAD\s*=\s*'([^']+)'", ts_src)
        plain_match = re.search(r"const\s+VAULT_KEYCHECK_PLAINTEXT\s*=\s*'([^']+)'", ts_src)
        self.assertIsNotNone(aad_match, 'VAULT_KEYCHECK_AAD not found in credentialVault.ts')
        self.assertIsNotNone(plain_match, 'VAULT_KEYCHECK_PLAINTEXT not found in credentialVault.ts')

        ts_keycheck_aad = aad_match.group(1)
        ts_keycheck_plain = plain_match.group(1)

        self.assertIn(f'kcCipher.updateAAD("{ts_keycheck_aad}".getBytes(StandardCharsets.UTF_8))', java_src)
        self.assertIn(f'if (!"{ts_keycheck_plain}".equals(checkPlain))', java_src)
        # Legacy v1 AAD kept only for migrating/decrypting existing v1 envelopes
        self.assertIn('`SMB_DRIVE_CRED:${driveId}`', ts_src)
        self.assertIn('"SMB_DRIVE_CRED:" + driveId', java_src)
        # v2 AAD binds driveId, host, port, and share identically on TS and Android
        self.assertIn('SMB_DRIVE_CRED_V2:', ts_src)
        self.assertIn('SMB_DRIVE_CRED_V2:', java_src)
        self.assertIn('encEnv.optInt("v", 1)', java_src)
        self.assertNotIn('SMB_SYNCPRO_KEYCHECK_V1', java_src)


if __name__ == '__main__':
    unittest.main()
