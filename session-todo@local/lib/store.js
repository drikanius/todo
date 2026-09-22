// Sessions and their todos, on disk.
//
// dconf holds the settings; the lists live in a JSON file, because they are
// ordered, unbounded, and the whole point of the drag handle is that the order
// is data. One file keeps "close the panel and it is saved" true even if the
// shell is restarted a second later.
//
//   ~/.local/share/session-todo/sessions.json

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';

const VERSION = 1;
const SAVE_DELAY_MS = 400;

function uid() {
    return Math.random().toString(36).slice(2, 10);
}

function now() {
    return Math.floor(Date.now() / 1000);
}

export class Store extends Signals.EventEmitter {
    constructor() {
        super();

        this._dir = Gio.File.new_for_path(
            GLib.build_filenamev([GLib.get_user_data_dir(), 'session-todo']));
        this._file = this._dir.get_child('sessions.json');

        this._saveId = 0;
        this._data = this._read();
    }

    destroy() {
        this.flush();
    }

    // ── reading and writing ──────────────────────────────────────────────

    _blank() {
        return {version: VERSION, activeId: null, sessions: []};
    }

    _read() {
        let raw;
        try {
            const [ok, bytes] = this._file.load_contents(null);
            if (!ok)
                return this._blank();
            raw = new TextDecoder().decode(bytes);
        } catch (e) {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                logError(e, 'session-todo: could not read sessions.json');
            return this._blank();
        }

        try {
            return this._migrate(JSON.parse(raw));
        } catch (e) {
            // A corrupt file is worth keeping a copy of rather than silently
            // starting over on top of it.
            logError(e, 'session-todo: sessions.json is not valid JSON');
            try {
                this._file.move(this._dir.get_child('sessions.json.broken'),
                    Gio.FileCopyFlags.OVERWRITE, null, null);
            } catch (_) {}
            return this._blank();
        }
    }

    _migrate(data) {
        const out = this._blank();
        if (!data || !Array.isArray(data.sessions))
            return out;

        out.sessions = data.sessions.map(s => ({
            id: s.id || uid(),
            name: String(s.name ?? 'session'),
            created: s.created ?? now(),
            open: (s.open ?? []).map(t => this._todo(t)),
            done: (s.done ?? []).map(t => this._todo(t)),
        }));
        out.activeId = out.sessions.some(s => s.id === data.activeId)
            ? data.activeId
            : out.sessions[0]?.id ?? null;
        return out;
    }

    _todo(t) {
        return {
            id: t.id || uid(),
            text: String(t.text ?? ''),
            flag: !!t.flag,
            created: t.created ?? now(),
            doneAt: t.doneAt ?? null,
        };
    }

    /** Coalesce the bursts — a drag emits a change per row crossed. */
    _touch() {
        this.emit('changed');
        if (this._saveId)
            return;
        this._saveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SAVE_DELAY_MS, () => {
            this._saveId = 0;
            this._write();
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Write anything still pending. Called when the panel closes. */
    flush() {
        if (!this._saveId)
            return;
        GLib.source_remove(this._saveId);
        this._saveId = 0;
        this._write();
    }

    _write() {
        try {
            if (!this._dir.query_exists(null))
                this._dir.make_directory_with_parents(null);
            this._file.replace_contents(
                new TextEncoder().encode(`${JSON.stringify(this._data, null, 2)}\n`),
                null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
            this.emit('saved');
        } catch (e) {
            logError(e, 'session-todo: could not save sessions.json');
        }
    }

    // ── sessions ─────────────────────────────────────────────────────────

    get sessions() {
        return this._data.sessions;
    }

    get active() {
        return this._data.sessions.find(s => s.id === this._data.activeId) ?? null;
    }

    setActive(id) {
        if (this._data.activeId === id)
            return;
        this._data.activeId = id;
        this._touch();
    }

    addSession(name) {
        const session = {id: uid(), name: name.trim() || 'session', created: now(), open: [], done: []};
        this._data.sessions.push(session);
        this._data.activeId = session.id;
        this._touch();
        return session;
    }

    renameSession(id, name) {
        const s = this._data.sessions.find(x => x.id === id);
        if (!s || !name.trim() || s.name === name.trim())
            return;
        s.name = name.trim();
        this._touch();
    }

    deleteSession(id) {
        const i = this._data.sessions.findIndex(x => x.id === id);
        if (i < 0)
            return;
        this._data.sessions.splice(i, 1);
        if (this._data.activeId === id) {
            const next = this._data.sessions[Math.min(i, this._data.sessions.length - 1)];
            this._data.activeId = next?.id ?? null;
        }
        this._touch();
    }

    // ── todos ────────────────────────────────────────────────────────────

    /** New todos land at the top: the last thing you thought of is the thing
     *  you opened the panel to write down. */
    addTodo(text) {
        const s = this.active;
        if (!s || !text.trim())
            return null;
        const todo = {id: uid(), text: text.trim(), flag: false, created: now(), doneAt: null};
        s.open.unshift(todo);
        this._touch();
        return todo;
    }

    complete(id) {
        const s = this.active;
        const i = s?.open.findIndex(t => t.id === id) ?? -1;
        if (i < 0)
            return;
        const [todo] = s.open.splice(i, 1);
        todo.doneAt = now();
        s.done.unshift(todo);
        this._touch();
    }

    restore(id) {
        const s = this.active;
        const i = s?.done.findIndex(t => t.id === id) ?? -1;
        if (i < 0)
            return;
        const [todo] = s.done.splice(i, 1);
        todo.doneAt = null;
        s.open.push(todo);
        this._touch();
    }

    remove(list, id) {
        const s = this.active;
        const i = s?.[list].findIndex(t => t.id === id) ?? -1;
        if (i < 0)
            return;
        s[list].splice(i, 1);
        this._touch();
    }

    setText(list, id, text) {
        const s = this.active;
        const todo = s?.[list].find(t => t.id === id);
        if (!todo || !text.trim() || todo.text === text.trim())
            return;
        todo.text = text.trim();
        this._touch();
    }

    toggleFlag(list, id) {
        const s = this.active;
        const todo = s?.[list].find(t => t.id === id);
        if (!todo)
            return;
        todo.flag = !todo.flag;
        this._touch();
    }

    /** Move one row within its own list. The drag commits through here. */
    move(list, from, to) {
        const s = this.active;
        if (!s || from === to)
            return;
        const items = s[list];
        if (from < 0 || from >= items.length || to < 0 || to >= items.length)
            return;
        items.splice(to, 0, items.splice(from, 1)[0]);
        this._touch();
    }
}
