import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  PRELOADED_TARGET_RAPHAEL,
  PRELOADED_TARGET_USER_AUDIT,
  TUCANA_DEVICE_PROFILE,
} from '../data/realPresets';
import {
  buildDiagnosticReport,
  buildPartitionLineDiff,
  buildPatchPayload,
  buildResetpropModuleZip,
  buildSurgicalPlan,
  buildTargetRadar,
  patchBuildPropContentExact,
} from './propEngine';
import {
  extractDeviceTreeFromFiles,
  extractDeviceTreeFromZipBytes,
  parseGithubRepoUrl,
} from './deviceTreeEngine';
import {
  hydrateInitSlotSuggestions,
  patchInitBinary,
  scanInitBinary,
  selectActiveInitEntries,
} from './initPatcher';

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

test('buildResetpropModuleZip creates boot-safe Magisk/KSU/APatch module covering all 9 namespaces and escaping quotes', () => {
  const { fileName, bytes } = buildResetpropModuleZip(TUCANA_DEVICE_PROFILE);
  assert.equal(fileName, 'MyPorter_Identity_tucana.zip');

  const files = unzipSync(bytes);
  assert.deepEqual(
    Object.keys(files).sort(),
    ['module.prop', 'post-fs-data.sh', 'service.sh']
  );

  const moduleProp = strFromU8(files['module.prop']);
  const postFsData = strFromU8(files['post-fs-data.sh']);
  const serviceSh = strFromU8(files['service.sh']);

  assert.match(moduleProp, /^id=myporter_identity_tucana$/m);
  assert.match(postFsData, /^#!\/system\/bin\/sh$/m);
  assert.match(postFsData, /\$RESETPROP -n "\$1" "\$2"/);

  const namespaces = [
    '',
    'bootimage.',
    'odm.',
    'odm_dlkm.',
    'product.',
    'system.',
    'system_ext.',
    'vendor.',
    'vendor_dlkm.',
  ];
  for (const ns of namespaces) {
    assert.ok(
      postFsData.includes(`set_prop 'ro.product.${ns}device' 'tucana'`),
      `Missing device prop for namespace "${ns}"`
    );
    assert.ok(
      postFsData.includes(`set_prop 'ro.product.${ns}model' 'Mi Note 10'`),
      `Missing model prop for namespace "${ns}"`
    );
    assert.ok(
      postFsData.includes(`set_prop 'ro.product.${ns}marketname' 'Mi Note 10'`),
      `Missing marketname prop for namespace "${ns}"`
    );
  }
  assert.ok(postFsData.includes(`set_prop 'bluetooth.device.default_name' 'Mi Note 10'`));
  assert.ok(postFsData.includes(`set_prop 'vendor.usb.product_string' 'Mi Note 10'`));
  assert.ok(postFsData.includes(`set_prop 'ro.build.product' 'tucana'`));
  assert.ok(postFsData.includes(`set_prop 'ro.lineage.device' 'tucana'`));
  assert.ok(postFsData.includes(`set_prop 'ro.lunaris.device' 'tucana'`));

  // Must NEVER touch SDK, Setup Wizard, PIF spoof, or fingerprint
  assert.ok(!/ro\.build\.version\.sdk/i.test(postFsData));
  assert.ok(!/setupwizard/i.test(postFsData));
  assert.ok(!/persist\.sys\.pif\./i.test(postFsData));
  assert.ok(!/build\.fingerprint/i.test(postFsData));

  // service.sh waits for boot completion before updating global device_name
  assert.match(serviceSh, /getprop sys\.boot_completed/);
  assert.ok(serviceSh.includes(`settings put global device_name 'Mi Note 10'`));

  // Single-quote injection safety
  const nasty = buildResetpropModuleZip({
    ...TUCANA_DEVICE_PROFILE,
    model: `Mi'Note;rm -rf /`,
  });
  const nastyPost = strFromU8(unzipSync(nasty.bytes)['post-fs-data.sh']);
  assert.ok(nastyPost.includes(`'Mi'\\''Note;rm -rf /'`));

  // Diagnostic report documents libinit detection
  const radar = buildTargetRadar(PRELOADED_TARGET_USER_AUDIT);
  const hits = buildSurgicalPlan(PRELOADED_TARGET_USER_AUDIT, TUCANA_DEVICE_PROFILE, null);
  const report = buildDiagnosticReport(PRELOADED_TARGET_USER_AUDIT, radar, TUCANA_DEVICE_PROFILE, hits);
  assert.match(report, /OVERRIDE LIBINIT DÉTECTÉ DANS INIT/);
  assert.match(report, /\/system\/bin\/init/);
  assert.match(report, /sans Magisk/i);
});

test('scanInitBinary and patchInitBinary safely patch standalone ELF C strings with identical file size', () => {
  const header = new Uint8Array(64);
  header[0] = 0x7f;
  header[1] = 0x45; // E
  header[2] = 0x4c; // L
  header[3] = 0x46; // F

  const payloadText =
    '\0raphael\0Mi 9T Pro\0V12.5.2.0.RFKMIXM\0Xiaomi/raphael/raphael:11/RKQ1:user/release-keys\0';
  const body = new TextEncoder().encode(payloadText);
  const fakeInit = new Uint8Array(header.byteLength + body.byteLength);
  fakeInit.set(header, 0);
  fakeInit.set(body, header.byteLength);

  const scan = scanInitBinary(fakeInit, TUCANA_DEVICE_PROFILE, 'init');
  assert.equal(scan.isElf, true);
  assert.equal(scan.entries.length, 3);
  assert.ok(scan.embeddedWarnings.some((w) => w.includes('raphael')));

  const raphEntry = scan.entries.find((e) => e.oldValue === 'raphael')!;
  const modelEntry = scan.entries.find((e) => e.oldValue === 'Mi 9T Pro')!;
  const miuiEntry = scan.entries.find((e) => e.oldValue === 'V12.5.2.0.RFKMIXM')!;
  assert.equal(raphEntry.newValue, 'tucana');
  assert.equal(raphEntry.maxBytes, 7);
  assert.equal(modelEntry.newValue, 'MiCC9 Pro');
  assert.equal(modelEntry.maxBytes, 9);
  assert.equal(miuiEntry.newValue, 'V13.0.2.0.RFDMIXM');
  assert.equal(miuiEntry.maxBytes, 17);

  const patched = patchInitBinary(fakeInit, scan.entries);
  assert.equal(patched.bytes.byteLength, fakeInit.byteLength);
  assert.equal(patched.appliedEntries, 3);
  assert.equal(patched.replacedOccurrences, 3);

  const patchedBody = new TextDecoder('ascii').decode(patched.bytes.slice(64));
  // Standalone strings replaced & NUL padded; embedded fingerprint untouched!
  assert.ok(patchedBody.includes('\0tucana\0\0'));
  assert.ok(patchedBody.includes('\0MiCC9 Pro\0'));
  assert.ok(patchedBody.includes('\0V13.0.2.0.RFDMIXM\0'));
  assert.ok(patchedBody.includes('Xiaomi/raphael/raphael:11/RKQ1:user/release-keys'));

  // Rejects overflow (> 9 bytes for "Mi 9T Pro")
  assert.throws(() =>
    patchInitBinary(fakeInit, [{ ...modelEntry, newValue: 'Mi Note 10' }])
  );

  // Rejects non-ELF binary
  const bad = new Uint8Array(128);
  assert.equal(scanInitBinary(bad, TUCANA_DEVICE_PROFILE).isElf, false);
  assert.throws(() => patchInitBinary(bad, scan.entries));
});

test('ELF64 AArch64 scanner decodes ADRP+ADD refs and neutralizes only Model & Brand keys by default', () => {
  // Build a minimal real ELF64 LE AArch64 image (2 PT_LOAD segments: RX .text at 0x1000, R .rodata at 0x2000)
  const totalSize = 0x2200;
  const img = new Uint8Array(totalSize);
  const dv = new DataView(img.buffer);

  // ELF64 header
  img.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0], 0);
  dv.setUint16(18, 183, true); // EM_AARCH64
  dv.setBigUint64(32, 64n, true); // e_phoff
  dv.setUint16(54, 56, true); // e_phentsize
  dv.setUint16(56, 2, true); // e_phnum

  // PT_LOAD[0]: executable code at file 0x1000 -> vaddr 0x1000, size 0x100
  dv.setUint32(64, 1, true); // PT_LOAD
  dv.setUint32(68, 5, true); // PF_R | PF_X
  dv.setBigUint64(72, 0x1000n, true);
  dv.setBigUint64(80, 0x1000n, true);
  dv.setBigUint64(96, 0x100n, true);

  // PT_LOAD[1]: rodata at file 0x2000 -> vaddr 0x2000, size 0x200
  const ph1 = 64 + 56;
  dv.setUint32(ph1, 1, true);
  dv.setUint32(ph1 + 4, 4, true); // PF_R
  dv.setBigUint64(ph1 + 8, 0x2000n, true);
  dv.setBigUint64(ph1 + 16, 0x2000n, true);
  dv.setBigUint64(ph1 + 32, 0x200n, true);

  // Place standalone C strings in .rodata
  const rodataStr =
    '\0ro.product.model\0ro.product.brand\0ro.product.device\0ro.product.cpu.abi\0bluetooth.device.default_name\0Mi 9T Pro\0';
  const roBytes = new TextEncoder().encode(rodataStr);
  img.set(roBytes, 0x2000);

  const modelOff = 0x2001; // vaddr 0x2001
  const brandOff = modelOff + 'ro.product.model'.length + 1; // vaddr 0x2012

  // Encode genuine AArch64:
  //   0x1000: ADRP X0, 0x2000 (pc page 0x1000 -> imm = +1 page)
  //   0x1004: ADD  X0, X0, #(modelOff & 0xfff)
  //   0x1008: ADD  X1, X0, #(brandOff & 0xfff)  (Wait: X0 already modified, so use fresh ADRP X1)
  const encodeAdrp = (rd: number, immPages: number) => {
    const imm21 = immPages & 0x1fffff;
    const immlo = imm21 & 0x3;
    const immhi = (imm21 >>> 2) & 0x7ffff;
    return (0x90000000 | (immlo << 29) | (immhi << 5) | (rd & 0x1f)) >>> 0;
  };
  const encodeAddImm = (rd: number, rn: number, imm12: number) =>
    (0x91000000 | ((imm12 & 0xfff) << 10) | ((rn & 0x1f) << 5) | (rd & 0x1f)) >>> 0;

  dv.setUint32(0x1000, encodeAdrp(0, 1), true);
  dv.setUint32(0x1004, encodeAddImm(0, 0, modelOff & 0xfff), true);
  dv.setUint32(0x1008, encodeAdrp(1, 1), true);
  dv.setUint32(0x100c, encodeAddImm(1, 1, brandOff & 0xfff), true);

  const scan = scanInitBinary(img, TUCANA_DEVICE_PROFILE, 'init');
  assert.equal(scan.isElf, true);
  assert.equal(scan.isArm64Elf, true);
  assert.equal(scan.refAnalysis, 'arm64');

  const modelKey = scan.keyEntries.find((k) => k.oldValue === 'ro.product.model');
  const brandKey = scan.keyEntries.find((k) => k.oldValue === 'ro.product.brand');
  const deviceKey = scan.keyEntries.find((k) => k.oldValue === 'ro.product.device');
  const btKey = scan.keyEntries.find((k) => k.oldValue === 'bluetooth.device.default_name');
  const cpuKey = scan.keyEntries.find((k) => k.oldValue === 'ro.product.cpu.abi');

  assert.ok(modelKey && brandKey && deviceKey && btKey);
  assert.equal(cpuKey, undefined, 'Protected key ro.product.cpu.abi must never be offered');
  assert.equal(modelKey.refCount, 1);
  assert.equal(brandKey.refCount, 1);
  assert.equal(modelKey.enabled, false, 'Property-key renames must never be auto-enabled (recovery risk)');
  assert.equal(brandKey.enabled, false, 'Property-key renames must never be auto-enabled (recovery risk)');
  assert.equal(btKey.enabled, false, 'Property-key renames must never be auto-enabled (recovery risk)');
  assert.equal(deviceKey.enabled, false, 'Non model/brand key must stay unchecked by default');

  // Safe value-only mode touches Mi 9T Pro without altering any property key
  const valueOnly = selectActiveInitEntries('replace', scan.keyEntries, scan.entries);
  const patched = patchInitBinary(img, valueOnly);
  assert.equal(patched.bytes.byteLength, img.byteLength);
  const patchedRodata = new TextDecoder('ascii').decode(patched.bytes.slice(0x2000, 0x2100));
  assert.ok(patchedRodata.includes('\0ro.product.model\0'), 'ro.product.model stays intact');
  assert.ok(patchedRodata.includes('\0ro.product.brand\0'), 'ro.product.brand stays intact');
  assert.ok(patchedRodata.includes('\0bluetooth.device.default_name\0'), 'bluetooth key stays intact');
  assert.ok(patchedRodata.includes('\0ro.product.device\0'), 'device key stays intact');
  assert.ok(patchedRodata.includes('\0ro.product.cpu.abi\0'), 'cpu.abi stays intact');
  assert.ok(patchedRodata.includes('\0MiCC9 Pro\0'), 'Display model replaced cleanly');
});

