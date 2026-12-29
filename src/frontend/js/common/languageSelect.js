// ============================================================================
// LANGUAGE SELECT
// The language dropdown of the header, the settings menu and the TV view, drawn
// with the same button and menu the country dropdown uses.
// ============================================================================

import { LANGUAGES } from './languages.js';
import * as state from './state.js';
import * as translations from './translations.js';

const ARROW = '<span class="dropdown-arrow"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span>';

/**
 * Fill a container with the dropdown and store what gets picked.
 * @param {HTMLElement} container - Empty .language-select element
 * @param {Function} onChange - Called with the new code once its dictionary is loaded
 * @param {Object} options
 * @param {boolean} options.isTvMode - The TV view keeps a language of its own
 * @param {string} options.buttonClass - Class giving the button the look of its neighbours
 */
export function setupLanguageSelect(container, onChange, {isTvMode = false, buttonClass = 'theme-toggle'} = {}) {
    container.innerHTML = `
        <button class="${buttonClass} language-button" type="button" aria-haspopup="listbox" aria-expanded="false">
            <span class="language-flag" aria-hidden="true"></span>
            <span class="language-name"></span>
            <span class="language-code" aria-hidden="true"></span>
            ${ARROW}
        </button>
        <div class="dropdown-menu" role="listbox">
            ${LANGUAGES.map(({code, name, flag}) => `
                <div class="dropdown-option" role="option" tabindex="-1" data-value="${code}" lang="${code}">
                    <span aria-hidden="true">${flag}</span><span class="dropdown-option-name">${name}</span>
                </div>`).join('')}
        </div>`;

    const button = container.querySelector('.language-button');
    const menu = container.querySelector('.dropdown-menu');
    const options = [...menu.querySelectorAll('.dropdown-option')];
    let picked = null;

    function show(lang) {
        const language = LANGUAGES.find(({code}) => code === lang);
        container.querySelector('.language-flag').textContent = language.flag;
        container.querySelector('.language-name').textContent = language.name;
        container.querySelector('.language-code').textContent = lang.toUpperCase();
        options.forEach(option => {
            const isSelected = option.dataset.value === lang;
            option.classList.toggle('selected', isSelected);
            option.setAttribute('aria-selected', String(isSelected));
        });
    }

    function setOpen(open) {
        menu.classList.toggle('open', open);
        button.classList.toggle('open', open);
        button.setAttribute('aria-expanded', String(open));
        if (open) {
            const selected = menu.querySelector('.selected');
            // Focus alone would scroll the page along with the list
            selected.focus({preventScroll: true});
            menu.scrollTop = selected.offsetTop - (menu.clientHeight - selected.offsetHeight) / 2;
        }
    }

    async function pick(lang) {
        picked = lang;
        setOpen(false);
        await translations.loadLanguage(lang);
        // Another pick may have landed while this dictionary was on its way
        if (picked !== lang) {
            return;
        }
        state.setLanguage(lang, isTvMode);
        show(lang);
        onChange(lang);
    }

    button.addEventListener('click', () => setOpen(!menu.classList.contains('open')));
    options.forEach(option => option.addEventListener('click', () => pick(option.dataset.value)));

    document.addEventListener('click', e => {
        if (!container.contains(e.target)) {
            setOpen(false);
        }
    });

    container.addEventListener('keydown', e => {
        if (!menu.classList.contains('open') || e.ctrlKey || e.metaKey || e.altKey) {
            return;
        }
        // The page's own shortcuts are single letters too, and Escape would
        // close the settings menu around the list along with it
        e.stopPropagation();

        const current = options.indexOf(document.activeElement);
        const last = options.length - 1;
        const targets = {
            ArrowDown: Math.min(current + 1, last),
            ArrowUp: Math.max(current - 1, 0),
            Home: 0,
            End: last
        };

        if (e.key in targets) {
            e.preventDefault();
            options[targets[e.key]].focus();
        } else if (e.key === 'Escape') {
            setOpen(false);
            button.focus();
        } else if (e.key === 'Tab') {
            setOpen(false);
        } else if ((e.key === 'Enter' || e.key === ' ') && current !== -1) {
            e.preventDefault();
            pick(options[current].dataset.value);
            button.focus();
        } else if (e.key.length === 1) {
            // The next language starting with the typed letter, going round
            const startsWithKey = option => option.querySelector('.dropdown-option-name')
                .textContent.toLowerCase().startsWith(e.key.toLowerCase());
            [...options.slice(current + 1), ...options.slice(0, current + 1)].find(startsWithKey)?.focus();
        }
    });

    show(state.getLanguage(isTvMode));
}
