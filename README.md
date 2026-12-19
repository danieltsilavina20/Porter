# MyPorter — Portage chirurgical de custom ROMs (Ubuntu `.deb` hors-ligne)

MyPorter est une application desktop Ubuntu (Electron + React + Node.js/Python) dédiée au portage de custom ROMs **Android 12 à 17** (`arm64-v8a`, partitions dynamiques) à partir de projets décompressés par **MIO Kitchen**, en conservant le `vendor` et le `boot` de la ROM de base.

## Modules inclus
- **Accueil** : Import et synchronisation automatique des projets **Cible** et **Base** MIO Kitchen (`config/*_fs_config`, `config/*_file_contexts`, partitions, `vbmeta*.img`).
- **All in one** : Orchestrateur à cases à cocher (`Build prop`, `Hal and Blob`, `Signe`, `Atomic sign`, `Art generator`) avec validation des pré-requis, bouton `Exécuter`, journal filtrable, export `.sh` et rollback.
- **Build proper** : Mode automatique et comparateur manuel ligne par ligne avec verrouillage anti-régression des clés critiques (`sdk`, `vndk`, `api_level`, `treble`, `apex.updatable`).
- **HAL and BLOB** : Inspection des dépendances ELF (`.so`), alignement mémoire `PT_LOAD` 16 Ko, comparateur VINTF (`HIDL`/`AIDL`), overlays RRO et apps essentielles.
- **Atomic signer** :
  - `generate_or_load_keystore()` : trousseau portable `.key` sans mot de passe (`chmod 0600`) pour `platform`, `shared`, `media`, `networkstack`, `releasekey`, `sdk_sandbox`.
  - `cluster_and_resign_apks()` : clusterisation `sharedUserId` (avec garde-fou `vendor`/`odm`), `zipalign -P 16` et `apksigner.jar` (v1/v2/v3) en parallèle.
  - `resign_apex_containers()` : extraction, re-signature `apex_payload.img` via `avbtool.py`, et enveloppe `.apex`/`.capex`.
  - `patch_mac_permissions()` : mise à jour des empreintes hexadécimales dans `*_mac_permissions.xml`.
  - `patch_all_vbmeta()` : patch `vbmeta*.img` via `avbtool.py --flags 2` avec sauvegarde `.bak` (bootloader déverrouillé requis).
- **Module `art_regenerator`** : Stratégie `safe_clean` anti-bootloop (conservation `.prof`/`.dm`) ou mode `dex2oat` assisté.

## Compilation du paquet Ubuntu `.deb` (100 % hors-ligne) via GitHub Actions
1. Poussez ce dépôt sur GitHub (branche `main`).
2. Le workflow `.github/workflows/build-deb.yml` exécute automatiquement les tests unitaires, le build React/TypeScript, assemble un JRE minimal (`jlink`) ainsi que `avbtool.py`, `zipalign`, `apksigner.jar`, `openssl`, `readelf` et `erofs-utils`, puis produit le paquet `.deb`.
3. Téléchargez l’artefact `myporter-ubuntu-offline-deb` depuis l’onglet **Actions** de GitHub et installez-le sur Ubuntu :

```bash
sudo apt install ./MyPorter_*.deb
```

## Sécurité
- L’interface graphique ne tourne **jamais** en root : seules les opérations critiques passent par `pkexec` (Polkit) via `/usr/lib/myporter/myporter-helper`.
- Les fichiers `*.key` sont ignorés par `.gitignore` et ne doivent **jamais** être publiés sur un dépôt public.