test('neutralize mode combines key redirection with standalone Mi 9T Pro fallback and covers vendor/odm/mod_device', () => {
  // Minimal ELF64 AArch64 image simulating set_ro_build_prop("model", "Mi 9T Pro", true)
  const img = new Uint8Array(0x2200);
  const dv = new DataView(img.buffer);
  img.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0], 0);
  dv.setUint16(18, 183, true);
  dv.setBigUint64(32, 64n, true);
  dv.setUint16(54, 56, true);
  dv.setUint16(56, 2, true);
  dv.setUint32(64, 1, true);
  dv.setUint32(68, 5, true);
  dv.setBigUint64(72, 0x1000n, true);
  dv.setBigUint64(80, 0x1000n, true);
  dv.setBigUint64(96, 0x100n, true);
  const ph1 = 64 + 56;
  dv.setUint32(ph1, 1, true);
  dv.setUint32(ph1 + 4, 4, true);
  dv.setBigUint64(ph1 + 8, 0x2000n, true);
  dv.setBigUint64(ph1 + 16, 0x2000n, true);
  dv.setBigUint64(ph1 + 32, 0x200n, true);

  const rodataStr =
    '\0ro.product.\0model\0marketname\0ro.vendor.product.model\0ro.product.mod_device\0Mi 9T Pro\0';
  img.set(new TextEncoder().encode(rodataStr), 0x2000);

  const modelBareOff = 0x2001 + 'ro.product.'.length + 1;
  const encodeAdrp = (rd: number, immPages: number) => {
    const imm21 = immPages & 0x1fffff;
    return (0x90000000 | ((imm21 & 0x3) << 29) | (((imm21 >>> 2) & 0x7ffff) << 5) | (rd & 0x1f)) >>> 0;
  };
  const encodeAddImm = (rd: number, rn: number, imm12: number) =>
    (0x91000000 | ((imm12 & 0xfff) << 10) | ((rn & 0x1f) << 5) | (rd & 0x1f)) >>> 0;

  // Give bare "model" 1 single ARM64 ref
  dv.setUint32(0x1000, encodeAdrp(0, 1), true);
  dv.setUint32(0x1004, encodeAddImm(0, 0, modelBareOff & 0xfff), true);

  const proProfile = {
    ...TUCANA_DEVICE_PROFILE,
    model: 'Xiaomi Mi Note 10 Pro',
    marketName: 'Xiaomi Mi Note 10 Pro',
  };
  const scan = scanInitBinary(img, proProfile, 'init');

  // ro.product. must NEVER be offered as a patch key (would break ro.product.cpu.abi)
  assert.equal(scan.keyEntries.find((k) => k.oldValue === 'ro.product.'), undefined);
  assert.equal(scan.keyEntries.find((k) => k.oldValue === 'ro.vendor.product.model')?.enabled, false);
  assert.equal(scan.keyEntries.find((k) => k.oldValue === 'ro.product.mod_device')?.enabled, false);
  assert.equal(scan.keyEntries.find((k) => k.oldValue === 'model')?.enabled, false);

  // Default 9-byte tucana suggestion is MiCC9 Pro (avoids 0/o ambiguity)
  const modelVal = scan.entries.find((e) => e.oldValue === 'Mi 9T Pro')!;
  assert.equal(modelVal.newValue, 'MiCC9 Pro');

  // Safe default ("replace" mode) patches ONLY the display string "Mi 9T Pro" -> "MiCC9 Pro"
  const safeValueOnly = selectActiveInitEntries('replace', scan.keyEntries, scan.entries);
  assert.equal(safeValueOnly.length, 1);
  assert.equal(safeValueOnly[0].oldValue, 'Mi 9T Pro');
  assert.equal(safeValueOnly[0].newValue, 'MiCC9 Pro');

  const patched = patchInitBinary(img, safeValueOnly);
  assert.equal(patched.bytes.byteLength, img.byteLength);
  const patchedText = new TextDecoder('ascii').decode(patched.bytes.slice(0x2000, 0x2100));
  assert.ok(patchedText.includes('\0ro.product.\0'), 'ro.product. prefix must stay intact');
  assert.ok(patchedText.includes('\0ro.vendor.product.model\0'), 'property keys untouched');
  assert.ok(patchedText.includes('\0ro.product.mod_device\0'), 'property keys untouched');
  assert.ok(patchedText.includes('\0MiCC9 Pro\0'));
  assert.ok(!patchedText.includes('\0Mi 9T Pro\0'));

  // Re-scanning an already-patched init containing "MiNote 1o" fixes it cleanly to "MiCC9 Pro"
  const typoScan = scanInitBinary(
    new Uint8Array([...new Uint8Array([0x7f, 0x45, 0x4c, 0x46]), ...new Uint8Array(60), ...new TextEncoder().encode('\0MiNote 1o\0')]),
    TUCANA_DEVICE_PROFILE,
    'init'
  );
  const typoEntry = typoScan.entries.find((e) => e.oldValue === 'MiNote 1o');
  assert.ok(typoEntry);
  assert.equal(typoEntry.newValue, 'MiCC9 Pro');
  assert.equal(typoEntry.enabled, true);

  // Verify build.prop catches ro.vendor.product.model & bluetooth.device.default_name
  const bpHits = buildSurgicalPlan(
    {
      ...PRELOADED_TARGET_USER_AUDIT,
      rawBuildProps: {
        vendor: 'ro.vendor.product.model=Mi 9T Pro\nbluetooth.device.default_name=Mi 9T Pro\n',
      },
    },
    proProfile,
    null
  );
  assert.ok(bpHits.some((h) => h.key === 'ro.vendor.product.model' && h.enabled));
  assert.ok(bpHits.some((h) => h.key === 'bluetooth.device.default_name' && h.enabled));
});

