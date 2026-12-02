// Sessions and their todos, on disk.
//
// dconf holds the settings; the lists live in a JSON file, because they are
// ordered, unbounded, and the whole point of the drag handle is that the order
// is data. One file keeps "close the panel and it is saved" true even if the
// shell is restarted a second later.
//
//   ~/.local/share/session-todo/sessions.json
//
// A session is either ordinary — `open` and `done`, ticking moves a todo from
// one to the other — or a *plan*, imported from a pasted list (see plan.js).
// A plan also has `phases`, and its `open` holds every item in plan order,
// ticked or not: a tick only stamps `doneAt`, because where an item sits in
// the plan is the point of it. Its `done` stays empty. In a plan, each item
// names its phase; one with no phase was added by hand and is never touched by
// a re-import.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';

import {parsePlan} from './plan.js';

const VERSION = 1;
const SAVE_DELAY_MS = 400;

function uid() {
    return Math.random().toString(36).slice(2, 10);
}

function now() {
    return Math.floor(Date.now() / 1000);
}

/** Fields a todo only has when it came from an imported list. */
const PLAN_FIELDS = ['ref', 'note', 'phase', 'key'];

/** What is still to do: the badge, the session menu, the combo all count it. */
export function openCount(session) {
    if (!session)
        return 0;
    return session.plan ? session.open.filter(t => !t.doneAt).length : session.open.length;
}

/** How far through a plan: {done, total}. */
export function planProgress(session) {
    const total = session?.open.length ?? 0;
    const done = session?.open.filter(t => t.doneAt).length ?? 0;
    return {done, total};
}

