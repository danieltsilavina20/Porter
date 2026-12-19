import {
  AospKeyRole,
  KeyEntry,
  KeystoreBundle,
  SigningCluster,
} from '../types/myporter';

export const AOSP_KEY_ROLES: AospKeyRole[] = [
  'platform',
  'shared',
  'media',
  'networkstack',
  'releasekey',
  'sdk_sandbox',
];

function pseudoHexFromSeed(seed: string, length: number): string {
  let hash = 0x811c9dc5;
  let out = '';
  let counter = 0;
  while (out.length < length) {
    const str = `${seed}:${counter++}`;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    out += hash.toString(16).padStart(8, '0');
  }
  return out.slice(0, length).toLowerCase();
}

export function generatePortableKeystore(
  bundleName: string,
  oldFingerprints?: Partial<Record<AospKeyRole, string>>
): KeystoreBundle {
  const safeName = bundleName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'myporter_aosp';

  const now = new Date().toISOString();
  const nonce = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

  const defaultOld: Record<AospKeyRole, string> = {
    platform: '308204a830820390a003020102020900b3998086d056cffa',
    shared: '308204a830820390a003020102020900f2a73396bd38767a',
    media: '308204a830820390a003020102020900c8a2e9bccf597c2f',
    networkstack: '308204a830820390a003020102020900e4f91b82aa045d19',
    releasekey: '308204a830820390a003020102020900a123456789abcdef',
    sdk_sandbox: '308204a830820390a00302010202090077c10e3b94fd210a',
  };

  const keys: KeyEntry[] = AOSP_KEY_ROLES.map((role) => ({
    role,
    oldHexFingerprint: oldFingerprints?.[role] ?? defaultOld[role],
    newHexFingerprint: pseudoHexFromSeed(`${safeName}:${role}:${nonce}`, 48),
    subject: `CN=MyPorter ${role}, O=MyPorter Local, C=FR`,
    algorithm: role === 'platform' || role === 'releasekey' ? 'RSA-4096' : 'RSA-2048',
    createdAt: now,
  }));

  return {
    fileName: `${safeName}.key`,
    filePath: `~/.config/myporter/keys/${safeName}.key`,
    bundleName: bundleName.trim() || 'MyPorter AOSP',
    portableNoPassword: true,
    autoLoadOnStart: true,
    unixMode: '0600',
    createdAt: now,
    keys,
  };
}

export function serializePortableKeyFile(bundle: KeystoreBundle): string {
  return JSON.stringify(
    {
      format: 'myporter-portable-keystore',
      version: 1,
      portableNoPassword: true,
      autoLoadOnStart: bundle.autoLoadOnStart,
      unixMode: bundle.unixMode,
      bundleName: bundle.bundleName,
      createdAt: bundle.createdAt,
      warning:
        'NE JAMAIS publier ou commiter ce fichier .key sur GitHub : il permet de re-signer vos ROMs sans mot de passe.',
      keys: bundle.keys,
    },
    null,
    2
  );
}

export function parsePortableKeyFile(rawJson: string): KeystoreBundle {
  const parsed = JSON.parse(rawJson) as Partial<KeystoreBundle> & { format?: string };
  if (parsed.format !== 'myporter-portable-keystore' || !Array.isArray(parsed.keys)) {
    throw new Error('Fichier .key invalide : format myporter-portable-keystore attendu.');
  }
  const roles = new Set(parsed.keys.map((k) => k.role));
  for (const requiredRole of AOSP_KEY_ROLES) {
    if (!roles.has(requiredRole)) {
      throw new Error(`Clé AOSP manquante dans le fichier .key : ${requiredRole}`);
    }
  }
  const fileName = `${(parsed.bundleName ?? 'imported')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')}.key`;
  return {
    fileName,
    filePath: parsed.filePath ?? `~/.config/myporter/keys/${fileName}`,
    bundleName: parsed.bundleName ?? 'Trousseau importé',
    portableNoPassword: true,
    autoLoadOnStart: parsed.autoLoadOnStart ?? true,
    unixMode: '0600',
    createdAt: parsed.createdAt ?? new Date().toISOString(),
    keys: parsed.keys,
  };
}

export function patchMacPermissionsXml(
  xmlContent: string,
  keys: KeyEntry[]
): { patchedXml: string; replacements: number } {
  let patchedXml = xmlContent;
  let replacements = 0;

  for (const key of keys) {
    if (!key.oldHexFingerprint || !key.newHexFingerprint) continue;
    const escapedOld = key.oldHexFingerprint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escapedOld, 'gi');
    const matches = patchedXml.match(regex);
    if (matches && matches.length > 0) {
      replacements += matches.length;
      patchedXml = patchedXml.replace(regex, key.newHexFingerprint);
    }
  }

  return { patchedXml, replacements };
}

export function detectSharedUidConflicts(clusters: SigningCluster[]): SigningCluster[] {
  return clusters.filter(
    (c) => c.touchesBaseVendor && Boolean(c.sharedUserId) && c.resolution === 'resign_with_cluster_key'
  );
}
