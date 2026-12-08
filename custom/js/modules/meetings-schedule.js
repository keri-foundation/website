/**
 * Load KERI Foundation meeting schedule HTML into #lf-meetings.
 *
 * Expected markup on the WordPress page:
 *   <div id="lf-meetings"></div>
 *
 * Optional:
 *   data-src="https://…"  — override the schedule.html URL
 */

const DEFAULT_SRC =
    'https://raw.githubusercontent.com/kordwarshuis/KERI-foundation-meetings/main/schedule.html';

const ROOT_SELECTOR = '#keri-foundation-meetings';

export function initMeetingsSchedule() {
    const root = document.querySelector(ROOT_SELECTOR);
    if (!root) return;

    const src = root.getAttribute('data-src') || DEFAULT_SRC;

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
            root.removeAttribute('aria-busy');
        })
        .catch(function (err) {
            console.error('Failed to load meetings schedule:', err);
            root.removeAttribute('aria-busy');
            root.innerHTML =
                '<p class="lf-meetings-error">Could not load the meeting schedule. Please try again later.</p>';
        });
}
