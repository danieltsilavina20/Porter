import { strToU8, zipSync } from 'fflate';
import {
  BaseRomData,
  DeviceProfile,
  LineDiffRow,
  PartitionName,
  PropTargetHit,
  PropZone,
  TargetPartitionName,
  TargetProjectData,
  TargetRadarSummary,
} from '../types/myporter';

export const TARGET_PARTITIONS: TargetPartitionName[] = [
  'system',
  'product',
  'system_ext',
  'system_dlkm',
  'mi_ext',
  'vendor',
  'vendor_dlkm',
  'odm',
  'odm_dlkm',
];

const AUDIT_OVERRIDE_PARTITIONS: TargetPartitionName[] = [
  'system_dlkm',
  'vendor',
  'vendor_dlkm',
  'odm',
  'odm_dlkm',
];

export interface ParsedPropLine {
  lineNumber: number; // 1-indexed
  raw: string;
  key: string | null;
  value: string | null;
  prefix: string; // everything up to and including '='
}

export function parseBuildPropLines(content: string): ParsedPropLine[] {
  if (!content) return [];
  const rawLines = content.split(/\r?\n/);
  return rawLines.map((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      return { lineNumber: idx + 1, raw, key: null, value: null, prefix: '' };
    }
    const eqIdx = raw.indexOf('=');
    if (eqIdx <= 0) {
      return { lineNumber: idx + 1, raw, key: null, value: null, prefix: '' };
    }
    const key = raw.slice(0, eqIdx).trim();
    const value = raw.slice(eqIdx + 1).trim();
    return {
      lineNumber: idx + 1,
      raw,
      key,
      value,
      prefix: raw.slice(0, eqIdx + 1),
    };
  });
}

export function parseBuildPropMap(content: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of parseBuildPropLines(content)) {
    if (line.key !== null && line.value !== null) {
      map[line.key] = line.value;
    }
  }
  return map;
}

const IDENTITY_DEVICE_REGEX =
  /^ro\.product(\.(system|system_ext|product|vendor|odm|vendor_dlkm|system_dlkm|odm_dlkm))?\.device$|^ro\.build\.product$|^ro\.(lineage|lunaris|crdroid|evolution|pixel|aospa|derp|cherish|arrow|spark|rising|project|havoc|corvus|matrixx|superior|alphadroid|bliss)\.device$/i;

const IDENTITY_MODEL_REGEX =
  /^ro\.product(\.(system|system_ext|product|vendor|odm|vendor_dlkm|system_dlkm|odm_dlkm))?\.(model|marketname|device_name)$|^ro\.(vendor|odm)\.product\.(model|marketname)$|^persist\.sys\.device_name$|^bluetooth\.device\.default_name$|^vendor\.usb\.product_string$/i;

const IDENTITY_NAME_REGEX =
  /^ro\.product(\.(system|system_ext|product|vendor|odm|vendor_dlkm|system_dlkm|odm_dlkm))?\.name$/i;

const IDENTITY_BRAND_REGEX =
  /^ro\.product(\.(system|system_ext|product|vendor|odm|vendor_dlkm|system_dlkm|odm_dlkm))?\.(brand|manufacturer)$|^ro\.(vendor|odm)\.product\.(brand|manufacturer)$/i;

const IDENTITY_FLAVOR_REGEX = /^ro\.build\.flavor$/i;
const IDENTITY_DESC_REGEX = /^ro\.build\.description$/i;
const MAINTAINER_KEY_REGEX =
  /^ro\.(lunaris|lineage|crdroid|evolution|pixel|aospa|derp|cherish|arrow|spark|rising|project|havoc|corvus|matrixx|superior|alphadroid|bliss)\.maintainer$/i;

const PROTECTED_SETUP_WIZARD_REGEX = /^(ro\.setupwizard\.|setupwizard\.)/i;

const PROTECTED_BOOT_REGEX =
  /^ro\.(system|product|system_ext|system_dlkm|vendor|vendor_dlkm|odm|odm_dlkm)?\.?build\.(version\.(sdk|sdk_full|release|release_or_codename|release_or_preview_display|preview_sdk|codename|all_codenames|known_codenames|security_patch|incremental|min_supported_target_sdk|base_os)|fingerprint|id|tags|type|date|date\.utc|user|host)$|^ro\.build\.(fingerprint|display\.id|id|tags|type|date|date\.utc|user|host|version\..*|characteristics|backported_fixes\..*)$|^ro\.product\.cpu\.abilist|^ro\.product\.cpu\.abi$|^ro\.(vndk\.version|llndk\.api_level|board\.api_level|vendor\.api_level|product\.first_api_level|treble\.enabled|apex\.updatable|boot\.dynamic_partitions|product\.page_size|product\.cpu\.pagesize\.max|product\.build\.16k_page\.enabled|control_privapp_permissions|actionable_compatible_property\.enabled|secure|adb\.secure|debuggable|force\.debuggable)$|^dalvik\.vm\.|^pm\.dexopt\.|^apexd\.config\.|^ro\.dalvik\.vm\.|^ro\.cp_system_other_odex$|^ro\.lunaris\.(build|display|version|package)|^ro\.(lineage|crdroid|evolution)\.build/i;

