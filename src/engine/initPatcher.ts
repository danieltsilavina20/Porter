import {
  DeviceProfile,
  InitPatchCategory,
  InitPatchEntry,
  InitScanResult,
} from '../types/myporter';

const ELF_MAGIC = [0x7f, 0x45, 0x4c, 0x46] as const;
const ELF_HEADER_MIN_GUARD = 64;
const EM_AARCH64 = 183;
const PT_LOAD = 1;
const PF_X = 1;
const PF_R = 4;

const MIUI_VERSION_RE = /V\d+\.\d+\.\d+\.\d+\.[A-Z]{7}/g;

const STANDALONE_CODENAME_CANDIDATES = ['raphael', 'raphaelin', 'davinci', 'davinciin'] as const;
const STANDALONE_MODEL_CANDIDATES = [
  'Mi 9T Pro',
  'Mi 9T',
  'Redmi K20 Pro',
  'Redmi K20',
] as const;

const PROTECTED_INIT_KEYS_RE =
  /cpu|first_api_level|property_source_order|version\.sdk|vndk|setupwizard|persist\.sys\.pif|selinux|security_patch/i;

const LIBINIT_NAMESPACES = [
  '',
  'system.',
  'product.',
  'system_ext.',
  'system_dlkm.',
  'vendor.',
  'vendor_dlkm.',
  'odm.',
  'odm_dlkm.',
  'bootimage.',
] as const;

interface KeySpec {
  oldKey: string;
  newKey: string;
  category: Exclude<InitPatchCategory, 'value_replace'>;
  label: string;
  defaultSafeOnly?: boolean;
  maxAutoRefs?: number;
}

