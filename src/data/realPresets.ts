import { DeviceProfile, TargetProjectData } from '../types/myporter';

/**
 * Exact verbatim sample files provided from a working Lunaris Android 16 (SDK 36.1)
 * raphael build.prop set (system, product, system_ext) — keeps every original comment,
 * blank line, and duplicate key intact so the user immediately sees the real diff workflow.
 */
export const REAL_RAPHAEL_SYSTEM_PROP = `####################################
# from generate-common-build-props
# These properties identify this partition image.
####################################
ro.product.system.brand=Xiaomi
ro.product.system.device=raphael
ro.product.system.manufacturer=Xiaomi
ro.product.system.model=Mi 9T Pro
ro.product.system.name=raphael
ro.system.product.cpu.abilist=arm64-v8a,armeabi-v7a,armeabi
ro.system.product.cpu.abilist32=armeabi-v7a,armeabi
ro.system.product.cpu.abilist64=arm64-v8a
ro.system.build.date=Wed Dec  9 13:30:24 UTC 2026
ro.system.build.date.utc=1796823024
ro.system.build.fingerprint=google/bluejay_beta/bluejay:CANARY/ZP11.261016.008/16754936:user/release-keys
ro.system.build.id=BP4A.251205.006
ro.system.build.tags=release-keys
ro.system.build.type=user
ro.system.build.version.incremental=1796823024
ro.system.build.version.release=16
ro.system.build.version.release_or_codename=16
ro.system.build.version.sdk=36
ro.system.build.version.sdk_full=36.1
####################################
# from gen_build_prop.py:generate_build_info
####################################
# begin build properties
ro.build.fingerprint=google/bluejay_beta/bluejay:CANARY/ZP11.261016.008/16754936:user/release-keys
ro.build.id=BP4A.251205.006
ro.build.display.id=BP4A.251205.006 release-keys
ro.build.version.incremental=1796823024
ro.build.version.sdk=36
ro.build.version.sdk_full=36.1
ro.build.version.preview_sdk=0
ro.build.version.preview_sdk_fingerprint=REL
ro.build.version.codename=REL
ro.build.version.all_codenames=REL
ro.build.version.known_codenames=Base,Base11,Cupcake,Donut,Eclair,Eclair01,EclairMr1,Froyo,Gingerbread,GingerbreadMr1,Honeycomb,HoneycombMr1,HoneycombMr2,IceCreamSandwich,IceCreamSandwichMr1,JellyBean,JellyBeanMr1,JellyBeanMr2,Kitkat,KitkatWatch,Lollipop,LollipopMr1,M,N,NMr1,O,OMr1,P,Q,R,S,Sv2,Tiramisu,UpsideDownCake,VanillaIceCream,Baklava
ro.build.version.release=16
ro.build.version.release_or_codename=16
ro.build.version.release_or_preview_display=16
ro.build.version.security_patch=2026-12-01
ro.build.version.base_os=
ro.build.version.min_supported_target_sdk=28
ro.build.date=Wed Dec  9 13:30:24 UTC 2026
ro.build.date.utc=1796823024
ro.build.type=user
ro.build.user=android-build
ro.build.host=r-ba66ca79fe6c0e24-xlre
ro.build.tags=release-keys
ro.build.flavor=raphael-user
ro.lineage.device=raphael
ro.lunaris.device=raphael
# ro.product.cpu.abi and ro.product.cpu.abi2 are obsolete,
# use ro.product.cpu.abilist instead.
ro.product.cpu.abi=arm64-v8a
ro.product.locale=en-US
ro.wifi.channels=
# Do not try to parse description or thumbprint
ro.build.description=raphael-user 11 RKQ1.200826.002 V12.5.2.0.RFKMIXM release-keys
# end build properties
####################################
# from device/xiaomi/sm8150-common/system.prop
####################################
# Audio
audio.offload.min.duration.secs=30
persist.vendor.audio.hac.enable=false
persist.vendor.audio_hal.dsp_bit_width_enforce_mode=24
# Camera
camera.disable_zsl_mode=true
vendor.camera.aux.packagelist=org.codeaurora.snapcam,com.android.camera,org.lineageos.aperture,org.lineageos.aperture.dev
# Charger
ro.charger.disable_init_blank=true
# CNE
persist.vendor.cne.feature=1
# Dalvik
dalvik.vm.dex2oat64.enabled=true
# Display
debug.gralloc.gfx_ubwc_disable=0
debug.sf.enable_hwc_vds=1
persist.vendor.color.matrix=2
# DPM
persist.vendor.dpm.feature=1
# Fwk detect
ro.vendor.qti.va_aosp.support=1
# IMS
persist.dbg.volte_avail_ovr=1
persist.dbg.vt_avail_ovr=1
persist.dbg.wfc_avail_ovr=1
# Netflix
ro.netflix.bsp_rev=Q855-16947-1
# Perf
ro.vendor.qti.core_ctl_max_cpu=4
ro.vendor.qti.core_ctl_min_cpu=2
# RmNet Data
persist.rmnet.data.enable=true
persist.data.wda.enable=true
persist.data.df.dl_mode=5
persist.data.df.ul_mode=5
persist.data.df.agg.dl_pkt=10
persist.data.df.agg.dl_size=4096
persist.data.df.mux_count=8
persist.data.df.iwlan_mux=9
persist.data.df.dev_name=rmnet_usb0
# SSR
persist.vendor.ssr.restart_level=ALL_ENABLE
# Zygote
persist.device_config.runtime_native.usap_pool_enabled=true
ro.zygote.disable_gl_preload=1
####################################
# from device/xiaomi/miuicamera/system.prop
####################################
# Google Lens
ro.com.google.lens.oem_camera_package=com.android.camera
# Framework allowlists
persist.vendor.camera.privapp.list=com.android.camera
####################################
# from variable ADDITIONAL_SYSTEM_PROPERTIES
####################################
ro.treble.enabled=true
ro.llndk.api_level=202504
ro.actionable_compatible_property.enabled=true
ro.postinstall.fstab.prefix=/system
ro.secure=1
security.perf_harden=1
ro.appcompat_override.ro.boot.verifiedbootstate=green
ro.adb.secure=1
ro.allow.mock.location=0
ro.debuggable=0
net.bt.name=Android
ro.force.debuggable=0
####################################
# from variable PRODUCT_SYSTEM_PROPERTIES
####################################
debug.atrace.tags.enableflags=0
persist.traced.enable=1
ro.surface_flinger.game_default_frame_rate_override=60
dalvik.vm.image-dex2oat-Xms=64m
dalvik.vm.image-dex2oat-Xmx=64m
dalvik.vm.dex2oat-Xms=64m
dalvik.vm.dex2oat-Xmx=512m
dalvik.vm.usejit=true
dalvik.vm.dexopt.secondary=true
dalvik.vm.dexopt.thermal-cutoff=2
dalvik.vm.appimageformat=lz4
ro.dalvik.vm.native.bridge=0
pm.dexopt.post-boot=verify
pm.dexopt.first-boot=verify
pm.dexopt.boot-after-ota=verify
pm.dexopt.boot-after-mainline-update=verify
pm.dexopt.install=speed-profile
pm.dexopt.install-fast=skip
pm.dexopt.install-bulk=speed-profile
pm.dexopt.install-bulk-secondary=verify
pm.dexopt.install-bulk-downgraded=verify
pm.dexopt.install-bulk-secondary-downgraded=verify
pm.dexopt.bg-dexopt=speed-profile
pm.dexopt.ab-ota=speed-profile
pm.dexopt.inactive=verify
pm.dexopt.cmdline=verify
pm.dexopt.shared=speed
dalvik.vm.dex2oat-resolve-startup-strings=true
dalvik.vm.dex2oat-max-image-block-size=524288
dalvik.vm.minidebuginfo=true
dalvik.vm.dex2oat-minidebuginfo=true
dalvik.vm.madvise.vdexfile.size=104857600
dalvik.vm.madvise.odexfile.size=104857600
dalvik.vm.usap_pool_enabled=false
dalvik.vm.usap_refill_threshold=1
dalvik.vm.usap_pool_size_max=3
dalvik.vm.usap_pool_size_min=1
dalvik.vm.usap_pool_refill_delay_ms=3000
dalvik.vm.useartservice=true
dalvik.vm.enable_pr_dexopt=true
ro.cp_system_other_odex=1
ro.apex.updatable=true
ro.custom.blur.enable=true
persist.sysui.disableBlur=false
ro.surface_flinger.supports_background_blur=1
persist.sys.default_launcher=0
persist.sys.quickswitch_pixel_shipped=1
apexd.config.compressed_apex=true
####################################
# from variable PRODUCT_SYSTEM_DEFAULT_PROPERTIES
####################################
ro.lunaris.maintainer=Chethan
####################################
# Adding footer from :applied_backported_fixes
# with path out/soong/.intermediates/build/make/backported_fixes/applied_backported_fixes/gen/applied_backported_fixes.prop
####################################
# The following backported fixes have been applied
# https://issuetracker.google.com/issues/350037023 with alias 1
# https://issuetracker.google.com/issues/385124056 with alias 4
ro.build.backported_fixes.alias_bitset.long_list=18
# end of file
`;

