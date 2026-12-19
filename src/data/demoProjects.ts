import {
  ApexTarget,
  ArtCacheItem,
  HalIssue,
  RomProject,
  SigningCluster,
  VbmetaTarget,
} from '../types/myporter';

export const DEMO_TARGET_PROJECT: RomProject = {
  id: 'target-hyperos-a16',
  role: 'target',
  name: 'HyperOS_OS3_vermeer_target',
  path: '/home/ubuntu/MIO-Kitchen/HyperOS_OS3_vermeer_target',
  sourceType: 'demo',
  deviceCodename: 'vermeer',
  romBrand: 'HyperOS (Cible)',
  androidVersion: '16',
  sdkLevel: 36,
  vndkVersion: 35,
  boardApiLevel: 35,
  architecture: 'arm64-v8a',
  pageSize: '16KB',
  dynamicPartitions: true,
  securityPatch: '2026-10-01',
  fingerprint: 'Xiaomi/vermeer_global/vermeer:16/BP2A.261005.001/OS3.0.4:user/release-keys',
  mioConfigSynced: true,
  mioConfigFiles: [
    'config/system_fs_config',
    'config/system_file_contexts',
    'config/system_ext_fs_config',
    'config/system_ext_file_contexts',
    'config/product_fs_config',
    'config/product_file_contexts',
    'config/mi_ext_fs_config',
    'config/mi_ext_file_contexts',
  ],
  partitions: [
    {
      name: 'system',
      fsType: 'erofs',
      sizeMb: 2140,
      fileCount: 8420,
      hasFsConfig: true,
      hasFileContexts: true,
      hasBuildProp: true,
      pageAlignment: '16KB',
    },
    {
      name: 'system_ext',
      fsType: 'erofs',
      sizeMb: 980,
      fileCount: 3112,
      hasFsConfig: true,
      hasFileContexts: true,
      hasBuildProp: true,
      pageAlignment: '16KB',
    },
    {
      name: 'product',
      fsType: 'erofs',
      sizeMb: 2680,
      fileCount: 6510,
      hasFsConfig: true,
      hasFileContexts: true,
      hasBuildProp: true,
      pageAlignment: '16KB',
    },
    {
      name: 'mi_ext',
      fsType: 'erofs',
      sizeMb: 420,
      fileCount: 940,
      hasFsConfig: true,
      hasFileContexts: true,
      hasBuildProp: true,
      pageAlignment: '16KB',
    },
  ],
  vbmetaImages: ['vbmeta.img', 'vbmeta_system.img', 'vbmeta_vendor.img'],
  rawBuildProps: {
    system: [
      'ro.system.build.version.sdk=36',
      'ro.system.build.version.release=16',
      'ro.treble.enabled=true',
      'ro.apex.updatable=true',
      'ro.boot.dynamic_partitions=true',
      'ro.product.cpu.abilist=arm64-v8a',
      'ro.system.build.fingerprint=Xiaomi/vermeer_global/vermeer:16/BP2A.261005.001/OS3.0.4:user/release-keys',
      'ro.product.model=POCO F6 Pro',
      'ro.product.device=vermeer',
      'ro.sf.lcd_density=560',
      'ro.hardware.egl=adreno',
      'ro.soc.model=SM8550-AB',
      'persist.sys.miui_optimization=true',
      'debug.sf.enable_hwc_vds=1',
      'ro.vendor.audio.feature.spatial=false',
    ].join('\n'),
    system_ext: [
      'ro.system_ext.build.version.sdk=36',
      'ro.system_ext.build.version.release=16',
      'ro.vndk.version=35',
      'persist.vendor.ims.disableADBLogs=1',
      'ro.telephony.default_network=26,26',
    ].join('\n'),
    product: [
      'ro.product.build.version.sdk=36',
      'ro.product.build.version.release=16',
      'ro.product.first_api_level=34',
      'ro.board.api_level=35',
      'ro.vendor.api_level=35',
      'ro.product.manufacturer=Xiaomi',
      'ro.surface_flinger.use_color_management=true',
      'persist.vendor.camera.expose.aux=1',
      'ro.media.recorder-max-base-layer-fps=120',
    ].join('\n'),
    mi_ext: [
      'ro.miui.ui.version.name=OS3',
      'ro.miui.notch=1',
      'persist.sys.sf.color_saturation=1.08',
    ].join('\n'),
  },
  rawFsConfigs: {
    system: [
      'system/ 0 0 0755',
      'system/bin/app_process64 0 2000 0755',
      'system/etc/selinux/plat_mac_permissions.xml 0 0 0644',
      'system/build.prop 0 0 0600',
    ].join('\n'),
  },
  rawFileContexts: {
    system: [
      '/system/bin/app_process64 u:object_r:zygote_exec:s0',
      '/system/etc/selinux/plat_mac_permissions\\.xml u:object_r:system_file:s0',
      '/system/build\\.prop u:object_r:system_file:s0',
    ].join('\n'),
  },
  rawVintfMatrix: `<compatibility-matrix version="7.0" type="framework">
  <hal format="aidl" optional="false">
    <name>android.hardware.power</name>
    <version>5</version>
    <fqname>IPower/default</fqname>
  </hal>
  <hal format="aidl" optional="false">
    <name>android.hardware.vibrator</name>
    <version>2</version>
    <fqname>IVibrator/default</fqname>
  </hal>
  <hal format="aidl" optional="false">
    <name>android.hardware.camera.provider</name>
    <version>3</version>
    <fqname>ICameraProvider/internal/0</fqname>
  </hal>
  <hal format="aidl" optional="false">
    <name>android.hardware.biometrics.fingerprint</name>
    <version>4</version>
    <fqname>IFingerprint/default</fqname>
  </hal>
</compatibility-matrix>`,
  rawMacPermissions: {
    'system/etc/selinux/plat_mac_permissions.xml': `<?xml version="1.0" encoding="utf-8"?>
<policy>
  <signer signature="308204a830820390a003020102020900b3998086d056cffa">
    <seinfo value="platform" />
  </signer>
  <signer signature="308204a830820390a003020102020900f2a73396bd38767a">
    <seinfo value="shared" />
  </signer>
  <signer signature="308204a830820390a003020102020900c8a2e9bccf597c2f">
    <seinfo value="media" />
  </signer>
</policy>`,
    'system_ext/etc/selinux/system_ext_mac_permissions.xml': `<?xml version="1.0" encoding="utf-8"?>
<policy>
  <signer signature="308204a830820390a003020102020900e4f91b82aa045d19">
    <seinfo value="networkstack" />
  </signer>
  <signer signature="308204a830820390a00302010202090077c10e3b94fd210a">
    <seinfo value="sdk_sandbox" />
  </signer>
</policy>`,
    'product/etc/selinux/product_mac_permissions.xml': `<?xml version="1.0" encoding="utf-8"?>
<policy>
  <signer signature="308204a830820390a003020102020900a123456789abcdef">
    <seinfo value="releasekey" />
  </signer>
</policy>`,
    'vendor/etc/selinux/vendor_mac_permissions.xml': `<?xml version="1.0" encoding="utf-8"?>
<policy>
  <signer signature="308204a830820390a003020102020900b3998086d056cffa">
    <seinfo value="platform" />
  </signer>
</policy>`,
  },
  importedAt: new Date().toISOString(),
};

