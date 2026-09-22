// The out-of-shell preferences window.
//
// Everything here is also reachable from the gear in the popup — except the
// shortcut, which needs a real key grab, so this is where it is editable.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class SessionTodoPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'Session Todos',
            icon_name: 'checkbox-checked-symbolic',
        });
        window.add(page);

        const appearance = new Adw.PreferencesGroup({title: 'Appearance'});
        page.add(appearance);

        const theme = new Adw.ComboRow({
            title: 'Theme',
            subtitle: 'Dark, light, or follow the desktop',
            model: Gtk.StringList.new(['Dark', 'Light', 'System']),
        });
        const keys = ['dark', 'light', 'system'];
        theme.selected = Math.max(0, keys.indexOf(settings.get_string('theme')));
        theme.connect('notify::selected',
            () => settings.set_string('theme', keys[theme.selected]));
        appearance.add(theme);

        appearance.add(switchRow(settings, 'compact-rows', 'Compact rows',
            'Fits about 12 todos before scrolling'));

        const behaviour = new Adw.PreferencesGroup({title: 'Behaviour'});
        page.add(behaviour);

        behaviour.add(switchRow(settings, 'expand-done', 'Expand Done on open',
            'Otherwise the Done section starts collapsed'));
        behaviour.add(switchRow(settings, 'show-count', 'Show open count in the top bar',
            'The badge next to the panel icon'));
        behaviour.add(new ShortcutRow(settings, 'toggle-panel'));

        const data = new Adw.PreferencesGroup({
            title: 'Storage',
            description: 'Sessions and todos are kept in ~/.local/share/session-todo/sessions.json. ' +
                'The settings above are in dconf.',
        });
        page.add(data);
    }
}

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

/** An ActionRow that shows the accelerator and captures a new one when clicked. */
const ShortcutRow = GObject.registerClass(
class ShortcutRow extends Adw.ActionRow {
    _init(settings, key) {
        super._init({
            title: 'Panel shortcut',
            subtitle: 'Opens and closes the todo panel',
            activatable: true,
        });
        this._settings = settings;
        this._key = key;

        this._display = new Gtk.ShortcutLabel({
            accelerator: settings.get_strv(key)[0] ?? '',
            disabled_text: 'Disabled',
            valign: Gtk.Align.CENTER,
        });
        this.add_suffix(this._display);

        const clear = new Gtk.Button({
            icon_name: 'edit-clear-symbolic',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
            tooltip_text: 'Clear',
        });
        clear.connect('clicked', () => this._set(''));
        this.add_suffix(clear);

        this.connect('activated', () => this._capture());
    }

    _set(accelerator) {
        this._settings.set_strv(this._key, accelerator ? [accelerator] : []);
        this._display.accelerator = accelerator;
    }

    _capture() {
        const dialog = new Adw.AlertDialog({
            heading: 'Press a shortcut',
            body: 'Or press Escape to keep the current one.',
        });
        dialog.add_response('cancel', 'Cancel');

        const controller = new Gtk.EventControllerKey();
        controller.connect('key-pressed', (_c, keyval, keycode, state) => {
            const mask = state & Gtk.accelerator_get_default_mod_mask() &
                ~Gdk.ModifierType.LOCK_MASK;

            if (keyval === Gdk.KEY_Escape && !mask) {
                dialog.close();
                return Gdk.EVENT_STOP;
            }
            if (!mask || !isBindable(keyval))
                return Gdk.EVENT_STOP;

            this._set(Gtk.accelerator_name_with_keycode(null, keyval, keycode, mask));
            dialog.close();
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(controller);
        dialog.present(this.get_root());
    }
});

/** Modifier-only presses are not a shortcut yet. */
function isBindable(keyval) {
    return ![
        Gdk.KEY_Alt_L, Gdk.KEY_Alt_R, Gdk.KEY_Control_L, Gdk.KEY_Control_R,
        Gdk.KEY_Shift_L, Gdk.KEY_Shift_R, Gdk.KEY_Super_L, Gdk.KEY_Super_R,
        Gdk.KEY_Meta_L, Gdk.KEY_Meta_R, Gdk.KEY_ISO_Level3_Shift,
    ].includes(keyval);
}
