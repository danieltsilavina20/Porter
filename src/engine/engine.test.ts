import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRELOADED_TARGET_RAPHAEL,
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
  parseGithubRepoUrl,
} from './deviceTreeEngine';

test('buildTargetRadar detects all real raphael occurrences, bluejay_beta spoof, setupwizard keys and sm8150 hint', () => {
  const radar = buildTargetRadar(PRELOADED_TARGET_RAPHAEL);

  assert.equal(radar.detectedCodename, 'raphael');
  assert.equal(radar.detectedModel, 'Mi 9T Pro');
  assert.equal(radar.detectedRomName, 'Lunaris');
  assert.equal(radar.detectedAndroidVersion, '16');
  assert.equal(radar.detectedSdk, '36.1');
  assert.equal(radar.isSpoofedFingerprint, true);
  assert.equal(radar.detectedSocHint, 'sm8150');
  // 7 in system + 7 in product + 3 in system_ext = 17 identity lines, plus brand/manufacturer = 23 total
  assert.equal(radar.identityHitsCount, 23);
  assert.ok(radar.setupWizardKeysCount >= 20, `Expected >=20 setupwizard keys, got ${radar.setupWizardKeysCount}`);
  assert.ok(radar.duplicateKeysCount >= 2, `Expected duplicate keys detected, got ${radar.duplicateKeysCount}`);
});

test('buildSurgicalPlan defaults ONLY safe identity keys to enabled and protects Setup Wizard & fingerprint', () => {
  const hits = buildSurgicalPlan(
    PRELOADED_TARGET_RAPHAEL,
    TUCANA_DEVICE_PROFILE,
    null
  );
  const { replacements, additions, changedKeysList } = buildPatchPayload(hits);

  // Exact 15 changed keys across 3 partitions (description off by default, brand/manufacturer already Xiaomi)
  assert.equal(changedKeysList.length, 15, `Unexpected changed keys: ${changedKeysList.join(', ')}`);
  assert.equal(replacements.system?.['ro.product.system.device'], 'tucana');
  assert.equal(replacements.system?.['ro.product.system.model'], 'Mi Note 10');
  assert.equal(replacements.system?.['ro.product.system.name'], 'tucana');
  assert.equal(replacements.system?.['ro.build.flavor'], 'tucana-user');
  assert.equal(replacements.system?.['ro.lineage.device'], 'tucana');
  assert.equal(replacements.system?.['ro.lunaris.device'], 'tucana');

  assert.equal(replacements.product?.['ro.product.product.device'], 'tucana');
  assert.equal(replacements.product?.['ro.product.product.model'], 'Mi Note 10');
  assert.equal(replacements.system_ext?.['ro.product.system_ext.device'], 'tucana');
  assert.equal(replacements.system_ext?.['ro.product.system_ext.model'], 'Mi Note 10');

  // Protected keys NEVER replaced
  assert.equal(replacements.system?.['ro.system.build.fingerprint'], undefined);
  assert.equal(replacements.system?.['ro.build.fingerprint'], undefined);
  assert.equal(replacements.system?.['ro.system.build.version.sdk'], undefined);
  assert.equal(replacements.product?.['ro.setupwizard.mode'], undefined);
  assert.equal(replacements.product?.['setupwizard.theme'], undefined);

  // Hardware caution & only_base NEVER auto-enabled
  assert.equal(replacements.system?.['ro.netflix.bsp_rev'], undefined);
  assert.equal(replacements.product?.['ro.bpf.kver_override'], undefined);
  assert.equal(Object.keys(additions).length, 0);

  // Setup Wizard & fingerprint hits are strictly locked
  const suwHit = hits.find((h) => h.key === 'ro.setupwizard.enterprise_mode');
  assert.ok(suwHit && suwHit.locked && !suwHit.enabled);
  const fpHit = hits.find((h) => h.key === 'ro.build.fingerprint');
  assert.ok(fpHit && fpHit.locked && !fpHit.enabled);

  // Netflix BSP caution hit detects tucana's Q6150-17263-1 while remaining unchecked
  const netflixHit = hits.find((h) => h.key === 'ro.netflix.bsp_rev');
  assert.ok(netflixHit);
  assert.equal(netflixHit.zone, 'hardware');
  assert.equal(netflixHit.enabled, false);
  assert.equal(netflixHit.proposedValue, 'Q6150-17263-1');
});

test('patchBuildPropContentExact preserves duplicate keys, comments, line endings, and adds zero headers', () => {
  const original = PRELOADED_TARGET_RAPHAEL.rawBuildProps.product!;
  const hits = buildSurgicalPlan(
    PRELOADED_TARGET_RAPHAEL,
    TUCANA_DEVICE_PROFILE,
    null
  );
  const diff = buildPartitionLineDiff('product', original, hits);

  assert.equal(diff.modifiedCount, 6);
  assert.equal(diff.addedCount, 0);
  assert.ok(!diff.patchedContent.includes('MyPorter'));
  // Exact same number of lines and duplicate keys preserved!
  assert.equal(
    diff.patchedContent.split('\n').length,
    original.split('\n').length
  );
  assert.equal(
    (diff.patchedContent.match(/^ro\.opa\.eligible_device=true$/gm) ?? []).length,
    2
  );
  assert.equal(
    (diff.patchedContent.match(/^ro\.setupwizard\.enterprise_mode=1$/gm) ?? []).length,
    2
  );

  // Verify CRLF preservation
  const crlfOrig = '# keep\r\nro.product.device=raphael\r\n';
  const crlfPatched = patchBuildPropContentExact(crlfOrig, {
    'ro.product.device': 'tucana',
  });
  assert.equal(crlfPatched, '# keep\r\nro.product.device=tucana\r\n');
});

test('deviceTreeEngine parses GitHub URLs and extracts tucana + sm6150-common data', () => {
  const parsed = parseGithubRepoUrl('https://github.com/LineageOS/android_device_xiaomi_tucana');
  assert.ok(parsed);
  assert.equal(parsed.owner, 'LineageOS');
  assert.equal(parsed.repo, 'android_device_xiaomi_tucana');

  const profile = extractDeviceTreeFromFiles(
    {
      'lineage_tucana.mk': `
$(call inherit-product, device/xiaomi/sm6150-common/common.mk)
PRODUCT_BRAND := Xiaomi
PRODUCT_DEVICE := tucana
PRODUCT_MANUFACTURER := Xiaomi
PRODUCT_MODEL := Mi Note 10
PRODUCT_NAME := lineage_tucana
`,
      'system.prop': `
ro.netflix.bsp_rev=Q6150-17263-1
ro.sf.lcd_density=440
`,
    },
    { sourceUrl: 'https://github.com/LineageOS/android_device_xiaomi_tucana' }
  );

  assert.equal(profile.codename, 'tucana');
  assert.equal(profile.model, 'Mi Note 10');
  assert.equal(profile.netflixBspRev, 'Q6150-17263-1');
  assert.equal(profile.lcdDensity, '440');
  assert.equal(
    profile.commonTreeRepo,
    'https://github.com/LineageOS/android_device_xiaomi_sm6150-common'
  );
});
