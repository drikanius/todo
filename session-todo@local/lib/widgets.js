// Small St pieces the popup is assembled from. Nothing here knows about todos.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {icon} from './icons.js';

export function hbox(styleClass = '', props = {}) {
    return new St.BoxLayout({
        orientation: Clutter.Orientation.HORIZONTAL,
        style_class: styleClass,
        y_align: Clutter.ActorAlign.CENTER,
        ...props,
    });
}

export function vbox(styleClass = '', props = {}) {
    return new St.BoxLayout({
        orientation: Clutter.Orientation.VERTICAL,
        style_class: styleClass,
        ...props,
    });
}

export function label(text, styleClass = '', props = {}) {
    return new St.Label({
        text,
        style_class: styleClass,
        y_align: Clutter.ActorAlign.CENTER,
        ...props,
    });
}

/** A label that wraps instead of ellipsising — the empty states need it. */
export function wrapped(text, styleClass = '') {
    const l = label(text, styleClass, {x_align: Clutter.ActorAlign.CENTER});
    l.clutter_text.line_wrap = true;
    l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return l;
}

export function spacer() {
    return new St.Widget({x_expand: true});
}

/** The fading rule that trails the Done heading. */
export function rule() {
    return new St.Widget({style_class: 'stodo-rule', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
}

export function kbd(text) {
    return label(text, 'stodo-kbd');
}

export function iconButton(name, {style = 'stodo-ib', a11y = '', onClick = null} = {}) {
    const button = new St.Button({
        style_class: style,
        child: icon(name),
        can_focus: true,
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
        accessible_name: a11y,
    });
    if (onClick)
        button.connect('clicked', onClick);
    return button;
}

/** Whether a press landed on a button somewhere inside `container`. On recent
 *  shells St.Button no longer swallows the press, so the row a button sits in
 *  sees it as well — and must not read it as a drag or half a double click. */
export function pressedButton(event, container) {
    for (let a = global.stage.get_event_actor(event); a && a !== container; a = a.get_parent()) {
        if (a instanceof St.Button)
            return true;
    }
    return false;
}

/** Icon + text button, used for the row-shaped things: menu items, headings. */
export function rowButton(styleClass, children, onClick = null) {
    const box = hbox('', {x_expand: true});
    children.forEach(c => box.add_child(c));
    const button = new St.Button({
        style_class: styleClass,
        child: box,
        can_focus: true,
        x_expand: true,
    });
    if (onClick)
        button.connect('clicked', onClick);
    return button;
}

/** The pill toggle from the settings rows. */
export const Toggle = GObject.registerClass({
    Signals: {'toggled': {param_types: [GObject.TYPE_BOOLEAN]}},
}, class Toggle extends St.Button {
    _init(state) {
        super._init({
            style_class: state ? 'stodo-sw' : 'stodo-sw off',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._state = state;
        this._knob = new St.Widget({style_class: 'stodo-knob'});
        this.set_child(new St.Bin({
            child: this._knob,
            x_align: state ? Clutter.ActorAlign.END : Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
        }));
        this.connect('clicked', () => {
            this.setState(!this._state);
            this.emit('toggled', this._state);
        });
    }

    setState(state) {
        if (this._state === state)
            return;
        this._state = state;
        this.style_class = state ? 'stodo-sw' : 'stodo-sw off';
        this.get_child().x_align = state ? Clutter.ActorAlign.END : Clutter.ActorAlign.START;
    }
});

/** The Dark / Light / System control. */
export const Segmented = GObject.registerClass({
    Signals: {'picked': {param_types: [GObject.TYPE_STRING]}},
}, class Segmented extends St.BoxLayout {
    _init(options, current) {
        super._init({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'stodo-seg',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._buttons = new Map();

        options.forEach(([key, text, iconName], i) => {
            if (i > 0)
                this.add_child(new St.Widget({style_class: 'stodo-seg-sep'}));
            const content = hbox('', {x_expand: true});
            content.add_child(icon(iconName));
            content.add_child(label(text));
            const button = new St.Button({
                style_class: 'stodo-seg-opt',
                child: content,
                can_focus: true,
            });
            button.connect('clicked', () => {
                this.setCurrent(key);
                this.emit('picked', key);
            });
            this._buttons.set(key, button);
            this.add_child(button);
        });

        this.setCurrent(current);
    }

    setCurrent(key) {
        for (const [k, button] of this._buttons)
            button.style_class = k === key ? 'stodo-seg-opt sel' : 'stodo-seg-opt';
    }
});