export const REAL_RAPHAEL_PRODUCT_PROP = `####################################
# from generate-common-build-props
# These properties identify this partition image.
####################################
ro.product.product.brand=Xiaomi
ro.product.product.device=raphael
ro.product.product.manufacturer=Xiaomi
ro.product.product.model=Mi 9T Pro
ro.product.product.name=raphael
ro.product.build.date=Wed Dec  9 13:30:24 UTC 2026
ro.product.build.date.utc=1796823024
ro.product.build.fingerprint=google/bluejay_beta/bluejay:CANARY/ZP11.261016.008/16754936:user/release-keys
ro.product.build.id=BP4A.251205.006
ro.product.build.tags=release-keys
ro.product.build.type=user
ro.product.build.version.incremental=1796823024
ro.product.build.version.release=16
ro.product.build.version.release_or_codename=16
ro.product.build.version.sdk=36
ro.product.build.version.sdk_full=36.1
####################################
# from gen_build_prop.py:generate_build_info
####################################
# begin build properties
ro.build.fingerprint=google/bluejay_beta/bluejay:CANARY/ZP11.261016.008/16754936:user/release-keys
ro.build.id=BP4A.251205.006
ro.build.display.id=BP4A.251205.006 release-keys
ro.build.version.incremental=1796823024
ro.build.version.sdk=36
ro.build.version.sdk_full=36.1
ro.build.version.preview_sdk=0
ro.build.version.preview_sdk_fingerprint=REL
ro.build.version.codename=REL
ro.build.version.all_codenames=REL
ro.build.version.known_codenames=Base,Base11,Cupcake,Donut,Eclair,Eclair01,EclairMr1,Froyo,Gingerbread,GingerbreadMr1,Honeycomb,HoneycombMr1,HoneycombMr2,IceCreamSandwich,IceCreamSandwichMr1,JellyBean,JellyBeanMr1,JellyBeanMr2,Kitkat,KitkatWatch,Lollipop,LollipopMr1,M,N,NMr1,O,OMr1,P,Q,R,S,Sv2,Tiramisu,UpsideDownCake,VanillaIceCream,Baklava
ro.build.version.release=16
ro.build.version.release_or_codename=16
ro.build.version.release_or_preview_display=16
ro.build.version.security_patch=2026-12-01
ro.build.version.base_os=
ro.build.version.min_supported_target_sdk=28
ro.build.date=Wed Dec  9 13:30:24 UTC 2026
ro.build.date.utc=1796823024
ro.build.type=user
ro.build.user=android-build
ro.build.host=r-ba66ca79fe6c0e24-xlre
ro.build.tags=release-keys
ro.build.flavor=raphael-user
ro.lineage.device=raphael
ro.lunaris.device=raphael
# ro.product.cpu.abi and ro.product.cpu.abi2 are obsolete,
# use ro.product.cpu.abilist instead.
ro.product.cpu.abi=arm64-v8a
ro.product.locale=en-US
ro.wifi.channels=
# Do not try to parse description or thumbprint
ro.build.description=raphael-user 11 RKQ1.200826.002 V12.5.2.0.RFKMIXM release-keys
# end build properties
####################################
# from device/xiaomi/sm8150-common/product.prop
####################################
# Audio
ro.config.media_vol_steps=25
ro.config.vc_call_vol_steps=10
ro.config.ring_vol_steps=15
ro.config.notification_vol_steps=15
ro.config.alarm_vol_steps=15
# eBPF
ro.bpf.kver_override=5.10.239
####################################
# from variable ADDITIONAL_PRODUCT_PROPERTIES
####################################
dalvik.vm.systemservercompilerfilter=speed-profile
ro.product.build.16k_page.enabled=false
ro.product.page_size=4096
ro.build.characteristics=default
ro.product.cpu.pagesize.max=4096
ro.dalvik.vm.enable_uffd_gc=true
####################################
# from variable PRODUCT_PRODUCT_PROPERTIES
####################################
persist.wm.extensions.enabled=true
dalvik.vm.debug.alloc=0
ro.url.legal=http://www.google.com/intl/%s/mobile/android/basic/phone-legal.html
ro.url.legal.android_privacy=http://www.google.com/intl/%s/mobile/android/basic/privacy.html
ro.error.receiver.system.apps=com.google.android.gms
ro.setupwizard.enterprise_mode=1
ro.atrace.core.services=com.google.android.gms,com.google.android.gms.ui,com.google.android.gms.persistent
ro.setupwizard.rotation_locked=true
ro.com.google.ime.theme_id=5
ro.opa.eligible_device=true
ro.com.android.wifi-watchlist=GoogleGuest
ro.setupwizard.network_required=false
ro.setupwizard.gservices_delay=-1
ro.setupwizard.mode=OPTIONAL
setupwizard.feature.predeferred_enabled=false
drm.service.enabled=true
persist.sys.dun.override=0
persist.sys.disable_rescue=true
ro.input.video_enabled=false
is_expressive_design_enabled=true
pm.dexopt.downgrade_after_inactive_days=10
dalvik.vm.enable_pr_dexopt=true
dalvik.vm.finalizer-timeout-ms=40000
dalvik.vm.ps-min-first-save-ms=150000
audio.safemedia.bypass=1
persist.sys.display_refresh_rates_list=
persist.sys.battery_bypass_supported=false
persist.sys.hbmservice_file=/sys/class/backlight/panel0-backlight/hbm_mode
persist.display.reality.engine.enabled=false
persist.display.color.advanced.enabled=false
persist.sys.udfps.custom=true
ro.surface_flinger.uclamp.min=135
persist.sys.ax_emoji_style=android
ro.com.google.clientidbase=android-xiaomi
persist.sys.strictmode.disable=true
ro.control_privapp_permissions=enforce
debug.graphics.game_default_frame_rate.disabled=true
ro.storage_manager.enabled=true
dalvik.vm.launchercompilerfilter=speed
dalvik.vm.systemuicompilerfilter=speed
ro.lunaris.build.version=3.14
ro.lunaris.display.version=v3.14-20261209
ro.lunaris.version=16.0
ro.lunaris.package.type=GMS-OFFICIAL
persist.sys.with_google_apps=true
ro.opa.eligible_device=true
ro.setupwizard.enterprise_mode=1
ro.setupwizard.esim_cid_ignore=00000001
setupwizard.feature.baseline_setupwizard_enabled=true
setupwizard.feature.day_night_mode_enabled=true
setupwizard.feature.default_locale_enhancement_enabled=true
setupwizard.feature.device_info_icon_enabled=true
setupwizard.feature.enable_gil=
setupwizard.feature.enable_gil_logging=true
setupwizard.feature.enable_minors_setup_flow=true
setupwizard.feature.enable_parental_notice_activity=true
setupwizard.feature.enable_parental_setup=true
setupwizard.feature.enhanced_setup_design_metrics=true
setupwizard.feature.is_suw_onboarding_contract_enabled=true
setupwizard.feature.joined_up_loading=true
setupwizard.feature.locale_agnostic_enabled=true
setupwizard.feature.enable_quick_start_flow=true
setupwizard.feature.enable_restore_anytime=true
setupwizard.feature.enable_wifi_tracker=true
setupwizard.feature.lifecycle_refactoring=true
setupwizard.feature.notification_refactoring=true
setupwizard.feature.portal_notification=true
setupwizard.feature.provisioning_profile_mode=true
setupwizard.theme=glif_expressive
ro.config.ringtone=Your_new_adventure.ogg
ro.config.notification_sound=Eureka.ogg
ro.config.alarm_alert=Fresh_start.ogg
ro.lineagelegal.url=https://lineageos.org/legal
media.recorder.show_manufacturer_and_model=true
ro.support_one_handed_mode=true
net.tethering.noprovisioning=true
ro.com.android.mobiledata=false
dalvik.vm.heapstartsize=16m
dalvik.vm.heapgrowthlimit=256m
dalvik.vm.heapsize=512m
dalvik.vm.heaptargetutilization=0.5
dalvik.vm.heapminfree=8m
dalvik.vm.heapmaxfree=32m
dalvik.vm.madvise.vdexfile.size=31457280
dalvik.vm.madvise.odexfile.size=31457280
dalvik.vm.madvise.artfile.size=0
ro.lmk.medium=700
# end of file
`;

