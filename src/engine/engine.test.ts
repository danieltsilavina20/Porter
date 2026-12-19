import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import {
  PRELOADED_TARGET_RAPHAEL,
  PRELOADED_TARGET_USER_AUDIT,
  TUCANA_DEVICE_PROFILE,
} from '../data/realPresets';
import {
  buildPartitionLineDiff,
  buildPatchPayload,
  buildSurgicalPlan,
  buildTargetRadar,
  patchBuildPropContentExact,
} from './propEngine';
import {
  extractDeviceTreeFromFiles,
  extractDeviceTreeFromZipBytes,
  parseGithubRepoUrl,
} from './deviceTreeEngine';

test('buildTargetRadar detects all 4 raphael partitions including system_dlkm, bluejay_beta spoof and sm8150', () => {
  const radar = buildTargetRadar(PRELOADED_TARGET_RAPHAEL);

  assert.equal(radar.detectedCodename, 'raphael');
  assert.equal(radar.detectedModel, 'Mi 9T Pro');
  assert.equal(radar.detectedRomName, 'Lunaris');
  assert.equal(radar.detectedAndroidVersion, '16');
  assert.equal(radar.detectedSdk, '36.1');
  assert.equal(radar.isSpoofedFingerprint, true);
  assert.equal(radar.detectedSocHint, 'sm8150');
  assert.deepEqual(radar.partitionsPresent, ['system', 'product', 'system_ext', 'system_dlkm']);
  assert.deepEqual(radar.missingAuditPartitions, ['vendor', 'vendor_dlkm', 'odm', 'odm_dlkm']);
  // 23 from system/product/system_ext + 5 from system_dlkm (brand, device, manufacturer, model, name) = 28
  assert.equal(radar.identityHitsCount, 28);
  assert.ok(radar.setupWizardKeysCount >= 20);
  assert.ok(radar.duplicateKeysCount >= 2);
});

test('user 4-partition audit catches leftover raphael / Mi 9T Pro strictly in system_dlkm', () => {
  const radar = buildTargetRadar(PRELOADED_TARGET_USER_AUDIT);

  assert.equal(radar.detectedCodename, 'tucana');
  assert.equal(radar.detectedModel, 'Mi Note 10');
  assert.deepEqual(radar.residualCodenames, ['raphael']);
  assert.deepEqual(radar.residualModels, ['Mi 9T Pro']);
  assert.equal(radar.codenamesByPartition.system_dlkm, 'raphael');
  assert.equal(radar.modelsByPartition.system_dlkm, 'Mi 9T Pro');

  const hits = buildSurgicalPlan(PRELOADED_TARGET_USER_AUDIT, TUCANA_DEVICE_PROFILE, null);
  const { replacements, changedKeysList } = buildPatchPayload(hits);

  // Only the 3 differing keys in system_dlkm should be proposed by default!
  assert.equal(changedKeysList.length, 3, `Unexpected: ${changedKeysList.join(', ')}`);
  assert.equal(replacements.system_dlkm?.['ro.product.system_dlkm.device'], 'tucana');
  assert.equal(replacements.system_dlkm?.['ro.product.system_dlkm.model'], 'Mi Note 10');
  assert.equal(replacements.system_dlkm?.['ro.product.system_dlkm.name'], 'tucana');
  // Protected DLKM build metadata untouched
  assert.equal(replacements.system_dlkm?.['ro.system_dlkm.build.fingerprint'], undefined);
  assert.equal(replacements.system_dlkm?.['ro.system_dlkm.build.version.sdk_full'], undefined);
});

test('buildSurgicalPlan aligns all 4 raphael partitions (18 keys) while locking Setup Wizard & fingerprint', () => {
  const hits = buildSurgicalPlan(PRELOADED_TARGET_RAPHAEL, TUCANA_DEVICE_PROFILE, null);
  const { replacements, additions, changedKeysList } = buildPatchPayload(hits);

  // 6 (system) + 6 (product) + 3 (system_ext) + 3 (system_dlkm) = 18
  assert.equal(changedKeysList.length, 18, `Unexpected changed keys: ${changedKeysList.join(', ')}`);
  assert.equal(replacements.system?.['ro.product.system.device'], 'tucana');
  assert.equal(replacements.product?.['ro.product.product.model'], 'Mi Note 10');
  assert.equal(replacements.system_ext?.['ro.product.system_ext.name'], 'tucana');
  assert.equal(replacements.system_dlkm?.['ro.product.system_dlkm.model'], 'Mi Note 10');

  assert.equal(replacements.system?.['ro.system.build.fingerprint'], undefined);
  assert.equal(replacements.product?.['ro.setupwizard.mode'], undefined);
  assert.equal(replacements.system?.['ro.netflix.bsp_rev'], undefined);
  assert.equal(Object.keys(additions).length, 0);

  const netflixHit = hits.find((h) => h.key === 'ro.netflix.bsp_rev');
  assert.ok(netflixHit && netflixHit.zone === 'hardware' && !netflixHit.enabled);
  assert.equal(netflixHit.proposedValue, 'Q6150-17263-1');
});