function buildLibinitKeySpecs(): KeySpec[] {
  const specs: KeySpec[] = [];
  const seen = new Set<string>();
  const add = (spec: KeySpec) => {
    if (seen.has(spec.oldKey) || PROTECTED_INIT_KEYS_RE.test(spec.oldKey)) return;
    seen.add(spec.oldKey);
    specs.push(spec);
  };

  // Tier 1: Model & Brand (user's exact priority — checked by default when ref-safe!)
  for (const ns of LIBINIT_NAMESPACES) {
    add({
      oldKey: `ro.product.${ns}model`,
      newKey: `ro.xroduct.${ns}model`,
      category: 'model_brand',
      label: `Empêche libinit d’écraser le modèle (${ns ? ns.slice(0, -1) : 'global'}) — votre build.prop gagne.`,
    });
    add({
      oldKey: `ro.product.${ns}marketname`,
      newKey: `ro.xroduct.${ns}marketname`,
      category: 'model_brand',
      label: `Empêche libinit d’écraser le nom commercial (${ns ? ns.slice(0, -1) : 'global'}).`,
    });
    add({
      oldKey: `ro.product.${ns}brand`,
      newKey: `ro.xroduct.${ns}brand`,
      category: 'model_brand',
      label: `Empêche libinit d’écraser la marque (${ns ? ns.slice(0, -1) : 'global'}).`,
    });
    add({
      oldKey: `ro.product.${ns}manufacturer`,
      newKey: `ro.xroduct.${ns}manufacturer`,
      category: 'model_brand',
      label: `Empêche libinit d’écraser le fabricant (${ns ? ns.slice(0, -1) : 'global'}).`,
    });
  }

  // Additional vendor/odm/device_name keys seen in Xiaomi/LineageOS libinit
  for (const [oldKey, newKey, label] of [
    ['ro.vendor.product.model', 'ro.xendor.product.model', 'Empêche libinit d’écraser le modèle vendor.'],
    ['ro.vendor.product.marketname', 'ro.xendor.product.marketname', 'Empêche libinit d’écraser le marketname vendor.'],
    ['ro.vendor.product.brand', 'ro.xendor.product.brand', 'Empêche libinit d’écraser la marque vendor.'],
    ['ro.vendor.product.manufacturer', 'ro.xendor.product.manufacturer', 'Empêche libinit d’écraser le fabricant vendor.'],
    ['ro.odm.product.model', 'ro.xdm.product.model', 'Empêche libinit d’écraser le modèle odm.'],
    ['ro.odm.product.marketname', 'ro.xdm.product.marketname', 'Empêche libinit d’écraser le marketname odm.'],
    ['ro.odm.product.brand', 'ro.xdm.product.brand', 'Empêche libinit d’écraser la marque odm.'],
    ['ro.odm.product.manufacturer', 'ro.xdm.product.manufacturer', 'Empêche libinit d’écraser le fabricant odm.'],
    ['ro.product.mod_device', 'ro.xroduct.mod_device', 'Empêche libinit de forcer mod_device (ex. raphael_global).'],
    ['ro.product.system.device_name', 'ro.xroduct.system.device_name', 'Empêche libinit d’écraser device_name système.'],
    ['ro.product.device_name', 'ro.xroduct.device_name', 'Empêche libinit d’écraser device_name global.'],
    ['persist.sys.device_name', 'persist.sys.device_namx', 'Empêche libinit d’écraser persist.sys.device_name.'],
  ] as const) {
    add({ oldKey, newKey, category: 'model_brand', label });
  }

  // Dynamic C++ suffixes commonly concatenated with "ro.product." + source
  add({
    oldKey: '.marketname',
    newKey: '.marketnamx',
    category: 'model_brand',
    label: 'Suffixe dynamique libinit pour marketname — laisse build.prop définir le nom commercial.',
    defaultSafeOnly: true,
    maxAutoRefs: 2,
  });
  add({
    oldKey: '.model',
    newKey: '.modex',
    category: 'model_brand',
    label: 'Suffixe dynamique libinit pour model — à n’activer que si peu référencé dans init.',
    defaultSafeOnly: true,
    maxAutoRefs: 2,
  });
  add({
    oldKey: '.brand',
    newKey: '.branx',
    category: 'model_brand',
    label: 'Suffixe dynamique libinit pour brand — à n’activer que si peu référencé dans init.',
    defaultSafeOnly: true,
    maxAutoRefs: 2,
  });
  add({
    oldKey: '.manufacturer',
    newKey: '.manufacturex',
    category: 'model_brand',
    label: 'Suffixe dynamique libinit pour manufacturer.',
    defaultSafeOnly: true,
    maxAutoRefs: 2,
  });

  // Un-dotted keys emitted by set_ro_build_prop("marketname"/"model", ...) in LineageOS libinit.
  // Never add "ro.product." (shared with ro.product.cpu.abi).
  add({
    oldKey: 'marketname',
    newKey: 'marketnamx',
    category: 'model_brand',
    label: 'Clé set_ro_build_prop("marketname", …) — laisse build.prop définir le nom commercial.',
    defaultSafeOnly: true,
    maxAutoRefs: 2,
  });
  add({
    oldKey: 'model',
    newKey: 'modex',
    category: 'model_brand',
    label: 'Clé set_ro_build_prop("model", …) — activée automatiquement uniquement si 1 seule réf. ARM64.',
    defaultSafeOnly: true,
    maxAutoRefs: 1,
  });
  add({
    oldKey: 'brand',
    newKey: 'branx',
    category: 'model_brand',
    label: 'Clé set_ro_build_prop("brand", …) — activée automatiquement uniquement si 1 seule réf. ARM64.',
    defaultSafeOnly: true,
    maxAutoRefs: 1,
  });
  add({
    oldKey: 'manufacturer',
    newKey: 'manufacturex',
    category: 'model_brand',
    label: 'Clé set_ro_build_prop("manufacturer", …) — activée automatiquement uniquement si 1 seule réf. ARM64.',
    defaultSafeOnly: true,
    maxAutoRefs: 1,
  });

  add({
    oldKey: 'bluetooth.device.default_name',
    newKey: 'bluetooth.device.default_namx',
    category: 'model_brand',
    label: 'Nom Bluetooth par défaut codé dans libinit — laisse build.prop / Paramètres décider.',
  });
  add({
    oldKey: 'vendor.usb.product_string',
    newKey: 'vendor.usb.product_strinx',
    category: 'model_brand',
    label: 'Nom USB codé dans libinit — laisse build.prop / Paramètres décider.',
  });

  // Tier 2: Other identity keys (UNCHECKED by default — user chose model & brand focus!)
  for (const ns of LIBINIT_NAMESPACES) {
    add({
      oldKey: `ro.product.${ns}device`,
      newKey: `ro.xroduct.${ns}device`,
      category: 'other_identity',
      label: `Optionnel : laisse build.prop définir device (${ns ? ns.slice(0, -1) : 'global'}).`,
      defaultSafeOnly: true,
    });
    add({
      oldKey: `ro.product.${ns}name`,
      newKey: `ro.xroduct.${ns}name`,
      category: 'other_identity',
      label: `Optionnel : laisse build.prop définir name (${ns ? ns.slice(0, -1) : 'global'}).`,
      defaultSafeOnly: true,
    });
  }
  add({
    oldKey: 'ro.build.product',
    newKey: 'ro.xuild.product',
    category: 'other_identity',
    label: 'Optionnel : laisse build.prop définir ro.build.product.',
    defaultSafeOnly: true,
  });
  add({
    oldKey: 'ro.build.flavor',
    newKey: 'ro.xuild.flavor',
    category: 'other_identity',
    label: 'Optionnel : laisse build.prop définir ro.build.flavor.',
    defaultSafeOnly: true,
  });
  add({
    oldKey: 'ro.build.description',
    newKey: 'ro.xuild.description',
    category: 'other_identity',
    label: 'Optionnel : laisse build.prop définir ro.build.description.',
    defaultSafeOnly: true,
  });
  add({
    oldKey: 'ro.lineage.device',
    newKey: 'ro.xineage.device',
    category: 'other_identity',
    label: 'Optionnel : laisse build.prop définir ro.lineage.device.',
    defaultSafeOnly: true,
  });
  add({
    oldKey: 'ro.lunaris.device',
    newKey: 'ro.xunaris.device',
    category: 'other_identity',
    label: 'Optionnel : laisse build.prop définir ro.lunaris.device.',
    defaultSafeOnly: true,
  });
  return specs;
}

