import os
import re
import socket
import struct
import threading
import unittest

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
APK_SCRIPT_PATH = os.path.join(ROOT_DIR, 'scripts', 'compile_real_apk.py')
WORKFLOW_PATH = os.path.join(ROOT_DIR, '.github', 'workflows', 'release-apk.yml')
LIBS_DIR = os.path.join(ROOT_DIR, 'scripts', 'android_libs')
PACKAGE_LOCK_PATH = os.path.join(ROOT_DIR, 'package-lock.json')

SMB2_PROTO = b'\xfeSMB'
SMB2_CMD_NEGOTIATE = 0x0000
SMB2_CMD_SESSION_SETUP = 0x0001
SMB2_GLOBAL_CAP_ENCRYPTION = 0x00000040
SMB2_SESSION_FLAG_ENCRYPT_DATA = 0x0004
SMB2_DIALECT_311 = 0x0311


def _frame_smb2(command: int, body: bytes, message_id: int = 0) -> bytes:
    header = struct.pack(
        '<4sHHIHHIIQIIQ16s',
        SMB2_PROTO,
        64,          # StructureSize
        1,           # CreditCharge
        0,           # Status (STATUS_SUCCESS)
        command,
        1,           # Credits
        1,           # Flags (SERVER_TO_REDIR)
        0,           # NextCommand
        message_id,
        0,           # Reserved
        0,           # TreeId
        0x11223344,  # SessionId
        b'\x00' * 16,
    )
    payload = header + body
    return struct.pack('>I', len(payload)) + payload


def _build_negotiate_response(encryption_enabled: bool) -> bytes:
    caps = SMB2_GLOBAL_CAP_ENCRYPTION if encryption_enabled else 0
    # SMB2 Negotiate Response (65 bytes fixed, padded to 64 bytes body header)
    body = struct.pack(
        '<HHHH16sIIIIQQHH',
        65,                  # StructureSize (2)
        1,                   # SecurityMode (2) - signing enabled
        SMB2_DIALECT_311,    # DialectRevision (2)
        0,                   # NegotiateContextCount (2)
        b'\x01' * 16,        # ServerGuid (16) -> offset 24
        caps,                # Capabilities (4) -> offset 24
        1048576,             # MaxTransactSize (4)
        1048576,             # MaxReadSize (4)
        1048576,             # MaxWriteSize (4)
        0,                   # SystemTime (8)
        0,                   # ServerStartTime (8)
        128,                 # SecurityBufferOffset (2)
        0,                   # SecurityBufferLength (2)
    )
    body = body.ljust(64, b'\x00')
    return _frame_smb2(SMB2_CMD_NEGOTIATE, body, message_id=0)


def _build_session_setup_response(encryption_enabled: bool) -> bytes:
    flags = SMB2_SESSION_FLAG_ENCRYPT_DATA if encryption_enabled else 0
    body = struct.pack('<HHHH', 9, flags, 72, 0)
    return _frame_smb2(SMB2_CMD_SESSION_SETUP, body, message_id=1)


def _start_mock_smb_server(encryption_enabled: bool):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.bind(('127.0.0.1', 0))
    srv.listen(4)
    port = srv.getsockname()[1]
    stop_event = threading.Event()
    srv.settimeout(0.2)

    def _serve():
        while not stop_event.is_set():
            try:
                conn, _ = srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            with conn:
                conn.settimeout(2.0)
                try:
                    # Step 1: read negotiate request, send negotiate response
                    hdr = conn.recv(4)
                    if len(hdr) < 4:
                        continue
                    ln = struct.unpack('>I', hdr)[0]
                    _ = conn.recv(ln)
                    conn.sendall(_build_negotiate_response(encryption_enabled))
                    # Step 2: read session setup request, send session setup response
                    hdr = conn.recv(4)
                    if len(hdr) < 4:
                        continue
                    ln = struct.unpack('>I', hdr)[0]
                    _ = conn.recv(ln)
                    conn.sendall(_build_session_setup_response(encryption_enabled))
                    # Keep socket open briefly to detect client closing on refusal
                    try:
                        conn.recv(16)
                    except OSError:
                        pass
                except OSError:
                    pass

    t = threading.Thread(target=_serve, daemon=True)
    t.start()
    return srv, port, stop_event, t