test('patchBuildPropContentExact preserves duplicate keys, comments, line endings, and adds zero headers', () => {
  const original = PRELOADED_TARGET_RAPHAEL.rawBuildProps.product!;
  const hits = buildSurgicalPlan(PRELOADED_TARGET_RAPHAEL, TUCANA_DEVICE_PROFILE, null);
  const diff = buildPartitionLineDiff('product', original, hits);

  assert.equal(diff.modifiedCount, 6);
  assert.equal(diff.addedCount, 0);
  assert.ok(!diff.patchedContent.includes('MyPorter'));
  assert.equal(diff.patchedContent.split('\n').length, original.split('\n').length);
  assert.equal((diff.patchedContent.match(/^ro\.opa\.eligible_device=true$/gm) ?? []).length, 2);
  assert.equal((diff.patchedContent.match(/^ro\.setupwizard\.enterprise_mode=1$/gm) ?? []).length, 2);

  const crlfOrig = '# keep\r\nro.product.system_dlkm.device=raphael\r\n';
  const crlfPatched = patchBuildPropContentExact(crlfOrig, {
    'ro.product.system_dlkm.device': 'tucana',
  });
  assert.equal(crlfPatched, '# keep\r\nro.product.system_dlkm.device=tucana\r\n');
});

test('extractDeviceTreeFromZipBytes reads multi-tree ZIP, lineage.dependencies, Settings XML and RRO overlays', () => {
  const zipBytes = zipSync({
    'android_device_xiaomi_tucana-16.2/lineage_tucana.mk': strToU8(`
$(call inherit-product, device/xiaomi/sm6150-common/common.mk)
PRODUCT_BRAND := Xiaomi
PRODUCT_DEVICE := tucana
PRODUCT_MANUFACTURER := Xiaomi
PRODUCT_MODEL := Mi Note 10
`),
    'android_device_xiaomi_tucana-16.2/lineage.dependencies': strToU8(
      JSON.stringify([
        {
          repository: 'android_device_xiaomi_sm6150-common',
          target_path: 'device/xiaomi/sm6150-common',
        },
      ])
    ),
    'android_device_xiaomi_tucana-16.2/board-info.txt': strToU8('require board=tucana\n'),
    'android_device_xiaomi_tucana-16.2/overlay/packages/apps/Settings/res/values/lunaris_strings.xml':
      strToU8('<resources><string name="lunaris_device_name">Mi Note 10</string></resources>'),
    'android_device_xiaomi_tucana-16.2/rro_overlays/TucanaWifiOverlay/AndroidManifest.xml':
      strToU8('<manifest package="org.lineageos.overlay.tucana.wifi"/>'),
    'android_device_xiaomi_sm6150-common/system.prop': strToU8(
      'ro.netflix.bsp_rev=Q6150-17263-1\nro.sf.lcd_density=440\n'
    ),
  });

  const profile = extractDeviceTreeFromZipBytes(zipBytes, 'tucana_trees-16.2.zip');
  assert.equal(profile.sourceType, 'zip-tree');
  assert.equal(profile.codename, 'tucana');
  assert.equal(profile.model, 'Mi Note 10');
  assert.equal(profile.netflixBspRev, 'Q6150-17263-1');
  assert.equal(profile.lcdDensity, '440');
  assert.equal(profile.commonTreeRepo, 'android_device_xiaomi_sm6150-common');
  assert.deepEqual(profile.rroOverlays, ['TucanaWifiOverlay']);
  assert.equal(profile.settingsStrings?.lunaris_device_name, 'Mi Note 10');
  assert.ok(
    profile.settingsOverlays?.some((p) => p.endsWith('lunaris_strings.xml')),
    `Expected lunaris_strings.xml in ${JSON.stringify(profile.settingsOverlays)}`
  );
  assert.deepEqual(profile.boardInfo, ['require board=tucana']);
  assert.ok((profile.detectedTrees ?? []).includes('android_device_xiaomi_tucana-16.2'));
  assert.ok((profile.detectedTrees ?? []).includes('android_device_xiaomi_sm6150-common'));
});

test('deviceTreeEngine keeps GitHub URL parsing working', () => {
  const parsed = parseGithubRepoUrl('https://github.com/LineageOS/android_device_xiaomi_tucana');
  assert.ok(parsed);
  assert.equal(parsed.owner, 'LineageOS');
  const p = extractDeviceTreeFromFiles({
    'lineage_tucana.mk': 'PRODUCT_DEVICE := tucana\nPRODUCT_MODEL := Mi Note 10\n',
  });
  assert.equal(p.codename, 'tucana');
});
