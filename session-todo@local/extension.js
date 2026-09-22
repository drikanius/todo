// Session Todos — a panel indicator holding one todo list per session.
//
// Settings live in dconf; the lists live in a JSON file (see lib/store.js).
// The popup's look is generated at enable() time from a Nocturne palette and
// loaded as a stylesheet, because St's CSS has no custom properties and the
// theme has to be switchable without a second copy of every rule.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {initIcons} from './lib/icons.js';
import {paletteFor} from './lib/palette.js';
import {cssFor} from './lib/css.js';
import {Store} from './lib/store.js';
import {TodoIndicator} from './lib/indicator.js';

const INTERFACE_SCHEMA = 'org.gnome.desktop.interface';

export default class SessionTodoExtension extends Extension {
    enable() {
        initIcons(this.dir);

        this._settings = this.getSettings();
        this._interface = new Gio.Settings({schema_id: INTERFACE_SCHEMA});
        this._store = new Store();

        this._sheetIndex = 0;
        this._sheet = null;
        this._applyTheme();

        this._themeIds = [
            this._settings.connect('changed::theme', () => this._applyTheme()),
            this._settings.connect('changed::compact-rows', () => this._applyTheme()),
        ];
        this._interfaceId = this._interface.connect('changed::color-scheme', () => {
            if (this._settings.get_string('theme') === 'system')
                this._applyTheme();
        });

        this._indicator = new TodoIndicator(this._store, this._settings);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');

        Main.wm.addKeybinding(
            'toggle-panel',
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this._indicator.menu.toggle());
    }

    disable() {
        Main.wm.removeKeybinding('toggle-panel');

        this._indicator?.destroy();
        this._indicator = null;

        this._themeIds?.forEach(id => this._settings.disconnect(id));
        this._themeIds = null;
        if (this._interfaceId)
            this._interface.disconnect(this._interfaceId);
        this._interfaceId = 0;
        this._interface = null;

        this._unloadSheet();

        this._store?.destroy();
        this._store = null;
        this._settings = null;
    }

    // ── theme ────────────────────────────────────────────────────────────

    _resolveTheme() {
        const choice = this._settings.get_string('theme');
        if (choice !== 'system')
            return choice;
        return this._interface.get_string('color-scheme') === 'prefer-light'
            ? 'light' : 'dark';
    }

    _applyTheme() {
        const palette = paletteFor(this._resolveTheme());
        const css = cssFor(palette, {compact: this._settings.get_boolean('compact-rows')});

        const dir = Gio.File.new_for_path(
            GLib.build_filenamev([GLib.get_user_cache_dir(), 'session-todo']));
        try {
            if (!dir.query_exists(null))
                dir.make_directory_with_parents(null);
        } catch (e) {
            logError(e, 'session-todo: could not create the stylesheet cache');
            return;
        }

        // St caches a parsed stylesheet against its file, so each rebuild goes
        // to a fresh name — otherwise switching theme twice would re-show the
        // first one.
        const next = dir.get_child(`theme-${this._sheetIndex++ % 4}.css`);
        try {
            next.replace_contents(new TextEncoder().encode(css), null, false,
                Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) {
            logError(e, 'session-todo: could not write the stylesheet');
            return;
        }

        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        this._unloadSheet();
        theme.load_stylesheet(next);
        this._sheet = next;
    }

    _unloadSheet() {
        if (!this._sheet)
            return;
        try {
            St.ThemeContext.get_for_stage(global.stage).get_theme()
                .unload_stylesheet(this._sheet);
        } catch (e) {
            logError(e, 'session-todo: could not unload the stylesheet');
        }
        this._sheet = null;
    }
}
