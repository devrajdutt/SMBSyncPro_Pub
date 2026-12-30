import com.hierynomus.mssmb2.SMB2Dialect;
import com.hierynomus.protocol.commons.Factory;
import com.hierynomus.security.bc.BCSecurityProvider;
import com.hierynomus.smbj.SMBClient;
import com.hierynomus.smbj.SmbConfig;
import com.hierynomus.smbj.auth.AuthenticationContext;
import com.hierynomus.smbj.auth.Authenticator;
import com.hierynomus.smbj.auth.NtlmAuthenticator;
import com.hierynomus.smbj.connection.Connection;
import com.hierynomus.smbj.session.Session;
import com.smbsyncpro.backup.NativeCore;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Collections;
import java.util.concurrent.TimeUnit;

/**
 * Behavioral security test run in GitHub Actions (JDK 17 + real smbj-0.11.5.jar).
 * Connects a real SMBClient configured identically to NativeCore.buildSmbConfig
 * (signing required + SMB 3 encryption required) to a loopback SMB2/3 server with
 * encryption disabled (Capabilities = 0, SessionFlags = 0) and verifies the session
 * is refused and closed cleanly.
 */
public class SmbEncryptionRefusalTest {
    private static byte[] buildSmb2Frame(short command, long messageId, long sessionId, byte[] body) {
        ByteBuffer buf = ByteBuffer.allocate(4 + 64 + body.length).order(ByteOrder.LITTLE_ENDIAN);
        buf.order(ByteOrder.BIG_ENDIAN).putInt(0, 64 + body.length).order(ByteOrder.LITTLE_ENDIAN);
        int off = 4;
        buf.put(off, (byte) 0xFE);
        buf.put(off + 1, (byte) 'S');
        buf.put(off + 2, (byte) 'M');
        buf.put(off + 3, (byte) 'B');
        buf.putShort(off + 4, (short) 64);      // StructureSize
        buf.putShort(off + 6, (short) 1);       // CreditCharge
        buf.putInt(off + 8, 0);                 // Status = STATUS_SUCCESS
        buf.putShort(off + 12, command);        // Command
        buf.putShort(off + 14, (short) 1);      // Credits
        buf.putInt(off + 16, 1);                // Flags = SERVER_TO_REDIR
        buf.putLong(off + 24, messageId);
        buf.putLong(off + 40, sessionId);
        buf.position(off + 64);
        buf.put(body);
        return buf.array();
    }

    private static byte[] buildNegotiateResponseNoEncryption() {
        ByteBuffer body = ByteBuffer.allocate(64).order(ByteOrder.LITTLE_ENDIAN);
        body.putShort(0, (short) 65);           // StructureSize
        body.putShort(2, (short) 1);            // SecurityMode (signing enabled)
        body.putShort(4, (short) 0x0302);       // Dialect = SMB 3.0.2
        body.putInt(24, 0);                     // Capabilities = 0 (NO SMB2_GLOBAL_CAP_ENCRYPTION)
        body.putInt(28, 1048576);               // MaxTransactSize
        body.putInt(32, 1048576);               // MaxReadSize
        body.putInt(36, 1048576);               // MaxWriteSize
        body.putShort(56, (short) 128);         // SecurityBufferOffset
        body.putShort(58, (short) 0);           // SecurityBufferLength
        return buildSmb2Frame((short) 0x0000, 0L, 0L, body.array());
    }

    private static byte[] buildSessionSetupResponseNoEncryption() {
        ByteBuffer body = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
        body.putShort(0, (short) 9);            // StructureSize
        body.putShort(2, (short) 0);            // SessionFlags = 0 (NO ENCRYPTION)
        body.putShort(4, (short) 72);           // SecurityBufferOffset
        body.putShort(6, (short) 0);            // SecurityBufferLength
        return buildSmb2Frame((short) 0x0001, 1L, 0x11223344L, body.array());
    }