/** A plan's items in one phase, in order; `null` is the hand-added group. */
export function phaseItems(session, phaseId) {
    return session.open.filter(t => (t.phase ?? null) === phaseId);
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

        out.sessions = data.sessions.map(s => this._session(s));
        out.activeId = out.sessions.some(s => s.id === data.activeId)
            ? data.activeId
            : out.sessions[0]?.id ?? null;
        return out;
    }

    _session(s) {
        const session = {
            id: s.id || uid(),
            name: String(s.name ?? 'session'),
            created: s.created ?? now(),
            open: (s.open ?? []).map(t => this._todo(t)),
            done: (s.done ?? []).map(t => this._todo(t)),
        };
        if (!s.plan || typeof s.plan !== 'object')
            return session;

        session.plan = {id: s.plan.id ?? null, title: String(s.plan.title ?? session.name)};
        session.phases = (Array.isArray(s.phases) ? s.phases : []).map(p => ({
            id: p.id || uid(),
            key: p.key ?? null,
            title: p.title ?? null,
            note: p.note ?? null,
            folded: !!p.folded,
        }));
        // Nothing moves in a plan, so anything found in `done` belongs back in
        // the one list; an item whose phase has gone joins the hand-added ones.
        session.open.push(...session.done);
        session.done = [];
        const phases = new Set(session.phases.map(p => p.id));
        for (const t of session.open) {
            if (t.phase !== undefined && !phases.has(t.phase)) {
                delete t.phase;
                delete t.key;
            }
        }
        return session;
    }

    _todo(t) {
        const todo = {
            id: t.id || uid(),
            text: String(t.text ?? ''),
            flag: !!t.flag,
            created: t.created ?? now(),
            doneAt: t.doneAt ?? null,
        };
        // Only present when set, so an ordinary todo is written as it always was.
        for (const field of PLAN_FIELDS) {
            if (t[field] !== undefined && t[field] !== null)
                todo[field] = String(t[field]);
        }
        return todo;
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
        if (s.plan) {
            if (s.open[i].doneAt)
                return;
            s.open[i].doneAt = now();
            this._touch();
            return;
        }
        const [todo] = s.open.splice(i, 1);
        todo.doneAt = now();
        s.done.unshift(todo);
        this._touch();
    }

    restore(id) {
        const s = this.active;
        if (s?.plan) {
            const todo = s.open.find(t => t.id === id);
            if (!todo?.doneAt)
                return;
            todo.doneAt = null;
            this._touch();
            return;
        }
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

    // ── plans ────────────────────────────────────────────────────────────

    /** Move one item within its phase of the active plan. Indices count only
     *  that phase's items; the phase keeps the slots it had in the list. */
    movePhase(phaseId, from, to) {
        const s = this.active;
        if (!s?.plan || from === to)
            return;
        const members = phaseItems(s, phaseId);
        if (from < 0 || from >= members.length || to < 0 || to >= members.length)
            return;
        members.splice(to, 0, members.splice(from, 1)[0]);
        let k = 0;
        s.open = s.open.map(t => (t.phase ?? null) === phaseId ? members[k++] : t);
        this._touch();
    }

    toggleFold(phaseId) {
        const phase = this.active?.phases?.find(p => p.id === phaseId);
        if (!phase)
            return;
        phase.folded = !phase.folded;
        this._touch();
    }

    /** Finished phases start folded: called as the panel opens. */
    foldFinished() {
        const s = this.active;
        if (!s?.plan)
            return;
        let changed = false;
        for (const phase of s.phases) {
            if (!phase.folded && this._finished(s, phase.id)) {
                phase.folded = true;
                changed = true;
            }
        }
        if (changed)
            this._touch();
    }

    _finished(session, phaseId) {
        const items = phaseItems(session, phaseId);
        return items.length > 0 && items.every(t => t.doneAt);
    }

    /**
     * Import a pasted list (see plan.js for the format) and make it the
     * active session. A list whose "id" matches a plan already here updates
     * that session instead of making a second one.
     *
     * @returns {{session, created: boolean, added: number, removed: number,
     *   kept: number}}
     * @throws {PlanError} when the text is not a list; nothing is changed then
     */
    importPlan(text) {
        const plan = parsePlan(text);
        const existing = plan.id === null ? null
            : this._data.sessions.find(s => s.plan?.id === plan.id) ?? null;
        const result = existing ? this._mergePlan(existing, plan) : this._newPlan(plan);
        this._data.activeId = result.session.id;
        this._touch();
        return result;
    }

    _newPlan(plan) {
        const session = {
            id: uid(),
            name: plan.title,
            created: now(),
            open: [],
            done: [],
            plan: {id: plan.id, title: plan.title},
            phases: [],
        };
        for (const p of plan.phases) {
            const phase = {id: uid(), key: p.key, title: p.title, note: p.note, folded: false};
            session.phases.push(phase);
            p.items.forEach(item => session.open.push(this._planTodo(item, phase.id)));
            phase.folded = this._finished(session, phase.id);
        }
        this._data.sessions.push(session);
        return {session, created: true, added: plan.count, removed: 0, kept: 0};
    }

    /** The file decides which phases and items there are and their order;
     *  what was done here — ticks, flags, folds, hand-added todos — stays. An
     *  item counts as done if it was ticked here or the file says so. */
    _mergePlan(session, plan) {
        const oldPhases = new Map(session.phases.map(p => [p.key, p]));
        const byKey = new Map();
        const handAdded = [];
        let before = 0;
        for (const t of session.open) {
            if (t.phase !== undefined && t.key !== undefined) {
                before++;
                if (!byKey.has(t.key))
                    byKey.set(t.key, t);
            } else {
                handAdded.push(t);
            }
        }

        const phases = [];
        const items = [];
        let added = 0, kept = 0;
        for (const p of plan.phases) {
            const old = oldPhases.get(p.key);
            const phase = {id: old?.id ?? uid(), key: p.key, title: p.title, note: p.note,
                folded: old?.folded ?? false};
            phases.push(phase);
            for (const item of p.items) {
                const todo = byKey.get(item.key);
                if (!todo) {
                    items.push(this._planTodo(item, phase.id));
                    added++;
                    continue;
                }
                byKey.delete(item.key);
                todo.text = item.title;
                todo.phase = phase.id;
                setOptional(todo, 'ref', item.ref);
                setOptional(todo, 'note', item.note);
                if (item.done && !todo.doneAt)
                    todo.doneAt = now();
                if (item.flag)
                    todo.flag = true;
                items.push(todo);
                kept++;
            }
        }

        // A renamed session keeps its name; one still called what the list
        // was called follows the list.
        if (session.name === session.plan.title)
            session.name = plan.title;
        session.plan = {id: plan.id, title: plan.title};
        session.open = [...handAdded, ...items];
        session.done = [];
        session.phases = phases;
        for (const phase of phases) {
            if (!oldPhases.has(phase.key))
                phase.folded = this._finished(session, phase.id);
        }
        return {session, created: false, added, removed: before - kept, kept};
    }

    _planTodo(item, phaseId) {
        const todo = {
            id: uid(),
            text: item.title,
            flag: item.flag,
            created: now(),
            doneAt: item.done ? now() : null,
            phase: phaseId,
            key: item.key,
        };
        setOptional(todo, 'ref', item.ref);
        setOptional(todo, 'note', item.note);
        return todo;
    }
}

function setOptional(obj, field, value) {
    if (value === null || value === undefined)
        delete obj[field];
    else
        obj[field] = value;
}