const LIBINIT_KEY_SPECS = buildLibinitKeySpecs();

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('ascii', { fatal: false });

export function byteLengthUtf8(value: string): number {
  return utf8Encoder.encode(value).byteLength;
}

export function isValidElfHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < ELF_HEADER_MIN_GUARD) return false;
  return (
    bytes[0] === ELF_MAGIC[0] &&
    bytes[1] === ELF_MAGIC[1] &&
    bytes[2] === ELF_MAGIC[2] &&
    bytes[3] === ELF_MAGIC[3]
  );
}

interface PtLoadSegment {
  offset: number;
  vaddr: number;
  filesz: number;
  flags: number;
}

interface Elf64Info {
  isElf64LE: boolean;
  isArm64: boolean;
  loads: PtLoadSegment[];
}

function parseElf64Info(bytes: Uint8Array): Elf64Info {
  if (!isValidElfHeader(bytes)) {
    return { isElf64LE: false, isArm64: false, loads: [] };
  }
  const elfClass = bytes[4]; // 2 = ELF64
  const elfData = bytes[5]; // 1 = little-endian
  if (elfClass !== 2 || elfData !== 1) {
    return { isElf64LE: false, isArm64: false, loads: [] };
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eMachine = dv.getUint16(18, true);
  const ePhoff = Number(dv.getBigUint64(32, true));
  const ePhentsize = dv.getUint16(54, true);
  const ePhnum = dv.getUint16(56, true);
  const loads: PtLoadSegment[] = [];

  if (ePhentsize >= 56 && ePhoff > 0 && ePhnum > 0) {
    for (let i = 0; i < ePhnum; i++) {
      const base = ePhoff + i * ePhentsize;
      if (base + 56 > bytes.byteLength) break;
      const pType = dv.getUint32(base, true);
      if (pType !== PT_LOAD) continue;
      const pFlags = dv.getUint32(base + 4, true);
      const pOffset = Number(dv.getBigUint64(base + 8, true));
      const pVaddr = Number(dv.getBigUint64(base + 16, true));
      const pFilesz = Number(dv.getBigUint64(base + 32, true));
      if (pFilesz > 0 && pOffset >= 0 && pOffset + pFilesz <= bytes.byteLength) {
        loads.push({ offset: pOffset, vaddr: pVaddr, filesz: pFilesz, flags: pFlags });
      }
    }
  }

  return {
    isElf64LE: true,
    isArm64: eMachine === EM_AARCH64,
    loads,
  };
}

function fileOffsetToVaddr(loads: PtLoadSegment[], fileOffset: number): number | null {
  for (const seg of loads) {
    if (fileOffset >= seg.offset && fileOffset < seg.offset + seg.filesz) {
      return seg.vaddr + (fileOffset - seg.offset);
    }
  }
  return null;
}

/**
 * Counts AArch64 PC-relative references (ADRP+ADD, ADR) inside executable PT_LOAD
 * segments plus exact 64-bit pointer references in non-exec readable PT_LOAD segments.
 * Runs in a single pass over the binary for all target virtual addresses at once.
 */
function countArm64ReferencesForVaddrs(
  bytes: Uint8Array,
  loads: PtLoadSegment[],
  targetVaddrs: number[]
): Map<number, number> {
  const counts = new Map<number, number>();
  if (targetVaddrs.length === 0) return counts;

  const targetSet = new Set<number>(targetVaddrs);
  for (const va of targetVaddrs) counts.set(va, 0);

  const targetPages = new Set<number>();
  for (const va of targetVaddrs) {
    targetPages.add(Math.floor(va / 4096) * 4096);
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  for (const seg of loads) {
    if ((seg.flags & PF_X) !== 0) {
      // Track last ADRP result page per register (0..30)
      const regPage = new Array<number | null>(32).fill(null);
      const end = seg.offset + seg.filesz - 4;
      for (let off = seg.offset; off <= end; off += 4) {
        const insn = dv.getUint32(off, true);
        const pc = seg.vaddr + (off - seg.offset);

        // ADRP: ((insn & 0x9f000000) >>> 0) === 0x90000000
        if (((insn & 0x9f000000) >>> 0) === 0x90000000) {
          const rd = insn & 0x1f;
          const immlo = (insn >>> 29) & 0x3;
          const immhi = (insn >>> 5) & 0x7ffff;
          let imm = (immhi << 2) | immlo;
          if ((imm & (1 << 20)) !== 0) imm -= 1 << 21;
          const page = Math.floor(pc / 4096) * 4096 + imm * 4096;
          regPage[rd] = targetPages.has(page) ? page : null;
          continue;
        }

        // ADD (64-bit immediate, shift 0): ((insn & 0xffc00000) >>> 0) === 0x91000000
        if (((insn & 0xffc00000) >>> 0) === 0x91000000) {
          const rn = (insn >>> 5) & 0x1f;
          const rd = insn & 0x1f;
          const basePage = regPage[rn];
          if (basePage !== null) {
            const imm12 = (insn >>> 10) & 0xfff;
            const va = basePage + imm12;
            if (targetSet.has(va)) {
              counts.set(va, (counts.get(va) ?? 0) + 1);
            }
          }
          if (rd !== rn) regPage[rd] = null;
          continue;
        }

        // ADR: ((insn & 0x9f000000) >>> 0) === 0x10000000
        if (((insn & 0x9f000000) >>> 0) === 0x10000000) {
          const rd = insn & 0x1f;
          const immlo = (insn >>> 29) & 0x3;
          const immhi = (insn >>> 5) & 0x7ffff;
          let imm = (immhi << 2) | immlo;
          if ((imm & (1 << 20)) !== 0) imm -= 1 << 21;
          const va = pc + imm;
          if (targetSet.has(va)) {
            counts.set(va, (counts.get(va) ?? 0) + 1);
          }
          regPage[rd] = null;
          continue;
        }
      }
    } else if ((seg.flags & PF_R) !== 0) {
      // Scan 8-byte aligned pointers in .data / .data.rel.ro
      const start = Math.ceil(seg.offset / 8) * 8;
      const end = seg.offset + seg.filesz - 8;
      for (let off = start; off <= end; off += 8) {
        const ptrBig = dv.getBigUint64(off, true);
        if (ptrBig <= BigInt(Number.MAX_SAFE_INTEGER)) {
          const ptr = Number(ptrBig);
          if (targetSet.has(ptr)) {
            counts.set(ptr, (counts.get(ptr) ?? 0) + 1);
          }
        }
      }
    }
  }

  return counts;
}

function bytesEqualAt(haystack: Uint8Array, offset: number, needle: Uint8Array): boolean {
  if (offset < 0 || offset + needle.byteLength > haystack.byteLength) return false;
  for (let i = 0; i < needle.byteLength; i++) {
    if (haystack[offset + i] !== needle[i]) return false;
  }
  return true;
}

function findStandaloneCStrings(bytes: Uint8Array, target: string): {
  standaloneOffsets: number[];
  embeddedCount: number;
} {
  const needle = utf8Encoder.encode(target);
  const standaloneOffsets: number[] = [];
  let embeddedCount = 0;
  if (needle.byteLength === 0) return { standaloneOffsets, embeddedCount };

  const limit = bytes.byteLength - needle.byteLength;
  for (let i = ELF_HEADER_MIN_GUARD; i <= limit; i++) {
    if (!bytesEqualAt(bytes, i, needle)) continue;
    const prevZero = i > 0 && bytes[i - 1] === 0;
    const nextZero = i + needle.byteLength < bytes.byteLength && bytes[i + needle.byteLength] === 0;
    if (prevZero && nextZero) {
      standaloneOffsets.push(i);
    } else {
      embeddedCount += 1;
    }
    i += needle.byteLength - 1;
  }
  return { standaloneOffsets, embeddedCount };
}

function fitSuggestionToBytes(preferred: string, maxBytes: number): {
  value: string;
  note: string;
} {
  const clean = preferred.replace(/\0/g, '').trim();
  if (byteLengthUtf8(clean) <= maxBytes) {
    return {
      value: clean,
      note: 'Remplacement exact sans dépassement de longueur.',
    };
  }
  const noFirstSpace = clean.replace(/\s+/, '');
  if (byteLengthUtf8(noFirstSpace) <= maxBytes) {
    return {
      value: noFirstSpace,
      note: `Raccourci pour tenir dans la limite stricte de ${maxBytes} octets (évite tout décalage mémoire).`,
    };
  }
  const noSpaces = clean.replace(/\s+/g, '');
  if (byteLengthUtf8(noSpaces) <= maxBytes) {
    return {
      value: noSpaces,
      note: `Espaces retirés pour tenir dans la limite stricte de ${maxBytes} octets.`,
    };
  }
  const withoutBrand = clean.replace(/^(xiaomi|redmi|poco)\s+/i, '').trim();
  const compactWithoutBrand = withoutBrand.replace(/\s+/g, '');
  if (compactWithoutBrand && byteLengthUtf8(compactWithoutBrand) <= maxBytes) {
    return {
      value: compactWithoutBrand,
      note: `Raccourci compact sans marque (${byteLengthUtf8(compactWithoutBrand)}/${maxBytes} o) pour remplacer le libellé codé en dur.`,
    };
  }
  const withoutMi = withoutBrand.replace(/^mi\s+/i, '').replace(/\s+/g, '');
  if (withoutMi && byteLengthUtf8(withoutMi) <= maxBytes) {
    return {
      value: withoutMi,
      note: `Raccourci compact (${byteLengthUtf8(withoutMi)}/${maxBytes} o) pour tenir dans l’emplacement ELF.`,
    };
  }
  return {
    value: '',
    note: `« ${clean} » (${byteLengthUtf8(clean)} octets) dépasse la place disponible (${maxBytes} octets). Saisissez une variante ≤ ${maxBytes} octets.`,
  };
}

function findStandaloneMiuiStrings(bytes: Uint8Array): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const raw = utf8Decoder.decode(bytes);
  let match: RegExpExecArray | null;
  MIUI_VERSION_RE.lastIndex = 0;
  while ((match = MIUI_VERSION_RE.exec(raw)) !== null) {
    const val = match[0];
    const start = match.index;
    const end = start + val.length;
    if (start < ELF_HEADER_MIN_GUARD || end >= bytes.byteLength) continue;
    if (bytes[start - 1] === 0 && bytes[end] === 0) {
      const list = out.get(val) ?? [];
      if (!list.includes(start)) list.push(start);
      out.set(val, list);
    }
  }
  return out;
}

function extractMiuiSuggestion(profile: DeviceProfile, maxBytes: number): string {
  const noteBlob = profile.notes.join(' ');
  const m = noteBlob.match(/V\d+\.\d+\.\d+\.\d+\.[A-Z]{7}/);
  if (m && byteLengthUtf8(m[0]) <= maxBytes) {
    return m[0];
  }
  if (profile.codename.toLowerCase() === 'tucana' && maxBytes >= 17) {
    return 'V13.0.2.0.RFDMIXM';
  }
  return '';
}

function classifyRefRisk(
  refCount: number | undefined,
  refAnalysis: 'arm64' | 'unavailable',
  isGenericSuffix: boolean
): 'safe' | 'caution' | 'high' {
  if (refAnalysis === 'unavailable' || refCount === undefined) {
    return isGenericSuffix ? 'caution' : 'safe';
  }
  if (refCount <= 2) return 'safe';
  if (refCount <= 4) return 'caution';
  return 'high';
}

export function scanInitBinary(
  bytes: Uint8Array,
  profile: DeviceProfile,
  fileName = '/system/bin/init'
): InitScanResult {
  if (!isValidElfHeader(bytes)) {
    return {
      isElf: false,
      isArm64Elf: false,
      refAnalysis: 'unavailable',
      fileName,
      fileSize: bytes.byteLength,
      entries: [],
      keyEntries: [],
      embeddedWarnings: [],
      error: 'Ce fichier n’est pas un binaire ELF Android valide (en-tête 0x7F ELF absent).',
    };
  }

  const elf = parseElf64Info(bytes);
  const canAnalyzeRefs = elf.isElf64LE && elf.isArm64 && elf.loads.length > 0;
  const refAnalysis: 'arm64' | 'unavailable' = canAnalyzeRefs ? 'arm64' : 'unavailable';

  // 1) Scan libinit property-override keys (lets build.prop win with ZERO length limit!)
  const foundKeySpecs: Array<{ spec: KeySpec; offsets: number[]; vaddrs: number[] }> = [];
  const allVaddrs: number[] = [];

  for (const spec of LIBINIT_KEY_SPECS) {
    const { standaloneOffsets } = findStandaloneCStrings(bytes, spec.oldKey);
    if (standaloneOffsets.length === 0) continue;
    const vaddrs: number[] = [];
    if (canAnalyzeRefs) {
      for (const off of standaloneOffsets) {
        const va = fileOffsetToVaddr(elf.loads, off);
        if (va !== null) {
          vaddrs.push(va);
          allVaddrs.push(va);
        }
      }
    }
    foundKeySpecs.push({ spec, offsets: standaloneOffsets, vaddrs });
  }

  // 2) Scan standalone value strings (codename / model / MIUI version)
  const foundValues: Array<{
    oldValue: string;
    offsets: number[];
    vaddrs: number[];
    suggested: string;
    note: string;
  }> = [];
  const embeddedWarnings: string[] = [];
  const seenVal = new Set<string>();

  for (const codename of STANDALONE_CODENAME_CANDIDATES) {
    if (codename.toLowerCase() === profile.codename.toLowerCase()) continue;
    const { standaloneOffsets, embeddedCount } = findStandaloneCStrings(bytes, codename);
    if (standaloneOffsets.length > 0 && !seenVal.has(codename)) {
      seenVal.add(codename);
      const maxBytes = byteLengthUtf8(codename);
      const sug = fitSuggestionToBytes(profile.codename, maxBytes);
      const vaddrs: number[] = [];
      if (canAnalyzeRefs) {
        for (const off of standaloneOffsets) {
          const va = fileOffsetToVaddr(elf.loads, off);
          if (va !== null) {
            vaddrs.push(va);
            allVaddrs.push(va);
          }
        }
      }
      foundValues.push({
        oldValue: codename,
        offsets: standaloneOffsets,
        vaddrs,
        suggested: sug.value,
        note: sug.note,
      });
    }
    if (embeddedCount > 0) {
      embeddedWarnings.push(
        `« ${codename} » apparaît aussi ${embeddedCount} fois à l’intérieur d’une chaîne plus longue (ex. empreinte/description) — laissé intact pour ne rien tronquer.`
      );
    }
  }

  for (const model of STANDALONE_MODEL_CANDIDATES) {
    if (model.toLowerCase() === profile.model.toLowerCase()) continue;
    const { standaloneOffsets, embeddedCount } = findStandaloneCStrings(bytes, model);
    if (standaloneOffsets.length > 0 && !seenVal.has(model)) {
      seenVal.add(model);
      const maxBytes = byteLengthUtf8(model);
      const sug = fitSuggestionToBytes(profile.model, maxBytes);
      const vaddrs: number[] = [];
      if (canAnalyzeRefs) {
        for (const off of standaloneOffsets) {
          const va = fileOffsetToVaddr(elf.loads, off);
          if (va !== null) {
            vaddrs.push(va);
            allVaddrs.push(va);
          }
        }
      }
      foundValues.push({
        oldValue: model,
        offsets: standaloneOffsets,
        vaddrs,
        suggested: sug.value,
        note: sug.note,
      });
    }
    if (embeddedCount > 0) {
      embeddedWarnings.push(
        `« ${model} » apparaît aussi ${embeddedCount} fois dans une chaîne plus longue — laissé intact.`
      );
    }
  }

  const miuiMap = findStandaloneMiuiStrings(bytes);
  for (const [miuiVal, offsets] of miuiMap.entries()) {
    if (seenVal.has(miuiVal)) continue;
    seenVal.add(miuiVal);
    const maxBytes = byteLengthUtf8(miuiVal);
    const sug = extractMiuiSuggestion(profile, maxBytes);
    const vaddrs: number[] = [];
    if (canAnalyzeRefs) {
      for (const off of offsets) {
        const va = fileOffsetToVaddr(elf.loads, off);
        if (va !== null) {
          vaddrs.push(va);
          allVaddrs.push(va);
        }
      }
    }
    foundValues.push({
      oldValue: miuiVal,
      offsets,
      vaddrs,
      suggested: sug,
      note: sug
        ? `Version MIUI officielle de ${profile.codename} (${byteLengthUtf8(sug)}/${maxBytes} octets).`
        : `Remplacez uniquement par une chaîne ≤ ${maxBytes} octets.`,
    });
  }

  const refCounts = canAnalyzeRefs
    ? countArm64ReferencesForVaddrs(bytes, elf.loads, allVaddrs)
    : new Map<number, number>();

  const sumRefs = (vaddrs: number[]): number | undefined => {
    if (!canAnalyzeRefs) return undefined;
    return vaddrs.reduce((acc, va) => acc + (refCounts.get(va) ?? 0), 0);
  };

  const keyEntries: InitPatchEntry[] = foundKeySpecs.map(({ spec, offsets, vaddrs }) => {
    const refs = sumRefs(vaddrs);
    const isGenericBare =
      spec.oldKey.startsWith('.') ||
      spec.oldKey === 'model' ||
      spec.oldKey === 'brand' ||
      spec.oldKey === 'manufacturer' ||
      spec.oldKey === 'marketname';
    const risk = classifyRefRisk(refs, refAnalysis, isGenericBare);
    const maxAuto = spec.maxAutoRefs ?? 2;
    const defaultEnabled =
      spec.category === 'model_brand' &&
      risk === 'safe' &&
      (!spec.defaultSafeOnly || (refs !== undefined && refs <= maxAuto));
    return {
      id: `key:${spec.oldKey}`,
      oldValue: spec.oldKey,
      newValue: spec.newKey,
      maxBytes: byteLengthUtf8(spec.oldKey),
      offsets,
      occurrences: offsets.length,
      enabled: defaultEnabled,
      category: spec.category,
      refCount: refs,
      refRisk: risk,
      note: spec.label,
    };
  });

  const entries: InitPatchEntry[] = foundValues.map((v) => {
    const refs = sumRefs(v.vaddrs);
    return {
      id: `str:${v.oldValue}`,
      oldValue: v.oldValue,
      newValue: v.suggested,
      maxBytes: byteLengthUtf8(v.oldValue),
      offsets: v.offsets,
      occurrences: v.offsets.length,
      enabled: v.suggested.length > 0 && v.suggested !== v.oldValue,
      category: 'value_replace',
      refCount: refs,
      refRisk: classifyRefRisk(refs, refAnalysis, false),
      note: v.note,
    };
  });

  return {
    isElf: true,
    isArm64Elf: elf.isElf64LE && elf.isArm64,
    refAnalysis,
    fileName,
    fileSize: bytes.byteLength,
    entries,
    keyEntries,
    embeddedWarnings,
  };
}

/**
 * Hydrates raw slot descriptors returned by the Python desktop engine with
 * length-safe default replacement values derived from the active DeviceProfile.
 */
export function hydrateInitSlotSuggestions(
  slots: InitPatchEntry[],
  profile: DeviceProfile
): InitPatchEntry[] {
  const specMap = new Map(LIBINIT_KEY_SPECS.map((s) => [s.oldKey, s]));
  return slots.map((slot) => {
    const keySpec = specMap.get(slot.oldValue);
    if (keySpec) {
      const isGenericBare =
        keySpec.oldKey.startsWith('.') ||
        keySpec.oldKey === 'model' ||
        keySpec.oldKey === 'brand' ||
        keySpec.oldKey === 'manufacturer' ||
        keySpec.oldKey === 'marketname';
      const risk = slot.refRisk ?? (isGenericBare ? 'caution' : 'safe');
      const maxAuto = keySpec.maxAutoRefs ?? 2;
      const enabled =
        keySpec.category === 'model_brand' &&
        risk === 'safe' &&
        (!keySpec.defaultSafeOnly || (slot.refCount !== undefined && slot.refCount <= maxAuto));
      return {
        ...slot,
        newValue: keySpec.newKey,
        category: keySpec.category,
        enabled,
        note: keySpec.label,
      };
    }

    const oldLow = slot.oldValue.toLowerCase();
    let suggested = '';
    let note = '';

    if (STANDALONE_CODENAME_CANDIDATES.includes(oldLow as (typeof STANDALONE_CODENAME_CANDIDATES)[number])) {
      const fit = fitSuggestionToBytes(profile.codename, slot.maxBytes);
      suggested = fit.value;
      note = fit.note;
    } else if (STANDALONE_MODEL_CANDIDATES.some((m) => m.toLowerCase() === oldLow)) {
      const fit = fitSuggestionToBytes(profile.model, slot.maxBytes);
      suggested = fit.value;
      note = fit.note;
    } else if (/^V\d+\.\d+\.\d+\.\d+\.[A-Z]{7}$/.test(slot.oldValue)) {
      suggested = extractMiuiSuggestion(profile, slot.maxBytes);
      note = suggested
        ? `Version MIUI officielle de ${profile.codename} (${byteLengthUtf8(suggested)}/${slot.maxBytes} octets).`
        : `Remplacez uniquement par une chaîne ≤ ${slot.maxBytes} octets.`;
    }

    return {
      ...slot,
      newValue: suggested,
      category: 'value_replace',
      enabled: suggested.length > 0 && suggested !== slot.oldValue,
      note,
    };
  });
}

export function patchInitBinary(
  originalBytes: Uint8Array,
  entries: InitPatchEntry[]
): {
  bytes: Uint8Array;
  appliedEntries: number;
  replacedOccurrences: number;
} {
  if (!isValidElfHeader(originalBytes)) {
    throw new Error('Fichier init non ELF : patch refusé par sécurité.');
  }

  const out = new Uint8Array(originalBytes.byteLength);
  out.set(originalBytes);

  let appliedEntries = 0;
  let replacedOccurrences = 0;

  for (const entry of entries) {
    if (!entry.enabled) continue;
    if (entry.category !== 'value_replace' && PROTECTED_INIT_KEYS_RE.test(entry.oldValue)) {
      throw new Error(`Clé système critique interdite : « ${entry.oldValue} ».`);
    }
    const oldBytes = utf8Encoder.encode(entry.oldValue);
    const cleanNew = entry.newValue;
    if (!cleanNew || cleanNew.includes('\0') || /[\r\n]/.test(cleanNew)) {
      throw new Error(`Valeur invalide pour « ${entry.oldValue} ».`);
    }
    const newBytes = utf8Encoder.encode(cleanNew);
    if (newBytes.byteLength > oldBytes.byteLength) {
      throw new Error(
        `« ${cleanNew} » (${newBytes.byteLength} octets) dépasse la taille maximale de « ${entry.oldValue} » (${oldBytes.byteLength} octets).`
      );
    }
    if (cleanNew === entry.oldValue) continue;

    let entryChanged = 0;
    for (const offset of entry.offsets) {
      if (offset < ELF_HEADER_MIN_GUARD) {
        throw new Error(`Offset ELF interdit (${offset}) — patch annulé.`);
      }
      if (!bytesEqualAt(out, offset, oldBytes)) {
        continue;
      }
      const prevZero = out[offset - 1] === 0;
      const nextZero =
        offset + oldBytes.byteLength < out.byteLength &&
        out[offset + oldBytes.byteLength] === 0;
      if (!prevZero || !nextZero) {
        throw new Error(
          `Frontière C-string invalide à l’offset ${offset} pour « ${entry.oldValue} » — patch annulé.`
        );
      }
      out.set(newBytes, offset);
      for (let i = newBytes.byteLength; i < oldBytes.byteLength; i++) {
        out[offset + i] = 0;
      }
      entryChanged += 1;
    }

    if (entryChanged > 0) {
      appliedEntries += 1;
      replacedOccurrences += entryChanged;
    }
  }

  if (out.byteLength !== originalBytes.byteLength) {
    throw new Error('Invariant de taille binaire violé — écriture annulée.');
  }

  return { bytes: out, appliedEntries, replacedOccurrences };
}

/**
 * Single source of truth for active init patch entries.
 * In "neutralize" mode, ALSO includes standalone display-model values (e.g. "Mi 9T Pro")
 * as defense-in-depth against libinit binaries using set_ro_build_prop("model", "Mi 9T Pro").
 */
export function selectActiveInitEntries(
  mode: 'neutralize' | 'replace',
  keyEntries: InitPatchEntry[],
  valueEntries: InitPatchEntry[]
): InitPatchEntry[] {
  const isValid = (e: InitPatchEntry) =>
    e.enabled &&
    e.newValue.length > 0 &&
    e.newValue !== e.oldValue &&
    byteLengthUtf8(e.newValue) <= e.maxBytes;

  if (mode === 'replace') {
    return valueEntries.filter(isValid);
  }
  const modelFallback = valueEntries.filter(
    (e) =>
      isValid(e) &&
      STANDALONE_MODEL_CANDIDATES.some((m) => m.toLowerCase() === e.oldValue.toLowerCase())
  );
  return [...keyEntries.filter(isValid), ...modelFallback];
}

