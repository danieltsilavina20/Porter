export type PartitionName = 'system' | 'product' | 'system_ext' | 'mi_ext' | 'vendor' | 'odm';

export type TargetPartitionName = 'system' | 'product' | 'system_ext' | 'mi_ext';

export type PropZone = 'identity' | 'protected' | 'hardware' | 'only_base' | 'other';

export type BaseSourceType = 'preset' | 'github-tree' | 'local-tree' | 'rom-base' | 'manual';

export type OutputMode = 'out' | 'target';

export type StepId = 'sources' | 'plan' | 'diff';

export interface DeviceProfile {
  id: string;
  sourceType: BaseSourceType;
  sourceLabel: string;
  sourceUrl?: string;
  commonTreeRepo?: string;
  codename: string;
  brand: string;
  manufacturer: string;
  model: string;
  marketName: string;
  modelCode?: string;
  flavor: string;
  socPlatform: string;
  socMarketing?: string;
  buildDescription: string;
  netflixBspRev?: string;
  lcdDensity?: string;
  screenSpec?: string;
  androidBaseVersion?: string;
  extractedProps: Record<string, string>;
  notes: string[];
  updatedAt: string;
}

export interface TargetProjectData {
  id: string;
  name: string;
  path: string;
  sourceType: 'preset' | 'files' | 'mio-kitchen';
  rawBuildProps: Partial<Record<TargetPartitionName, string>>;
  buildPropPaths: Partial<Record<TargetPartitionName, string>>;
  importedAt: string;
}

export interface BaseRomData {
  id: string;
  name: string;
  path: string;
  sourceType: 'files' | 'mio-kitchen';
  rawBuildProps: Partial<Record<PartitionName, string>>;
  buildPropPaths: Partial<Record<PartitionName, string>>;
  importedAt: string;
}

export interface PropTargetHit {
  id: string;
  partition: TargetPartitionName;
  lineNumber: number;
  key: string;
  currentValue: string;
  proposedValue: string;
  valueSource: 'base-rom' | 'device-tree' | 'profile' | 'derived' | 'none';
  zone: PropZone;
  enabled: boolean;
  locked: boolean;
  label: string;
  reason: string;
  riskLevel: 'safe' | 'caution' | 'critical';
  customValue?: string;
}

export interface TargetRadarSummary {
  totalLines: number;
  totalKeyEntries: number;
  detectedCodename: string | null;
  detectedModel: string | null;
  detectedRomName: string | null;
  detectedRomVersion: string | null;
  detectedAndroidVersion: string | null;
  detectedSdk: string | null;
  detectedFingerprint: string | null;
  isSpoofedFingerprint: boolean;
  detectedCommonHeader: string | null;
  detectedSocHint: string | null;
  identityHitsCount: number;
  setupWizardKeysCount: number;
  hardwareCautionCount: number;
  partitionsPresent: TargetPartitionName[];
  duplicateKeysCount: number;
}

export interface LineDiffRow {
  lineNumber: number;
  type: 'unchanged' | 'modified' | 'added';
  key?: string;
  oldLine: string;
  newLine: string;
  zone?: PropZone;
}

export interface TrialRecord {
  id: string;
  label: string;
  createdAt: string;
  outputMode: OutputMode;
  outputDir: string;
  backupDir?: string | null;
  changedCount: number;
  changedKeys: string[];
  partitions: TargetPartitionName[];
  baseLabel: string;
}

export interface DesktopBridgeResult {
  stdout: string;
  stderr: string;
}

export interface DesktopBridge {
  isDesktop: boolean;
  platform: string;
  pickDirectory: (title?: string) => Promise<string | null>;
  runEngine: (action: string, projectPath: string, extraArgs?: string[]) => Promise<DesktopBridgeResult>;
  runPrivileged: (action: string, projectPath: string, extraArgs?: string[]) => Promise<DesktopBridgeResult>;
  applyBuildProp: (
    projectPath: string,
    payload: {
      replacements: Partial<Record<TargetPartitionName, Record<string, string>>>;
      additions: Partial<Record<TargetPartitionName, Record<string, string>>>;
      files: Partial<Record<TargetPartitionName, string>>;
      report: string;
    },
    mode: OutputMode,
    outDir?: string
  ) => Promise<DesktopBridgeResult>;
  fetchDeviceTree?: (repoUrl: string) => Promise<DesktopBridgeResult>;
  restoreBuildPropBackup?: (projectPath: string, backupDir: string) => Promise<DesktopBridgeResult>;
  openPath: (targetPath: string) => Promise<boolean>;
}

declare global {
  interface Window {
    myporterDesktop?: DesktopBridge;
  }
}