export const REAL_RAPHAEL_SYSTEM_EXT_PROP = `####################################
# from generate-common-build-props
# These properties identify this partition image.
####################################
ro.product.system_ext.brand=Xiaomi
ro.product.system_ext.device=raphael
ro.product.system_ext.manufacturer=Xiaomi
ro.product.system_ext.model=Mi 9T Pro
ro.product.system_ext.name=raphael
ro.system_ext.build.date=Wed Dec  9 13:30:24 UTC 2026
ro.system_ext.build.date.utc=1796823024
ro.system_ext.build.fingerprint=google/bluejay_beta/bluejay:CANARY/ZP11.261016.008/16754936:user/release-keys
ro.system_ext.build.id=BP4A.251205.006
ro.system_ext.build.tags=release-keys
ro.system_ext.build.type=user
ro.system_ext.build.version.incremental=1796823024
ro.system_ext.build.version.release=16
ro.system_ext.build.version.release_or_codename=16
ro.system_ext.build.version.sdk=36
ro.system_ext.build.version.sdk_full=36.1
####################################
# from variable PRODUCT_SYSTEM_EXT_PROPERTIES
####################################
dalvik.vm.dex2oat64.enabled=true
ro.face.sense_service=true
ro.adb.secure=1
# end of file
`;

export const REAL_RAPHAEL_SYSTEM_DLKM_PROP = `####################################
# from generate-common-build-props
# These properties identify this partition image.
####################################
ro.product.system_dlkm.brand=Xiaomi
ro.product.system_dlkm.device=raphael
ro.product.system_dlkm.manufacturer=Xiaomi
ro.product.system_dlkm.model=Mi 9T Pro
ro.product.system_dlkm.name=raphael
ro.system_dlkm.build.date=Wed Dec  9 13:30:24 UTC 2026
ro.system_dlkm.build.date.utc=1796823024
ro.system_dlkm.build.fingerprint=google/bluejay_beta/bluejay:CANARY/ZP11.261016.008/16754936:user/release-keys
ro.system_dlkm.build.id=BP4A.251205.006
ro.system_dlkm.build.tags=release-keys
ro.system_dlkm.build.type=user
ro.system_dlkm.build.version.incremental=1796823024
ro.system_dlkm.build.version.release=16
ro.system_dlkm.build.version.release_or_codename=16
ro.system_dlkm.build.version.sdk=36
ro.system_dlkm.build.version.sdk_full=36.1
# end of file
`;

