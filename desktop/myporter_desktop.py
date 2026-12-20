#!/usr/bin/env python3
"""
MyPorter — Lanceur desktop natif Ubuntu (GTK3 + WebKit2GTK)
100 % hors-ligne, démarrage instantané, zéro sandbox Chromium / AppArmor.
Sert l'interface React via un serveur HTTP local strictement lié à 127.0.0.1
(élimine les blocages CORS / ES modules des schémas URI personnalisés sous WebKit2GTK)
et désactive le rendu DMA-BUF par défaut pour éviter l'écran blanc sous Ubuntu 24.04–25.10.
"""

from __future__ import annotations

import http.server
import json
import mimetypes
import os
import subprocess
import sys
import tempfile
import threading
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote, urlsplit

# Must be set BEFORE importing gi / WebKit2 (fixes blank white window on Ubuntu 24.04 / 25.04 / 25.10)
if os.environ.get("MYPORTER_ENABLE_DMABUF") != "1":
    os.environ.setdefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")
if os.environ.get("MYPORTER_SOFTWARE") == "1":
    os.environ.setdefault("WEBKIT_DISABLE_COMPOSITING_MODE", "1")

LOG_FILE = Path.home() / ".config" / "myporter" / "desktop.log"


def log_line(message: str) -> None:
    line = f"[{datetime.now().isoformat(timespec='seconds')}] {message}"
    sys.stderr.write(f"[MyPorter] {message}\n")
    sys.stderr.flush()
    try:
        LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with LOG_FILE.open("a", encoding="utf-8") as handle:
            handle.write(line + "\n")
    except OSError:
        pass


try:
    import gi

    gi.require_version("Gtk", "3.0")
    gi.require_version("Gdk", "3.0")
    try:
        gi.require_version("WebKit2", "4.1")
        WEBKIT_API = "4.1"
    except ValueError:
        gi.require_version("WebKit2", "4.0")
        WEBKIT_API = "4.0"
    from gi.repository import Gdk, GLib, Gtk, WebKit2
except Exception as exc:  # pragma: no cover - runtime system dependency guard
    log_line(
        "Dépendances GTK/WebKit2 manquantes. "
        f"Installez python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1. Détail : {exc}"
    )
    sys.exit(1)

ALLOWED_HELPER_ACTIONS = frozenset({
    "mio-sync",
    "diag-hal",
    "diag-signer",
    "diag-art",
    "apply-build-prop",
    "restore-build-prop",
    "patch-init",
    "apply-hal-patches",
    "atomic-sign",
    "patch-vbmeta",
    "art-regenerator",
})
ENGINE_PATH = "/opt/myporter/engine/myporter_engine.py"
HELPER_PATH = "/usr/lib/myporter/myporter-helper"
PREFERRED_LOCAL_PORT = 49173

UI_DIR = Path(
    os.environ.get("MYPORTER_UI_DIR")
    or (Path(__file__).resolve().parent.parent / "ui")
).resolve()

MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
}

