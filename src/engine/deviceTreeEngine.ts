import { DeviceProfile } from '../types/myporter';
import { parseBuildPropMap } from './propEngine';

export interface ParsedRepoRef {
  owner: string;
  repo: string;
  branch?: string;
  normalizedUrl: string;
}

/**
 * Accepts:
 * - https://github.com/LineageOS/android_device_xiaomi_tucana
 * - https://github.com/LineageOS/android_device_xiaomi_tucana/tree/lineage-22.2
 * - github.com/owner/repo
 */
export function parseGithubRepoUrl(rawUrl: string): ParsedRepoRef | null {
  const cleaned = rawUrl.trim().replace(/\.git$/, '');
  const match = cleaned.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/tree\/([A-Za-z0-9_./-]+))?\/?$/i
  );
  if (!match) return null;
  const owner = match[1];
  const repo = match[2];
  const branch = match[3];
  return {
    owner,
    repo,
    branch,
    normalizedUrl: `https://github.com/${owner}/${repo}${branch ? `/tree/${branch}` : ''}`,
  };
}

/**
 * Extracts real device identity & hardware properties from Android device tree files
 * (`lineage_*.mk`, `device.mk`, `BoardConfig.mk`, `system.prop`, `product.prop`, `vendor.prop`).
 * Also detects inherited `common` device trees (e.g. `device/xiaomi/sm6150-common`).
 */
