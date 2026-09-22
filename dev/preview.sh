#!/usr/bin/env bash
# See the popup without logging out.
#
# Boots a second, headless gnome-shell on a private bus with this extension
# installed, opens the panel, and writes a screenshot. A new extension is only
# picked up at shell startup, and on Wayland the running shell cannot be
# restarted — so this is the fast way to look at a change.
#
#   dev/preview.sh out.png                       the popup as it is
#   dev/preview.sh out.png 'view._comboOpen = true; view.render();'
#
# The second argument is JavaScript evaluated inside the extension, with
# `view` (the popup), `store` (the data) and `Main` in scope.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:?usage: preview.sh out.png [js]}"
JS="${2:-}"
UUID="session-todo@local"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
STATE=/tmp/session-todo-preview

mkdir -p "$STATE"
"$ROOT/install.sh" >/dev/null

# The preview hook only exists in the installed copy, never in the source.
python3 - "$DEST/extension.js" <<'PY'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
hook = '''
        const preview = GLib.getenv('STODO_PREVIEW');
        if (preview) {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => {
                const view = this._indicator._view;
                const store = this._store;
                if (!this._indicator.menu.isOpen) {
                    Main.overview.hide();
                    this._indicator.menu.open();
                    try { eval(preview); } catch (e) { logError(e); }
                }
                return GLib.SOURCE_CONTINUE;
            });
        }
    }

    disable() {'''
s = p.read_text()
p.write_text(s.replace('    }\n\n    disable() {', hook, 1))
PY

# Every preview gets a fresh bus so a stale shell cannot answer instead.
dbus-daemon --session --print-address=3 --fork 3>"$STATE/bus"
export DBUS_SESSION_BUS_ADDRESS="$(cat "$STATE/bus")"

# The shell only enables what dconf lists, and dconf is shared with the real
# session — so this turns the extension on there too, which is what you want.
python3 - <<'PY'
import subprocess
out = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'],
                     capture_output=True, text=True).stdout.strip()
items = eval(out) if out.startswith('[') else []
if 'session-todo@local' not in items:
    items.append('session-todo@local')
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(items)])
PY

MUTTER_DEBUG_DUMMY_MODE_SPECS=1280x800 STODO_PREVIEW="${JS:- }" \
    gnome-shell --headless --virtual-monitor 1280x800 > "$STATE/shell.log" 2>&1 &
SHELL_PID=$!
trap 'kill $SHELL_PID 2>/dev/null || true' EXIT

until gnome-extensions info "$UUID" 2>/dev/null | grep -q 'State: ACTIVE'; do
    kill -0 $SHELL_PID 2>/dev/null || { echo "the test shell died — see $STATE/shell.log"; exit 1; }
    sleep 1
done
sleep 3

gjs -m "$ROOT/dev/shoot.js" "$(realpath -m "$OUT")"
grep -E 'JS ERROR|CRITICAL' "$STATE/shell.log" | grep -v 'downloading update' || true
