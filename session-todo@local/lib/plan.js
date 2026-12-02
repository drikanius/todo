// Lists to import: the JSON format, checked and normalised.
//
// A list is pasted into the panel from the clipboard and lands in the store as
// a *plan* session (see store.js): phases with headers and a running count,
// where ticking an item leaves it in its place. This file only reads the text.
// It knows nothing about sessions, so it can be tested on its own.
//
//   {
//     "format": "session-todo/1",                    optional
//     "id": "prototype-queue",                       optional
//     "title": "Prototype implementation queue",
//     "phases": [
//       {
//         "id": "phase-0",                           optional
//         "title": "Phase 0 — Project foundation",
//         "description": "Create the technical foundation…",   optional
//         "items": [
//           {
//             "id": "LT-00",                         optional
//             "title": "Repository audit and implementation bootstrap",
//             "description": "Inspect existing files…",        optional
//             "done": false,                         optional
//             "priority": false                      optional
//           }
//         ]
//       }
//     ]
//   }
//
// A list without phases has "items" at the top level instead of "phases". An
// item may also be a bare string, which is its title.
//
// The list's "id" is what makes pasting a newer version update the session it
// came from rather than making a second one; an item's "id" is the label on its
// row and what re-importing matches it by.

export const FORMAT = 'session-todo/1';
export const MAX_ITEMS = 2000;
export const MAX_PHASES = 200;
export const MAX_FIELD = 2000;
export const MAX_ID = 200;
export const MAX_INPUT = 2 * 1024 * 1024;

/** Something wrong with the pasted text. The message is for the footer. */
export class PlanError extends Error {
    constructor(message) {
        super(message);
        this.name = 'PlanError';
    }
}

/**
 * Read a pasted list.
 *
 * @param {string} text the clipboard's contents
 * @returns {{id: ?string, title: string, phases: object[], count: number}}
 *   phases are {key, title, note, items}; a list without phases comes back as
 *   one phase whose title is null. Items are {key, ref, title, note, done, flag}.
 *   `key` is what re-importing matches on: the id if there is one, the title
 *   otherwise.
 * @throws {PlanError}
 */
