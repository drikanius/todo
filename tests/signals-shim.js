// Stands in for resource:///org/gnome/shell/misc/signals.js, which only exists
// inside the shell process. Same surface, enough of it for the store.
export class EventEmitter {
    connect(name, callback) {
        (this._handlers ??= {})[name] ??= [];
        this._handlers[name].push(callback);
        return callback;
    }

    disconnect(callback) {
        for (const name in this._handlers)
            this._handlers[name] = this._handlers[name].filter(h => h !== callback);
    }

    emit(name, ...args) {
        (this._handlers?.[name] ?? []).forEach(h => h(this, ...args));
    }
}
