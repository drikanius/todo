// Everything in the extension that can be tested without a compositor: the
// store, the age wording, and the generated stylesheet.
//
// run-tests.sh stages the lib/ modules into a temporary directory first, with
// store.js's one shell import swapped for the local EventEmitter shim — gjs
// cannot resolve resource:/// URIs outside the shell process.

import GLib from 'gi://GLib';
import {Store} from './store.js';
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
