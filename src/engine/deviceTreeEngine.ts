import { strFromU8, unzipSync } from 'fflate';
import { DeviceProfile, LineageDependencyEntry } from '../types/myporter';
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

function parseXmlStrings(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  const regex = /<string\s+[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(xml)) !== null) {
    const key = m[1].trim();
    const val = m[2]
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    if (key && val) out[key] = val;
  }
  return out;
}

function parseLineageDependencies(jsonText: string): LineageDependencyEntry[] {
  try {
    const parsed = JSON.parse(jsonText);
    if (!Array.isArray(parsed)) return [];
    const out: LineageDependencyEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const repository = typeof obj.repository === 'string' ? obj.repository.trim() : '';
      const targetPath = typeof obj.target_path === 'string' ? obj.target_path.trim() : '';
      const branch = typeof obj.branch === 'string' ? obj.branch.trim() : undefined;
      if (repository) {
        out.push({ repository, targetPath, branch });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Extracts real device identity, hardware properties, lineage.dependencies, board-info,
 * Settings overlays (e.g. lunaris_strings.xml), and RRO overlay folders from Android device
 * tree files (whether from a ZIP archive, multi-tree ZIP, local files, or GitHub).
 */
export function extractDeviceTreeFromFiles(
  files: Record<string, string>,
  meta: {
    sourceUrl?: string;
    sourceLabel?: string;
    sourceType?: DeviceProfile['sourceType'];
    fallbackCodename?: string;
    treeArchiveName?: string;
  } = {}
): DeviceProfile {
  const extractedProps: Record<string, string> = {};
  const notes: string[] = [];
  const settingsOverlays: string[] = [];
  const rroSet = new Set<string>();
  const detectedTreeSet = new Set<string>();
  const settingsStrings: Record<string, string> = {};
  const boardInfo: string[] = [];
  let lineageDependencies: LineageDependencyEntry[] = [];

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

  const entries = Object.entries(files).sort(([a], [b]) => {
    // Prefer device-specific tree files over *-common files when reading identity
    const aCommon = /common/i.test(a) ? 1 : 0;
    const bCommon = /common/i.test(b) ? 1 : 0;
    if (aCommon !== bCommon) return aCommon - bCommon;
    return a.localeCompare(b);
  });

  for (const [rawPath, content] of entries) {
    const path = rawPath.replace(/\\/g, '/');
    const low = path.toLowerCase();

    // Detect root tree folder names inside multi-tree archives
    const segments = path.split('/').filter(Boolean);
    if (segments.length >= 2 && /android_device_|_common|-common|device_/i.test(segments[0])) {
      detectedTreeSet.add(segments[0]);
    } else if (segments.length >= 3 && /common/i.test(segments[1])) {
      detectedTreeSet.add(segments[1]);
    }

    // Track RRO overlay package folders
    const rroMatch = path.match(/rro_overlays\/([^/]+)\//i);
    if (rroMatch) {
      rroSet.add(rroMatch[1]);
    }

    // Track Settings overlays (crucial for About Phone strings like lunaris_strings.xml)
    if (
      low.includes('/settings/') &&
      low.endsWith('.xml') &&
      (low.includes('overlay') || low.includes('strings'))
    ) {
      const shortRel = path.replace(/^[^/]+\//, '');
      if (!settingsOverlays.includes(shortRel)) {
        settingsOverlays.push(shortRel);
      }
      if (low.includes('strings') || low.includes('config.xml')) {
        const parsedStrings = parseXmlStrings(content);
        for (const [k, v] of Object.entries(parsedStrings)) {
          if (!settingsStrings[k]) settingsStrings[k] = v;
        }
      }
    }

    // lineage.dependencies
    if (low.endsWith('lineage.dependencies')) {
      const deps = parseLineageDependencies(content);
      if (deps.length > 0) {
        lineageDependencies = deps;
        for (const dep of deps) {
          if (/common/i.test(dep.repository) && !commonTreeRef) {
            commonTreeRef = dep.repository;
            const socM = dep.repository.match(/(sm\d{4}|sdm\d{3}|msm\d{4}|mt\d{4}|exynos\d{4})/i);
            if (socM && !socPlatform) socPlatform = socM[1].toLowerCase();
          }
        }
      }
    }

    // board-info.txt
    if (low.endsWith('board-info.txt')) {
      for (const line of content.split(/\r?\n/)) {
        const t = line.trim();
        if (t && !t.startsWith('#')) boardInfo.push(t);
      }
    }

    // *.prop files (system.prop, product.prop, vendor.prop, odm.prop, etc.)
    if (low.endsWith('.prop')) {
      const map = parseBuildPropMap(content);
      for (const [k, v] of Object.entries(map)) {
        if (!v) continue;
        if (!extractedProps[k] || !/common/i.test(path)) {
          extractedProps[k] = v;
        }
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

    // *.mk files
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
        commonTreeRef = `android_device_${vendorName}_${commonName}`;
        if (!socPlatform) {
          const socM = commonName.match(/(sm\d{4}|sdm\d{3}|msm\d{4}|mt\d{4}|exynos\d{4})/i);
          if (socM) socPlatform = `${commonName} (${socM[1]})`;
          else socPlatform = commonName;
        }
      }
    }
  }

  // Fallback codename from archive or URL
  if (!codename && meta.treeArchiveName) {
    const zipM = meta.treeArchiveName.match(/android_device_[^_]+_([A-Za-z0-9_.-]+?)(?:-\d[\d.]*)?\.zip$/i);
    if (zipM) codename = zipM[1];
  }
  if (!codename && meta.sourceUrl) {
    const repoM = meta.sourceUrl.match(/android_device_[^_]+_([^/]+)/i);
    if (repoM) codename = repoM[1];
  }

  // Extract branch hint from folder name like android_device_xiaomi_tucana-16.2
  let treeBranch: string | undefined;
  const branchSrc = meta.treeArchiveName || Array.from(detectedTreeSet)[0] || '';
  const brM = branchSrc.match(/-(\d+\.\d+(?:\.\d+)?)(?:\.zip)?$/i);
  if (brM) treeBranch = brM[1];

  const detectedTrees = Array.from(detectedTreeSet);
  const rroOverlays = Array.from(rroSet);

  if (detectedTrees.length > 0) {
    notes.push(`Arbre(s) détecté(s) : ${detectedTrees.join(', ')}`);
  }
  if (commonTreeRef) {
    const hasCommonInside = detectedTrees.some((t) => /common/i.test(t));
    notes.push(
      hasCommonInside
        ? `Arbre commun inclus dans le ZIP : ${commonTreeRef}`
        : `Dépendance commune détectée : ${commonTreeRef} (non incluse dans ce ZIP — ajoutez-la au ZIP si besoin de ses .prop).`
    );
  }
  if (settingsOverlays.length > 0) {
    notes.push(
      `Overlay(s) Settings détecté(s) : ${settingsOverlays.map((p) => p.split('/').pop()).join(', ')} (peut contrôler « À propos du téléphone »).`
    );
  }
  if (rroOverlays.length > 0) {
    notes.push(`RRO Overlay(s) : ${rroOverlays.join(', ')}`);
  }
  if (entries.length > 0) {
    notes.push(
      `${entries.length} fichier(s) de configuration analysé(s) (${Object.keys(extractedProps).length} propriété(s) extraites).`
    );
  }
  if (netflixBspRev) {
    notes.push(`Netflix BSP détecté : ${netflixBspRev}`);
  }

  const finalCodename = codename || 'appareil_base';
  const finalModel = model || marketName || finalCodename;

  return {
    id: `dt-${finalCodename}-${Date.now()}`,
    sourceType: meta.sourceType ?? (meta.treeArchiveName ? 'zip-tree' : 'github-tree'),
    sourceLabel:
      meta.sourceLabel ??
      (meta.treeArchiveName
        ? `ZIP Device Tree · ${meta.treeArchiveName}`
        : meta.sourceUrl
          ? 'Device Tree GitHub'
          : 'Device Tree local'),
    sourceUrl: meta.sourceUrl,
    commonTreeRepo: commonTreeRef,
    treeArchiveName: meta.treeArchiveName,
    treeBranch,
    detectedTrees: detectedTrees.length > 0 ? detectedTrees : undefined,
    settingsOverlays: settingsOverlays.length > 0 ? settingsOverlays : undefined,
    rroOverlays: rroOverlays.length > 0 ? rroOverlays : undefined,
    settingsStrings: Object.keys(settingsStrings).length > 0 ? settingsStrings : undefined,
    boardInfo: boardInfo.length > 0 ? boardInfo : undefined,
    lineageDependencies: lineageDependencies.length > 0 ? lineageDependencies : undefined,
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

const ZIP_RELEVANT_ENTRY_REGEX =
  /(\.mk$|\.prop$|lineage\.dependencies$|board-info\.txt$|settings\/.*\/values\/.*\.xml$|rro_overlays\/[^/]+\/androidmanifest\.xml$)/i;

const MAX_ZIP_TEXT_FILES = 160;
const MAX_SINGLE_ENTRY_BYTES = 512 * 1024;
const MAX_TOTAL_TEXT_BYTES = 16 * 1024 * 1024;

/**
 * Extracts and parses a single or multi-tree Device Tree ZIP archive 100% offline.
 * Works identically in browser and Ubuntu GTK3/WebKit2GTK without CORS or network.
 */
export function extractDeviceTreeFromZipBytes(
  zipBytes: Uint8Array,
  archiveName = 'device_tree.zip'
): DeviceProfile {
  if (zipBytes.byteLength === 0) {
    throw new Error('Archive ZIP vide.');
  }

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zipBytes, {
      filter: (file) => {
        const name = file.name.replace(/\\/g, '/');
        if (name.endsWith('/')) return false;
        if (name.includes('__MACOSX/') || name.includes('/.git/')) return false;
        if (file.originalSize > MAX_SINGLE_ENTRY_BYTES) return false;
        return ZIP_RELEVANT_ENTRY_REGEX.test(name);
      },
    });
  } catch (err) {
    throw new Error(
      `Archive ZIP invalide ou corrompue (${err instanceof Error ? err.message : 'erreur de lecture'}).`
    );
  }

  const textFiles: Record<string, string> = {};
  let totalBytes = 0;
  let count = 0;

  for (const [name, data] of Object.entries(entries)) {
    if (count >= MAX_ZIP_TEXT_FILES) break;
    totalBytes += data.byteLength;
    if (totalBytes > MAX_TOTAL_TEXT_BYTES) break;
    textFiles[name] = strFromU8(data, false);
    count += 1;
  }

  if (count === 0) {
    throw new Error(
      'Aucun fichier Device Tree exploitable (.mk, .prop, lineage.dependencies, Settings XML) trouvé dans ce ZIP.'
    );
  }

  return extractDeviceTreeFromFiles(textFiles, {
    sourceType: 'zip-tree',
    sourceLabel: `ZIP · ${archiveName}`,
    treeArchiveName: archiveName,
  });
}

export async function extractDeviceTreeFromZipFile(file: File): Promise<DeviceProfile> {
  const buf = await file.arrayBuffer();
  return extractDeviceTreeFromZipBytes(new Uint8Array(buf), file.name);
}

const RELEVANT_DT_FILE_REGEX =
  /(lineage_[^/]+\.mk|aosp_[^/]+\.mk|device\.mk|boardconfig(common)?\.mk|system\.prop|product\.prop|vendor\.prop|system_ext\.prop|odm\.prop|lineage\.dependencies|board-info\.txt)$/i;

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
    .slice(0, 14);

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
 * Optional GitHub fallback fetcher (auto-follows inherited *-common repo).
 */
export async function fetchGithubDeviceTree(rawUrl: string): Promise<DeviceProfile> {
  const parsed = parseGithubRepoUrl(rawUrl);
  if (!parsed) {
    throw new Error('URL GitHub invalide. Exemple : https://github.com/LineageOS/android_device_xiaomi_tucana');
  }

  if (typeof window !== 'undefined' && window.myporterDesktop?.fetchDeviceTree) {
    const res = await window.myporterDesktop.fetchDeviceTree(parsed.normalizedUrl);
    const data = JSON.parse(res.stdout) as { files?: Record<string, string>; branch?: string };
    return extractDeviceTreeFromFiles(data.files ?? {}, {
      sourceUrl: parsed.normalizedUrl,
      sourceLabel: `GitHub · ${parsed.owner}/${parsed.repo}${data.branch ? ` (${data.branch})` : ''}`,
      sourceType: 'github-tree',
    });
  }

  const primary = await fetchGithubRepoKeyFiles(parsed.owner, parsed.repo, parsed.branch);
  const combinedFiles: Record<string, string> = { ...primary.files };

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
