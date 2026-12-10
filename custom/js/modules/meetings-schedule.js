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
            root.removeAttribute('aria-busy');
        })
        .catch(function (err) {
            console.error('Failed to load meetings schedule:', err);
            root.removeAttribute('aria-busy');
            root.innerHTML =
                '<p class="lf-meetings-error">Could not load the meeting schedule. Please try again later.</p>';
        });
}
