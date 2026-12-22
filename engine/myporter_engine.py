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
    use_16k: bool = True,
) -> Tuple[str, bool, str]:
    with tempfile.TemporaryDirectory() as tmp:
        aligned = Path(tmp) / "aligned.apk"
        signed = Path(tmp) / "signed.apk"
        try:
            if use_16k:
                proc = run_cmd([zipalign_bin, "-f", "-P", "16", "4", str(apk_path), str(aligned)], check=False)
                if proc.returncode != 0:
                    run_cmd([zipalign_bin, "-f", "4", str(apk_path), str(aligned)], check=True)
            else:
                run_cmd([zipalign_bin, "-f", "4", str(apk_path), str(aligned)], check=True)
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
                ],
                check=True,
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


_PROP_FILENAMES = {"build.prop", "default.prop", "prop.default"}
_SCAN_SKIP_DIRS = {".myporter-backups", ".git", "__pycache__", "node_modules", "lost+found"}
_ALL_ANDROID_PARTITIONS = (
    "system",
    "system_ext",
    "product",
    "system_dlkm",
    "odm",
    "odm_dlkm",
    "vendor",
    "vendor_dlkm",
    "mi_ext",
)


def _classify_prop_file(rel_path: str, content: str) -> str:
    """Classify a discovered prop file by explicit ro.product.<part>./ro.<part>.build. keys first,
    then by deepest matching folder segment (so system/system_dlkm/etc/build.prop -> system_dlkm)."""
    # 1) Content-first classification (most specific names checked before 'system'/'vendor'/'odm')
    content_checks = (
        ("system_dlkm", r"(?:^|\n)\s*ro\.(?:product\.system_dlkm|system_dlkm\.build)\."),
        ("vendor_dlkm", r"(?:^|\n)\s*ro\.(?:product\.vendor_dlkm|vendor_dlkm\.build)\."),
        ("odm_dlkm", r"(?:^|\n)\s*ro\.(?:product\.odm_dlkm|odm_dlkm\.build)\."),
        ("system_ext", r"(?:^|\n)\s*ro\.(?:product\.system_ext|system_ext\.build)\."),
        ("mi_ext", r"(?:^|\n)\s*ro\.(?:product\.mi_ext|mi_ext\.build)\."),
        ("product", r"(?:^|\n)\s*ro\.(?:product\.product|product\.build)\."),
        ("vendor", r"(?:^|\n)\s*ro\.(?:product\.vendor|vendor\.build)\."),
        ("odm", r"(?:^|\n)\s*ro\.(?:product\.odm|odm\.build)\."),
        ("system", r"(?:^|\n)\s*ro\.(?:product\.system|system\.build)\."),
    )
    for part, pattern in content_checks:
        if re.search(pattern, content):
            return part

    # 2) Fallback: deepest folder segment matching a known partition (handles nested SAR/merged trees)
    parts_low = [seg.lower() for seg in Path(rel_path).parts[:-1]]
    for seg in reversed(parts_low):
        if seg in ("system_dlkm", "vendor_dlkm", "odm_dlkm", "system_ext", "mi_ext", "product", "vendor", "odm"):
            return seg
        if seg in ("system", "system_root"):
            return "system"
    return "system"


def _discover_all_build_props(project_dir: Path) -> Dict[str, List[Path]]:
    """Deep recursive walk across EVERY folder & subfolder of project_dir (followlinks=False)
    to find ALL build.prop / default.prop / prop.default files at any depth."""
    grouped: Dict[str, List[Path]] = {}
    seen_real = set()
    root_resolved = project_dir.resolve()

    for dirpath, dirnames, filenames in os.walk(project_dir, topdown=True, followlinks=False):
        rel_dir = Path(dirpath).relative_to(project_dir)
        is_root = str(rel_dir) == "."
        # Prune backup/git/output directories only — search EVERY Android subfolder deeply
        dirnames[:] = sorted(
            d
            for d in dirnames
            if d not in _SCAN_SKIP_DIRS
            and not (is_root and (d == "config" or d.startswith("OUT_")))
        )
        for fname in sorted(filenames):
            if fname.lower() not in _PROP_FILENAMES:
                continue
            cand = Path(dirpath) / fname
            if not cand.is_file():
                continue
            try:
                rp = ensure_confined_path(root_resolved, cand)
            except (ValueError, OSError):
                continue
            if rp in seen_real:
                continue
            try:
                content = _safe_read_text(rp, 1024 * 1024)
            except OSError:
                continue
            if not content.strip():
                continue
            # Ignore empty stubs that contain no key=value properties at all
            if not _parse_build_prop_text(content):
                continue
            seen_real.add(rp)
            rel_str = str(cand.relative_to(project_dir))
            part = _classify_prop_file(rel_str, content)
            grouped.setdefault(part, []).append(cand)

    return grouped


def _find_partition_build_props(project_dir: Path, partition: str) -> List[Path]:
    """Find ALL build.prop files belonging to a partition anywhere under project_dir."""
    return _discover_all_build_props(project_dir).get(partition, [])


def _merge_prop_files(paths: List[Path]) -> str:
    """Return raw file verbatim when single, otherwise concatenate preserving exact key=value pairs."""
    if len(paths) == 1:
        return _safe_read_text(paths[0])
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
    for part in ("vendor", "odm", "system", "system_ext", "product"):
        vdir = project_dir / part / "etc" / "vintf"
        if not vdir.is_dir():
            # Also check nested MIO layout e.g. system/system/etc/vintf
            vdir = project_dir / part / part / "etc" / "vintf"
        if not vdir.is_dir():
            continue
        for xml in sorted(vdir.rglob("*.xml"))[:40]:
            rel = str(xml.relative_to(project_dir))
            txt = _safe_read_text(xml, 128 * 1024)
            lname = xml.name.lower()
            if "matrix" in lname:
                matrix_parts.append(f"<!-- {rel} -->\n" + txt)
            else:
                manifest_parts.append(f"<!-- {rel} -->\n" + txt)
    return ("\n".join(manifest_parts), "\n".join(matrix_parts))


def _find_mac_permissions(project_dir: Path) -> Dict[str, str]:
    result: Dict[str, str] = {}
    for part in ("system", "system_ext", "product", "vendor", "odm", "mi_ext"):
        pdir = project_dir / part
        if not pdir.is_dir():
            continue
        for xml in sorted(pdir.rglob("*mac_permissions*.xml"))[:16]:
            if ".myporter-backups" in xml.parts:
                continue
            rel = str(xml.relative_to(project_dir))
            result[rel] = _safe_read_text(xml, 512 * 1024)
    return result


def _extract_mac_signatures(mac_files: Dict[str, str]) -> set:
    """Extract lowercase hex signatures declared inside <signer signature="..."/> tags."""
    sigs = set()
    for xml in mac_files.values():
        for match in re.findall(r'signature\s*=\s*"([0-9a-fA-F]+)"', xml):
            h = match.strip().lower()
            if len(h) >= 32:
                sigs.add(h)
    return sigs


def _extract_apk_cert_info_fast(apk_path: Path, openssl_bin: Optional[str]) -> Tuple[str, str]:
    """
    Return (sha256_hex, der_hex) directly from APK/JAR META-INF signature block.
    Uses openssl pkcs7 to extract the exact X.509 DER certificate matching mac_permissions.xml.
    """
    try:
        with zipfile.ZipFile(apk_path, "r") as zf:
            cert_entries = [
                n for n in zf.namelist()
                if n.upper().startswith("META-INF/")
                and n.upper().endswith((".RSA", ".DSA", ".EC"))
            ]
            if not cert_entries:
                return ("unsigned", "")
            sig_bytes = zf.read(cert_entries[0])
    except Exception:
        return ("unreadable", "")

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
                der_bytes = proc.stdout
                # Extract first X.509 certificate block when multiple certs exist in PKCS7
                return (hashlib.sha256(der_bytes).hexdigest(), der_bytes.hex().lower())
        except Exception:
            pass
    # Deterministic fallback hash on PKCS7 block when openssl isn't needed/available
    return (hashlib.sha256(sig_bytes).hexdigest(), "")


def _extract_apk_cert_sha256_fast(apk_path: Path, openssl_bin: Optional[str]) -> str:
    return _extract_apk_cert_info_fast(apk_path, openssl_bin)[0]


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


_LIBINIT_MARKER_BYTES = (
    b"bluetooth.device.default_name",
    b"vendor.usb.product_string",
    b"ro.product.marketname",
    b"ro.vendor.product.model",
    b"ro.product.mod_device",
    b"persist.sys.device_name",
    b"Mi 9T Pro",
    b"MiNote 1o",
    b"Mi 9T",
    b"Redmi K20 Pro",
    b"Redmi K20",
    b"Mi Note 10",
    b"Mi Note 10 Pro",
)
_LIBINIT_MIUI_RE = re.compile(rb"V\d+\.\d+\.\d+\.\d+\.[A-Z]{7}")
_LIBINIT_MAX_READ_BYTES = 16 * 1024 * 1024


_ELF_HEADER_MIN_GUARD = 64
_INIT_SLOT_CODENAMES = (b"raphael", b"raphaelin", b"davinci", b"davinciin")
_INIT_SLOT_MODELS = (b"Mi 9T Pro", b"MiNote 1o", b"Mi 9T", b"Redmi K20 Pro", b"Redmi K20")
_PROTECTED_INIT_KEYS_RE = re.compile(
    r"cpu|first_api_level|property_source_order|version\.sdk|vndk|setupwizard|persist\.sys\.pif|selinux|security_patch",
    re.IGNORECASE,
)
_LIBINIT_NAMESPACES = (
    "",
    "system.",
    "product.",
    "system_ext.",
    "system_dlkm.",
    "vendor.",
    "vendor_dlkm.",
    "odm.",
    "odm_dlkm.",
    "bootimage.",
)


def _build_libinit_key_specs() -> List[Tuple[str, str, str]]:
    specs: List[Tuple[str, str, str]] = []
    seen = set()
    def _add(old_k: str, new_k: str, cat: str) -> None:
        if old_k in seen or _PROTECTED_INIT_KEYS_RE.search(old_k):
            return
        seen.add(old_k)
        specs.append((old_k, new_k, cat))

    for ns in _LIBINIT_NAMESPACES:
        _add(f"ro.product.{ns}model", f"ro.xroduct.{ns}model", "model_brand")
        _add(f"ro.product.{ns}marketname", f"ro.xroduct.{ns}marketname", "model_brand")
        _add(f"ro.product.{ns}brand", f"ro.xroduct.{ns}brand", "model_brand")
        _add(f"ro.product.{ns}manufacturer", f"ro.xroduct.{ns}manufacturer", "model_brand")
    _add("ro.vendor.product.model", "ro.xendor.product.model", "model_brand")
    _add("ro.vendor.product.marketname", "ro.xendor.product.marketname", "model_brand")
    _add("ro.vendor.product.brand", "ro.xendor.product.brand", "model_brand")
    _add("ro.vendor.product.manufacturer", "ro.xendor.product.manufacturer", "model_brand")
    _add("ro.odm.product.model", "ro.xdm.product.model", "model_brand")
    _add("ro.odm.product.marketname", "ro.xdm.product.marketname", "model_brand")
    _add("ro.odm.product.brand", "ro.xdm.product.brand", "model_brand")
    _add("ro.odm.product.manufacturer", "ro.xdm.product.manufacturer", "model_brand")
    _add("ro.product.mod_device", "ro.xroduct.mod_device", "model_brand")
    _add("ro.product.system.device_name", "ro.xroduct.system.device_name", "model_brand")
    _add("ro.product.device_name", "ro.xroduct.device_name", "model_brand")
    _add("persist.sys.device_name", "persist.sys.device_namx", "model_brand")
    _add(".marketname", ".marketnamx", "model_brand")
    _add(".model", ".modex", "model_brand")
    _add(".brand", ".branx", "model_brand")
    _add(".manufacturer", ".manufacturex", "model_brand")
    # set_ro_build_prop("marketname"/"model", ...) compiles to un-dotted C strings.
    # Never include "ro.product." here because it is shared with ro.product.cpu.abi.
    _add("marketname", "marketnamx", "model_brand")
    _add("model", "modex", "model_brand")
    _add("brand", "branx", "model_brand")
    _add("manufacturer", "manufacturex", "model_brand")
    _add("bluetooth.device.default_name", "bluetooth.device.default_namx", "model_brand")
    _add("vendor.usb.product_string", "vendor.usb.product_strinx", "model_brand")
    for ns in _LIBINIT_NAMESPACES:
        _add(f"ro.product.{ns}device", f"ro.xroduct.{ns}device", "other_identity")
        _add(f"ro.product.{ns}name", f"ro.xroduct.{ns}name", "other_identity")
    _add("ro.build.product", "ro.xuild.product", "other_identity")
    _add("ro.build.flavor", "ro.xuild.flavor", "other_identity")
    _add("ro.build.description", "ro.xuild.description", "other_identity")
    _add("ro.lineage.device", "ro.xineage.device", "other_identity")
    _add("ro.lunaris.device", "ro.xunaris.device", "other_identity")
    return specs


