// The popover: header, quick-add, the two lists, the footer. An imported
// list (a plan, see store.js) shows its progress and phases instead of the
// two lists.
//
// The model is the store; this file is a projection of it. Anything that
// changes a todo goes through the store and comes back as a re-render, so
// there is exactly one description of what the list looks like.
//
// Transient state (which overlay is open, which row is being edited) is held
// here rather than on disk — it is all thrown away when the panel closes.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {icon} from './icons.js';
import {age, addedAge, doneAge} from './format.js';
import {PlanError} from './plan.js';
import {Reorder} from './reorder.js';
import {openCount, planProgress, phaseItems} from './store.js';
import {
    hbox, vbox, label, wrapped, spacer, rule, kbd, iconButton, rowButton,
    pressedButton, Toggle, Segmented,
} from './widgets.js';

const VERSION_LABEL = 'v0.1';

export class TodoView {
    constructor({menu, store, settings, openPrefs}) {
        this._menu = menu;
        this._store = store;
        this._settings = settings;
        this._openPrefs = openPrefs;

        this._mode = 'list';        // 'list' | 'settings'
        this._naming = null;        // {kind: 'new'|'rename', id}
        this._comboOpen = false;
        this._editing = null;       // {list, id}
        this._editEntry = null;     // the entry of the row being edited
        this._reading = null;       // {list, id} — the todo open in the reader
        this._reader = null;        // the reader's scrim, while it is shown
        this._lastPress = null;     // the other half of a double click
        this._doneOpen = settings.get_boolean('expand-done');
        this._footOverride = null;  // the drag's running commentary
        this._footNote = null;      // "Copied to clipboard", for a moment
        this._footError = false;    // ...and whether that note is a complaint
        this._noteTimer = 0;
        this._copiedButton = null;  // the copy button showing its check
        this._copiedButtonId = 0;
        this._focusLater = 0;
        this._destroyed = false;

        this._reorder = new Reorder({
            eventRoot: menu.actor,
            // A plan's rows are dragged within their phase: `list` is then
            // {phase} rather than the name of a list.
            onCommit: (list, from, to) => typeof list === 'object'
                ? this._store.movePhase(list.phase, from, to)
                : this._store.move(list, from, to),
            onHint: hint => {
                this._footOverride = hint;
                this._renderFoot();
            },
        });

        this._build();

        this._storeId = store.connect('changed', () => this.render());
        this._settingsIds = [
            settings.connect('changed::compact-rows', () => this.render()),
        ];
    }

    destroy() {
        this._destroyed = true;
        if (this._escKeys) {
            this._menu.actor.remove_action(this._escKeys);
            this._escKeys = null;
        }
        this._clearNote();
        this._cancelFocusLater();
        this._reorder.destroy();
        this._store.disconnect(this._storeId);
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._settingsIds = [];
    }

    // ── skeleton ─────────────────────────────────────────────────────────

