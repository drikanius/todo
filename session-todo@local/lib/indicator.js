// The top-bar button: the icon, the open-count badge, and the popover.

import GObject from 'gi://GObject';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {icon} from './icons.js';
import {hbox, label} from './widgets.js';
import {TodoView} from './popup.js';
import {openCount} from './store.js';

export const TodoIndicator = GObject.registerClass(
class TodoIndicator extends PanelMenu.Button {
    _init(store, settings) {
        super._init(0.5, 'Session Todos', false);

        this._store = store;
        this._settings = settings;

        this._content = hbox('stodo-indicator');
        this._content.add_child(icon('check-square-offset'));
        this._badge = label('', 'stodo-badge');
        this._content.add_child(this._badge);
        this.add_child(this._content);

        this._view = new TodoView({menu: this.menu, store, settings});

        this.menu.connect('open-state-changed', (_menu, isOpen) => {
            if (isOpen) {
                this._content.add_style_class_name('on');
                this._view.onOpened();
            } else {
                this._content.remove_style_class_name('on');
                this._view.onClosed();
            }
        });

        this._storeId = store.connect('changed', () => this._syncBadge());
        this._countId = settings.connect('changed::show-count', () => this._syncBadge());
        this._syncBadge();
    }

    /** The badge counts what is still open in the session you are in. */
    _syncBadge() {
        const count = openCount(this._store.active);
        const show = this._settings.get_boolean('show-count') && count > 0;
        this._badge.visible = show;
        if (show)
            this._badge.text = String(count);
    }

    destroy() {
        this._store.disconnect(this._storeId);
        this._settings.disconnect(this._countId);
        this._view.destroy();
        super.destroy();
    }
});
