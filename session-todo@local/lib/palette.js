// Nocturne — the design system's tokens, transcribed for St.
//
// St's CSS is a subset: no custom properties, no color-mix(), no calc(). So the
// tokens live here as plain values and the rules in css.js are generated against
// one of these two blocks. Same rules, different palette — the standard aia uses
// (src/ui/theme.rs), because it is the only way to switch theme without a second
// copy of the stylesheet.
//
// The light block is not an inversion: it is the `.lite` override the design
// pins down, which walks the shared neutral/accent ramps the other way.

// color-mix(in srgb, <hex> <pct>%, transparent)
export function alpha(hex, pct) {
    const [r, g, b] = rgb(hex);
    return `rgba(${r},${g},${b},${round(pct / 100)})`;
}

// color-mix(in srgb, <a> <pct>%, <b>) — <b> opaque, so the result is opaque.
export function mix(a, pct, b) {
    const x = rgb(a), y = rgb(b), t = pct / 100;
    const c = x.map((v, i) => Math.round(v * t + y[i] * (1 - t)));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function rgb(hex) {
    const h = hex.replace('#', '');
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

function round(n) {
    return Math.round(n * 1000) / 1000;
}

// The shared ramps. Both palettes below index into these, in opposite
// directions — that is what keeps a light row and a dark row the same
// visual weight.
const NEUTRAL = {
    100: '#f3f5fe', 200: '#e4e7f5', 300: '#cfd3e5', 400: '#b2b6ca', 500: '#9397ab',
    600: '#75798c', 700: '#595d6c', 800: '#3f424d', 900: '#292b31',
};

const ACCENT = {
    100: '#f5f4ff', 200: '#e7e5fe', 300: '#d2cefd', 400: '#b5abfc', 500: '#968ae0',
    600: '#796cbf', 700: '#5d5294', 800: '#423a6a', 900: '#2b2741',
};

export const DARK = {
    name: 'dark',
    bg: '#161826',
    surface: '#232532',
    text: '#e9e9ed',
    accent: '#9184d9',
    accentSoft: ACCENT[400],   // the flag pennant, the lifted handle
    accentInk: ACCENT[300],    // ink that sits on an accent-tinted fill
    onAccent: '#161826',       // text on a solid accent fill (the panel badge)
    divider: alpha('#e9e9ed', 16),
    neutral400: NEUTRAL[400],
    neutral500: NEUTRAL[500],
    neutral600: NEUTRAL[600],
    neutral700: NEUTRAL[700],
    neutral800: NEUTRAL[800],
    // Elevation on a dark ground: a hairline edge plus ambient darkness.
    popShadow: '0 0 0 1px #9397ab',
    menuShadow: '0 0 0 1px #595d6c',
};

export const LIGHT = {
    name: 'light',
    bg: NEUTRAL[200],
    surface: NEUTRAL[100],
    text: NEUTRAL[900],
    accent: ACCENT[700],
    accentSoft: ACCENT[700],
    accentInk: ACCENT[800],
    onAccent: NEUTRAL[100],
    divider: alpha(NEUTRAL[900], 16),
    neutral400: NEUTRAL[600],
    neutral500: NEUTRAL[600],
    neutral600: NEUTRAL[700],
    neutral700: NEUTRAL[400],
    neutral800: NEUTRAL[300],
    popShadow: `0 0 0 1px ${alpha(NEUTRAL[900], 14)}`,
    menuShadow: `0 0 0 1px ${alpha(NEUTRAL[900], 12)}`,
};

export function paletteFor(name) {
    return name === 'light' ? LIGHT : DARK;
}