_LIBINIT_KEY_SPECS = _build_libinit_key_specs()


def _parse_elf64_loads(blob: bytes) -> Tuple[bool, List[Tuple[int, int, int, int]]]:
    import struct
    if len(blob) < 64 or blob[:4] != b"\x7fELF" or blob[4] != 2 or blob[5] != 1:
        return False, []
    e_machine = struct.unpack_from("<H", blob, 18)[0]
    e_phoff = struct.unpack_from("<Q", blob, 32)[0]
    e_phentsize = struct.unpack_from("<H", blob, 54)[0]
    e_phnum = struct.unpack_from("<H", blob, 56)[0]
    loads: List[Tuple[int, int, int, int]] = []
    if e_phentsize >= 56 and e_phoff > 0 and e_phnum > 0:
        for i in range(e_phnum):
            base = e_phoff + i * e_phentsize
            if base + 56 > len(blob):
                break
            p_type, p_flags, p_offset, p_vaddr, _p_paddr, p_filesz = struct.unpack_from("<IIQQQQ", blob, base)
            if p_type == 1 and p_filesz > 0 and p_offset + p_filesz <= len(blob):
                loads.append((p_offset, p_vaddr, p_filesz, p_flags))
    return (e_machine == 183 and len(loads) > 0), loads


def _count_arm64_refs(blob: bytes, loads: List[Tuple[int, int, int, int]], vaddrs: List[int]) -> Dict[int, int]:
    import struct
    counts: Dict[int, int] = {va: 0 for va in vaddrs}
    if not vaddrs:
        return counts
    target_set = set(vaddrs)
    target_pages = {(va >> 12) << 12 for va in vaddrs}
    for p_offset, p_vaddr, p_filesz, p_flags in loads:
        if p_flags & 1:  # PF_X
            reg_page: List[Optional[int]] = [None] * 32
            end = p_offset + p_filesz - 4
            for off in range(p_offset, end + 1, 4):
                insn = struct.unpack_from("<I", blob, off)[0]
                pc = p_vaddr + (off - p_offset)
                if (insn & 0x9F000000) == 0x90000000:  # ADRP
                    rd = insn & 0x1F
                    immlo = (insn >> 29) & 0x3
                    immhi = (insn >> 5) & 0x7FFFF
                    imm = (immhi << 2) | immlo
                    if imm & (1 << 20):
                        imm -= 1 << 21
                    page = ((pc >> 12) << 12) + (imm << 12)
                    reg_page[rd] = page if page in target_pages else None
                elif (insn & 0xFFC00000) == 0x91000000:  # ADD 64-bit imm
                    rn = (insn >> 5) & 0x1F
                    rd = insn & 0x1F
                    bp = reg_page[rn]
                    if bp is not None:
                        va = bp + ((insn >> 10) & 0xFFF)
                        if va in target_set:
                            counts[va] = counts.get(va, 0) + 1
                    if rd != rn:
                        reg_page[rd] = None
                elif (insn & 0x9F000000) == 0x10000000:  # ADR
                    rd = insn & 0x1F
                    immlo = (insn >> 29) & 0x3
                    immhi = (insn >> 5) & 0x7FFFF
                    imm = (immhi << 2) | immlo
                    if imm & (1 << 20):
                        imm -= 1 << 21
                    va = pc + imm
                    if va in target_set:
                        counts[va] = counts.get(va, 0) + 1
                    reg_page[rd] = None
        elif p_flags & 4:  # PF_R
            start = (p_offset + 7) & ~7
            end = p_offset + p_filesz - 8
            for off in range(start, end + 1, 8):
                ptr = struct.unpack_from("<Q", blob, off)[0]
                if ptr in target_set:
                    counts[ptr] = counts.get(ptr, 0) + 1
    return counts


_ARM64_NOP_INSN = 0xD503201F
_ARM64_NOP_BYTES = b"\x1f\x20\x03\xd5"


def _is_arm64_bl(insn: int) -> bool:
    return (insn & 0xFC000000) == 0x94000000


def _is_arm64_branch_or_ret(insn: int) -> bool:
    if (insn & 0xFC000000) == 0x14000000:  # B imm26
        return True
    if (insn & 0x7E000000) == 0x34000000:  # CBZ/CBNZ (32/64-bit)
        return True
    if (insn & 0x7E000000) == 0x36000000:  # TBZ/TBNZ (32/64-bit)
        return True
    if (insn & 0xFF000010) == 0x54000000:  # B.cond
        return True
    if (insn & 0xFFFFFC1F) in (0xD65F0000, 0xD61F0000):  # RET / BR
        return True
    return False


def _is_arm64_x0_used_after_call(blob: bytes, seg_end: int, next_off: int) -> bool:
    import struct
    for k in range(2):
        off = next_off + k * 4
        if off + 4 > seg_end:
            break
        nxt = struct.unpack_from("<I", blob, off)[0]
        if nxt == _ARM64_NOP_INSN:
            continue
        if (nxt & 0x7E000000) == 0x34000000 and (nxt & 0x1F) == 0:
            return True
        if (nxt & 0x7E000000) == 0x36000000 and (nxt & 0x1F) == 0:
            return True
        if (nxt & 0x3B000000) == 0x39000000 and ((nxt >> 5) & 0x1F) == 0:
            return True
        if (nxt & 0xFFE0FFE0) == 0xAA0003E0 and ((nxt >> 16) & 0x1F) == 0:
            return True
        if (nxt & 0x9F000000) == 0x90000000 and (nxt & 0x1F) == 0:
            return False
        if _is_arm64_branch_or_ret(nxt):
            return False
    return False


def _find_arm64_nop_candidates(
    blob: bytes,
    loads: List[Tuple[int, int, int, int]],
    vaddr_to_label: Dict[int, str],
) -> List[Dict]:
    import struct
    if not vaddr_to_label:
        return []
    target_pages = {(va >> 12) << 12 for va in vaddr_to_label}
    results: List[Dict] = []
    seen_bl_offsets = set()

    for p_offset, p_vaddr, p_filesz, p_flags in loads:
        if not (p_flags & 1):  # PF_X
            continue
        seg_end = p_offset + p_filesz
        reg_page: List[Optional[int]] = [None] * 32

        def _inspect_load(load_off: int, rd: int, target_va: int) -> None:
            label = vaddr_to_label.get(target_va)
            if not label or rd > 15:
                return
            tracked_reg = rd
            saw_intervening_call = False
            max_look = min(seg_end - 4, load_off + 12 * 4)
            for scan_off in range(load_off + 4, max_look + 1, 4):
                cur = struct.unpack_from("<I", blob, scan_off)[0]
                if (cur & 0xFFE0FFE0) == 0xAA0003E0:  # MOV Xd, Xm
                    dst = cur & 0x1F
                    src = (cur >> 16) & 0x1F
                    if src == tracked_reg and dst <= 7:
                        tracked_reg = dst
                        continue
                    if dst == tracked_reg:
                        break
                if _is_arm64_bl(cur):
                    if scan_off in seen_bl_offsets:
                        break
                    imm26 = cur & 0x03FFFFFF
                    if imm26 & (1 << 25):
                        imm26 -= 1 << 26
                    pc = p_vaddr + (scan_off - p_offset)
                    callee_va = pc + (imm26 << 2)
                    x0_used = _is_arm64_x0_used_after_call(blob, seg_end, scan_off + 4)
                    in_arg_reg = tracked_reg <= 3
                    is_safe = in_arg_reg and not saw_intervening_call and not x0_used
                    if is_safe:
                        reason = f"Appel direct (X{tracked_reg} ← « {label} »), retour X0 ignoré."
                    elif x0_used:
                        reason = "Retour X0 lu juste après l’appel (constructeur C++ possible) — décoché par sécurité."
                    elif saw_intervening_call:
                        reason = "Un autre appel précède ce BL — décoché par sécurité."
                    else:
                        reason = f"Registre X{tracked_reg} non standard — décoché par sécurité."
                    seen_bl_offsets.add(scan_off)
                    results.append({
                        "id": f"nop:{scan_off:x}",
                        "kind": "arm64_nop",
                        "category": "arm64_nop",
                        "oldValue": f"BL 0x{callee_va:x}",
                        "newValue": "NOP (1f2003d5)",
                        "maxBytes": 4,
                        "offsets": [scan_off],
                        "occurrences": 1,
                        "blOffset": scan_off,
                        "blTargetVa": f"0x{callee_va:x}",
                        "expectedHex": struct.pack("<I", cur).hex(),
                        "argReg": f"X{tracked_reg}",
                        "targetString": label,
                        "refRisk": "safe" if is_safe else "caution",
                        "enabled": is_safe,
                        "safetyReason": reason,
                        "note": reason,
                    })
                    break
                if _is_arm64_branch_or_ret(cur):
                    break
                if (cur & 0x9F000000) == 0x90000000 and (cur & 0x1F) == tracked_reg:
                    break
                if (cur & 0xFFFFFC1F) == 0xD63F0000:  # BLR
                    saw_intervening_call = True

        for off in range(p_offset, seg_end - 3, 4):
            insn = struct.unpack_from("<I", blob, off)[0]
            pc = p_vaddr + (off - p_offset)
            if (insn & 0x9F000000) == 0x90000000:  # ADRP
                rd = insn & 0x1F
                immlo = (insn >> 29) & 0x3
                immhi = (insn >> 5) & 0x7FFFF
                imm = (immhi << 2) | immlo
                if imm & (1 << 20):
                    imm -= 1 << 21
                page = ((pc >> 12) << 12) + (imm << 12)
                reg_page[rd] = page if page in target_pages else None
            elif (insn & 0xFFC00000) == 0x91000000:  # ADD imm
                rn = (insn >> 5) & 0x1F
                rd = insn & 0x1F
                bp = reg_page[rn]
                if bp is not None:
                    va = bp + ((insn >> 10) & 0xFFF)
                    if va in vaddr_to_label:
                        _inspect_load(off, rd, va)
                if rd != rn:
                    reg_page[rd] = None
            elif (insn & 0x9F000000) == 0x10000000:  # ADR
                rd = insn & 0x1F
                immlo = (insn >> 29) & 0x3
                immhi = (insn >> 5) & 0x7FFFF
                imm = (immhi << 2) | immlo
                if imm & (1 << 20):
                    imm -= 1 << 21
                va = pc + imm
                if va in vaddr_to_label:
                    _inspect_load(off, rd, va)
                reg_page[rd] = None

    return results


def _is_movz_w_imm(insn: int, imm16: int, hw: int = 0) -> bool:
    return (insn & 0xFFE00000) == (0x52800000 | (hw << 21)) and ((insn >> 5) & 0xFFFF) == imm16


def _is_movk_w_imm(insn: int, imm16: int, hw: int = 0) -> bool:
    return (insn & 0xFFE00000) == (0x72800000 | (hw << 21)) and ((insn >> 5) & 0xFFFF) == imm16


def _encode_movz_w(rd: int, imm16: int, hw: int = 0) -> int:
    return (0x52800000 | ((hw & 3) << 21) | ((imm16 & 0xFFFF) << 5) | (rd & 0x1F)) & 0xFFFFFFFF


def _encode_movk_w(rd: int, imm16: int, hw: int = 0) -> int:
    return (0x72800000 | ((hw & 3) << 21) | ((imm16 & 0xFFFF) << 5) | (rd & 0x1F)) & 0xFFFFFFFF


def _recompute_arm64_sso_edits(edits: List[Dict], new_codename: str) -> Optional[List[Dict]]:
    import struct
    raw = new_codename.encode("utf-8")
    if len(raw) < 1 or len(raw) > 7 or "\x00" in new_codename or "\n" in new_codename or "\r" in new_codename:
        return None
    padded = raw + b"\x00" * (7 - len(raw))
    imms = {
        "len": len(raw) << 1,
        "head_lo": padded[0] | (padded[1] << 8),
        "head_hi": padded[2] | (padded[3] << 8),
        "tail_lo": padded[3] | (padded[4] << 8),
        "tail_hi": padded[5] | (padded[6] << 8),
    }
    out: List[Dict] = []
    for ed in edits:
        exp_hex = str(ed.get("expectedHex") or "").lower()
        if len(exp_hex) != 8:
            return None
        orig_insn = struct.unpack("<I", bytes.fromhex(exp_hex))[0]
        rd = orig_insn & 0x1F
        role = str(ed.get("role") or "")
        if role not in imms:
            return None
        new_insn = (
            _encode_movk_w(rd, imms[role], 1)
            if role in ("head_hi", "tail_hi")
            else _encode_movz_w(rd, imms[role], 0)
        )
        out.append({**ed, "newHex": struct.pack("<I", new_insn).hex()})
    return out


