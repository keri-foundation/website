import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initMeetingsSchedule } from '../modules/meetings-schedule.js';

class FakeElement {
    constructor(tagName = 'div') {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.attributes = new Map();
        this.listeners = {};
        this.className = '';
        this.hidden = false;
        this.value = '';
        this.parentElement = null;
        this._text = '';
    }

    get classList() {
        const classes = this.className.split(/\s+/).filter(Boolean);
        classes.contains = name => classes.includes(name);
        classes.toggle = (name, force) => {
            const shouldAdd = force === undefined ? !classes.includes(name) : force;
            const next = new Set(classes);
            if (shouldAdd) next.add(name);
            else next.delete(name);
            this.className = Array.from(next).join(' ');
            return shouldAdd;
        };
        return classes;
    }

    get textContent() {
        return this._text + this.children.map(child => child.textContent).join('');
    }

    set textContent(value) {
        this._text = String(value);
        this.children.forEach(child => { child.parentElement = null; });
        this.children = [];
    }

    appendChild(child) {
        child.parentElement = this;
        this.children.push(child);
        return child;
    }

    append(...children) {
        children.forEach(child => this.appendChild(child));
    }

    after(...siblings) {
        if (!this.parentElement) return;
        const parent = this.parentElement;
        const index = parent.children.indexOf(this);
        siblings.forEach((sibling, offset) => {
            sibling.parentElement = parent;
            parent.children.splice(index + offset + 1, 0, sibling);
        });
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getAttribute(name) {
        return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    removeAttribute(name) {
        this.attributes.delete(name);
    }

    addEventListener(name, callback) {
        (this.listeners[name] ||= []).push(callback);
    }

    dispatchEvent(event) {
        (this.listeners[event.type] || []).forEach(callback => callback(event));
    }

    click() {
        (this.listeners.click || []).forEach(callback => callback());
    }

    focus() {
        this.focused = true;
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
        const selectors = selector.split(',').map(part => part.trim());
        const found = [];
        const visit = element => {
            element.children.forEach(child => {
                if (selectors.some(part => matches(child, part))) found.push(child);
                visit(child);
            });
        };
        visit(this);
        return found;
    }

    cloneNode() {
        const clone = new FakeElement(this.tagName);
        clone.className = this.className;
        clone.attributes = new Map(this.attributes);
        clone.hidden = this.hidden;
        return clone;
    }
}

function matches(element, selector) {
    if (selector.startsWith('.')) return element.classList.contains(selector.slice(1));
    if (selector === 'h2' || selector === 'h3' || selector === 'select') {
        return element.tagName.toLowerCase() === selector;
    }
    if (selector === 'time[datetime]') {
        return element.tagName === 'TIME' && element.getAttribute('datetime') !== null;
    }
    if (selector === '[id]') return element.getAttribute('id') !== null;
    return false;
}

function placeholder(src = '') {
    const attributes = new Map(src ? [['data-src', src]] : []);
    return {
        textContent: '–',
        innerHTML: '',
        getAttribute: name => attributes.get(name) || null,
        setAttribute: (name, value) => attributes.set(name, value),
        removeAttribute: name => attributes.delete(name),
        querySelectorAll: () => [],
    };
}

test('each placeholder fetches only its own fragment and supports an override', async () => {
    const upcoming = placeholder();
    const previous = placeholder();
    const roots = {
        '#keri-foundation-meetings': upcoming,
        '#keri-foundation-meetings-previous': previous,
    };
    const requests = [];
    globalThis.document = { querySelector: selector => roots[selector] || null };
    globalThis.fetch = async url => {
        requests.push(url);
        return { ok: true, text: async () => `<p>${url}</p>` };
    };

    delete roots['#keri-foundation-meetings-previous'];
    initMeetingsSchedule();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.length, 1);
    assert.match(requests[0], /\/schedule\.html$/);
    assert.match(upcoming.innerHTML, /\/schedule\.html/);

    delete roots['#keri-foundation-meetings'];
    roots['#keri-foundation-meetings-previous'] = previous;
    initMeetingsSchedule();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests.length, 2);
    assert.match(requests[1], /\/schedule-previous\.html$/);
    assert.match(previous.innerHTML, /\/schedule-previous\.html/);

    roots['#keri-foundation-meetings'] = placeholder('https://example.com/custom.html');
    initMeetingsSchedule();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests.slice(2), [
        'https://example.com/custom.html',
        requests[1],
    ]);
});

