// Phosphor glyphs, the set the design draws with.
//
// The files are the upstream regular-weight SVGs (MIT, see icons/LICENSE),
// renamed with the `-symbolic` suffix so St recolours them from the CSS `color`
// of the St.Icon instead of painting them black.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

let ICON_DIR = null;

export function initIcons(extensionDir) {
    ICON_DIR = extensionDir.get_child('icons');
}

export function gicon(name) {
    return Gio.FileIcon.new(ICON_DIR.get_child(`ph-${name}-symbolic.svg`));
}

export function icon(name, styleClass = '') {
    return new St.Icon({
        gicon: gicon(name),
        style_class: styleClass,
        y_align: Clutter.ActorAlign.CENTER,
    });
}
