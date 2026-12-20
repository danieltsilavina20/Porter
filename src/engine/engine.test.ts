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
  assert.equal(modelEntry.newValue, 'MiNote 10');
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
  assert.ok(patchedBody.includes('\0MiNote 10\0'));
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
  assert.equal(modelKey.enabled, true);
  assert.equal(brandKey.enabled, true);
  assert.equal(btKey.enabled, true);
  assert.equal(deviceKey.enabled, false, 'Non model/brand key must stay unchecked by default');

  const patched = patchInitBinary(img, scan.keyEntries);
  assert.equal(patched.bytes.byteLength, img.byteLength);
  const patchedRodata = new TextDecoder('ascii').decode(patched.bytes.slice(0x2000, 0x2100));
  assert.ok(patchedRodata.includes('\0ro.xroduct.model\0'));
  assert.ok(patchedRodata.includes('\0ro.xroduct.brand\0'));
  assert.ok(patchedRodata.includes('\0bluetooth.device.default_namx\0'));
  assert.ok(patchedRodata.includes('\0ro.product.device\0'), 'device key stays intact');
  assert.ok(patchedRodata.includes('\0ro.product.cpu.abi\0'), 'cpu.abi stays intact');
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
  assert.ok(scan.keyEntries.find((k) => k.oldValue === 'ro.vendor.product.model')?.enabled);
  assert.ok(scan.keyEntries.find((k) => k.oldValue === 'ro.product.mod_device')?.enabled);
  assert.equal(scan.keyEntries.find((k) => k.oldValue === 'model')?.enabled, true);

  // Compact suggestion for 9-byte "Mi 9T Pro" slot when profile is "Xiaomi Mi Note 10 Pro"
  const modelVal = scan.entries.find((e) => e.oldValue === 'Mi 9T Pro')!;
  assert.equal(modelVal.newValue, 'Note10Pro');

  const combined = selectActiveInitEntries('neutralize', scan.keyEntries, scan.entries);
  assert.ok(combined.some((e) => e.oldValue === 'ro.vendor.product.model'));
  assert.ok(combined.some((e) => e.oldValue === 'ro.product.mod_device'));
  assert.ok(combined.some((e) => e.oldValue === 'Mi 9T Pro' && e.newValue === 'Note10Pro'));

  const patched = patchInitBinary(img, combined);
  assert.equal(patched.bytes.byteLength, img.byteLength);
  const patchedText = new TextDecoder('ascii').decode(patched.bytes.slice(0x2000, 0x2100));
  assert.ok(patchedText.includes('\0ro.product.\0'), 'ro.product. prefix must stay intact');
  assert.ok(patchedText.includes('\0ro.xendor.product.model\0'));
  assert.ok(patchedText.includes('\0ro.xroduct.mod_device\0'));
  assert.ok(patchedText.includes('\0Note10Pro\0'));
  assert.ok(!patchedText.includes('\0Mi 9T Pro\0'));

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

