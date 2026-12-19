import {
  BuildPropConfig,
  PartitionName,
  PropCategory,
  PropDecision,
  PropDiffItem,
  PropDiffStatus,
} from '../types/myporter';

const PROTECTED_KEY_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /^ro\.(system|product|system_ext|odm|vendor)?\.?build\.version\.sdk$/,
    reason: 'Évite les régressions SDK/API pouvant casser le démarrage system_server.',
  },
  {
    pattern: /^ro\.vndk\.version$/,
    reason: 'Doit rester aligné avec le VNDK/HAL de la cible et du vendor de base.',
  },
  {
    pattern: /^ro\.(board|vendor)\.api_level$/,
    reason: 'Verrouille la compatibilité HIDL/AIDL entre framework et vendor de base.',
  },
  {
    pattern: /^ro\.product\.first_api_level$/,
    reason: 'Impacte les politiques SELinux, Verified Boot et Treble.',
  },
  {
    pattern: /^ro\.apex\.updatable$/,
    reason: 'Modifier ce drapeau casse le montage des conteneurs APEX/CAPEX au boot.',
  },
  {
    pattern: /^ro\.treble\.enabled$/,
    reason: 'Requis pour l’architecture Project Treble (Android 12 à 17).',
  },
  {
    pattern: /^ro\.boot\.dynamic_partitions$/,
    reason: 'Doit rester cohérent avec la table super de l’appareil.',
  },
  {
    pattern: /^ro\.product\.cpu\.abilist/,
    reason: 'Altérer l’ABI déclenche un échec immédiat de zygote64.',
  },
  {
    pattern: /^ro\.(system|product|system_ext)\.build\.version\.release/,
    reason: 'La version Android exposée doit rester cohérente avec le framework cible.',
  },
];

