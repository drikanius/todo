# Session Todos

A GNOME Shell panel indicator that keeps one todo list per *session* — `game
robot`, `game puzzle-war`, `eval pdf` — so the thing you are working on has its
own list and nothing else is in the way.

Open it, write the thing you would otherwise forget, close it. Closing saves.

![the popup](docs/session-todos.png)

## What it does

- **Sessions.** A combo at the top switches between them; each keeps its own
  Todo and Done lists. Create, rename and delete from the same menu.
- **Quick add.** The entry is focused the moment the panel opens. Type, press
  Enter, the todo lands at the top of the list.
- **Check off.** The round button on the left of a row moves it to Done.
- **Back to Todo.** The ↺ button on a Done row moves it back.
- **Drag to reorder.** Grab a row and move it; the slot follows the pointer and
  the order is saved on drop. Works in both lists.
- **Edit.** Double-click a row to rewrite it, flag it as priority, or save.
- **Read in full.** A long todo is cut to one line; the ⤢ button on a row
  opens it on a card over the panel, wrapped and scrollable. Esc, ✕ or a
  click outside the card closes it.
- **Copy.** The ⧉ button on a row (or on the card, or Ctrl+C there) puts the
  todo's text on the clipboard; it shows a check for a moment.
- **Import a list.** Copy a list in the JSON format below, open the session
  menu, choose *Import from clipboard*. It becomes a session with phases and
  a progress bar; see [Importing a list](#importing-a-list).
- **Esc** closes the innermost thing first — a drag (the row goes back), the
  card, an edit, a session being named, then the draft — and only then the
  panel.
- **Dark and light.** Settings → Theme: Dark, Light, or follow the desktop.
- **Super+Alt+T** opens and closes the panel. Rebind it in the preferences window.

## Install

```sh
./install.sh
```

Then click the check-square icon in the top bar. On Wayland a brand-new
extension sometimes needs a log-out and back in before the shell sees it; on
X11, `Alt+F2`, `r`, `Enter`.

```sh
./install.sh --uninstall     # leaves your todos on disk
```

## Importing a list

A longer piece of work — an implementation plan, a release checklist — can be
pasted in whole instead of typed a line at a time. Copy the JSON, open the
session menu, choose **Import from clipboard**. (With no sessions yet, the
button is on the empty panel.)

```json
{
  "format": "session-todo/1",
  "id": "prototype-queue",
  "title": "Prototype implementation queue",
  "phases": [
    {
      "title": "Phase 0 — Project foundation",
      "description": "Create the technical foundation without duplicating the existing research.",
      "items": [
        { "id": "LT-00", "title": "Repository audit and implementation bootstrap",
          "description": "Inspect existing files, preserve research and establish the Godot project." },
        { "id": "LT-01", "title": "Shared simulation architecture", "done": true, "priority": true }
      ]
    }
  ]
}
```

- Only the titles are required: the list's, each phase's, each item's.
- A list without phases has `"items": [...]` at the top instead of `"phases"`.
  An item can also be a bare string, which is its title.
- An item's `id` is the small label on its row (`LT-00`). `description` is the
  dimmed second line, and in full on the ⤢ card. Copy takes label, title and
  description together.
- `done` and `priority` are optional; both default to `false`.
- Up to 2000 items, 2000 characters a field. A paste that is not a list
  changes nothing; the footer says what is wrong with it.

The session it becomes is a little different from one you type into:

- A progress bar on top, and a header per phase with its count. Click a
  header to fold the phase; a finished phase starts folded next time.
- Ticking an item leaves it where it is, dimmed. Click the check again to
  untick it. There is no Done section.
- Rows drag within their phase. Todos typed into the panel go into an
  **Added** group at the top.

**Pasting a newer version.** Paste a list whose `id` matches one already here
and it updates that session instead of making a second one. The file decides
which phases and items there are and in what order, and their titles and
descriptions. What you did here stays: ticks, flags, folded phases, and the
Added group. An item is matched by its `id` (or its title, when it has none),
counts as done if you ticked it *or* the file says `done`, and is removed if
the file no longer has it; one you deleted here comes back if the file still
has it. A list without an `id` makes a new session every time.

[`docs/import-example.json`](docs/import-example.json) is a complete example.
To get a plan in this shape from a chat, paste the format above and ask for
the plan "as JSON in this format".

## Where things are kept

| What | Where |
| --- | --- |
| Sessions and todos | `~/.local/share/session-todo/sessions.json` |
| Settings | dconf, `/org/gnome/shell/extensions/session-todo/` |

The lists are a plain JSON file rather than dconf because order is data — the
whole point of the drag handle — and the lists are unbounded. It is written
shortly after every change and flushed when the panel closes, so "close it and
it's saved" is true even if the shell dies a second later. A file that fails to
parse is moved to `sessions.json.broken` instead of being overwritten.

## Layout

```
session-todo@local/
  extension.js        enable/disable, the keybinding, theme loading
  prefs.js            the preferences window (libadwaita)
  lib/
    palette.js        Nocturne tokens — the dark and light blocks
    css.js            every rule, generated against one palette
    store.js          sessions.json: read, mutate, write; importing a list
    plan.js           the import format: read, check, normalise
    format.js         "2d", "done yesterday"
    icons.js          the Phosphor glyphs
    widgets.js        the small St pieces: toggle, segmented, icon button
    reorder.js        drag-to-reorder
    popup.js          the popover
    indicator.js      the top-bar button and its badge
  icons/              Phosphor regular, MIT (icons/LICENSE)
  schemas/            the GSettings schema
dev/preview.sh        boot a headless test shell and screenshot the popup
tests/                what can be tested without a compositor
```

### On the styling

St's CSS is a subset — no custom properties, no `color-mix()`, no `calc()`, one
shadow per rule. So the rules cannot name tokens the way the design system's
`styles.css` does. Instead `css.js` holds the rules once and interpolates them
against a palette from `palette.js`; switching theme regenerates the same text
against the other block and reloads it. That is the arrangement
`hexhound/aia` uses (`src/ui/style.css` + `src/ui/theme.rs`), for the same
reason: a second copy of every rule is a second place for them to drift.

## Development

A new extension is only picked up when the shell starts, and on Wayland the
running shell cannot be restarted — so looking at a change normally means
logging out. `dev/preview.sh` boots a *second*, headless gnome-shell on a
private bus instead, opens the panel, and writes a screenshot:

```sh
dev/preview.sh /tmp/shot.png
dev/preview.sh /tmp/shot.png 'view._comboOpen = true; view.render();'
dev/preview.sh /tmp/shot.png 'view._mode = "settings"; view.render();'
```

The second argument is evaluated inside the extension with `view`, `store` and
`Main` in scope, which is also how the drag was tested:

```sh
dev/preview.sh /tmp/drag.png '
  const box = view._openList, row = box.get_children()[1];
  const [x, y] = row.get_transformed_position();
  view._reorder.press({row, listBox: box, list: "open", index: 1}, x + 12, y + 12);
  view._reorder.motion(x + 12, y + 132);'
```

The store, the import format, the age wording and the generated stylesheet
have real tests:

```sh
./run-tests.sh
```

Otherwise:

```sh
./install.sh                               # reinstall
gnome-extensions prefs session-todo@local  # preferences window
```
