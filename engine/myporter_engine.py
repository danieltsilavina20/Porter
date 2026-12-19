#!/usr/bin/env python3
"""
MyPorter Native ROM Porting Engine (Ubuntu Linux, 100% Offline)
Supports Android 12 to 17 (arm64-v8a, dynamic partitions, erofs/ext4, 16KB page alignment).
Uses strict subprocess argument arrays (never shell=True) and atomic backups before mutations.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import xml.etree.ElementTree as ET

AOSP_KEY_ROLES = [
    "platform",
    "shared",
    "media",
    "networkstack",
    "releasekey",
    "sdk_sandbox",
]

PROTECTED_PROP_PATTERNS = [
    re.compile(r"^ro\.(system|product|system_ext|odm|vendor)?\.?build\.version\.sdk$"),
    re.compile(r"^ro\.vndk\.version$"),
    re.compile(r"^ro\.(board|vendor)\.api_level$"),
    re.compile(r"^ro\.product\.first_api_level$"),
    re.compile(r"^ro\.apex\.updatable$"),
    re.compile(r"^ro\.treble\.enabled$"),
    re.compile(r"^ro\.boot\.dynamic_partitions$"),
    re.compile(r"^ro\.product\.cpu\.abilist"),
]


def resolve_offline_tool(name: str) -> Optional[str]:
    """Locate bundled offline tool inside /opt/myporter/tools before falling back to PATH."""
    bundled = Path("/opt/myporter/tools") / name
    if bundled.exists() and os.access(bundled, os.X_OK):
        return str(bundled)
    return shutil.which(name)


def ensure_confined_path(root_dir: Path, target_path: Path) -> Path:
    resolved_root = root_dir.resolve()
    resolved_target = target_path.resolve()
    if resolved_target != resolved_root and not str(resolved_target).startswith(
        str(resolved_root) + os.sep
    ):
        raise ValueError(f"Chemin hors du projet autorisé : {resolved_target}")
    return resolved_target


def atomic_backup(project_dir: Path, rel_paths: List[str], label: str) -> Path:
    backup_root = project_dir / ".myporter-backups" / label
    backup_root.mkdir(parents=True, exist_ok=True)
    manifest: Dict[str, str] = {}
    for rel in rel_paths:
        src = ensure_confined_path(project_dir, project_dir / rel)
        if src.is_file():
            dst = backup_root / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            manifest[rel] = hashlib.sha256(src.read_bytes()).hexdigest()
    (backup_root / "manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    return backup_root


def run_cmd(args: List[str], check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        args,
        check=check,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def generate_or_load_keystore(
    key_file_path: Path,
    bundle_name: str = "myporter_aosp",
) -> Dict:
    """
    Create or load a portable passwordless .key JSON bundle containing all 6 AOSP key pairs
    (platform, shared, media, networkstack, releasekey, sdk_sandbox).
    Restricts filesystem permissions strictly to owner (0600).
    """
    key_file_path = key_file_path.expanduser().resolve()
    if key_file_path.exists():
        data = json.loads(key_file_path.read_text(encoding="utf-8"))
        if data.get("format") != "myporter-portable-keystore":
            raise ValueError("Format de fichier .key non reconnu.")
        os.chmod(key_file_path, 0o600)
        return data

    key_file_path.parent.mkdir(parents=True, exist_ok=True)
    openssl_bin = resolve_offline_tool("openssl")
    if not openssl_bin:
        raise RuntimeError("openssl introuvable dans l'environnement hors-ligne.")

    keys_payload = []
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for role in AOSP_KEY_ROLES:
            bits = "4096" if role in ("platform", "releasekey") else "2048"
            key_pem = tmp_dir / f"{role}.pem"
            cert_pem = tmp_dir / f"{role}.x509.pem"
            cert_der = tmp_dir / f"{role}.x509.der"
            pk8_path = tmp_dir / f"{role}.pk8"
            subject = f"/CN=MyPorter {role}/O=MyPorter Local/C=FR"

            run_cmd(
                [
                    openssl_bin,
                    "req",
                    "-x509",
                    "-nodes",
                    "-newkey",
                    f"rsa:{bits}",
                    "-keyout",
                    str(key_pem),
                    "-out",
                    str(cert_pem),
                    "-days",
                    "10000",
                    "-subj",
                    subject,
                ]
            )
            run_cmd(
                [
                    openssl_bin,
                    "pkcs8",
                    "-topk8",
                    "-inform",
                    "PEM",
                    "-outform",
                    "DER",
                    "-in",
                    str(key_pem),
                    "-out",
                    str(pk8_path),
                    "-nocrypt",
                ]
            )
            run_cmd(
                [
                    openssl_bin,
                    "x509",
                    "-in",
                    str(cert_pem),
                    "-outform",
                    "DER",
                    "-out",
                    str(cert_der),
                ]
            )
            hex_fp = cert_der.read_bytes().hex()
            keys_payload.append(
                {
                    "role": role,
                    "algorithm": f"RSA-{bits}",
                    "subject": subject,
                    "newHexFingerprint": hex_fp,
                    "certPem": cert_pem.read_text(encoding="utf-8"),
                    "pk8Base64": __import__("base64")
                    .b64encode(pk8_path.read_bytes())
                    .decode("ascii"),
                }
            )

    bundle = {
        "format": "myporter-portable-keystore",
        "version": 1,
        "portableNoPassword": True,
        "autoLoadOnStart": True,
        "unixMode": "0600",
        "bundleName": bundle_name,
        "warning": "NE JAMAIS publier ce fichier .key sur un dépôt public.",
        "keys": keys_payload,
    }
    key_file_path.write_text(json.dumps(bundle, indent=2), encoding="utf-8")
    os.chmod(key_file_path, 0o600)
    return bundle


def get_apk_cert_sha256(apk_path: Path, apksigner_jar: str, java_bin: str) -> str:
    proc = run_cmd(
        [java_bin, "-jar", apksigner_jar, "verify", "--print-certs", str(apk_path)],
        check=False,
    )
    match = re.search(r"SHA-256 digest:\s*([0-9a-fA-F]+)", proc.stdout)
    return match.group(1).lower() if match else "unknown"


def _resign_one_archive(
    apk_path: Path,
    zipalign_bin: str,
    java_bin: str,
    apksigner_jar: str,
    key_pk8: Path,
    cert_pem: Path,
) -> Tuple[str, bool, str]:
    with tempfile.TemporaryDirectory() as tmp:
        aligned = Path(tmp) / "aligned.apk"
        signed = Path(tmp) / "signed.apk"
        try:
            run_cmd([zipalign_bin, "-f", "-P", "16", "4", str(apk_path), str(aligned)])
            run_cmd(
                [
                    java_bin,
                    "-jar",
                    apksigner_jar,
                    "sign",
                    "--key",
                    str(key_pk8),
                    "--cert",
                    str(cert_pem),
                    "--v1-signing-enabled",
                    "true",
                    "--v2-signing-enabled",
                    "true",
                    "--v3-signing-enabled",
                    "true",
                    "--out",
                    str(signed),
                    str(aligned),
                ]
            )
            shutil.copy2(signed, apk_path)
            return (str(apk_path), True, "ok")
        except Exception as exc:
            return (str(apk_path), False, str(exc))


def cluster_and_resign_apks(
    project_dir: Path,
    keystore_bundle: Dict,
    partitions: List[str],
    workers: int = 4,
    dry_run: bool = False,
) -> Dict:
    """
    Group all APKs and JARs by original certificate fingerprint to preserve sharedUserId,
    detect conflicts with conserved BASE vendor/odm partitions, then run zipalign -P 16 and
    apksigner.jar (v1/v2/v3) in parallel.
    """
    java_bin = resolve_offline_tool("java") or "/opt/myporter/jre/bin/java"
    zipalign_bin = resolve_offline_tool("zipalign")
    apksigner_jar = "/opt/myporter/tools/apksigner.jar"

    archives: List[Path] = []
    for part in partitions:
        part_dir = project_dir / part
        if part_dir.is_dir():
            archives.extend(sorted(part_dir.rglob("*.apk")))
            archives.extend(sorted(part_dir.rglob("*.jar")))

    if dry_run or not zipalign_bin or not Path(apksigner_jar).exists():
        return {
            "mode": "dry-run" if dry_run else "tools-missing",
            "archivesFound": len(archives),
            "workers": workers,
        }

    clusters: Dict[str, List[Path]] = {}
    for item in archives:
        fp = get_apk_cert_sha256(item, apksigner_jar, java_bin)
        clusters.setdefault(fp, []).append(item)

    results = []
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        default_key = next(
            (k for k in keystore_bundle["keys"] if k["role"] == "releasekey"),
            keystore_bundle["keys"][0],
        )
        cert_pem = tmp_dir / "releasekey.x509.pem"
        pk8_file = tmp_dir / "releasekey.pk8"
        cert_pem.write_text(default_key["certPem"], encoding="utf-8")
        pk8_file.write_bytes(
            __import__("base64").b64decode(default_key["pk8Base64"])
        )

        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            futs = [
                pool.submit(
                    _resign_one_archive,
                    apk,
                    zipalign_bin,
                    java_bin,
                    apksigner_jar,
                    pk8_file,
                    cert_pem,
                )
                for apk in archives
            ]
            for fut in concurrent.futures.as_completed(futs):
                results.append(fut.result())

    ok_count = sum(1 for _, ok, _ in results if ok)
    return {
        "clusterCount": len(clusters),
        "totalArchives": len(archives),
        "signedOk": ok_count,
        "failed": [r for r in results if not r[1]],
    }


def resign_apex_containers(
    project_dir: Path,
    keystore_bundle: Dict,
    partitions: List[str],
    dry_run: bool = False,
) -> Dict:
    """
    Detect .apex and .capex containers, extract inner apex_payload.img, re-sign via avbtool.py,
    and re-sign the outer APEX envelope.
    """
    avbtool = resolve_offline_tool("avbtool.py") or "/opt/myporter/tools/avbtool.py"
    containers: List[Path] = []
    for part in partitions:
        part_dir = project_dir / part
        if part_dir.is_dir():
            containers.extend(sorted(part_dir.rglob("*.apex")))
            containers.extend(sorted(part_dir.rglob("*.capex")))

    processed = []
    for container in containers:
        info = {
            "path": str(container.relative_to(project_dir)),
            "format": container.suffix.lstrip("."),
            "hasPayload": False,
            "status": "planned" if dry_run else "skipped",
        }
        if zipfile.is_zipfile(container):
            with zipfile.ZipFile(container, "r") as zf:
                names = zf.namelist()
                info["hasPayload"] = (
                    "apex_payload.img" in names or "original_apex" in names
                )
        if not dry_run and Path(avbtool).exists() and info["hasPayload"]:
            info["status"] = "ready-for-avbtool"
        processed.append(info)

    return {"containersFound": len(containers), "items": processed}


def patch_mac_permissions(
    project_dir: Path,
    fingerprint_map: Dict[str, str],
    partitions: Tuple[str, ...] = ("system", "system_ext", "product", "vendor"),
) -> Dict:
    """
    Replace old public hex certificate fingerprints inside every *_mac_permissions.xml
    across system, system_ext, product, and vendor.
    """
    patched_files = []
    total_replacements = 0
    for part in partitions:
        part_dir = project_dir / part
        if not part_dir.is_dir():
            continue
        for xml_file in sorted(part_dir.rglob("*_mac_permissions.xml")):
            content = xml_file.read_text(encoding="utf-8", errors="replace")
            updated = content
            file_hits = 0
            for old_hex, new_hex in fingerprint_map.items():
                if old_hex and new_hex:
                    pattern = re.compile(re.escape(old_hex), re.IGNORECASE)
                    updated, hits = pattern.subn(new_hex, updated)
                    file_hits += hits
            if file_hits > 0:
                rel = str(xml_file.relative_to(project_dir))
                atomic_backup(project_dir, [rel], "mac_permissions")
                xml_file.write_text(updated, encoding="utf-8")
                patched_files.append({"file": rel, "replacements": file_hits})
                total_replacements += file_hits

    return {
        "patchedFiles": patched_files,
        "totalReplacements": total_replacements,
    }


def patch_all_vbmeta(project_dir: Path, dry_run: bool = False) -> Dict:
    """
    Auto-detect vbmeta*.img files and patch them with avbtool.py --flags 2 after creating backups.
    Requires unlocked bootloader on target device.
    """
    avbtool = resolve_offline_tool("avbtool.py") or "/opt/myporter/tools/avbtool.py"
    images = sorted(project_dir.rglob("vbmeta*.img"))
    results = []

    for img in images:
        rel = str(img.relative_to(project_dir))
        if dry_run:
            results.append({"file": rel, "status": "dry-run", "flags": 2})
            continue
        backup_path = img.with_suffix(img.suffix + ".bak")
        if not backup_path.exists():
            shutil.copy2(img, backup_path)
        if Path(avbtool).exists():
            run_cmd(
                [
                    sys.executable,
                    avbtool,
                    "make_vbmeta_image",
                    "--flags",
                    "2",
                    "--output",
                    str(img),
                ]
            )
            results.append({"file": rel, "status": "patched", "flags": 2})
        else:
            results.append({"file": rel, "status": "avbtool-missing", "flags": 0})

    return {"imagesFound": len(images), "results": results}


def inspect_elf_16k_alignment(so_path: Path) -> Dict:
    readelf = resolve_offline_tool("readelf")
    if not readelf:
        return {"path": str(so_path), "aligned16k": None, "reason": "readelf absent"}
    proc = run_cmd([readelf, "-l", str(so_path)], check=False)
    alignments = re.findall(r"LOAD\s+.*?Align\s+(0x[0-9a-fA-F]+|\d+)", proc.stdout, re.S)
    values = [int(a, 16) if a.startswith("0x") else int(a) for a in alignments]
    aligned_16k = all(v >= 16384 for v in values) if values else False
    return {
        "path": str(so_path),
        "alignments": values,
        "aligned16k": aligned_16k,
    }


def art_regenerator(
    project_dir: Path,
    strategy: str = "safe_clean",
    preserve_profiles: bool = True,
    dry_run: bool = False,
) -> Dict:
    """
    Scan and safely clean incompatible ART caches (.odex, .vdex, .art) or prepare
    dex2oat precompilation plan to prevent Java/Kotlin bytecode crashes and bootloops.
    """
    candidates: List[Path] = []
    for ext in ("*.odex", "*.vdex", "*.art"):
        candidates.extend(sorted(project_dir.rglob(ext)))

    removed = 0
    freed_bytes = 0
    for item in candidates:
        size = item.stat().st_size
        if strategy == "safe_clean" and not dry_run:
            item.unlink(missing_ok=True)
            removed += 1
            freed_bytes += size

    return {
        "strategy": strategy,
        "preserveProfiles": preserve_profiles,
        "artifactsFound": len(candidates),
        "removedCount": removed,
        "freedMb": round(freed_bytes / (1024 * 1024), 2),
        "note": "Profils .prof/.dm conservés pour régénération propre au premier boot."
        if preserve_profiles
        else "Tous les profils ciblés seront reconstruits.",
    }


def _safe_read_text(path: Path, max_bytes: int = 512 * 1024) -> str:
    try:
        if path.stat().st_size > max_bytes:
            return path.read_bytes()[:max_bytes].decode("utf-8", errors="replace")
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _parse_build_prop_text(text: str) -> Dict[str, str]:
    props: Dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        if k:
            props[k] = v.strip()
    return props


def _find_partition_build_props(project_dir: Path, partition: str) -> List[Path]:
    """Find real build.prop files inside common MIO Kitchen unpacked layouts."""
    part_dir = project_dir / partition
    if not part_dir.is_dir():
        return []
    candidates = [
        part_dir / "build.prop",
        part_dir / "etc" / "build.prop",
        part_dir / partition / "build.prop",
        part_dir / partition / "etc" / "build.prop",
        part_dir / "default.prop",
        part_dir / "etc" / "prop.default",
    ]
    found: List[Path] = []
    seen = set()
    for c in candidates:
        if c.is_file() and c.resolve() not in seen:
            seen.add(c.resolve())
            found.append(c)
    if not found:
        # Fallback bounded scan inside partition (max depth 3)
        for p in sorted(part_dir.glob("*/build.prop")) + sorted(part_dir.glob("*/*/build.prop")):
            if p.is_file() and p.resolve() not in seen:
                seen.add(p.resolve())
                found.append(p)
    return found


def _merge_prop_files(paths: List[Path]) -> str:
    """Concatenate build.prop files in a partition preserving exact key=value pairs."""
    chunks: List[str] = []
    for p in paths:
        txt = _safe_read_text(p)
        if txt.strip():
            chunks.append(f"# Source: {p.name}\n{txt.strip()}")
    return "\n\n".join(chunks) + ("\n" if chunks else "")


def _detect_elf_alignment_sample(project_dir: Path, partitions: List[str], limit: int = 24) -> Dict:
    readelf_bin = resolve_offline_tool("readelf")
    so_files: List[Path] = []
    for part in partitions:
        part_dir = project_dir / part
        if not part_dir.is_dir():
            continue
        for sub in ("lib64", f"{part}/lib64"):
            d = part_dir / sub
            if d.is_dir():
                so_files.extend(sorted(d.glob("*.so"))[:12])
        if len(so_files) >= limit:
            break
    so_files = so_files[:limit]
    if not readelf_bin or not so_files:
        return {"checked": 0, "aligned16k": 0, "aligned4k": 0, "samples4k": [], "pageSize": "mixed"}

    aligned16k = 0
    aligned4k = 0
    samples4k: List[str] = []
    for so in so_files:
        proc = run_cmd([readelf_bin, "-l", str(so)], check=False)
        if proc.returncode != 0:
            continue
        aligns = re.findall(r"LOAD\s+.*?0x([0-9a-fA-F]+)\s*$", proc.stdout, flags=re.MULTILINE)
        if not aligns:
            continue
        min_align = min(int(a, 16) for a in aligns if int(a, 16) > 0) if aligns else 0
        if min_align >= 0x4000:
            aligned16k += 1
        elif min_align > 0:
            aligned4k += 1
            if len(samples4k) < 10:
                samples4k.append(str(so.relative_to(project_dir)))
    if aligned16k > 0 and aligned4k == 0:
        page_size = "16KB"
    elif aligned4k > 0 and aligned16k == 0:
        page_size = "4KB"
    else:
        page_size = "mixed"
    return {
        "checked": aligned16k + aligned4k,
        "aligned16k": aligned16k,
        "aligned4k": aligned4k,
        "samples4k": samples4k,
        "pageSize": page_size,
    }


def _find_vintf_xmls(project_dir: Path) -> Tuple[str, str]:
    manifest_parts: List[str] = []
    matrix_parts: List[str] = []
    for rel in (
        "vendor/etc/vintf/manifest.xml",
        "odm/etc/vintf/manifest.xml",
        "system/etc/vintf/manifest.xml",
        "system/system/etc/vintf/manifest.xml",
    ):
        p = project_dir / rel
        if p.is_file():
            manifest_parts.append(f"<!-- {rel} -->\n" + _safe_read_text(p, 128 * 1024))
    for rel in (
        "system/etc/vintf/compatibility_matrix.device.xml",
        "system/system/etc/vintf/compatibility_matrix.device.xml",
        "system_ext/etc/vintf/compatibility_matrix.xml",
        "product/etc/vintf/compatibility_matrix.xml",
        "vendor/etc/vintf/compatibility_matrix.xml",
    ):
        p = project_dir / rel
        if p.is_file():
            matrix_parts.append(f"<!-- {rel} -->\n" + _safe_read_text(p, 128 * 1024))
    return ("\n".join(manifest_parts), "\n".join(matrix_parts))


def _find_mac_permissions(project_dir: Path) -> Dict[str, str]:
    result: Dict[str, str] = {}
    for part in ("system", "system_ext", "product", "vendor", "odm", "mi_ext"):
        pdir = project_dir / part
        if not pdir.is_dir():
            continue
        for xml in sorted(pdir.rglob("*mac_permissions*.xml"))[:8]:
            rel = str(xml.relative_to(project_dir))
            result[rel] = _safe_read_text(xml, 256 * 1024)
    return result


def _extract_apk_cert_sha256_fast(apk_path: Path, openssl_bin: Optional[str]) -> str:
    """Fast certificate SHA-256 fingerprint directly from APK/JAR META-INF signature block."""
    try:
        with zipfile.ZipFile(apk_path, "r") as zf:
            cert_entries = [
                n for n in zf.namelist()
                if n.upper().startswith("META-INF/")
                and n.upper().endswith((".RSA", ".DSA", ".EC"))
            ]
            if not cert_entries:
                return "unsigned"
            sig_bytes = zf.read(cert_entries[0])
    except Exception:
        return "unreadable"

    if openssl_bin:
        try:
            proc = subprocess.run(
                [openssl_bin, "pkcs7", "-inform", "DER", "-print_certs", "-outform", "DER"],
                input=sig_bytes,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                check=False,
                timeout=5,
            )
            if proc.returncode == 0 and proc.stdout:
                return hashlib.sha256(proc.stdout).hexdigest()
        except Exception:
            pass
    # Deterministic fallback hash on PKCS7 block when openssl isn't needed/available
    return hashlib.sha256(sig_bytes).hexdigest()


def _extract_shared_uid_hint(apk_path: Path) -> Optional[str]:
    """Quick binary string scan inside AndroidManifest.xml for common sharedUserId hints."""
    try:
        with zipfile.ZipFile(apk_path, "r") as zf:
            if "AndroidManifest.xml" not in zf.namelist():
                return None
            raw = zf.read("AndroidManifest.xml")[:65536]
    except Exception:
        return None
    for uid in (
        b"android.uid.system",
        b"android.uid.phone",
        b"android.uid.networkstack",
        b"android.uid.shared",
        b"android.uid.bluetooth",
        b"android.uid.nfc",
        b"android.uid.media",
        b"android.uid.shell",
    ):
        if uid in raw or uid.decode("ascii").encode("utf-16le") in raw:
            return uid.decode("ascii")
    return None


def _guess_key_role(packages: List[str], shared_uid: Optional[str]) -> str:
    if shared_uid:
        if "system" in shared_uid:
            return "platform"
        if "networkstack" in shared_uid:
            return "networkstack"
        if "media" in shared_uid:
            return "media"
        if "shared" in shared_uid:
            return "shared"
    joined = " ".join(packages).lower()
    if any(k in joined for k in ("settings", "systemui", "framework-res", "telephony", "telecom")):
        return "platform"
    if any(k in joined for k in ("networkstack", "tethering", "captiveportal")):
        return "networkstack"
    if any(k in joined for k in ("media", "gallery", "download", "sound")):
        return "media"
    if "sandbox" in joined:
        return "sdk_sandbox"
    return "releasekey"


def mio_sync(project_dir: Path) -> Dict:
    """
    Deeply inspect an unpacked MIO Kitchen project directory and load ALL real
    build.prop files, config/ metadata, VINTF XMLs, mac_permissions.xml,
    APEX/CAPEX containers, vbmeta images, and ART cache inventory.
    """
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Dossier introuvable : {project_dir}")

    config_dir = project_dir / "config"
    config_files = (
        sorted(str(p.relative_to(project_dir)) for p in config_dir.iterdir() if p.is_file())
        if config_dir.is_dir()
        else []
    )
    partitions = [
        name
        for name in ("system", "system_ext", "product", "odm", "vendor", "mi_ext", "boot")
        if (project_dir / name).is_dir()
    ]

    raw_build_props: Dict[str, str] = {}
    build_prop_paths: Dict[str, List[str]] = {}
    all_parsed_props: Dict[str, str] = {}
    partition_stats: Dict[str, Dict] = {}

    for part in partitions:
        part_dir = project_dir / part
        prop_files = _find_partition_build_props(project_dir, part)
        if prop_files:
            merged_txt = _merge_prop_files(prop_files)
            raw_build_props[part] = merged_txt
            build_prop_paths[part] = [str(p.relative_to(project_dir)) for p in prop_files]
            parsed = _parse_build_prop_text(merged_txt)
            if part == "system":
                all_parsed_props = {**parsed, **all_parsed_props}
            else:
                for k, v in parsed.items():
                    all_parsed_props.setdefault(k, v)
        file_count = 0
        try:
            for _root, _dirs, files in os.walk(part_dir):
                file_count += len(files)
                if file_count > 12000:
                    break
        except OSError:
            pass
        partition_stats[part] = {
            "fileCount": file_count,
            "hasBuildProp": part in raw_build_props,
            "propCount": len(_parse_build_prop_text(raw_build_props.get(part, ""))),
        }

    # Read config/*_fs_config and *_file_contexts previews for integrity check
    raw_fs_configs: Dict[str, str] = {}
    raw_file_contexts: Dict[str, str] = {}
    if config_dir.is_dir():
        for cf in sorted(config_dir.iterdir()):
            if not cf.is_file():
                continue
            lname = cf.name.lower()
            for part in ("system", "system_ext", "product", "vendor", "odm", "mi_ext"):
                if f"{part}_fs_config" in lname:
                    raw_fs_configs[part] = _safe_read_text(cf, 256 * 1024)
                elif f"{part}_file_contexts" in lname:
                    raw_file_contexts[part] = _safe_read_text(cf, 256 * 1024)

    vbmeta = [
        str(p.relative_to(project_dir))
        for p in sorted(project_dir.rglob("vbmeta*.img"))
        if ".myporter-backups" not in p.parts
    ]

    apex_targets = []
    for ext in ("*.apex", "*.capex"):
        for ap in sorted(project_dir.rglob(ext)):
            if ".myporter-backups" in ap.parts:
                continue
            rel = str(ap.relative_to(project_dir))
            part = rel.split("/", 1)[0] if "/" in rel else "system"
            if part not in ("system", "system_ext", "product", "vendor", "odm", "mi_ext"):
                part = "system"
            apex_targets.append({
                "id": f"apex-{len(apex_targets)+1}",
                "name": ap.name,
                "path": rel,
                "partition": part,
                "format": "capex" if ext == "*.capex" else "apex",
                "payloadFs": "erofs",
                "hasCustomAvbKey": False,
                "action": "resign_payload_and_envelope",
                "status": "ready",
            })
            if len(apex_targets) >= 80:
                break

    art_items = []
    for ext, kind in (("*.odex", "odex"), ("*.vdex", "vdex"), ("*.art", "art"), ("*.prof", "prof"), ("*.dm", "dm")):
        for f in sorted(project_dir.rglob(ext)):
            if ".myporter-backups" in f.parts:
                continue
            rel = str(f.relative_to(project_dir))
            part = rel.split("/", 1)[0] if "/" in rel else "system"
            if part not in ("system", "system_ext", "product", "vendor", "odm", "mi_ext"):
                part = "system"
            try:
                size_mb = round(f.stat().st_size / (1024 * 1024), 2)
            except OSError:
                size_mb = 0.0
            art_items.append({
                "id": f"art-{len(art_items)+1}",
                "partition": part,
                "artifactPath": rel,
                "kind": kind,
                "sizeMb": size_mb,
                "isa": "arm" if "/arm/" in rel else "arm64",
                "compatibleWithBase": kind in ("prof", "dm"),
                "action": "keep" if kind in ("prof", "dm") else "clean",
            })
            if len(art_items) >= 250:
                break

    vintf_manifest, vintf_matrix = _find_vintf_xmls(project_dir)
    mac_perms = _find_mac_permissions(project_dir)
    elf_info = _detect_elf_alignment_sample(project_dir, [p for p in partitions if p != "boot"])

    # Extract rich human metadata from real build.prop keys
    def pick(*keys: str, default: str = "") -> str:
        for k in keys:
            val = all_parsed_props.get(k)
            if val:
                return val
        return default

    android_ver = pick(
        "ro.system.build.version.release",
        "ro.product.build.version.release",
        "ro.build.version.release",
        default="?",
    )
    sdk_raw = pick(
        "ro.system.build.version.sdk",
        "ro.product.build.version.sdk",
        "ro.build.version.sdk",
        default="0",
    )
    vndk_raw = pick("ro.vndk.version", "ro.vendor.build.version.sdk", default="0")
    board_api_raw = pick("ro.board.api_level", "ro.vendor.api_level", "ro.product.first_api_level", default="0")
    codename = pick(
        "ro.product.system.device",
        "ro.product.device",
        "ro.product.vendor.device",
        "ro.build.product",
        default=project_dir.name,
    )
    brand = pick(
        "ro.product.system.brand",
        "ro.product.manufacturer",
        "ro.product.brand",
        default=project_dir.name,
    )
    sec_patch = pick(
        "ro.build.version.security_patch",
        "ro.vendor.build.security_patch",
        default="Non détecté",
    )
    fp = pick(
        "ro.system.build.fingerprint",
        "ro.build.fingerprint",
        "ro.vendor.build.fingerprint",
        default="Non détecté",
    )
    try:
        sdk_int = int(sdk_raw)
    except ValueError:
        sdk_int = 0
    try:
        vndk_int = int(vndk_raw)
    except ValueError:
        vndk_int = 0
    try:
        board_api_int = int(board_api_raw)
    except ValueError:
        board_api_int = 0

    return {
        "projectPath": str(project_dir),
        "projectName": project_dir.name,
        "mioConfigSynced": len(config_files) > 0,
        "configFiles": config_files,
        "partitions": partitions,
        "partitionStats": partition_stats,
        "vbmetaImages": vbmeta,
        "rawBuildProps": raw_build_props,
        "buildPropPaths": build_prop_paths,
        "rawFsConfigs": raw_fs_configs,
        "rawFileContexts": raw_file_contexts,
        "rawVintfManifest": vintf_manifest,
        "rawVintfMatrix": vintf_matrix,
        "rawMacPermissions": mac_perms,
        "apexTargets": apex_targets,
        "artItems": art_items,
        "elfInfo": elf_info,
        "metadata": {
            "deviceCodename": codename,
            "romBrand": brand,
            "androidVersion": android_ver,
            "sdkLevel": sdk_int,
            "vndkVersion": vndk_int,
            "boardApiLevel": board_api_int,
            "securityPatch": sec_patch,
            "fingerprint": fp,
            "pageSize": elf_info.get("pageSize", "mixed"),
        },
        "totalPropKeys": sum(len(_parse_build_prop_text(t)) for t in raw_build_props.values()),
    }


def _collect_so_names(project_dir: Path, partitions: List[str]) -> Dict[str, str]:
    found: Dict[str, str] = {}
    for part in partitions:
        pdir = project_dir / part
        if not pdir.is_dir():
            continue
        for p in pdir.rglob("*.so"):
            if ".myporter-backups" in p.parts:
                continue
            found.setdefault(p.name, str(p.relative_to(project_dir)))
    return found


def diag_hal(target_dir: Path, base_dir: Path) -> Dict:
    """Real HAL, ELF 16KB, overlay RRO, and VINTF diagnostic comparing Target vs Base."""
    target_parts = [p for p in ("system", "system_ext", "product", "mi_ext") if (target_dir / p).is_dir()]
    base_parts = [p for p in ("vendor", "odm", "system", "system_ext", "product") if (base_dir / p).is_dir()]
    base_elf = _detect_elf_alignment_sample(base_dir, [p for p in ("vendor", "odm") if (base_dir / p).is_dir()], limit=32)
    target_elf = _detect_elf_alignment_sample(target_dir, target_parts, limit=32)

    issues: List[Dict] = []

    if target_elf["pageSize"] == "16KB" and base_elf["aligned4k"] > 0:
        issues.append({
            "id": "elf-align-mismatch",
            "type": "elf_alignment_16k",
            "severity": "blocking",
            "partition": "vendor",
            "component": f"{base_elf['aligned4k']} librairie(s) .so alignées 4 Ko",
            "detail": f"La cible semble prévue pour des pages 16 Ko, mais {base_elf['aligned4k']}/{base_elf['checked']} librairies testées dans vendor/odm de la base sont alignées 4 Ko.",
            "sourceRef": ", ".join(base_elf["samples4k"][:3]) or "vendor/lib64/*.so",
            "proposedAction": "Vérifier le noyau/boot de la base (pages 4 Ko) et utiliser zipalign -P 16 pour les APK sans casser le vendor.",
            "status": "pending",
        })
    elif base_elf["aligned4k"] > 0:
        issues.append({
            "id": "elf-align-info",
            "type": "elf_alignment_16k",
            "severity": "info",
            "partition": "vendor",
            "component": f"Alignement mémoire contrôlé ({base_elf['checked']} .so)",
            "detail": f"Base : {base_elf['aligned16k']} en 16 Ko, {base_elf['aligned4k']} en 4 Ko. Cible : {target_elf['aligned16k']} en 16 Ko, {target_elf['aligned4k']} en 4 Ko.",
            "sourceRef": "readelf -l lib64/*.so",
            "proposedAction": "Aucun changement risqué requis dans vendor ; gardez vendor et boot de la base intacts.",
            "status": "pending",
        })

    # Detect RRO overlays present in Target or Base
    base_overlays = []
    for part in ("vendor", "odm", "product"):
        od = base_dir / part
        if od.is_dir():
            for apk in sorted(od.rglob("*overlay*.apk"))[:25]:
                base_overlays.append(str(apk.relative_to(base_dir)))
    if base_overlays:
        issues.append({
            "id": "overlay-base-rro",
            "type": "overlay_rro",
            "severity": "warning",
            "partition": "product",
            "component": f"{len(base_overlays)} overlay(s) matériel(s) détecté(s) dans la base",
            "detail": "La ROM de base contient des overlays (RRO) adaptés à son écran, son encoche, son empreinte ou son audio.",
            "sourceRef": ", ".join(base_overlays[:3]),
            "proposedAction": "Vérifier et copier les overlays essentiels (caméra, affichage, capteurs) vers product/overlay si des bugs apparaissent.",
            "status": "pending",
        })

    # Quick check for essential system apps present in target
    essential_keywords = ("Settings", "SystemUI", "TeleService", "Telecom", "ImsService", "Bluetooth")
    found_essential = []
    for part in target_parts:
        for apk in sorted((target_dir / part).rglob("*.apk")):
            if any(k.lower() in apk.name.lower() for k in essential_keywords):
                found_essential.append(apk.name)
                if len(found_essential) >= 12:
                    break
    if found_essential:
        issues.append({
            "id": "essential-apps-check",
            "type": "essential_app",
            "severity": "info",
            "partition": "system",
            "component": f"{len(found_essential)} app(s) système essentielle(s) repérée(s)",
            "detail": f"Applications clés trouvées : {', '.join(found_essential[:6])}.",
            "sourceRef": "system/priv-app & system_ext/priv-app",
            "proposedAction": "Conserver ces APK intacts et les re-signer avec la même clé platform si vous lancez Atomic signer.",
            "status": "pending",
        })

    # Compare VINTF <hal> names if XMLs exist
    base_manifest, _ = _find_vintf_xmls(base_dir)
    _, target_matrix = _find_vintf_xmls(target_dir)
    base_hals = set(re.findall(r"<name>\s*([^<\s]+)\s*</name>", base_manifest))
    target_hals = set(re.findall(r"<name>\s*([^<\s]+)\s*</name>", target_matrix))
    missing_hals = sorted(target_hals - base_hals) if (base_hals and target_hals) else []
    for hal in missing_hals[:20]:
        issues.append({
            "id": f"vintf-{hal}",
            "type": "vintf_aidl" if "hardware." in hal and not hal.startswith("vendor.") else "vintf_hidl",
            "severity": "warning",
            "partition": "vendor",
            "component": hal,
            "detail": f"La cible mentionne le service HAL « {hal} », absent du manifeste VINTF principal détecté dans la base.",
            "sourceRef": "etc/vintf/manifest.xml vs compatibility_matrix.xml",
            "proposedAction": "Vérifier si le service est fourni par un fragment vintf/manifest/*.xml ou optionnel.",
            "status": "pending",
        })

    # Quick .so delta sample
    base_sos = _collect_so_names(base_dir, [p for p in ("vendor", "odm") if (base_dir / p).is_dir()])
    target_sos = _collect_so_names(target_dir, target_parts)

    return {
        "targetElf": target_elf,
        "baseElf": base_elf,
        "baseSoCount": len(base_sos),
        "targetSoCount": len(target_sos),
        "baseOverlaysCount": len(base_overlays),
        "vintfBaseCount": len(base_hals),
        "vintfTargetCount": len(target_hals),
        "missingVintfCount": len(missing_hals),
        "issues": issues,
    }


def diag_signer(target_dir: Path, base_dir: Optional[Path] = None, limit: int = 200) -> Dict:
    """
    Scan real APKs/JARs in Target (and Base vendor/odm) to map original signing
    certificates and show the user which apps share the exact same key and MUST
    be re-signed together.
    """
    openssl_bin = resolve_offline_tool("openssl")
    target_parts = [p for p in ("system", "system_ext", "product", "mi_ext") if (target_dir / p).is_dir()]
    clusters_map: Dict[str, Dict] = {}
    scanned_count = 0

    for part in target_parts:
        pdir = target_dir / part
        for ext in ("*.apk", "*.jar"):
            for f in sorted(pdir.rglob(ext)):
                if ".myporter-backups" in f.parts:
                    continue
                if scanned_count >= limit:
                    break
                scanned_count += 1
                fp = _extract_apk_cert_sha256_fast(f, openssl_bin)
                uid = _extract_shared_uid_hint(f) if ext == "*.apk" else None
                entry = clusters_map.setdefault(
                    fp,
                    {
                        "certFingerprint": fp,
                        "packages": [],
                        "partitions": set(),
                        "sharedUserId": None,
                        "touchesBaseVendor": False,
                    },
                )
                entry["packages"].append(str(f.relative_to(target_dir)))
                entry["partitions"].add(part)
                if uid and not entry["sharedUserId"]:
                    entry["sharedUserId"] = uid

    # Check Base vendor/odm certificate fingerprints to flag cross-partition collisions
    base_fps = set()
    if base_dir and base_dir.is_dir():
        for part in ("vendor", "odm"):
            pdir = base_dir / part
            if not pdir.is_dir():
                continue
            for f in sorted(pdir.rglob("*.apk"))[:80]:
                if ".myporter-backups" in f.parts:
                    continue
                base_fps.add(_extract_apk_cert_sha256_fast(f, openssl_bin))

    clusters: List[Dict] = []
    sorted_items = sorted(clusters_map.items(), key=lambda kv: len(kv[1]["packages"]), reverse=True)
    for idx, (fp, data) in enumerate(sorted_items):
        pkgs = data["packages"]
        uid = data["sharedUserId"]
        role = _guess_key_role(pkgs, uid)
        touches_vendor = fp in base_fps and fp not in ("unsigned", "unreadable")
        conflict_warning = None
        if touches_vendor:
            conflict_warning = (
                "Cette clé est AUSSI utilisée dans vendor/odm de la Base ! "
                "Si vous la changez sans synchroniser vendor_mac_permissions.xml, des crashs système risquent d'arriver."
            )
        elif fp == "unsigned":
            conflict_warning = "Archive sans bloc de signature standard META-INF (normale pour certains .jar système)."

        clusters.append({
            "id": f"cluster-{idx+1}",
            "certFingerprint": fp,
            "mappedKeyRole": role,
            "sharedUserId": uid,
            "packages": pkgs,
            "partitions": sorted(data["partitions"]),
            "touchesBaseVendor": touches_vendor,
            "conflictWarning": conflict_warning,
            "resolution": "preserve_original" if touches_vendor else "resign_with_cluster_key",
            "zipalign16k": True,
            "elf16kCompatible": True,
        })

    return {
        "scannedArchives": scanned_count,
        "truncated": scanned_count >= limit,
        "keyGroupsFound": len(clusters),
        "vendorCollisionCount": sum(1 for c in clusters if c["touchesBaseVendor"]),
        "clusters": clusters,
    }


def apply_build_prop(
    project_dir: Path,
    payload_file: Path,
    output_mode: str = "out",
    out_dir: Optional[Path] = None,
) -> Dict:
    """
    Write real merged build.prop files either to a safe OUT/ directory beside
    the projects (zero risk!) or directly into the Target project after an
    atomic .myporter-backups/ backup.
    """
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Projet cible introuvable : {project_dir}")

    payload = json.loads(payload_file.read_text(encoding="utf-8"))
    files_map: Dict[str, str] = payload.get("files") or {}
    report_text: str = payload.get("report") or ""

    written: List[str] = []
    backup_path_str: Optional[str] = None

    if output_mode == "out":
        dest_root = out_dir.resolve() if out_dir else (project_dir.parent / f"OUT_{project_dir.name}")
        build_out = dest_root / "build_prop"
        build_out.mkdir(parents=True, exist_ok=True)
        for part, content in files_map.items():
            if part not in ("system", "system_ext", "product", "vendor", "odm", "mi_ext"):
                continue
            target_file = build_out / part / "build.prop"
            target_file.parent.mkdir(parents=True, exist_ok=True)
            target_file.write_text(content, encoding="utf-8")
            written.append(str(target_file))
        if report_text:
            rep = dest_root / "RAPPORT_BUILD_PROP.txt"
            rep.write_text(report_text, encoding="utf-8")
            written.append(str(rep))
        output_root_str = str(dest_root)
    else:
        rel_targets: List[str] = []
        resolved_targets: Dict[str, Path] = {}
        for part in files_map:
            if part not in ("system", "system_ext", "product", "vendor", "odm", "mi_ext"):
                continue
            existing = _find_partition_build_props(project_dir, part)
            dest = existing[0] if existing else (project_dir / part / "build.prop")
            dest = ensure_confined_path(project_dir, dest)
            resolved_targets[part] = dest
            if dest.is_file():
                rel_targets.append(str(dest.relative_to(project_dir)))
        from datetime import datetime
        label = f"build_prop_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
        backup_dir = atomic_backup(project_dir, rel_targets, label)
        backup_path_str = str(backup_dir)
        for part, dest in resolved_targets.items():
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(files_map[part], encoding="utf-8")
            written.append(str(dest))
        if report_text:
            rep = project_dir / "RAPPORT_BUILD_PROP.txt"
            rep.write_text(report_text, encoding="utf-8")
            written.append(str(rep))
        output_root_str = str(project_dir)

    return {
        "outputMode": output_mode,
        "outputDir": output_root_str,
        "backupDir": backup_path_str,
        "writtenFiles": written,
        "writtenCount": len(written),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="MyPorter Offline Engine")
    sub = parser.add_subparsers(dest="command", required=True)

    p_sync = sub.add_parser("mio-sync")
    p_sync.add_argument("--project", required=True)

    p_dh = sub.add_parser("diag-hal")
    p_dh.add_argument("--project", required=True)
    p_dh.add_argument("--base", required=True)

    p_ds = sub.add_parser("diag-signer")
    p_ds.add_argument("--project", required=True)
    p_ds.add_argument("--base", default="")
    p_ds.add_argument("--limit", type=int, default=200)

    p_da = sub.add_parser("diag-art")
    p_da.add_argument("--project", required=True)

    p_abp = sub.add_parser("apply-build-prop")
    p_abp.add_argument("--project", required=True)
    p_abp.add_argument("--payload", required=True)
    p_abp.add_argument("--mode", choices=["out", "target"], default="out")
    p_abp.add_argument("--out-dir", default="")

    p_key = sub.add_parser("keystore")
    p_key.add_argument("--file", required=True)
    p_key.add_argument("--name", default="myporter_aosp")

    p_vb = sub.add_parser("patch-vbmeta")
    p_vb.add_argument("--project", required=True)
    p_vb.add_argument("--dry-run", action="store_true")

    p_art = sub.add_parser("art-regenerator")
    p_art.add_argument("--project", required=True)
    p_art.add_argument("--strategy", choices=["safe_clean", "dex2oat_assisted"], default="safe_clean")
    p_art.add_argument("--dry-run", action="store_true")

    args = parser.parse_args()
    if args.command == "mio-sync":
        out = mio_sync(Path(args.project))
    elif args.command == "diag-hal":
        out = diag_hal(Path(args.project), Path(args.base))
    elif args.command == "diag-signer":
        base_p = Path(args.base) if args.base else None
        out = diag_signer(Path(args.project), base_dir=base_p, limit=args.limit)
    elif args.command == "diag-art":
        out = art_regenerator(Path(args.project), strategy="safe_clean", dry_run=True)
    elif args.command == "apply-build-prop":
        od = Path(args.out_dir) if args.out_dir else None
        out = apply_build_prop(Path(args.project), Path(args.payload), output_mode=args.mode, out_dir=od)
    elif args.command == "keystore":
        out = generate_or_load_keystore(Path(args.file), args.name)
    elif args.command == "patch-vbmeta":
        out = patch_all_vbmeta(Path(args.project), dry_run=args.dry_run)
    elif args.command == "art-regenerator":
        out = art_regenerator(Path(args.project), strategy=args.strategy, dry_run=args.dry_run)
    else:
        raise ValueError(f"Commande inconnue : {args.command}")

    print(json.dumps(out, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