export function parsePlan(text) {
    if (typeof text !== 'string' || !text.trim())
        throw new PlanError('The clipboard is empty — copy the JSON list first');
    if (text.length > MAX_INPUT)
        throw new PlanError('The clipboard holds more than 2 MB, which is too much for one list');

    let data;
    try {
        data = JSON.parse(text);
    } catch (e) {
        throw new PlanError(`The clipboard is not JSON: ${e.message}`);
    }
    if (!isObject(data))
        throw new PlanError('Expected a JSON object with a "title" and "phases" or "items"');

    if (data.format !== undefined && data.format !== FORMAT)
        throw new PlanError(`Unknown "format" ${JSON.stringify(data.format)}, expected "${FORMAT}"`);

    const title = text_(data.title, 'The list', 'title', {required: true, oneLine: true});
    const id = ident(data.id, 'The list');

    const hasPhases = data.phases !== undefined && data.phases !== null;
    const hasItems = data.items !== undefined && data.items !== null;
    if (hasPhases && hasItems)
        throw new PlanError('Use either "phases" or "items" at the top, not both');
    if (!hasPhases && !hasItems)
        throw new PlanError('The list has no "phases" and no "items"');

    let rawPhases;
    if (hasPhases) {
        if (!Array.isArray(data.phases))
            throw new PlanError('"phases" should be a list');
        if (data.phases.length > MAX_PHASES)
            throw new PlanError(`The list has more than ${MAX_PHASES} phases`);
        rawPhases = data.phases;
    } else {
        if (!Array.isArray(data.items))
            throw new PlanError('"items" should be a list');
        rawPhases = null;
    }

    const phaseKeys = new Keys();
    const itemKeys = new Keys();
    const ids = new Set();
    let count = 0;

    const readItems = (raw, where) => {
        count += raw.length;
        if (count > MAX_ITEMS)
            throw new PlanError(`The list has more than ${MAX_ITEMS} items`);
        return raw.map((item, i) => {
            const at = `Item ${i + 1}${where}`;
            if (typeof item === 'string')
                item = {title: item};
            if (!isObject(item))
                throw new PlanError(`${at} should be an object or a string`);

            const ref = ident(item.id, at);
            if (ref !== null) {
                if (ids.has(ref))
                    throw new PlanError(`Item id "${ref}" is used twice`);
                ids.add(ref);
            }
            const itemTitle = text_(item.title, at, 'title', {required: true, oneLine: true});
            return {
                key: itemKeys.make(ref !== null ? `id:${ref}` : `title:${itemTitle}`),
                ref,
                title: itemTitle,
                note: text_(item.description, at, 'description'),
                done: bool(item.done, at, 'done'),
                flag: bool(item.priority, at, 'priority'),
            };
        });
    };

    let phases;
    if (rawPhases) {
        const phaseIds = new Set();
        phases = rawPhases.map((phase, i) => {
            const at = `Phase ${i + 1}`;
            if (!isObject(phase))
                throw new PlanError(`${at} should be an object`);
            const phaseId = ident(phase.id, at);
            if (phaseId !== null) {
                if (phaseIds.has(phaseId))
                    throw new PlanError(`Phase id "${phaseId}" is used twice`);
                phaseIds.add(phaseId);
            }
            const phaseTitle = text_(phase.title, at, 'title', {required: true, oneLine: true});
            const items = phase.items ?? [];
            if (!Array.isArray(items))
                throw new PlanError(`"items" in ${quote(phaseTitle)} should be a list`);
            return {
                key: phaseKeys.make(phaseId !== null ? `id:${phaseId}` : `title:${phaseTitle}`),
                title: phaseTitle,
                note: text_(phase.description, at, 'description'),
                items: readItems(items, ` in ${quote(phaseTitle)}`),
            };
        });
    } else {
        phases = [{key: 'items', title: null, note: null, items: readItems(data.items, '')}];
    }

    if (count === 0)
        throw new PlanError('The list has no items');

    return {id, title, phases, count};
}

/** Keys are unique within a list; a repeated title gets "#2", "#3"… so two
 *  items called the same thing still match the right one on re-import. */
class Keys {
    constructor() {
        this._seen = new Map();
    }

    make(base) {
        const n = (this._seen.get(base) ?? 0) + 1;
        this._seen.set(base, n);
        return n === 1 ? base : `${base}#${n}`;
    }
}

function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function quote(s) {
    return `“${s.length > 40 ? `${s.slice(0, 39)}…` : s}”`;
}

/** A text field. Titles are folded onto one line: a row has one line. */
function text_(value, where, name, {required = false, oneLine = false} = {}) {
    if (value === undefined || value === null) {
        if (required)
            throw new PlanError(`${where} has no "${name}"`);
        return null;
    }
    if (typeof value !== 'string')
        throw new PlanError(`${where}: "${name}" should be text`);
    let s = oneLine ? value.replace(/\s+/g, ' ').trim() : value.replace(/\r\n?/g, '\n').trim();
    if (!s) {
        if (required)
            throw new PlanError(`${where} has an empty "${name}"`);
        return null;
    }
    if (s.length > MAX_FIELD)
        throw new PlanError(`${where}: "${name}" is longer than ${MAX_FIELD} characters`);
    return s;
}

function ident(value, where) {
    if (value === undefined || value === null)
        return null;
    if (typeof value !== 'string' && typeof value !== 'number')
        throw new PlanError(`${where}: "id" should be text or a number`);
    const s = String(value).trim();
    if (s.length > MAX_ID)
        throw new PlanError(`${where}: "id" is longer than ${MAX_ID} characters`);
    return s || null;
}

function bool(value, where, name) {
    if (value === undefined || value === null)
        return false;
    if (typeof value !== 'boolean')
        throw new PlanError(`${where}: "${name}" should be true or false`);
    return value;
}