const HARDWARE_CAUTION_REGEX =
  /^ro\.netflix\.bsp_rev$|^ro\.bpf\.kver_override$|^ro\.sf\.lcd_density$|^persist\.sys\.hbmservice_file$|^persist\.sys\.udfps\.|^persist\.vendor\.audio|^audio\.offload\.|^vendor\.camera\.|^camera\.disable_zsl_mode$|^persist\.vendor\.camera\.|^persist\.vendor\.cne\.|^persist\.vendor\.dpm\.|^persist\.vendor\.color\.|^persist\.vendor\.ssr\.|^ro\.vendor\.qti\.|^debug\.gralloc\.|^debug\.sf\.|^ro\.surface_flinger\.uclamp|^persist\.data\.|^persist\.rmnet\.|^persist\.dbg\.(volte|vt|wfc)_avail_ovr$|^ro\.hardware\.|^ro\.soc\.|^ro\.board\.platform$|^ro\.chipname$/i;

function isIdentityKey(key: string): boolean {
  return (
    IDENTITY_DEVICE_REGEX.test(key) ||
    IDENTITY_MODEL_REGEX.test(key) ||
    IDENTITY_NAME_REGEX.test(key) ||
    IDENTITY_BRAND_REGEX.test(key) ||
    IDENTITY_FLAVOR_REGEX.test(key) ||
    IDENTITY_DESC_REGEX.test(key)
  );
}

function isRomDeviceKey(key: string): boolean {
  return /^ro\.(lineage|lunaris|crdroid|evolution|pixel|aospa|derp|cherish|arrow|spark|rising|project|havoc|corvus|matrixx|superior|alphadroid|bliss)\.device$/i.test(
    key
  );
}

