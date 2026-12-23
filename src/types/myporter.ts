export type PartitionName =
  | 'system'
  | 'product'
  | 'system_ext'
  | 'system_dlkm'
  | 'mi_ext'
  | 'vendor'
  | 'vendor_dlkm'
  | 'odm'
  | 'odm_dlkm';

export type TargetPartitionName = PartitionName;

export type PropZone = 'identity' | 'protected' | 'hardware' | 'only_base' | 'other';

export type BaseSourceType = 'preset' | 'zip-tree' | 'github-tree' | 'local-tree' | 'rom-base' | 'manual';

export type OutputMode = 'out' | 'target';

export type StepId = 'sources' | 'plan' | 'diff';

export interface LineageDependencyEntry {
  repository: string;
  targetPath: string;
  branch?: string;
}

export interface DeviceProfile {
  id: string;
  sourceType: BaseSourceType;
  sourceLabel: string;
  sourceUrl?: string;
  commonTreeRepo?: string;
  treeArchiveName?: string;
  treeBranch?: string;
  detectedTrees?: string[];
  settingsOverlays?: string[];
  rroOverlays?: string[];
  settingsStrings?: Record<string, string>;
  boardInfo?: string[];
  lineageDependencies?: LineageDependencyEntry[];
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
  maintainer?: string;
  extractedProps: Record<string, string>;
  notes: string[];
  updatedAt: string;
}

export type InitPatchMode = 'nop' | 'replace' | 'neutralize';

export type InitPatchCategory = 'arm64_nop' | 'model_brand' | 'other_identity' | 'value_replace';

export interface Arm64InsnEdit {
  offset: number;
  expectedHex: string;
  newHex: string;
  role: 'len' | 'head_lo' | 'head_hi' | 'tail_lo' | 'tail_hi';
}

export interface InitPatchEntry {
  id: string;
  oldValue: string;
  newValue: string;
  maxBytes: number;
  offsets: number[];
  occurrences: number;
  enabled: boolean;
  note?: string;
  category?: InitPatchCategory;
  refCount?: number;
  refRisk?: 'safe' | 'caution' | 'high';
  kind?: 'string' | 'arm64_nop' | 'arm64_sso';
  blOffset?: number;
  blTargetVa?: string;
  expectedHex?: string;
  argReg?: string;
  targetString?: string;
  safetyReason?: string;
  insnEdits?: Arm64InsnEdit[];
}

export interface InitScanResult {
  isElf: boolean;
  isArm64Elf: boolean;
  refAnalysis: 'arm64' | 'unavailable';
  fileName: string;
  fileSize: number;
  entries: InitPatchEntry[];
  keyEntries: InitPatchEntry[];
  nopEntries: InitPatchEntry[];
  embeddedWarnings: string[];
  error?: string;
}

export interface LibinitInfo {
  detected: boolean;
  binaryPath?: string;
  relativePath?: string;
  fileSize?: number;
  foundStrings: string[];
  hasOverrides: boolean;
  slots?: InitPatchEntry[];
}

export interface TargetProjectData {
  id: string;
  name: string;
  path: string;
  sourceType: 'preset' | 'files' | 'mio-kitchen';
  rawBuildProps: Partial<Record<TargetPartitionName, string>>;
  buildPropPaths: Partial<Record<TargetPartitionName, string>>;
  overlayApks?: string[];
  libinitInfo?: LibinitInfo;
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
  missingAuditPartitions: TargetPartitionName[];
  duplicateKeysCount: number;
  codenamesByPartition: Partial<Record<TargetPartitionName, string>>;
  modelsByPartition: Partial<Record<TargetPartitionName, string>>;
  residualCodenames: string[];
  residualModels: string[];
  overlayApks: string[];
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
      initPatches?: {
        relativePath?: string;
        replacements: Array<{
          oldValue: string;
          newValue: string;
          kind?: 'string' | 'arm64_nop' | 'arm64_sso';
          blOffset?: number;
          expectedHex?: string;
          insnEdits?: Arm64InsnEdit[];
        }>;
      };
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