test('ARM64 BL→NOP scanner detects safe model call site, flags X0-used ctor as caution, and patches exact 4-byte NOP', () => {
  const img = new Uint8Array(0x2200);
  const dv = new DataView(img.buffer);

  // ELF64 LE AArch64 header
  img.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0], 0);
  dv.setUint16(18, 183, true); // EM_AARCH64
  dv.setBigUint64(32, 64n, true); // e_phoff
  dv.setUint16(54, 56, true); // e_phentsize
  dv.setUint16(56, 2, true); // e_phnum

  // PT_LOAD[0]: RX .text at 0x1000..0x1100
  dv.setUint32(64, 1, true);
  dv.setUint32(68, 5, true); // PF_R | PF_X
  dv.setBigUint64(72, 0x1000n, true);
  dv.setBigUint64(80, 0x1000n, true);
  dv.setBigUint64(96, 0x100n, true);

  // PT_LOAD[1]: R .rodata at 0x2000..0x2200
  const ph1 = 64 + 56;
  dv.setUint32(ph1, 1, true);
  dv.setUint32(ph1 + 4, 4, true); // PF_R
  dv.setBigUint64(ph1 + 8, 0x2000n, true);
  dv.setBigUint64(ph1 + 16, 0x2000n, true);
  dv.setBigUint64(ph1 + 32, 0x200n, true);

  const rodataStr = '\0Mi 9T Pro\0raphael\0';
  img.set(new TextEncoder().encode(rodataStr), 0x2000);
  const modelOff = 0x2001; // vaddr 0x2001

  const encodeAdrp = (rd: number, immPages: number) => {
    const imm21 = immPages & 0x1fffff;
    return (0x90000000 | ((imm21 & 0x3) << 29) | (((imm21 >>> 2) & 0x7ffff) << 5) | (rd & 0x1f)) >>> 0;
  };
  const encodeAddImm = (rd: number, rn: number, imm12: number) =>
    (0x91000000 | ((imm12 & 0xfff) << 10) | ((rn & 0x1f) << 5) | (rd & 0x1f)) >>> 0;
  const encodeBl = (fromVa: number, targetVa: number) => {
    const imm26 = ((targetVa - fromVa) >> 2) & 0x03ffffff;
    return (0x94000000 | imm26) >>> 0;
  };
  const encodeMovzW = (rd: number, imm16: number) =>
    (0x52800000 | ((imm16 & 0xffff) << 5) | (rd & 0x1f)) >>> 0;
  const encodeCbzX = (rt: number, immWords: number) =>
    (0xb4000000 | ((immWords & 0x7ffff) << 5) | (rt & 0x1f)) >>> 0;

  // Safe site #1: ADRP X1, page(0x2000) ; ADD X1, X1, 1 ; MOV W2, #1 ; BL 0x1080 ; ADRP X0, 0x2000
  dv.setUint32(0x1000, encodeAdrp(1, 1), true);
  dv.setUint32(0x1004, encodeAddImm(1, 1, modelOff & 0xfff), true);
  dv.setUint32(0x1008, encodeMovzW(2, 1), true);
  dv.setUint32(0x100c, encodeBl(0x100c, 0x1080), true);
  dv.setUint32(0x1010, encodeAdrp(0, 1), true); // harmless overwrite of X0

  // Caution site #2: ADRP X0, page(0x2000) ; ADD X0, X0, 1 ; BL 0x1090 ; CBZ X0, +4
  dv.setUint32(0x1020, encodeAdrp(0, 1), true);
  dv.setUint32(0x1024, encodeAddImm(0, 0, modelOff & 0xfff), true);
  dv.setUint32(0x1028, encodeBl(0x1028, 0x1090), true);
  dv.setUint32(0x102c, encodeCbzX(0, 4), true); // X0 read immediately after call!

  const scan = scanInitBinary(img, TUCANA_DEVICE_PROFILE, 'init');
  assert.equal(scan.nopEntries.length, 2, `Expected 2 BL sites, got ${scan.nopEntries.length}`);

  const safeSite = scan.nopEntries.find((e) => e.blOffset === 0x100c)!;
  const cautionSite = scan.nopEntries.find((e) => e.blOffset === 0x1028)!;
  assert.ok(safeSite && cautionSite);

  assert.equal(safeSite.refRisk, 'safe');
  assert.equal(safeSite.enabled, true);
  assert.equal(safeSite.argReg, 'X1');
  assert.equal(safeSite.targetString, 'Mi 9T Pro');
  assert.equal(safeSite.blTargetVa, '0x1080');

  assert.equal(cautionSite.refRisk, 'caution');
  assert.equal(cautionSite.enabled, false, 'BL whose X0 return is checked must stay unchecked');
  assert.match(cautionSite.safetyReason ?? '', /X0/i);

  // Hydration preserves safe=enabled, caution=disabled
  const hydrated = hydrateInitSlotSuggestions(
    [{ ...safeSite, enabled: false }, { ...cautionSite, enabled: true }],
    TUCANA_DEVICE_PROFILE
  );
  assert.equal(hydrated[0].enabled, true);
  assert.equal(hydrated[1].enabled, false);

  // selectActiveInitEntries in 'nop' mode picks only the safe BL site
  const active = selectActiveInitEntries('nop', scan.keyEntries, scan.entries, scan.nopEntries);
  assert.equal(active.length, 1);
  assert.equal(active[0].blOffset, 0x100c);

  // Patching writes exact ARM64 NOP (1f2003d5) without touching .rodata or caution site
  const patched = patchInitBinary(img, active);
  assert.equal(patched.bytes.byteLength, img.byteLength);
  assert.equal(patched.appliedEntries, 1);
  assert.equal(patched.replacedOccurrences, 1);

  const pdv = new DataView(patched.bytes.buffer);
  assert.equal(pdv.getUint32(0x100c, true), 0xd503201f); // 1f 20 03 d5 LE
  assert.equal(pdv.getUint32(0x1028, true), dv.getUint32(0x1028, true)); // untouched caution BL

  // "Mi 9T Pro" in .rodata stays 100% untouched (zero truncation; build.prop wins full name!)
  const roText = new TextDecoder('ascii').decode(patched.bytes.slice(0x2000, 0x2040));
  assert.ok(roText.includes('\0Mi 9T Pro\0'));

  // expectedHex mismatch guard aborts cleanly
  assert.throws(() =>
    patchInitBinary(img, [{ ...safeSite, expectedHex: 'deadbeef' }])
  );

  // Out-of-bounds / non-aligned offset guard aborts cleanly
  assert.throws(() =>
    patchInitBinary(img, [{ ...safeSite, blOffset: 0x100d }])
  );
  assert.throws(() =>
    patchInitBinary(img, [{ ...safeSite, blOffset: 0x2004 }])
  );
});

