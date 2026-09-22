#!/usr/bin/env bash
# Install (or reinstall) the Session Todos shell extension for this user.
#
#   ./install.sh            install, compile schemas, enable
#   ./install.sh --uninstall

set -euo pipefail

UUID="session-todo@local"
SRC="$(cd "$(dirname "$0")" && pwd)/$UUID"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

red() { printf '\033[31m%s\033[0m\n' "$*"; }
dim() { printf '\033[2m%s\033[0m\n' "$*"; }

if [[ "${1:-}" == "--uninstall" ]]; then
    gnome-extensions disable "$UUID" 2>/dev/null || true
    rm -rf "$DEST"
    echo "Removed $DEST"
    dim "Your sessions are still in ${XDG_DATA_HOME:-$HOME/.local/share}/session-todo/sessions.json"
    exit 0
fi

command -v glib-compile-schemas >/dev/null || {
    red "glib-compile-schemas is missing (install glib2-devel / libglib2.0-dev)"
    exit 1
}

echo "Installing $UUID"
# Staged, then moved into place in one step: the shell watches the extensions
# directory and will try to load whatever appears in it, so a half-copied
# directory gets read — and cached — as a broken extension.
STAGE="$(dirname "$DEST")/.$UUID.staging.$$"
rm -rf "$DEST" "$STAGE"
mkdir -p "$STAGE"
cp -r "$SRC/." "$STAGE/"
glib-compile-schemas "$STAGE/schemas"
echo "  schemas compiled"
mv "$STAGE" "$DEST"

# A shell that is already running has the old copy loaded; the toggle makes it
# pick the new one up. On Wayland a full reload still needs a re-login.
if gnome-extensions list --enabled 2>/dev/null | grep -qx "$UUID"; then
    gnome-extensions disable "$UUID" || true
    sleep 1
fi
gnome-extensions enable "$UUID" 2>/dev/null && echo "  enabled" || {
    red "  could not enable — run: gnome-extensions enable $UUID"
}

echo
echo "Done. Click the check-square icon in the top bar, or press Super+Alt+T."
dim "Settings:  gnome-extensions prefs $UUID"
dim "Data:      ${XDG_DATA_HOME:-$HOME/.local/share}/session-todo/sessions.json"
if [[ "${XDG_SESSION_TYPE:-}" == "wayland" ]]; then
    dim "Wayland: if the panel icon does not appear, log out and back in."
else
    dim "X11: Alt+F2, r, Enter restarts the shell if the icon does not appear."
fi