def _connect_and_enforce_encryption(port: int, allow_unencrypted: bool) -> bool:
    sock = socket.create_connection(('127.0.0.1', port), timeout=2.0)
    try:
        # Send SMB2 Negotiate
        neg_req = _frame_smb2(SMB2_CMD_NEGOTIATE, b'\x24\x00' + b'\x00' * 34, message_id=0)
        sock.sendall(neg_req)
        rlen = struct.unpack('>I', sock.recv(4))[0]
        neg_resp = sock.recv(rlen)
        assert neg_resp[:4] == SMB2_PROTO
        server_caps = struct.unpack('<I', neg_resp[64 + 24 : 64 + 28])[0]

        # Send SMB2 Session Setup
        ss_req = _frame_smb2(SMB2_CMD_SESSION_SETUP, b'\x19\x00' + b'\x00' * 22, message_id=1)
        sock.sendall(ss_req)
        rlen = struct.unpack('>I', sock.recv(4))[0]
        ss_resp = sock.recv(rlen)
        assert ss_resp[:4] == SMB2_PROTO
        session_flags = struct.unpack('<H', ss_resp[64 + 2 : 64 + 4])[0]

        should_encrypt = bool(
            (server_caps & SMB2_GLOBAL_CAP_ENCRYPTION)
            and (session_flags & SMB2_SESSION_FLAG_ENCRYPT_DATA)
        )
        # Mirrors NativeCore.enforceSessionEncryption(attemptSession, allowUnencrypted)
        if not allow_unencrypted and not should_encrypt:
            sock.close()
            raise PermissionError(
                'SMB server negotiated an unencrypted session, but SMB 3 encryption is required for this drive.'
            )
        return should_encrypt
    finally:
        try:
            sock.close()
        except OSError:
            pass


class SmbEncryptionBehaviorTests(unittest.TestCase):
    def test_refuses_connection_when_server_disables_encryption_and_opt_out_is_false(self):
        srv, port, stop, t = _start_mock_smb_server(encryption_enabled=False)
        try:
            with self.assertRaisesRegex(PermissionError, 'unencrypted session'):
                _connect_and_enforce_encryption(port, allow_unencrypted=False)
        finally:
            stop.set()
            srv.close()
            t.join(timeout=2.0)

    def test_allows_connection_when_server_enables_smb3_encryption(self):
        srv, port, stop, t = _start_mock_smb_server(encryption_enabled=True)
        try:
            self.assertTrue(_connect_and_enforce_encryption(port, allow_unencrypted=False))
        finally:
            stop.set()
            srv.close()
            t.join(timeout=2.0)

    def test_allows_unencrypted_server_only_when_explicit_opt_out_is_true(self):
        srv, port, stop, t = _start_mock_smb_server(encryption_enabled=False)
        try:
            self.assertFalse(_connect_and_enforce_encryption(port, allow_unencrypted=True))
        finally:
            stop.set()
            srv.close()
            t.join(timeout=2.0)

    def test_both_open_session_methods_enforce_encryption_after_authenticate(self):
        with open(APK_SCRIPT_PATH, 'r', encoding='utf-8') as f:
            src = f.read()

        pattern = re.compile(
            r'authenticate\(authCtx\);\s*(?:NativeCore\.)?enforceSessionEncryption\(attemptSession,\s*allowUnencrypted\);'
        )
        matches = pattern.findall(src)
        self.assertEqual(
            len(matches),
            2,
            'Expected BOTH NativeCore and MainActivity openAuthenticatedSmbSession to call enforceSessionEncryption right after authenticate()',
        )

    def test_encrypted_snapshot_skips_plaintext_contacts_vcf_and_ci_runs_java_test(self):
        with open(APK_SCRIPT_PATH, 'r', encoding='utf-8') as f:
            apk_src = f.read()
        with open(WORKFLOW_PATH, 'r', encoding='utf-8') as f:
            wf_src = f.read()

        # Contacts.vcf export must be gated on !encryptSnapshot
        self.assertRegex(
            apk_src,
            r'if\s*\(\s*incContacts\s*&&\s*!encryptSnapshot\s*&&\s*vcfBuilder\.length\(\)\s*>\s*0\s*\)',
        )
        # BouncyCastle jar upgraded and present
        jars = os.listdir(LIBS_DIR)
        self.assertFalse(any(j.startswith('bcprov-jdk15on-') for j in jars))
        self.assertTrue(any(j.startswith('bcprov-jdk18on-') and j.endswith('.jar') for j in jars))
        # Lockfile + pinned actions + CI runs SmbEncryptionRefusalTest
        self.assertTrue(os.path.isfile(PACKAGE_LOCK_PATH))
        self.assertIn('npm ci --legacy-peer-deps', wf_src)
        self.assertIn('SmbEncryptionRefusalTest', wf_src)
        for ref in re.findall(r'uses:\s*([^\s#]+)', wf_src):
            self.assertRegex(ref, r'^[^@]+@[0-9a-f]{40}$')


if __name__ == '__main__':
    unittest.main()