export function parseBuildProp(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!content) return result;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const value = line.slice(eqIdx + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

const ROM_IDENTITY_ONLY_REGEX =
  /ro\.(miui|hyperos|lineage|crdroid|evolution|lunaris|oplus|coloros|pixel|custom)\.|^ro\.build\.(display\.id|description|version\.incremental|id|tags|type|date|user|host)|^ro\.(system|system_ext|product)\.build\.(id|tags|type|version\.incremental|date)/i;

const DEVICE_IDENTITY_BASE_REGEX =
  /^ro\.product(\.(system|system_ext|product|vendor|odm|vendor_dlkm|system_dlkm))?\.(model|device|name|brand|manufacturer|marketname|cert|mod_device)$|^ro\.build\.product$/i;

const HARDWARE_BASE_REGEX =
  /ro\.hardware|ro\.soc|ro\.board\.platform|ro\.chipname|ro\.arch|ro\.vendor\.|persist\.vendor\.|ro\.product\.board|ro\.config\.(vc_call|ringtone|notification|alarm)|ro\.netflix\.bsp_rev|ro\.surface_flinger|debug\.sf\.|ro\.sf\.lcd_density|ro\.vendor\.display|persist\.sys\.sf\./i;

export function classifyPropKey(key: string): {
  category: PropCategory;
  isProtected: boolean;
  riskReason?: string;
} {
  for (const rule of PROTECTED_KEY_PATTERNS) {
    if (rule.pattern.test(key)) {
      return { category: 'protected', isProtected: true, riskReason: rule.reason };
    }
  }
  if (/lcd_density|override_density|\.density$|sf\.|display|refresh_rate|color_mode|color_saturation|hdr|hwui/i.test(key)) {
    return { category: 'display', isProtected: false };
  }
  if (/audio|camera|media\.|vendor\.audio|persist\.vendor\.camera|codec|c2\.|dolby|voice/i.test(key)) {
    return { category: 'media', isProtected: false };
  }
  if (/telephony|ril\.|radio|ims|wifi|bluetooth|bt\.|nfc|net\./i.test(key)) {
    return { category: 'network', isProtected: false };
  }
  if (DEVICE_IDENTITY_BASE_REGEX.test(key)) {
    return { category: 'identity', isProtected: false };
  }
  if (ROM_IDENTITY_ONLY_REGEX.test(key) || /fingerprint/i.test(key)) {
    return { category: 'identity', isProtected: false };
  }
  if (HARDWARE_BASE_REGEX.test(key)) {
    return { category: 'hardware', isProtected: false };
  }
  return { category: 'runtime', isProtected: false };
}

export function isDeviceIdentityKey(key: string): boolean {
  return DEVICE_IDENTITY_BASE_REGEX.test(key);
}

export function isRomCoreKey(key: string): boolean {
  return ROM_IDENTITY_ONLY_REGEX.test(key);
}

export function recommendPropDecision(
  key: string,
  category: PropCategory,
  isProtected: boolean,
  status: PropDiffStatus,
  config: Pick<
    BuildPropConfig,
    | 'protectSystemApi'
    | 'preserveTargetFingerprint'
    | 'preferBaseDeviceIdentity'
    | 'syncDisplayDensity'
    | 'syncHardwareProps'
  >
): PropDecision {
  if (status === 'identical') {
    return 'keep_target';
  }
  // 1) Critical Android boot / API / SDK / VNDK / ABI / Treble keys MUST stay on Target
  if (isProtected && config.protectSystemApi) {
    return status === 'only_base' ? 'use_base' : 'keep_target';
  }
  // 2) Device identity shown in Settings > About phone (model, device, marketname, brand, manufacturer)
  //    MUST prefer BASE (e.g. tucana instead of raphael) when present in Base!
  if (isDeviceIdentityKey(key) && config.preferBaseDeviceIdentity) {
    return status === 'only_target' ? 'keep_target' : 'use_base';
  }
  // 3) Debug / log properties stay on Target unless only in Base
  if (/debug\..*log|disableadblogs|enableadblogs|log\.tag|logd|persist\.sys\.usb/i.test(key)) {
    return status === 'only_base' ? 'keep_target' : 'keep_target';
  }
  // 4) ROM version/UI/build display & fingerprint stay on Target (keeps ROM functioning & features intact)
  if (isRomCoreKey(key)) {
    return 'keep_target';
  }
  if (/fingerprint/i.test(key)) {
    return config.preserveTargetFingerprint ? 'keep_target' : status === 'only_target' ? 'keep_target' : 'use_base';
  }
  // 5) Display DPI / screen / color / refresh rate -> BASE (physical screen matches Base!)
  if (category === 'display' && config.syncDisplayDensity) {
    return status === 'only_target' ? 'keep_target' : 'use_base';
  }
  // 6) Hardware / SoC / vendor / audio / camera / radio / telephony / Wi-Fi / BT / NFC -> BASE
  if ((category === 'hardware' || category === 'media' || category === 'network') && config.syncHardwareProps) {
    return status === 'only_target' ? 'keep_target' : 'use_base';
  }
  // 7) Any property only present in Target (ROM features) stays on Target
  if (status === 'only_target') {
    return 'keep_target';
  }
  // 8) Non-critical properties present ONLY in Base default to Target unless hardware/identity
  if (status === 'only_base') {
    return 'keep_target';
  }
  return 'keep_target';
}

export function diffBuildProps(
  targetPropsByPartition: Partial<Record<PartitionName, string>>,
  basePropsByPartition: Partial<Record<PartitionName, string>>,
  config: Pick<
    BuildPropConfig,
    | 'targetPartitions'
    | 'protectSystemApi'
    | 'preserveTargetFingerprint'
    | 'preferBaseDeviceIdentity'
    | 'syncDisplayDensity'
    | 'syncHardwareProps'
  >
): PropDiffItem[] {
  const items: PropDiffItem[] = [];

  for (const partition of config.targetPartitions) {
    const targetMap = parseBuildProp(targetPropsByPartition[partition] ?? '');
    const baseMap = parseBuildProp(basePropsByPartition[partition] ?? '');
    const keys = Array.from(new Set([...Object.keys(targetMap), ...Object.keys(baseMap)])).sort();

    for (const key of keys) {
      const targetValue = Object.prototype.hasOwnProperty.call(targetMap, key)
        ? targetMap[key]
        : null;
      const baseValue = Object.prototype.hasOwnProperty.call(baseMap, key) ? baseMap[key] : null;

      let status: PropDiffStatus;
      if (targetValue === null) status = 'only_base';
      else if (baseValue === null) status = 'only_target';
      else if (targetValue === baseValue) status = 'identical';
      else status = 'conflict';

      const { category, isProtected, riskReason } = classifyPropKey(key);
      const recommended = recommendPropDecision(key, category, isProtected, status, config);

      items.push({
        id: `${partition}:${key}`,
        partition,
        key,
        targetValue,
        baseValue,
        category,
        status,
        protected: isProtected,
        riskReason,
        recommendedDecision: recommended,
        decision: recommended,
      });
    }
  }

  return items;
}

export function applyAutoRecommendations(
  items: PropDiffItem[],
  config: Pick<
    BuildPropConfig,
    | 'protectSystemApi'
    | 'preserveTargetFingerprint'
    | 'preferBaseDeviceIdentity'
    | 'syncDisplayDensity'
    | 'syncHardwareProps'
  >
): PropDiffItem[] {
  return items.map((item) => {
    const recommended = recommendPropDecision(
      item.key,
      item.category,
      item.protected,
      item.status,
      config
    );
    return {
      ...item,
      recommendedDecision: recommended,
      decision: recommended,
    };
  });
}

export function detectSdkRegression(items: PropDiffItem[]): PropDiffItem[] {
  return items.filter((item) => {
    if (!item.protected) return false;
    if (item.decision !== 'use_base' && item.decision !== 'custom') return false;
    const tNum = Number(item.targetValue);
    const bNum = Number(item.decision === 'custom' ? item.customValue : item.baseValue);
    if (!Number.isNaN(tNum) && !Number.isNaN(bNum) && bNum !== tNum) {
      return true;
    }
    return item.targetValue !== (item.decision === 'custom' ? item.customValue : item.baseValue);
  });
}

/**
 * Patch an original build.prop text 100% preserving its exact structure:
 * - Zero comments added, zero lines reordered
 * - Unchanged keys, comments, and blank lines stay byte-for-byte identical
 * - Only changed keys (use_base / custom) get their value replaced in-place
 * - New keys (only_base chosen as use_base) are appended cleanly at the end
 */
export function patchBuildPropContentExact(
  originalContent: string,
  replacements: Record<string, string>,
  additions: Record<string, string> = {}
): string {
  const eol = originalContent.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalContent.split(/\r?\n/);
  const replacedKeys = new Set<string>();

  const outLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) return line;
    const rawKey = line.slice(0, eqIdx).trim();
    if (Object.prototype.hasOwnProperty.call(replacements, rawKey)) {
      replacedKeys.add(rawKey);
      const keyPrefix = line.slice(0, eqIdx + 1);
      return `${keyPrefix}${replacements[rawKey]}`;
    }
    return line;
  });

  const toAppend: string[] = [];
  for (const [k, v] of Object.entries(additions)) {
    if (!replacedKeys.has(k)) {
      toAppend.push(`${k}=${v}`);
    }
  }

  if (toAppend.length > 0) {
    // Keep clean single trailing newline before appending new entries
    while (outLines.length > 0 && outLines[outLines.length - 1] === '') {
      outLines.pop();
    }
    outLines.push(...toAppend);
    outLines.push('');
  }

  return outLines.join(eol);
}

