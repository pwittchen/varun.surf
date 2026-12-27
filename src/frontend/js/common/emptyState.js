// ============================================================================
// EMPTY & ERROR STATES
// The one panel shown when there is nothing to list: a line icon, what happened,
// why, and the way out. Built from DOM nodes rather than markup, because the text
// can carry what the visitor typed or a piece of the URL.
// ============================================================================

const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    star: '<path d="M12 3.6l2.6 5.27 5.81.84-4.2 4.1.99 5.79L12 16.87 6.8 19.6l.99-5.79-4.2-4.1 5.81-.84z"/>',
    pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.2v.1"/>'
};

function createAction({ label, onClick, href }) {
    const action = document.createElement(href ? 'a' : 'button');
    action.className = 'btn';
    action.textContent = label;
    if (href) {
        action.href = href;
    } else {
        action.type = 'button';
        action.addEventListener('click', onClick);
    }
    return action;
}

/**
 * @param {Object} options
 * @param {'search'|'star'|'pin'|'alert'} options.icon
 * @param {string} options.title
 * @param {string[]} [options.lines] - description, one sentence per line
 * @param {boolean} [options.isError] - something failed, as opposed to nothing matching
 * @param {{label: string, onClick?: Function, href?: string}[]} [options.actions]
 * @returns {HTMLElement}
 */
export function createEmptyState({ icon, title, lines = [], isError = false, actions = [] }) {
    const container = document.createElement('div');
    container.className = isError ? 'empty-state is-error' : 'empty-state';
    container.setAttribute('role', isError ? 'alert' : 'status');
    container.innerHTML = `<svg class="empty-state-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;

    const heading = document.createElement('h2');
    heading.className = 'empty-state-title';
    heading.textContent = title;
    container.appendChild(heading);

    lines.filter(Boolean).forEach(line => {
        const paragraph = document.createElement('p');
        paragraph.className = 'empty-state-text';
        paragraph.textContent = line;
        container.appendChild(paragraph);
    });

    if (actions.length > 0) {
        const row = document.createElement('div');
        row.className = 'empty-state-actions';
        row.append(...actions.map(createAction));
        container.appendChild(row);
    }

    return container;
}