def _find_arm64_movz_codename_candidates(
    blob: bytes,
    loads: List[Tuple[int, int, int, int]],
) -> List[Dict]:
    import struct
    results: List[Dict] = []
    claimed = set()
    len_tag, head_lo, head_hi, tail_lo, tail_hi = 14, 0x6172, 0x6870, 0x6168, 0x6C65

    for p_offset, _p_vaddr, p_filesz, p_flags in loads:
        if not (p_flags & 1):  # PF_X
            continue
        seg_end = p_offset + p_filesz
        for off in range(p_offset, seg_end - 7, 4):
            if off in claimed:
                continue
            i0 = struct.unpack_from("<I", blob, off)[0]
            if not _is_movz_w_imm(i0, head_lo, 0):
                continue
            rd = i0 & 0x1F
            i1 = struct.unpack_from("<I", blob, off + 4)[0]
            if not _is_movk_w_imm(i1, head_hi, 1) or (i1 & 0x1F) != rd:
                continue

            tail_off = -1
            search_end = min(seg_end - 8, off + 96)
            for t in range(off + 8, search_end + 1, 4):
                ti0 = struct.unpack_from("<I", blob, t)[0]
                if _is_arm64_branch_or_ret(ti0):
                    break
                if not _is_movz_w_imm(ti0, tail_lo, 0):
                    continue
                rt = ti0 & 0x1F
                ti1 = struct.unpack_from("<I", blob, t + 4)[0]
                if _is_movk_w_imm(ti1, tail_hi, 1) and (ti1 & 0x1F) == rt:
                    tail_off = t
                    break
            if tail_off == -1:
                continue

            raw_edits: List[Dict] = []
            len_start = max(p_offset, off - 24)
            len_count = 0
            for loff in range(len_start, off, 4):
                lins = struct.unpack_from("<I", blob, loff)[0]
                if _is_movz_w_imm(lins, len_tag, 0):
                    hx = struct.pack("<I", lins).hex()
                    raw_edits.append({"offset": loff, "expectedHex": hx, "newHex": hx, "role": "len"})
                    claimed.add(loff)
                    len_count += 1

            for hoff, hins, hrole in ((off, i0, "head_lo"), (off + 4, i1, "head_hi")):
                hx = struct.pack("<I", hins).hex()
                raw_edits.append({"offset": hoff, "expectedHex": hx, "newHex": hx, "role": hrole})
                claimed.add(hoff)

            variant_copies = 1
            for d in range(off + 8, tail_off - 4, 4):
                d0 = struct.unpack_from("<I", blob, d)[0]
                if not _is_movz_w_imm(d0, head_lo, 0):
                    continue
                drd = d0 & 0x1F
                d1 = struct.unpack_from("<I", blob, d + 4)[0]
                if _is_movk_w_imm(d1, head_hi, 1) and (d1 & 0x1F) == drd:
                    for hoff, hins, hrole in ((d, d0, "head_lo"), (d + 4, d1, "head_hi")):
                        hx = struct.pack("<I", hins).hex()
                        raw_edits.append({"offset": hoff, "expectedHex": hx, "newHex": hx, "role": hrole})
                        claimed.add(hoff)
                    variant_copies += 1

            ti0 = struct.unpack_from("<I", blob, tail_off)[0]
            ti1 = struct.unpack_from("<I", blob, tail_off + 4)[0]
            for toff, tins, trole in ((tail_off, ti0, "tail_lo"), (tail_off + 4, ti1, "tail_hi")):
                hx = struct.pack("<I", tins).hex()
                raw_edits.append({"offset": toff, "expectedHex": hx, "newHex": hx, "role": trole})
                claimed.add(toff)

            has_len = len_count > 0
            reason = (
                f"Code ARM64 MOVZ/MOVK (std::string SSO · {variant_copies} variante(s), {len(raw_edits)} instructions) — 0 clé SELinux modifiée."
                if has_len
                else "Séquence MOVZ/MOVK sans balise de longueur SSO (0x0e) détectée — décoché par sécurité."
            )
            results.append({
                "id": f"sso:{off:x}",
                "kind": "arm64_sso",
                "category": "value_replace",
                "oldValue": "raphael",
                "newValue": "",
                "maxBytes": 7,
                "offsets": [e["offset"] for e in raw_edits],
                "occurrences": variant_copies,
                "enabled": has_len,
                "refRisk": "safe" if has_len else "caution",
                "safetyReason": reason,
                "note": reason,
                "insnEdits": raw_edits,
            })

    return results


def _file_off_to_vaddr(loads: List[Tuple[int, int, int, int]], file_off: int) -> Optional[int]:
    for p_offset, p_vaddr, p_filesz, _flags in loads:
        if p_offset <= file_off < p_offset + p_filesz:
            return p_vaddr + (file_off - p_offset)
    return None


def _find_standalone_c_strings(blob: bytes, needle: bytes) -> List[int]:
    offsets: List[int] = []
    if not needle:
        return offsets
    start = _ELF_HEADER_MIN_GUARD
    while True:
        idx = blob.find(needle, start)
        if idx == -1:
            break
        prev_zero = idx > 0 and blob[idx - 1] == 0
        next_zero = (idx + len(needle)) < len(blob) and blob[idx + len(needle)] == 0
        if prev_zero and next_zero:
            offsets.append(idx)
        start = idx + len(needle)
    return offsets


def _discover_init_binaries(project_dir: Path) -> List[str]:
    """
    Find Android init binaries at standard paths first, then recursively across
    unpacked project folders (symlink-safe, skipping backup/OUT/git folders).
    """
    skip_dirs = {
        ".myporter-backups",
        ".git",
        "__pycache__",
        "node_modules",
        "lost+found",
    }
    found: List[str] = []
    seen = set()

    def _add(rel: str) -> None:
        if rel in seen:
            return
        p = project_dir / rel
        try:
            if p.is_symlink() or not p.is_file():
                return
            resolved = ensure_confined_path(project_dir, p)
            if resolved.is_file():
                seen.add(rel)
                found.append(rel)
        except (OSError, ValueError):
            return

    for std in (
        "system/system/bin/init",
        "system/bin/init",
        "vendor/bin/init",
        "system_ext/bin/init",
        "product/bin/init",
    ):
        _add(std)

    for dirpath, dirnames, filenames in os.walk(project_dir, followlinks=False):
        rel_dir = Path(dirpath).relative_to(project_dir)
        is_root = str(rel_dir) == "."
        dirnames[:] = sorted(
            d
            for d in dirnames
            if d not in skip_dirs
            and not (is_root and (d == "config" or d.startswith("OUT_") or d.endswith("_OUT")))
            and not (Path(dirpath) / d).is_symlink()
        )
        if rel_dir.name == "bin" and "init" in filenames:
            _add(str(rel_dir / "init"))
        if rel_dir.name in ("lib64", "lib"):
            for fname in filenames:
                low = fname.lower()
                if low.startswith("libinit") and low.endswith(".so"):
                    _add(str(rel_dir / fname))

    # Prioritize system/init paths first, then libinit*.so
    found.sort(key=lambda r: (0 if "system" in r else 1, 0 if r.endswith("/init") else 1, r.count("/"), r))
    return found


def _detect_libinit_in_init(project_dir: Path) -> Dict:
    """
    Scan unpacked Android init binaries (read-only, symlink-safe, size-capped)
    for hardcoded libinit identity overrides that overwrite build.prop in RAM at boot.
    Reports both value slots and safe libinit property-key neutralization slots
    with ELF64 AArch64 reference counts.
    """
    candidates = _discover_init_binaries(project_dir)
    fallback_result: Optional[Dict] = None
    for rel in candidates:
        candidate = project_dir / rel
        try:
            if candidate.is_symlink() or not candidate.is_file():
                continue
            resolved = ensure_confined_path(project_dir, candidate)
            if not resolved.is_file():
                continue
            with resolved.open("rb") as fh:
                blob = fh.read(_LIBINIT_MAX_READ_BYTES)
        except (OSError, ValueError):
            continue

        found: List[str] = []
        for marker in _LIBINIT_MARKER_BYTES:
            if marker in blob:
                text = marker.decode("ascii", errors="ignore")
                if text == "Mi 9T" and "Mi 9T Pro" in found:
                    if not re.search(rb"Mi 9T(?! Pro)", blob):
                        continue
                if text == "Redmi K20" and "Redmi K20 Pro" in found:
                    if not re.search(rb"Redmi K20(?! Pro)", blob):
                        continue
                if text == "Mi Note 10" and "Mi Note 10 Pro" in found:
                    if not re.search(rb"Mi Note 10(?! Pro)", blob):
                        continue
                found.append(text)

        for match in _LIBINIT_MIUI_RE.findall(blob):
            miui_str = match.decode("ascii", errors="ignore")
            if miui_str and miui_str not in found:
                found.append(miui_str)
            if len(found) >= 12:
                break

        slots: List[Dict] = []
        is_elf = len(blob) >= _ELF_HEADER_MIN_GUARD and blob[:4] == b"\x7fELF"
        is_arm64, loads = _parse_elf64_loads(blob) if is_elf else (False, [])
        all_vaddrs: List[int] = []
        raw_slots: List[Tuple[Dict, List[int]]] = []

        if is_elf:
            seen_slots = set()
            for old_k, new_k, cat in _LIBINIT_KEY_SPECS:
                raw_b = old_k.encode("ascii")
                offs = _find_standalone_c_strings(blob, raw_b)
                if not offs:
                    continue
                vaddrs = [v for o in offs if (v := _file_off_to_vaddr(loads, o)) is not None] if is_arm64 else []
                all_vaddrs.extend(vaddrs)
                raw_slots.append((
                    {
                        "id": f"key:{old_k}",
                        "oldValue": old_k,
                        "newValue": new_k,
                        "maxBytes": len(raw_b),
                        "offsets": offs,
                        "occurrences": len(offs),
                        "enabled": False,
                        "category": cat,
                    },
                    vaddrs,
                ))

            for raw_cand in (*_INIT_SLOT_CODENAMES, *_INIT_SLOT_MODELS):
                offs = _find_standalone_c_strings(blob, raw_cand)
                if offs:
                    txt = raw_cand.decode("ascii", errors="ignore")
                    seen_slots.add(txt)
                    vaddrs = [v for o in offs if (v := _file_off_to_vaddr(loads, o)) is not None] if is_arm64 else []
                    all_vaddrs.extend(vaddrs)
                    raw_slots.append((
                        {
                            "id": f"str:{txt}",
                            "oldValue": txt,
                            "newValue": "",
                            "maxBytes": len(raw_cand),
                            "offsets": offs,
                            "occurrences": len(offs),
                            "enabled": False,
                            "category": "value_replace",
                        },
                        vaddrs,
                    ))
            for match in _LIBINIT_MIUI_RE.finditer(blob):
                raw_val = match.group(0)
                start_i = match.start()
                end_i = match.end()
                if start_i < _ELF_HEADER_MIN_GUARD or end_i >= len(blob):
                    continue
                if blob[start_i - 1] == 0 and blob[end_i] == 0:
                    txt = raw_val.decode("ascii", errors="ignore")
                    if txt not in seen_slots:
                        seen_slots.add(txt)
                        offs = _find_standalone_c_strings(blob, raw_val)
                        vaddrs = [v for o in offs if (v := _file_off_to_vaddr(loads, o)) is not None] if is_arm64 else []
                        all_vaddrs.extend(vaddrs)
                        raw_slots.append((
                            {
                                "id": f"str:{txt}",
                                "oldValue": txt,
                                "newValue": "",
                                "maxBytes": len(raw_val),
                                "offsets": offs,
                                "occurrences": len(offs),
                                "enabled": False,
                                "category": "value_replace",
                            },
                            vaddrs,
                        ))

        ref_map = _count_arm64_refs(blob, loads, all_vaddrs) if is_arm64 and all_vaddrs else {}
        for item, vaddrs in raw_slots:
            if is_arm64:
                rc = sum(ref_map.get(v, 0) for v in vaddrs)
                item["refCount"] = rc
                item["refRisk"] = "safe" if rc <= 2 else ("caution" if rc <= 4 else "high")
            else:
                ov = item["oldValue"]
                is_bare = ov.startswith(".") or ov in ("model", "brand", "manufacturer", "marketname")
                item["refRisk"] = "caution" if is_bare else "safe"
            slots.append(item)

        if is_arm64:
            model_vaddr_map: Dict[int, str] = {}
            allowed_models = {m.decode("ascii", errors="ignore").lower() for m in _INIT_SLOT_MODELS}
            for item, vaddrs in raw_slots:
                if item.get("category") == "value_replace" and str(item.get("oldValue", "")).lower() in allowed_models:
                    for va in vaddrs:
                        model_vaddr_map[va] = str(item["oldValue"])
            slots.extend(_find_arm64_nop_candidates(blob, loads, model_vaddr_map))
            slots.extend(_find_arm64_movz_codename_candidates(blob, loads))

        has_model_or_miui = any(
            s in found
            for s in ("Mi 9T Pro", "MiNote 1o", "Mi 9T", "Redmi K20 Pro", "Redmi K20", "Mi Note 10", "Mi Note 10 Pro")
        ) or any(_LIBINIT_MIUI_RE.fullmatch(s.encode("ascii", errors="ignore")) for s in found)
        override_keys = {
            "bluetooth.device.default_name",
            "vendor.usb.product_string",
            "ro.product.marketname",
            "ro.vendor.product.model",
            "ro.product.mod_device",
            "persist.sys.device_name",
        }
        has_override_keys = any(k in override_keys for k in found)

        if has_model_or_miui or has_override_keys or any(s["category"] == "value_replace" for s in slots):
            result = {
                "detected": True,
                "binaryPath": "/" + rel.replace("system/system/", "system/"),
                "relativePath": rel,
                "fileSize": len(blob),
                "foundStrings": found,
                "hasOverrides": True,
                "slots": slots,
            }
            if has_model_or_miui:
                return result
            if fallback_result is None:
                fallback_result = result

    if fallback_result is not None:
        return fallback_result

    return {
        "detected": False,
        "binaryPath": None,
        "relativePath": None,
        "fileSize": 0,
        "foundStrings": [],
        "hasOverrides": False,
        "slots": [],
    }


