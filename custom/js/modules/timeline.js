/**
 * KERI Timeline
 * Shared by the standalone page and the WordPress embed.
 * Renders eras/events from timeline.json into .keri-timeline.
 *
 * data-src  — JSON URL (default: timeline.json)
 * data-css  — stylesheet URL to inject if none is linked yet
 *             (WordPress uses /custom/css/_timeline.css)
 */

const DEFAULT_SRC = 'timeline.json';
const DEFAULT_CSS = '/custom/css/_timeline.css';

function ensureStylesheet(root) {
    if (document.querySelector('link[data-keri-timeline-css], link[href*="timeline.css"]')) {
        return;
    }
    const href = (root && root.getAttribute('data-css')) || DEFAULT_CSS;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-keri-timeline-css', '1');
    document.head.appendChild(link);
}

export function initTimeline() {
    const root = document.querySelector('.keri-timeline');
    if (!root) return;

    ensureStylesheet(root);

    const state = { cats: new Set(), milestones: false, q: '' };
    let data = null;

    function $(id) {
        return root.querySelector('#' + id);
    }

    function el(tag, attrs, children) {
        const node = document.createElement(tag);
        if (attrs) {
            Object.keys(attrs).forEach(function (k) {
                const v = attrs[k];
                if (v === null || v === undefined || v === false) return;
                if (k === 'class') node.className = v;
                else if (k === 'text') node.textContent = v;
                else if (k === 'style') node.setAttribute('style', v);
                else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
                else node.setAttribute(k, v);
            });
        }
        (children || []).forEach(function (c) {
            if (c === null || c === undefined || c === false) return;
            node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        });
        return node;
    }

    function yearOf(ev) {
        return parseInt(ev.date.slice(0, 4), 10);
    }

    function seconds(at) {
        const p = at.split(':').map(Number);
        return p[0] * 3600 + p[1] * 60 + p[2];
    }

    function shortTime(at) {
        return at.replace(/^00:/, '');
    }

    function catColor(id) {
        return 'var(--kt-c-' + id + ')';
    }

    function matches(ev) {
        if (!state.cats.has(ev.category)) return false;
        if (state.milestones && ev.importance < 3) return false;
        if (state.q) {
            const hay = (ev.title + ' ' + ev.summary + ' ' + (ev.quote || '') + ' ' + (ev.note || '') + ' ' + ev.display).toLowerCase();
            if (hay.indexOf(state.q) === -1) return false;
        }
        return true;
    }

    function renderHeader() {
        const m = data.meta;
        const title = $('kt-title');
        const subtitle = $('kt-subtitle');
        const scope = $('kt-scope');
        const compiled = $('kt-compiled');
        if (title) title.textContent = m.title;
        if (subtitle) subtitle.textContent = m.subtitle;
        if (scope) scope.textContent = m.scope;
        if (compiled) compiled.textContent = '· compiled ' + m.compiled;

        const years = data.events.map(yearOf);
        const done = data.events.filter(function (e) { return e.status === 'done'; });
        const stats = [
            [Math.min.apply(null, years) + '–' + Math.max.apply(null, years), 'Span'],
            [data.events.length, 'Events'],
            [data.events.filter(function (e) { return e.importance === 3; }).length, 'Milestones'],
            [data.events.length - done.length, 'Still ahead'],
            [Object.keys(data.sources).length, 'Sources']
        ];
        const ul = $('kt-stats');
        if (ul) {
            ul.textContent = '';
            stats.forEach(function (s) {
                ul.appendChild(el('li', null, [el('b', { text: String(s[0]) }), el('span', { text: s[1] })]));
            });
        }

        const sl = $('kt-source-list');
        if (sl) {
            sl.textContent = '';
            Object.keys(data.sources).forEach(function (k) {
                const s = data.sources[k];
                const li = el('li');
                if (s.url) {
                    li.appendChild(el('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.label }));
                } else {
                    li.appendChild(document.createTextNode(s.label));
                }
                sl.appendChild(li);
            });
        }
    }

    function renderChips() {
        const box = $('kt-chips');
        if (!box) return;
        box.textContent = '';

        const all = el('button', {
            class: 'kt-chip plain', type: 'button', 'aria-pressed': 'true', text: 'All',
            onclick: function () {
                const allOn = state.cats.size === data.categories.length;
                state.cats = new Set(allOn ? [] : data.categories.map(function (c) { return c.id; }));
                syncChips();
                render();
            }
        });
        box.appendChild(all);

        data.categories.forEach(function (c) {
            const n = data.events.filter(function (e) { return e.category === c.id; }).length;
            box.appendChild(el('button', {
                class: 'kt-chip', type: 'button', 'data-cat': c.id, 'aria-pressed': 'true',
                title: c.description, style: '--c:' + catColor(c.id),
                text: c.label + ' ' + n,
                onclick: function () {
                    if (state.cats.size === data.categories.length) state.cats = new Set([c.id]);
                    else if (state.cats.has(c.id)) state.cats.delete(c.id);
                    else state.cats.add(c.id);
                    if (state.cats.size === 0) state.cats = new Set(data.categories.map(function (x) { return x.id; }));
                    syncChips();
                    render();
                }
            }));
        });
    }

    function syncChips() {
        const chips = root.querySelectorAll('#kt-chips .kt-chip');
        chips.forEach(function (ch) {
            const id = ch.getAttribute('data-cat');
            const on = id ? state.cats.has(id) : state.cats.size === data.categories.length;
            ch.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    function renderOverview(visible) {
        const years = data.events.map(yearOf);
        const min = Math.min.apply(null, years);
        const max = Math.max.apply(null, years);
        const n = max - min + 1;
        const dots = $('kt-ov-dots');
        const yrs = $('kt-ov-years');
        const eras = $('kt-ov-eras');
        if (!dots || !yrs || !eras) return;

        [dots, yrs, eras].forEach(function (g) {
            g.textContent = '';
            g.style.setProperty('--years', n);
        });

        for (let y = min; y <= max; y++) {
            const evs = visible.filter(function (e) { return yearOf(e) === y; })
                .sort(function (a, b) { return b.importance - a.importance || a.date.localeCompare(b.date); });
            const col = el('button', {
                class: 'kt-ov-col', type: 'button', 'data-year': y, disabled: evs.length ? null : 'disabled',
                'aria-label': y + ': ' + evs.length + ' events',
                onclick: (function (yy) {
                    return function () {
                        const t = root.querySelector('.kt-event[data-year="' + yy + '"]');
                        if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    };
                })(y)
            });
            evs.forEach(function (e) {
                col.appendChild(el('span', {
                    class: 'kt-ov-dot' + (e.importance === 3 ? ' big' : '') + (e.status !== 'done' ? ' open' : ''),
                    style: '--c:' + catColor(e.category), title: e.display + ': ' + e.title
                }));
            });
            dots.appendChild(col);
            yrs.appendChild(el('div', { class: 'kt-ov-year', text: String(y) }));
        }

        data.eras.forEach(function (era) {
            const from = parseInt(era.from, 10);
            const to = parseInt(era.to, 10);
            eras.appendChild(el('a', {
                class: 'kt-ov-era', href: '#era-' + era.id, text: era.label,
                style: 'grid-column:' + (from - min + 1) + ' / ' + (to - min + 2)
            }));
        });
    }

    function sourceHref(s, at) {
        if (!s.url) return null;
        if (!at) return s.url;
        const sep = s.url.indexOf('#') === -1 ? '#' : '&';
        return s.url + sep + 't=' + seconds(at);
    }

    function sourceItem(ref) {
        const s = data.sources[ref.source] || { label: ref.source };
        const li = el('li');
        const timed = sourceHref(s, ref.at);
        if (ref.at && timed) {
            li.appendChild(el('a', {
                class: 'ts', target: '_blank', rel: 'noopener',
                href: timed,
                text: shortTime(ref.at)
            }));
            li.appendChild(document.createTextNode(' · '));
        } else if (ref.at) {
            li.appendChild(el('span', { class: 'ts', text: shortTime(ref.at) }));
            li.appendChild(document.createTextNode(' · '));
        }
        if (s.url) {
            li.appendChild(el('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.label }));
        } else {
            li.appendChild(document.createTextNode(s.label));
        }
        if (ref.note) li.appendChild(el('span', { class: 'src-note', text: ' ' + ref.note }));
        return li;
    }

    function quoteSource(ev) {
        const ref = (ev.sources || [])[0];
        const s = ref && data.sources[ref.source];
        return s ? s.label : '';
    }

    function eventNode(ev, showYear) {
        const cat = data.categories.filter(function (c) { return c.id === ev.category; })[0];
        const y = yearOf(ev);
        const dateBits = [];
        const rest = ev.display.replace(String(y), '').replace(/\s+/g, ' ').trim();
        let wide;
        if (!showYear) {
            wide = ev.display;
        } else if (ev.precision === 'range' || ev.precision === 'approx' || !rest) {
            wide = ev.display !== String(y) ? ev.display : '';
        } else {
            wide = rest;
        }
        if (showYear) dateBits.push(el('span', { class: 'yr', text: String(y) }));
        if (wide) dateBits.push(el('span', { class: 'd-wide', text: wide }));
        dateBits.push(el('span', { class: 'd-narrow', text: ev.display }));

        const meta = el('div', { class: 'kt-ev-meta' }, [
            el('span', { text: cat ? cat.label : ev.category }),
            ev.status === 'expected' ? el('span', { class: 'kt-badge', text: 'Expected' }) : null,
            ev.status === 'forecast' ? el('span', { class: 'kt-badge', text: 'Forecast' }) : null
        ]);

        const card = el('div', { class: 'kt-ev-card' }, [
            meta,
            el('h3', { class: 'kt-ev-title' }, [el('a', { href: '#' + ev.id, text: ev.title })]),
            el('p', { class: 'kt-ev-summary', text: ev.summary }),
            ev.quote ? el('blockquote', { class: 'kt-ev-quote' }, [
                document.createTextNode('“' + ev.quote + '”'),
                el('cite', { text: quoteSource(ev) })
            ]) : null,
            ev.note ? el('p', { class: 'kt-ev-note' }, [el('b', { text: 'Dating note. ' }), document.createTextNode(ev.note)]) : null,
            el('details', { class: 'kt-ev-sources' }, [
                el('summary', { text: 'Sources (' + ev.sources.length + ')' }),
                el('ul', null, ev.sources.map(sourceItem))
            ])
        ]);

        return el('article', {
            class: 'kt-event imp-' + ev.importance + ' st-' + ev.status,
            id: ev.id, 'data-year': y, style: '--c:' + catColor(ev.category)
        }, [
            el('div', { class: 'kt-ev-date' }, dateBits),
            el('div', { class: 'kt-ev-node' }),
            card
        ]);
    }

    function render() {
        const visible = data.events.filter(matches);
        const timeline = $('kt-timeline');
        const count = $('kt-count');
        if (!timeline) return;

        timeline.textContent = '';
        if (count) {
            count.textContent = visible.length === data.events.length
                ? data.events.length + ' events'
                : visible.length + ' of ' + data.events.length + ' events';
        }

        renderOverview(visible);

        if (!visible.length) {
            timeline.appendChild(el('p', { class: 'kt-empty', text: 'Nothing matches these filters.' }));
            return;
        }

        data.eras.forEach(function (era) {
            const evs = visible.filter(function (e) { return e.era === era.id; });
            if (!evs.length) return;
            const list = el('div', { class: 'kt-events' });
            let lastYear = null;
            evs.forEach(function (ev) {
                const y = yearOf(ev);
                list.appendChild(eventNode(ev, y !== lastYear));
                lastYear = y;
            });
            timeline.appendChild(el('section', { class: 'kt-era', id: 'era-' + era.id }, [
                el('div', { class: 'kt-era-head' }, [
                    el('div', { class: 'kt-era-range', text: era.from + '–' + era.to }),
                    el('div', { class: 'kt-era-title' }, [
                        el('h2', { text: era.label }),
                        el('p', { text: era.description })
                    ])
                ]),
                list
            ]));
        });
    }

    function bindControls() {
        const milestones = $('kt-milestones');
        const search = $('kt-search');
        if (milestones) {
            milestones.addEventListener('change', function (e) {
                state.milestones = e.target.checked;
                render();
            });
        }
        if (search) {
            search.addEventListener('input', function (e) {
                state.q = e.target.value.trim().toLowerCase();
                render();
            });
        }
    }

    function init(json) {
        data = json;
        data.events.sort(function (a, b) { return a.date.localeCompare(b.date); });
        state.cats = new Set(data.categories.map(function (c) { return c.id; }));
        renderHeader();
        renderChips();
        render();
        bindControls();

        if (location.hash) {
            const t = document.getElementById(location.hash.slice(1));
            if (t) t.scrollIntoView();
        }
    }

    const src = root.getAttribute('data-src') || DEFAULT_SRC;
    fetch(src, { cache: 'no-store' })
        .then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        })
        .then(init)
        .catch(function (err) {
            const timeline = $('kt-timeline');
            if (timeline) {
                timeline.appendChild(el('p', {
                    class: 'kt-empty',
                    text: 'Could not load timeline data (' + err.message + ').'
                }));
            }
        });
}
