import {
  Arm64InsnEdit,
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
const ARM64_NOP_INSN = 0xd503201f;
const ARM64_NOP_HEX = '1f2003d5';

const MIUI_VERSION_RE = /V\d+\.\d+\.\d+\.\d+\.[A-Z]{7}/g;

const STANDALONE_CODENAME_CANDIDATES = ['raphael', 'raphaelin', 'davinci', 'davinciin'] as const;
const STANDALONE_MODEL_CANDIDATES = [
  'Mi 9T Pro',
  'MiNote 1o',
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

function uint32ToLeHex(insn: number): string {
  const b0 = insn & 0xff;
  const b1 = (insn >>> 8) & 0xff;
  const b2 = (insn >>> 16) & 0xff;
  const b3 = (insn >>> 24) & 0xff;
  return [b0, b1, b2, b3].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function isArm64Bl(insn: number): boolean {
  return ((insn & 0xfc000000) >>> 0) === 0x94000000;
}

function isArm64BranchOrRet(insn: number): boolean {
  if (((insn & 0xfc000000) >>> 0) === 0x14000000) return true; // B imm26
  if (((insn & 0x7e000000) >>> 0) === 0x34000000) return true; // CBZ/CBNZ (32/64-bit)
  if (((insn & 0x7e000000) >>> 0) === 0x36000000) return true; // TBZ/TBNZ (32/64-bit)
  if (((insn & 0xff000010) >>> 0) === 0x54000000) return true; // B.cond
  if (((insn & 0xfffffc1f) >>> 0) === 0xd65f0000) return true; // RET
  if (((insn & 0xfffffc1f) >>> 0) === 0xd61f0000) return true; // BR
  return false;
}

function isArm64X0UsedAfterCall(dv: DataView, segEnd: number, nextOff: number): boolean {
  for (let k = 0; k < 2; k++) {
    const off = nextOff + k * 4;
    if (off + 4 > segEnd) break;
    const next = dv.getUint32(off, true);
    if (next === ARM64_NOP_INSN) continue;
    // CBZ / CBNZ X0 or W0
    if (((next & 0x7e000000) >>> 0) === 0x34000000 && (next & 0x1f) === 0) return true;
    // TBZ / TBNZ X0 or W0
    if (((next & 0x7e000000) >>> 0) === 0x36000000 && (next & 0x1f) === 0) return true;
    // LDR / STR unsigned imm with base X0
    if (((next & 0x3b000000) >>> 0) === 0x39000000 && ((next >>> 5) & 0x1f) === 0) return true;
    // MOV Xd, X0 (ORR Xd, XZR, X0)
    if (((next & 0xffe0ffe0) >>> 0) === 0xaa0003e0 && ((next >>> 16) & 0x1f) === 0) return true;
    // Stops inspecting if X0 is immediately overwritten (e.g. ADRP X0, ... or MOV X0, ...)
    const rd = next & 0x1f;
    if (((next & 0x9f000000) >>> 0) === 0x90000000 && rd === 0) return false;
    if (isArm64BranchOrRet(next)) return false;
  }
  return false;
}

function findArm64NopCandidates(
  bytes: Uint8Array,
  loads: PtLoadSegment[],
  vaddrToLabel: Map<number, string>
): InitPatchEntry[] {
  if (vaddrToLabel.size === 0) return [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const targetPages = new Set<number>();
  for (const va of vaddrToLabel.keys()) {
    targetPages.add(Math.floor(va / 4096) * 4096);
  }

  const results: InitPatchEntry[] = [];
  const seenBlOffsets = new Set<number>();

  for (const seg of loads) {
    if ((seg.flags & PF_X) === 0) continue;
    const segEnd = seg.offset + seg.filesz;
    const regPage: Array<number | null> = new Array(32).fill(null);

    const inspectLoad = (loadOff: number, rd: number, targetVa: number) => {
      const label = vaddrToLabel.get(targetVa);
      if (!label || rd > 15) return;

      let trackedReg = rd;
      let sawInterveningCall = false;
      const maxLook = Math.min(segEnd - 4, loadOff + 12 * 4);

      for (let scanOff = loadOff + 4; scanOff <= maxLook; scanOff += 4) {
        const cur = dv.getUint32(scanOff, true);
        // Track MOV Xd, Xtracked (ORR Xd, XZR, Xm)
        if (((cur & 0xffe0ffe0) >>> 0) === 0xaa0003e0) {
          const dst = cur & 0x1f;
          const src = (cur >>> 16) & 0x1f;
          if (src === trackedReg && dst <= 7) {
            trackedReg = dst;
            continue;
          }
          if (dst === trackedReg) break;
        }
        if (isArm64Bl(cur)) {
          if (seenBlOffsets.has(scanOff)) break;
          let imm26 = cur & 0x03ffffff;
          if ((imm26 & (1 << 25)) !== 0) imm26 -= 1 << 26;
          const pc = seg.vaddr + (scanOff - seg.offset);
          const calleeVa = pc + imm26 * 4;
          const x0Used = isArm64X0UsedAfterCall(dv, segEnd, scanOff + 4);
          const inArgReg = trackedReg <= 3;
          const isSafe = inArgReg && !sawInterveningCall && !x0Used;
          const reason = isSafe
            ? `Appel direct (${`X${trackedReg}`} ← « ${label} »), retour X0 ignoré.`
            : x0Used
              ? `Retour X0 lu juste après l’appel (constructeur C++ possible) — décoché par sécurité.`
              : sawInterveningCall
                ? `Un autre appel précède ce BL — décoché par sécurité.`
                : `Registre X${trackedReg} non standard — décoché par sécurité.`;

          seenBlOffsets.add(scanOff);
          results.push({
            id: `nop:${scanOff.toString(16)}`,
            kind: 'arm64_nop',
            category: 'arm64_nop',
            oldValue: `BL 0x${calleeVa.toString(16)}`,
            newValue: 'NOP (1f2003d5)',
            maxBytes: 4,
            offsets: [scanOff],
            occurrences: 1,
            blOffset: scanOff,
            blTargetVa: `0x${calleeVa.toString(16)}`,
            expectedHex: uint32ToLeHex(cur),
            argReg: `X${trackedReg}`,
            targetString: label,
            refRisk: isSafe ? 'safe' : 'caution',
            enabled: isSafe,
            safetyReason: reason,
            note: reason,
          });
          break;
        }
        if (isArm64BranchOrRet(cur)) break;
        // Stop if another ADRP overwrites our tracked register before BL
        if (((cur & 0x9f000000) >>> 0) === 0x90000000 && (cur & 0x1f) === trackedReg) {
          break;
        }
        // Mark if an unexpected BLR happened
        if (((cur & 0xfffffc1f) >>> 0) === 0xd63f0000) {
          sawInterveningCall = true;
        }
      }
    };

    for (let off = seg.offset; off + 4 <= segEnd; off += 4) {
      const insn = dv.getUint32(off, true);
      const pc = seg.vaddr + (off - seg.offset);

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

      if (((insn & 0xffc00000) >>> 0) === 0x91000000) {
        const rn = (insn >>> 5) & 0x1f;
        const rd = insn & 0x1f;
        const basePage = regPage[rn];
        if (basePage !== null) {
          const va = basePage + ((insn >>> 10) & 0xfff);
          if (vaddrToLabel.has(va)) {
            inspectLoad(off, rd, va);
          }
        }
        if (rd !== rn) regPage[rd] = null;
        continue;
      }

      if (((insn & 0x9f000000) >>> 0) === 0x10000000) {
        const rd = insn & 0x1f;
        const immlo = (insn >>> 29) & 0x3;
        const immhi = (insn >>> 5) & 0x7ffff;
        let imm = (immhi << 2) | immlo;
        if ((imm & (1 << 20)) !== 0) imm -= 1 << 21;
        const va = pc + imm;
        if (vaddrToLabel.has(va)) {
          inspectLoad(off, rd, va);
        }
        regPage[rd] = null;
      }
    }
  }

  return results;
}

function encodeMovzW(rd: number, imm16: number, hw = 0): number {
  return (0x52800000 | ((hw & 3) << 21) | ((imm16 & 0xffff) << 5) | (rd & 0x1f)) >>> 0;
}

function encodeMovkW(rd: number, imm16: number, hw = 0): number {
  return (0x72800000 | ((hw & 3) << 21) | ((imm16 & 0xffff) << 5) | (rd & 0x1f)) >>> 0;
}

function isMovzWImm(insn: number, imm16: number, hw = 0): boolean {
  return (
    ((insn & 0xffe00000) >>> 0) === ((0x52800000 | (hw << 21)) >>> 0) &&
    ((insn >>> 5) & 0xffff) === imm16
  );
}

function isMovkWImm(insn: number, imm16: number, hw = 0): boolean {
  return (
    ((insn & 0xffe00000) >>> 0) === ((0x72800000 | (hw << 21)) >>> 0) &&
    ((insn >>> 5) & 0xffff) === imm16
  );
}

function computeArm64SsoRoleImms(newCodename: string): Record<Arm64InsnEdit['role'], number> | null {
  const raw = utf8Encoder.encode(newCodename);
  if (raw.byteLength < 1 || raw.byteLength > 7 || newCodename.includes('\0') || /[\r\n]/.test(newCodename)) {
    return null;
  }
  const padded = new Uint8Array(7);
  padded.set(raw, 0);
  return {
    len: raw.byteLength << 1, // libc++ short-string SSO tag
    head_lo: padded[0] | (padded[1] << 8),
    head_hi: padded[2] | (padded[3] << 8),
    tail_lo: padded[3] | (padded[4] << 8),
    tail_hi: padded[5] | (padded[6] << 8),
  };
}

export function recomputeArm64SsoEdits(
  edits: Arm64InsnEdit[],
  newCodename: string
): Arm64InsnEdit[] | null {
  const imms = computeArm64SsoRoleImms(newCodename);
  if (!imms) return null;
  return edits.map((ed) => {
    const expBytes = ed.expectedHex.match(/.{2}/g);
    if (!expBytes || expBytes.length !== 4) return ed;
    const origInsn =
      (parseInt(expBytes[0], 16) |
        (parseInt(expBytes[1], 16) << 8) |
        (parseInt(expBytes[2], 16) << 16) |
        (parseInt(expBytes[3], 16) << 24)) >>>
      0;
    const rd = origInsn & 0x1f;
    const imm = imms[ed.role];
    const nextInsn =
      ed.role === 'head_hi' || ed.role === 'tail_hi'
        ? encodeMovkW(rd, imm, 1)
        : encodeMovzW(rd, imm, 0);
    return {
      ...ed,
      newHex: uint32ToLeHex(nextInsn),
    };
  });
}

function findArm64MovzCodenameCandidates(
  bytes: Uint8Array,
  loads: PtLoadSegment[],
  targetCodename: string
): InitPatchEntry[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const results: InitPatchEntry[] = [];
  const claimedOffsets = new Set<number>();

  // Known 7-byte libc++ SSO overlapping MOVZ/MOVK signature for "raphael":
  //   lenTag = 0x000e (7 << 1)
  //   head   = "raph" -> MOVZ #0x6172 + MOVK #0x6870, lsl #16
  //   tail   = "hael" -> MOVZ #0x6168 + MOVK #0x6c65, lsl #16  (overlaps byte 3 'h')
  const LEN_TAG = 7 << 1;
  const HEAD_LO = 0x6172; // "ra"
  const HEAD_HI = 0x6870; // "ph"
  const TAIL_LO = 0x6168; // "ha"
  const TAIL_HI = 0x6c65; // "el"

  for (const seg of loads) {
    if ((seg.flags & PF_X) === 0) continue;
    const segEnd = seg.offset + seg.filesz;

    for (let off = seg.offset; off + 8 <= segEnd; off += 4) {
      if (claimedOffsets.has(off)) continue;
      const i0 = dv.getUint32(off, true);
      if (!isMovzWImm(i0, HEAD_LO, 0)) continue;
      const rd = i0 & 0x1f;
      const i1 = dv.getUint32(off + 4, true);
      if (!isMovkWImm(i1, HEAD_HI, 1) || (i1 & 0x1f) !== rd) continue;

      // Search nearby for overlapping tail ("hael")
      let tailOff = -1;
      const searchEnd = Math.min(segEnd - 8, off + 96);
      for (let t = off + 8; t <= searchEnd; t += 4) {
        const ti0 = dv.getUint32(t, true);
        if (isArm64BranchOrRet(ti0)) break;
        if (!isMovzWImm(ti0, TAIL_LO, 0)) continue;
        const rt = ti0 & 0x1f;
        const ti1 = dv.getUint32(t + 4, true);
        if (isMovkWImm(ti1, TAIL_HI, 1) && (ti1 & 0x1f) === rt) {
          tailOff = t;
          break;
        }
      }
      if (tailOff === -1) continue;

      const rawEdits: Arm64InsnEdit[] = [];

      // Collect preceding libc++ SSO length tag MOVZ Wl, #0x000e (within 24 bytes before head)
      const lenStart = Math.max(seg.offset, off - 24);
      let lenCount = 0;
      for (let loff = lenStart; loff < off; loff += 4) {
        const lins = dv.getUint32(loff, true);
        if (isMovzWImm(lins, LEN_TAG, 0)) {
          rawEdits.push({
            offset: loff,
            expectedHex: uint32ToLeHex(lins),
            newHex: uint32ToLeHex(lins),
            role: 'len',
          });
          claimedOffsets.add(loff);
          lenCount += 1;
        }
      }

      // Primary head ("raph")
      rawEdits.push(
        { offset: off, expectedHex: uint32ToLeHex(i0), newHex: uint32ToLeHex(i0), role: 'head_lo' },
        { offset: off + 4, expectedHex: uint32ToLeHex(i1), newHex: uint32ToLeHex(i1), role: 'head_hi' }
      );
      claimedOffsets.add(off);
      claimedOffsets.add(off + 4);

      // Duplicate heads inside the same struct init (e.g., W24 copy for INDIA variant)
      let variantCopies = 1;
      for (let d = off + 8; d + 4 < tailOff; d += 4) {
        const d0 = dv.getUint32(d, true);
        if (!isMovzWImm(d0, HEAD_LO, 0)) continue;
        const drd = d0 & 0x1f;
        const d1 = dv.getUint32(d + 4, true);
        if (isMovkWImm(d1, HEAD_HI, 1) && (d1 & 0x1f) === drd) {
          rawEdits.push(
            { offset: d, expectedHex: uint32ToLeHex(d0), newHex: uint32ToLeHex(d0), role: 'head_lo' },
            { offset: d + 4, expectedHex: uint32ToLeHex(d1), newHex: uint32ToLeHex(d1), role: 'head_hi' }
          );
          claimedOffsets.add(d);
          claimedOffsets.add(d + 4);
          variantCopies += 1;
        }
      }

      // Tail ("hael")
      const ti0 = dv.getUint32(tailOff, true);
      const ti1 = dv.getUint32(tailOff + 4, true);
      rawEdits.push(
        { offset: tailOff, expectedHex: uint32ToLeHex(ti0), newHex: uint32ToLeHex(ti0), role: 'tail_lo' },
        { offset: tailOff + 4, expectedHex: uint32ToLeHex(ti1), newHex: uint32ToLeHex(ti1), role: 'tail_hi' }
      );
      claimedOffsets.add(tailOff);
      claimedOffsets.add(tailOff + 4);

      const safeTarget =
        targetCodename &&
        targetCodename.toLowerCase() !== 'raphael' &&
        byteLengthUtf8(targetCodename) <= 7
          ? targetCodename
          : '';
      const computedEdits = safeTarget ? recomputeArm64SsoEdits(rawEdits, safeTarget) : rawEdits;
      const hasLenTag = lenCount > 0;
      const isSafe = Boolean(safeTarget) && hasLenTag;
      const reason = hasLenTag
        ? `Code ARM64 MOVZ/MOVK (std::string SSO · ${variantCopies} variante(s), ${rawEdits.length} instructions, len 7→${safeTarget ? byteLengthUtf8(safeTarget) : '?'}) — 0 clé SELinux modifiée.`
        : `Séquence MOVZ/MOVK sans balise de longueur SSO (0x0e) détectée — décoché par sécurité.`;

      results.push({
        id: `sso:${off.toString(16)}`,
        kind: 'arm64_sso',
        category: 'value_replace',
        oldValue: 'raphael',
        newValue: safeTarget,
        maxBytes: 7,
        offsets: rawEdits.map((e) => e.offset),
        occurrences: variantCopies,
        enabled: isSafe,
        refRisk: hasLenTag ? 'safe' : 'caution',
        safetyReason: reason,
        note: reason,
        insnEdits: computedEdits ?? rawEdits,
      });
    }
  }

  return results;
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

function fitModelSuggestion(preferred: string, maxBytes: number, codename: string): {
  value: string;
  note: string;
} {
  if (codename.toLowerCase() === 'tucana' && maxBytes === 9) {
    return {
      value: 'MiCC9 Pro',
      note: 'Nom exact MiCC9 Pro (9/9 o) pour tucana — remplace l’emplacement sans troncature ni confusion 0/o.',
    };
  }
  return fitSuggestionToBytes(preferred, maxBytes);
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
      nopEntries: [],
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
      const sug = fitModelSuggestion(profile.model, maxBytes, profile.codename);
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
    // Disabled by default: renaming property keys to names absent from plat_property_contexts
    // (e.g. ro.xroduct.brand) caused an Android 16 recovery reboot on real hardware.
    return {
      id: `key:${spec.oldKey}`,
      oldValue: spec.oldKey,
      newValue: spec.newKey,
      maxBytes: byteLengthUtf8(spec.oldKey),
      offsets,
      occurrences: offsets.length,
      enabled: false,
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

  const nopTargetVaToLabel = new Map<number, string>();
  if (canAnalyzeRefs) {
    for (const v of foundValues) {
      // Only target display-model strings and MIUI version strings for BL→NOP
      // (never NOP generic codename lookups that might feed hardware/NFC checks).
      const isDisplayModel = STANDALONE_MODEL_CANDIDATES.some(
        (m) => m.toLowerCase() === v.oldValue.toLowerCase()
      );
      if (!isDisplayModel) continue;
      for (const va of v.vaddrs) {
        nopTargetVaToLabel.set(va, v.oldValue);
      }
    }
  }
  const nopEntries = canAnalyzeRefs
    ? findArm64NopCandidates(bytes, elf.loads, nopTargetVaToLabel)
    : [];

  const ssoEntries = canAnalyzeRefs
    ? findArm64MovzCodenameCandidates(bytes, elf.loads, profile.codename)
    : [];

  return {
    isElf: true,
    isArm64Elf: elf.isElf64LE && elf.isArm64,
    refAnalysis,
    fileName,
    fileSize: bytes.byteLength,
    entries: [...entries, ...ssoEntries],
    keyEntries,
    nopEntries,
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
    if (slot.kind === 'arm64_nop' || slot.category === 'arm64_nop') {
      return {
        ...slot,
        kind: 'arm64_nop',
        category: 'arm64_nop',
        newValue: 'NOP (1f2003d5)',
        enabled: slot.refRisk === 'safe',
        note: slot.safetyReason ?? slot.note,
      };
    }
    if (slot.kind === 'arm64_sso' && slot.insnEdits && slot.insnEdits.length > 0) {
      const safeTarget =
        profile.codename &&
        profile.codename.toLowerCase() !== slot.oldValue.toLowerCase() &&
        byteLengthUtf8(profile.codename) <= slot.maxBytes
          ? profile.codename
          : '';
      const recomputed = safeTarget ? recomputeArm64SsoEdits(slot.insnEdits, safeTarget) : null;
      return {
        ...slot,
        kind: 'arm64_sso',
        category: 'value_replace',
        newValue: safeTarget,
        insnEdits: recomputed ?? slot.insnEdits,
        enabled: Boolean(safeTarget && recomputed && slot.refRisk === 'safe'),
        note: slot.safetyReason ?? slot.note,
      };
    }
    const keySpec = specMap.get(slot.oldValue);
    if (keySpec) {
      return {
        ...slot,
        newValue: keySpec.newKey,
        category: keySpec.category,
        enabled: false,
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
      const fit = fitModelSuggestion(profile.model, slot.maxBytes, profile.codename);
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

  const elf = parseElf64Info(originalBytes);

  for (const entry of entries) {
    if (!entry.enabled) continue;
    if (entry.kind === 'arm64_nop' || entry.category === 'arm64_nop') {
      const blOff = entry.blOffset ?? entry.offsets[0];
      if (blOff === undefined || blOff < ELF_HEADER_MIN_GUARD || blOff % 4 !== 0 || blOff + 4 > out.byteLength) {
        throw new Error(`Offset BL ARM64 invalide (${blOff}) — patch annulé.`);
      }
      const inExecLoad = elf.loads.some(
        (seg) => (seg.flags & PF_X) !== 0 && blOff >= seg.offset && blOff + 4 <= seg.offset + seg.filesz
      );
      if (!elf.isArm64 || !inExecLoad) {
        throw new Error(`Offset 0x${blOff.toString(16)} hors segment exécutable ARM64 — patch annulé.`);
      }
      const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      const currentInsn = dv.getUint32(blOff, true);
      const currentHex = uint32ToLeHex(currentInsn);
      if (entry.expectedHex && currentHex !== entry.expectedHex.toLowerCase()) {
        throw new Error(
          `Instruction modifiée à 0x${blOff.toString(16)} (attendu ${entry.expectedHex}, lu ${currentHex}) — patch annulé.`
        );
      }
      if (!isArm64Bl(currentInsn)) {
        throw new Error(
          `L’instruction à 0x${blOff.toString(16)} (${currentHex}) n’est pas un BL ARM64 valide — patch annulé.`
        );
      }
      dv.setUint32(blOff, ARM64_NOP_INSN, true);
      if (uint32ToLeHex(dv.getUint32(blOff, true)) !== ARM64_NOP_HEX) {
        throw new Error('Vérification NOP échouée — patch annulé.');
      }
      appliedEntries += 1;
      replacedOccurrences += 1;
      continue;
    }

    if (entry.kind === 'arm64_sso') {
      if (!elf.isArm64) {
        throw new Error('Binaire non ARM64 — patch MOVZ/MOVK annulé.');
      }
      const rawEdits = entry.insnEdits ?? [];
      if (rawEdits.length === 0) {
        throw new Error('Aucune instruction MOVZ/MOVK à patcher.');
      }
      const recomputed = entry.newValue ? recomputeArm64SsoEdits(rawEdits, entry.newValue) : rawEdits;
      if (!recomputed) {
        throw new Error(`« ${entry.newValue} » invalide ou > ${entry.maxBytes} octets pour ce bloc SSO ARM64.`);
      }
      const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);

      // Phase 1: verify EVERY instruction BEFORE modifying ANY byte
      for (const ed of recomputed) {
        if (ed.offset < ELF_HEADER_MIN_GUARD || ed.offset % 4 !== 0 || ed.offset + 4 > out.byteLength) {
          throw new Error(`Offset MOVZ/MOVK invalide (${ed.offset}) — patch annulé.`);
        }
        const inExecLoad = elf.loads.some(
          (seg) => (seg.flags & PF_X) !== 0 && ed.offset >= seg.offset && ed.offset + 4 <= seg.offset + seg.filesz
        );
        if (!inExecLoad) {
          throw new Error(`Offset 0x${ed.offset.toString(16)} hors segment exécutable ARM64 — patch annulé.`);
        }
        const currentInsn = dv.getUint32(ed.offset, true);
        const currentHex = uint32ToLeHex(currentInsn);
        if (currentHex !== ed.expectedHex.toLowerCase()) {
          throw new Error(
            `Instruction modifiée à 0x${ed.offset.toString(16)} (attendu ${ed.expectedHex}, lu ${currentHex}) — patch annulé.`
          );
        }
        const expBytes = ed.newHex.match(/.{2}/g);
        if (!expBytes || expBytes.length !== 4) {
          throw new Error(`Nouvelle instruction invalide à 0x${ed.offset.toString(16)}.`);
        }
        const newInsn =
          (parseInt(expBytes[0], 16) |
            (parseInt(expBytes[1], 16) << 8) |
            (parseInt(expBytes[2], 16) << 16) |
            (parseInt(expBytes[3], 16) << 24)) >>>
          0;
        if (((newInsn & 0x5f800000) >>> 0) !== 0x52800000 || (newInsn & 0x1f) !== (currentInsn & 0x1f)) {
          throw new Error(`Encodage MOVZ/MOVK invalide à 0x${ed.offset.toString(16)} — patch annulé.`);
        }
      }

      // Phase 2: write & post-verify
      for (const ed of recomputed) {
        const expBytes = ed.newHex.match(/.{2}/g)!;
        const newInsn =
          (parseInt(expBytes[0], 16) |
            (parseInt(expBytes[1], 16) << 8) |
            (parseInt(expBytes[2], 16) << 16) |
            (parseInt(expBytes[3], 16) << 24)) >>>
          0;
        dv.setUint32(ed.offset, newInsn, true);
        if (uint32ToLeHex(dv.getUint32(ed.offset, true)) !== ed.newHex.toLowerCase()) {
          throw new Error(`Vérification d’écriture MOVZ/MOVK échouée à 0x${ed.offset.toString(16)}.`);
        }
        replacedOccurrences += 1;
      }
      appliedEntries += 1;
      continue;
    }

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
 * - "nop" mode: exact 4-byte AArch64 BL → NOP on verified display-model call sites (0 keys renamed, full build.prop length!)
 * - "replace" mode: standalone value-only C-string edits (0 keys renamed)
 * - "neutralize" mode (expert/risky): opt-in key renaming + standalone display-model fallback
 */
export function selectActiveInitEntries(
  mode: 'nop' | 'neutralize' | 'replace',
  keyEntries: InitPatchEntry[],
  valueEntries: InitPatchEntry[],
  nopEntries: InitPatchEntry[] = []
): InitPatchEntry[] {
  const isValidString = (e: InitPatchEntry) =>
    e.enabled &&
    e.newValue.length > 0 &&
    e.newValue !== e.oldValue &&
    byteLengthUtf8(e.newValue) <= e.maxBytes &&
    (e.kind !== 'arm64_sso' || (e.insnEdits?.length ?? 0) > 0);

  if (mode === 'nop') {
    return nopEntries.filter(
      (e) =>
        e.enabled &&
        (e.kind === 'arm64_nop' || e.category === 'arm64_nop') &&
        (e.blOffset !== undefined || e.offsets.length > 0)
    );
  }
  if (mode === 'replace') {
    return valueEntries.filter(isValidString);
  }
  const modelFallback = valueEntries.filter(
    (e) =>
      isValidString(e) &&
      STANDALONE_MODEL_CANDIDATES.some((m) => m.toLowerCase() === e.oldValue.toLowerCase())
  );
  return [...keyEntries.filter(isValidString), ...modelFallback];
}

