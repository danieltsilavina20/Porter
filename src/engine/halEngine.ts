import { HalIssue, PartitionName } from '../types/myporter';

export interface VintfHalEntry {
  format: 'hidl' | 'aidl';
  name: string;
  version: string;
  instance: string;
}

export function parseVintfXml(xml: string): VintfHalEntry[] {
  const entries: VintfHalEntry[] = [];
  if (!xml) return entries;

  const halBlockRegex = /<hal\s+format="(hidl|aidl)"[^>]*>([\s\S]*?)<\/hal>/gi;
  let blockMatch: RegExpExecArray | null;

  while ((blockMatch = halBlockRegex.exec(xml)) !== null) {
    const format = blockMatch[1].toLowerCase() as 'hidl' | 'aidl';
    const body = blockMatch[2];
    const nameMatch = body.match(/<name>([^<]+)<\/name>/i);
    if (!nameMatch) continue;
    const name = nameMatch[1].trim();
    const versionMatch = body.match(/<version>([^<]+)<\/version>/i);
    const fqInstanceMatch = body.match(/<fqname>([^<]+)<\/fqname>/i);
    const instanceMatch = body.match(/<instance>([^<]+)<\/instance>/i);

    let version = versionMatch ? versionMatch[1].trim() : format === 'aidl' ? '1' : '1.0';
    let instance = instanceMatch ? instanceMatch[1].trim() : 'default';

    if (fqInstanceMatch) {
      const fq = fqInstanceMatch[1].trim();
      const atIdx = fq.indexOf('@');
      const slashIdx = fq.indexOf('/');
      if (atIdx >= 0 && slashIdx > atIdx) {
        version = fq.slice(atIdx + 1, fq.indexOf('::') > -1 ? fq.indexOf('::') : slashIdx);
        instance = fq.slice(slashIdx + 1);
      }
    }

    entries.push({ format, name, version, instance });
  }

  return entries;
}

export function compareVintfManifestAndMatrix(
  baseVendorManifestXml: string,
  targetFrameworkMatrixXml: string
): HalIssue[] {
  const vendorHals = parseVintfXml(baseVendorManifestXml);
  const frameworkRequired = parseVintfXml(targetFrameworkMatrixXml);
  const issues: HalIssue[] = [];

  for (const req of frameworkRequired) {
    const match = vendorHals.find((v) => v.name === req.name && v.format === req.format);
    if (!match) {
      const otherFormatMatch = vendorHals.find((v) => v.name === req.name);
      if (otherFormatMatch) {
        issues.push({
          id: `vintf-fmt-${req.name}`,
          type: req.format === 'aidl' ? 'vintf_aidl' : 'vintf_hidl',
          severity: 'blocking',
          partition: 'system_ext',
          component: `${req.name} (${req.format.toUpperCase()})`,
          detail: `La cible attend ${req.format.toUpperCase()} v${req.version}, mais le vendor de base fournit ${otherFormatMatch.format.toUpperCase()} v${otherFormatMatch.version}.`,
          sourceRef: 'framework_compatibility_matrix.xml',
          proposedAction: `Ajouter le service pont/shim ${otherFormatMatch.format.toUpperCase()}→${req.format.toUpperCase()} dans system_ext et adapter le manifeste VINTF.`,
          patchCommand: `myporter-hal patch-vintf --hal "${req.name}" --bridge ${otherFormatMatch.format}-to-${req.format}`,
          status: 'pending',
        });
      } else {
        issues.push({
          id: `vintf-miss-${req.name}`,
          type: req.format === 'aidl' ? 'vintf_aidl' : 'vintf_hidl',
          severity: 'warning',
          partition: 'product',
          component: `${req.name} (${req.format.toUpperCase()} v${req.version})`,
          detail: `Déclaré dans la matrice framework cible mais absent du manifeste vendor de base.`,
          sourceRef: 'framework_compatibility_matrix.xml',
          proposedAction: `Marquer l’entrée optional="true" dans compatibility_matrix cible ou injecter le wrapper HAL requis.`,
          patchCommand: `myporter-hal set-optional --hal "${req.name}" --matrix product/etc/vintf`,
          status: 'pending',
        });
      }
      continue;
    }

    const reqMajor = parseFloat(req.version);
    const vendorMajor = parseFloat(match.version);
    if (!Number.isNaN(reqMajor) && !Number.isNaN(vendorMajor) && vendorMajor < reqMajor) {
      issues.push({
        id: `vintf-ver-${req.name}`,
        type: req.format === 'aidl' ? 'vintf_aidl' : 'vintf_hidl',
        severity: 'warning',
        partition: 'system_ext',
        component: `${req.name} v${match.version} < v${req.version}`,
        detail: `Le vendor de base expose v${match.version} alors que la cible déclare une compatibilité idéale en v${req.version}.`,
        sourceRef: 'vendor/etc/vintf/manifest.xml',
        proposedAction: `Élargir la plage <version>${vendorMajor}-${reqMajor}</version> dans la matrice cible et vérifier les symboles IPC.`,
        patchCommand: `myporter-hal widen-version --hal "${req.name}" --min ${vendorMajor} --max ${reqMajor}`,
        status: 'pending',
      });
    }
  }

  return issues;
}

export function buildHalSummary(issues: HalIssue[]): {
  total: number;
  blocking: number;
  warning: number;
  info: number;
  patched: number;
  remainingBlocking: number;
  byPartition: Partial<Record<PartitionName, number>>;
} {
  const byPartition: Partial<Record<PartitionName, number>> = {};
  let blocking = 0;
  let warning = 0;
  let info = 0;
  let patched = 0;
  let remainingBlocking = 0;

  for (const issue of issues) {
    if (issue.severity === 'blocking') blocking++;
    else if (issue.severity === 'warning') warning++;
    else info++;

    if (issue.status === 'patched') patched++;
    else if (issue.severity === 'blocking') remainingBlocking++;

    byPartition[issue.partition] = (byPartition[issue.partition] ?? 0) + 1;
  }

  return {
    total: issues.length,
    blocking,
    warning,
    info,
    patched,
    remainingBlocking,
    byPartition,
  };
}
