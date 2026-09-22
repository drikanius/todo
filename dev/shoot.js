// Screenshot the preview shell.
//
// The shell only answers Screenshot calls from a short list of well-known bus
// names (see DBusSenderChecker in the shell's ui/screenshot.js), so own one of
// them and call from that same connection.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

const ALLOWED_NAME = 'org.gnome.SettingsDaemon.MediaKeys';

const out = system.programArgs[0];
const bus = Gio.DBus.session;
const loop = new GLib.MainLoop(null, false);
let status = 0;

Gio.bus_own_name_on_connection(bus, ALLOWED_NAME, Gio.BusNameOwnerFlags.NONE,
    () => {
        // Give the shell's sender watcher a moment to see the new owner.
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            bus.call('org.gnome.Shell', '/org/gnome/Shell/Screenshot',
                'org.gnome.Shell.Screenshot', 'Screenshot',
                new GLib.Variant('(bbs)', [false, false, out]),
                null, Gio.DBusCallFlags.NONE, -1, null,
                (source, result) => {
                    try {
                        bus.call_finish(result);
                        print(out);
                    } catch (e) {
                        printerr(`screenshot failed: ${e.message}`);
                        status = 1;
                    }
                    loop.quit();
                });
            return GLib.SOURCE_REMOVE;
        });
    },
    () => {
        printerr(`could not own ${ALLOWED_NAME}`);
        status = 1;
        loop.quit();
    });

loop.run();
system.exit(status);