export const DEMO_BASE_PROJECT: RomProject = {
  id: 'base-stock-a15',
  role: 'base',
  name: 'Stock_fuxi_A15_BASE',
  path: '/home/ubuntu/MIO-Kitchen/Stock_fuxi_A15_BASE',
  sourceType: 'demo',
  deviceCodename: 'fuxi',
  romBrand: 'Stock Base (Vendor & Boot)',
  androidVersion: '15',
  sdkLevel: 35,
  vndkVersion: 34,
  boardApiLevel: 34,
  architecture: 'arm64-v8a',
  pageSize: '4KB',
  dynamicPartitions: true,
  securityPatch: '2026-08-05',
  fingerprint: 'Xiaomi/fuxi_global/fuxi:15/AP3A.260805.002/OS2.0.109:user/release-keys',
  mioConfigSynced: true,
  mioConfigFiles: [
    'config/vendor_fs_config',
    'config/vendor_file_contexts',
    'config/odm_fs_config',
    'config/odm_file_contexts',
    'config/system_fs_config',
    'config/system_file_contexts',
  ],
  partitions: [
    {
      name: 'vendor',
      fsType: 'erofs',
      sizeMb: 1520,
      fileCount: 4120,
      hasFsConfig: true,
      hasFileContexts: true,
      preservedFromBase: true,
      hasBuildProp: true,
      pageAlignment: '4KB',
    },
    {
      name: 'odm',
      fsType: 'erofs',
      sizeMb: 640,
      fileCount: 1208,
      hasFsConfig: true,
      hasFileContexts: true,
      preservedFromBase: true,
      hasBuildProp: true,
      pageAlignment: '4KB',
    },
    {
      name: 'boot',
      fsType: 'boot',
      sizeMb: 192,
      fileCount: 4,
      hasFsConfig: false,
      hasFileContexts: false,
      preservedFromBase: true,
      hasBuildProp: false,
      pageAlignment: '4KB',
    },
    {
      name: 'system',
      fsType: 'erofs',
      sizeMb: 1980,
      fileCount: 7910,
      hasFsConfig: true,
      hasFileContexts: true,
      hasBuildProp: true,
      pageAlignment: '4KB',
    },
  ],
  vbmetaImages: ['vbmeta.img', 'vbmeta_system.img', 'vbmeta_vendor.img'],
  rawBuildProps: {
    system: [
      'ro.system.build.version.sdk=35',
      'ro.system.build.version.release=15',
      'ro.treble.enabled=true',
      'ro.apex.updatable=true',
      'ro.boot.dynamic_partitions=true',
      'ro.product.cpu.abilist=arm64-v8a',
      'ro.system.build.fingerprint=Xiaomi/fuxi_global/fuxi:15/AP3A.260805.002/OS2.0.109:user/release-keys',
      'ro.product.model=Xiaomi 13',
      'ro.product.device=fuxi',
      'ro.sf.lcd_density=440',
      'ro.hardware.egl=adreno',
      'ro.soc.model=SM8550',
      'ro.vendor.audio.feature.spatial=true',
      'persist.vendor.audio.hifi.int_codec=true',
    ].join('\n'),
    system_ext: [
      'ro.system_ext.build.version.sdk=35',
      'ro.system_ext.build.version.release=15',
      'ro.vndk.version=34',
      'ro.telephony.default_network=33,33',
      'persist.vendor.radio.multisim.config=dsds',
    ].join('\n'),
    product: [
      'ro.product.build.version.sdk=35',
      'ro.product.build.version.release=15',
      'ro.product.first_api_level=33',
      'ro.board.api_level=34',
      'ro.vendor.api_level=34',
      'ro.product.manufacturer=Xiaomi',
      'persist.vendor.camera.expose.aux=1',
      'ro.media.recorder-max-base-layer-fps=60',
      'persist.vendor.camera.physical.num=4',
    ].join('\n'),
    mi_ext: [
      'ro.miui.notch=1',
      'persist.sys.sf.color_saturation=1.02',
    ].join('\n'),
  },
  rawFsConfigs: {
    vendor: 'vendor/ 0 2000 0755\nvendor/build.prop 0 0 0600\n',
  },
  rawFileContexts: {
    vendor: '/vendor/build\\.prop u:object_r:vendor_file:s0\n',
  },
  rawVintfManifest: `<manifest version="6.0" type="device">
  <hal format="aidl">
    <name>android.hardware.power</name>
    <version>5</version>
    <fqname>IPower/default</fqname>
  </hal>
  <hal format="hidl">
    <name>android.hardware.vibrator</name>
    <version>1.3</version>
    <fqname>@1.3::IVibrator/default</fqname>
  </hal>
  <hal format="aidl">
    <name>android.hardware.camera.provider</name>
    <version>2</version>
    <fqname>ICameraProvider/internal/0</fqname>
  </hal>
</manifest>`,
  rawMacPermissions: {},
  importedAt: new Date().toISOString(),
};

