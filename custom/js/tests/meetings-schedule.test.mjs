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
