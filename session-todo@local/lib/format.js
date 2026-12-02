// Ages, the way the design writes them: "2d" next to an open todo, "done
// yesterday" next to a finished one.

const MINUTE = 60, HOUR = 3600, DAY = 86400, WEEK = 604800;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Short age for an open todo: just now, 5m, 3h, 2d, 1w. */
export function age(created) {
    const s = Math.max(0, Math.floor(Date.now() / 1000) - created);
    if (s < MINUTE)
        return 'just now';
    if (s < HOUR)
        return `${Math.floor(s / MINUTE)}m`;
    if (s < DAY)
        return `${Math.floor(s / HOUR)}h`;
    if (s < WEEK)
        return `${Math.floor(s / DAY)}d`;
    return `${Math.floor(s / WEEK)}w`;
}

/** The reader card's line for an open todo: "added 22h ago". */
export function addedAge(created) {
    const a = age(created);
    return a === 'just now' ? 'added just now' : `added ${a} ago`;
}

/** Longer, softer age for a done todo: it reads as a sentence fragment. */
export function doneAge(doneAt) {
    if (!doneAt)
        return 'done';
    const then = new Date(doneAt * 1000);
    const s = Math.max(0, Math.floor(Date.now() / 1000) - doneAt);

    if (s < MINUTE)
        return 'done just now';
    if (s < HOUR)
        return `done ${Math.floor(s / MINUTE)}m ago`;
    if (s < DAY && sameDay(then, new Date()))
        return `done ${Math.floor(s / HOUR)}h ago`;

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (sameDay(then, yesterday))
        return 'done yesterday';
    if (s < WEEK)
        return `done ${DAYS[then.getDay()]}`;
    return `done ${then.getDate()} ${then.toLocaleString(undefined, {month: 'short'})}`;
}

function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate();
}