test('ARM64 MOVZ/MOVK SSO detector matches real Lunaris-AOSP 3.14 raphael opcodes and patches exact 8 instructions to tucana', () => {
  const buildImage = (includeLenTags: boolean) => {
    const img = new Uint8Array(0x2200);
    const dv = new DataView(img.buffer);

    // ELF64 LE AArch64 header
    img.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0], 0);
    dv.setUint16(18, 183, true); // EM_AARCH64
    dv.setBigUint64(32, 64n, true); // e_phoff
    dv.setUint16(54, 56, true); // e_phentsize
    dv.setUint16(56, 2, true); // e_phnum

    // PT_LOAD[0]: RX .text at 0x1000..0x1100
    dv.setUint32(64, 1, true);
    dv.setUint32(68, 5, true); // PF_R | PF_X
    dv.setBigUint64(72, 0x1000n, true);
    dv.setBigUint64(80, 0x1000n, true);
    dv.setBigUint64(96, 0x100n, true);

    // PT_LOAD[1]: R .rodata at 0x2000..0x2200
    const ph1 = 64 + 56;
    dv.setUint32(ph1, 1, true);
    dv.setUint32(ph1 + 4, 4, true); // PF_R
    dv.setBigUint64(ph1 + 8, 0x2000n, true);
    dv.setBigUint64(ph1 + 16, 0x2000n, true);
    dv.setBigUint64(ph1 + 32, 0x200n, true);

    // Exact instruction sequence from user's real /storage/emulated/0/AA-ROM-PORT/init (0x12bfa4..0x12bfc8)
    const seq: Array<[number, number]> = [
      [0x1004, includeLenTags ? 0x528001c8 : 0xd503201f], // MOVZ W8,  #0x000e (len=7)
      [0x1008, 0x39012268], // STRB W8, [X19, #0x48]
      [0x100c, includeLenTags ? 0x528001dc : 0xd503201f], // MOVZ W28, #0x000e (len=7 copy INDIA)
      [0x1010, 0x528c2e48], // MOVZ W8,  #0x6172 ("ra")
      [0x1014, 0x72ad0e08], // MOVK W8,  #0x6870, lsl#16 ("ph")
      [0x1018, 0xb8049268], // STUR W8, [X19, #0x49]
      [0x101c, 0x528c2e58], // MOVZ W24, #0x6172 ("ra" copy INDIA)
      [0x1020, 0x72ad0e18], // MOVK W24, #0x6870, lsl#16 ("ph" copy INDIA)
      [0x1024, 0x528c2d14], // MOVZ W20, #0x6168 ("ha")
      [0x1028, 0x72ad8cb4], // MOVK W20, #0x6c65, lsl#16 ("el")
      [0x102c, 0xb9004e74], // STR  W20, [X19, #0x4c]
    ];
    for (const [off, insn] of seq) {
      dv.setUint32(off, insn, true);
    }

    // Standalone Mi 9T Pro + untouched embedded fingerprint in .rodata
    const rodataStr =
      '\0Mi 9T Pro\0Xiaomi/raphael/raphael:11/RKQ1.200826.002/V12.5.2.0.RFKMIXM:user/release-keys\0';
    img.set(new TextEncoder().encode(rodataStr), 0x2000);
    return img;
  };

  // 1. Full real-hardware sequence with SSO length tags
  const img = buildImage(true);
  const scan = scanInitBinary(img, TUCANA_DEVICE_PROFILE, 'init');

  assert.equal(scan.isElf, true);
  assert.equal(scan.isArm64Elf, true);

  const modelEntry = scan.entries.find((e) => e.oldValue === 'Mi 9T Pro');
  const ssoEntry = scan.entries.find((e) => e.kind === 'arm64_sso');
  assert.ok(modelEntry, 'Expected standalone Mi 9T Pro entry');
  assert.ok(ssoEntry, 'Expected ARM64 MOVZ/MOVK arm64_sso entry for raphael');

  assert.equal(modelEntry.newValue, 'MiCC9 Pro');
  assert.equal(ssoEntry.oldValue, 'raphael');
  assert.equal(ssoEntry.newValue, 'tucana');
  assert.equal(ssoEntry.maxBytes, 7);
  assert.equal(ssoEntry.occurrences, 2); // GLOBAL + INDIA
  assert.equal(ssoEntry.refRisk, 'safe');
  assert.equal(ssoEntry.enabled, true);
  assert.equal(ssoEntry.insnEdits?.length, 8);

  const active = selectActiveInitEntries('replace', scan.keyEntries, scan.entries, scan.nopEntries);
  assert.equal(active.length, 2);

  const patched = patchInitBinary(img, active);
  assert.equal(patched.bytes.byteLength, img.byteLength);
  assert.equal(patched.appliedEntries, 2);

  // Verify byte-exact opcodes matching our verified Termux patch
  const pdv = new DataView(patched.bytes.buffer);
  assert.equal(pdv.getUint32(0x1004, true), 0x52800188); // MOVZ W8,  #0x000c
  assert.equal(pdv.getUint32(0x100c, true), 0x5280019c); // MOVZ W28, #0x000c
  assert.equal(pdv.getUint32(0x1010, true), 0x528eae88); // MOVZ W8,  #0x7574 ("tu")
  assert.equal(pdv.getUint32(0x1014, true), 0x72ac2c68); // MOVK W8,  #0x6163 ("ca")
  assert.equal(pdv.getUint32(0x101c, true), 0x528eae98); // MOVZ W24, #0x7574 ("tu")
  assert.equal(pdv.getUint32(0x1020, true), 0x72ac2c78); // MOVK W24, #0x6163 ("ca")
  assert.equal(pdv.getUint32(0x1024, true), 0x528dcc34); // MOVZ W20, #0x6e61 ("an")
  assert.equal(pdv.getUint32(0x1028, true), 0x72a00c34); // MOVK W20, #0x0061 ("a\0")
  // Untouched spacer stores
  assert.equal(pdv.getUint32(0x1008, true), 0x39012268);
  assert.equal(pdv.getUint32(0x1018, true), 0xb8049268);
  assert.equal(pdv.getUint32(0x102c, true), 0xb9004e74);

  // Verify MiCC9 Pro replaced & embedded fingerprint strictly untouched
  const roText = new TextDecoder('ascii').decode(patched.bytes.slice(0x2000, 0x2090));
  assert.ok(roText.includes('\0MiCC9 Pro\0'));
  assert.ok(roText.includes('Xiaomi/raphael/raphael:11/RKQ1.200826.002/V12.5.2.0.RFKMIXM:user/release-keys'));

  // 2. Tampered expectedHex aborts cleanly without mutating bytes
  const tamperedEdits = ssoEntry.insnEdits!.map((ed, idx) =>
    idx === 2 ? { ...ed, expectedHex: 'deadbeef' } : ed
  );
  assert.throws(() =>
    patchInitBinary(img, [{ ...ssoEntry, insnEdits: tamperedEdits }])
  );
  // Verify input buffer was not mutated
  assert.equal(new DataView(img.buffer).getUint32(0x1004, true), 0x528001c8);

  // 3. Missing 0x000e SSO length tag flags entry as caution & disabled by default
  const noLenImg = buildImage(false);
  const noLenScan = scanInitBinary(noLenImg, TUCANA_DEVICE_PROFILE, 'init');
  const noLenSso = noLenScan.entries.find((e) => e.kind === 'arm64_sso');
  assert.ok(noLenSso, 'Still detected when MOVZ/MOVK cluster exists');
  assert.equal(noLenSso.refRisk, 'caution');
  assert.equal(noLenSso.enabled, false);
});

