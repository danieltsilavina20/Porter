export type ModuleId =
  | 'accueil'
  | 'all-in-one'
  | 'build-proper'
  | 'hal-blob'
  | 'atomic-signer'
  | 'art-regenerator';

export type PartitionName =
  | 'system'
  | 'system_ext'
  | 'product'
  | 'odm'
  | 'vendor'
  | 'boot'
  | 'mi_ext';

export interface PartitionInfo {
  name: PartitionName;
  fsType: 'erofs' | 'ext4' | 'boot';
  sizeMb: number;
  fileCount: number;
  hasFsConfig: boolean;
  hasFileContexts: boolean;
  preservedFromBase?: boolean;
  hasBuildProp: boolean;
  pageAlignment: '16KB' | '4KB' | 'mixed';
}

export interface RomProject {
  id: string;
  role: 'target' | 'base';
  name: string;
  path: string;
  sourceType: 'mio-kitchen' | 'imported-files' | 'demo';
  deviceCodename: string;
  romBrand: string;
  androidVersion: string;
  sdkLevel: number;
  vndkVersion: number;
  boardApiLevel: number;
  architecture: 'arm64-v8a';
  pageSize: '16KB' | '4KB' | 'mixed';
  dynamicPartitions: boolean;
  securityPatch: string;
  fingerprint: string;
  mioConfigSynced: boolean;
  mioConfigFiles: string[];
  partitions: PartitionInfo[];
  vbmetaImages: string[];
  rawBuildProps: Partial<Record<PartitionName, string>>;
  rawBuildPropFiles?: Record<string, string>;
  rawFsConfigs: Partial<Record<PartitionName, string>>;
  rawFileContexts: Partial<Record<PartitionName, string>>;
  rawVintfManifest?: string;
  rawVintfMatrix?: string;
  rawMacPermissions: Record<string, string>;
  buildPropPaths?: Partial<Record<PartitionName, string[]>>;
  totalPropKeys?: number;
  loadedApexTargets?: ApexTarget[];
  loadedArtItems?: ArtCacheItem[];
  elfSummary?: {
    checked: number;
    aligned16k: number;
    aligned4k: number;
    pageSize: '16KB' | '4KB' | 'mixed';
  };
  importedAt: string;
}

export type OutputMode = 'out' | 'target';

export interface ApplyOutputResult {
  outputMode: OutputMode;
  outputDir: string;
  backupDir?: string | null;
  writtenFiles: string[];
  writtenCount: number;
  appliedAt: string;
}

export type PropCategory =
  | 'protected'
  | 'hardware'
  | 'identity'
  | 'display'
  | 'media'
  | 'network'
  | 'runtime';

export type PropDecision = 'keep_target' | 'use_base' | 'custom';

export type PropDiffStatus = 'conflict' | 'only_base' | 'only_target' | 'identical';

export interface PropDiffItem {
  id: string;
  partition: PartitionName;
  key: string;
  targetValue: string | null;
  baseValue: string | null;
  category: PropCategory;
  status: PropDiffStatus;
  protected: boolean;
  riskReason?: string;
  recommendedDecision: PropDecision;
  decision: PropDecision;
  customValue?: string;
}

export interface BuildPropConfig {
  mode: 'auto' | 'manual';
  targetPartitions: PartitionName[];
  protectSystemApi: boolean;
  preserveTargetFingerprint: boolean;
  preferBaseDeviceIdentity: boolean;
  syncDisplayDensity: boolean;
  syncHardwareProps: boolean;
  appliedAt?: string;
  appliedCount: number;
}

export type HalIssueType =
  | 'missing_so'
  | 'elf_alignment_16k'
  | 'vintf_hidl'
  | 'vintf_aidl'
  | 'overlay_rro'
  | 'essential_app';

export type IssueSeverity = 'blocking' | 'warning' | 'info';

export type HalResolutionStatus = 'pending' | 'patched' | 'ignored';

export interface HalIssue {
  id: string;
  type: HalIssueType;
  severity: IssueSeverity;
  partition: PartitionName;
  component: string;
  detail: string;
  sourceRef: string;
  proposedAction: string;
  patchCommand?: string;
  status: HalResolutionStatus;
}

export interface HalConfig {
  scanElfDeps: boolean;
  check16kAlignment: boolean;
  checkVintf: boolean;
  checkOverlays: boolean;
  checkEssentialApps: boolean;
  autoResolveSafe: boolean;
  lastScannedAt?: string;
}