BRIDGE_SCRIPT = r"""
(function() {
  if (window.myporterDesktop) return;
  let seq = 0;
  const pending = new Map();

  function showFatalOverlay(title, detail) {
    try {
      const render = function() {
        if (!document.body || document.getElementById('__myporter_err')) return;
        const box = document.createElement('div');
        box.id = '__myporter_err';
        box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#F4F5F7;color:#111827;font-family:system-ui,sans-serif;padding:32px;overflow:auto;';
        box.innerHTML = '<div style="max-width:680px;margin:0 auto;background:#fff;border:1px solid #E5E7EB;border-radius:10px;padding:24px;">'
          + '<h2 style="margin:0 0 8px;font-size:18px;color:#991B1B;">' + title + '</h2>'
          + '<pre style="margin:0;white-space:pre-wrap;font-size:12px;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:6px;padding:12px;"></pre>'
          + '</div>';
        box.querySelector('pre').textContent = String(detail || 'Erreur inconnue');
        document.body.appendChild(box);
      };
      if (document.body) render();
      else window.addEventListener('DOMContentLoaded', render, { once: true });
    } catch (_e) {}
  }

  function sendRaw(payload) {
    try {
      window.webkit.messageHandlers.myporterBridge.postMessage(JSON.stringify(payload));
    } catch (_e) {}
  }

  window.addEventListener('error', function(ev) {
    const msg = (ev && ev.message ? ev.message : 'Erreur JavaScript') +
      (ev && ev.filename ? ' @ ' + ev.filename + ':' + ev.lineno : '');
    sendRaw({ id: 0, method: 'logError', payload: { message: msg } });
    const root = document.getElementById('root');
    if (!root || root.childElementCount === 0) {
      showFatalOverlay('Erreur lors du chargement de MyPorter', msg);
    }
  });

  window.addEventListener('unhandledrejection', function(ev) {
    const reason = ev && ev.reason ? (ev.reason.stack || ev.reason.message || String(ev.reason)) : 'Promise rejetée';
    sendRaw({ id: 0, method: 'logError', payload: { message: 'unhandledrejection: ' + reason } });
  });

  window.__myporterResolve = function(id, ok, value) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (ok) entry.resolve(value);
    else entry.reject(new Error(typeof value === 'string' ? value : String(value)));
  };

  function call(method, payload) {
    return new Promise(function(resolve, reject) {
      const id = ++seq;
      pending.set(id, { resolve: resolve, reject: reject });
      try {
        window.webkit.messageHandlers.myporterBridge.postMessage(
          JSON.stringify({ id: id, method: method, payload: payload || {} })
        );
      } catch (err) {
        pending.delete(id);
        reject(err);
      }
    });
  }

  window.myporterDesktop = {
    isDesktop: true,
    platform: 'linux',
    pickDirectory: function(title) {
      return call('pickDirectory', { title: typeof title === 'string' ? title : '' });
    },
    runPrivileged: function(action, projectPath, extraArgs) {
      return call('runPrivileged', {
        action: action,
        projectPath: projectPath,
        extraArgs: Array.isArray(extraArgs) ? extraArgs : [],
      });
    },
    runEngine: function(action, projectPath, extraArgs) {
      return call('runEngine', {
        action: action,
        projectPath: projectPath,
        extraArgs: Array.isArray(extraArgs) ? extraArgs : [],
      });
    },
    applyBuildProp: function(projectPath, payload, mode, outDir) {
      return call('applyBuildProp', {
        projectPath: projectPath,
        payload: payload || {},
        mode: mode === 'target' ? 'target' : 'out',
        outDir: typeof outDir === 'string' ? outDir : '',
      });
    },
    applyHalPatches: function(projectPath, basePath, issues, mode, outDir) {
      return call('applyHalPatches', {
        projectPath: projectPath,
        basePath: basePath,
        issues: Array.isArray(issues) ? issues : [],
        mode: mode === 'target' ? 'target' : 'out',
        outDir: typeof outDir === 'string' ? outDir : '',
      });
    },
    runAtomicSign: function(projectPath, basePath, payload, mode, outDir) {
      return call('runAtomicSign', {
        projectPath: projectPath,
        basePath: typeof basePath === 'string' ? basePath : '',
        payload: payload || {},
        mode: mode === 'target' ? 'target' : 'out',
        outDir: typeof outDir === 'string' ? outDir : '',
      });
    },
    fetchDeviceTree: function(repoUrl) {
      return call('fetchDeviceTree', { repoUrl: typeof repoUrl === 'string' ? repoUrl : '' });
    },
    restoreBuildPropBackup: function(projectPath, backupDir) {
      return call('restoreBuildPropBackup', {
        projectPath: typeof projectPath === 'string' ? projectPath : '',
        backupDir: typeof backupDir === 'string' ? backupDir : '',
      });
    },
    openPath: function(targetPath) {
      return call('openPath', { path: typeof targetPath === 'string' ? targetPath : '' });
    },
  };
})();
"""


def guess_mime(file_path: Path) -> str:
    ext = file_path.suffix.lower()
    if ext in MIME_OVERRIDES:
        return MIME_OVERRIDES[ext]
    guessed, _ = mimetypes.guess_type(str(file_path))
    return guessed or "application/octet-stream"


def resolve_ui_file(ui_root: Path, raw_path: str) -> Path | None:
    parsed_path = unquote(urlsplit(raw_path or "/").path)
    rel = parsed_path.lstrip("/")
    if not rel:
        rel = "index.html"
    candidate = (ui_root / rel).resolve()
    try:
        candidate.relative_to(ui_root)
    except ValueError:
        return None
    if candidate.is_file():
        return candidate
    if "." not in Path(rel).name:
        fallback = (ui_root / "index.html").resolve()
        if fallback.is_file():
            return fallback
    return None