export const PRELOADED_TARGET_RAPHAEL: TargetProjectData = {
  id: 'target-lunaris-raphael',
  name: 'Lunaris A16 — raphael (4 partitions réelles)',
  path: '/exemple/Lunaris_A16_raphael',
  sourceType: 'preset',
  rawBuildProps: {
    system: REAL_RAPHAEL_SYSTEM_PROP,
    product: REAL_RAPHAEL_PRODUCT_PROP,
    system_ext: REAL_RAPHAEL_SYSTEM_EXT_PROP,
    system_dlkm: REAL_RAPHAEL_SYSTEM_DLKM_PROP,
  },
  buildPropPaths: {
    system: 'system/system/build.prop',
    product: 'product/etc/build.prop',
    system_ext: 'system_ext/etc/build.prop',
    system_dlkm: 'system_dlkm/etc/build.prop',
  },
  libinitInfo: {
    detected: true,
    binaryPath: '/system/bin/init',
    foundStrings: ['Mi 9T Pro', 'V12.5.2.0.RFKMIXM'],
    hasOverrides: true,
  },
  importedAt: new Date().toISOString(),
};

/**
 * Exact 4-partition audit state sent by the user after patching system/product/system_ext:
 * system, product, system_ext already say tucana / Mi Note 10, while system_dlkm is STILL
 * raphael / Mi 9T Pro!
 */