export type AospKeyRole =
  | 'platform'
  | 'shared'
  | 'media'
  | 'networkstack'
  | 'releasekey'
  | 'sdk_sandbox';

export interface KeyEntry {
  role: AospKeyRole;
  oldHexFingerprint: string;
  newHexFingerprint: string;
  subject: string;
  algorithm: 'RSA-4096' | 'RSA-2048';
  createdAt: string;
}

export interface KeystoreBundle {
  fileName: string;
  filePath: string;
  bundleName: string;
  portableNoPassword: boolean;
  autoLoadOnStart: boolean;
  unixMode: '0600';
  createdAt: string;
  keys: KeyEntry[];
}

export type TrustChainScope = 'trust_chain' | 'vendor_shared' | 'standalone';

export interface SigningCluster {
  id: string;
  certFingerprint: string;
  certDerHexPrefix?: string;
  mappedKeyRole: AospKeyRole;
  sharedUserId?: string;
  packages: string[];
  partitions: PartitionName[];
  touchesBaseVendor: boolean;
  inMacPermissions?: boolean;
  trustScope?: TrustChainScope;
  trustReason?: string;
  conflictWarning?: string;
  resolution: 'resign_with_cluster_key' | 'preserve_original' | 'sync_vendor_mac';
  zipalign16k: boolean;
  elf16kCompatible: boolean;
}

export interface SignerDiagnosticsSummary {
  scannedArchives: number;
  truncated?: boolean;
  keyGroupsFound: number;
  trustChainGroups: number;
  standaloneGroups: number;
  vendorCollisionCount: number;
  macSignaturesFound: number;
}

export interface HalDiagnosticsSummary {
  baseSoCount: number;
  targetSoCount: number;
  missingSoCount: number;
  baseOverlaysCount: number;
  vintfBaseCount: number;
  vintfTargetCount: number;
  missingVintfCount: number;
  elfCheckedBase: number;
  elfCheckedTarget: number;
}

export interface ApexTarget {
  id: string;
  name: string;
  partition: PartitionName;
  format: 'apex' | 'capex';
  payloadFs: 'erofs' | 'ext4';
  hasCustomAvbKey: boolean;
  action: 'resign_payload_and_envelope' | 'skip';
  status: 'ready' | 'signed' | 'skipped';
}

export interface VbmetaTarget {
  id: string;
  fileName: string;
  partition: string;
  chainedPartitions: string[];
  currentFlags: number;
  targetFlags: number;
  backupPlanned: boolean;
  status: 'pending' | 'patched';
}

export interface SignerConfig {
  keystoreLoaded: boolean;
  enableZipalign16k: boolean;
  enableV1V2V3: boolean;
  parallelWorkers: number;
  resignApexContainers: boolean;
  patchMacPermissions: boolean;
  patchAllVbmeta: boolean;
  blockOnVendorSharedUid: boolean;
  lastSignedAt?: string;
}

export interface ArtCacheItem {
  id: string;
  partition: PartitionName;
  artifactPath: string;
  kind: 'odex' | 'vdex' | 'art' | 'prof' | 'dm';
  sizeMb: number;
  isa: 'arm64' | 'arm';
  compatibleWithBase: boolean;
  action: 'recompile' | 'clean' | 'keep';
}

export interface ArtConfig {
  strategy: 'safe_clean' | 'dex2oat_assisted';
  preserveBaseProfiles: boolean;
  clearDalvikOnFirstBoot: boolean;
  verifyDex2oatBinary: boolean;
  hostDex2oatPath: string;
  targetIsa: 'arm64-v8a';
  lastRunAt?: string;
}

export type PipelineTaskId =
  | 'build_prop'
  | 'hal_blob'
  | 'sign'
  | 'atomic_sign'
  | 'art_generator';

export interface PipelineStepState {
  id: PipelineTaskId;
  label: string;
  description: string;
  enabled: boolean;
  status: 'idle' | 'running' | 'done' | 'error' | 'skipped';
  progress: number;
  configModule: ModuleId;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'ok' | 'warn' | 'error';
  module: string;
  message: string;
}

export interface BackupSnapshot {
  id: string;
  createdAt: string;
  label: string;
  filesProtected: string[];
  checksumCount: number;
  restorable: boolean;
}