test('ro.lunaris.maintainer (Who\'s to blame) is unlocked as optional cosmetic identity key and patches cleanly', () => {
  const hits = buildSurgicalPlan(PRELOADED_TARGET_USER_AUDIT, TUCANA_DEVICE_PROFILE, null);
  const maint = hits.find((h) => h.key === 'ro.lunaris.maintainer');
  assert.ok(maint, 'Expected ro.lunaris.maintainer in surgical plan');
  assert.equal(maint.zone, 'identity');
  assert.equal(maint.locked, false);
  assert.equal(maint.enabled, false);
  assert.equal(maint.currentValue, 'Chethan');

  const edited = hits.map((h) =>
    h.id === maint.id ? { ...h, enabled: true, customValue: 'Daniel' } : h
  );
  const { replacements } = buildPatchPayload(edited);
  assert.equal(replacements.system?.['ro.lunaris.maintainer'], 'Daniel');

  const orig = PRELOADED_TARGET_USER_AUDIT.rawBuildProps.system!;
  const patched = patchBuildPropContentExact(orig, replacements.system ?? {});
  assert.ok(patched.includes('ro.lunaris.maintainer=Daniel'));
  assert.ok(!patched.includes('ro.lunaris.maintainer=Chethan'));
  assert.equal(patched.split('\n').length, orig.split('\n').length);

  // When profile.maintainer is set in Sources -> Profil, it auto-proposes & auto-enables
  const hitsWithProfileMaint = buildSurgicalPlan(
    PRELOADED_TARGET_USER_AUDIT,
    { ...TUCANA_DEVICE_PROFILE, maintainer: 'Daniel' },
    null
  );
  const autoMaint = hitsWithProfileMaint.find((h) => h.key === 'ro.lunaris.maintainer');
  assert.ok(autoMaint);
  assert.equal(autoMaint.enabled, true);
  assert.equal(autoMaint.proposedValue, 'Daniel');
  assert.equal(autoMaint.valueSource, 'profile');
});
