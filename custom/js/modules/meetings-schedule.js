/**
 * Load the requested KERI Foundation meeting schedule HTML fragments.
 *
 * Expected markup on the WordPress page:
 *   <div id="keri-foundation-meetings"></div>
 *   <div id="keri-foundation-meetings-previous"></div>
 *
 * Optional:
 *   data-src="https://…"  — override the URL for that placeholder
 */

const UPCOMING_SRC =
    'https://raw.githubusercontent.com/kordwarshuis/KERI-foundation-meetings/main/schedule.html';
const PREVIOUS_SRC =
    'https://raw.githubusercontent.com/kordwarshuis/KERI-foundation-meetings/main/schedule-previous.html';

export function initMeetingsSchedule() {
    loadSchedule('#keri-foundation-meetings', UPCOMING_SRC);
    loadSchedule('#keri-foundation-meetings-previous', PREVIOUS_SRC);
}

function initTitleFilter(root) {
    root.querySelectorAll('.kfmca section').forEach(function (section) {
        const cards = Array.from(section.querySelectorAll('.kfmca-card'));
        if (!cards.length) return;

        const titles = new Map(cards.map(function (card) {
            const title = card.getAttribute('data-meeting-title') ||
                card.querySelector('.kfmca-card-title, .kfmca-card-body > p').textContent
                    .trim().replace(/^(?:NO |Cancelled: )/, '');
            return [card, title];
        }));
        const label = document.createElement('label');
        label.className = 'kfmca-filter';
        const caption = document.createElement('span');
        caption.textContent = 'Filter by meeting title';
        const select = document.createElement('select');
        const all = document.createElement('option');
        all.value = '';
        all.textContent = 'All meetings';
        select.appendChild(all);
        Array.from(new Set(titles.values())).sort(function (a, b) {
            return a.localeCompare(b);
        }).forEach(function (title) {
            const option = document.createElement('option');
            option.value = title;
            option.textContent = title;
            select.appendChild(option);
        });
        label.appendChild(caption);
        label.appendChild(select);

        const status = document.createElement('p');
        status.className = 'kfmca-filter-status';
        status.setAttribute('role', 'status');
        function applyFilter() {
            let count = 0;
            cards.forEach(function (card) {
                card.hidden = select.value !== '' && titles.get(card) !== select.value;
                if (!card.hidden) count += 1;
            });
            section.querySelectorAll('.kfmca-grid').forEach(function (grid) {
                grid.hidden = !Array.from(grid.querySelectorAll('.kfmca-card'))
                    .some(function (card) { return !card.hidden; });
                const heading = grid.previousElementSibling;
                if (heading && heading.tagName === 'H3') heading.hidden = grid.hidden;
            });
            status.textContent = count + (count === 1 ? ' meeting shown' : ' meetings shown');
        }
        select.addEventListener('change', applyFilter);
        section.querySelector('h2').after(label, status);
        applyFilter();
    });
}

function loadSchedule(selector, defaultSrc) {
    const root = document.querySelector(selector);
    if (!root) return;

    const src = root.getAttribute('data-src') || defaultSrc;

    root.setAttribute('aria-busy', 'true');
    if (!root.textContent.trim()) {
        root.textContent = 'Loading meetings…';
    }

    fetch(src, { cache: 'no-store' })
        .then(function (res) {
            if (!res.ok) {
                throw new Error('HTTP ' + res.status + ' fetching schedule');
            }
            return res.text();
        })
        .then(function (html) {
            root.innerHTML = html;
            initTitleFilter(root);
            root.removeAttribute('aria-busy');
        })
        .catch(function (err) {
            console.error('Failed to load meetings schedule:', err);
            root.removeAttribute('aria-busy');
            root.innerHTML =
                '<p class="lf-meetings-error">Could not load the meeting schedule. Please try again later.</p>';
        });
}