export function buildTargetRadar(target: TargetProjectData): TargetRadarSummary {
  let totalLines = 0;
  let totalKeyEntries = 0;
  let identityHitsCount = 0;
  let setupWizardKeysCount = 0;
  let hardwareCautionCount = 0;
  let duplicateKeysCount = 0;

  let detectedCodename: string | null = null;
  let detectedModel: string | null = null;
  let detectedRomName: string | null = null;
  let detectedRomVersion: string | null = null;
  let detectedAndroidVersion: string | null = null;
  let detectedSdk: string | null = null;
  let detectedFingerprint: string | null = null;
  let detectedCommonHeader: string | null = null;
  let detectedSocHint: string | null = null;

  const partitionsPresent = TARGET_PARTITIONS.filter(
    (p) => typeof target.rawBuildProps[p] === 'string' && target.rawBuildProps[p]!.trim().length > 0
  );
  const missingAuditPartitions = AUDIT_OVERRIDE_PARTITIONS.filter(
    (p) => !partitionsPresent.includes(p)
  );
  const codenamesByPartition: Partial<Record<TargetPartitionName, string>> = {};
  const modelsByPartition: Partial<Record<TargetPartitionName, string>> = {};
  const allCodenames = new Set<string>();
  const allModels = new Set<string>();

  for (const part of partitionsPresent) {
    const content = target.rawBuildProps[part] ?? '';
    const lines = parseBuildPropLines(content);
    totalLines += lines.length;
    const seenInPart = new Set<string>();

    for (const line of lines) {
      if (line.key === null && line.raw.includes('# from device/')) {
        const m = line.raw.match(/# from (device\/[^\s]+)/i);
        if (m && !detectedCommonHeader && /common/i.test(m[1])) {
          detectedCommonHeader = m[1];
          const socMatch = m[1].match(/(sm\d{4}|sdm\d{3}|msm\d{4}|mt\d{4}|exynos\d{4})/i);
          if (socMatch) detectedSocHint = socMatch[1].toLowerCase();
        }
      }
      if (line.key === null || line.value === null) continue;
      totalKeyEntries += 1;
      if (seenInPart.has(line.key)) duplicateKeysCount += 1;
      seenInPart.add(line.key);

      if (PROTECTED_SETUP_WIZARD_REGEX.test(line.key)) {
        setupWizardKeysCount += 1;
      } else if (isIdentityKey(line.key)) {
        identityHitsCount += 1;
      } else if (HARDWARE_CAUTION_REGEX.test(line.key)) {
        hardwareCautionCount += 1;
      }

      if (IDENTITY_DEVICE_REGEX.test(line.key) && line.value) {
        if (!detectedCodename) detectedCodename = line.value;
        if (!codenamesByPartition[part]) codenamesByPartition[part] = line.value;
        allCodenames.add(line.value);
      }
      if (IDENTITY_MODEL_REGEX.test(line.key) && line.value) {
        if (!detectedModel) detectedModel = line.value;
        if (!modelsByPartition[part]) modelsByPartition[part] = line.value;
        allModels.add(line.value);
      }
      if (!detectedAndroidVersion && /^ro\.(system\.)?build\.version\.release$/.test(line.key)) {
        detectedAndroidVersion = line.value;
      }
      if (/^ro\.(system\.)?build\.version\.sdk_full$/.test(line.key)) {
        detectedSdk = line.value;
      } else if (!detectedSdk && /^ro\.(system\.)?build\.version\.sdk$/.test(line.key)) {
        detectedSdk = line.value;
      }
      if (!detectedFingerprint && /^ro\.(system\.)?build\.fingerprint$/.test(line.key)) {
        detectedFingerprint = line.value;
      }
      if (!detectedRomVersion && /^ro\.lunaris\.display\.version$/.test(line.key)) {
        detectedRomName = 'Lunaris';
        detectedRomVersion = line.value;
      } else if (!detectedRomVersion && /^ro\.lineage\.version$/.test(line.key)) {
        detectedRomName = 'LineageOS';
        detectedRomVersion = line.value;
      } else if (!detectedRomVersion && /^ro\.crdroid\.display\.version$/.test(line.key)) {
        detectedRomName = 'crDroid';
        detectedRomVersion = line.value;
      }
      if (!detectedSocHint && line.key === 'ro.netflix.bsp_rev' && line.value) {
        const bspM = line.value.match(/Q(\d{3,4})/i);
        if (bspM) detectedSocHint = `Snapdragon ${bspM[1]}`;
      }
    }
  }

  const residualCodenames = Array.from(allCodenames).filter(
    (c) => detectedCodename && c.toLowerCase() !== detectedCodename.toLowerCase()
  );
  const residualModels = Array.from(allModels).filter(
    (m) => detectedModel && m.toLowerCase() !== detectedModel.toLowerCase()
  );

  const isSpoofedFingerprint = Boolean(
    detectedFingerprint &&
      detectedCodename &&
      !detectedFingerprint.toLowerCase().includes(detectedCodename.toLowerCase())
  );

  return {
    totalLines,
    totalKeyEntries,
    detectedCodename,
    detectedModel,
    detectedRomName,
    detectedRomVersion,
    detectedAndroidVersion,
    detectedSdk,
    detectedFingerprint,
    isSpoofedFingerprint,
    detectedCommonHeader,
    detectedSocHint,
    identityHitsCount,
    setupWizardKeysCount,
    hardwareCautionCount,
    partitionsPresent,
    missingAuditPartitions,
    duplicateKeysCount,
    codenamesByPartition,
    modelsByPartition,
    residualCodenames,
    residualModels,
    overlayApks: target.overlayApks ?? [],
  };
}

function lookupBaseRomValue(
  baseRom: BaseRomData | null,
  partition: TargetPartitionName,
  key: string
): string | null {
  if (!baseRom) return null;
  const order: PartitionName[] = [
    partition,
    'system',
    'product',
    'system_ext',
    'system_dlkm',
    'vendor',
    'vendor_dlkm',
    'odm',
    'odm_dlkm',
    'mi_ext',
  ];
  for (const p of order) {
    const raw = baseRom.rawBuildProps[p];
    if (!raw) continue;
    const map = parseBuildPropMap(raw);
    if (Object.prototype.hasOwnProperty.call(map, key) && map[key] !== '') {
      return map[key];
    }
  }
  return null;
}

function resolveIdentityProposal(
  key: string,
  profile: DeviceProfile,
  baseRom: BaseRomData | null,
  partition: TargetPartitionName
): { value: string; source: PropTargetHit['valueSource'] } {
  const fromBase = lookupBaseRomValue(baseRom, partition, key);
  if (fromBase !== null) {
    return { value: fromBase, source: 'base-rom' };
  }
  if (Object.prototype.hasOwnProperty.call(profile.extractedProps, key) && profile.extractedProps[key]) {
    return { value: profile.extractedProps[key], source: 'device-tree' };
  }
  if (IDENTITY_DEVICE_REGEX.test(key)) {
    return {
      value: profile.codename,
      source:
        profile.sourceType === 'zip-tree' ||
        profile.sourceType === 'github-tree' ||
        profile.sourceType === 'local-tree'
          ? 'device-tree'
          : 'profile',
    };
  }
  if (IDENTITY_MODEL_REGEX.test(key)) {
    const val = /marketname/i.test(key) ? profile.marketName || profile.model : profile.model;
    return {
      value: val,
      source:
        profile.sourceType === 'zip-tree' ||
        profile.sourceType === 'github-tree' ||
        profile.sourceType === 'local-tree'
          ? 'device-tree'
          : 'profile',
    };
  }
  if (IDENTITY_NAME_REGEX.test(key)) {
    return { value: profile.codename, source: 'profile' };
  }
  if (IDENTITY_BRAND_REGEX.test(key)) {
    const val = /manufacturer/i.test(key) ? profile.manufacturer : profile.brand;
    return { value: val, source: 'profile' };
  }
  if (IDENTITY_FLAVOR_REGEX.test(key)) {
    return { value: profile.flavor || `${profile.codename}-user`, source: 'derived' };
  }
  if (IDENTITY_DESC_REGEX.test(key)) {
    return { value: profile.buildDescription, source: 'profile' };
  }
  return { value: profile.codename, source: 'profile' };
}

function describeKeyForHumans(key: string): { label: string; reason: string } {
  if (MAINTAINER_KEY_REGEX.test(key)) {
    return {
      label: 'Mainteneur affiché (« Who’s to blame »)',
      reason:
        'Purement cosmétique : sans impact sur le démarrage, Setup Wizard ou Play Integrity. Cochez et saisissez votre nom pour le personnaliser.',
    };
  }
  if (isRomDeviceKey(key)) {
    return {
      label: 'Nom interne de l’appareil pour la custom ROM',
      reason: 'Aligné sur votre appareil de Base pour les infos « À propos » et la cohérence interne.',
    };
  }
  if (IDENTITY_DEVICE_REGEX.test(key)) {
    return {
      label: 'Nom de code de l’appareil',
      reason: 'Affiche votre vrai appareil (ex. tucana) dans Paramètres > À propos.',
    };
  }
  if (IDENTITY_MODEL_REGEX.test(key)) {
    return {
      label: /marketname/i.test(key) ? 'Nom commercial (Market Name)' : 'Modèle affiché dans Paramètres',
      reason: 'Remplace le nom affiché dans « À propos du téléphone » (ex. Mi Note 10).',
    };
  }
  if (IDENTITY_NAME_REGEX.test(key)) {
    return {
      label: 'Nom produit système',
      reason: 'Identifiant produit synchronisé avec le nom de code de votre téléphone.',
    };
  }
  if (IDENTITY_BRAND_REGEX.test(key)) {
    return {
      label: /manufacturer/i.test(key) ? 'Fabricant' : 'Marque',
      reason: 'Marque et fabricant affichés dans le système.',
    };
  }
  if (IDENTITY_FLAVOR_REGEX.test(key)) {
    return {
      label: 'Profil de compilation (flavor)',
      reason: 'Identifie la build par rapport à votre modèle (ex. tucana-user).',
    };
  }
  if (IDENTITY_DESC_REGEX.test(key)) {
    return {
      label: 'Description de la build stock',
      reason: 'Optionnel : utile pour identifier la base Xiaomi, ne change pas Play Integrity.',
    };
  }
  if (PROTECTED_SETUP_WIZARD_REGEX.test(key)) {
    return {
      label: 'Configuration Setup Wizard',
      reason: 'Verrouillé volontairement pour éviter les crashs/blocages au premier démarrage.',
    };
  }
  if (/fingerprint/i.test(key)) {
    return {
      label: 'Empreinte d’authentification (Fingerprint)',
      reason: 'Verrouillée pour préserver le boot et Play Integrity (ex. bluejay_beta).',
    };
  }
  if (/sdk|release|llndk|vndk|api_level/i.test(key)) {
    return {
      label: 'Version Android / SDK / API',
      reason: 'Verrouillée : modifier cette valeur casse le démarrage Android.',
    };
  }
  if (/^dalvik\.vm\.|^pm\.dexopt\.|^apexd\./i.test(key)) {
    return {
      label: 'Moteur ART / compilation dexopt',
      reason: 'Spécifique à la version Android de la ROM cible — ne pas modifier.',
    };
  }
  if (/^ro\.netflix\.bsp_rev$/i.test(key)) {
    return {
      label: 'Révision Netflix BSP (SoC)',
      reason: 'Signature de puce pour Netflix HD : la Cible porte peut-être un autre SoC (ex. Q855 vs Q6150). Testez après un premier boot réussi.',
    };
  }
  if (/^ro\.bpf\.kver_override$/i.test(key)) {
    return {
      label: 'Version noyau eBPF forcée',
      reason: 'Dépend directement du noyau (boot) de votre Base. À ne modifier que si un bug réseau/statistiques apparaît.',
    };
  }
  if (/^persist\.sys\.hbmservice_file$/i.test(key)) {
    return {
      label: 'Chemin écran Haute Luminosité (HBM)',
      reason: 'Dépend du driver écran de votre noyau de Base — à vérifier avant d’activer.',
    };
  }
  if (/^ro\.sf\.lcd_density$/i.test(key)) {
    return {
      label: 'Densité écran (DPI)',
      reason: 'Ajuste la taille des icônes et du texte sur votre dalle physique.',
    };
  }
  if (/camera/i.test(key)) {
    return {
      label: 'Réglage appareil photo',
      reason: 'Spécifique aux capteurs / vendor caméra — testez uniquement après boot confirmé.',
    };
  }
  if (/audio/i.test(key)) {
    return {
      label: 'Réglage audio',
      reason: 'Spécifique au DSP audio de la plateforme matérielle — décoché par sécurité.',
    };
  }
  if (/cne|dpm|rmnet|persist\.data|volte|vt|wfc/i.test(key)) {
    return {
      label: 'Réseau / IMS / modem Qualcomm',
      reason: 'Dépend du modem de la Base — à modifier un par un uniquement si nécessaire.',
    };
  }
  if (/debug\.|gralloc|uclamp|color\.matrix|udfps|core_ctl|ssr/i.test(key)) {
    return {
      label: 'Paramètre matériel bas niveau',
      reason: 'Lié à la plateforme SoC : garder la valeur qui fonctionne tant que le boot et Setup Wizard sont OK.',
    };
  }
  return {
    label: 'Propriété système',
    reason: 'Laissée intacte par défaut pour garantir la stabilité.',
  };
}

export interface BuildPlanOptions {
  includeDescription?: boolean;
  includeRomDeviceKeys?: boolean;
}

export function buildSurgicalPlan(
  target: TargetProjectData,
  profile: DeviceProfile,
  baseRom: BaseRomData | null,
  options: BuildPlanOptions = {}
): PropTargetHit[] {
  const { includeDescription = false, includeRomDeviceKeys = true } = options;
  const hits: PropTargetHit[] = [];
  const existingKeysByPart: Partial<Record<TargetPartitionName, Set<string>>> = {};

  for (const partition of TARGET_PARTITIONS) {
    const raw = target.rawBuildProps[partition];
    if (!raw) continue;
    const lines = parseBuildPropLines(raw);
    const keySet = new Set<string>();
    existingKeysByPart[partition] = keySet;

    for (const line of lines) {
      if (line.key === null || line.value === null) continue;
      keySet.add(line.key);

      const id = `${partition}:${line.lineNumber}:${line.key}`;
      const info = describeKeyForHumans(line.key);

      // 1) Locked critical keys (Setup Wizard, Fingerprint, SDK/API/Treble, ART/dexopt, ROM version)
      if (PROTECTED_SETUP_WIZARD_REGEX.test(line.key) || PROTECTED_BOOT_REGEX.test(line.key)) {
        hits.push({
          id,
          partition,
          lineNumber: line.lineNumber,
          key: line.key,
          currentValue: line.value,
          proposedValue: line.value,
          valueSource: 'none',
          zone: 'protected',
          enabled: false,
          locked: true,
          label: info.label,
          reason: info.reason,
          riskLevel: 'critical',
        });
        continue;
      }

      // 2) Device Identity keys (synchronized across system, product, system_ext, mi_ext)
      if (isIdentityKey(line.key)) {
        const { value: proposedValue, source } = resolveIdentityProposal(
          line.key,
          profile,
          baseRom,
          partition
        );
        const isDifferent = proposedValue.trim() !== line.value.trim() && proposedValue.trim() !== '';
        const isDesc = IDENTITY_DESC_REGEX.test(line.key);
        const isRomDev = isRomDeviceKey(line.key);
        const defaultEnabled =
          isDifferent &&
          (!isDesc || includeDescription) &&
          (!isRomDev || includeRomDeviceKeys);

        hits.push({
          id,
          partition,
          lineNumber: line.lineNumber,
          key: line.key,
          currentValue: line.value,
          proposedValue: isDifferent ? proposedValue : line.value,
          valueSource: source,
          zone: 'identity',
          enabled: defaultEnabled,
          locked: false,
          label: info.label,
          reason: info.reason,
          riskLevel: isDesc ? 'caution' : 'safe',
        });
        continue;
      }

      // 2b) Optional cosmetic ROM maintainer key (e.g. ro.lunaris.maintainer = "Who's to blame")
      if (MAINTAINER_KEY_REGEX.test(line.key)) {
        const desiredMaintainer = (profile.maintainer ?? '').trim();
        const hasCustom =
          desiredMaintainer.length > 0 && desiredMaintainer !== line.value.trim();
        hits.push({
          id,
          partition,
          lineNumber: line.lineNumber,
          key: line.key,
          currentValue: line.value,
          proposedValue: hasCustom ? desiredMaintainer : line.value,
          valueSource: hasCustom ? 'profile' : 'none',
          zone: 'identity',
          enabled: hasCustom,
          locked: false,
          label: info.label,
          reason: info.reason,
          riskLevel: 'safe',
        });
        continue;
      }

      // 3) Hardware / SoC caution keys — UNCHECKED by default so Setup Wizard never crashes
      if (HARDWARE_CAUTION_REGEX.test(line.key)) {
        let proposed = lookupBaseRomValue(baseRom, partition, line.key);
        let source: PropTargetHit['valueSource'] = 'base-rom';

        if (proposed === null && line.key === 'ro.netflix.bsp_rev' && profile.netflixBspRev) {
          proposed = profile.netflixBspRev;
          source = 'device-tree';
        } else if (proposed === null && line.key === 'ro.sf.lcd_density' && profile.lcdDensity) {
          proposed = profile.lcdDensity;
          source = 'device-tree';
        } else if (proposed === null && profile.extractedProps[line.key]) {
          proposed = profile.extractedProps[line.key];
          source = 'device-tree';
        }

        hits.push({
          id,
          partition,
          lineNumber: line.lineNumber,
          key: line.key,
          currentValue: line.value,
          proposedValue: proposed ?? line.value,
          valueSource: proposed !== null ? source : 'none',
          zone: 'hardware',
          enabled: false,
          locked: false,
          label: info.label,
          reason:
            proposed !== null && proposed !== line.value
              ? `${info.reason} Valeur Base/Tree détectée : ${proposed}.`
              : info.reason,
          riskLevel: 'caution',
        });
        continue;
      }

      // 4) Other untouched keys (available for inspection if needed)
      hits.push({
        id,
        partition,
        lineNumber: line.lineNumber,
        key: line.key,
        currentValue: line.value,
        proposedValue: line.value,
        valueSource: 'none',
        zone: 'other',
        enabled: false,
        locked: false,
        label: info.label,
        reason: info.reason,
        riskLevel: 'safe',
      });
    }
  }

  // 5) Optional `only_base` keys from Base ROM or Device Tree (NEVER enabled by default!)
  const candidateAdditions = new Map<string, { value: string; source: PropTargetHit['valueSource'] }>();
  if (baseRom) {
    for (const part of ['system', 'product', 'system_ext', 'system_dlkm'] as PartitionName[]) {
      const map = parseBuildPropMap(baseRom.rawBuildProps[part] ?? '');
      for (const [k, v] of Object.entries(map)) {
        if (!v) continue;
        if (PROTECTED_SETUP_WIZARD_REGEX.test(k) || PROTECTED_BOOT_REGEX.test(k)) continue;
        if (isIdentityKey(k) || HARDWARE_CAUTION_REGEX.test(k)) {
          candidateAdditions.set(k, { value: v, source: 'base-rom' });
        }
      }
    }
  }
  for (const [k, v] of Object.entries(profile.extractedProps)) {
    if (!v || candidateAdditions.has(k)) continue;
    if (PROTECTED_SETUP_WIZARD_REGEX.test(k) || PROTECTED_BOOT_REGEX.test(k)) continue;
    if (isIdentityKey(k) || HARDWARE_CAUTION_REGEX.test(k)) {
      candidateAdditions.set(k, { value: v, source: 'device-tree' });
    }
  }

  const systemKeys = existingKeysByPart.system;
  if (systemKeys) {
    for (const [k, meta] of candidateAdditions.entries()) {
      const existsAnywhere = TARGET_PARTITIONS.some((p) => existingKeysByPart[p]?.has(k));
      if (existsAnywhere) continue;
      const info = describeKeyForHumans(k);
      hits.push({
        id: `system:add:${k}`,
        partition: 'system',
        lineNumber: 0,
        key: k,
        currentValue: '(absent)',
        proposedValue: meta.value,
        valueSource: meta.source,
        zone: 'only_base',
        enabled: false,
        locked: false,
        label: info.label,
        reason: 'Absente de la Cible : non ajoutée par défaut pour éviter d’injecter une clé incompatible dans Android 16.',
        riskLevel: 'caution',
      });
    }
  }

  return hits;
}

/**
 * Patch an original build.prop content with 100% exact formatting preservation:
 * - ZERO comments added, ZERO reordering of lines or blank lines
 * - Preserves duplicate keys (each matching key updates in-place cleanly)
 * - Preserves original CRLF / LF line endings
 * - Appends ONLY explicitly enabled `only_base` additions at the end
 */
export function patchBuildPropContentExact(
  originalContent: string,
  replacements: Record<string, string>,
  additions: Record<string, string> = {}
): string {
  const eol = originalContent.includes('\r\n') ? '\r\n' : '\n';
  const hadTrailingNewline = originalContent.endsWith('\n');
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
      return `${line.slice(0, eqIdx + 1)}${replacements[rawKey]}`;
    }
    return line;
  });

  const toAppend = Object.entries(additions).filter(([k]) => !replacedKeys.has(k));
  if (toAppend.length > 0) {
    while (outLines.length > 0 && outLines[outLines.length - 1] === '') {
      outLines.pop();
    }
    for (const [k, v] of toAppend) {
      outLines.push(`${k}=${v}`);
    }
    if (hadTrailingNewline) {
      outLines.push('');
    }
  }

  return outLines.join(eol);
}

