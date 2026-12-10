import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initMeetingsSchedule } from '../modules/meetings-schedule.js';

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
            }));
            grid.previousElementSibling = element('h3');
            grid.querySelectorAll = () => grid.cards;
            return grid;
        });
        const section = element('section');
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
