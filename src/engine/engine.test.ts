import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPropDiagnosticReport,
  diffBuildProps,
  detectSdkRegression,
  explainPropForHumans,
  patchBuildPropContentExact,
  serializeMergedBuildProp,
} from './propEngine';
import { compareVintfManifestAndMatrix } from './halEngine';
import {
  generatePortableKeystore,
  parsePortableKeyFile,
  patchMacPermissionsXml,
  serializePortableKeyFile,
  detectSharedUidConflicts,
} from './signerEngine';
import {
  isPathConfinedToRoot,
  upsertFileContextEntry,
  upsertFsConfigEntry,
  validateMioConfigIntegrity,
} from './mioEngine';
import { applyArtStrategy, buildArtExecutionSummary } from './artEngine';
import {
  DEMO_ART_ITEMS,
  DEMO_BASE_PROJECT,
  DEMO_SIGNING_CLUSTERS,
  DEMO_TARGET_PROJECT,
} from '../data/demoProjects';

test('propEngine protects critical Android API keys against regression', () => {
  const items = diffBuildProps(
    DEMO_TARGET_PROJECT.rawBuildProps,
    DEMO_BASE_PROJECT.rawBuildProps,
    {
      targetPartitions: ['system', 'system_ext', 'product'],
      protectSystemApi: true,
      preserveTargetFingerprint: true,
      preferBaseDeviceIdentity: true,
      syncDisplayDensity: true,
      syncHardwareProps: true,
    }
  );

  const sdkItem = items.find((i) => i.key === 'ro.system.build.version.sdk');
  assert.ok(sdkItem);
  assert.equal(sdkItem.protected, true);
  assert.equal(sdkItem.decision, 'keep_target');

  const densityItem = items.find((i) => i.key === 'ro.sf.lcd_density');
  assert.ok(densityItem);
  assert.equal(densityItem.decision, 'use_base');

  const modified = items.map((i) =>
    i.key === 'ro.system.build.version.sdk' ? { ...i, decision: 'use_base' as const } : i
  );
  const regressions = detectSdkRegression(modified);
  assert.equal(regressions.length, 1);
  assert.equal(regressions[0].key, 'ro.system.build.version.sdk');

  const merged = serializeMergedBuildProp(items, 'system');
  assert.match(merged, /ro\.system\.build\.version\.sdk=36/);
  assert.match(merged, /ro\.sf\.lcd_density=440/);
});

test('halEngine detects HIDL/AIDL mismatch and version drift', () => {
  const issues = compareVintfManifestAndMatrix(
    DEMO_BASE_PROJECT.rawVintfManifest!,
    DEMO_TARGET_PROJECT.rawVintfMatrix!
  );

  const vibrator = issues.find((i) => i.component.includes('vibrator'));
  assert.ok(vibrator);
  assert.equal(vibrator.severity, 'blocking');

  const camera = issues.find((i) => i.component.includes('camera.provider'));
  assert.ok(camera);
  assert.equal(camera.severity, 'warning');
});

test('signerEngine generates portable .key without password and patches mac_permissions.xml', () => {
  const bundle = generatePortableKeystore('Vermeer Custom');
  assert.equal(bundle.portableNoPassword, true);
  assert.equal(bundle.unixMode, '0600');
  assert.equal(bundle.keys.length, 6);

  const serialized = serializePortableKeyFile(bundle);
  const reloaded = parsePortableKeyFile(serialized);
  assert.equal(reloaded.keys.length, 6);

  const xml = DEMO_TARGET_PROJECT.rawMacPermissions['system/etc/selinux/plat_mac_permissions.xml'];
  const { patchedXml, replacements } = patchMacPermissionsXml(xml, bundle.keys);
  assert.equal(replacements, 3);
  const platformNew = bundle.keys.find((k) => k.role === 'platform')!.newHexFingerprint;
  assert.ok(patchedXml.includes(platformNew));

  const risky = DEMO_SIGNING_CLUSTERS.map((c) =>
    c.id === 'cluster-platform'
      ? { ...c, resolution: 'resign_with_cluster_key' as const }
      : c
  );
  assert.equal(detectSharedUidConflicts(risky).length, 1);
});

test('mioEngine validates fs_config, escapes SELinux regex, and confines paths', () => {
  const fsRes = upsertFsConfigEntry('system/build.prop 0 0 0600\n', {
    path: 'system/lib64/libtest.so',
    uid: '0',
    gid: '0',
    mode: '0644',
  });
  assert.equal(fsRes.added, true);

  const ctxRes = upsertFileContextEntry(
    '/system/build\\.prop u:object_r:system_file:s0\n',
    '/system/lib64/libtest.so',
    'u:object_r:system_lib_file:s0'
  );
  assert.equal(ctxRes.added, true);
  assert.ok(ctxRes.content.includes('libtest\\.so'));

  const validation = validateMioConfigIntegrity(fsRes.content, ctxRes.content);
  assert.equal(validation.valid, true);
  assert.equal(isPathConfinedToRoot('/home/u/proj', '/home/u/proj/system/build.prop'), true);
  assert.equal(isPathConfinedToRoot('/home/u/proj', '/home/u/proj/../etc/passwd'), false);
});