export function buildPatchPayload(hits: PropTargetHit[]): {
  replacements: Partial<Record<TargetPartitionName, Record<string, string>>>;
  additions: Partial<Record<TargetPartitionName, Record<string, string>>>;
  changedKeysList: string[];
} {
  const replacements: Partial<Record<TargetPartitionName, Record<string, string>>> = {};
  const additions: Partial<Record<TargetPartitionName, Record<string, string>>> = {};
  const changedSet = new Set<string>();

  for (const hit of hits) {
    if (!hit.enabled || hit.locked) continue;
    const finalVal = (hit.customValue ?? hit.proposedValue).trim();
    if (!finalVal && hit.zone === 'only_base') continue;

    if (hit.zone === 'only_base') {
      if (!additions[hit.partition]) additions[hit.partition] = {};
      additions[hit.partition]![hit.key] = finalVal;
      changedSet.add(`${hit.partition}:${hit.key}`);
    } else if (finalVal !== hit.currentValue) {
      if (!replacements[hit.partition]) replacements[hit.partition] = {};
      replacements[hit.partition]![hit.key] = finalVal;
      changedSet.add(`${hit.partition}:${hit.key}`);
    }
  }

  return {
    replacements,
    additions,
    changedKeysList: Array.from(changedSet),
  };
}

