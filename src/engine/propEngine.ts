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
  if (/lcd_density|sf\.|display|refresh_rate|color_mode|hdr|hwui/i.test(key)) {
    return { category: 'display', isProtected: false };
  }
  if (/audio|camera|media\.|vendor\.audio|persist\.vendor\.camera|codec|c2\./i.test(key)) {
    return { category: 'media', isProtected: false };
  }
  if (/telephony|ril\.|radio|ims|wifi|bluetooth|bt\.|net\./i.test(key)) {
    return { category: 'network', isProtected: false };
  }
  if (/fingerprint|ro\.product\.(model|device|name|brand|manufacturer)|description/i.test(key)) {
    return { category: 'identity', isProtected: false };
  }
  if (/ro\.hardware|ro\.soc|ro\.board|ro\.chipname|ro\.arch|ro\.vendor\.|persist\.vendor\./i.test(key)) {
    return { category: 'hardware', isProtected: false };
  }
  return { category: 'runtime', isProtected: false };
}

export function recommendPropDecision(
  key: string,
  category: PropCategory,
  isProtected: boolean,
  status: PropDiffStatus,
  config: Pick<
    BuildPropConfig,
    'protectSystemApi' | 'preserveTargetFingerprint' | 'syncDisplayDensity' | 'syncHardwareProps'
  >
): PropDecision {
  if (status === 'identical' || status === 'only_target') {
    return 'keep_target';
  }
  if (isProtected && config.protectSystemApi) {
    return 'keep_target';
  }
  if (category === 'identity' && config.preserveTargetFingerprint) {
    return 'keep_target';
  }
  if (category === 'display' && config.syncDisplayDensity) {
    return 'use_base';
  }
  if (category === 'hardware' && config.syncHardwareProps) {
    return 'use_base';
  }
  if (category === 'media' || category === 'network') {
    // Hardware-coupled properties usually follow the BASE vendor/system stack
    return 'use_base';
  }
  if (/debug\.|ro\.log|persist\.sys\.usb/i.test(key)) {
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
    'protectSystemApi' | 'preserveTargetFingerprint' | 'syncDisplayDensity' | 'syncHardwareProps'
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

export function serializeMergedBuildProp(items: PropDiffItem[], partition: PartitionName): string {
  const header = [
    `# Généré par MyPorter — Partition: ${partition}`,
    '# Fusion chirurgicale Base -> Cible (garde-fous Android 12-17 actifs)',
    '',
  ];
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
  return [...header, ...lines].join('\n') + '\n';
}