test('a failed fragment fetch reports an error without leaving the placeholder busy', async () => {
    const root = placeholder();
    globalThis.document = { querySelector: selector =>
        selector === '#keri-foundation-meetings-previous' ? root : null };
    globalThis.fetch = async () => ({ ok: false, status: 404 });
    const originalError = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args);
    try {
        initMeetingsSchedule();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(root.getAttribute('aria-busy'), null);
        assert.match(root.innerHTML, /Could not load the meeting schedule/);
        assert.equal(errors.length, 1);
    } finally {
        console.error = originalError;
    }
});

test('title dropdowns deduplicate titles, hide empty years, reset, and stay independent', async () => {
    function element(tag = 'div') {
        return {
            tagName: tag.toUpperCase(),
            children: [],
            value: '',
            hidden: false,
            appendChild(child) { this.children.push(child); },
            setAttribute() {},
            addEventListener(event, handler) { this[event] = handler; },
        };
    }
    function list(groups) {
        const grids = groups.map(titles => {
            const grid = element();
            grid.cards = titles.map(title => ({
                hidden: false,
                getAttribute: () => title,
                querySelector: () => null,
            }));
            grid.previousElementSibling = element('h3');
            grid.querySelectorAll = () => grid.cards;
            return grid;
        });
        const section = element('section');
        section.addEventListener = () => {};
        section.dispatchEvent = () => {};
        section.querySelectorAll = selector => selector === '.kfmca-grid'
            ? grids : grids.flatMap(grid => grid.cards);
        section.querySelector = () => ({
            after(label, status) { section.label = label; section.status = status; },
        });
        const root = placeholder();
        root.querySelectorAll = () => [section];
        return { root, section, grids };
    }
    const title = 'Working group & "Review"';
    const upcoming = list([['Other meeting'], [title, title]]);
    const previous = list([[title, 'Other meeting']]);
    globalThis.document = {
        createElement: element,
        querySelector: selector => selector === '#keri-foundation-meetings'
            ? upcoming.root : previous.root,
    };
    globalThis.fetch = async () => ({ ok: true, text: async () => '<div></div>' });
    initMeetingsSchedule();
    await new Promise(resolve => setImmediate(resolve));

    const select = upcoming.section.label.children[1];
    assert.deepEqual(select.children.map(option => option.textContent), [
        'All meetings', 'Other meeting', title,
    ]);
    assert.equal(upcoming.section.status.textContent, '3 meetings shown');
    select.value = title;
    select.change();
    assert.equal(upcoming.grids[0].hidden, true);
    assert.equal(upcoming.grids[0].previousElementSibling.hidden, true);
    assert.equal(upcoming.grids[0].cards[0].hidden, true);
    assert.equal(upcoming.grids[1].hidden, false);
    assert.equal(upcoming.section.status.textContent, '2 meetings shown');
    assert.ok(previous.grids[0].cards.every(card => !card.hidden));
    assert.equal(previous.section.status.textContent, '2 meetings shown');

    select.value = 'Other meeting';
    select.change();
    assert.equal(upcoming.section.status.textContent, '1 meeting shown');
    select.value = '';
    select.change();
    assert.ok(upcoming.grids.every(grid => !grid.hidden &&
        !grid.previousElementSibling.hidden && grid.cards.every(card => !card.hidden)));
    assert.equal(upcoming.section.status.textContent, '3 meetings shown');
});

function calendarFixture() {
    const root = placeholder();
    const section = new FakeElement('section');
    const heading = new FakeElement('h2');
    section.appendChild(heading);
    const yearHeading = new FakeElement('h3');
    section.appendChild(yearHeading);
    const cardGrid = new FakeElement();
    cardGrid.className = 'kfmca-grid';
    cardGrid.previousElementSibling = yearHeading;
    const date = new Date();
    const isoDate = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
    ].join('-');

    function meetingCard(title, series) {
        const card = new FakeElement('article');
        card.className = 'kfmca-card kfmca-card--upcoming ' + series;
        card.setAttribute('data-meeting-title', title);
        const time = new FakeElement('time');
        time.setAttribute('datetime', isoDate);
        const cardTitle = new FakeElement('p');
        cardTitle.className = 'kfmca-card-title';
        cardTitle.textContent = title;
        card.append(time, cardTitle);
        card.querySelector = selector => {
            if (selector === 'time[datetime]') return time;
            if (selector === '.kfmca-card-title, .kfmca-card-body > p') return cardTitle;
            return null;
        };
        card.cloneNode = () => {
            const clone = new FakeElement('article');
            clone.className = card.className;
            return clone;
        };
        return card;
    }

    const firstCard = meetingCard('Working Group', 'kfmca-card--kswg');
    const secondCard = meetingCard('Implementers', 'kfmca-card--implementers');
    cardGrid.append(firstCard, secondCard);
    section.appendChild(cardGrid);
    const originalQuerySelectorAll = section.querySelectorAll.bind(section);
    section.querySelectorAll = selector => {
        if (selector === '.kfmca-grid') return [cardGrid];
        if (selector === '.kfmca-card') return [firstCard, secondCard];
        return originalQuerySelectorAll(selector);
    };
    const originalQuerySelector = section.querySelector.bind(section);
    section.querySelector = selector => {
        if (selector === '.kfmca-filter-status') {
            return section.children.find(child => child.className === 'kfmca-filter-status') || null;
        }
        return originalQuerySelector(selector);
    };

    root.querySelectorAll = selector => selector === '.kfmca section' ? [section] : [];
    return { root, section, firstCard, cardGrid };
}