export function buildPartitionLineDiff(
  partition: TargetPartitionName,
  originalContent: string,
  hits: PropTargetHit[]
): { patchedContent: string; rows: LineDiffRow[]; modifiedCount: number; addedCount: number } {
  const { replacements, additions } = buildPatchPayload(hits);
  const partRepl = replacements[partition] ?? {};
  const partAdd = additions[partition] ?? {};
  const patchedContent = patchBuildPropContentExact(originalContent, partRepl, partAdd);

  const origLines = originalContent.split(/\r?\n/);
  const newLines = patchedContent.split(/\r?\n/);
  const hitByLine = new Map<number, PropTargetHit>();
  for (const h of hits) {
    if (h.partition === partition && h.lineNumber > 0) {
      hitByLine.set(h.lineNumber, h);
    }
  }

  const rows: LineDiffRow[] = [];
  let modifiedCount = 0;
  let addedCount = 0;

  for (let i = 0; i < Math.max(origLines.length, newLines.length); i++) {
    const oldLine = origLines[i] ?? '';
    const newLine = newLines[i] ?? '';
    if (i >= origLines.length) {
      if (newLine === '') continue;
      addedCount += 1;
      rows.push({
        lineNumber: i + 1,
        type: 'added',
        key: newLine.split('=')[0],
        oldLine: '',
        newLine,
        zone: 'only_base',
      });
    } else if (oldLine !== newLine) {
      modifiedCount += 1;
      const meta = hitByLine.get(i + 1);
      rows.push({
        lineNumber: i + 1,
        type: 'modified',
        key: meta?.key ?? oldLine.split('=')[0],
        oldLine,
        newLine,
        zone: meta?.zone,
      });
    }
  }

  return { patchedContent, rows, modifiedCount, addedCount };
}