export function serializeMergedBuildProp(
  items: PropDiffItem[],
  partition: PartitionName,
  originalRawContent?: string
): string {
  const replacements: Record<string, string> = {};
  const additions: Record<string, string> = {};

  for (const item of items) {
    if (item.partition !== partition) continue;
    let desired: string | null = null;
    if (item.decision === 'keep_target') desired = item.targetValue;
    else if (item.decision === 'use_base') desired = item.baseValue;
    else if (item.decision === 'custom') desired = item.customValue ?? item.targetValue;
    if (desired === null || desired === undefined) continue;

    if (item.targetValue === null) {
      additions[item.key] = desired;
    } else if (desired !== item.targetValue) {
      replacements[item.key] = desired;
    }
  }

  if (originalRawContent && originalRawContent.trim().length > 0) {
    return patchBuildPropContentExact(originalRawContent, replacements, additions);
  }

  // Fallback when no original file text is provided (preserve pure key=value lines, NO comments!)
  const lines: string[] = [];
  for (const item of items) {
    if (item.partition !== partition) continue;
    let value: string | null = null;
    if (item.decision === 'keep_target') value = item.targetValue;
    else if (item.decision === 'use_base') value = item.baseValue;
    else if (item.decision === 'custom') value = item.customValue ?? item.targetValue;
    if (value !== null && value !== undefined) {
      lines.push(`${item.key}=${value}`);
    }
  }
  return lines.join('\n') + '\n';
}