export const PRELOADED_TARGET_USER_AUDIT: TargetProjectData = {
  id: 'target-lunaris-audit',
  name: 'Lunaris A16 — votre audit actuel (4 partitions)',
  path: '/audit/Lunaris_A16_tucana_partiel',
  sourceType: 'preset',
  rawBuildProps: {
    system: REAL_RAPHAEL_SYSTEM_PROP
      .replace(/^ro\.product\.system\.device=raphael$/m, 'ro.product.system.device=tucana')
      .replace(/^ro\.product\.system\.model=Mi 9T Pro$/m, 'ro.product.system.model=Mi Note 10')
      .replace(/^ro\.product\.system\.name=raphael$/m, 'ro.product.system.name=tucana')
      .replace(/^ro\.build\.flavor=raphael-user$/m, 'ro.build.flavor=tucana-user')
      .replace(/^ro\.lineage\.device=raphael$/m, 'ro.lineage.device=tucana')
      .replace(/^ro\.lunaris\.device=raphael$/m, 'ro.lunaris.device=tucana'),
    product: REAL_RAPHAEL_PRODUCT_PROP
      .replace(/^ro\.product\.product\.device=raphael$/m, 'ro.product.product.device=tucana')
      .replace(/^ro\.product\.product\.model=Mi 9T Pro$/m, 'ro.product.product.model=Mi Note 10')
      .replace(/^ro\.product\.product\.name=raphael$/m, 'ro.product.product.name=tucana')
      .replace(/^ro\.build\.flavor=raphael-user$/m, 'ro.build.flavor=tucana-user')
      .replace(/^ro\.lineage\.device=raphael$/m, 'ro.lineage.device=tucana')
      .replace(/^ro\.lunaris\.device=raphael$/m, 'ro.lunaris.device=tucana'),
    system_ext: REAL_RAPHAEL_SYSTEM_EXT_PROP
      .replace(/^ro\.product\.system_ext\.device=raphael$/m, 'ro.product.system_ext.device=tucana')
      .replace(/^ro\.product\.system_ext\.model=Mi 9T Pro$/m, 'ro.product.system_ext.model=Mi Note 10')
      .replace(/^ro\.product\.system_ext\.name=raphael$/m, 'ro.product.system_ext.name=tucana'),
    system_dlkm: REAL_RAPHAEL_SYSTEM_DLKM_PROP,
  },
  buildPropPaths: {
    system: 'system/system/build.prop',
    product: 'product/etc/build.prop',
    system_ext: 'system_ext/etc/build.prop',
    system_dlkm: 'system_dlkm/etc/build.prop',
  },
  libinitInfo: {
    detected: true,
    binaryPath: '/system/bin/init',
    foundStrings: ['Mi 9T Pro', 'V12.5.2.0.RFKMIXM'],
    hasOverrides: true,
  },
  importedAt: new Date().toISOString(),
};