export function buildDiagnosticReport(
  target: TargetProjectData,
  radar: TargetRadarSummary,
  profile: DeviceProfile,
  hits: PropTargetHit[]
): string {
  const { changedKeysList } = buildPatchPayload(hits);
  const lines = [
    '=== RAPPORT MYPORTER — BUILD.PROP CHIRURGICAL ===',
    `ROM Cible     : ${target.name} (${radar.detectedCodename ?? 'inconnu'} / ${radar.detectedModel ?? 'inconnu'})`,
    `Android / SDK : ${radar.detectedAndroidVersion ?? '?'} (SDK ${radar.detectedSdk ?? '?'})`,
    `Partitions    : ${radar.partitionsPresent.join(', ') || 'aucune'}`,
    `Appareil Base : ${profile.brand} ${profile.model} (${profile.codename})`,
    `Source Base   : ${profile.sourceLabel}${profile.treeArchiveName ? ` — ${profile.treeArchiveName}` : profile.sourceUrl ? ` — ${profile.sourceUrl}` : ''}`,
    `Format        : 100 % original préservé (aucun commentaire ajouté, aucun réordonnancement)`,
    '',
  ];

  if (radar.residualCodenames.length > 0 || radar.residualModels.length > 0) {
    lines.push('--- IDENTITÉS RÉSIDUELLES DÉTECTÉES ---');
    for (const p of radar.partitionsPresent) {
      const c = radar.codenamesByPartition[p];
      const m = radar.modelsByPartition[p];
      if (c || m) lines.push(`  [${p}] ${m ?? '?'} (${c ?? '?'})`);
    }
    lines.push('');
  }

  if (radar.missingAuditPartitions.length > 0) {
    lines.push(
      `À vérifier si « Mi 9T » persiste : partitions absentes de l'analyse (${radar.missingAuditPartitions.join(', ')}).`
    );
  }
  if (profile.settingsOverlays && profile.settingsOverlays.length > 0) {
    lines.push(
      `Overlays Settings détectés dans le Device Tree : ${profile.settingsOverlays.join(', ')}`
    );
  }
  if (radar.overlayApks.length > 0) {
    lines.push(
      `APK d'overlay repérés dans la cible : ${radar.overlayApks.join(', ')}`
    );
  }
  if (radar.missingAuditPartitions.length > 0 || (profile.settingsOverlays?.length ?? 0) > 0 || radar.overlayApks.length > 0) {
    lines.push('');
  }

  if (target.libinitInfo?.detected) {
    lines.push('--- OVERRIDE LIBINIT DÉTECTÉ DANS INIT ---');
    lines.push(
      `Binaire       : ${target.libinitInfo.binaryPath ?? '/system/bin/init'}`
    );
    if (target.libinitInfo.foundStrings.length > 0) {
      lines.push(
        `Chaînes       : ${target.libinitInfo.foundStrings.join(', ')}`
      );
    }
    lines.push(
      `Cause         : /system/bin/init réécrit ro.product.*, bluetooth.device.default_name et vendor.usb.product_string en RAM à chaque boot.`
    );
    lines.push(
      `Correctif sûr : Patch direct à taille identique des chaînes C autonomes de /system/bin/init (dans le système déballé, sans Magisk). Alternative optionnelle : MyPorter_Identity_${profile.codename}.zip.`
    );
    lines.push('');
  }

  lines.push(
    `Clés protégées (verrouillées, anti-crash Setup Wizard) : ${hits.filter((h) => h.locked).length}`,
    `Modifications actives : ${changedKeysList.length}`,
    ''
  );

  for (const h of hits) {
    if (!h.enabled || h.locked) continue;
    const val = h.customValue ?? h.proposedValue;
    const loc = h.lineNumber > 0 ? `L${h.lineNumber}` : 'AJOUT';
    lines.push(`  [${h.partition} · ${loc}] ${h.key}: ${h.currentValue}  ->  ${val}`);
  }
  lines.push('');
  return lines.join('\n');
}