test('artEngine safe_clean preserves base profiles and frees incompatible caches', () => {
  const items = applyArtStrategy(DEMO_ART_ITEMS, 'safe_clean', true);
  const summary = buildArtExecutionSummary(items, {
    strategy: 'safe_clean',
    preserveBaseProfiles: true,
    clearDalvikOnFirstBoot: true,
    verifyDex2oatBinary: true,
    hostDex2oatPath: '/opt/myporter/tools/dex2oat64',
    targetIsa: 'arm64-v8a',
  });
  assert.equal(summary.toCleanCount, 4);
  assert.equal(summary.toKeepCount, 2);
  assert.ok(summary.estimatedFreedMb > 150);
});

test('propEngine produces accurate plain-French labels and diagnostic report', () => {
  const items = diffBuildProps(
    DEMO_TARGET_PROJECT.rawBuildProps,
    DEMO_BASE_PROJECT.rawBuildProps,
    {
      targetPartitions: ['system', 'system_ext', 'product', 'mi_ext'],
      protectSystemApi: true,
      preserveTargetFingerprint: true,
      preferBaseDeviceIdentity: true,
      syncDisplayDensity: true,
      syncHardwareProps: true,
    }
  );

  const dpi = items.find((i) => i.key === 'ro.sf.lcd_density')!;
  assert.equal(explainPropForHumans(dpi).humanTitle, 'Taille d’affichage (DPI écran)');

  const hwc = items.find((i) => i.key === 'debug.sf.enable_hwc_vds')!;
  assert.equal(explainPropForHumans(hwc).humanTitle, 'Rendu écran / couleurs / fluidité');

  const soc = items.find((i) => i.key === 'ro.soc.model')!;
  assert.equal(explainPropForHumans(soc).humanTitle, 'Processeur / carte mère (SoC)');

  const uiVer = items.find((i) => i.key === 'ro.miui.ui.version.name')!;
  assert.equal(explainPropForHumans(uiVer).humanTitle, 'Version de l’interface ROM');

  const imsLog = items.find((i) => i.key === 'persist.vendor.ims.disableADBLogs')!;
  assert.equal(explainPropForHumans(imsLog).humanTitle, 'Journaux techniques (logs)');

  const report = buildPropDiagnosticReport(items, 'LUNARIS', 'EVOX');
  assert.match(report, /RAPPORT MYPORTER/);
  assert.match(report, /LUNARIS/);
  assert.match(report, /EVOX/);
  assert.match(report, /ro\.sf\.lcd_density/);
});

test('propEngine keeps Base device identity and patches build.prop with 100% exact original format', () => {
  const items = diffBuildProps(
    DEMO_TARGET_PROJECT.rawBuildProps,
    DEMO_BASE_PROJECT.rawBuildProps,
    {
      targetPartitions: ['system', 'system_ext', 'product'],
      protectSystemApi: true,
      preserveTargetFingerprint: true,
      preferBaseDeviceIdentity: true,
      syncDisplayDensity: true,
      syncHardwareProps: true,
    }
  );

  const model = items.find((i) => i.key === 'ro.product.model');
  const device = items.find((i) => i.key === 'ro.product.device');
  assert.ok(model);
  assert.ok(device);
  assert.equal(model.decision, 'use_base');
  assert.equal(device.decision, 'use_base');

  const modelExp = explainPropForHumans(model);
  assert.match(modelExp.humanTitle, /modèle/i);

  const original = [
    '# Original header comment',
    '',
    'ro.system.build.version.sdk=36',
    'ro.product.device=raphael',
    '# Inline section comment',
    'ro.product.model=Redmi K20 Pro',
    'ro.sf.lcd_density=560',
    '',
  ].join('\n');

  const patched = patchBuildPropContentExact(
    original,
    {
      'ro.product.device': 'tucana',
      'ro.product.model': 'Mi Note 10',
    },
    { 'ro.product.marketname': 'Mi Note 10' }
  );

  assert.ok(!patched.includes('MyPorter'));
  const lines = patched.trimEnd().split('\n');
  assert.equal(lines[0], '# Original header comment');
  assert.equal(lines[1], '');
  assert.equal(lines[2], 'ro.system.build.version.sdk=36');
  assert.equal(lines[3], 'ro.product.device=tucana');
  assert.equal(lines[4], '# Inline section comment');
  assert.equal(lines[5], 'ro.product.model=Mi Note 10');
  assert.equal(lines[6], 'ro.sf.lcd_density=560');
  assert.equal(lines[7], 'ro.product.marketname=Mi Note 10');
});