export const DEMO_EXTRA_HAL_ISSUES: HalIssue[] = [
  {
    id: 'elf-16k-cam',
    type: 'elf_alignment_16k',
    severity: 'blocking',
    partition: 'system_ext',
    component: 'libmiui_camera_alg.so',
    detail: 'Segment PT_LOAD aligné sur 0x1000 (4 Ko) incompatible avec un noyau 16 Ko (0x4000).',
    sourceRef: 'system_ext/lib64/libmiui_camera_alg.so',
    proposedAction: 'Remplacer par la variante 16 Ko compilée ou activer la compatibilité page-size 4 Ko du noyau de base.',
    patchCommand: 'myporter-hal align-check --so system_ext/lib64/libmiui_camera_alg.so --target 16384',
    status: 'pending',
  },
  {
    id: 'so-miss-display',
    type: 'missing_so',
    severity: 'blocking',
    partition: 'system',
    component: 'libgui_xiaomi_ext.so',
    detail: 'DT_NEEDED requis par libsurfaceflinger.so mais introuvable dans system/lib64 et vendor/lib64.',
    sourceRef: 'system/lib64/libsurfaceflinger.so',
    proposedAction: 'Importer libgui_xiaomi_ext.so depuis la cible et mettre à jour config/system_fs_config + file_contexts.',
    patchCommand: 'myporter-hal port-lib --name libgui_xiaomi_ext.so --dest system/lib64',
    status: 'pending',
  },
  {
    id: 'rro-notch',
    type: 'overlay_rro',
    severity: 'warning',
    partition: 'product',
    component: 'FrameworkResOverlayFuxi.apk',
    detail: 'Géométrie de découpe caméra (notch) et arrondis d’écran divergents entre vermeer et fuxi.',
    sourceRef: 'product/overlay/FrameworkResOverlay.apk',
    proposedAction: 'Cloner l’overlay RRO de la base fuxi et ré-aligner sa priorité static="true" dans config/product_fs_config.',
    patchCommand: 'myporter-hal sync-overlay --from base/product/overlay/FrameworkResOverlayFuxi.apk',
    status: 'pending',
  },
  {
    id: 'app-ims',
    type: 'essential_app',
    severity: 'info',
    partition: 'system_ext',
    component: 'ImsService.apk',
    detail: 'Service VoLTE/VoWiFi de la base recommandé pour la pile modem conservée du vendor.',
    sourceRef: 'system_ext/priv-app/ImsService/ImsService.apk',
    proposedAction: 'Conserver la compatibilité privapp-permissions et vérifier le cluster sharedUserId avant signature.',
    status: 'pending',
  },
];