class LocalUIHandler(http.server.BaseHTTPRequestHandler):
    ui_root: Path = UI_DIR

    def log_message(self, _format: str, *args: object) -> None:
        # Keep stdout quiet during normal operation
        return

    def _serve(self, send_body: bool) -> None:
        target = resolve_ui_file(self.ui_root, self.path)
        if target is None:
            log_line(f"HTTP 404: {self.path}")
            self.send_response(404)
            self.end_headers()
            return
        try:
            data = target.read_bytes()
        except OSError as exc:
            log_line(f"HTTP 500 ({target}): {exc}")
            self.send_response(500)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", guess_mime(target))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if send_body:
            self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802
        self._serve(True)

    def do_HEAD(self) -> None:  # noqa: N802
        self._serve(False)


def start_local_server(ui_root: Path) -> tuple[http.server.ThreadingHTTPServer, str]:
    handler_cls = type("MyPorterUIHandler", (LocalUIHandler,), {"ui_root": ui_root})
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", PREFERRED_LOCAL_PORT), handler_cls)
    except OSError:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    server.daemon_threads = True
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    origin = f"http://127.0.0.1:{port}"
    return server, origin


class MyPorterWindow(Gtk.Window):
    def __init__(self, app_origin: str, server: http.server.ThreadingHTTPServer) -> None:
        super().__init__(title="MyPorter — Portage de custom ROM")
        self._app_origin = app_origin
        self._server = server

        self.set_default_size(1440, 900)
        self.set_size_request(1024, 680)
        self.set_position(Gtk.WindowPosition.CENTER)

        # Match app canvas color during initial frame without deprecated GTK API
        bg = Gdk.RGBA()
        try:
            css = Gtk.CssProvider()
            css.load_from_data(b"window { background-color: #F4F5F7; }")
            self.get_style_context().add_provider(
                css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
            )
        except Exception:
            pass

        icon_path = Path("/usr/share/icons/hicolor/scalable/apps/myporter.svg")
        if icon_path.is_file():
            try:
                self.set_icon_from_file(str(icon_path))
            except GLib.Error:
                pass

        ucm = WebKit2.UserContentManager()
        ucm.add_script(
            WebKit2.UserScript.new(
                BRIDGE_SCRIPT,
                WebKit2.UserContentInjectedFrames.TOP_FRAME,
                WebKit2.UserScriptInjectionTime.START,
                None,
                None,
            )
        )
        ucm.register_script_message_handler("myporterBridge")
        ucm.connect("script-message-received::myporterBridge", self._on_bridge_message)

        self.webview = WebKit2.WebView.new_with_user_content_manager(ucm)
        if hasattr(self.webview, "set_background_color") and bg.parse("#F4F5F7"):
            self.webview.set_background_color(bg)

        settings = self.webview.get_settings()
        settings.set_enable_javascript(True)
        settings.set_enable_html5_local_storage(True)
        settings.set_enable_webgl(False)
        if hasattr(settings, "set_enable_write_console_messages_to_stdout"):
            settings.set_enable_write_console_messages_to_stdout(True)
        settings.set_enable_developer_extras(bool(os.environ.get("MYPORTER_DEBUG")))

        self.webview.connect("decide-policy", self._on_decide_policy)
        self.webview.connect("load-failed", self._on_load_failed)
        if WebKit2.WebView.__gtype__.name and hasattr(self.webview, "connect"):
            try:
                self.webview.connect("web-process-terminated", self._on_web_process_terminated)
            except TypeError:
                pass

        self.add(self.webview)
        self.connect("destroy", self._on_destroy)

        entry_url = f"{self._app_origin}/index.html"
        log_line(
            f"Démarrage WebKit2 {WEBKIT_API} | UI={UI_DIR} | URL={entry_url} | "
            f"DMABUF_DISABLED={os.environ.get('WEBKIT_DISABLE_DMABUF_RENDERER', '0')}"
        )
        self.webview.load_uri(entry_url)

    def _on_destroy(self, _widget: Gtk.Widget) -> None:
        try:
            self._server.shutdown()
            self._server.server_close()
        except Exception:
            pass
        Gtk.main_quit()

    def _resolve_js(self, call_id: int, ok: bool, value: object) -> bool:
        encoded = json.dumps(value, ensure_ascii=False)
        flag = "true" if ok else "false"
        js = f"window.__myporterResolve && window.__myporterResolve({int(call_id)}, {flag}, {encoded});"
        if hasattr(self.webview, "evaluate_javascript"):
            self.webview.evaluate_javascript(js, -1, None, None, None, None, None)
        else:
            self.webview.run_javascript(js, None, None, None)
        return False

    def _on_decide_policy(
        self,
        _webview: WebKit2.WebView,
        decision: WebKit2.PolicyDecision,
        decision_type: WebKit2.PolicyDecisionType,
    ) -> bool:
        if decision_type in (
            WebKit2.PolicyDecisionType.NAVIGATION_ACTION,
            WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION,
        ):
            action = decision.get_navigation_action()
            uri = action.get_request().get_uri() or ""
            if uri and not uri.startswith(self._app_origin) and not uri.startswith("about:"):
                decision.ignore()
                return True
        return False

    def _on_load_failed(
        self,
        _webview: WebKit2.WebView,
        _load_event: WebKit2.LoadEvent,
        failing_uri: str,
        error: GLib.Error,
    ) -> bool:
        log_line(f"Échec chargement {failing_uri}: {error.message}")
        return False

    def _on_web_process_terminated(
        self, _webview: WebKit2.WebView, reason: object
    ) -> None:
        log_line(f"Processus de rendu WebKit arrêté : {reason}")

    def _on_bridge_message(
        self, _ucm: WebKit2.UserContentManager, js_result: object
    ) -> None:
        raw = None
        if hasattr(js_result, "get_js_value"):
            raw = js_result.get_js_value().to_string()
        elif hasattr(js_result, "to_string"):
            raw = js_result.to_string()
        if not raw:
            return
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError:
            return
        call_id = int(msg.get("id", 0))
        method = msg.get("method", "")
        payload = msg.get("payload") or {}

        if method == "logError":
            log_line(f"JS: {payload.get('message', '')}")
            return
        if method == "pickDirectory":
            self._handle_pick_directory(call_id, payload)
        elif method == "runPrivileged":
            self._handle_run_engine(call_id, payload, force_pkexec=True)
        elif method == "runEngine":
            self._handle_run_engine(call_id, payload, force_pkexec=False)
        elif method == "applyBuildProp":
            self._handle_apply_build_prop(call_id, payload)
        elif method == "applyHalPatches":
            self._handle_apply_hal_patches(call_id, payload)
        elif method == "runAtomicSign":
            self._handle_atomic_sign(call_id, payload)
        elif method == "fetchDeviceTree":
            self._handle_fetch_device_tree(call_id, payload)
        elif method == "restoreBuildPropBackup":
            self._handle_restore_build_prop(call_id, payload)
        elif method == "openPath":
            self._handle_open_path(call_id, payload)
        else:
            self._resolve_js(call_id, False, f"Méthode inconnue : {method}")

    def _handle_open_path(self, call_id: int, payload: dict) -> None:
        target = payload.get("path")
        if not isinstance(target, str) or not os.path.isabs(target) or not os.path.exists(target):
            self._resolve_js(call_id, False, "Dossier introuvable.")
            return
        try:
            subprocess.Popen(
                ["xdg-open", target],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
            self._resolve_js(call_id, True, True)
        except Exception as exc:
            self._resolve_js(call_id, False, str(exc))

    def _handle_pick_directory(self, call_id: int, payload: dict) -> None:
        title = payload.get("title") or "Sélectionner un projet MIO Kitchen"
        dialog = Gtk.FileChooserDialog(
            title=str(title),
            parent=self,
            action=Gtk.FileChooserAction.SELECT_FOLDER,
        )
        dialog.add_buttons(
            "Annuler",
            Gtk.ResponseType.CANCEL,
            "Sélectionner",
            Gtk.ResponseType.OK,
        )
        selected = None
        if dialog.run() == Gtk.ResponseType.OK:
            selected = dialog.get_filename()
        dialog.destroy()
        self._resolve_js(call_id, True, selected)

    def _run_payload_action(
        self,
        call_id: int,
        action: str,
        project_path: str,
        json_body: dict,
        mode: str = "out",
        out_dir: str = "",
        base_path: str = "",
        timeout: int = 1800,
    ) -> None:
        def worker() -> None:
            tmp_path = None
            try:
                with tempfile.NamedTemporaryFile(
                    mode="w", suffix=".json", encoding="utf-8", delete=False
                ) as tf:
                    json.dump(json_body, tf, ensure_ascii=False)
                    tmp_path = tf.name
                os.chmod(tmp_path, 0o600)
                extra = ["--payload", tmp_path, "--mode", mode]
                if base_path and os.path.isabs(base_path):
                    extra.extend(["--base", base_path])
                if out_dir and os.path.isabs(out_dir):
                    extra.extend(["--out-dir", out_dir])

                direct_cmd = [sys.executable, ENGINE_PATH, action, "--project", project_path, *extra]
                proc = subprocess.run(direct_cmd, capture_output=True, text=True, timeout=timeout, check=False)
                if proc.returncode != 0 and (
                    "PermissionError" in (proc.stderr or "") or "Permission denied" in (proc.stderr or "")
                ):
                    os.chmod(tmp_path, 0o644)
                    pk_cmd = ["pkexec", HELPER_PATH, action, "--project", project_path, *extra]
                    proc = subprocess.run(pk_cmd, capture_output=True, text=True, timeout=timeout, check=False)

                if proc.returncode != 0:
                    err_msg = (proc.stderr or "").strip() or f"Code de sortie {proc.returncode}"
                    GLib.idle_add(self._resolve_js, call_id, False, err_msg)
                else:
                    GLib.idle_add(
                        self._resolve_js,
                        call_id,
                        True,
                        {"stdout": proc.stdout, "stderr": proc.stderr},
                    )
            except Exception as exc:
                GLib.idle_add(self._resolve_js, call_id, False, str(exc))
            finally:
                if tmp_path:
                    try:
                        os.unlink(tmp_path)
                    except OSError:
                        pass

        threading.Thread(target=worker, daemon=True).start()

    def _handle_apply_build_prop(self, call_id: int, payload: dict) -> None:
        project_path = payload.get("projectPath")
        if not isinstance(project_path, str) or not os.path.isabs(project_path):
            self._resolve_js(call_id, False, "Chemin absolu du projet cible requis.")
            return
        body = payload.get("payload")
        if not isinstance(body, dict):
            body = {"files": payload.get("files") or {}, "report": payload.get("report") or ""}
        mode = "target" if payload.get("mode") == "target" else "out"
        out_dir = payload.get("outDir") or ""
        self._run_payload_action(
            call_id, "apply-build-prop", project_path, body, mode=mode, out_dir=out_dir, timeout=180
        )

    def _handle_apply_hal_patches(self, call_id: int, payload: dict) -> None:
        project_path = payload.get("projectPath")
        base_path = payload.get("basePath")
        if not isinstance(project_path, str) or not os.path.isabs(project_path):
            self._resolve_js(call_id, False, "Chemin absolu du projet cible requis.")
            return
        if not isinstance(base_path, str) or not os.path.isabs(base_path):
            self._resolve_js(call_id, False, "Chemin absolu du projet de base requis.")
            return
        mode = "target" if payload.get("mode") == "target" else "out"
        out_dir = payload.get("outDir") or ""
        self._run_payload_action(
            call_id,
            "apply-hal-patches",
            project_path,
            {"issues": payload.get("issues") or []},
            mode=mode,
            out_dir=out_dir,
            base_path=base_path,
            timeout=600,
        )

    def _handle_atomic_sign(self, call_id: int, payload: dict) -> None:
        project_path = payload.get("projectPath")
        if not isinstance(project_path, str) or not os.path.isabs(project_path):
            self._resolve_js(call_id, False, "Chemin absolu du projet cible requis.")
            return
        mode = "target" if payload.get("mode") == "target" else "out"
        out_dir = payload.get("outDir") or ""
        base_path = payload.get("basePath") or ""
        body = payload.get("payload") if isinstance(payload.get("payload"), dict) else {}
        self._run_payload_action(
            call_id,
            "atomic-sign",
            project_path,
            body,
            mode=mode,
            out_dir=out_dir,
            base_path=base_path,
            timeout=1800,
        )

    def _handle_fetch_device_tree(self, call_id: int, payload: dict) -> None:
        repo_url = payload.get("repoUrl")
        if not isinstance(repo_url, str) or not repo_url.startswith("https://github.com/"):
            self._resolve_js(call_id, False, "URL GitHub invalide.")
            return

        def worker() -> None:
            try:
                cmd = [sys.executable, ENGINE_PATH, "fetch-device-tree", "--url", repo_url]
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
                if proc.returncode != 0:
                    err_msg = (proc.stderr or "").strip() or f"Code {proc.returncode}"
                    GLib.idle_add(self._resolve_js, call_id, False, err_msg)
                else:
                    GLib.idle_add(
                        self._resolve_js,
                        call_id,
                        True,
                        {"stdout": proc.stdout, "stderr": proc.stderr},
                    )
            except Exception as exc:
                GLib.idle_add(self._resolve_js, call_id, False, str(exc))

        threading.Thread(target=worker, daemon=True).start()

    def _handle_restore_build_prop(self, call_id: int, payload: dict) -> None:
        project_path = payload.get("projectPath")
        backup_dir = payload.get("backupDir")
        if not isinstance(project_path, str) or not os.path.isabs(project_path):
            self._resolve_js(call_id, False, "Chemin absolu du projet requis.")
            return
        if not isinstance(backup_dir, str) or not os.path.isabs(backup_dir):
            self._resolve_js(call_id, False, "Chemin absolu de la sauvegarde requis.")
            return
        self._handle_run_engine(
            call_id,
            {
                "action": "restore-build-prop",
                "projectPath": project_path,
                "extraArgs": ["--backup-dir", backup_dir],
            },
            force_pkexec=False,
        )

    def _handle_run_engine(self, call_id: int, payload: dict, force_pkexec: bool = False) -> None:
        action = payload.get("action")
        project_path = payload.get("projectPath")
        extra_args = payload.get("extraArgs")

        if action not in ALLOWED_HELPER_ACTIONS:
            self._resolve_js(call_id, False, f"Action refusée : {action}")
            return
        if not isinstance(project_path, str) or not os.path.isabs(project_path):
            self._resolve_js(
                call_id, False, "Chemin absolu du projet MIO Kitchen requis."
            )
            return

        safe_args = [a for a in (extra_args or []) if isinstance(a, str)]
        direct_cmd = [sys.executable, ENGINE_PATH, action, "--project", project_path, *safe_args]
        pk_cmd = ["pkexec", HELPER_PATH, action, "--project", project_path, *safe_args]

        def worker() -> None:
            try:
                if not force_pkexec and os.path.isfile(ENGINE_PATH):
                    proc = subprocess.run(
                        direct_cmd,
                        capture_output=True,
                        text=True,
                        timeout=1800,
                        check=False,
                    )
                    if proc.returncode == 0:
                        GLib.idle_add(
                            self._resolve_js,
                            call_id,
                            True,
                            {"stdout": proc.stdout, "stderr": proc.stderr},
                        )
                        return
                    stderr_low = (proc.stderr or "").lower()
                    if "permissionerror" not in stderr_low and "permission denied" not in stderr_low:
                        err_msg = (proc.stderr or "").strip() or f"Code de sortie {proc.returncode}"
                        GLib.idle_add(self._resolve_js, call_id, False, err_msg)
                        return

                proc = subprocess.run(
                    pk_cmd,
                    capture_output=True,
                    text=True,
                    timeout=1800,
                    check=False,
                )
            except Exception as exc:
                GLib.idle_add(self._resolve_js, call_id, False, str(exc))
                return
            if proc.returncode != 0:
                err_msg = (proc.stderr or "").strip() or f"Code de sortie {proc.returncode}"
                GLib.idle_add(self._resolve_js, call_id, False, err_msg)
            else:
                GLib.idle_add(
                    self._resolve_js,
                    call_id,
                    True,
                    {"stdout": proc.stdout, "stderr": proc.stderr},
                )

        threading.Thread(target=worker, daemon=True).start()


def main() -> int:
    if not (UI_DIR / "index.html").is_file():
        log_line(f"Interface introuvable dans : {UI_DIR}")
        return 1
    server, origin = start_local_server(UI_DIR)
    win = MyPorterWindow(origin, server)
    win.show_all()
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