const RESETPROP_NAMESPACES = [
  '',
  'bootimage.',
  'odm.',
  'odm_dlkm.',
  'product.',
  'system.',
  'system_ext.',
  'vendor.',
  'vendor_dlkm.',
] as const;

function sanitizeShellValue(raw: string): string {
  return raw.replace(/[\r\n\0]/g, '').trim();
}

function shellSingleQuote(raw: string): string {
  const clean = sanitizeShellValue(raw);
  return `'${clean.replace(/'/g, `'\\''`)}'`;
}

function sanitizeModuleIdSegment(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return cleaned || 'device';
}

export interface ResetpropModuleScripts {
  moduleId: string;
  fileName: string;
  moduleProp: string;
  postFsData: string;
  serviceSh: string;
}

/**
 * Generates a boot-safe Magisk / KernelSU / APatch module that runs AFTER /system/bin/init
 * (libinit) to override hardcoded identity props in RAM via `resetprop -n` without ever
 * touching /system/bin/init, SDK/API levels, Setup Wizard, persist.sys.pif.*, or fingerprint.
 */
export function buildResetpropScripts(profile: DeviceProfile): ResetpropModuleScripts {
  const codename = sanitizeShellValue(profile.codename || 'tucana');
  const model = sanitizeShellValue(profile.model || codename);
  const marketName = sanitizeShellValue(profile.marketName || model);
  const brand = sanitizeShellValue(profile.brand || 'Xiaomi');
  const manufacturer = sanitizeShellValue(profile.manufacturer || brand);
  const flavor = sanitizeShellValue(profile.flavor || `${codename}-user`);
  const safeId = sanitizeModuleIdSegment(codename);
  const moduleId = `myporter_identity_${safeId}`;
  const fileName = `MyPorter_Identity_${codename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'device'}.zip`;

  const moduleProp = [
    `id=${moduleId}`,
    `name=MyPorter Identity (${model})`,
    'version=v1.0',
    'versionCode=1',
    'author=MyPorter',
    `description=Corrige en RAM les propriétés d'identité écrasées par libinit (${model} / ${codename}) via resetprop -n sans modifier /system/bin/init ni Play Integrity.`,
    '',
  ].join('\n');

  const propLines: string[] = [];
  for (const ns of RESETPROP_NAMESPACES) {
    propLines.push(`set_prop 'ro.product.${ns}device' ${shellSingleQuote(codename)}`);
    propLines.push(`set_prop 'ro.product.${ns}model' ${shellSingleQuote(model)}`);
    propLines.push(`set_prop 'ro.product.${ns}marketname' ${shellSingleQuote(marketName)}`);
    propLines.push(`set_prop 'ro.product.${ns}name' ${shellSingleQuote(codename)}`);
    propLines.push(`set_prop 'ro.product.${ns}brand' ${shellSingleQuote(brand)}`);
    propLines.push(`set_prop 'ro.product.${ns}manufacturer' ${shellSingleQuote(manufacturer)}`);
  }

  propLines.push(`set_prop 'ro.build.product' ${shellSingleQuote(codename)}`);
  propLines.push(`set_prop 'ro.build.flavor' ${shellSingleQuote(flavor)}`);
  propLines.push(`set_prop 'ro.lineage.device' ${shellSingleQuote(codename)}`);
  propLines.push(`set_prop 'ro.lunaris.device' ${shellSingleQuote(codename)}`);
  propLines.push(`set_prop 'bluetooth.device.default_name' ${shellSingleQuote(model)}`);
  propLines.push(`set_prop 'vendor.usb.product_string' ${shellSingleQuote(model)}`);

  const postFsData = [
    '#!/system/bin/sh',
    '# MyPorter Identity Override (boot-safe, non-destructive)',
    '# Runs after /system/bin/init (libinit) without touching init, SDK/API, Setup Wizard, PIF, or fingerprint.',
    '',
    'RESETPROP="$(command -v resetprop 2>/dev/null)"',
    'if [ -z "$RESETPROP" ] && [ -x /data/adb/magisk/magisk ]; then',
    '  RESETPROP="/data/adb/magisk/magisk resetprop"',
    'elif [ -z "$RESETPROP" ] && [ -x /data/adb/ksu/bin/resetprop ]; then',
    '  RESETPROP="/data/adb/ksu/bin/resetprop"',
    'elif [ -z "$RESETPROP" ] && [ -x /data/adb/ap/bin/resetprop ]; then',
    '  RESETPROP="/data/adb/ap/bin/resetprop"',
    'fi',
    '',
    '[ -z "$RESETPROP" ] && exit 0',
    '',
    'set_prop() {',
    '  $RESETPROP -n "$1" "$2" >/dev/null 2>&1 || true',
    '}',
    '',
    ...propLines,
    '',
    'exit 0',
    '',
  ].join('\n');

  const serviceSh = [
    '#!/system/bin/sh',
    '# Wait for Android boot completion before updating Settings global device_name.',
    'until [ "$(getprop sys.boot_completed)" = "1" ]; do',
    '  sleep 2',
    'done',
    'sleep 2',
    '',
    `settings put global device_name ${shellSingleQuote(model)} >/dev/null 2>&1 || true`,
    '',
    'exit 0',
    '',
  ].join('\n');

  return {
    moduleId,
    fileName,
    moduleProp,
    postFsData,
    serviceSh,
  };
}

export function buildResetpropModuleZip(profile: DeviceProfile): {
  fileName: string;
  bytes: Uint8Array;
} {
  const scripts = buildResetpropScripts(profile);
  const bytes = zipSync(
    {
      'module.prop': strToU8(scripts.moduleProp),
      'post-fs-data.sh': [strToU8(scripts.postFsData), { os: 3, attrs: (0o100755 << 16) >>> 0 }],
      'service.sh': [strToU8(scripts.serviceSh), { os: 3, attrs: (0o100755 << 16) >>> 0 }],
    },
    { level: 6 }
  );
  return {
    fileName: scripts.fileName,
    bytes,
  };
}