export function buildBuildPropPatchPayload(items: PropDiffItem[]): {
  replacements: Record<string, Record<string, string>>;
  additions: Record<string, Record<string, string>>;
} {
  const replacements: Record<string, Record<string, string>> = {};
  const additions: Record<string, Record<string, string>> = {};

  for (const item of items) {
    let desired: string | null = null;
    if (item.decision === 'keep_target') desired = item.targetValue;
    else if (item.decision === 'use_base') desired = item.baseValue;
    else if (item.decision === 'custom') desired = item.customValue ?? item.targetValue;
    if (desired === null || desired === undefined) continue;

    if (item.targetValue === null) {
      additions[item.partition] ??= {};
      additions[item.partition][item.key] = desired;
    } else if (desired !== item.targetValue) {
      replacements[item.partition] ??= {};
      replacements[item.partition][item.key] = desired;
    }
  }

  return { replacements, additions };
}

export function explainPropForHumans(item: PropDiffItem): {
  humanTitle: string;
  humanWhy: string;
} {
  const k = item.key.toLowerCase();
  if (/\.version\.sdk$/.test(k)) {
    return {
      humanTitle: 'Version technique Android (SDK)',
      humanWhy: 'Si on change ce chiffre, les applis système et le démarrage risquent de crasher. Gardez la valeur de la Cible.',
    };
  }
  if (/\.version\.release/.test(k)) {
    return {
      humanTitle: 'Numéro de version Android affiché',
      humanWhy: 'Doit correspondre au système installé (Cible) pour éviter les bugs système.',
    };
  }
  if (/vndk\.version/.test(k)) {
    return {
      humanTitle: 'Compatibilité pilotes (VNDK)',
      humanWhy: 'Assure le dialogue entre Android et les pilotes matériels. Clé critique verrouillée.',
    };
  }
  if (/api_level/.test(k)) {
    return {
      humanTitle: 'Niveau d’API matériel',
      humanWhy: 'Lié au processeur et au vendor d’origine. Ne pas modifier sans raison précise.',
    };
  }
  if (/abilist/.test(k)) {
    return {
      humanTitle: 'Architecture processeur (64/32 bits)',
      humanWhy: 'Changer ce réglage empêche le téléphone de démarrer (crash zygote).',
    };
  }
  if (/dynamic_partitions|treble|apex\.updatable/.test(k)) {
    return {
      humanTitle: 'Structure des partitions / APEX',
      humanWhy: 'Réglage fondamental de démarrage Android 12–17. Gardez impérativement la Cible.',
    };
  }
  if (/lcd_density|override_density|\.density$/.test(k)) {
    return {
      humanTitle: 'Taille d’affichage (DPI écran)',
      humanWhy: 'Détermine la taille des icônes et du texte sur votre écran physique : prendre la Base évite un écran zoomé ou minuscule.',
    };
  }
  if (/color_saturation|color_mode|enable_hwc|sf\.|refresh_rate|display|hdr|hwui/.test(k)) {
    return {
      humanTitle: 'Rendu écran / couleurs / fluidité',
      humanWhy: 'Réglage graphique lié à la dalle écran et au GPU de votre appareil de Base.',
    };
  }
  if (/debug\..*log|disableadblogs|enableadblogs|log\.tag|logd/.test(k)) {
    return {
      humanTitle: 'Journaux techniques (logs)',
      humanWhy: 'Active ou masque des messages de diagnostic internes ; sans risque pour le matériel.',
    };
  }
  if (/camera|cam\./.test(k)) {
    return {
      humanTitle: 'Appareil photo',
      humanWhy: 'Indispensable pour que les capteurs photo du téléphone de Base fonctionnent correctement.',
    };
  }
  if (/audio|volume|sound|dolby|voice/.test(k)) {
    return {
      humanTitle: 'Son & Audio',
      humanWhy: 'Adapte les haut-parleurs, micros et Bluetooth audio au matériel de la Base.',
    };
  }
  if (/media\.|codec|c2\.|omx/.test(k)) {
    return {
      humanTitle: 'Décodage vidéo / Multimédia',
      humanWhy: 'S’aligne sur les puces vidéo matérielles du téléphone de Base.',
    };
  }
  if (/wifi|bluetooth|bt\.|nfc|telephony|ril\.|radio|ims|net\./.test(k)) {
    return {
      humanTitle: 'Réseau / Wi-Fi / 4G-5G / Bluetooth',
      humanWhy: 'Lié au modem et aux antennes de la ROM de Base (à reprendre en général depuis Base).',
    };
  }
  if (/ui\.version|miui\.|hyperos|oplus\.version|rom\.version/.test(k)) {
    return {
      humanTitle: 'Version de l’interface ROM',
      humanWhy: 'Identifie la surcouche logicielle (MIUI / HyperOS / custom ROM) de la Cible.',
    };
  }
  if (/ro\.soc\.|soc\.model|hardware|board\.platform|chipname|platform|arch/.test(k)) {
    return {
      humanTitle: 'Processeur / carte mère (SoC)',
      humanWhy: 'Doit correspondre au processeur réel du téléphone de Base.',
    };
  }
  if (/fingerprint/.test(k)) {
    return {
      humanTitle: 'Empreinte d’identification ROM',
      humanWhy: 'Sert à identifier la version logicielle (et influe sur Play Integrity / mises à jour).',
    };
  }
  if (/model|device|brand|manufacturer|marketname|product\.name/.test(k)) {
    return {
      humanTitle: 'Nom / modèle du téléphone (Paramètres)',
      humanWhy: 'C’est ce que vous voyez dans Paramètres > À propos du téléphone. Prendre la Base affiche votre vrai appareil (ex. tucana au lieu de raphael) sans casser la ROM.',
    };
  }
  if (/security_patch/.test(k)) {
    return {
      humanTitle: 'Date du correctif de sécurité',
      humanWhy: 'Information de sécurité exposée par la ROM.',
    };
  }
  if (/debug\.|log\./.test(k)) {
    return {
      humanTitle: 'Réglage technique de diagnostic',
      humanWhy: 'Sans impact majeur sur le matériel ; la valeur de la Cible est conservée par défaut.',
    };
  }
  if (item.category === 'hardware') {
    return {
      humanTitle: 'Paramètre matériel / vendor',
      humanWhy: 'Généralement lié au matériel de la Base (vendor conservé).',
    };
  }
  if (item.category === 'identity') {
    return {
      humanTitle: 'Identité logicielle',
      humanWhy: 'Décrit la ROM cible (nom, version, signature).',
    };
  }
  if (item.status === 'only_base') {
    return {
      humanTitle: 'Présent uniquement dans la Base',
      humanWhy: 'Ligne absente de la Cible : ajoutez-la seulement si elle est liée au matériel de votre téléphone.',
    };
  }
  if (item.status === 'only_target') {
    return {
      humanTitle: 'Présent uniquement dans la Cible',
      humanWhy: 'Fonction propre à la ROM cible : gardée par défaut.',
    };
  }
  return {
    humanTitle: 'Paramètre système Android',
    humanWhy:
      item.recommendedDecision === 'use_base'
        ? 'Conseillé de reprendre la Base pour rester compatible avec le matériel.'
        : 'Conseillé de garder la Cible pour préserver les fonctions de la ROM.',
  };
}