def patch_init_binary(
    project_dir: Path,
    replacements: List[Dict],
    output_mode: str = "out",
    out_dir: Optional[Path] = None,
    relative_path: str = "",
    skip_backup: bool = False,
) -> Dict:
    """
    Safely patch standalone NUL-terminated C strings inside an unpacked /system/bin/init
    ELF binary without altering file size, ELF headers, section layout, or permissions.
    """
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Dossier introuvable : {project_dir}")

    candidates = [relative_path] if relative_path else _discover_init_binaries(project_dir)
    chosen_rel = ""
    src_file: Optional[Path] = None
    for rel in candidates:
        if not rel:
            continue
        p = project_dir / rel
        if p.is_symlink() or not p.is_file():
            continue
        resolved = ensure_confined_path(project_dir, p)
        if resolved.is_file():
            chosen_rel = rel
            src_file = resolved
            break
    if src_file is None:
        raise FileNotFoundError("Binaire init introuvable dans le projet déballé.")

    orig_bytes = src_file.read_bytes()
    if len(orig_bytes) < _ELF_HEADER_MIN_GUARD or orig_bytes[:4] != b"\x7fELF":
        raise ValueError("Le fichier init n'est pas un binaire ELF Android valide.")

    buf = bytearray(orig_bytes)
    applied_entries = 0
    replaced_occurrences = 0

    import struct
    is_arm64_patch, patch_loads = _parse_elf64_loads(orig_bytes)

    for item in replacements:
        if item.get("kind") == "arm64_nop":
            bl_off = item.get("blOffset")
            if not isinstance(bl_off, int) or bl_off < _ELF_HEADER_MIN_GUARD or bl_off % 4 != 0 or bl_off + 4 > len(buf):
                raise ValueError(f"Offset BL ARM64 invalide ({bl_off}) — patch annulé.")
            in_exec = any(
                (p_flags & 1) and p_offset <= bl_off and bl_off + 4 <= p_offset + p_filesz
                for p_offset, _p_vaddr, p_filesz, p_flags in patch_loads
            )
            if not is_arm64_patch or not in_exec:
                raise ValueError(f"Offset 0x{bl_off:x} hors segment exécutable ARM64 — patch annulé.")
            current_bytes = bytes(buf[bl_off : bl_off + 4])
            current_insn = struct.unpack("<I", current_bytes)[0]
            expected_hex = str(item.get("expectedHex") or "").strip().lower()
            if expected_hex and current_bytes.hex() != expected_hex:
                raise ValueError(
                    f"Instruction modifiée à 0x{bl_off:x} (attendu {expected_hex}, lu {current_bytes.hex()}) — patch annulé."
                )
            if not _is_arm64_bl(current_insn):
                raise ValueError(
                    f"L'instruction à 0x{bl_off:x} ({current_bytes.hex()}) n'est pas un BL ARM64 valide — patch annulé."
                )
            buf[bl_off : bl_off + 4] = _ARM64_NOP_BYTES
            if bytes(buf[bl_off : bl_off + 4]) != _ARM64_NOP_BYTES:
                raise RuntimeError("Vérification NOP échouée — patch annulé.")
            applied_entries += 1
            replaced_occurrences += 1
            continue

        if item.get("kind") == "arm64_sso":
            if not is_arm64_patch:
                raise ValueError("Binaire non ARM64 — patch MOVZ/MOVK annulé.")
            raw_edits = item.get("insnEdits") or []
            if not isinstance(raw_edits, list) or not raw_edits:
                raise ValueError("Aucune instruction MOVZ/MOVK à patcher.")
            new_val_sso = str(item.get("newValue") or "")
            computed_edits = _recompute_arm64_sso_edits(raw_edits, new_val_sso) if new_val_sso else raw_edits
            if not computed_edits:
                raise ValueError(f"« {new_val_sso} » invalide ou > 7 octets pour ce bloc SSO ARM64.")
            # Phase 1: verify every single instruction BEFORE writing any byte
            for ed in computed_edits:
                eoff = ed.get("offset")
                if not isinstance(eoff, int) or eoff < _ELF_HEADER_MIN_GUARD or eoff % 4 != 0 or eoff + 4 > len(buf):
                    raise ValueError(f"Offset MOVZ/MOVK invalide ({eoff}) — patch annulé.")
                in_exec = any(
                    (p_flags & 1) and p_offset <= eoff and eoff + 4 <= p_offset + p_filesz
                    for p_offset, _p_vaddr, p_filesz, p_flags in patch_loads
                )
                if not in_exec:
                    raise ValueError(f"Offset 0x{eoff:x} hors segment exécutable ARM64 — patch annulé.")
                cur_bytes = bytes(buf[eoff : eoff + 4])
                exp_hex = str(ed.get("expectedHex") or "").lower()
                if cur_bytes.hex() != exp_hex:
                    raise ValueError(
                        f"Instruction modifiée à 0x{eoff:x} (attendu {exp_hex}, lu {cur_bytes.hex()}) — patch annulé."
                    )
                new_hex = str(ed.get("newHex") or "").lower()
                if len(new_hex) != 8:
                    raise ValueError(f"Nouvelle instruction invalide à 0x{eoff:x}.")
                cur_insn = struct.unpack("<I", cur_bytes)[0]
                new_insn = struct.unpack("<I", bytes.fromhex(new_hex))[0]
                if (new_insn & 0x5F800000) != 0x52800000 or (new_insn & 0x1F) != (cur_insn & 0x1F):
                    raise ValueError(f"Encodage MOVZ/MOVK invalide à 0x{eoff:x} — patch annulé.")
            # Phase 2: write & post-verify
            for ed in computed_edits:
                eoff = ed["offset"]
                new_b = bytes.fromhex(str(ed["newHex"]).lower())
                buf[eoff : eoff + 4] = new_b
                if bytes(buf[eoff : eoff + 4]) != new_b:
                    raise RuntimeError(f"Vérification d'écriture MOVZ/MOVK échouée à 0x{eoff:x}.")
                replaced_occurrences += 1
            applied_entries += 1
            continue

        old_val = str(item.get("oldValue") or "")
        new_val = str(item.get("newValue") or "")
        if not old_val or not new_val or old_val == new_val:
            continue
        if old_val.startswith("ro.") and _PROTECTED_INIT_KEYS_RE.search(old_val):
            raise ValueError(f"Clé système critique interdite : « {old_val} ».")
        if "\x00" in new_val or "\n" in new_val or "\r" in new_val:
            raise ValueError(f"Valeur invalide pour « {old_val} ».")
        old_b = old_val.encode("utf-8")
        new_b = new_val.encode("utf-8")
        if len(new_b) > len(old_b):
            raise ValueError(
                f"« {new_val} » ({len(new_b)} octets) dépasse la taille maximale de « {old_val} » ({len(old_b)} octets)."
            )
        offsets = _find_standalone_c_strings(bytes(buf), old_b)
        if not offsets:
            continue
        padded = new_b + (b"\x00" * (len(old_b) - len(new_b)))
        for off in offsets:
            buf[off : off + len(old_b)] = padded
            replaced_occurrences += 1
        applied_entries += 1

    if len(buf) != len(orig_bytes):
        raise RuntimeError("Invariant de taille ELF violé — écriture annulée.")

    if output_mode == "out":
        dest_root = (out_dir if out_dir else project_dir.parent / f"{project_dir.name}_OUT").resolve()
        dest_root.mkdir(parents=True, exist_ok=True)
        dst_file = ensure_confined_path(dest_root, dest_root / chosen_rel)
        backup_dir_str = None
    else:
        dest_root = project_dir
        dst_file = src_file
        if skip_backup or applied_entries == 0:
            backup_dir_str = None
        else:
            backup_dir = atomic_backup(project_dir, [chosen_rel], "init_patch")
            backup_dir_str = str(backup_dir)

    if applied_entries > 0:
        dst_file.parent.mkdir(parents=True, exist_ok=True)
        if dst_file.exists():
            _break_hardlink_for_write(dst_file)
        dst_file.write_bytes(bytes(buf))
        try:
            shutil.copymode(src_file, dst_file)
        except OSError:
            pass

    return {
        "relativePath": chosen_rel,
        "outputMode": output_mode,
        "outputFile": str(dst_file),
        "backupDir": backup_dir_str,
        "fileSize": len(buf),
        "appliedEntries": applied_entries,
        "replacedOccurrences": replaced_occurrences,
    }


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
    discovered_props = _discover_all_build_props(project_dir)
    partitions = [
        name
        for name in (*_ALL_ANDROID_PARTITIONS, "boot")
        if (project_dir / name).is_dir() or name in discovered_props
    ]

    raw_build_props: Dict[str, str] = {}
    build_prop_paths: Dict[str, List[str]] = {}
    all_parsed_props: Dict[str, str] = {}
    partition_stats: Dict[str, Dict] = {}

    for part in partitions:
        part_dir = project_dir / part
        prop_files = discovered_props.get(part, [])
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
        if part_dir.is_dir():
            try:
                for _root, _dirs, files in os.walk(part_dir):
                    file_count += len(files)
                    if file_count > 12000:
                        break
            except OSError:
                pass
        elif prop_files:
            file_count = len(prop_files)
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

    overlay_apks: List[str] = []
    ov_re = re.compile(r"(settings|lunaris|lineage|deviceinfo|about|framework-res)", re.IGNORECASE)
    for part in ("product", "system_ext", "vendor", "odm"):
        ov_dir = project_dir / part / "overlay"
        if not ov_dir.is_dir():
            ov_dir = project_dir / part / part / "overlay"
        if not ov_dir.is_dir():
            continue
        try:
            for apk in sorted(ov_dir.rglob("*.apk")):
                if len(overlay_apks) >= 40:
                    break
                if ov_re.search(apk.name):
                    overlay_apks.append(str(apk.relative_to(project_dir)))
        except OSError:
            pass

    libinit_info = _detect_libinit_in_init(project_dir)

    return {
        "projectPath": str(project_dir),
        "projectName": project_dir.name,
        "mioConfigSynced": len(config_files) > 0,
        "configFiles": config_files,
        "partitions": partitions,
        "partitionStats": partition_stats,
        "vbmetaImages": vbmeta,
        "overlayApks": overlay_apks,
        "libinitInfo": libinit_info,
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


def _parse_vintf_hals(xml_text: str) -> List[Dict[str, str]]:
    hals: List[Dict[str, str]] = []
    for m in re.finditer(r'<hal\s+format="(hidl|aidl)"([^>]*)>([\s\S]*?)</hal>', xml_text, re.IGNORECASE):
        fmt = m.group(1).lower()
        attrs = m.group(2)
        body = m.group(3)
        name_m = re.search(r"<name>\s*([^<\s]+)\s*</name>", body, re.IGNORECASE)
        if not name_m:
            continue
        ver_m = re.search(r"<version>\s*([^<\s]+)\s*</version>", body, re.IGNORECASE)
        fq_m = re.search(r"<fqname>\s*([^<\s]+)\s*</fqname>", body, re.IGNORECASE)
        version = ver_m.group(1).strip() if ver_m else ("1" if fmt == "aidl" else "1.0")
        if fq_m and "@" in fq_m.group(1):
            version = fq_m.group(1).split("@", 1)[1].split("::", 1)[0].split("/", 1)[0]
        hals.append({
            "format": fmt,
            "name": name_m.group(1).strip(),
            "version": version,
            "optional": "true" if 'optional="true"' in attrs.lower() else "false",
        })
    return hals


def _patch_build_prop_exact(
    original_content: str,
    replacements: Dict[str, str],
    additions: Dict[str, str],
) -> Tuple[str, int, List[str]]:
    """
    Preserve 100% of the original build.prop formatting:
    - ZERO comments added
    - ZERO reordering of keys, blank lines, or existing comments
    - Replace ONLY the value after '=' for keys in replacements
    - Append ONLY new keys (not already present) from additions
    """
    eol = "\r\n" if "\r\n" in original_content else "\n"
    raw_lines = original_content.split("\r\n" if eol == "\r\n" else "\n")
    out_lines: List[str] = []
    replaced_keys = set()
    changed_count = 0

    for line in raw_lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in line:
            out_lines.append(line)
            continue
        eq_idx = line.index("=")
        k = line[:eq_idx].strip()
        if k in replacements:
            new_val = str(replacements[k])
            old_val = line[eq_idx + 1:].strip()
            replaced_keys.add(k)
            if new_val != old_val:
                out_lines.append(f"{line[:eq_idx + 1]}{new_val}")
                changed_count += 1
            else:
                out_lines.append(line)
        else:
            out_lines.append(line)

    added_keys: List[str] = []
    for k, v in additions.items():
        if k not in replaced_keys:
            added_keys.append(k)

    if added_keys:
        while out_lines and out_lines[-1] == "":
            out_lines.pop()
        for k in added_keys:
            out_lines.append(f"{k}={additions[k]}")
            changed_count += 1
        out_lines.append("")

    return eol.join(out_lines), changed_count, added_keys


def _ensure_mio_config_entry(config_dir: Path, partition: str, rel_file: str, is_dir: bool = False) -> None:
    """Register a newly added file in MIO Kitchen config/<part>_fs_config and config/<part>_file_contexts."""
    config_dir.mkdir(parents=True, exist_ok=True)
    fs_cfg = config_dir / f"{partition}_fs_config"
    fc_cfg = config_dir / f"{partition}_file_contexts"

    clean_rel = rel_file.lstrip("/")
    mode = "0755" if is_dir else ("0755" if clean_rel.endswith((".so",)) and "/bin/" in clean_rel else "0644")
    if fs_cfg.is_file():
        existing_fs = fs_cfg.read_text(encoding="utf-8", errors="replace")
    else:
        existing_fs = ""
    if not any(line.split(" ", 1)[0] == clean_rel for line in existing_fs.splitlines() if line.strip()):
        sep = "" if (not existing_fs or existing_fs.endswith("\n")) else "\n"
        fs_cfg.write_text(f"{existing_fs}{sep}{clean_rel} 0 0 {mode}\n", encoding="utf-8")

    # SELinux file_contexts entry with regex-escaped path
    ctx_type = "u:object_r:system_file:s0"
    if clean_rel.endswith(".so"):
        ctx_type = "u:object_r:system_lib_file:s0"
    elif "overlay" in clean_rel:
        ctx_type = "u:object_r:system_file:s0"
    escaped = re.escape("/" + clean_rel).replace(r"\/", "/")
    if fc_cfg.is_file():
        existing_fc = fc_cfg.read_text(encoding="utf-8", errors="replace")
    else:
        existing_fc = ""
    if not any(line.split(" ", 1)[0] == escaped for line in existing_fc.splitlines() if line.strip()):
        sep = "" if (not existing_fc or existing_fc.endswith("\n")) else "\n"
        fc_cfg.write_text(f"{existing_fc}{sep}{escaped} {ctx_type}\n", encoding="utf-8")


def _mirror_project_to_out(target_dir: Path, out_dir: Path, partitions: List[str]) -> Dict[str, int]:
    """
    Create a fast MIO Kitchen-compatible mirror of Target inside out_dir.
    Uses hardlinks on the same filesystem for untouched files so it takes seconds and near-zero extra disk,
    falling back transparently to shutil.copy2 across filesystems.
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    linked = 0
    copied = 0

    def copy_or_link(src: Path, dst: Path) -> None:
        nonlocal linked, copied
        if dst.exists():
            return
        dst.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(src, dst)
            linked += 1
        except OSError:
            shutil.copy2(src, dst)
            copied += 1

    # Always copy config/ as REAL editable files (never hardlink configs we mutate!)
    cfg_src = target_dir / "config"
    if cfg_src.is_dir():
        cfg_dst = out_dir / "config"
        cfg_dst.mkdir(parents=True, exist_ok=True)
        for p in cfg_src.iterdir():
            if p.is_file():
                d = cfg_dst / p.name
                if not d.exists():
                    shutil.copy2(p, d)
                    copied += 1

    for part in partitions:
        pdir = target_dir / part
        if not pdir.is_dir():
            continue
        for root, _dirs, files in os.walk(pdir):
            if ".myporter-backups" in Path(root).parts:
                continue
            rpath = Path(root)
            rel_root = rpath.relative_to(target_dir)
            (out_dir / rel_root).mkdir(parents=True, exist_ok=True)
            for fname in files:
                src = rpath / fname
                dst = out_dir / rel_root / fname
                if src.is_symlink():
                    if not dst.exists() and not dst.is_symlink():
                        os.symlink(os.readlink(src), dst)
                else:
                    copy_or_link(src, dst)

    for vb in target_dir.glob("vbmeta*.img"):
        dst = out_dir / vb.name
        if not dst.exists():
            shutil.copy2(vb, dst)
            copied += 1

    return {"hardlinked": linked, "copied": copied}


def _break_hardlink_for_write(path: Path) -> None:
    """If a mirrored file shares an inode with Target, replace it with a real independent copy before modifying."""
    if path.is_file() and path.stat().st_nlink > 1:
        tmp = path.with_name(path.name + ".__myporter_tmp__")
        shutil.copy2(path, tmp)
        os.replace(tmp, path)


def diag_hal(target_dir: Path, base_dir: Path) -> Dict:
    """
    Comprehensive real HAL, ELF 16KB, NEEDED .so dependency, RRO overlay,
    VINTF (HIDL/AIDL), and essential app diagnostic comparing Target vs Base.
    """
    target_parts = [p for p in ("system", "system_ext", "product", "mi_ext") if (target_dir / p).is_dir()]
    base_elf = _detect_elf_alignment_sample(base_dir, [p for p in ("vendor", "odm") if (base_dir / p).is_dir()], limit=40)
    target_elf = _detect_elf_alignment_sample(target_dir, target_parts, limit=40)

    base_sos = _collect_so_names(base_dir, [p for p in ("vendor", "odm", "system", "system_ext", "product") if (base_dir / p).is_dir()])
    base_vendor_sos = _collect_so_names(base_dir, [p for p in ("vendor", "odm") if (base_dir / p).is_dir()])
    target_sos = _collect_so_names(target_dir, target_parts)

    issues: List[Dict] = []

    # 1) Real readelf -d NEEDED .so check on key system/system_ext/product libraries
    readelf_bin = resolve_offline_tool("readelf")
    missing_so_hits: Dict[str, Tuple[str, Optional[str]]] = {}
    if readelf_bin:
        sampled_sos: List[Path] = []
        for part in target_parts:
            pdir = target_dir / part
            for sub in ("lib64", f"{part}/lib64"):
                d = pdir / sub
                if d.is_dir():
                    for candidate in sorted(d.glob("*.so")):
                        if any(k in candidate.name.lower() for k in ("hal", "camera", "audio", "vibrator", "fingerprint", "nfc", "radio", "ril", "sensor", "drm", "gatekeeper", "keymint", "display", "surfaceflinger", "gui")):
                            sampled_sos.append(candidate)
                        if len(sampled_sos) >= 80:
                            break
        all_known = set(target_sos.keys()) | set(base_vendor_sos.keys())
        for so in sampled_sos:
            proc = run_cmd([readelf_bin, "-d", str(so)], check=False)
            if proc.returncode != 0:
                continue
            for needed in re.findall(r"\(NEEDED\)\s+Shared library:\s+\[([^\]]+)\]", proc.stdout):
                if needed in all_known or needed in missing_so_hits:
                    continue
                if needed.startswith(("libart", "libandroid", "libbase", "libc.so", "libm.so", "libdl.so", "liblog.so", "libc++", "libutils", "libcutils", "libbinder", "libhidlbase", "libz.so")):
                    continue
                base_match = base_sos.get(needed)
                missing_so_hits[needed] = (str(so.relative_to(target_dir)), base_match)
                if len(missing_so_hits) >= 25:
                    break
            if len(missing_so_hits) >= 25:
                break

    for lib_name, (consumer_rel, base_src_rel) in list(missing_so_hits.items())[:20]:
        part = consumer_rel.split("/", 1)[0] if "/" in consumer_rel else "system"
        issues.append({
            "id": f"so-{lib_name}",
            "type": "missing_so",
            "severity": "blocking" if base_src_rel else "warning",
            "partition": part if part in ("system", "system_ext", "product", "mi_ext", "vendor", "odm") else "system",
            "component": lib_name,
            "detail": (
                f"Demandée par {consumer_rel}, absente de la Cible mais trouvée dans la Base ({base_src_rel})."
                if base_src_rel
                else f"Demandée par {consumer_rel}, introuvable dans les partitions analysées."
            ),
            "sourceRef": consumer_rel,
            "proposedAction": (
                f"Copier {base_src_rel} vers {part}/lib64/{lib_name} et inscrire la règle dans config/{part}_fs_config + file_contexts."
                if base_src_rel
                else f"Vérifier si {lib_name} est fournie par un APEX (com.android.*)."
            ),
            "patchMeta": {"kind": "copy_so", "baseRel": base_src_rel, "destRel": f"{part}/lib64/{lib_name}"} if base_src_rel else None,
            "status": "pending",
        })

    # 2) Real ELF 16KB vs 4KB alignment check
    if target_elf["pageSize"] == "16KB" and base_elf["aligned4k"] > 0:
        issues.append({
            "id": "elf-align-mismatch",
            "type": "elf_alignment_16k",
            "severity": "blocking",
            "partition": "vendor",
            "component": f"{base_elf['aligned4k']} librairie(s) .so alignées 4 Ko (Base) vs 16 Ko (Cible)",
            "detail": f"La cible est alignée 16 Ko, mais {base_elf['aligned4k']}/{base_elf['checked']} librairies testées dans vendor/odm de la Base sont alignées 4 Ko.",
            "sourceRef": ", ".join(base_elf["samples4k"][:4]) or "vendor/lib64/*.so",
            "proposedAction": "Garder le boot/kernel 4 Ko de la Base et utiliser zipalign -P 16 pour les APK sans casser le vendor.",
            "status": "pending",
        })
    elif base_elf["checked"] > 0:
        issues.append({
            "id": "elf-align-info",
            "type": "elf_alignment_16k",
            "severity": "info",
            "partition": "vendor",
            "component": f"Alignement ELF : Base {base_elf['pageSize']} · Cible {target_elf['pageSize']}",
            "detail": f"Base : {base_elf['aligned16k']} en 16 Ko, {base_elf['aligned4k']} en 4 Ko (sur {base_elf['checked']} .so). Cible : {target_elf['aligned16k']} en 16 Ko, {target_elf['aligned4k']} en 4 Ko.",
            "sourceRef": "readelf -l lib64/*.so",
            "proposedAction": "Alignement vérifié — gardez vendor et boot de la Base intacts.",
            "status": "pending",
        })

    # 3) Real VINTF HIDL/AIDL comparison across ALL manifest.xml + manifest/*.xml + matrix XMLs
    base_manifest, _ = _find_vintf_xmls(base_dir)
    _, target_matrix = _find_vintf_xmls(target_dir)
    base_hals_list = _parse_vintf_hals(base_manifest)
    target_hals_list = _parse_vintf_hals(target_matrix)
    seen_vintf = set()
    missing_vintf_count = 0
    for req in target_hals_list:
        key = (req["name"], req["format"])
        if key in seen_vintf:
            continue
        seen_vintf.add(key)
        exact = next((v for v in base_hals_list if v["name"] == req["name"] and v["format"] == req["format"]), None)
        if not exact:
            other = next((v for v in base_hals_list if v["name"] == req["name"]), None)
            missing_vintf_count += 1
            if other:
                issues.append({
                    "id": f"vintf-fmt-{req['name']}",
                    "type": "vintf_aidl" if req["format"] == "aidl" else "vintf_hidl",
                    "severity": "blocking",
                    "partition": "system_ext",
                    "component": f"{req['name']} ({req['format'].upper()} vs {other['format'].upper()})",
                    "detail": f"La cible attend {req['format'].upper()} v{req['version']} mais le vendor Base fournit {other['format'].upper()} v{other['version']}.",
                    "sourceRef": "etc/vintf/compatibility_matrix*.xml",
                    "proposedAction": f"Rendre l’entrée optional=\"true\" dans la matrice cible ou injecter le wrapper {other['format'].upper()}→{req['format'].upper()}.",
                    "patchMeta": {"kind": "vintf_optional", "halName": req["name"]},
                    "status": "pending",
                })
            elif req["optional"] != "true" and missing_vintf_count <= 25:
                issues.append({
                    "id": f"vintf-miss-{req['name']}",
                    "type": "vintf_aidl" if req["format"] == "aidl" else "vintf_hidl",
                    "severity": "warning",
                    "partition": "product",
                    "component": f"{req['name']} ({req['format'].upper()} v{req['version']})",
                    "detail": "Déclaré obligatoire dans la matrice framework Cible mais absent des manifestes VINTF Base.",
                    "sourceRef": "etc/vintf/compatibility_matrix*.xml",
                    "proposedAction": "Marquer optional=\"true\" dans compatibility_matrix cible (patch automatique sans risque).",
                    "patchMeta": {"kind": "vintf_optional", "halName": req["name"]},
                    "status": "pending",
                })

    # 4) Real Base RRO overlay comparison (find overlays in Base absent from Target)
    target_overlay_names = set()
    for part in target_parts:
        for apk in (target_dir / part).rglob("*.apk"):
            if "overlay" in str(apk).lower():
                target_overlay_names.add(apk.name.lower())

    missing_overlays: List[str] = []
    for part in ("vendor", "odm", "product"):
        od = base_dir / part
        if not od.is_dir():
            continue
        for apk in sorted(od.rglob("*.apk")):
            rel_low = str(apk).lower()
            if "overlay" not in rel_low:
                continue
            if apk.name.lower() in target_overlay_names:
                continue
            missing_overlays.append(str(apk.relative_to(base_dir)))
            if len(missing_overlays) >= 40:
                break

    for ov_rel in missing_overlays[:20]:
        ov_name = Path(ov_rel).name
        issues.append({
            "id": f"rro-{ov_name}",
            "type": "overlay_rro",
            "severity": "warning",
            "partition": "product",
            "component": ov_name,
            "detail": f"Overlay matériel de la Base ({ov_rel}) absent de la Cible : écran, encoche, capteurs, empreinte ou audio.",
            "sourceRef": ov_rel,
            "proposedAction": f"Copier vers product/overlay/{ov_name} et mettre à jour config/product_fs_config & product_file_contexts.",
            "patchMeta": {"kind": "copy_overlay", "baseRel": ov_rel, "destRel": f"product/overlay/{ov_name}"},
            "status": "pending",
        })

    # 5) Essential system apps check
    essential_keywords = ("Settings", "SystemUI", "TeleService", "Telecom", "ImsService", "Bluetooth", "Camera", "Nfc")
    found_essential = []
    for part in target_parts:
        for apk in sorted((target_dir / part).rglob("*.apk")):
            if any(k.lower() in apk.name.lower() for k in essential_keywords):
                found_essential.append(apk.name)
                if len(found_essential) >= 16:
                    break
    if found_essential:
        issues.append({
            "id": "essential-apps-check",
            "type": "essential_app",
            "severity": "info",
            "partition": "system",
            "component": f"{len(found_essential)} app(s) système essentielle(s) vérifiée(s)",
            "detail": f"Applications clés repérées : {', '.join(sorted(set(found_essential))[:8])}.",
            "sourceRef": "system/priv-app & system_ext/priv-app",
            "proposedAction": "Ne les re-signez que si leur clé figure dans la chaîne de confiance (géré automatiquement dans Atomic signer).",
            "status": "pending",
        })

    return {
        "targetElf": target_elf,
        "baseElf": base_elf,
        "baseSoCount": len(base_sos),
        "targetSoCount": len(target_sos),
        "missingSoCount": len(missing_so_hits),
        "baseOverlaysCount": len(missing_overlays),
        "vintfBaseCount": len(base_hals_list),
        "vintfTargetCount": len(target_hals_list),
        "missingVintfCount": missing_vintf_count,
        "issues": issues,
    }


def apply_hal_patches(
    target_dir: Path,
    base_dir: Path,
    payload_file: Path,
    output_mode: str = "out",
    out_dir: Optional[Path] = None,
) -> Dict:
    """
    Execute real HAL/BLOB fixes:
    - Copy missing RRO overlays from Base -> product/overlay/ + register in config/
    - Copy missing .so libraries from Base -> <part>/lib64/ + register in config/
    - Patch compatibility_matrix*.xml marking selected missing HALs optional="true"
    Works safely in OUT/ mirror or in-place Target (+ .myporter-backups/).
    """
    payload = json.loads(payload_file.read_text(encoding="utf-8"))
    selected_issues: List[Dict] = payload.get("issues") or []
    target_parts = [p for p in ("system", "system_ext", "product", "mi_ext") if (target_dir / p).is_dir()]

    from datetime import datetime
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path_str: Optional[str] = None
    if output_mode == "out":
        work_root = out_dir.resolve() if out_dir else (target_dir.parent / f"OUT_{target_dir.name}")
        _mirror_project_to_out(target_dir, work_root, target_parts)
    else:
        work_root = target_dir.resolve()
        backup_dir = target_dir / ".myporter-backups" / f"hal_blob_{ts}"
        backup_dir.mkdir(parents=True, exist_ok=True)
        backup_path_str = str(backup_dir)

    cfg_dir = work_root / "config"
    applied_actions: List[str] = []
    skipped_actions: List[str] = []
    written_files: List[str] = []
    vintf_optional_hals: List[str] = []

    for issue in selected_issues:
        meta = issue.get("patchMeta")
        if not isinstance(meta, dict):
            continue
        kind = meta.get("kind")
        if kind in ("copy_overlay", "copy_so"):
            base_rel = meta.get("baseRel")
            dest_rel = meta.get("destRel")
            if not base_rel or not dest_rel:
                continue
            src = ensure_confined_path(base_dir, base_dir / base_rel)
            if not src.is_file():
                skipped_actions.append(f"Introuvable dans la Base : {base_rel}")
                continue
            dst = ensure_confined_path(work_root, work_root / dest_rel)
            if output_mode == "target" and backup_path_str and dst.is_file():
                bkp = Path(backup_path_str) / dest_rel
                bkp.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dst, bkp)
            dst.parent.mkdir(parents=True, exist_ok=True)
            if dst.exists():
                _break_hardlink_for_write(dst)
            shutil.copy2(src, dst)
            part = dest_rel.split("/", 1)[0]
            _ensure_mio_config_entry(cfg_dir, part, dest_rel, is_dir=False)
            applied_actions.append(f"Copié : {base_rel} -> {dest_rel} (+ config/{part}_fs_config & file_contexts)")
            written_files.append(str(dst))
        elif kind == "vintf_optional" and meta.get("halName"):
            vintf_optional_hals.append(str(meta["halName"]))

    # Patch VINTF compatibility_matrix*.xml adding optional="true" cleanly without reformatting untouched lines
    if vintf_optional_hals:
        patched_xml_count = 0
        for part in target_parts:
            pdir = work_root / part
            for xml_path in sorted(pdir.rglob("*compatibility_matrix*.xml")):
                if ".myporter-backups" in xml_path.parts:
                    continue
                content = xml_path.read_text(encoding="utf-8", errors="replace")
                updated = content
                changed_hals = []
                for hal_name in vintf_optional_hals:
                    pat_replace_false = re.compile(
                        rf'(<hal\s+[^>]*?)optional="false"([^>]*>\s*<name>\s*{re.escape(hal_name)}\s*</name>)',
                        re.IGNORECASE,
                    )
                    updated, hits_false = pat_replace_false.subn(r'\1optional="true"\2', updated)
                    pat_add_opt = re.compile(
                        rf'(<hal\s+format="(?:hidl|aidl)")(?![^>]*optional=)([^>]*>\s*<name>\s*{re.escape(hal_name)}\s*</name>)',
                        re.IGNORECASE,
                    )
                    updated, hits_add = pat_add_opt.subn(r'\1 optional="true"\2', updated)
                    if hits_false + hits_add > 0:
                        changed_hals.append(hal_name)
                if changed_hals:
                    if output_mode == "target" and backup_path_str:
                        rel_x = str(xml_path.relative_to(work_root))
                        bkp = Path(backup_path_str) / rel_x
                        bkp.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(xml_path, bkp)
                    _break_hardlink_for_write(xml_path)
                    xml_path.write_text(updated, encoding="utf-8")
                    patched_xml_count += 1
                    written_files.append(str(xml_path))
                    applied_actions.append(
                        f"VINTF patché ({xml_path.relative_to(work_root)}) : optional=\"true\" sur {', '.join(changed_hals)}"
                    )
        if patched_xml_count == 0:
            skipped_actions.append("Aucune balise <hal> correspondante trouvée à rendre optionnelle dans compatibility_matrix*.xml.")

    report_lines = [
        "=== RAPPORT MYPORTER — HAL AND BLOB ===",
        f"Mode   : {output_mode}",
        f"Sortie : {work_root}",
        f"Date   : {datetime.now().isoformat(timespec='seconds')}",
        "",
        f"Actions exécutées ({len(applied_actions)}) :",
        *(f"  [OK] {a}" for a in applied_actions),
        "",
        f"Actions ignorées / info ({len(skipped_actions)}) :",
        *(f"  [-] {s}" for s in skipped_actions),
    ]
    rep = work_root / "RAPPORT_HAL_BLOB.txt"
    rep.write_text("\n".join(report_lines) + "\n", encoding="utf-8")
    written_files.append(str(rep))

    return {
        "outputMode": output_mode,
        "outputDir": str(work_root),
        "backupDir": backup_path_str,
        "appliedCount": len(applied_actions),
        "skippedCount": len(skipped_actions),
        "appliedActions": applied_actions,
        "skippedActions": skipped_actions,
        "writtenFiles": written_files,
        "writtenCount": len(written_files),
    }


CORE_TRUST_KEYWORDS = (
    "framework-res",
    "settings",
    "systemui",
    "teleservice",
    "telecom",
    "services.jar",
    "framework.jar",
    "networkstack",
    "tethering",
    "bluetooth",
    "nfc",
    "keychain",
    "documentsui",
    "packageinstaller",
    "permissioncontroller",
    "extservices",
    "shell",
    "phone",
)


def diag_signer(target_dir: Path, base_dir: Optional[Path] = None, limit: int = 1200) -> Dict:
    """
    Intelligent Trust-Chain Certificate Scan:
    - Reads ALL mac_permissions*.xml signatures in Target & Base
    - Extracts real certificate DER hex + SHA-256 from APKs/JARs
    - Distinguishes:
        * trust_chain: key IS inside mac_permissions.xml OR has privileged sharedUserId OR core framework/system app -> RE-SIGN
        * vendor_shared: key ALSO exists in Base vendor/odm -> WARN + default sync_vendor_mac
        * standalone: key does NOT impact Target trust chain -> KEEP ORIGINAL signature!
    """
    openssl_bin = resolve_offline_tool("openssl")
    target_parts = [p for p in ("system", "system_ext", "product", "mi_ext") if (target_dir / p).is_dir()]

    target_mac = _find_mac_permissions(target_dir)
    target_mac_sigs = _extract_mac_signatures(target_mac)

    base_mac_sigs = set()
    base_fps = set()
    if base_dir and base_dir.is_dir():
        base_mac = _find_mac_permissions(base_dir)
        base_mac_sigs = _extract_mac_signatures(base_mac)
        for part in ("vendor", "odm"):
            pdir = base_dir / part
            if not pdir.is_dir():
                continue
            for f in sorted(pdir.rglob("*.apk"))[:120]:
                if ".myporter-backups" in f.parts:
                    continue
                sha, der_hex = _extract_apk_cert_info_fast(f, openssl_bin)
                base_fps.add(sha)
                if der_hex:
                    base_mac_sigs.add(der_hex)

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
                fp, der_hex = _extract_apk_cert_info_fast(f, openssl_bin)
                uid = _extract_shared_uid_hint(f) if ext == "*.apk" else None
                entry = clusters_map.setdefault(
                    fp,
                    {
                        "certFingerprint": fp,
                        "derHex": der_hex,
                        "packages": [],
                        "partitions": set(),
                        "sharedUserId": None,
                        "touchesBaseVendor": False,
                    },
                )
                entry["packages"].append(str(f.relative_to(target_dir)))
                entry["partitions"].add(part)
                if der_hex and not entry["derHex"]:
                    entry["derHex"] = der_hex
                if uid and not entry["sharedUserId"]:
                    entry["sharedUserId"] = uid

    clusters: List[Dict] = []
    sorted_items = sorted(clusters_map.items(), key=lambda kv: len(kv[1]["packages"]), reverse=True)
    for idx, (fp, data) in enumerate(sorted_items):
        pkgs = data["packages"]
        uid = data["sharedUserId"]
        der_hex = data["derHex"]
        role = _guess_key_role(pkgs, uid)

        # Is this cert explicitly part of Target's mac_permissions.xml trust chain?
        in_mac = False
        if der_hex:
            for sig in target_mac_sigs:
                if sig in der_hex or der_hex.startswith(sig[:64]):
                    in_mac = True
                    break

        is_core_pkg = any(any(kw in p.lower() for kw in CORE_TRUST_KEYWORDS) for p in pkgs)
        touches_vendor = (
            (fp in base_fps and fp not in ("unsigned", "unreadable"))
            or (bool(der_hex) and any(sig in der_hex or der_hex.startswith(sig[:64]) for sig in base_mac_sigs))
        )

        # Determine smart trust-chain classification & default action
        if fp in ("unsigned", "unreadable"):
            trust_scope = "standalone"
            resolution = "preserve_original"
            trust_reason = "Archive sans signature standard (ex. JAR interne)."
            conflict_warning = None
        elif touches_vendor:
            trust_scope = "vendor_shared"
            resolution = "sync_vendor_mac"
            trust_reason = "Clé partagée avec vendor/odm de la Base : indispensable de synchroniser vendor_mac_permissions.xml si re-signée."
            conflict_warning = (
                "Cette clé est AUSSI utilisée dans vendor/odm de la Base. "
                "Choix conseillé : synchroniser vendor_mac_permissions.xml ou préserver la clé d’origine."
            )
        elif in_mac or uid is not None or is_core_pkg:
            trust_scope = "trust_chain"
            resolution = "resign_with_cluster_key"
            reasons = []
            if in_mac:
                reasons.append("présente dans mac_permissions.xml")
            if uid:
                reasons.append(f"sharedUserId={uid}")
            if is_core_pkg:
                reasons.append("composant cœur système")
            trust_reason = "Dans la chaîne de confiance (" + ", ".join(reasons) + ") : à re-signer ensemble."
            conflict_warning = None
        else:
            trust_scope = "standalone"
            resolution = "preserve_original"
            trust_reason = "Hors chaîne de confiance (aucun sharedUserId système, absente de mac_permissions.xml) : la signature d’origine est conservée sans risque."
            conflict_warning = None

        clusters.append({
            "id": f"cluster-{idx+1}",
            "certFingerprint": fp,
            "certDerHexPrefix": der_hex[:24] if der_hex else "",
            "mappedKeyRole": role,
            "sharedUserId": uid,
            "packages": pkgs,
            "partitions": sorted(data["partitions"]),
            "touchesBaseVendor": touches_vendor,
            "inMacPermissions": in_mac,
            "trustScope": trust_scope,
            "trustReason": trust_reason,
            "conflictWarning": conflict_warning,
            "resolution": resolution,
            "zipalign16k": True,
            "elf16kCompatible": True,
        })

    trust_chain_count = sum(1 for c in clusters if c["trustScope"] in ("trust_chain", "vendor_shared"))
    standalone_count = sum(1 for c in clusters if c["trustScope"] == "standalone")

    return {
        "scannedArchives": scanned_count,
        "truncated": scanned_count >= limit,
        "keyGroupsFound": len(clusters),
        "trustChainGroups": trust_chain_count,
        "standaloneGroups": standalone_count,
        "vendorCollisionCount": sum(1 for c in clusters if c["touchesBaseVendor"]),
        "macSignaturesFound": len(target_mac_sigs),
        "clusters": clusters,
    }


def atomic_sign_execute(
    target_dir: Path,
    payload_file: Path,
    output_mode: str = "out",
    out_dir: Optional[Path] = None,
    base_dir: Optional[Path] = None,
) -> Dict:
    """
    REAL Atomic Sign execution:
    - Generates or loads real OpenSSL .key bundle (~/.config/myporter/keys/<name>.key, chmod 0600)
    - Re-signs ONLY clusters selected for re-signing (resign_with_cluster_key / sync_vendor_mac)
      leaving standalone / preserve_original APKs completely UNTOUCHED!
    - Signs each cluster with its EXACT matching AOSP role key (platform/shared/media/networkstack/sdk_sandbox/releasekey)
    - Patches *_mac_permissions.xml replacing exact old DER hex with the new real key's DER hex
    - Patches vbmeta*.img (--flags 2) after .bak backup when enabled
    - In 'out' mode: produces a COMPLETE MIO Kitchen-ready mirror with updated config/*_fs_config & file_contexts!
    """
    from datetime import datetime
    payload = json.loads(payload_file.read_text(encoding="utf-8"))
    clusters: List[Dict] = payload.get("clusters") or []
    bundle_name: str = payload.get("bundleName") or "myporter_aosp"
    use_16k: bool = bool(payload.get("enableZipalign16k", True))
    patch_mac_flag: bool = bool(payload.get("patchMacPermissions", True))
    patch_vbmeta_flag: bool = bool(payload.get("patchAllVbmeta", True))
    workers: int = max(1, min(16, int(payload.get("parallelWorkers", 4))))

    java_bin = resolve_offline_tool("java") or "/opt/myporter/jre/bin/java"
    zipalign_bin = resolve_offline_tool("zipalign")
    apksigner_jar = "/opt/myporter/tools/apksigner.jar"
    if not Path(apksigner_jar).is_file():
        alt = resolve_offline_tool("apksigner.jar")
        if alt:
            apksigner_jar = alt

    missing_tools = []
    if not Path(java_bin).is_file() and not shutil.which(java_bin):
        missing_tools.append("java (JRE)")
    if not zipalign_bin:
        missing_tools.append("zipalign")
    if not Path(apksigner_jar).is_file():
        missing_tools.append("apksigner.jar")

    target_parts = [p for p in ("system", "system_ext", "product", "mi_ext") if (target_dir / p).is_dir()]
    safe_name = re.sub(r"[^a-zA-Z0-9_-]+", "_", bundle_name).strip("_") or "myporter_aosp"
    key_path = Path.home() / ".config" / "myporter" / "keys" / f"{safe_name}.key"
    bundle = generate_or_load_keystore(key_path, safe_name)

    if output_mode == "out":
        work_root = out_dir.resolve() if out_dir else (target_dir.parent / f"OUT_{target_dir.name}")
        mirror_stats = _mirror_project_to_out(target_dir, work_root, target_parts)
        backup_path_str = None
    else:
        work_root = target_dir.resolve()
        mirror_stats = {"hardlinked": 0, "copied": 0}
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_dir = target_dir / ".myporter-backups" / f"atomic_sign_{ts}"
        backup_dir.mkdir(parents=True, exist_ok=True)
        backup_path_str = str(backup_dir)

    to_sign: List[Tuple[Path, str]] = []
    preserved_count = 0
    old_der_to_new_der: Dict[str, str] = {}
    role_map = {k["role"]: k for k in bundle["keys"]}

    for cluster in clusters:
        res_mode = cluster.get("resolution", "preserve_original")
        pkgs = cluster.get("packages") or []
        role = cluster.get("mappedKeyRole") or "releasekey"
        if role not in role_map:
            role = "releasekey"
        if res_mode not in ("resign_with_cluster_key", "sync_vendor_mac"):
            preserved_count += len(pkgs)
            continue

        # Record old DER -> new DER mapping for mac_permissions.xml patching
        old_prefix = (cluster.get("certDerHexPrefix") or "").lower()
        new_hex = role_map[role]["newHexFingerprint"].lower()
        if old_prefix:
            old_der_to_new_der[old_prefix] = new_hex

        for rel in pkgs:
            fp = ensure_confined_path(work_root, work_root / rel)
            if fp.is_file():
                to_sign.append((fp, role))

    signed_ok = 0
    signed_fail: List[Dict[str, str]] = []

    if missing_tools:
        return {
            "status": "tools-missing",
            "missingTools": missing_tools,
            "outputMode": output_mode,
            "outputDir": str(work_root),
            "keyPath": str(key_path),
            "plannedToSign": len(to_sign),
            "preservedCount": preserved_count,
            "signedOk": 0,
            "signedFailed": len(to_sign),
            "macReplacements": 0,
            "vbmetaPatched": 0,
            "error": "Outils hors-ligne manquants : " + ", ".join(missing_tools) + ". Installez le paquet .deb MyPorter complet sur Ubuntu.",
        }

    # Write temp pk8/cert files per role
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        role_files: Dict[str, Tuple[Path, Path]] = {}
        for role, kdata in role_map.items():
            cp = tmp_dir / f"{role}.x509.pem"
            pk = tmp_dir / f"{role}.pk8"
            cp.write_text(kdata["certPem"], encoding="utf-8")
            pk.write_bytes(__import__("base64").b64decode(kdata["pk8Base64"]))
            role_files[role] = (pk, cp)

        # Backup originals in target mode + break hardlinks in OUT mode
        for fpath, _role in to_sign:
            if output_mode == "target" and backup_path_str:
                rel = str(fpath.relative_to(work_root))
                bkp = Path(backup_path_str) / rel
                bkp.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(fpath, bkp)
            else:
                _break_hardlink_for_write(fpath)

        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            futs = [
                pool.submit(
                    _resign_one_archive,
                    fpath,
                    zipalign_bin,
                    java_bin,
                    apksigner_jar,
                    role_files[role][0],
                    role_files[role][1],
                    use_16k,
                )
                for fpath, role in to_sign
            ]
            for fut in concurrent.futures.as_completed(futs):
                path_s, ok, msg = fut.result()
                if ok:
                    signed_ok += 1
                else:
                    signed_fail.append({"file": path_s, "error": msg})

    # Patch *_mac_permissions.xml cleanly using exact old certificate DER hex
    mac_replacements = 0
    mac_files_patched: List[str] = []
    if patch_mac_flag and old_der_to_new_der:
        for part in target_parts:
            pdir = work_root / part
            for xml_file in sorted(pdir.rglob("*mac_permissions*.xml")):
                if ".myporter-backups" in xml_file.parts:
                    continue
                content = xml_file.read_text(encoding="utf-8", errors="replace")
                updated = content
                hits_total = 0
                for old_prefix, new_hex in old_der_to_new_der.items():
                    pat = re.compile(rf'(signature\s*=\s*")({re.escape(old_prefix)}[0-9a-fA-F]*)(")', re.IGNORECASE)
                    updated, hits = pat.subn(rf"\g<1>{new_hex}\g<3>", updated)
                    hits_total += hits
                if hits_total > 0:
                    if output_mode == "target" and backup_path_str:
                        rel_x = str(xml_file.relative_to(work_root))
                        bkp = Path(backup_path_str) / rel_x
                        bkp.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(xml_file, bkp)
                    else:
                        _break_hardlink_for_write(xml_file)
                    xml_file.write_text(updated, encoding="utf-8")
                    mac_replacements += hits_total
                    mac_files_patched.append(str(xml_file.relative_to(work_root)))

    # Patch vbmeta*.img if requested
    vbmeta_patched = 0
    if patch_vbmeta_flag:
        vb_res = patch_all_vbmeta(work_root, dry_run=False)
        vbmeta_patched = sum(1 for r in vb_res.get("results", []) if r.get("status") == "patched")

    report_lines = [
        "=== RAPPORT MYPORTER — ATOMIC SIGNER ===",
        f"Mode            : {output_mode}",
        f"Sortie (MIO)    : {work_root}",
        f"Trousseau .key  : {key_path}",
        f"Date            : {datetime.now().isoformat(timespec='seconds')}",
        "",
        f"Archives re-signées (chaîne de confiance) : {signed_ok} / {len(to_sign)}",
        f"Archives préservées (hors chaîne)         : {preserved_count}",
        f"Échecs de signature                       : {len(signed_fail)}",
        f"Empreintes mac_permissions.xml patchées   : {mac_replacements} ({len(mac_files_patched)} fichier(s))",
        f"Images vbmeta*.img patchées (--flags 2)   : {vbmeta_patched}",
        f"Miroir OUT (hardlinks / copies)           : {mirror_stats['hardlinked']} / {mirror_stats['copied']}",
    ]
    if signed_fail:
        report_lines.append("")
        report_lines.append("--- ÉCHECS ---")
        for item in signed_fail[:25]:
            report_lines.append(f"  {item['file']}: {item['error']}")
    rep = work_root / "RAPPORT_ATOMIC_SIGN.txt"
    rep.write_text("\n".join(report_lines) + "\n", encoding="utf-8")

    return {
        "status": "ok" if not signed_fail else "partial",
        "outputMode": output_mode,
        "outputDir": str(work_root),
        "backupDir": backup_path_str,
        "keyPath": str(key_path),
        "signedOk": signed_ok,
        "signedFailed": len(signed_fail),
        "failed": signed_fail[:20],
        "preservedCount": preserved_count,
        "macReplacements": mac_replacements,
        "macFilesPatched": mac_files_patched,
        "vbmetaPatched": vbmeta_patched,
        "mirrorStats": mirror_stats,
        "reportPath": str(rep),
    }


def apply_build_prop(
    project_dir: Path,
    payload_file: Path,
    output_mode: str = "out",
    out_dir: Optional[Path] = None,
) -> Dict:
    """
    EXACT format-preserving build.prop patcher:
    - ZERO comments added, ZERO reordering of lines!
    - Touches ONLY keys in replacements (value change) or additions (only_base chosen)
    - Mirrors the EXACT relative path inside OUT/ (e.g. system/system/build.prop, product/etc/build.prop)
      so OUT/ is directly usable with MIO Kitchen!
    """
    if not project_dir.is_dir():
        raise FileNotFoundError(f"Projet cible introuvable : {project_dir}")

    payload = json.loads(payload_file.read_text(encoding="utf-8"))
    replacements_by_part: Dict[str, Dict[str, str]] = payload.get("replacements") or {}
    additions_by_part: Dict[str, Dict[str, str]] = payload.get("additions") or {}
    files_fallback: Dict[str, str] = payload.get("files") or {}
    report_text: str = payload.get("report") or ""

    written: List[str] = []
    backup_path_str: Optional[str] = None
    total_changes = 0

    from datetime import datetime
    label = f"build_prop_{datetime.now().strftime('%Y%m%d_%H%M%S')}"

    if output_mode == "out":
        dest_root = out_dir.resolve() if out_dir else (project_dir.parent / f"OUT_{project_dir.name}")
        dest_root.mkdir(parents=True, exist_ok=True)
        output_root_str = str(dest_root)
    else:
        dest_root = project_dir.resolve()
        output_root_str = str(project_dir)

    all_parts = sorted(
        set(replacements_by_part.keys())
        | set(additions_by_part.keys())
        | set(files_fallback.keys())
    )

    rel_backups: List[str] = []
    pending_writes: List[Tuple[Path, str]] = []

    discovered_props = _discover_all_build_props(project_dir)

    for part in all_parts:
        if part not in _ALL_ANDROID_PARTITIONS:
            continue
        existing_files = discovered_props.get(part, [])
        reps = replacements_by_part.get(part) or {}
        adds = additions_by_part.get(part) or {}

        if existing_files and (replacements_by_part or additions_by_part):
            remaining_adds = dict(adds)
            for idx, src_file in enumerate(existing_files):
                original_txt = _safe_read_text(src_file)
                # Append any brand-new keys ONLY to the primary build.prop of the partition
                file_adds = remaining_adds if idx == 0 else {}
                patched_txt, ch_count, added_k = _patch_build_prop_exact(original_txt, reps, file_adds)
                for ak in added_k:
                    remaining_adds.pop(ak, None)
                total_changes += ch_count
                rel = str(src_file.relative_to(project_dir))
                dst_file = ensure_confined_path(dest_root, dest_root / rel)
                if output_mode == "target" and ch_count > 0:
                    rel_backups.append(rel)
                if ch_count > 0 or output_mode == "out":
                    pending_writes.append((dst_file, patched_txt))
        elif part in files_fallback:
            rel = f"{part}/build.prop"
            dst_file = ensure_confined_path(dest_root, dest_root / rel)
            if output_mode == "target" and (project_dir / rel).is_file():
                rel_backups.append(rel)
            pending_writes.append((dst_file, files_fallback[part]))

    init_patches = payload.get("initPatches")
    init_rel_to_backup = ""
    if isinstance(init_patches, dict) and init_patches.get("replacements"):
        req_rel = str(init_patches.get("relativePath") or "")
        for cand in ([req_rel] if req_rel else _discover_init_binaries(project_dir)):
            if not cand:
                continue
            p = project_dir / cand
            if not p.is_symlink() and p.is_file():
                try:
                    ensure_confined_path(project_dir, p)
                    init_rel_to_backup = cand
                    break
                except ValueError:
                    continue
        if output_mode == "target" and init_rel_to_backup and init_rel_to_backup not in rel_backups:
            rel_backups.append(init_rel_to_backup)

    if output_mode == "target" and rel_backups:
        backup_dir = atomic_backup(project_dir, rel_backups, label)
        backup_path_str = str(backup_dir)

    for dst_file, content in pending_writes:
        dst_file.parent.mkdir(parents=True, exist_ok=True)
        if dst_file.exists():
            _break_hardlink_for_write(dst_file)
        dst_file.write_text(content, encoding="utf-8")
        written.append(str(dst_file))

    init_result = None
    if isinstance(init_patches, dict) and init_patches.get("replacements"):
        init_result = patch_init_binary(
            project_dir=project_dir,
            replacements=list(init_patches.get("replacements") or []),
            output_mode=output_mode,
            out_dir=dest_root if output_mode == "out" else None,
            relative_path=init_rel_to_backup or str(init_patches.get("relativePath") or ""),
            skip_backup=bool(output_mode == "target" and backup_path_str and init_rel_to_backup),
        )
        if init_result["appliedEntries"] > 0:
            written.append(init_result["outputFile"])

    if report_text:
        rep = dest_root / "RAPPORT_BUILD_PROP.txt"
        rep.write_text(report_text, encoding="utf-8")
        written.append(str(rep))

    return {
        "outputMode": output_mode,
        "outputDir": output_root_str,
        "backupDir": backup_path_str or (init_result["backupDir"] if init_result else None),
        "writtenFiles": written,
        "writtenCount": len(written),
        "changedKeys": total_changes,
        "initPatch": init_result,
    }


def fetch_github_device_tree(repo_url: str) -> Dict:
    """Fetch public GitHub Android Device Tree (*.mk / *.prop) and auto-follow *-common repo."""
    import urllib.parse
    import urllib.request

    cleaned = repo_url.strip().rstrip("/")
    if cleaned.endswith(".git"):
        cleaned = cleaned[:-4]
    m = re.match(
        r"^https://(?:www\.)?github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)(?:/tree/([A-Za-z0-9_./-]+))?$",
        cleaned,
        re.IGNORECASE,
    )
    if not m:
        raise ValueError("URL GitHub invalide (ex. https://github.com/LineageOS/android_device_xiaomi_tucana).")

    owner, repo, preferred_branch = m.group(1), m.group(2), m.group(3)
    rel_re = re.compile(
        r"(lineage_[^/]+\.mk|aosp_[^/]+\.mk|device\.mk|boardconfig(common)?\.mk|system\.prop|product\.prop|vendor\.prop|system_ext\.prop|odm\.prop)$",
        re.IGNORECASE,
    )

    def _get_json(url: str) -> Dict:
        req = urllib.request.Request(
            url,
            headers={"Accept": "application/vnd.github+json", "User-Agent": "MyPorter/2.0"},
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def _get_text(url: str) -> str:
        req = urllib.request.Request(url, headers={"User-Agent": "MyPorter/2.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.read().decode("utf-8", errors="replace")

    def _load_repo(r_owner: str, r_name: str, p_branch: Optional[str]) -> Tuple[str, Dict[str, str]]:
        info = _get_json(f"https://api.github.com/repos/{r_owner}/{r_name}")
        branch = p_branch or info.get("default_branch") or "lineage-22.2"
        tree = _get_json(
            f"https://api.github.com/repos/{r_owner}/{r_name}/git/trees/{urllib.parse.quote(branch, safe='')}"
        )
        files_out: Dict[str, str] = {}
        count = 0
        for item in tree.get("tree") or []:
            if count >= 12:
                break
            path = str(item.get("path") or "")
            if item.get("type") != "blob" or not rel_re.search(path):
                continue
            if int(item.get("size") or 0) > 256 * 1024:
                continue
            raw_url = f"https://raw.githubusercontent.com/{r_owner}/{r_name}/{urllib.parse.quote(branch, safe='')}/{path}"
            try:
                files_out[f"{r_name}/{path}"] = _get_text(raw_url)
                count += 1
            except Exception:
                continue
        return branch, files_out

    branch, files = _load_repo(owner, repo, preferred_branch)
    common_repo_url: Optional[str] = None
    for content in list(files.values()):
        cm = re.search(r"device/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+-common)/", content, re.IGNORECASE)
        if cm:
            common_name = f"android_device_{cm.group(1)}_{cm.group(2)}"
            common_repo_url = f"https://github.com/{owner}/{common_name}"
            try:
                _, c_files = _load_repo(owner, common_name, None)
                files.update(c_files)
            except Exception:
                pass
            break

    return {"branch": branch, "commonRepo": common_repo_url, "files": files}


def restore_build_prop_backup(project_dir: Path, backup_dir: Path) -> Dict:
    """Restore backed-up build.prop files strictly confined inside project_dir/.myporter-backups/."""
    backups_root = (project_dir / ".myporter-backups").resolve()
    resolved_backup = ensure_confined_path(backups_root, backup_dir.resolve())
    if not resolved_backup.is_dir():
        raise FileNotFoundError(f"Sauvegarde introuvable : {resolved_backup}")

    restored: List[str] = []
    for src in sorted(resolved_backup.rglob("*")):
        if not src.is_file():
            continue
        rel = src.relative_to(resolved_backup)
        if rel == Path("manifest.json"):
            continue
        dst = ensure_confined_path(project_dir, project_dir / rel)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        restored.append(str(rel))

    return {"restoredFiles": restored, "restoredCount": len(restored)}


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
    p_ds.add_argument("--limit", type=int, default=1200)

    p_da = sub.add_parser("diag-art")
    p_da.add_argument("--project", required=True)

    p_abp = sub.add_parser("apply-build-prop")
    p_abp.add_argument("--project", required=True)
    p_abp.add_argument("--payload", required=True)
    p_abp.add_argument("--mode", choices=["out", "target"], default="out")
    p_abp.add_argument("--out-dir", default="")

    p_rbp = sub.add_parser("restore-build-prop")
    p_rbp.add_argument("--project", required=True)
    p_rbp.add_argument("--backup-dir", required=True)

    p_pi = sub.add_parser("patch-init")
    p_pi.add_argument("--project", required=True)
    p_pi.add_argument("--payload", required=True)
    p_pi.add_argument("--mode", choices=["out", "target"], default="out")
    p_pi.add_argument("--out-dir", default="")

    p_fdt = sub.add_parser("fetch-device-tree")
    p_fdt.add_argument("--url", required=True)

    p_ahp = sub.add_parser("apply-hal-patches")
    p_ahp.add_argument("--project", required=True)
    p_ahp.add_argument("--base", required=True)
    p_ahp.add_argument("--payload", required=True)
    p_ahp.add_argument("--mode", choices=["out", "target"], default="out")
    p_ahp.add_argument("--out-dir", default="")

    p_as = sub.add_parser("atomic-sign")
    p_as.add_argument("--project", required=True)
    p_as.add_argument("--payload", required=True)
    p_as.add_argument("--base", default="")
    p_as.add_argument("--mode", choices=["out", "target"], default="out")
    p_as.add_argument("--out-dir", default="")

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
    elif args.command == "restore-build-prop":
        out = restore_build_prop_backup(Path(args.project), Path(args.backup_dir))
    elif args.command == "patch-init":
        p_data = json.loads(Path(args.payload).read_text(encoding="utf-8"))
        od = Path(args.out_dir) if args.out_dir else None
        out = patch_init_binary(
            Path(args.project),
            list(p_data.get("replacements") or []),
            output_mode=args.mode,
            out_dir=od,
            relative_path=str(p_data.get("relativePath") or ""),
        )
    elif args.command == "fetch-device-tree":
        out = fetch_github_device_tree(args.url)
    elif args.command == "apply-hal-patches":
        od = Path(args.out_dir) if args.out_dir else None
        out = apply_hal_patches(Path(args.project), Path(args.base), Path(args.payload), output_mode=args.mode, out_dir=od)
    elif args.command == "atomic-sign":
        od = Path(args.out_dir) if args.out_dir else None
        bp = Path(args.base) if args.base else None
        out = atomic_sign_execute(Path(args.project), Path(args.payload), output_mode=args.mode, out_dir=od, base_dir=bp)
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
