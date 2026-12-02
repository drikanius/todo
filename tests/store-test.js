// Everything in the extension that can be tested without a compositor: the
// store, importing a list, the age wording, and the generated stylesheet.
//
// run-tests.sh stages the lib/ modules into a temporary directory first, with
// store.js's one shell import swapped for the local EventEmitter shim — gjs
// cannot resolve resource:/// URIs outside the shell process.

import GLib from 'gi://GLib';
import {Store, openCount, planProgress, phaseItems} from './store.js';
import {parsePlan, PlanError} from './plan.js';
import {age, addedAge, doneAge} from './format.js';
import {cssFor} from './css.js';
import {paletteFor} from './palette.js';

let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; print(`FAIL ${what}`); } else print(`ok   ${what}`); };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} (got ${JSON.stringify(a)})`);

// Isolate the data dir.
const tmp = GLib.dir_make_tmp('stodo-XXXXXX');
GLib.setenv('XDG_DATA_HOME', tmp, true);

const s = new Store();
eq(s.sessions.length, 0, 'starts with no sessions');
eq(s.active, null, 'no active session');

const robot = s.addSession('game robot');
s.addSession('game puzzle-war');
eq(s.sessions.map(x => x.name), ['game robot', 'game puzzle-war'], 'sessions in creation order');
eq(s.active.name, 'game puzzle-war', 'new session becomes active');

s.setActive(robot.id);
['first', 'second', 'third'].forEach(t => s.addTodo(t));
eq(s.active.open.map(t => t.text), ['third', 'second', 'first'], 'new todos land on top');

ok(s.addTodo('   ') === null, 'blank todo is refused');
eq(s.active.open.length, 3, 'blank todo did not land');

// Drag 'third' (index 0) down to index 2.
s.move('open', 0, 2);
eq(s.active.open.map(t => t.text), ['second', 'first', 'third'], 'reorder moves the row');
s.move('open', 5, 0);
eq(s.active.open.map(t => t.text), ['second', 'first', 'third'], 'out-of-range reorder is a no-op');

const second = s.active.open[0];
s.complete(second.id);
eq(s.active.open.map(t => t.text), ['first', 'third'], 'completing leaves the open list');
eq(s.active.done.map(t => t.text), ['second'], 'completing enters the done list');
ok(s.active.done[0].doneAt !== null, 'done stamps a time');

s.restore(second.id);
eq(s.active.open.map(t => t.text), ['first', 'third', 'second'], 'restore appends to open');
ok(s.active.open[2].doneAt === null, 'restore clears the done stamp');

s.toggleFlag('open', second.id);
ok(s.active.open[2].flag, 'flag toggles on');
s.setText('open', second.id, ' renamed ');
eq(s.active.open[2].text, 'renamed', 'edit trims');
s.setText('open', second.id, '  ');
eq(s.active.open[2].text, 'renamed', 'a blank edit is refused');

s.remove('open', second.id);
eq(s.active.open.map(t => t.text), ['first', 'third'], 'delete removes the row');

// Persistence: flush and reload from the same directory.
s.flush();
const path = GLib.build_filenamev([tmp, 'session-todo', 'sessions.json']);
ok(GLib.file_test(path, GLib.FileTest.EXISTS), 'sessions.json written');

const s2 = new Store();
eq(s2.sessions.map(x => x.name), ['game robot', 'game puzzle-war'], 'sessions survive a reload');
eq(s2.active.name, 'game robot', 'active session survives a reload');
eq(s2.active.open.map(t => t.text), ['first', 'third'], 'order survives a reload');

// Deleting the active session hands over to a neighbour.
s2.deleteSession(s2.active.id);
eq(s2.active.name, 'game puzzle-war', 'deleting the active session picks another');
s2.deleteSession(s2.active.id);
eq(s2.active, null, 'deleting the last session leaves none');

// A corrupt file is moved aside rather than overwritten.
GLib.file_set_contents(path, 'not json at all');
const s3 = new Store();
eq(s3.sessions.length, 0, 'corrupt file yields a blank store');
ok(GLib.file_test(`${path}.broken`, GLib.FileTest.EXISTS), 'corrupt file kept as .broken');


// ── importing a list ────────────────────────────────────────────────────

const rejects = (text, pattern, what) => {
    try {
        parsePlan(text);
        ok(false, `${what} (was accepted)`);
    } catch (e) {
        ok(e instanceof PlanError && pattern.test(e.message), `${what} (${e.message})`);
    }
};
rejects('', /empty/, 'import: empty clipboard is refused');
rejects('LT-00 Repository audit', /not JSON/, 'import: plain text is refused');
rejects('[1, 2]', /JSON object/, 'import: a bare array is refused');
rejects('{"phases": []}', /The list has no "title"/, 'import: a list needs a title');
rejects('{"title": "x"}', /no "phases" and no "items"/, 'import: a list needs phases or items');
rejects('{"title": "x", "items": [], "phases": []}', /not both/, 'import: phases and items together are refused');
rejects('{"title": "x", "items": []}', /no items/, 'import: an empty list is refused');
rejects('{"title": "x", "format": "todo/9", "items": ["a"]}', /Unknown "format"/, 'import: an unknown format is refused');
rejects('{"title": "x", "phases": [{"title": "P", "items": [{"title": "a"}, {"description": "no title"}]}]}',
    /Item 2 in “P” has no "title"/, 'import: an item without a title is named in the error');
rejects('{"title": "x", "phases": [{"items": []}]}', /Phase 1 has no "title"/, 'import: a phase without a title is named');
rejects('{"title": "x", "items": [{"id": "A", "title": "a"}, {"id": "A", "title": "b"}]}',
    /"A" is used twice/, 'import: a repeated item id is refused');
rejects('{"title": "x", "items": [{"title": "a", "done": "yes"}]}', /"done" should be true or false/,
    'import: a non-boolean done is refused');
rejects(JSON.stringify({title: 'x', items: Array.from({length: 2001}, (_, i) => `t${i}`)}),
    /more than 2000 items/, 'import: more than 2000 items is refused');
rejects(JSON.stringify({title: 'x', items: ['y'.repeat(2001)]}), /longer than 2000/,
    'import: an overlong field is refused');

const flat = parsePlan('{"title": " Groceries ", "items": ["milk", {"title": "eggs\\n x12", "priority": true}]}');
eq(flat.title, 'Groceries', 'import: titles are trimmed');
eq(flat.phases.length, 1, 'import: a list without phases is one phase');
eq(flat.phases[0].title, null, '... with no title');
eq(flat.phases[0].items.map(i => i.title), ['milk', 'eggs x12'], 'import: bare strings are titles; titles fold onto one line');
ok(flat.phases[0].items[1].flag, 'import: priority becomes the flag');
const dup = parsePlan('{"title": "x", "items": ["same", "same"]}');
eq(dup.phases[0].items.map(i => i.key), ['title:same', 'title:same#2'], 'import: repeated titles get distinct keys');

const queue = (extra = {}) => JSON.stringify({
    format: 'session-todo/1',
    id: 'prototype-queue',
    title: 'Prototype implementation queue',
    phases: [
        {title: 'Phase 0 — Project foundation', description: 'Create the technical foundation.',
            items: [
                {id: 'LT-00', title: 'Repository audit', description: 'Inspect existing files.\nPreserve research.'},
                {id: 'LT-01', title: 'Shared simulation architecture'},
                {id: 'LT-02', title: 'Deterministic simulation clock', done: true},
            ]},
        {title: 'Phase 1 — World and terrain', items: [
            {id: 'LT-05', title: 'Level data format'},
            {id: 'LT-06', title: 'Terrain collision'},
        ]},
        {title: 'Phase 2 — Done already', items: [{id: 'LT-09', title: 'Gravity', done: true}]},
    ],
    ...extra,
});

const p1 = new Store();
const plain = p1.addSession('plain');
p1.addTodo('ordinary');
const r1 = p1.importPlan(queue());
ok(r1.created && r1.added === 6, 'import: a new list makes a session (6 added)');
const plan = p1.active;
eq(plan.name, 'Prototype implementation queue', 'import: the session is named after the list and made active');
eq(plan.phases.map(ph => ph.title), ['Phase 0 — Project foundation', 'Phase 1 — World and terrain', 'Phase 2 — Done already'],
    'import: phases in order');
eq(plan.phases.map(ph => ph.folded), [false, false, true], 'import: a finished phase starts folded');
eq(plan.open.map(t => t.ref), ['LT-00', 'LT-01', 'LT-02', 'LT-05', 'LT-06', 'LT-09'], 'import: items in order, ids as labels');
eq(plan.open[0].note, 'Inspect existing files.\nPreserve research.', 'import: descriptions keep their lines');
ok(!('note' in plan.open[1]), 'import: no description, no note field');
eq(planProgress(plan), {done: 2, total: 6}, 'import: done items count as progress');
eq(openCount(plan), 4, 'import: open count leaves ticked items out');
eq(openCount(plain), 1, 'open count of an ordinary session is its open list');

const lt01 = plan.open[1];
p1.complete(lt01.id);
eq(plan.open[1].id, lt01.id, 'plan: a ticked item stays in its place');
ok(plan.open[1].doneAt !== null && plan.done.length === 0, 'plan: ticking stamps it and Done stays empty');
p1.restore(lt01.id);
ok(plan.open[1].doneAt === null, 'plan: unticking clears the stamp in place');
p1.complete(lt01.id);
p1.toggleFlag('open', plan.open[3].id);

const mine = p1.addTodo('hand added');
eq(plan.open[0].id, mine.id, 'plan: a hand-added todo goes to the top');
ok(!('phase' in mine), 'plan: ... in no phase');
eq(phaseItems(plan, null).map(t => t.text), ['hand added'], 'plan: the hand-added group');

const phase0 = plan.phases[0].id;
p1.movePhase(phase0, 0, 2);
eq(phaseItems(plan, phase0).map(t => t.ref), ['LT-01', 'LT-02', 'LT-00'], 'plan: drag moves within the phase');
eq(plan.open.map(t => t.ref ?? t.text), ['hand added', 'LT-01', 'LT-02', 'LT-00', 'LT-05', 'LT-06', 'LT-09'],
    'plan: other phases keep their slots');
p1.movePhase(phase0, 0, 9);
eq(phaseItems(plan, phase0).map(t => t.ref), ['LT-01', 'LT-02', 'LT-00'], 'plan: out-of-range move is a no-op');

p1.toggleFold(plan.phases[1].id);
ok(plan.phases[1].folded, 'plan: a phase folds');

// Everything ticked in phase 0 folds it the next time the panel opens.
phaseItems(plan, phase0).forEach(t => p1.complete(t.id));
ok(!plan.phases[0].folded, 'plan: finishing a phase does not fold it under the pointer');
p1.foldFinished();
ok(plan.phases[0].folded, 'plan: ... it starts folded next time');
p1.toggleFold(plan.phases[0].id);
p1.restore(plan.open.find(t => t.ref === 'LT-00').id);

// Re-import: LT-01 retitled, LT-06 gone, LT-07 new, a phase moved up.
const v2 = JSON.parse(queue());
v2.phases[0].items[1].title = 'Shared simulation architecture, v2';
v2.phases[1].items = [{id: 'LT-07', title: 'Mutable terrain'}, {id: 'LT-05', title: 'Level data format'}];
v2.phases.push({title: 'Phase 3 — New', items: ['loose end']});
const r2 = p1.importPlan(JSON.stringify(v2));
ok(!r2.created && r2.added === 2 && r2.removed === 1 && r2.kept === 5,
    `re-import: updates the same session (got ${JSON.stringify({...r2, session: undefined})})`);
eq(p1.sessions.filter(x => x.plan).length, 1, 're-import: no second session');
eq(plan.open.map(t => t.ref ?? t.text), ['hand added', 'LT-00', 'LT-01', 'LT-02', 'LT-07', 'LT-05', 'LT-09', 'loose end'],
    're-import: the file decides the order; hand-added stays on top');
const byRef = ref => plan.open.find(t => t.ref === ref);
eq(byRef('LT-01').text, 'Shared simulation architecture, v2', 're-import: titles follow the file');
ok(byRef('LT-01').doneAt !== null, 're-import: ticks are kept');
ok(byRef('LT-00').doneAt === null, 're-import: an unticked item stays unticked');
ok(byRef('LT-05').flag, 're-import: flags are kept');
ok(plan.phases[1].folded, 're-import: folds are kept');
ok(!plan.phases[3].folded, 're-import: a new unfinished phase starts open');

// Re-import of a file that marks something done ticks it here too.
const v3 = JSON.parse(JSON.stringify(v2));
v3.phases[0].items[0].done = true;
p1.importPlan(JSON.stringify(v3));
ok(byRef('LT-00').doneAt !== null, 're-import: done in the file ticks it');

p1.renameSession(plan.id, 'my queue');
p1.importPlan(queue({title: 'Prototype queue, renamed'}));
eq(plan.name, 'my queue', 're-import: a session you renamed keeps your name');

// A list without an id is a new session every time.
p1.importPlan('{"title": "Groceries", "items": ["milk"]}');
p1.importPlan('{"title": "Groceries", "items": ["milk"]}');
eq(p1.sessions.filter(x => x.name === 'Groceries').length, 2, 'import: a list without an id makes a new session each time');

// The plan and its fields survive a reload; ordinary todos are written as before.
p1.flush();
const p2 = new Store();
const reloaded = p2.sessions.find(x => x.plan?.id === 'prototype-queue');
ok(reloaded && reloaded.phases.length === 3, 'reload: the plan and its phases survive');
eq(reloaded.open.map(t => t.ref ?? t.text), plan.open.map(t => t.ref ?? t.text), 'reload: plan order survives');
eq(reloaded.open.find(t => t.ref === 'LT-00').note, 'Inspect existing files.\nPreserve research.', 'reload: notes survive');
ok(reloaded.phases[1].folded, 'reload: folds survive');
const ordinary = p2.sessions.find(x => x.name === 'plain').open[0];
eq(Object.keys(ordinary), ['id', 'text', 'flag', 'created', 'doneAt'], 'reload: an ordinary todo has no new fields');
p2.setActive(reloaded.id);
const lt00 = p2.active.open.find(t => t.ref === 'LT-00');
p2.restore(lt00.id);
p2.importPlan(queue());
ok(!p2.active.open.find(t => t.ref === 'LT-00').doneAt, 're-import after reload still matches by id');

// A bad paste changes nothing.
const snapshot = JSON.stringify(p2.sessions);
const activeBefore = p2.active.id;
try { p2.importPlan('{"title": "x"}'); } catch (_) {}
ok(JSON.stringify(p2.sessions) === snapshot && p2.active.id === activeBefore, 'import: a refused paste changes nothing');

// Ages.
const now = Math.floor(Date.now() / 1000);
eq(age(now), 'just now', 'age: just now');
eq(age(now - 300), '5m', 'age: minutes');
eq(age(now - 7200), '2h', 'age: hours');
eq(age(now - 2 * 86400), '2d', 'age: days');
eq(age(now - 14 * 86400), '2w', 'age: weeks');
eq(addedAge(now), 'added just now', 'addedAge: just now');
eq(addedAge(now - 7200), 'added 2h ago', 'addedAge: hours');
eq(doneAge(now - 30), 'done just now', 'doneAge: just now');
eq(doneAge(null), 'done', 'doneAge: never');

// The generated stylesheet resolves every token.
for (const name of ['dark', 'light']) {
    const css = cssFor(paletteFor(name), {compact: false});
    ok(!css.includes('undefined'), `${name} css has no undefined tokens`);
    ok(!css.includes('var('), `${name} css has no var()`);
    ok(!css.includes('color-mix'), `${name} css has no color-mix()`);
    ok(css.split('{').length === css.split('}').length, `${name} css braces balance`);
}

print(fails ? `\n${fails} FAILED` : '\nall passed');
imports.system.exit(fails ? 1 : 0);