export function extractDeviceTreeFromFiles(
  files: Record<string, string>,
  meta: {
    sourceUrl?: string;
    sourceLabel?: string;
    sourceType?: DeviceProfile['sourceType'];
    fallbackCodename?: string;
  } = {}
): DeviceProfile {
  const extractedProps: Record<string, string> = {};
  const notes: string[] = [];
  let codename = meta.fallbackCodename ?? '';
  let brand = '';
  let manufacturer = '';
  let model = '';
  let marketName = '';
  let buildDescription = '';
  let socPlatform = '';
  let lcdDensity = '';
  let netflixBspRev = '';
  let commonTreeRef: string | undefined;

  const entries = Object.entries(files);
  for (const [path, content] of entries) {
    const low = path.toLowerCase();

    if (low.endsWith('.prop')) {
      const map = parseBuildPropMap(content);
      for (const [k, v] of Object.entries(map)) {
        if (!v) continue;
        extractedProps[k] = v;
        if (k === 'ro.netflix.bsp_rev') netflixBspRev = v;
        if (k === 'ro.sf.lcd_density') lcdDensity = v;
        if (k === 'ro.product.marketname' && !marketName) marketName = v;
        if (k === 'ro.product.model' && !model) model = v;
        if (k === 'ro.product.device' && !codename) codename = v;
        if (k === 'ro.product.brand' && !brand) brand = v;
        if (k === 'ro.product.manufacturer' && !manufacturer) manufacturer = v;
        if (k === 'ro.board.platform' && !socPlatform) socPlatform = v;
      }
    }

    if (low.endsWith('.mk')) {
      const devMatch = content.match(/^\s*PRODUCT_DEVICE\s*:?=\s*([^\s#]+)/m);
      if (devMatch && !codename) codename = devMatch[1].trim();

      const brandMatch = content.match(/^\s*PRODUCT_BRAND\s*:?=\s*([^\s#]+)/m);
      if (brandMatch && !brand) brand = brandMatch[1].trim();

      const mfgMatch = content.match(/^\s*PRODUCT_MANUFACTURER\s*:?=\s*([^\s#]+)/m);
      if (mfgMatch && !manufacturer) manufacturer = mfgMatch[1].trim();

      const modelMatch = content.match(/^\s*PRODUCT_MODEL\s*:?=\s*(.+?)\s*(?:#.*)?$/m);
      if (modelMatch && !model) model = modelMatch[1].trim();

      const densityMatch = content.match(/TARGET_SCREEN_DENSITY\s*:?=\s*(\d+)/);
      if (densityMatch && !lcdDensity) lcdDensity = densityMatch[1];

      const platformMatch = content.match(/TARGET_BOARD_PLATFORM\s*:?=\s*([^\s#]+)/);
      if (platformMatch && !socPlatform) socPlatform = platformMatch[1].trim();

      const descMatch = content.match(
        /(?:BUILD_DESC|PRIVATE_BUILD_DESC)\s*:?=\s*"?([^"\n]+)"?/
      );
      if (descMatch && !buildDescription) buildDescription = descMatch[1].trim();

      const commonMatch = content.match(
        /device\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+-common)\//i
      );
      if (commonMatch && !commonTreeRef) {
        const vendorName = commonMatch[1];
        const commonName = commonMatch[2];
        commonTreeRef = `https://github.com/LineageOS/android_device_${vendorName}_${commonName}`;
        if (!socPlatform) {
          const socM = commonName.match(/(sm\d{4}|sdm\d{3}|msm\d{4}|mt\d{4}|exynos\d{4})/i);
          if (socM) socPlatform = `${commonName} (${socM[1]})`;
          else socPlatform = commonName;
        }
      }
    }
  }

  if (!codename && meta.sourceUrl) {
    const repoM = meta.sourceUrl.match(/android_device_[^_]+_([^/]+)/i);
    if (repoM) codename = repoM[1];
  }

  if (commonTreeRef) {
    notes.push(`Dépôt commun détecté : ${commonTreeRef.replace('https://github.com/', '')}`);
  }
  if (entries.length > 0) {
    notes.push(`${entries.length} fichier(s) de configuration analysé(s) (${Object.keys(extractedProps).length} propriété(s) extraites).`);
  }
  if (netflixBspRev) {
    notes.push(`Netflix BSP détecté : ${netflixBspRev}`);
  }

  const finalCodename = codename || 'appareil_base';
  const finalModel = model || marketName || finalCodename;

  return {
    id: `dt-${finalCodename}-${Date.now()}`,
    sourceType: meta.sourceType ?? 'github-tree',
    sourceLabel: meta.sourceLabel ?? (meta.sourceUrl ? 'Device Tree GitHub' : 'Device Tree local'),
    sourceUrl: meta.sourceUrl,
    commonTreeRepo: commonTreeRef,
    codename: finalCodename,
    brand: brand || 'Xiaomi',
    manufacturer: manufacturer || brand || 'Xiaomi',
    model: finalModel,
    marketName: marketName || finalModel,
    flavor: `${finalCodename}-user`,
    socPlatform: socPlatform || 'non précisé',
    buildDescription:
      buildDescription || `${finalCodename}-user 11 RKQ1.200826.002 release-keys`,
    netflixBspRev: netflixBspRev || undefined,
    lcdDensity: lcdDensity || undefined,
    extractedProps,
    notes,
    updatedAt: new Date().toISOString(),
  };
}

const RELEVANT_DT_FILE_REGEX =
  /(lineage_[^/]+\.mk|aosp_[^/]+\.mk|device\.mk|boardconfig(common)?\.mk|system\.prop|product\.prop|vendor\.prop|system_ext\.prop|odm\.prop)$/i;

async function fetchGithubRepoKeyFiles(
  owner: string,
  repo: string,
  preferredBranch?: string
): Promise<{ branch: string; files: Record<string, string> }> {
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}`;
  const repoResp = await fetch(apiUrl, { headers: { Accept: 'application/vnd.github+json' } });
  if (!repoResp.ok) {
    throw new Error(`Dépôt GitHub inaccessible (${repoResp.status}) : ${owner}/${repo}`);
  }
  const repoJson = (await repoResp.json()) as { default_branch?: string };
  const branch = preferredBranch || repoJson.default_branch || 'lineage-22.2';

  const treeUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}`;
  const treeResp = await fetch(treeUrl, { headers: { Accept: 'application/vnd.github+json' } });
  if (!treeResp.ok) {
    throw new Error(`Impossible de lire la branche ${branch} de ${owner}/${repo} (${treeResp.status})`);
  }
  const treeJson = (await treeResp.json()) as {
    tree?: Array<{ path: string; type: string; size?: number }>;
  };

  const candidates = (treeJson.tree ?? [])
    .filter((entry) => entry.type === 'blob' && RELEVANT_DT_FILE_REGEX.test(entry.path))
    .slice(0, 12);

  const files: Record<string, string> = {};
  await Promise.all(
    candidates.map(async (entry) => {
      if ((entry.size ?? 0) > 256 * 1024) return;
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${entry.path}`;
      const r = await fetch(rawUrl);
      if (r.ok) {
        files[`${repo}/${entry.path}`] = await r.text();
      }
    })
  );

  return { branch, files };
}

/**
 * Fetches a public GitHub Android Device Tree AND automatically follows its inherited
 * `*-common` tree (e.g. `android_device_xiaomi_tucana` -> `android_device_xiaomi_sm6150-common`).
 * Uses native Ubuntu Python helper when available to avoid any WebKit2GTK CORS restriction.
 */
export async function fetchGithubDeviceTree(rawUrl: string): Promise<DeviceProfile> {
  const parsed = parseGithubRepoUrl(rawUrl);
  if (!parsed) {
    throw new Error('URL GitHub invalide. Exemple : https://github.com/LineageOS/android_device_xiaomi_tucana');
  }

  // Prefer native Ubuntu Python helper when running in desktop app
  if (typeof window !== 'undefined' && window.myporterDesktop?.fetchDeviceTree) {
    const res = await window.myporterDesktop.fetchDeviceTree(parsed.normalizedUrl);
    const data = JSON.parse(res.stdout) as { files?: Record<string, string>; branch?: string; commonRepo?: string };
    return extractDeviceTreeFromFiles(data.files ?? {}, {
      sourceUrl: parsed.normalizedUrl,
      sourceLabel: `GitHub · ${parsed.owner}/${parsed.repo}${data.branch ? ` (${data.branch})` : ''}`,
      sourceType: 'github-tree',
    });
  }

  const primary = await fetchGithubRepoKeyFiles(parsed.owner, parsed.repo, parsed.branch);
  const combinedFiles: Record<string, string> = { ...primary.files };

  // Detect inherited *-common repo and fetch it automatically
  let commonRepoUrl: string | undefined;
  for (const content of Object.values(primary.files)) {
    const commonM = content.match(/device\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+-common)\//i);
    if (commonM) {
      const commonRepo = `android_device_${commonM[1]}_${commonM[2]}`;
      commonRepoUrl = `https://github.com/${parsed.owner}/${commonRepo}`;
      try {
        const common = await fetchGithubRepoKeyFiles(parsed.owner, commonRepo);
        Object.assign(combinedFiles, common.files);
      } catch {
        // Common tree fetch is best-effort
      }
      break;
    }
  }

  const profile = extractDeviceTreeFromFiles(combinedFiles, {
    sourceUrl: parsed.normalizedUrl,
    sourceLabel: `GitHub · ${parsed.owner}/${parsed.repo} (${primary.branch})`,
    sourceType: 'github-tree',
  });
  if (commonRepoUrl && !profile.commonTreeRepo) {
    profile.commonTreeRepo = commonRepoUrl;
  }
  return profile;
}
