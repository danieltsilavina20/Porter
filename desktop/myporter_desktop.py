#!/usr/bin/env python3
"""
MyPorter — Lanceur desktop natif Ubuntu (GTK3 + WebKit2GTK)
100 % hors-ligne, démarrage instantané, zéro sandbox Chromium / AppArmor.
Expose window.myporterDesktop vers l'interface React compilée dans /opt/myporter/ui.
"""

from __future__ import annotations

import json
import mimetypes
import os
import subprocess
import sys
import threading
from pathlib import Path

try:
    import gi

    gi.require_version("Gtk", "3.0")
    try:
        gi.require_version("WebKit2", "4.1")
    except ValueError:
        gi.require_version("WebKit2", "4.0")
    from gi.repository import Gio, GLib, Gtk, WebKit2
except Exception as exc:  # pragma: no cover - runtime system dependency guard
    sys.stderr.write(
        "[MyPorter] Dépendances GTK/WebKit2 manquantes.\n"
        "Installez : sudo apt install python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1\n"
        f"Détail : {exc}\n"
    )
    sys.exit(1)

APP_SCHEME = "myporter"
APP_HOST = "app"
APP_ORIGIN = f"{APP_SCHEME}://{APP_HOST}"
ALLOWED_HELPER_ACTIONS = frozenset({"mio-sync", "patch-vbmeta", "art-regenerator"})
HELPER_PATH = "/usr/lib/myporter/myporter-helper"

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
  };
})();
"""


def guess_mime(file_path: Path) -> str:
    ext = file_path.suffix.lower()
    if ext in MIME_OVERRIDES:
        return MIME_OVERRIDES[ext]
    guessed, _ = mimetypes.guess_type(str(file_path))
    return guessed or "application/octet-stream"


def resolve_ui_file(raw_path: str) -> Path | None:
    rel = (raw_path or "/").split("?", 1)[0].split("#", 1)[0].lstrip("/")
    if not rel:
        rel = "index.html"
    candidate = (UI_DIR / rel).resolve()
    try:
        candidate.relative_to(UI_DIR)
    except ValueError:
        return None
    if candidate.is_file():
        return candidate
    if "." not in Path(rel).name:
        fallback = (UI_DIR / "index.html").resolve()
        if fallback.is_file():
            return fallback
    return None


def make_not_found_error(message: str) -> GLib.Error:
    return GLib.Error.new_literal(
        Gio.io_error_quark(), message, Gio.IOErrorEnum.NOT_FOUND
    )


def on_uri_scheme_request(request: WebKit2.URISchemeRequest) -> None:
    target = resolve_ui_file(request.get_path())
    if target is None:
        request.finish_error(make_not_found_error(f"Ressource introuvable : {request.get_path()}"))
        return
    try:
        data = target.read_bytes()
    except OSError as exc:
        request.finish_error(make_not_found_error(str(exc)))
        return
    stream = Gio.MemoryInputStream.new_from_bytes(GLib.Bytes.new(data))
    request.finish(stream, len(data), guess_mime(target))


class MyPorterWindow(Gtk.Window):
    def __init__(self) -> None:
        super().__init__(title="MyPorter — Portage de custom ROM")
        self.set_default_size(1440, 900)
        self.set_size_request(1024, 680)
        self.set_position(Gtk.WindowPosition.CENTER)

        icon_path = Path("/usr/share/icons/hicolor/scalable/apps/myporter.svg")
        if icon_path.is_file():
            try:
                self.set_icon_from_file(str(icon_path))
            except GLib.Error:
                pass

        context = WebKit2.WebContext.get_default()
        security = context.get_security_manager()
        context.register_uri_scheme(APP_SCHEME, on_uri_scheme_request)
        security.register_uri_scheme_as_local(APP_SCHEME)
        security.register_uri_scheme_as_secure(APP_SCHEME)
        if hasattr(security, "register_uri_scheme_as_cors_enabled"):
            security.register_uri_scheme_as_cors_enabled(APP_SCHEME)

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
        settings = self.webview.get_settings()
        settings.set_enable_javascript(True)
        settings.set_enable_html5_local_storage(True)
        settings.set_enable_webgl(False)
        settings.set_enable_developer_extras(bool(os.environ.get("MYPORTER_DEBUG")))

        self.webview.connect("decide-policy", self._on_decide_policy)
        self.webview.connect("load-failed", self._on_load_failed)

        self.add(self.webview)
        self.connect("destroy", Gtk.main_quit)

        self.webview.load_uri(f"{APP_ORIGIN}/index.html")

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
            if uri and not uri.startswith(f"{APP_SCHEME}://"):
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
        sys.stderr.write(f"[MyPorter] Échec chargement {failing_uri}: {error.message}\n")
        return False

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

        if method == "pickDirectory":
            self._handle_pick_directory(call_id, payload)
        elif method == "runPrivileged":
            self._handle_run_privileged(call_id, payload)
        else:
            self._resolve_js(call_id, False, f"Méthode inconnue : {method}")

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

    def _handle_run_privileged(self, call_id: int, payload: dict) -> None:
        action = payload.get("action")
        project_path = payload.get("projectPath")
        extra_args = payload.get("extraArgs")

        if action not in ALLOWED_HELPER_ACTIONS:
            self._resolve_js(call_id, False, f"Action privilégiée refusée : {action}")
            return
        if not isinstance(project_path, str) or not os.path.isabs(project_path):
            self._resolve_js(
                call_id, False, "Chemin absolu du projet MIO Kitchen requis."
            )
            return

        safe_args = [a for a in (extra_args or []) if isinstance(a, str)]
        cmd = ["pkexec", HELPER_PATH, action, "--project", project_path, *safe_args]

        def worker() -> None:
            try:
                proc = subprocess.run(
                    cmd,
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
        sys.stderr.write(f"[MyPorter] Interface introuvable dans : {UI_DIR}\n")
        return 1
    win = MyPorterWindow()
    win.show_all()
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
