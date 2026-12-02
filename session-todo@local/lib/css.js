// The popup's stylesheet, generated against one palette.
//
// St's CSS has no custom properties, so the rules cannot refer to tokens the
// way the design system's styles.css does. Instead the rules are written once
// here and interpolated against a palette from palette.js — switching theme
// reloads this same text with the other token block, which is exactly how
// aia's style.css + theme.rs pair works.
//
// St subset notes, for whoever edits this next:
//   · no flexbox — StBoxLayout does the laying out, `spacing` is the gap
//   · no calc(), no color-mix() — palette.js resolves those at generation time
//   · one box-shadow per rule, no comma lists
//   · gradients are background-gradient-start/end + -direction, no stops
//   · no letter-spacing and no text-transform — uppercase happens in JS

import {alpha, mix} from './palette.js';

export function cssFor(p, {compact = false} = {}) {
    // Row rhythm is the one thing the compact setting moves.
    const rowPad = compact ? '3px 6px 3px 2px' : '6px 6px 6px 2px';
    const scrollMax = compact ? '400px' : '430px';

    return `
/* ── panel indicator ─────────────────────────────────────────────────── */

.stodo-indicator {
  spacing: 5px;
  padding: 2px 7px;
  border-radius: 6px;
}
.stodo-indicator.on {
  background-color: ${alpha(p.accent, 18)};
  color: ${p.accentSoft};
}
.stodo-indicator StIcon { icon-size: 16px; }
.stodo-badge {
  font-size: 10px;
  font-weight: 600;
  background-color: ${p.accent};
  color: ${p.onAccent};
  border-radius: 99px;
  padding: 0 4px;
  min-width: 14px;
  height: 15px;
  text-align: center;
}

/* ── the popup itself ────────────────────────────────────────────────── */

/* The boxpointer paints the ground and the nub, so the content box stays
   transparent — otherwise the two backgrounds fight at the rounded corners. */
.stodo-boxpointer {
  -arrow-base: 18px;
  -arrow-rise: 8px;
  -arrow-border-radius: 14px;
  -arrow-border-width: 1px;
  -arrow-border-color: ${p.name === 'dark' ? p.neutral500 : alpha(p.text, 14)};
  -arrow-background-color: ${p.bg};
}
.stodo-pop {
  width: 470px;
  padding: 0;
  background-color: transparent;
  border: none;
  box-shadow: none;
  color: ${p.text};
}

/* ── header: the session combo and the gear ──────────────────────────── */

.stodo-head { padding: 10px 10px 8px; spacing: 6px; }
.stodo-combo {
  padding: 6px 10px;
  border-radius: 8px;
  /* Set on the combo itself for the naming variant, which is a box rather
     than a button, and on the content box for the button variant. */
  spacing: 8px;
  background-color: ${p.surface};
  border: 1px solid ${p.name === 'dark' ? p.neutral800 : alpha(p.text, 10)};
  color: ${p.text};
  font-size: 15px;
  font-weight: 500;
}
/* St.Button is an StBin: spacing has to go on the box it wraps, not on the
   button itself, or the icon ends up flush against the label. */
.stodo-combo StBoxLayout { spacing: 8px; }
.stodo-combo:hover { background-color: ${mix(p.text, 9, p.surface)}; }
.stodo-combo:focus { border: 1px solid ${p.accent}; }
.stodo-combo.naming {
  background-color: ${p.bg};
  border: 1px solid ${p.accent};
}
.stodo-combo.idle { color: ${p.neutral500}; }
.stodo-combo .lead { icon-size: 16px; color: ${p.accent}; }
.stodo-combo.idle .lead { color: ${p.neutral500}; }
.stodo-combo .caret { icon-size: 14px; color: ${p.neutral500}; }
.stodo-combo .caret.open { color: ${p.accent}; }
.stodo-name-entry {
  background-color: transparent;
  border: none;
  padding: 0;
  font-size: 15px;
  font-weight: 500;
  color: ${p.text};
  caret-color: ${p.accent};
}
.stodo-name-entry StLabel.hint-text { color: ${p.neutral600}; }
.stodo-title { font-size: 15px; font-weight: 500; color: ${p.text}; }
.stodo-hint-line { padding: 0 14px 4px; font-size: 12px; color: ${p.neutral500}; }

/* Round icon buttons, used everywhere a row needs an action. */
.stodo-ib {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  color: ${p.neutral500};
}
.stodo-ib StIcon { icon-size: 16px; }
.stodo-ib.sm StIcon { icon-size: 14px; }
.stodo-ib.xs { width: 22px; height: 22px; }
.stodo-ib.xs StIcon { icon-size: 13px; }
.stodo-ib:hover { background-color: ${alpha(p.text, 9)}; color: ${p.text}; }
.stodo-ib:focus { background-color: ${alpha(p.text, 9)}; color: ${p.text}; }
.stodo-ib.acc:hover { background-color: ${alpha(p.accent, 14)}; color: ${p.accent}; }
.stodo-ib.acc:focus { background-color: ${alpha(p.accent, 14)}; color: ${p.accent}; }
.stodo-ib.on { color: ${p.accent}; }
/* A row's actions sit shoulder to shoulder: what they take, the text loses. */
.stodo-acts { spacing: 0; }
.stodo-ib.act { width: 26px; height: 26px; border-radius: 6px; }
.stodo-ib.act StIcon { icon-size: 14px; }
.stodo-ib.copied, .stodo-ib.copied:hover, .stodo-ib.copied:focus { color: ${p.accent}; }

/* ── quick add ───────────────────────────────────────────────────────── */

.stodo-addrow {
  margin: 0 10px 6px;
  padding: 7px 10px;
  border-radius: 8px;
  spacing: 8px;
  border: 1px solid ${p.divider};
}
.stodo-addrow.focus { border: 1px solid ${p.accent}; }
.stodo-addrow StIcon { icon-size: 15px; color: ${p.accent}; }
.stodo-addin {
  background-color: transparent;
  border: none;
  padding: 0;
  font-size: 14px;
  color: ${p.text};
  caret-color: ${p.accent};
}
.stodo-addin:focus { box-shadow: none; background-color: transparent; }
.stodo-addin StLabel.hint-text { color: ${p.neutral600}; }

/* ── todo rows ───────────────────────────────────────────────────────── */

.stodo-scroll { max-height: ${scrollMax}; }
.stodo-list { padding: 2px 8px 4px; spacing: 1px; }
.stodo-row { padding: ${rowPad}; border-radius: 8px; spacing: 8px; }
.stodo-row:hover { background-color: ${alpha(p.text, 5)}; }
.stodo-row.editing {
  background-color: ${p.surface};
  border: 1px solid ${p.accent};
  padding-right: 4px;
}
/* Lifted out of the list and following the pointer. */
.stodo-row.lift {
  background-color: ${p.surface};
  border: 1px solid ${p.neutral700};
  box-shadow: 0 6px 18px rgba(0,0,0,0.55);
}
.stodo-hnd { icon-size: 17px; color: ${p.neutral700}; }
.stodo-row.lift .stodo-hnd { color: ${p.accent}; }

.stodo-chk {
  width: 24px;
  height: 24px;
  border-radius: 99px;
  border: 1px solid ${p.divider};
}
.stodo-chk StIcon { icon-size: 13px; color: rgba(0,0,0,0); }
.stodo-chk:hover { border: 1px solid ${p.accent}; background-color: ${alpha(p.accent, 14)}; }
.stodo-chk:focus { border: 1px solid ${p.accent}; }
.stodo-chk:hover StIcon, .stodo-chk:focus StIcon { color: ${p.accent}; }
.stodo-dchk {
  width: 24px;
  height: 24px;
  border-radius: 99px;
  background-color: ${alpha(p.accent, 22)};
}
.stodo-dchk StIcon { icon-size: 13px; color: ${p.accentInk}; }
/* A ticked item in a plan: the done mark, but still a button — it unticks. */
.stodo-chk.on { border: 1px solid transparent; background-color: ${alpha(p.accent, 22)}; }
.stodo-chk.on StIcon { color: ${p.accentInk}; }
.stodo-chk.on:hover, .stodo-chk.on:focus { border: 1px solid ${p.accent}; }

.stodo-ttxt { font-size: 14px; color: ${p.text}; }
.stodo-row.done .stodo-ttxt {
  color: ${alpha(p.text, 45)};
  text-decoration: line-through;
}
.stodo-meta { font-size: 11px; color: ${p.neutral600}; }
/* An imported item: its id as a label, and its description under the title. */
.stodo-tcol { spacing: 1px; }
.stodo-tline { spacing: 7px; }
.stodo-ref { font-family: monospace; font-size: 11px; font-weight: 600; color: ${p.accentSoft}; }
.stodo-tnote { font-size: 12px; color: ${p.neutral500}; }
.stodo-row.done .stodo-ref, .stodo-row.done .stodo-tnote { color: ${alpha(p.text, 32)}; }
.stodo-flag { icon-size: 13px; color: ${p.accentSoft}; }
.stodo-edit {
  background-color: transparent;
  border: none;
  padding: 0;
  font-size: 14px;
  color: ${p.text};
  caret-color: ${p.accent};
}
.stodo-edit:focus { box-shadow: none; background-color: transparent; }

/* The gap the dragged row will drop into. St has no dashed border, so the
   slot is an accent wash with a hairline instead. */
.stodo-ghost {
  border: 1px solid ${p.accent};
  background-color: ${alpha(p.accent, 10)};
  border-radius: 8px;
}

/* ── the Done divider ────────────────────────────────────────────────── */

.stodo-sect {
  margin: 8px 10px 2px;
  padding: 5px 0 5px 4px;
  font-size: 11px;
  font-weight: 500;
  color: ${alpha(p.text, 52)};
}
.stodo-sect StBoxLayout { spacing: 7px; }
.stodo-sect:hover, .stodo-sect:focus { color: ${p.text}; }
.stodo-sect StIcon { icon-size: 12px; }
.stodo-sect.muted { color: ${alpha(p.text, 28)}; }
/* The rule fades out to the right — a Nocturne signature. */
.stodo-rule {
  height: 1px;
  background-gradient-direction: horizontal;
  background-gradient-start: ${p.divider};
  background-gradient-end: ${alpha(p.text, 0)};
}

/* ── an imported list: progress and phases ───────────────────────────── */

.stodo-prog { padding: 0 16px 8px; spacing: 5px; }
.stodo-prog-txt { font-size: 12px; color: ${p.neutral500}; }
.stodo-prog-pct { font-size: 12px; font-weight: 600; color: ${p.accent}; }
.stodo-bar { height: 4px; border-radius: 2px; background-color: ${alpha(p.text, 10)}; }
.stodo-bar-fill { border-radius: 2px; background-color: ${p.accent}; }

.stodo-phase {
  margin: 8px 10px 0;
  padding: 6px 8px 6px 6px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: ${alpha(p.text, 82)};
}
.stodo-phase StBoxLayout, .stodo-phase.static { spacing: 7px; }
.stodo-phase:hover, .stodo-phase:focus { background-color: ${alpha(p.text, 6)}; color: ${p.text}; }
.stodo-phase.static:hover { background-color: transparent; }
.stodo-phase StIcon { icon-size: 12px; color: ${p.neutral500}; }
.stodo-phase .count { font-size: 11px; font-weight: 400; color: ${p.neutral600}; }
.stodo-phase.finished .title { color: ${alpha(p.text, 50)}; }
.stodo-phase.finished .count { color: ${p.accent}; }
.stodo-phase-note { padding: 0 18px 2px 31px; font-size: 12px; color: ${p.neutral500}; }

/* ── overlays: session switcher and settings ─────────────────────────── */

.stodo-menu {
  margin: 46px 10px 0;
  padding: 4px;
  border-radius: 8px;
  background-color: ${p.surface};
  border: 1px solid ${p.name === 'dark' ? p.neutral700 : alpha(p.text, 12)};
  box-shadow: 0 6px 18px rgba(0,0,0,0.45);
}
.stodo-mi {
  padding: 7px 9px;
  border-radius: 6px;
  font-size: 14px;
  color: ${p.text};
}
.stodo-mi StBoxLayout { spacing: 9px; }
.stodo-mi:hover, .stodo-mi:focus { background-color: ${alpha(p.text, 8)}; }
.stodo-mi.sel { color: ${p.accent}; }
.stodo-mi.new { color: ${p.accent}; }
.stodo-mi StIcon { icon-size: 14px; }
.stodo-mi .count { font-size: 11px; color: ${p.neutral600}; }
.stodo-menu-rule { height: 1px; margin: 4px 6px; background-color: ${p.divider}; }
.stodo-dim { padding: 0; }

/* The reader: one todo in full, on a card over the dimmed popup. */
.stodo-scrim {
  background-color: ${alpha(p.bg, 78)};
  border-radius: 13px;
}
.stodo-reader {
  margin: 12px;
  padding: 10px 10px 10px 14px;
  spacing: 8px;
  border-radius: 10px;
  background-color: ${p.surface};
  border: 1px solid ${p.name === 'dark' ? p.neutral700 : alpha(p.text, 12)};
  box-shadow: 0 8px 24px rgba(0,0,0,0.5);
}
.stodo-reader:focus { border: 1px solid ${p.name === 'dark' ? p.neutral700 : alpha(p.text, 12)}; }
.stodo-reader-head { spacing: 7px; }
.stodo-reader-kind {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  color: ${p.accent};
  background-color: ${alpha(p.accent, 14)};
}
.stodo-reader-kind.done { color: ${alpha(p.text, 55)}; background-color: ${alpha(p.text, 8)}; }
.stodo-reader-scroll { max-height: 300px; }
.stodo-reader-text { font-size: 15px; color: ${p.text}; padding: 2px 14px 4px 0; }
.stodo-reader-body { spacing: 8px; }
.stodo-reader-note { font-size: 13px; color: ${p.neutral400}; padding: 0 14px 4px 0; }
.stodo-reader-foot { spacing: 8px; font-size: 11px; color: ${p.neutral600}; }

/* ── empty states ────────────────────────────────────────────────────── */

.stodo-empty { padding: 34px 30px 30px; spacing: 6px; }
.stodo-empty.tight { padding: 22px 30px; }
.stodo-empty StIcon { icon-size: 30px; color: ${p.neutral700}; }
.stodo-empty .h { font-size: 15px; font-weight: 500; color: ${p.text}; }
.stodo-empty .p { font-size: 13px; color: ${p.neutral500}; max-width: 250px; text-align: center; }
.stodo-empty .p .lit { color: ${p.accentInk}; }

.stodo-btn {
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid ${p.accent};
  color: ${p.accent};
  font-size: 14px;
  font-weight: 500;
}
.stodo-btn StBoxLayout { spacing: 6px; }
.stodo-btns { spacing: 8px; }
.stodo-btn:hover { background-color: ${alpha(p.accent, 12)}; }
.stodo-btn:focus { background-color: ${alpha(p.accent, 22)}; }
.stodo-btn StIcon { icon-size: 15px; }

/* ── settings ────────────────────────────────────────────────────────── */

.stodo-settings { padding: 2px 2px 6px; }
.stodo-group {
  padding: 8px 12px 2px;
  font-size: 11px;
  font-weight: 500;
  color: ${alpha(p.text, 50)};
}
.stodo-srow { padding: 9px 12px; spacing: 10px; font-size: 14px; color: ${p.text}; }
.stodo-srow .sub { font-size: 12px; color: ${p.neutral500}; }
.stodo-srow-rule { height: 1px; margin: 4px 12px; background-color: ${p.divider}; }

.stodo-sw { width: 38px; height: 22px; border-radius: 99px; background-color: ${alpha(p.accent, 85)}; }
.stodo-sw.off { background-color: ${p.neutral800}; }
.stodo-sw:focus { border: 1px solid ${p.accent}; }
.stodo-knob { width: 18px; height: 18px; border-radius: 99px; background-color: #f3f5fe; margin: 2px; }
.stodo-sw.off .stodo-knob { background-color: ${p.neutral500}; }

.stodo-seg { border: 1px solid ${p.divider}; border-radius: 8px; }
.stodo-seg-opt { padding: 7px 10px; font-size: 13px; color: ${p.text}; }
.stodo-seg-opt StBoxLayout { spacing: 6px; }
.stodo-seg-opt StIcon { icon-size: 14px; }
.stodo-seg-opt:hover { background-color: ${alpha(p.text, 7)}; }
.stodo-seg-opt.sel { color: ${p.accent}; background-color: ${alpha(p.accent, 12)}; }
.stodo-seg-sep { width: 1px; background-color: ${p.divider}; }

/* ── footer ──────────────────────────────────────────────────────────── */

.stodo-foot { padding: 8px 12px 10px; spacing: 8px; font-size: 11px; color: ${p.neutral600}; }
.stodo-foot .accent { color: ${p.accent}; }
.stodo-foot .error { font-size: 12px; color: ${p.text}; }
.stodo-foot StIcon { icon-size: 13px; color: ${p.accent}; }
.stodo-kbd {
  border: 1px solid ${p.divider};
  border-radius: 4px;
  padding: 1px 4px;
  font-size: 10px;
  font-weight: 500;
  color: ${p.neutral400};
}
`;
}
