import { ArtCacheItem, ArtConfig } from '../types/myporter';

export function buildArtExecutionSummary(
  items: ArtCacheItem[],
  config: ArtConfig
): {
  totalArtifacts: number;
  totalSizeMb: number;
  incompatibleCount: number;
  toCleanCount: number;
  toRecompileCount: number;
  toKeepCount: number;
  estimatedFreedMb: number;
  safetyNote: string;
} {
  let totalSizeMb = 0;
  let incompatibleCount = 0;
  let toCleanCount = 0;
  let toRecompileCount = 0;
  let toKeepCount = 0;
  let estimatedFreedMb = 0;

  for (const item of items) {
    totalSizeMb += item.sizeMb;
    if (!item.compatibleWithBase) incompatibleCount++;
    if (item.action === 'clean') {
      toCleanCount++;
      estimatedFreedMb += item.sizeMb;
    } else if (item.action === 'recompile') {
      toRecompileCount++;
    } else {
      toKeepCount++;
    }
  }

  const safetyNote =
    config.strategy === 'safe_clean'
      ? 'Mode recommandé : supprime les caches .odex/.vdex/.art incompatibles et conserve les profils de base (.prof/.dm) pour une régénération propre au premier démarrage sans risque de crash zygote.'
      : 'Mode dex2oat assisté : nécessite un binaire dex2oat cross-compilé ou un runtime QEMU arm64 compatible avec la version exacte de com.android.art de la cible.';

  return {
    totalArtifacts: items.length,
    totalSizeMb: Math.round(totalSizeMb * 10) / 10,
    incompatibleCount,
    toCleanCount,
    toRecompileCount,
    toKeepCount,
    estimatedFreedMb: Math.round(estimatedFreedMb * 10) / 10,
    safetyNote,
  };
}

export function applyArtStrategy(
  items: ArtCacheItem[],
  strategy: ArtConfig['strategy'],
  preserveBaseProfiles: boolean
): ArtCacheItem[] {
  return items.map((item) => {
    if (item.kind === 'prof' || item.kind === 'dm') {
      return {
        ...item,
        action: preserveBaseProfiles ? 'keep' : 'clean',
      };
    }
    if (strategy === 'safe_clean') {
      return {
        ...item,
        action: item.compatibleWithBase ? 'keep' : 'clean',
      };
    }
    return {
      ...item,
      action: item.compatibleWithBase ? 'keep' : 'recompile',
    };
  });
}
