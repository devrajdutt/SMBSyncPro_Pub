import { isEncryptedPhoneSnapshot } from './phoneSnapshotCrypto';
import type { NativeSmbRemoteEntry } from './smbNative';

export interface PlaintextSnapshotArtifact {
  sharePath: string;
  name: string;
  size: number;
  kind: 'snapshot_json' | 'contacts_vcf';
}

export interface PlaintextSnapshotScanResult {
  plaintextArtifacts: PlaintextSnapshotArtifact[];
  encryptedSnapshotCount: number;
  unreadablePaths: string[];
}

function isInTrashPath(path: string): boolean {
  const norm = path.replace(/\\/g, '/').toLowerCase();
  return norm.includes('/.smb_trash/') || norm.startsWith('.smb_trash/');
}

function getParentDir(path: string): string {
  const norm = path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

/**
 * Returns snapshot files (Phone_System_Snapshot.json and Contacts.vcf) outside .smb_trash.
 */
export function findSnapshotArtifacts(entries: NativeSmbRemoteEntry[]): PlaintextSnapshotArtifact[] {
  const results: PlaintextSnapshotArtifact[] = [];
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const rawPath = (entry.smbPath || entry.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rawPath || isInTrashPath(rawPath)) continue;
    const lower = rawPath.toLowerCase();
    if (lower.endsWith('system_snapshot/phone_system_snapshot.json') || lower === 'phone_system_snapshot.json') {
      results.push({
        sharePath: rawPath,
        name: entry.name || 'Phone_System_Snapshot.json',
        size: entry.size || 0,
        kind: 'snapshot_json',
      });
    } else if (lower.endsWith('system_snapshot/contacts.vcf') || lower === 'contacts.vcf') {
      results.push({
        sharePath: rawPath,
        name: entry.name || 'Contacts.vcf',
        size: entry.size || 0,
        kind: 'contacts_vcf',
      });
    }
  }
  return results;
}

/**
 * Inspects Phone_System_Snapshot.json files to identify plaintext snapshots and plaintext Contacts.vcf files.
 * Encrypted Phone_System_Snapshot.json files are never included in plaintextArtifacts.
 */
export async function identifyPlaintextSnapshotArtifacts(params: {
  entries: NativeSmbRemoteEntry[];
  readText: (sharePath: string) => Promise<{ success: boolean; text?: string; error?: string }>;
}): Promise<PlaintextSnapshotScanResult> {
  const candidates = findSnapshotArtifacts(params.entries);
  const plaintextArtifacts: PlaintextSnapshotArtifact[] = [];
  const unreadablePaths: string[] = [];
  let encryptedSnapshotCount = 0;

  const jsonFiles = candidates.filter(c => c.kind === 'snapshot_json');
  const vcfFiles = candidates.filter(c => c.kind === 'contacts_vcf');
  const seenDirs = new Set<string>();

  for (const jf of jsonFiles) {
    const dir = getParentDir(jf.sharePath).toLowerCase();
    seenDirs.add(dir);
    const res = await params.readText(jf.sharePath);
    if (!res.success || typeof res.text !== 'string') {
      unreadablePaths.push(jf.sharePath);
      continue;
    }
    if (isEncryptedPhoneSnapshot(res.text)) {
      encryptedSnapshotCount++;
    } else {
      plaintextArtifacts.push(jf);
    }
  }

  // Contacts.vcf exports are always plaintext vCard files; flag them for optional cleanup.
  for (const vf of vcfFiles) {
    plaintextArtifacts.push(vf);
  }

  return {
    plaintextArtifacts,
    encryptedSnapshotCount,
    unreadablePaths,
  };
}

/**
 * Evaluates whether trusted Wi-Fi background jobs have the Android location permissions needed to read the SSID.
 */
export function evaluateTrustedWifiReadiness(params: {
  trustedWifiSsids: string[] | undefined;
  isNative: boolean;
  sdkInt?: number;
  fineLocationGranted: boolean;
  backgroundLocationGranted: boolean;
}): {
  requiresPermission: boolean;
  warning: string | null;
  needsForegroundStep: boolean;
  needsBackgroundStep: boolean;
} {
  const list = (params.trustedWifiSsids || []).map(s => s.trim()).filter(Boolean);
  if (list.length === 0 || !params.isNative) {
    return {
      requiresPermission: false,
      warning: null,
      needsForegroundStep: false,
      needsBackgroundStep: false,
    };
  }
  const sdk = params.sdkInt ?? 33;
  if (sdk < 27) {
    return {
      requiresPermission: false,
      warning: null,
      needsForegroundStep: false,
      needsBackgroundStep: false,
    };
  }
  const needsForegroundStep = !params.fineLocationGranted;
  const needsBackgroundStep = sdk >= 29 && !params.backgroundLocationGranted;
  if (!needsForegroundStep && !needsBackgroundStep) {
    return {
      requiresPermission: false,
      warning: null,
      needsForegroundStep: false,
      needsBackgroundStep: false,
    };
  }
  const missingMsg = needsForegroundStep
    ? 'Precise Location permission is missing. Android hides the Wi-Fi name (SSID) without it, so background sync jobs will be skipped until you allow Location.'
    : 'Background Location ("Allow all the time") is missing. Android cannot verify the trusted Wi-Fi SSID while the app is closed, so scheduled background jobs will be skipped.';
  return {
    requiresPermission: true,
    warning: missingMsg,
    needsForegroundStep,
    needsBackgroundStep,
  };
}