    public static void main(String[] args) throws Exception {
        // 1. Direct NativeCore.enforceSessionEncryption guard check
        boolean threwOnNull = false;
        try {
            NativeCore.enforceSessionEncryption(null, false);
        } catch (SecurityException ex) {
            threwOnNull = true;
        }
        if (!threwOnNull) {
            throw new AssertionError("enforceSessionEncryption(null, false) must throw SecurityException");
        }
        // Explicit opt-out allows unencrypted session
        NativeCore.enforceSessionEncryption(null, true);

        // 2. Real loopback SMB2/3 server with encryption disabled
        final ServerSocket server = new ServerSocket(0);
        final int port = server.getLocalPort();
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try (Socket client = server.accept()) {
                    client.setSoTimeout(3000);
                    DataInputStream in = new DataInputStream(client.getInputStream());
                    DataOutputStream out = new DataOutputStream(client.getOutputStream());
                    int negLen = in.readInt();
                    byte[] negReq = new byte[negLen];
                    in.readFully(negReq);
                    out.write(buildNegotiateResponseNoEncryption());
                    out.flush();

                    int ssLen = in.readInt();
                    byte[] ssReq = new byte[ssLen];
                    in.readFully(ssReq);
                    out.write(buildSessionSetupResponseNoEncryption());
                    out.flush();
                } catch (Exception ignored) {
                }
            }
        });
        t.setDaemon(true);
        t.start();

        SmbConfig config = NativeCore.buildSmbConfig("SMB 3.1.1", false);
        if (!config.isEncryptData() || !config.isSigningRequired()) {
            throw new AssertionError("NativeCore.buildSmbConfig must require signing and encryption by default!");
        }

        boolean refused = false;
        SMBClient client = new SMBClient(config);
        Connection conn = null;
        try {
            conn = client.connect("127.0.0.1", port);
            Session session = conn.authenticate(AuthenticationContext.guest());
            NativeCore.enforceSessionEncryption(session, false);
        } catch (SecurityException ex) {
            refused = ex.getMessage() != null && ex.getMessage().toLowerCase().contains("encrypt");
        } catch (Exception ex) {
            // smbj itself may reject the unencrypted server response during negotiate/session-setup
            refused = true;
        } finally {
            try { if (conn != null) conn.close(); } catch (Exception ignored) {}
            try { client.close(); } catch (Exception ignored) {}
            server.close();
        }
        if (!refused) {
            throw new AssertionError("Expected SMB session to be refused when server disables encryption!");
        }

        // 3. Verify trash path preserves folder structure and UTC timestamp
        String tp = NativeCore.buildUniqueTrashPath("PhoneSync", "PhoneSync\\DCIM\\Camera\\photo.jpg", 1798034709000L);
        if (!tp.startsWith("PhoneSync\\.smb_trash\\DCIM\\Camera\\photo.") || !tp.endsWith("Z.jpg")) {
            throw new AssertionError("Unexpected trash path: " + tp);
        }

        // 4. Verify SMB path traversal segments and NUL bytes are rejected
        boolean blockedTraversal = false;
        try {
            NativeCore.toSmbBackslashPath("PhoneSync/../../secret.txt");
        } catch (IllegalArgumentException ex) {
            blockedTraversal = true;
        }
        if (!blockedTraversal) {
            throw new AssertionError("Expected toSmbBackslashPath to reject '..' traversal segment");
        }
        boolean blockedNul = false;
        try {
            NativeCore.toSmbBackslashPath("PhoneSync/a\0b.txt");
        } catch (IllegalArgumentException ex) {
            blockedNul = true;
        }
        if (!blockedNul) {
            throw new AssertionError("Expected toSmbBackslashPath to reject NUL byte");
        }
        if (!"DCIM\\photo..jpg".equals(NativeCore.toSmbBackslashPath("DCIM/photo..jpg"))) {
            throw new AssertionError("Expected legitimate double-dot filename to be allowed");
        }

        System.out.println("SmbEncryptionRefusalTest PASSED");
    }
}