    _build() {
        this._menu.box.add_style_class_name('stodo-pop');
        this._menu.actor.add_style_class_name('stodo-boxpointer');

        // A bin so the session switcher can float over the list the way the
        // design draws it, instead of pushing it down.
        this._stack = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
        });
        this._menu.box.add_child(this._stack);

        this._column = vbox('', {x_expand: true});
        this._stack.add_child(this._column);

        this._head = hbox('stodo-head', {x_expand: true});
        this._column.add_child(this._head);

        // One entry for the life of the popup: re-creating it on every render
        // would drop the caret mid-word.
        this._addEntry = new St.Entry({
            style_class: 'stodo-addin',
            hint_text: 'Write a todo, press Enter',
            can_focus: true,
            x_expand: true,
        });
        this._addEntry.clutter_text.connect('activate', () => this._commitDraft());
        this._addEntry.clutter_text.connect('key-press-event',
            (_a, event) => this._onDraftKey(event));
        this._addEntry.clutter_text.connect('key-focus-in',
            () => this._addRow.add_style_class_name('focus'));
        this._addEntry.clutter_text.connect('key-focus-out',
            () => this._addRow.remove_style_class_name('focus'));

        this._addRow = hbox('stodo-addrow', {x_expand: true});
        this._addRow.add_child(icon('plus'));
        this._addRow.add_child(this._addEntry);
        this._column.add_child(this._addRow);

        // A plan's progress, pinned above the list so it never scrolls away.
        this._progress = vbox('stodo-prog', {x_expand: true});
        this._column.add_child(this._progress);

        this._scroll = new St.ScrollView({
            style_class: 'stodo-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
        });
        this._body = vbox('', {x_expand: true});
        this._scroll.set_child(this._body);
        this._column.add_child(this._scroll);

        this._foot = hbox('stodo-foot', {x_expand: true});
        this._column.add_child(this._foot);

        // Shell 51's menu manager listens for keys in the capture phase and
        // closes the panel on Esc before anything inside it hears the key.
        // It adds that listener on every open, so one added here, once, is
        // ahead of it in the queue and gets the key first. Older shells have
        // no KeyController — the per-widget Esc handlers serve there.
        if (Clutter.KeyController) {
            this._escKeys = new Clutter.KeyController();
            this._escKeys.connect('key-press', controller => {
                const [, symbol] = controller.get_key();
                return symbol === Clutter.KEY_Escape
                    ? this._handleEscape() : Clutter.EVENT_PROPAGATE;
            });
            this._menu.actor.add_action_full('stodo-escape',
                Clutter.EventPhase.CAPTURE, this._escKeys);
        }
    }

    /** Esc closes the innermost thing that is open — the reader, a row being
     *  edited, a session being named — or clears the draft. Only when there
     *  is nothing of the kind does it fall through and close the panel. */
    _handleEscape() {
        if (this._reorder.dragging) {
            this._reorder.cancel();
            return Clutter.EVENT_STOP;
        }
        if (this._reading) {
            this._closeReader();
            return Clutter.EVENT_STOP;
        }
        if (this._editing) {
            this._discardEdit();
            return Clutter.EVENT_STOP;
        }
        if (this._naming) {
            this._cancelName();
            return Clutter.EVENT_STOP;
        }
        if (this._addEntry.get_text() &&
            global.stage.get_key_focus() === this._addEntry.clutter_text) {
            this._addEntry.set_text('');
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // ── lifecycle around opening and closing ─────────────────────────────

    onOpened() {
        this._mode = 'list';
        this._naming = null;
        this._comboOpen = false;
        this._editing = null;
        this._reading = null;
        this._doneOpen = this._settings.get_boolean('expand-done');
        this._footOverride = null;
        this._store.foldFinished();
        this.render();
        this._focusDraft();

        // The menu manager hears open-state-changed after we do, and on
        // Shell 51 its grab hands key focus to the menu itself — so the
        // draft loses it straight away. Take it back once that has happened,
        // unless focus has already gone somewhere inside the panel.
        this._cancelFocusLater();
        this._focusLater = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._focusLater = 0;
            const focus = global.stage.get_key_focus();
            if (!focus || focus === this._menu.actor || !this._menu.actor.contains(focus))
                this._focusDraft();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelFocusLater() {
        if (this._focusLater) {
            GLib.source_remove(this._focusLater);
            this._focusLater = 0;
        }
    }

    onClosed() {
        this._cancelFocusLater();
        this._clearNote();
        this._reorder.cancel();
        this._addEntry.set_text('');
        this._store.flush();
    }

    _focusDraft() {
        if (this._mode === 'list' && !this._naming && this._store.active)
            this._addEntry.grab_key_focus();
    }

    // ── render ───────────────────────────────────────────────────────────

    render() {
        this._renderHead();
        this._renderOverlay();
        this._renderBody();
        this._renderReader();
        this._renderFoot();
    }

    _renderHead() {
        this._head.destroy_all_children();

        if (this._mode === 'settings') {
            this._head.add_child(iconButton('arrow-left', {
                a11y: 'Back',
                onClick: () => {
                    this._mode = 'list';
                    this.render();
                    this._focusDraft();
                },
            }));
            this._head.add_child(label('Settings', 'stodo-title', {x_expand: true}));
            this._head.add_child(iconButton('gear-six', {style: 'stodo-ib acc on'}));
            return;
        }

        if (this._naming) {
            this._head.add_child(this._namingCombo());
            this._head.add_child(iconButton('check', {
                style: 'stodo-ib acc', a11y: 'Create',
                onClick: () => this._commitName(),
            }));
            this._head.add_child(iconButton('x', {
                style: 'stodo-ib sm', a11y: 'Cancel',
                onClick: () => this._cancelName(),
            }));
            return;
        }

        this._head.add_child(this._combo());
        this._head.add_child(iconButton('gear-six', {
            style: 'stodo-ib acc', a11y: 'Settings',
            onClick: () => {
                this._comboOpen = false;
                this._mode = 'settings';
                this.render();
            },
        }));
    }

    _combo() {
        const session = this._store.active;
        if (!session) {
            const box = hbox('stodo-combo idle', {x_expand: true});
            box.add_child(icon('stack-simple', 'lead'));
            box.add_child(label('No session', '', {x_expand: true}));
            return box;
        }

        const name = label(session.name, '', {x_expand: true});
        name.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        return rowButton('stodo-combo', [
            icon('stack-simple', 'lead'),
            name,
            label(String(openCount(session)), 'stodo-meta'),
            icon(this._comboOpen ? 'caret-up' : 'caret-down',
                this._comboOpen ? 'caret open' : 'caret'),
        ], () => {
            this._comboOpen = !this._comboOpen;
            this.render();
        });
    }

    _namingCombo() {
        const box = hbox('stodo-combo naming', {x_expand: true});
        box.add_child(icon('stack-simple', 'lead'));

        this._nameEntry = new St.Entry({
            style_class: 'stodo-name-entry',
            hint_text: this._naming.kind === 'new' ? 'Name this session' : '',
            can_focus: true,
            x_expand: true,
        });
        if (this._naming.kind === 'rename') {
            const s = this._store.sessions.find(x => x.id === this._naming.id);
            this._nameEntry.set_text(s?.name ?? '');
        }
        this._nameEntry.clutter_text.connect('activate', () => this._commitName());
        this._nameEntry.clutter_text.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._cancelName();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        box.add_child(this._nameEntry);
        // Focus lands after the actor is on stage.
        this._nameEntry.connect('notify::mapped', () => {
            if (this._nameEntry.mapped)
                this._nameEntry.grab_key_focus();
        });
        return box;
    }

    // ── the floating session switcher ────────────────────────────────────

    _renderOverlay() {
        if (this._overlay) {
            this._overlay.destroy();
            this._overlay = null;
        }

        const dimmed = this._comboOpen;
        this._addRow.opacity = dimmed ? 90 : 255;
        this._scroll.opacity = dimmed ? 64 : 255;
        this._progress.opacity = dimmed ? 64 : 255;
        this._addRow.reactive = !dimmed;
        this._scroll.reactive = !dimmed;

        if (!this._comboOpen)
            return;

        this._overlay = vbox('stodo-menu', {
            x_expand: true,
            y_expand: false,
            y_align: Clutter.ActorAlign.START,
        });

        for (const session of this._store.sessions) {
            const selected = session.id === this._store.active?.id;
            const name = label(session.name, '', {x_expand: true});
            name.clutter_text.ellipsize = Pango.EllipsizeMode.END;

            const rename = iconButton('pencil-simple', {
                style: 'stodo-ib xs', a11y: 'Rename session',
                onClick: () => {
                    this._comboOpen = false;
                    this._naming = {kind: 'rename', id: session.id};
                    this.render();
                },
            });
            const remove = iconButton('trash', {
                style: 'stodo-ib xs', a11y: 'Delete session',
                onClick: () => {
                    this._store.deleteSession(session.id);
                    this._comboOpen = this._store.sessions.length > 0;
                    this.render();
                },
            });

            this._overlay.add_child(rowButton(
                selected ? 'stodo-mi sel' : 'stodo-mi',
                [
                    icon('stack-simple'),
                    name,
                    label(String(openCount(session)), 'count'),
                    rename,
                    remove,
                ],
                () => {
                    this._store.setActive(session.id);
                    this._comboOpen = false;
                    this.render();
                    this._focusDraft();
                }));
        }

        if (this._store.sessions.length)
            this._overlay.add_child(new St.Widget({style_class: 'stodo-menu-rule'}));

        this._overlay.add_child(rowButton('stodo-mi new', [
            icon('plus'),
            label('New session…', '', {x_expand: true}),
        ], () => this._startNewSession()));
        this._overlay.add_child(rowButton('stodo-mi new', [
            icon('clipboard-text'),
            label('Import from clipboard', '', {x_expand: true}),
        ], () => this._importClipboard()));

        this._stack.add_child(this._overlay);
    }

    // ── body ─────────────────────────────────────────────────────────────

    /** The new rows go in before the old ones go. Destroying the row under
     *  the pointer — the one whose check was just clicked — makes Clutter
     *  re-pick there and then, which lays the popup out on the spot; were the
     *  list empty at that moment, the scroll view would clamp to the top, and
     *  ticking an item low in a long list would jump back to the start. */
    _renderBody() {
        const old = this._body.get_children();
        try {
            this._fillBody();
        } finally {
            old.forEach(child => child.destroy());
        }
    }

    _fillBody() {
        this._progress.destroy_all_children();
        this._progress.hide();
        this._openList = null;
        this._doneList = null;

        if (this._mode === 'settings') {
            this._addRow.hide();
            this._body.add_child(this._settingsPane());
            return;
        }

        if (this._naming) {
            this._addRow.hide();
            this._body.add_child(label(
                'Name the session. Its todos are kept separately.',
                'stodo-hint-line'));
            this._body.add_child(this._empty('stack-simple', 'New session',
                'Once named, quick-add lands here until you switch sessions again.'));
            return;
        }

        const session = this._store.active;
        if (!session) {
            this._addRow.hide();
            this._body.add_child(this._empty('stack-simple', 'Start a session',
                'A session is one thing you are working on — game robot, eval pdf — with its own todo list.'));

            const buttons = hbox('stodo-btns', {
                x_align: Clutter.ActorAlign.CENTER,
                style: 'padding: 0 12px 14px;',
            });
            const button = (iconName, text, onClick) => {
                const content = hbox('', {});
                content.add_child(icon(iconName));
                content.add_child(label(text));
                const b = new St.Button({style_class: 'stodo-btn', child: content, can_focus: true});
                b.connect('clicked', onClick);
                return b;
            };
            buttons.add_child(button('plus', 'New session', () => this._startNewSession()));
            buttons.add_child(button('clipboard-text', 'Import from clipboard',
                () => this._importClipboard()));
            this._body.add_child(buttons);
            return;
        }

        this._addRow.show();

        if (session.plan) {
            this._renderPlan(session);
            return;
        }

        this._openList = vbox('stodo-list', {x_expand: true});
        session.open.forEach((todo, i) => {
            const row = this._openRow(todo);
            this._openList.add_child(row);
            if (!this._editing)
                this._reorder.watch(row, {
                    listBox: this._openList, list: 'open', index: i, scroll: this._scroll,
                });
        });

        if (!session.open.length) {
            this._openList.add_child(session.done.length
                ? this._empty('confetti', 'Nothing left open',
                    'Everything in this session is done.', true)
                : this._empty('notebook', 'No todos in this session',
                    'Type above and press Enter. The session saves itself when the panel closes.'));
        }
        this._body.add_child(this._openList);

        this._body.add_child(rowButton(
            session.done.length ? 'stodo-sect' : 'stodo-sect muted',
            [
                icon(this._doneOpen ? 'caret-down' : 'caret-right'),
                label(`Done (${session.done.length})`),
                rule(),
            ],
            () => {
                this._doneOpen = !this._doneOpen;
                this._renderBody();
            }));

        if (this._doneOpen && session.done.length) {
            this._doneList = vbox('stodo-list', {x_expand: true});
            session.done.forEach((todo, i) => {
                const row = this._doneRow(todo);
                this._doneList.add_child(row);
                if (!this._editing)
                    this._reorder.watch(row, {
                        listBox: this._doneList, list: 'done', index: i, scroll: this._scroll,
                    });
            });
            this._body.add_child(this._doneList);
        }
    }

    // ── an imported list: progress, phases, ticks that stay put ──────────

    _renderPlan(session) {
        this._renderProgress(session);

        const added = phaseItems(session, null);
        if (added.length) {
            const head = hbox('stodo-phase static', {x_expand: true});
            head.add_child(label('Added', '', {x_expand: true}));
            head.add_child(label(this._phaseCount(added), 'count'));
            this._body.add_child(head);
            this._body.add_child(this._planList(added, null));
        }

        for (const phase of session.phases) {
            const items = phaseItems(session, phase.id);
            if (phase.title === null) {
                // A list without phases: its items, and nothing to fold.
                this._body.add_child(this._planList(items, phase.id));
                continue;
            }

            const finished = items.length > 0 && items.every(t => t.doneAt);
            const title = label(phase.title, 'title', {x_expand: true});
            title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            const header = rowButton(finished ? 'stodo-phase finished' : 'stodo-phase', [
                icon(phase.folded ? 'caret-right' : 'caret-down'),
                title,
                label(this._phaseCount(items), 'count'),
            ], () => this._store.toggleFold(phase.id));
            header.accessible_name = phase.title;
            this._body.add_child(header);
            if (phase.folded)
                continue;

            if (phase.note) {
                const note = label(phase.note, 'stodo-phase-note', {x_expand: true});
                note.clutter_text.line_wrap = true;
                note.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
                note.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
                this._body.add_child(note);
            }
            this._body.add_child(this._planList(items, phase.id));
        }
    }

    _phaseCount(items) {
        return `${items.filter(t => t.doneAt).length} of ${items.length}`;
    }

    _renderProgress(session) {
        const {done, total} = planProgress(session);
        const line = hbox('', {x_expand: true});
        line.add_child(label(`${done} of ${total} done`, 'stodo-prog-txt', {x_expand: true}));
        line.add_child(label(`${total ? Math.floor(done * 100 / total) : 0}%`, 'stodo-prog-pct'));
        this._progress.add_child(line);

        // The fill is the whole track scaled down from its left edge: a scale
        // is a paint transform, so it needs no width from the layout first.
        const track = new St.Widget({
            style_class: 'stodo-bar',
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
        });
        const fill = new St.Widget({style_class: 'stodo-bar-fill', x_expand: true, y_expand: true});
        fill.set_pivot_point(0, 0.5);
        fill.scale_x = total ? done / total : 0;
        track.add_child(fill);
        this._progress.add_child(track);
        this._progress.show();
    }

    _planList(items, phaseId) {
        const box = vbox('stodo-list', {x_expand: true});
        items.forEach((todo, i) => {
            const row = this._planRow(todo);
            box.add_child(row);
            if (!this._editing)
                this._reorder.watch(row, {
                    listBox: box, list: {phase: phaseId}, index: i, scroll: this._scroll,
                });
        });
        return box;
    }

    _planRow(todo) {
        if (this._editing?.list === 'open' && this._editing.id === todo.id)
            return this._editRow('open', todo);

        const ticked = !!todo.doneAt;
        const row = hbox(ticked ? 'stodo-row plan done' : 'stodo-row plan',
            {x_expand: true, reactive: true, track_hover: true});
        row.add_child(icon('dots-six-vertical', 'stodo-hnd'));

        const check = new St.Button({
            style_class: ticked ? 'stodo-chk on' : 'stodo-chk',
            child: icon('check'),
            can_focus: true,
            accessible_name: ticked ? 'Mark not done' : 'Mark done',
            y_align: Clutter.ActorAlign.CENTER,
        });
        check.connect('clicked', () => ticked
            ? this._store.restore(todo.id) : this._store.complete(todo.id));
        row.add_child(check);

        const column = vbox('stodo-tcol', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const first = hbox('stodo-tline', {x_expand: true});
        if (todo.ref)
            first.add_child(label(todo.ref, 'stodo-ref'));
        first.add_child(this._text(todo.text));
        column.add_child(first);
        if (todo.note) {
            const note = label(todo.note.replace(/\s+/g, ' '), 'stodo-tnote', {x_expand: true});
            note.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            column.add_child(note);
        }
        row.add_child(column);

        if (todo.flag)
            row.add_child(icon('flag-pennant', 'stodo-flag'));
        row.add_child(this._rowActions('open', todo, [
            iconButton('trash', {
                style: 'stodo-ib act', a11y: 'Delete',
                onClick: () => this._store.remove('open', todo.id),
            }),
        ]));

        this._editable(row, 'open', todo);
        return row;
    }

    // ── the two lists of an ordinary session ─────────────────────────────

    _openRow(todo) {
        if (this._editing?.list === 'open' && this._editing.id === todo.id)
            return this._editRow('open', todo);

        const row = hbox('stodo-row', {x_expand: true, reactive: true, track_hover: true});
        row.add_child(icon('dots-six-vertical', 'stodo-hnd'));

        const check = new St.Button({
            style_class: 'stodo-chk',
            child: icon('check'),
            can_focus: true,
            accessible_name: 'Mark done',
            y_align: Clutter.ActorAlign.CENTER,
        });
        check.connect('clicked', () => this._store.complete(todo.id));
        row.add_child(check);

        row.add_child(this._text(todo.text));
        if (todo.flag)
            row.add_child(icon('flag-pennant', 'stodo-flag'));
        row.add_child(label(age(todo.created), 'stodo-meta'));
        row.add_child(this._rowActions('open', todo, [
            iconButton('trash', {
                style: 'stodo-ib act', a11y: 'Delete',
                onClick: () => this._store.remove('open', todo.id),
            }),
        ]));

        this._editable(row, 'open', todo);
        return row;
    }

    _doneRow(todo) {
        if (this._editing?.list === 'done' && this._editing.id === todo.id)
            return this._editRow('done', todo);

        const row = hbox('stodo-row done', {x_expand: true, reactive: true, track_hover: true});
        row.add_child(icon('dots-six-vertical', 'stodo-hnd'));

        const mark = new St.Bin({
            style_class: 'stodo-dchk',
            child: icon('check'),
            y_align: Clutter.ActorAlign.CENTER,
        });
        row.add_child(mark);

        row.add_child(this._text(todo.text));
        row.add_child(label(doneAge(todo.doneAt), 'stodo-meta'));
        row.add_child(this._rowActions('done', todo, [
            iconButton('arrow-u-up-left', {
                style: 'stodo-ib act acc', a11y: 'Move back to Todo',
                onClick: () => this._store.restore(todo.id),
            }),
            // Not in the design, but a Done list with no way out of it only grows.
            iconButton('trash', {
                style: 'stodo-ib act', a11y: 'Delete',
                onClick: () => this._store.remove('done', todo.id),
            }),
        ]));

        this._editable(row, 'done', todo);
        return row;
    }

    /** Read in full, copy, then the row's own buttons — packed tight, because
     *  every pixel they take comes out of the text. The row ignores presses
     *  on them (see pressedButton), so they never arm a drag or count
     *  towards a double click. */
    _rowActions(list, todo, more) {
        const box = hbox('stodo-acts');
        box.add_child(iconButton('arrows-out-simple', {
            style: 'stodo-ib act', a11y: 'Read in full',
            onClick: () => this._openReader(list, todo.id),
        }));
        const copy = iconButton('copy', {style: 'stodo-ib act', a11y: 'Copy text'});
        copy.connect('clicked', () => this._copy(copyText(todo), copy));
        box.add_child(copy);
        more.forEach(b => box.add_child(b));
        return box;
    }

    _text(text) {
        const l = label(text, 'stodo-ttxt', {x_expand: true});
        l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        return l;
    }

    /** Double click opens the row for editing. Clutter no longer reports a
     *  click count on the event, so the pairing is tracked here, against the
     *  desktop's own double-click interval. */
    _editable(row, list, todo) {
        row.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY || pressedButton(event, row))
                return Clutter.EVENT_PROPAGATE;

            const time = event.get_time();
            const previous = this._lastPress;
            this._lastPress = {id: todo.id, time};

            // Clutter.Settings.get_default() is gone from mutter 51; the
            // settings hang off the stage's context there instead.
            const settings = global.stage.context?.get_settings?.() ??
                Clutter.Settings?.get_default?.();
            const interval = settings?.double_click_time || 400;
            if (!previous || previous.id !== todo.id || time - previous.time > interval)
                return Clutter.EVENT_PROPAGATE;

            this._lastPress = null;
            this._editing = {list, id: todo.id};
            this._renderBody();
            this._renderFoot();
            return Clutter.EVENT_STOP;
        });
    }

    _editRow(list, todo) {
        const row = hbox('stodo-row editing', {x_expand: true, reactive: true});
        row.add_child(icon('dots-six-vertical', 'stodo-hnd'));
        row.add_child(new St.Bin({
            style_class: list === 'done' || todo.doneAt ? 'stodo-dchk' : 'stodo-chk',
            y_align: Clutter.ActorAlign.CENTER,
        }));

        const entry = new St.Entry({
            style_class: 'stodo-edit',
            can_focus: true,
            x_expand: true,
        });
        entry.set_text(todo.text);
        this._editEntry = entry;
        entry.connect('destroy', () => {
            if (this._editEntry === entry)
                this._editEntry = null;
        });

        const save = () => {
            this._store.setText(list, todo.id, entry.get_text());
            this._editing = null;
            this.render();
            this._focusDraft();
        };
        const discard = () => this._discardEdit();

        entry.clutter_text.connect('activate', save);
        entry.clutter_text.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                discard();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        entry.connect('notify::mapped', () => {
            if (entry.mapped) {
                entry.grab_key_focus();
                entry.clutter_text.set_cursor_position(-1);
                entry.clutter_text.set_selection(-1, -1);
            }
        });
        row.add_child(entry);

        row.add_child(iconButton('flag-pennant', {
            style: todo.flag ? 'stodo-ib sm on' : 'stodo-ib sm',
            a11y: 'Priority',
            onClick: () => {
                this._store.toggleFlag(list, todo.id);
                this._renderBody();
            },
        }));
        row.add_child(iconButton('check', {
            style: 'stodo-ib acc', a11y: 'Save', onClick: save,
        }));
        return row;
    }

    _discardEdit() {
        this._editing = null;
        this.render();
        this._focusDraft();
    }

    _empty(iconName, heading, body, tight = false) {
        const box = vbox(tight ? 'stodo-empty tight' : 'stodo-empty', {
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
        box.add_child(icon(iconName));
        box.add_child(label(heading, 'h', {x_align: Clutter.ActorAlign.CENTER}));
        box.add_child(wrapped(body, 'p'));
        return box;
    }

    // ── the reader: one todo, in full ────────────────────────────────────
    //
    // A row ellipsises its text to stay one line high, so a long todo needs
    // somewhere to be read. This is a card over the whole popup rather than
    // a shell ModalDialog: a dialog takes a grab of its own, and the popup
    // closes the moment it loses its grab.

    _openReader(list, id) {
        this._comboOpen = false;
        this._reading = {list, id};
        this._renderOverlay();
        this._renderReader();
    }

    _closeReader() {
        this._reading = null;
        this._renderReader();
        if (this._editEntry?.mapped)
            this._editEntry.grab_key_focus();
        else
            this._focusDraft();
    }

    _readingTodo() {
        if (!this._reading || this._mode !== 'list' || this._naming)
            return null;
        const {list, id} = this._reading;
        return this._store.active?.[list]?.find(t => t.id === id) ?? null;
    }

    _renderReader() {
        if (this._reader) {
            this._reader.destroy();
            this._reader = null;
        }

        const todo = this._readingTodo();
        if (!todo) {
            this._reading = null;
            return;
        }
        const done = this._reading.list === 'done' || !!todo.doneAt;
        const phase = todo.phase
            ? this._store.active.phases?.find(p => p.id === todo.phase) : null;

        // The scrim catches every click that misses the card, and a click
        // there closes the reader — as clicking outside a dialog would. It
        // checks the target rather than having the card stop its clicks:
        // on Shell 51 a stopped press also cancels the card's own buttons.
        const scrim = new St.Widget({
            style_class: 'stodo-scrim',
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            x_expand: true,
            y_expand: true,
        });
        scrim.connect('button-release-event', (_a, event) => {
            if (global.stage.get_event_actor(event) !== scrim)
                return Clutter.EVENT_PROPAGATE;
            this._closeReader();
            return Clutter.EVENT_STOP;
        });

        // Reactive, so a click on its blank parts lands on the card and not
        // on the scrim behind it.
        const card = vbox('stodo-reader', {
            reactive: true,
            can_focus: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const copy = iconButton('copy', {style: 'stodo-ib sm', a11y: 'Copy text'});
        copy.connect('clicked', () => this._copy(copyText(todo), copy));

        const head = hbox('stodo-reader-head', {x_expand: true});
        head.add_child(label(done ? 'DONE' : 'TODO',
            done ? 'stodo-reader-kind done' : 'stodo-reader-kind'));
        if (todo.ref)
            head.add_child(label(todo.ref, 'stodo-ref'));
        if (todo.flag)
            head.add_child(icon('flag-pennant', 'stodo-flag'));
        // In a plan the phase says more than the age, which is only when
        // the list was pasted.
        const meta = label(phase?.title ?? (done ? doneAge(todo.doneAt) : addedAge(todo.created)),
            'stodo-meta', {x_expand: true});
        meta.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        head.add_child(meta);
        head.add_child(copy);
        head.add_child(iconButton('x', {
            style: 'stodo-ib sm', a11y: 'Close',
            onClick: () => this._closeReader(),
        }));
        card.add_child(head);

        const text = label(todo.text, 'stodo-reader-text', {x_expand: true});
        text.clutter_text.line_wrap = true;
        text.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        text.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        const textBox = vbox('stodo-reader-body', {x_expand: true});
        textBox.add_child(text);
        if (todo.note) {
            const note = label(todo.note, 'stodo-reader-note', {x_expand: true});
            note.clutter_text.line_wrap = true;
            note.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            note.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            textBox.add_child(note);
        }
        const scroll = new St.ScrollView({
            style_class: 'stodo-reader-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
        });
        scroll.set_child(textBox);
        card.add_child(scroll);

        const foot = hbox('stodo-reader-foot', {x_expand: true});
        foot.add_child(kbd('Esc'));
        foot.add_child(label('close'));
        foot.add_child(kbd('Ctrl C'));
        foot.add_child(label('copy'));
        card.add_child(foot);

        // Key focus moves to the card, for Ctrl+C — and for Esc on shells
        // older than 51, where _handleEscape's capture controller is absent.
        card.connect('key-press-event', (_a, event) => this._onReaderKey(event, todo, copy));
        card.connect('notify::mapped', () => {
            if (card.mapped)
                card.grab_key_focus();
        });

        scrim.add_child(card);
        this._stack.add_child(scrim);
        this._reader = scrim;
    }

    _onReaderKey(event, todo, copyButton) {
        const symbol = event.get_key_symbol();
        if (symbol === Clutter.KEY_Escape) {
            this._closeReader();
            return Clutter.EVENT_STOP;
        }
        const ctrl = (event.get_state() & Clutter.ModifierType.CONTROL_MASK) !== 0;
        if (ctrl && (symbol === Clutter.KEY_c || symbol === Clutter.KEY_C)) {
            this._copy(copyText(todo), copyButton);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // ── copy ─────────────────────────────────────────────────────────────

    /** Put a todo's text on the clipboard. The button that asked shows a
     *  check for a moment and the footer says so. */
    _copy(text, button = null) {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        this._flash('Copied to clipboard');

        if (button) {
            button.set_child(icon('check'));
            button.add_style_class_name('copied');
            this._copiedButton = button;
            this._copiedButtonId = button.connect('destroy', () => {
                this._copiedButton = null;
                this._copiedButtonId = 0;
            });
        }
    }

    /** Say something in the footer for a moment. */
    _flash(note, {error = false, ms = 1500} = {}) {
        this._clearNote();
        this._footNote = note;
        this._footError = error;
        this._renderFoot();

        this._noteTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._noteTimer = 0;
            this._clearNote();
            this._renderFoot();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearNote() {
        if (this._noteTimer) {
            GLib.source_remove(this._noteTimer);
            this._noteTimer = 0;
        }
        if (this._copiedButton) {
            this._copiedButton.disconnect(this._copiedButtonId);
            this._copiedButton.set_child(icon('copy'));
            this._copiedButton.remove_style_class_name('copied');
            this._copiedButton = null;
            this._copiedButtonId = 0;
        }
        this._footNote = null;
        this._footError = false;
    }

    // ── import ───────────────────────────────────────────────────────────

    /** Read the clipboard as a list (see plan.js) and open what it became.
     *  A paste that is not a list changes nothing and says why. */
    _importClipboard() {
        this._comboOpen = false;
        this.render();
        St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
            if (this._destroyed)
                return;
            let result;
            try {
                result = this._store.importPlan(text ?? '');
            } catch (e) {
                if (!(e instanceof PlanError))
                    logError(e, 'session-todo: import failed');
                this._flash(e instanceof PlanError ? e.message : 'Import failed: see the journal',
                    {error: true, ms: 7000});
                return;
            }

            this._mode = 'list';
            this._naming = null;
            this._editing = null;
            this._reading = null;
            this.render();
            this._flash(importSummary(result), {ms: 4000});
            this._focusDraft();
        });
    }

    // ── settings ─────────────────────────────────────────────────────────

    _settingsPane() {
        const pane = vbox('stodo-settings', {x_expand: true});

        pane.add_child(label('APPEARANCE', 'stodo-group'));

        const theme = new Segmented([
            ['dark', 'Dark', 'moon'],
            ['light', 'Light', 'sun'],
            ['system', 'System', 'desktop'],
        ], this._settings.get_string('theme'));
        theme.connect('picked', (_a, key) => this._settings.set_string('theme', key));
        pane.add_child(this._settingRow('Theme', null, theme));

        pane.add_child(this._settingRow('Compact rows',
            'Fits about 12 todos before scrolling',
            this._toggleFor('compact-rows')));

        pane.add_child(new St.Widget({style_class: 'stodo-srow-rule'}));
        pane.add_child(label('BEHAVIOUR', 'stodo-group'));

        pane.add_child(this._settingRow('Expand Done on open', null,
            this._toggleFor('expand-done')));
        pane.add_child(this._settingRow('Show open count in the top bar', null,
            this._toggleFor('show-count')));

        const shortcut = kbd(formatAccel(this._settings.get_strv('toggle-panel')[0]));
        const shortcutRow = this._settingRow('Panel shortcut', null, shortcut);
        pane.add_child(shortcutRow);

        return pane;
    }

    _toggleFor(key) {
        const toggle = new Toggle(this._settings.get_boolean(key));
        toggle.connect('toggled', (_a, state) => this._settings.set_boolean(key, state));
        return toggle;
    }

    _settingRow(text, sub, control) {
        const row = hbox('stodo-srow', {x_expand: true});
        const stack = vbox('', {x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        stack.add_child(label(text));
        if (sub)
            stack.add_child(label(sub, 'sub'));
        row.add_child(stack);
        row.add_child(control);
        return row;
    }

    // ── footer ───────────────────────────────────────────────────────────

    _renderFoot() {
        this._foot.destroy_all_children();

        const add = (...children) => children.forEach(c => this._foot.add_child(c));

        if (this._footOverride) {
            add(label(`Drop to place ${this._footOverride}`, 'accent'), spacer(),
                label('order saves on drop'));
            return;
        }

        // A refused import says why, in full, whatever else is showing.
        if (this._footNote && this._footError) {
            this._foot.show();
            const message = label(this._footNote, 'error', {x_expand: true});
            message.clutter_text.line_wrap = true;
            message.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            message.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            add(icon('warning-circle'), message);
            return;
        }

        if (this._mode === 'settings') {
            add(icon('check-circle'), label('Saved to dconf'), spacer(),
                label(VERSION_LABEL));
            return;
        }

        if (this._naming) {
            add(kbd('Enter'), label('create'), kbd('Esc'), label('cancel'));
            return;
        }

        if (!this._store.active) {
            this._foot.hide();
            return;
        }
        this._foot.show();

        if (this._comboOpen) {
            add(kbd('↑↓'), label('pick'), kbd('Enter'), label('open'), spacer(),
                label(`${this._store.sessions.length} sessions`));
            return;
        }

        const note = text => this._footNote ? label(this._footNote, 'accent') : label(text);

        if (this._editing) {
            add(kbd('Enter'), label('save'), kbd('Esc'), label('discard'), spacer(),
                note('double-click a row to edit'));
            return;
        }

        add(kbd('Enter'), label('add'), kbd('Esc'), label('close & save'), spacer(),
            note('saved'));
    }

    // ── actions ──────────────────────────────────────────────────────────

    _commitDraft() {
        const text = this._addEntry.get_text();
        if (!text.trim())
            return;
        this._addEntry.set_text('');
        this._store.addTodo(text);
    }

    _onDraftKey(event) {
        if (event.get_key_symbol() !== Clutter.KEY_Escape)
            return Clutter.EVENT_PROPAGATE;
        // Escape clears what you were typing; a second Escape closes the panel
        // — which is also what saves it.
        if (this._addEntry.get_text()) {
            this._addEntry.set_text('');
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _startNewSession() {
        this._comboOpen = false;
        this._naming = {kind: 'new', id: null};
        this.render();
    }

    _commitName() {
        const text = this._nameEntry?.get_text() ?? '';
        if (!text.trim()) {
            this._cancelName();
            return;
        }
        if (this._naming.kind === 'rename')
            this._store.renameSession(this._naming.id, text);
        else
            this._store.addSession(text);
        this._naming = null;
        this.render();
        this._focusDraft();
    }

    _cancelName() {
        this._naming = null;
        this.render();
        this._focusDraft();
    }
}

/** What Copy puts on the clipboard: an imported item brings its label and
 *  its description along. */
export function copyText(todo) {
    const head = todo.ref ? `${todo.ref} — ${todo.text}` : todo.text;
    return todo.note ? `${head}\n\n${todo.note}` : head;
}

/** The footer's account of an import. */
export function importSummary({session, created, added, removed, kept}) {
    const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
    if (created) {
        const phases = session.phases.filter(p => p.title !== null).length;
        return phases
            ? `Imported ${n(added, 'todo')} in ${n(phases, 'phase')}`
            : `Imported ${n(added, 'todo')}`;
    }
    return `Updated: ${added} new, ${removed} removed, ${kept} kept`;
}

/** '<Super>t' → 'Super + T'. Shell has no Gtk to ask. */
export function formatAccel(accel) {
    if (!accel)
        return 'unset';
    const parts = [];
    const rest = accel.replace(/<([^>]+)>/g, (_m, mod) => {
        parts.push(mod.charAt(0).toUpperCase() + mod.slice(1).toLowerCase());
        return '';
    });
    if (rest)
        parts.push(rest.length === 1 ? rest.toUpperCase() : rest);
    return parts.join(' + ');
}