/**
 * Real verified essential data from:
 * - android_device_xiaomi_tucana-16.2 (tree provided by user)
 * - https://github.com/LineageOS/android_device_xiaomi_tucana
 * - https://github.com/LineageOS/android_device_xiaomi_sm6150-common
 * - Official MIUI 13 Global final baseline (V13.0.2.0.RFDMIXM)
 */
export const TUCANA_DEVICE_PROFILE: DeviceProfile = {
  id: 'preset-xiaomi-tucana',
  sourceType: 'preset',
  sourceLabel: 'Profil intégré (tucana-16.2 + sm6150-common)',
  sourceUrl: 'https://github.com/LineageOS/android_device_xiaomi_tucana',
  commonTreeRepo: 'android_device_xiaomi_sm6150-common',
  treeBranch: '16.2',
  detectedTrees: ['android_device_xiaomi_tucana-16.2'],
  settingsOverlays: ['overlay/packages/apps/Settings/res/values/lunaris_strings.xml'],
  rroOverlays: ['TucanaWifiOverlay'],
  codename: 'tucana',
  brand: 'Xiaomi',
  manufacturer: 'Xiaomi',
  model: 'Mi Note 10',
  marketName: 'Mi Note 10',
  modelCode: 'M1910F4G',
  flavor: 'tucana-user',
  socPlatform: 'sm6150 / sm7150',
  socMarketing: 'Snapdragon 730G',
  buildDescription: 'tucana-user 11 RKQ1.200826.002 V13.0.2.0.RFDMIXM release-keys',
  netflixBspRev: 'Q6150-17263-1',
  lcdDensity: '440',
  screenSpec: '1080 × 2340 · AMOLED 6,47" (~398 ppi)',
  androidBaseVersion: '11 (MIUI 13 Global · V13.0.2.0.RFDMIXM)',
  extractedProps: {
    'ro.product.device': 'tucana',
    'ro.product.model': 'Mi Note 10',
    'ro.product.name': 'tucana',
    'ro.product.brand': 'Xiaomi',
    'ro.product.manufacturer': 'Xiaomi',
    'ro.product.marketname': 'Mi Note 10',
    'ro.build.flavor': 'tucana-user',
    'ro.build.description': 'tucana-user 11 RKQ1.200826.002 V13.0.2.0.RFDMIXM release-keys',
    'ro.netflix.bsp_rev': 'Q6150-17263-1',
    'ro.sf.lcd_density': '440',
  },
  notes: [
    'Arbre repéré : android_device_xiaomi_tucana-16.2 (dépendance sm6150-common).',
    'Overlay Settings repéré : overlay/packages/apps/Settings/res/values/lunaris_strings.xml — contrôle directement « À propos du téléphone » sur Lunaris.',
    'RRO Overlay détecté : TucanaWifiOverlay.',
    'Propriété Netflix BSP issue de sm6150-common/system.prop : Q6150-17263-1 (différente de raphael / Q855-16947-1).',
    'Dernier firmware officiel Xiaomi : MIUI 13 Android 11 (V13.0.2.0.RFDMIXM Global · M1910F4G).',
  ],
  updatedAt: new Date().toISOString(),
};
