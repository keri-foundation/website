(function initBackToTop() {
    const btn = document.getElementById('backToTop');
    const sentinel = document.getElementById('backToTopSentinel');
    if (!btn) return;
    const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scrollY = () =>
        window.scrollY
        || document.documentElement.scrollTop
        || document.body.scrollTop
        || 0;
    const threshold = () => Math.min(Math.round(window.innerHeight * 0.35), 240);
    const setVisible = (show) => btn.classList.toggle('is-visible', !!show);
    const syncFromScroll = () => setVisible(scrollY() > threshold());

    if (sentinel && 'IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            setVisible(!entry.isIntersecting && scrollY() > threshold());
        }, { root: null, threshold: 0 });
        io.observe(sentinel);
    }

    let ticking = false;
    const onScroll = () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
            ticking = false;
            syncFromScroll();
        });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.visualViewport?.addEventListener('scroll', onScroll, { passive: true });
    window.visualViewport?.addEventListener('resize', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    syncFromScroll();

    btn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
    });
})();

(function () {
    const nav = document.getElementById('vSiteNav');
    if (!nav) return;
    nav.dataset.vNavInit = 'true';
    const triggers = nav.querySelectorAll('.v-site-nav-trigger');
    const panels = nav.querySelectorAll('.v-site-nav-panel');
    const mobileToggle = document.getElementById('vNavMobileToggle');
    const mobileBody = document.getElementById('vSiteNavBody');
    const mobileMq = window.matchMedia('(max-width: 640px)');

    function isMobile() {
        return mobileMq.matches;
    }

    function closeAllPanels() {
        triggers.forEach((t) => t.setAttribute('aria-expanded', 'false'));
        panels.forEach((p) => { p.hidden = true; });
    }

    function setMobileMenuOpen(open) {
        if (!mobileToggle || !mobileBody) return;
        if (!isMobile()) {
            mobileBody.hidden = false;
            mobileToggle.setAttribute('aria-expanded', 'false');
            mobileToggle.textContent = 'Menu';
            return;
        }
        mobileBody.hidden = !open;
        mobileToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        mobileToggle.textContent = open ? 'Close menu' : 'Menu';
    }

    function closeEverything() {
        closeAllPanels();
        setMobileMenuOpen(false);
    }

    function openPanel(name) {
        const panel = nav.querySelector(`.v-site-nav-panel[data-panel="${name}"]`);
        const trigger = nav.querySelector(`.v-site-nav-trigger[data-panel="${name}"]`);
        if (!panel || !trigger) return;
        if (isMobile()) setMobileMenuOpen(true);
        const wasOpen = trigger.getAttribute('aria-expanded') === 'true';
        closeAllPanels();
        if (!wasOpen) {
            trigger.setAttribute('aria-expanded', 'true');
            panel.hidden = false;
        }
    }

    triggers.forEach((trigger) => {
        trigger.addEventListener('click', () => openPanel(trigger.dataset.panel));
    });

    if (mobileToggle) {
        mobileToggle.addEventListener('click', () => {
            const open = mobileToggle.getAttribute('aria-expanded') !== 'true';
            if (open) {
                setMobileMenuOpen(true);
            } else {
                closeEverything();
                mobileToggle.focus();
            }
        });
    }

    document.addEventListener('click', (event) => {
        if (!nav.contains(event.target)) closeEverything();
    });

    nav.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        const openTrigger = nav.querySelector('.v-site-nav-trigger[aria-expanded="true"]');
        if (openTrigger) {
            event.preventDefault();
            closeAllPanels();
            openTrigger.focus();
            return;
        }
        if (isMobile() && mobileToggle && mobileToggle.getAttribute('aria-expanded') === 'true') {
            event.preventDefault();
            closeEverything();
            mobileToggle.focus();
        }
    });

    mobileMq.addEventListener('change', () => {
        if (!isMobile()) {
            if (mobileBody) mobileBody.hidden = false;
            const defaultPanel = nav.dataset.defaultPanel;
            if (defaultPanel) openPanel(defaultPanel);
        } else {
            closeAllPanels();
            setMobileMenuOpen(false);
        }
    });

    if (isMobile()) {
        setMobileMenuOpen(false);
    } else if (mobileBody) {
        mobileBody.hidden = false;
        const defaultPanel = nav.dataset.defaultPanel;
        if (defaultPanel) openPanel(defaultPanel);
    }

})();

