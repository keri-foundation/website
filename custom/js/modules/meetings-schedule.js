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
    'https://raw.githubusercontent.com/keri-foundation/KERI-foundation-meetings/main/schedule.html';
const PREVIOUS_SRC =
    'https://raw.githubusercontent.com/keri-foundation/KERI-foundation-meetings/main/schedule-previous.html';
const NON_SERIES_CLASSES = [
    'kfmca-card',
    'kfmca-card--upcoming',
    'kfmca-card--past',
    'kfmca-card--no-image',
];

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
            section.dispatchEvent(new CustomEvent('kfmca:filter'));
        }
        select.addEventListener('change', applyFilter);
        section.querySelector('h2').after(label, status);
        applyFilter();
    });
}

function selectView(view) {
    const url = new URL(window.location.href);
    if (url.searchParams.get('view') === view) return;

    url.searchParams.set('view', view);
    window.history.replaceState(window.history.state, '', url);
    window.dispatchEvent(new Event('kfmca:view-change'));
}

function initCalendarView(root) {
    root.querySelectorAll('.kfmca section').forEach(function (section) {
        const cards = Array.from(section.querySelectorAll('.kfmca-card'));
        const events = cards.map(function (card) {
            const timeElement = card.querySelector('time[datetime]');
            if (!timeElement) return null;

            const date = timeElement.getAttribute('datetime');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;

            const titleElement = card.querySelector('.kfmca-card-title, .kfmca-card-body > p');
            const title = card.getAttribute('data-meeting-title') ||
                (titleElement ? titleElement.textContent.trim() : 'Meeting');
            const when = card.querySelector('.kfmca-when');
            const series = Array.from(card.classList).find(function (className) {
                return className.indexOf('kfmca-card--') === 0 &&
                    NON_SERIES_CLASSES.indexOf(className) === -1;
            }) || '';

            return {
                card: card,
                date: date,
                title: title,
                time: when ? when.textContent.trim() : '',
                cancelled: titleElement ?
                    /^(?:NO |Cancelled: )/.test(titleElement.textContent.trim()) : false,
                series: series,
            };
        }).filter(Boolean);
        if (!events.length) return;

        const grids = Array.from(section.querySelectorAll('.kfmca-grid'));
        const headings = grids.map(function (grid) {
            const heading = grid.previousElementSibling;
            return heading && heading.tagName === 'H3' ? heading : null;
        }).filter(Boolean);

        const toggle = document.createElement('div');
        toggle.className = 'kfmca-view-toggle';
        toggle.setAttribute('role', 'group');
        toggle.setAttribute('aria-label', 'Meeting view');
        const cardsButton = makeButton('Cards');
        const calendarButton = makeButton('Calendar');
        toggle.append(cardsButton, calendarButton);

        const calendar = document.createElement('div');
        calendar.className = 'kfmca-calendar';
        calendar.hidden = true;

        const navigation = document.createElement('div');
        navigation.className = 'kfmca-calendar-nav';
        const previousButton = makeButton('‹', 'Previous month');
        const nextButton = makeButton('›', 'Next month');
        const todayButton = makeButton('Today');
        const monthLabel = document.createElement('h3');
        monthLabel.className = 'kfmca-calendar-label';
        monthLabel.setAttribute('aria-live', 'polite');
        navigation.append(previousButton, monthLabel, nextButton, todayButton);

        const monthGrid = document.createElement('div');
        monthGrid.className = 'kfmca-calendar-grid';
        const detail = document.createElement('div');
        detail.className = 'kfmca-calendar-detail';
        calendar.append(navigation, monthGrid, detail);

        const filterStatus = section.querySelector('.kfmca-filter-status');
        (filterStatus || section.querySelector('h2')).after(toggle, calendar);

        const now = new Date();
        const todayIso = formatDate(now.getFullYear(), now.getMonth(), now.getDate());
        const dates = events.map(function (event) { return event.date; }).sort();
        const firstUpcoming = dates.find(function (date) {
            return date.slice(0, 7) >= todayIso.slice(0, 7);
        });
        const initialDate = cards[0].classList.contains('kfmca-card--past')
            ? dates[dates.length - 1]
            : firstUpcoming || dates[dates.length - 1];
        let year = Number(initialDate.slice(0, 4));
        let month = Number(initialDate.slice(5, 7)) - 1;

        function setView(showCalendar) {
            if (calendarButton.getAttribute('aria-pressed') === String(showCalendar)) return;

            calendar.hidden = !showCalendar;
            calendarButton.setAttribute('aria-pressed', String(showCalendar));
            cardsButton.setAttribute('aria-pressed', String(!showCalendar));
            grids.forEach(function (grid) {
                grid.classList.toggle('kfmca-calendar-view-hidden', showCalendar);
            });
            headings.forEach(function (heading) {
                heading.classList.toggle('kfmca-calendar-view-hidden', showCalendar);
            });
            if (showCalendar) renderMonth();
        }

        function syncViewFromUrl() {
            setView(new URLSearchParams(window.location.search).get('view') === 'calendar');
        }

        function renderMonth() {
            monthLabel.textContent = new Date(year, month, 1).toLocaleDateString(undefined, {
                month: 'long',
                year: 'numeric',
            });
            monthGrid.textContent = '';
            detail.textContent = '';

            ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach(function (day) {
                const heading = document.createElement('div');
                heading.className = 'kfmca-calendar-weekday';
                heading.textContent = day;
                heading.setAttribute('aria-hidden', 'true');
                monthGrid.appendChild(heading);
            });

            const firstDay = new Date(year, month, 1);
            const offset = (firstDay.getDay() + 6) % 7;
            const dayCount = new Date(year, month + 1, 0).getDate();
            for (let index = 0; index < offset; index += 1) {
                const padding = document.createElement('div');
                padding.className = 'kfmca-calendar-day kfmca-calendar-day--padding';
                monthGrid.appendChild(padding);
            }

            const visibleEvents = events.filter(function (event) {
                return !event.card.hidden;
            });
            for (let day = 1; day <= dayCount; day += 1) {
                const date = formatDate(year, month, day);
                const dayEvents = visibleEvents.filter(function (event) {
                    return event.date === date;
                });
                const cell = document.createElement('div');
                cell.className = 'kfmca-calendar-day' +
                    (dayEvents.length ? '' : ' kfmca-calendar-day--empty') +
                    (date === todayIso ? ' kfmca-calendar-day--today' : '');

                const dayLabel = document.createElement('span');
                dayLabel.className = 'kfmca-calendar-date';
                dayLabel.textContent = new Date(year, month, day).toLocaleDateString(undefined, {
                    weekday: 'short',
                    day: 'numeric',
                });
                cell.appendChild(dayLabel);

                dayEvents.forEach(function (event) {
                    const eventButton = makeButton(
                        (event.time ? event.time + ' · ' : '') +
                        (event.cancelled ? 'Cancelled: ' : '') + event.title
                    );
                    eventButton.className = 'kfmca-calendar-event' +
                        (event.series ? ' ' + event.series : '') +
                        (event.cancelled ? ' kfmca-calendar-event--cancelled' : '');
                    eventButton.setAttribute('aria-expanded', 'false');
                    eventButton.addEventListener('click', function () {
                        const wasExpanded = eventButton.getAttribute('aria-expanded') === 'true';
                        monthGrid.querySelectorAll('.kfmca-calendar-event').forEach(function (button) {
                            button.setAttribute('aria-expanded', 'false');
                        });
                        detail.textContent = '';
                        if (wasExpanded) return;

                        eventButton.setAttribute('aria-expanded', 'true');
                        const card = event.card.cloneNode(true);
                        card.hidden = false;
                        card.querySelectorAll('[id]').forEach(function (element) {
                            element.removeAttribute('id');
                        });
                        card.setAttribute('tabindex', '-1');
                        detail.appendChild(card);
                        card.focus();
                    });
                    cell.appendChild(eventButton);
                });
                monthGrid.appendChild(cell);
            }
        }

        previousButton.addEventListener('click', function () {
            month -= 1;
            if (month < 0) {
                month = 11;
                year -= 1;
            }
            renderMonth();
        });
        nextButton.addEventListener('click', function () {
            month += 1;
            if (month > 11) {
                month = 0;
                year += 1;
            }
            renderMonth();
        });
        todayButton.addEventListener('click', function () {
            year = now.getFullYear();
            month = now.getMonth();
            renderMonth();
        });
        cardsButton.addEventListener('click', function () { selectView('cards'); });
        calendarButton.addEventListener('click', function () { selectView('calendar'); });
        window.addEventListener('kfmca:view-change', syncViewFromUrl);
        window.addEventListener('popstate', syncViewFromUrl);
        section.addEventListener('kfmca:filter', function () {
            if (!calendar.hidden) renderMonth();
        });

        syncViewFromUrl();
    });
}

function makeButton(text, ariaLabel) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
    return button;
}

function formatDate(year, month, day) {
    return year + '-' + String(month + 1).padStart(2, '0') + '-' +
        String(day).padStart(2, '0');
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
            initCalendarView(root);
            root.removeAttribute('aria-busy');
        })
        .catch(function (err) {
            console.error('Failed to load meetings schedule:', err);
            root.removeAttribute('aria-busy');
            root.innerHTML =
                '<p class="lf-meetings-error">Could not load the meeting schedule. Please try again later.</p>';
        });
}