export const DEMO_SIGNING_CLUSTERS: SigningCluster[] = [
  {
    id: 'cluster-platform',
    certFingerprint: '308204a830820390a003020102020900b3998086d056cffa',
    mappedKeyRole: 'platform',
    sharedUserId: 'android.uid.system',
    packages: ['framework-res.apk', 'Settings.apk', 'SystemUI.apk', 'QtiTelephonyVendor.apk'],
    partitions: ['system', 'system_ext', 'vendor'],
    touchesBaseVendor: true,
    conflictWarning:
      'QtiTelephonyVendor.apk réside dans vendor (conservé de BASE) avec sharedUserId="android.uid.system". Re-signer sans synchroniser vendor_mac_permissions.xml provoquera un bootloop.',
    resolution: 'sync_vendor_mac',
    zipalign16k: true,
    elf16kCompatible: true,
  },
  {
    id: 'cluster-shared',
    certFingerprint: '308204a830820390a003020102020900f2a73396bd38767a',
    mappedKeyRole: 'shared',
    sharedUserId: 'android.uid.shared',
    packages: ['ContactsProvider.apk', 'UserDictionaryProvider.apk'],
    partitions: ['system', 'product'],
    touchesBaseVendor: false,
    resolution: 'resign_with_cluster_key',
    zipalign16k: true,
    elf16kCompatible: true,
  },
  {
    id: 'cluster-media',
    certFingerprint: '308204a830820390a003020102020900c8a2e9bccf597c2f',
    mappedKeyRole: 'media',
    sharedUserId: 'android.media',
    packages: ['MediaProvider.apk', 'GalleryMedia.apk'],
    partitions: ['system', 'product'],
    touchesBaseVendor: false,
    resolution: 'resign_with_cluster_key',
    zipalign16k: true,
    elf16kCompatible: true,
  },
  {
    id: 'cluster-netstack',
    certFingerprint: '308204a830820390a003020102020900e4f91b82aa045d19',
    mappedKeyRole: 'networkstack',
    sharedUserId: 'android.uid.networkstack',
    packages: ['NetworkStack.apk', 'Tethering.apk'],
    partitions: ['system_ext'],
    touchesBaseVendor: false,
    resolution: 'resign_with_cluster_key',
    zipalign16k: true,
    elf16kCompatible: true,
  },
  {
    id: 'cluster-release',
    certFingerprint: '308204a830820390a003020102020900a123456789abcdef',
    mappedKeyRole: 'releasekey',
    packages: ['Launcher.apk', 'MiCalculator.apk', 'framework.jar', 'services.jar'],
    partitions: ['system', 'product', 'mi_ext'],
    touchesBaseVendor: false,
    resolution: 'resign_with_cluster_key',
    zipalign16k: true,
    elf16kCompatible: true,
  },
  {
    id: 'cluster-sandbox',
    certFingerprint: '308204a830820390a00302010202090077c10e3b94fd210a',
    mappedKeyRole: 'sdk_sandbox',
    packages: ['SdkSandbox.apk'],
    partitions: ['system_ext'],
    touchesBaseVendor: false,
    resolution: 'resign_with_cluster_key',
    zipalign16k: true,
    elf16kCompatible: true,
  },
];