function installSchedulePage(t, url, upcoming, previous) {
    const page = new EventTarget();
    page.location = new URL(url);
    page.history = {
        state: { saved: true },
        replaceState(state, unused, nextUrl) {
            assert.equal(state, this.state);
            page.location = new URL(nextUrl);
        },
    };
    globalThis.window = page;
    t.after(() => { delete globalThis.window; });
    globalThis.document = {
        querySelector: selector => (selector === '#keri-foundation-meetings'
            ? upcoming : previous)?.root ?? null,
        createElement: tag => new FakeElement(tag),
    };
    globalThis.fetch = async () => ({ ok: true, text: async () => '<div></div>' });
    return page;
}

test('a calendar link opens directly to meeting dates and can show the full meeting card', async t => {
    const fixture = calendarFixture();
    const { section, firstCard, cardGrid } = fixture;
    installSchedulePage(t, 'https://example.com/meetings?view=calendar', fixture);

    initMeetingsSchedule();
    await new Promise(resolve => setImmediate(resolve));

    const [, calendarButton] = section.querySelector('.kfmca-view-toggle').children;
    const calendar = section.querySelector('.kfmca-calendar');
    assert.equal(calendarButton.getAttribute('aria-pressed'), 'true');
    assert.equal(calendar.hidden, false);
    assert.equal(cardGrid.classList.contains('kfmca-calendar-view-hidden'), true);

    const events = calendar.querySelectorAll('.kfmca-calendar-event');
    assert.equal(events.length, 2);
    assert.match(events[0].textContent, /Working Group/);

    events[0].click();
    const detail = calendar.querySelector('.kfmca-calendar-detail');
    assert.equal(detail.children.length, 1);
    assert.equal(detail.children[0].focused, true);
    assert.equal(events[0].getAttribute('aria-expanded'), 'true');
    assert.equal(firstCard.classList.contains('kfmca-calendar-view-hidden'), false);

    const filter = section.children.find(child => child.className === 'kfmca-filter');
    const select = filter.children[1];
    select.value = 'Working Group';
    select.listeners.change[0]();
    assert.equal(calendar.querySelectorAll('.kfmca-calendar-event').length, 1);
});

test('view toggles update only the view in the URL and both meeting lists follow it', async t => {
    const upcoming = calendarFixture();
    const previous = calendarFixture();
    const url = 'https://example.com/meetings?source=mail';
    const page = installSchedulePage(t, url + '&view=unknown#schedule', upcoming, previous);

    initMeetingsSchedule();
    await new Promise(resolve => setImmediate(resolve));

    function assertView(showCalendar) {
        for (const { section, cardGrid } of [upcoming, previous]) {
            const [cards, calendar] = section.querySelector('.kfmca-view-toggle').children;
            assert.equal(cards.getAttribute('aria-pressed'), String(!showCalendar));
            assert.equal(calendar.getAttribute('aria-pressed'), String(showCalendar));
            assert.equal(section.querySelector('.kfmca-calendar').hidden, !showCalendar);
            assert.equal(cardGrid.classList.contains('kfmca-calendar-view-hidden'), showCalendar);
        }
    }

    assertView(false);
    assert.equal(page.location.href, url + '&view=unknown#schedule');

    upcoming.section.querySelector('.kfmca-view-toggle').children[1].click();
    assert.equal(page.location.href, url + '&view=calendar#schedule');
    assertView(true);

    previous.section.querySelector('.kfmca-view-toggle').children[0].click();
    assert.equal(page.location.href, url + '&view=cards#schedule');
    assertView(false);

    page.location = new URL(url + '&view=calendar#schedule');
    page.dispatchEvent(new Event('popstate'));
    assertView(true);

    page.location = new URL(url + '#schedule');
    page.dispatchEvent(new Event('popstate'));
    assertView(false);
});
