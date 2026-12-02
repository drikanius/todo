// Drag a todo to reorder it.
//
// Shell's own dnd.js is built for dragging things *between* places — it snaps
// back, it animates a clone, it asks drop targets. Reordering one list wants
// something plainer: lift the row out, leave a slot behind, move the slot as
// the pointer crosses its neighbours, drop into wherever the slot ended up.
//
// Events are taken off the popup's own actor rather than the row, because once
// the pointer leaves the row the row stops seeing motion. It has to be that
// actor and not the stage: the open menu holds a grab on it, and while a grab
// is held events only travel inside the grabbing actor — anywhere on screen,
// they arrive there, and nothing above it hears them.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {pressedButton} from './widgets.js';

const THRESHOLD = 8;        // px of travel before a press becomes a drag
const EDGE = 26;            // px from the scroll edge that starts auto-scrolling
const EDGE_STEP = 14;       // px per motion event while in the edge zone

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

export function ordinal(n) {
    return ORDINALS[n] ?? `${n + 1}th`;
}

export class Reorder {
    /**
     * @param {object} params
     * @param {Clutter.Actor} params.eventRoot the actor the popup's grab is on
     * @param {Function} params.onCommit called (listName, from, to) on drop
     * @param {Function} params.onHint   called (ordinal|null) while dragging
     */
    constructor({eventRoot, onCommit, onHint}) {
        this._eventRoot = eventRoot;
        this._onCommit = onCommit;
        this._onHint = onHint;
        this._press = null;
        this._drag = null;
        this._eventsId = 0;
    }

    destroy() {
        this.cancel();
        this._press = null;
    }

    /** Arm a row. `listBox` is the StBoxLayout it lives in. */
    watch(row, {listBox, list, index, scroll = null}) {
        row.reactive = true;
        row.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY || pressedButton(event, row))
                return Clutter.EVENT_PROPAGATE;

            // A double click never travels far enough to pass THRESHOLD, so
            // arming here does not steal the edit gesture.
            const [x, y] = event.get_coords();
            this.press({row, listBox, list, index, scroll}, x, y);
            return Clutter.EVENT_PROPAGATE;
        });
    }

    // ── the gesture, in plain coordinates ────────────────────────────────
    //
    // The three below are the whole controller; _onEvent is only the
    // adapter that turns Clutter events into calls to them. Keeping them
    // separate is what makes the drag drivable from a test.

    /** A row has been pressed. Nothing moves until the pointer does. */
    press(target, x, y) {
        this._press = {...target, x, y};
        this._connectEvents();
    }

    /** The pointer moved to (x, y). Returns true once a drag is under way. */
    motion(x, y) {
        if (!this._press)
            return false;
        if (!this._drag) {
            const {x: x0, y: y0} = this._press;
            if (Math.abs(x - x0) < THRESHOLD && Math.abs(y - y0) < THRESHOLD)
                return false;
            this._begin(x, y);
        }
        this._motion(x, y);
        return true;
    }

    /** The button came up: drop into whatever slot the ghost holds. */
    release() {
        const dragged = this._drag !== null;
        this._finish();
        return dragged;
    }

    get dragging() {
        return this._drag !== null;
    }

    _connectEvents() {
        if (this._eventsId)
            return;
        this._eventsId = this._eventRoot.connect('captured-event',
            (_a, event) => this._onEvent(event));
    }

    _disconnectEvents() {
        if (!this._eventsId)
            return;
        this._eventRoot.disconnect(this._eventsId);
        this._eventsId = 0;
    }

    _onEvent(event) {
        const type = event.type();

        if (type === Clutter.EventType.MOTION) {
            const [x, y] = event.get_coords();
            return this.motion(x, y) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        }

        if (type === Clutter.EventType.BUTTON_RELEASE) {
            // A press that never became a drag is an ordinary click; the
            // buttons underneath still want it.
            return this.release() ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        }

        if (this._drag && type === Clutter.EventType.KEY_PRESS &&
            event.get_key_symbol() === Clutter.KEY_Escape) {
            this.cancel();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _begin(x, y) {
        const {row, listBox, list, index, scroll} = this._press;

        const [rx, ry] = row.get_transformed_position();
        const width = row.get_width();
        const height = row.get_height();

        const ghost = new St.Widget({style_class: 'stodo-ghost', height});
        listBox.insert_child_at_index(ghost, index);

        listBox.remove_child(row);
        Main.layoutManager.uiGroup.add_child(row);
        row.add_style_class_name('lift');
        row.set_size(width, height);
        row.set_position(rx, ry);
        row.reactive = false;

        this._drag = {
            row, listBox, list, ghost, scroll,
            from: index,
            dx: x - rx,
            dy: y - ry,
        };
        this._hint();
    }

    _motion(x, y) {
        const {row, listBox, ghost, scroll} = this._drag;
        row.set_position(Math.round(x - this._drag.dx), Math.round(y - this._drag.dy));

        if (scroll)
            this._autoScroll(scroll, y);

        // Drop the slot wherever the pointer's midpoint rule puts it.
        const kids = listBox.get_children();
        let target = kids.length - 1;
        for (let i = 0; i < kids.length; i++) {
            const [, cy] = kids[i].get_transformed_position();
            if (y < cy + kids[i].get_height() / 2) {
                target = i;
                break;
            }
        }
        if (kids.indexOf(ghost) !== target) {
            listBox.set_child_at_index(ghost, target);
            this._hint();
        }
    }

    _autoScroll(scroll, y) {
        const [, sy] = scroll.get_transformed_position();
        const height = scroll.get_height();
        const adjustment = scroll.get_vadjustment();
        if (y < sy + EDGE)
            adjustment.value = Math.max(adjustment.lower, adjustment.value - EDGE_STEP);
        else if (y > sy + height - EDGE)
            adjustment.value = Math.min(adjustment.upper - adjustment.page_size,
                adjustment.value + EDGE_STEP);
    }

    _hint() {
        if (!this._onHint || !this._drag)
            return;
        const index = this._drag.listBox.get_children().indexOf(this._drag.ghost);
        this._onHint(ordinal(index));
    }

    /** Put the row back where it started. */
    cancel() {
        if (this._drag)
            this._teardown(this._drag.from);
        this._press = null;
        this._disconnectEvents();
    }

    _finish() {
        if (this._drag) {
            const {listBox, ghost} = this._drag;
            this._teardown(listBox.get_children().indexOf(ghost));
        }
        this._press = null;
        this._disconnectEvents();
    }

    _teardown(to) {
        const {row, list, ghost, from} = this._drag;
        this._drag = null;

        ghost.destroy();
        // The list is rebuilt from the store either way, so the lifted row is
        // finished with — destroying it avoids a frame of it sitting on top of
        // its own replacement.
        row.destroy();

        if (this._onHint)
            this._onHint(null);

        // Out of the event handler: committing re-renders the list we are
        // standing in.
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._onCommit(list, from, to);
            return GLib.SOURCE_REMOVE;
        });
    }
}