export function buildPropDiagnosticReport(
  items: PropDiffItem[],
  targetName: string,
  baseName: string
): string {
  const diffs = items.filter((i) => i.status !== 'identical');
  const conflicts = diffs.filter((i) => i.status === 'conflict');
  const keptTarget = diffs.filter((i) => i.decision === 'keep_target');
  const usedBase = diffs.filter((i) => i.decision === 'use_base');
  const custom = diffs.filter((i) => i.decision === 'custom');
  const protectedCount = items.filter((i) => i.protected).length;

  const lines: string[] = [
    '=== RAPPORT MYPORTER — FUSION BUILD.PROP ===',
    `Cible : ${targetName}`,
    `Base  : ${baseName}`,
    `Date  : ${new Date().toISOString()}`,
    '',
    `Total de propriétés lues : ${items.length}`,
    `Écarts détectés          : ${diffs.length} (dont ${conflicts.length} valeurs différentes)`,
    `Clés critiques protégées : ${protectedCount}`,
    `Décisions -> Garder Cible : ${keptTarget.length} | Prendre Base : ${usedBase.length} | Manuel : ${custom.length}`,
    '',
    '--- DÉTAIL DES ÉCARTS ET DÉCISIONS ---',
  ];

  for (const item of diffs) {
    const info = explainPropForHumans(item);
    const chosen =
      item.decision === 'keep_target'
        ? `CIBLE (${item.targetValue ?? 'absent'})`
        : item.decision === 'use_base'
          ? `BASE (${item.baseValue ?? 'absent'})`
          : `MANUEL (${item.customValue ?? ''})`;
    lines.push(
      `[${item.partition}] ${item.key} — ${info.humanTitle}`,
      `   Cible : ${item.targetValue ?? '(absent)'}`,
      `   Base  : ${item.baseValue ?? '(absent)'}`,
      `   Choix : ${chosen}`,
      `   Note  : ${info.humanWhy}`,
      ''
    );
  }
  return lines.join('\n') + '\n';
}