export const DEMO_APEX_TARGETS: ApexTarget[] = [
  {
    id: 'apex-art',
    name: 'com.android.art.capex',
    partition: 'system',
    format: 'capex',
    payloadFs: 'erofs',
    hasCustomAvbKey: true,
    action: 'resign_payload_and_envelope',
    status: 'ready',
  },
  {
    id: 'apex-conscrypt',
    name: 'com.android.conscrypt.apex',
    partition: 'system',
    format: 'apex',
    payloadFs: 'erofs',
    hasCustomAvbKey: true,
    action: 'resign_payload_and_envelope',
    status: 'ready',
  },
  {
    id: 'apex-wifi',
    name: 'com.android.wifi.capex',
    partition: 'system',
    format: 'capex',
    payloadFs: 'ext4',
    hasCustomAvbKey: false,
    action: 'resign_payload_and_envelope',
    status: 'ready',
  },
  {
    id: 'apex-mediaprovider',
    name: 'com.android.mediaprovider.apex',
    partition: 'system_ext',
    format: 'apex',
    payloadFs: 'erofs',
    hasCustomAvbKey: true,
    action: 'resign_payload_and_envelope',
    status: 'ready',
  },
];

export const DEMO_VBMETA_TARGETS: VbmetaTarget[] = [
  {
    id: 'vbmeta-main',
    fileName: 'vbmeta.img',
    partition: 'super / vbmeta',
    chainedPartitions: ['vbmeta_system', 'vbmeta_vendor', 'boot'],
    currentFlags: 0,
    targetFlags: 2,
    backupPlanned: true,
    status: 'pending',
  },
  {
    id: 'vbmeta-system',
    fileName: 'vbmeta_system.img',
    partition: 'system / system_ext / product',
    chainedPartitions: [],
    currentFlags: 0,
    targetFlags: 2,
    backupPlanned: true,
    status: 'pending',
  },
  {
    id: 'vbmeta-vendor',
    fileName: 'vbmeta_vendor.img',
    partition: 'vendor / odm',
    chainedPartitions: [],
    currentFlags: 0,
    targetFlags: 2,
    backupPlanned: true,
    status: 'pending',
  },
];

export const DEMO_ART_ITEMS: ArtCacheItem[] = [
  {
    id: 'art-fw-arm64',
    partition: 'system',
    artifactPath: 'system/framework/arm64/boot-framework.art',
    kind: 'art',
    sizeMb: 42.6,
    isa: 'arm64',
    compatibleWithBase: false,
    action: 'clean',
  },
  {
    id: 'art-fw-oat',
    partition: 'system',
    artifactPath: 'system/framework/oat/arm64/services.odex',
    kind: 'odex',
    sizeMb: 68.2,
    isa: 'arm64',
    compatibleWithBase: false,
    action: 'clean',
  },
  {
    id: 'art-fw-vdex',
    partition: 'system',
    artifactPath: 'system/framework/oat/arm64/services.vdex',
    kind: 'vdex',
    sizeMb: 34.9,
    isa: 'arm64',
    compatibleWithBase: false,
    action: 'clean',
  },
  {
    id: 'art-sysui-odex',
    partition: 'system_ext',
    artifactPath: 'system_ext/priv-app/SystemUI/oat/arm64/SystemUI.odex',
    kind: 'odex',
    sizeMb: 51.4,
    isa: 'arm64',
    compatibleWithBase: false,
    action: 'clean',
  },
  {
    id: 'art-prof-base',
    partition: 'system',
    artifactPath: 'system/etc/boot-image.prof',
    kind: 'prof',
    sizeMb: 3.1,
    isa: 'arm64',
    compatibleWithBase: true,
    action: 'keep',
  },
  {
    id: 'art-dm-launcher',
    partition: 'product',
    artifactPath: 'product/priv-app/Launcher/Launcher.dm',
    kind: 'dm',
    sizeMb: 4.8,
    isa: 'arm64',
    compatibleWithBase: true,
    action: 'keep',
  },
];