(function () {
    const root = document.getElementById('talkCatalog');
    if (!root) return;
    const rows = Array.from(root.querySelectorAll('.talk-row'));
    const queryInput = document.getElementById('talkQuery');
    const speakerSelect = document.getElementById('talkSpeaker');
    const eventSelect = document.getElementById('talkEvent');
    const dateSelect = document.getElementById('talkDate');
    const kindSelect = document.getElementById('talkKind');
    const watchHint = document.getElementById('watchListsHint');
    const groupsEl = document.getElementById('talkGroups');
    const flatList = document.getElementById('talkFlatList');
    const groups = Array.from(root.querySelectorAll('.talk-event'));
    const homeList = new Map(rows.map((row) => [row, row.parentElement]));
    const status = document.getElementById('talkCatalogStatus');
    const empty = document.getElementById('talkEmpty');
    const clearBtn = document.getElementById('talkFiltersClear');
    const listButtons = Array.from(root.querySelectorAll('#watchLists [data-list]'));
    const params = new URLSearchParams(window.location.search);
    const defaultWatchHint = watchHint ? watchHint.textContent : '';
    const lists = new Map();
    listButtons.forEach((btn) => {
        const id = btn.dataset.list || '';
        if (!id) return;
        lists.set(id, (btn.dataset.videos || '').split('|').filter(Boolean));
    });
    let activeList = '';
    const fromUrl = params.get('list');
    if (fromUrl && lists.has(fromUrl)) activeList = fromUrl;

    function optionCatalog(select) {
        if (!select) return [];
        return Array.from(select.options)
            .filter((option) => option.value)
            .map((option) => ({ value: option.value, label: option.textContent }));
    }

    const speakerOptions = optionCatalog(speakerSelect);
    const eventOptions = optionCatalog(eventSelect);
    const dateOptions = optionCatalog(dateSelect);
    const kindOptions = optionCatalog(kindSelect);

    function setControl(el, key) {
        if (!el) return;
        const value = params.get(key);
        if (!value) return;
        if (el.tagName === 'SELECT') {
            const match = Array.from(el.options).some((option) => option.value === value);
            if (match) el.value = value;
            return;
        }
        el.value = value;
    }

    setControl(queryInput, 'q');
    setControl(speakerSelect, 'speaker');
    setControl(eventSelect, 'event');
    setControl(dateSelect, 'date');
    setControl(kindSelect, 'kind');

    function selected(el) {
        return el ? el.value : '';
    }

    function rowSpeakers(row) {
        return (row.getAttribute('data-speakers') || '').split('|').filter(Boolean);
    }

    function rowMatches(row, filters) {
        const terms = filters.terms || [];
        const speakers = rowSpeakers(row);
        const haystack = row.getAttribute('data-search') || '';
        return terms.every((term) => haystack.includes(term))
            && (!filters.listSet || filters.listSet.has(row.getAttribute('data-key') || ''))
            && (!filters.speaker || speakers.includes(filters.speaker))
            && (!filters.eventId || row.getAttribute('data-event') === filters.eventId)
            && (!filters.when || row.getAttribute('data-when') === filters.when)
            && (!filters.kind || row.getAttribute('data-kind') === filters.kind);
    }

    function orderRows(keys) {
        if (!keys) {
            if (flatList) {
                flatList.classList.remove('is-ordered');
                flatList.hidden = true;
            }
            if (groupsEl) groupsEl.hidden = false;
            rows.forEach((row) => {
                const home = homeList.get(row);
                if (home) home.appendChild(row);
            });
            return;
        }
        if (groupsEl) groupsEl.hidden = true;
        if (!flatList) return;
        flatList.hidden = false;
        const byKey = new Map(rows.map((row) => [row.getAttribute('data-key'), row]));
        keys.forEach((key) => {
            const row = byKey.get(key);
            if (row) flatList.appendChild(row);
        });
        rows.forEach((row) => {
            if (!keys.includes(row.getAttribute('data-key'))) flatList.appendChild(row);
        });
        flatList.classList.add('is-ordered');
    }

    function syncGroups() {
        groups.forEach((group) => {
            const members = rows.filter((row) => homeList.get(row)?.closest('.talk-event') === group);
            const shown = members.filter((row) => !row.hidden).length;
            group.hidden = shown === 0;
            const countEl = group.querySelector('.talk-event-count');
            if (!countEl) return;
            const noun = shown === 1 ? 'video' : 'videos';
            countEl.textContent = shown === members.length
                ? `${members.length} ${noun}`
                : `${shown} of ${members.length}`;
        });
    }

    function rebuildSelect(select, catalog, allLabel, available, current) {
        if (!select) return '';
        const keep = current && available.has(current) ? current : '';
        select.replaceChildren();
        const all = document.createElement('option');
        all.value = '';
        all.textContent = allLabel;
        select.appendChild(all);
        catalog.forEach((entry) => {
            if (!available.has(entry.value)) return;
            const option = document.createElement('option');
            option.value = entry.value;
            option.textContent = entry.label;
            select.appendChild(option);
        });
        select.value = keep;
        return keep;
    }

    function applyFilters() {
        const terms = selected(queryInput).trim().toLowerCase().split(/\s+/).filter(Boolean);
        let speaker = selected(speakerSelect);
        let eventId = selected(eventSelect);
        let when = selected(dateSelect);
        let kind = selected(kindSelect);
        const listKeys = activeList ? lists.get(activeList) || [] : null;
        const listSet = listKeys ? new Set(listKeys) : null;
        orderRows(listKeys);

        const speakersAvailable = new Set();
        rows.filter((row) => rowMatches(row, { terms, eventId, when, kind, listSet }))
            .forEach((row) => rowSpeakers(row).forEach((name) => speakersAvailable.add(name)));
        speaker = rebuildSelect(speakerSelect, speakerOptions, 'All speakers', speakersAvailable, speaker);

        const eventsAvailable = new Set();
        rows.filter((row) => rowMatches(row, { terms, speaker, when, kind, listSet }))
            .forEach((row) => eventsAvailable.add(row.getAttribute('data-event') || ''));
        eventId = rebuildSelect(eventSelect, eventOptions, 'All events', eventsAvailable, eventId);

        const datesAvailable = new Set();
        rows.filter((row) => rowMatches(row, { terms, speaker, eventId, kind, listSet }))
            .forEach((row) => datesAvailable.add(row.getAttribute('data-when') || ''));
        when = rebuildSelect(dateSelect, dateOptions, 'All dates', datesAvailable, when);

        if (kindSelect) {
            const kindsAvailable = new Set();
            rows.filter((row) => rowMatches(row, { terms, speaker, eventId, when, listSet }))
                .forEach((row) => kindsAvailable.add(row.getAttribute('data-kind') || ''));
            kind = rebuildSelect(kindSelect, kindOptions, 'All', kindsAvailable, kind);
        }

        let shown = 0;
        rows.forEach((row) => {
            const match = rowMatches(row, { terms, speaker, eventId, when, kind, listSet });
            row.hidden = !match;
            if (match) shown += 1;
        });
        const listButton = listButtons.find((btn) => (btn.dataset.list || '') === activeList);
        const listLabel = listButton ? (listButton.dataset.label || activeList) : '';
        if (watchHint) {
            watchHint.textContent = activeList && listButton && listButton.dataset.description
                ? listButton.dataset.description
                : defaultWatchHint;
        }
        listButtons.forEach((btn) => {
            btn.setAttribute('aria-pressed', String((btn.dataset.list || '') === activeList));
        });
        if (status) {
            if (activeList && listKeys) {
                const noun = listKeys.length === 1 ? 'video' : 'videos';
                status.textContent = shown === listKeys.length
                    ? `${shown} ${noun} in ${listLabel}`
                    : `${shown} of ${listKeys.length} ${noun} in ${listLabel}`;
            } else {
                const totalNoun = rows.length === 1 ? 'video' : 'videos';
                status.textContent = shown === rows.length
                    ? `${rows.length} ${totalNoun}`
                    : `${shown} of ${rows.length} ${totalNoun}`;
            }
        }
        if (empty) empty.hidden = shown !== 0;
        if (!activeList) syncGroups();
        updateClearEnabled(!terms.length && !speaker && !eventId && !when && !kind && !activeList);

        const next = new URLSearchParams(window.location.search);
        ['q', 'speaker', 'event', 'date', 'kind', 'list'].forEach((key) => next.delete(key));
        const typed = selected(queryInput).trim();
        if (typed) next.set('q', typed);
        if (speaker) next.set('speaker', speaker);
        if (eventId) next.set('event', eventId);
        if (when) next.set('date', when);
        if (kind) next.set('kind', kind);
        if (activeList) next.set('list', activeList);
        const search = next.toString();
        const url = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
        const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (current !== url) history.replaceState(null, '', url);
    }

    let clearTranscriptSearch = () => {};
    let transcriptSearchActive = () => false;

    function updateClearEnabled(filtersIdle) {
        if (!clearBtn) return;
        clearBtn.disabled = filtersIdle && !transcriptSearchActive();
    }

    if (queryInput) queryInput.addEventListener('input', applyFilters);
    [speakerSelect, eventSelect, dateSelect, kindSelect].forEach((el) => {
        if (el) el.addEventListener('change', applyFilters);
    });
    listButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            activeList = btn.dataset.list || '';
            applyFilters();
            btn.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
        });
    });
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            if (queryInput) queryInput.value = '';
            [speakerSelect, eventSelect, dateSelect, kindSelect].forEach((el) => {
                if (el) el.value = '';
            });
            activeList = '';
            clearTranscriptSearch();
            applyFilters();
            if (queryInput) queryInput.focus();
        });
    }

    const watchScroller = root.querySelector('.watch-list-scroller');
    const watchOptions = root.querySelector('.watch-list-options');
    function syncWatchListMore() {
        if (!watchScroller || !watchOptions) return;
        const slack = 2;
        const more = watchOptions.scrollWidth - watchOptions.clientWidth - watchOptions.scrollLeft > slack;
        watchScroller.classList.toggle('can-scroll-more', more);
    }
    if (watchOptions) {
        watchOptions.addEventListener('scroll', syncWatchListMore, { passive: true });
        window.addEventListener('resize', syncWatchListMore);
        if (typeof ResizeObserver === 'function') {
            new ResizeObserver(syncWatchListMore).observe(watchOptions);
        }
        syncWatchListMore();
    }

    applyFilters();
    initTranscriptSearch();

    function initTranscriptSearch() {
        const input = document.getElementById('transcriptQuery');
        const matchCaseInput = document.getElementById('transcriptMatchCase');
        const status = document.getElementById('transcriptSearchStatus');
        const results = document.getElementById('transcriptSearchResults');
        if (!input || !status || !results) return;

        const MAX_HITS = 80;
        let indexPromise = null;
        let timer = null;
        let generation = 0;

        const params = new URLSearchParams(window.location.search);
        if (params.get('tq')) input.value = params.get('tq');
        if (matchCaseInput) matchCaseInput.checked = params.get('tc') === '1';

        function matchCaseOn() {
            return !!(matchCaseInput && matchCaseInput.checked);
        }

        function loadIndex() {
            if (!indexPromise) {
                indexPromise = fetch('/v/search.generated.json', { cache: 'no-cache' }).then((res) => {
                    if (!res.ok) throw new Error(String(res.status));
                    return res.json();
                });
            }
            return indexPromise;
        }

        function escapeHtml(value) {
            return String(value).replace(/[&<>"']/g, (ch) => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[ch]));
        }

        function highlight(text, query, matchCase) {
            const haystack = matchCase ? text : text.toLowerCase();
            const needle = matchCase ? query : query.toLowerCase();
            let html = '';
            let i = 0;
            while (i < text.length) {
                const at = haystack.indexOf(needle, i);
                if (at === -1) {
                    html += escapeHtml(text.slice(i));
                    break;
                }
                html += `${escapeHtml(text.slice(i, at))}<mark>${escapeHtml(text.slice(at, at + query.length))}</mark>`;
                i = at + query.length;
            }
            return html;
        }

        function formatTime(totalSec) {
            const whole = Math.max(0, Math.floor(totalSec));
            const h = Math.floor(whole / 3600);
            const m = Math.floor((whole % 3600) / 60);
            const s = whole % 60;
            return h > 0
                ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
                : `${m}:${String(s).padStart(2, '0')}`;
        }

        function formatStart(seconds) {
            const n = Number(seconds);
            if (!Number.isFinite(n) || n < 0) return '0';
            return String(Math.round(n * 1000) / 1000);
        }

        function syncQueryUrl(query, matchCase) {
            const next = new URLSearchParams(window.location.search);
            if (query) next.set('tq', query);
            else next.delete('tq');
            if (matchCase) next.set('tc', '1');
            else next.delete('tc');
            const search = next.toString();
            const url = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
            const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
            if (current !== url) history.replaceState(null, '', url);
        }

        async function runSearch(query) {
            const token = ++generation;
            const matchCase = matchCaseOn();
            results.replaceChildren();
            if (query.length < 2) {
                status.textContent = query.length === 1 ? 'Type at least 2 characters…' : '';
                return;
            }
            status.textContent = 'Loading transcripts…';
            let index;
            try {
                index = await loadIndex();
            } catch {
                if (token !== generation) return;
                status.textContent = 'Could not load the transcript index.';
                return;
            }
            if (token !== generation) return;
            const talks = Array.isArray(index.talks) ? index.talks : [];
            const cues = Array.isArray(index.cues) ? index.cues : [];
            const needle = matchCase ? query : query.toLowerCase();
            const hits = [];
            for (let i = 0; i < cues.length; i++) {
                const cue = cues[i];
                const text = String(cue[2] || '');
                const haystack = matchCase ? text : text.toLowerCase();
                if (!haystack.includes(needle)) continue;
                hits.push({ talk: cue[0], start: cue[1], text, index: i });
                if (hits.length >= MAX_HITS) break;
            }
            if (!hits.length) {
                status.textContent = `No results for “${query}”`;
                return;
            }
            const truncated = hits.length >= MAX_HITS;
            status.textContent = `${truncated ? `${MAX_HITS}+` : hits.length} result${hits.length === 1 ? '' : 's'}`;
            const groups = [];
            const byTalk = new Map();
            hits.forEach((hit) => {
                let group = byTalk.get(hit.talk);
                if (!group) {
                    group = { talk: talks[hit.talk], hits: [] };
                    byTalk.set(hit.talk, group);
                    groups.push(group);
                }
                group.hits.push(hit);
            });
            const frag = document.createDocumentFragment();
            groups.forEach((group) => {
                if (!group.talk) return;
                const section = document.createElement('section');
                section.className = 'transcript-hit-group';
                const head = document.createElement('div');
                head.className = 'transcript-hit-head';
                const title = document.createElement('div');
                title.className = 'transcript-hit-title';
                const titleLink = document.createElement('a');
                titleLink.href = group.talk.href;
                titleLink.textContent = group.talk.title;
                title.appendChild(titleLink);
                head.appendChild(title);
                if (group.talk.event) {
                    const event = document.createElement('p');
                    event.className = 'transcript-hit-event';
                    event.textContent = group.talk.event;
                    head.appendChild(event);
                }
                section.appendChild(head);
                group.hits.forEach((hit) => {
                    const link = document.createElement('a');
                    link.className = 'transcript-hit';
                    const start = formatStart(hit.start);
                    link.href = `${group.talk.href}&t=${start}`;
                    const before = hit.index > 0 && cues[hit.index - 1][0] === hit.talk
                        ? String(cues[hit.index - 1][2] || '')
                        : '';
                    const after = hit.index + 1 < cues.length && cues[hit.index + 1][0] === hit.talk
                        ? String(cues[hit.index + 1][2] || '')
                        : '';
                    const snippet = [before, hit.text, after].filter(Boolean).join(' ');
                    link.innerHTML = `<span class="transcript-hit-time">${escapeHtml(formatTime(Number(hit.start) || 0))}</span>${highlight(snippet, query, matchCase)}`;
                    section.appendChild(link);
                });
                frag.appendChild(section);
            });
            results.appendChild(frag);
        }

        const scheduleSearch = () => {
            const query = input.value.trim();
            const matchCase = matchCaseOn();
            syncQueryUrl(query, matchCase);
            updateClearEnabled(
                !selected(queryInput).trim()
                && !selected(speakerSelect)
                && !selected(eventSelect)
                && !selected(dateSelect)
                && !selected(kindSelect)
                && !activeList
            );
            clearTimeout(timer);
            generation += 1;
            timer = setTimeout(() => runSearch(query), 300);
        };

        transcriptSearchActive = () => !!(input.value.trim() || matchCaseOn());
        clearTranscriptSearch = () => {
            input.value = '';
            if (matchCaseInput) matchCaseInput.checked = false;
            clearTimeout(timer);
            generation += 1;
            results.replaceChildren();
            status.textContent = '';
            syncQueryUrl('', false);
        };

        input.addEventListener('input', scheduleSearch);
        if (matchCaseInput) {
            matchCaseInput.addEventListener('change', scheduleSearch);
        }

        updateClearEnabled(
            !selected(queryInput).trim()
            && !selected(speakerSelect)
            && !selected(eventSelect)
            && !selected(dateSelect)
            && !selected(kindSelect)
            && !activeList
        );
        if (input.value.trim()) runSearch(input.value.trim());
    }
})();
