/**
 * Shared video gallery app. Content comes from index.json next to index.html.
 * Override config path with: window.GALLERY_CONFIG = 'index.json';
 * Site chrome is stamped from brand.json. Optional config.brand overrides it.
 * Audience labels come from /v/targetGroups.json (stamped at build). A gallery
 * may override with its own index.json targetGroups catalog.
 *
 * Posters: video.poster, then videos[].speakerImages (parallel to speakers),
 * then defaultPoster.
 */
(function () {
    'use strict';

    // landing-pages replaces the marker with the site brand object.
    const SITE_BRAND = /*__SITE_BRAND__*/ null;
    // landing-pages replaces the marker with /v/targetGroups.json.
    const SITE_TARGET_GROUPS = /*__SITE_TARGET_GROUPS__*/ null;

    const BRAND_COLOR_VARS = {
        ink: '--ink',
        muted: '--muted',
        bg: '--bg',
        panel: '--panel',
        stone: '--stone',
        speaker: '--speaker',
        accent: '--accent',
        link: '--link',
        onInk: '--on-ink',
        hover: '--hover',
        play: '--play',
        playPress: '--play-press',
        surface: '--surface',
        surface2: '--surface-2',
        surface3: '--surface-3',
        surface4: '--surface-4',
        surface5: '--surface-5'
    };

    let videos = [];
    let transcriptsDir = '';
    let defaultPoster = '';
    let dayOrder = [];
    let topClips = [];
    let promoVideoEl = null;
    let audienceCatalog = [];
    let activeAudience = '';

    function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function motionSafeBehavior() {
        return prefersReducedMotion() ? 'auto' : 'smooth';
    }

    function getFocusableElements(root) {
        if (!root) return [];
        const selector = [
            'a[href]',
            'button:not([disabled])',
            'input:not([disabled])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            'video[controls]',
            '[tabindex]:not([tabindex="-1"])'
        ].join(', ');
        return Array.from(root.querySelectorAll(selector)).filter((el) => {
            if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
            if (el.closest('[hidden]')) return false;
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        });
    }

    function setBackgroundAriaHidden(hidden) {
        Array.from(document.body.children).forEach((el) => {
            if (el === videoModalOverlay) return;
            if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'SVG') return;
            if (hidden) {
                el.setAttribute('aria-hidden', 'true');
                el.setAttribute('data-modal-hidden', 'true');
            } else if (el.getAttribute('data-modal-hidden') === 'true') {
                el.removeAttribute('aria-hidden');
                el.removeAttribute('data-modal-hidden');
            }
        });
    }

    function hasTransientUserActivation() {
        try {
            return Boolean(navigator.userActivation && navigator.userActivation.isActive);
        } catch {
            return false;
        }
    }

    function focusModalPlayControl() {
        if (isCoarsePointer() || !videoModalOverlay) return;
        const playBtn = videoModalOverlay.querySelector('.video-modal-player .plyr__control--overlaid');
        if (playBtn && typeof playBtn.focus === 'function') {
            playBtn.focus({ preventScroll: true });
            return;
        }
        if (modalVideoEl && typeof modalVideoEl.focus === 'function') {
            modalVideoEl.focus({ preventScroll: true });
        }
    }

    function resolveAssetUrl(path) {
        if (!path) return path;
        if (/^(https?:)?\/\//i.test(path) || path.startsWith('/')) return path;
        return new URL(path, window.location.href).href;
    }

    const plyrConfig = {
        seekTime: 10,
        controls: ['play-large', 'rewind', 'play', 'fast-forward', 'progress', 'current-time', 'duration', 'mute', 'volume', 'captions', 'settings', 'fullscreen'],
        settings: ['captions', 'speed'],
        speed: {
            selected: 1,
            options: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
        },
        iconUrl: 'https://cdn.plyr.io/3.8.4/plyr.svg',
        loadSprite: true,
        hideControls: true,
        clickToPlay: true,
        captions: {
            active: true,
            update: true,
            language: 'en'
        },
        storage: {
            enabled: false
        },
        fullscreen: {
            enabled: true,
            fallback: true,
            iosNative: true
        }
    };

    function isCoarsePointer() {
        return window.matchMedia('(hover: none) and (pointer: coarse)').matches
            || (('ontouchstart' in window) && navigator.maxTouchPoints > 0);
    }

    function getPlyrConfig(overrides = {}) {
        return { ...plyrConfig, ...overrides };
    }

    function getPlyrAudioConfig() {
        return {
            seekTime: plyrConfig.seekTime,
            controls: ['play', 'progress', 'current-time', 'duration', 'mute', 'settings'],
            settings: ['speed'],
            speed: plyrConfig.speed,
            iconUrl: plyrConfig.iconUrl,
            loadSprite: true,
            hideControls: false,
            clickToPlay: true,
            invertTime: false,
            storage: {
                enabled: false
            },
            fullscreen: {
                enabled: false
            }
        };
    }

    function audioPathFor(video) {
        if (!video) return '';
        if (video.audio) return video.audio;
        if (!video.path) return '';
        return String(video.path).replace(/\.mp4$/i, '.mp3');
    }

    function prepareVideoElement(videoEl) {
        if (!videoEl) return;
        videoEl.playsInline = true;
        videoEl.setAttribute('playsinline', '');
        videoEl.setAttribute('webkit-playsinline', '');
    }

    function setVideoSource(videoEl, url) {
        if (!videoEl) return;
        const source = videoEl.querySelector('source');
        if (url) {
            if (source) source.src = url;
            videoEl.src = url;
        } else {
            videoEl.removeAttribute('src');
            if (source) source.removeAttribute('src');
        }
        try { videoEl.load(); } catch {
            // Ignore load errors while swapping or releasing media.
        }
    }

    function playMedia(videoEl) {
        if (!videoEl) return Promise.resolve();
        const duration = Number(videoEl.duration);
        if (videoEl.ended || (Number.isFinite(duration) && duration > 0 && videoEl.currentTime >= duration - 0.15)) {
            try { videoEl.currentTime = 0; } catch {
                // Ignore seek errors on unloaded media.
            }
        }
        const player = videoEl._plyrPlayer;
        let attempt;
        try {
            attempt = player && typeof player.play === 'function' ? player.play() : videoEl.play();
        } catch (err) {
            attempt = Promise.reject(err);
        }
        if (!attempt || typeof attempt.catch !== 'function') return Promise.resolve();
        return attempt.catch(() => {
            // Do not call videoEl.load() here: after a blocked autoplay (clip hash URLs)
            // it resets the media element and Plyr's play button stops responding.
            const retry = videoEl.play();
            if (retry && typeof retry.catch === 'function') {
                return retry.catch((error) => {
                    console.warn('Video playback could not be started', error);
                });
            }
            return undefined;
        });
    }

    function isIosDevice() {
        return /iP(hone|od|ad)/.test(navigator.userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function isCaptionTextTrack(track) {
        return track && (track.kind === 'subtitles' || track.kind === 'captions');
    }

    function setCaptionTracksMode(videoEl, mode) {
        const tracks = videoEl?.textTracks;
        if (!tracks) return;
        if (mode !== 'showing') {
            for (let i = 0; i < tracks.length; i++) {
                if (isCaptionTextTrack(tracks[i]) && tracks[i].mode !== mode) {
                    tracks[i].mode = mode;
                }
            }
            return;
        }
        // Only the active language may be showing; others must be disabled
        // (not merely hidden) or Chromium/Firefox can flash their cues.
        enforceActiveCaptionTrack(videoEl);
    }

    function enforceActiveCaptionTrack(videoEl, preferredLang) {
        const tracks = videoEl?.textTracks;
        if (!tracks) return;
        const player = videoEl._plyrPlayer;
        const want = String(
            preferredLang
            || player?.language
            || videoEl.dataset.preferredCaptionLang
            || 'en'
        ).toLowerCase();
        let matched = false;
        for (let i = 0; i < tracks.length; i++) {
            if (!isCaptionTextTrack(tracks[i])) continue;
            const lang = String(tracks[i].language || '').toLowerCase();
            if (lang === want) {
                matched = true;
                // Keep cues available to Plyr without relying on other languages.
                if (tracks[i].mode !== 'showing') tracks[i].mode = 'showing';
            } else if (tracks[i].mode !== 'disabled') {
                tracks[i].mode = 'disabled';
            }
        }
        if (!matched) {
            for (let i = 0; i < tracks.length; i++) {
                if (!isCaptionTextTrack(tracks[i])) continue;
                if (tracks[i].mode !== 'showing') tracks[i].mode = 'showing';
                break;
            }
        }
    }

    function enableNativeFullscreenCaptions(videoEl) {
        document.documentElement.classList.add('ios-native-fullscreen');
        setCaptionTracksMode(videoEl, 'showing');
    }

    function disableNativeFullscreenCaptions(videoEl) {
        document.documentElement.classList.remove('ios-native-fullscreen');
        setCaptionTracksMode(videoEl, 'hidden');
        syncPlyrCaptions(videoEl);
    }

    function attachIosNativeCaptionBridge(videoEl, player) {
        if (!videoEl || videoEl.dataset.iosCaptionBridge === 'true') return;
        videoEl.dataset.iosCaptionBridge = 'true';

        const keepNativeTracksShowing = () => {
            if (!videoEl.webkitDisplayingFullscreen) return;
            setCaptionTracksMode(videoEl, 'showing');
        };

        videoEl.addEventListener('webkitbeginfullscreen', () => {
            enableNativeFullscreenCaptions(videoEl);
            videoEl.textTracks.addEventListener('change', keepNativeTracksShowing);
        });
        videoEl.addEventListener('webkitendfullscreen', () => {
            videoEl.textTracks.removeEventListener('change', keepNativeTracksShowing);
            disableNativeFullscreenCaptions(videoEl);
        });

        const container = player?.elements?.container;
        if (container && isIosDevice()) {
            container.addEventListener('click', (e) => {
                if (!e.target.closest('[data-plyr="fullscreen"]')) return;
                if (videoEl.webkitDisplayingFullscreen) return;
                enableNativeFullscreenCaptions(videoEl);
            }, true);
        }
    }

    function attachMobilePlaybackRecovery(videoEl, player) {
        if (!videoEl || videoEl.dataset.playbackRecovery === 'true') return;
        videoEl.dataset.playbackRecovery = 'true';

        const resetIfEnded = () => {
            if (!videoEl.ended) return;
            try { videoEl.currentTime = 0; } catch {
                // Ignore seek errors.
            }
            if (player) pinOverlayControls(player, 8000);
        };

        videoEl.addEventListener('ended', resetIfEnded);
        videoEl.addEventListener('pause', () => {
            if (!isCoarsePointer() || !player) return;
            pinOverlayControls(player, 6000);
        });
        videoEl.addEventListener('webkitendfullscreen', () => {
            if (player) pinOverlayControls(player, 8000);
        });
    }

    const OVERLAY_CONTROLS_HOLD_MS = 2500;

    function createOverlaySeekButton(label, title, pathD, onClick) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'plyr__control plyr__control--overlay-seek';
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', title);
        const keepSeekOnly = (e) => {
            e.preventDefault();
            e.stopPropagation();
        };
        // A second click is also a dblclick. Plyr turns that into fullscreen
        // unless it is stopped before it reaches the player container.
        btn.addEventListener('dblclick', keepSeekOnly);
        btn.addEventListener('click', (e) => {
            keepSeekOnly(e);
            onClick();
        });

        const namespace = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(namespace, 'svg');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.setAttribute('viewBox', '0 0 24 24');

        const path = document.createElementNS(namespace, 'path');
        path.setAttribute('d', pathD);
        path.setAttribute('fill', 'currentColor');
        svg.appendChild(path);
        btn.appendChild(svg);
        return btn;
    }

    function pinOverlayControls(player, holdMs = OVERLAY_CONTROLS_HOLD_MS) {
        const container = player?.elements?.container;
        if (!container) return;

        if (typeof player.toggleControls === 'function') {
            player.toggleControls(true);
        }

        container.classList.add('plyr--overlay-controls-pinned');
        clearTimeout(container._overlayControlsPinTimer);
        container._overlayControlsPinTimer = setTimeout(() => {
            container.classList.remove('plyr--overlay-controls-pinned');
            container._overlayControlsPinTimer = null;
        }, holdMs);
    }

    function enhanceOverlaidPlayToggle(player, iconUrl) {
        if (!player?.elements?.container) return;

        const overlaid = player.elements.container.querySelector('.plyr__control--overlaid');
        if (!overlaid) return;

        const playIcon = overlaid.querySelector('svg');
        if (playIcon && !overlaid.querySelector('.icon--pressed')) {
            playIcon.classList.add('icon--not-pressed');

            const namespace = 'http://www.w3.org/2000/svg';
            const pauseIcon = document.createElementNS(namespace, 'svg');
            pauseIcon.setAttribute('aria-hidden', 'true');
            pauseIcon.setAttribute('focusable', 'false');
            pauseIcon.setAttribute('viewBox', '0 0 24 24');
            pauseIcon.classList.add('icon--pressed');

            const pausePath = document.createElementNS(namespace, 'path');
            pausePath.setAttribute('d', 'M6 4h4v16H6zM14 4h4v16h-4z');
            pausePath.setAttribute('fill', 'currentColor');
            pauseIcon.appendChild(pausePath);

            playIcon.before(pauseIcon);
        }

        if (player.elements.container.querySelector('.plyr__overlay-controls')) return;

        const seekTime = typeof player.config?.seekTime === 'number' ? player.config.seekTime : 10;
        const cluster = document.createElement('div');
        cluster.className = 'plyr__overlay-controls';

        const rewindBtn = createOverlaySeekButton(
            `Go back ${seekTime} seconds`,
            `Go back ${seekTime} seconds`,
            'M11.5 12l8.5 6V6l-8.5 6zm-9 0l8.5 6V6L2.5 12z',
            () => {
                if (typeof player.rewind === 'function') player.rewind(seekTime);
                else player.currentTime = Math.max(0, (player.currentTime || 0) - seekTime);
                pinOverlayControls(player);
            }
        );

        const forwardBtn = createOverlaySeekButton(
            `Go forward ${seekTime} seconds`,
            `Go forward ${seekTime} seconds`,
            'M12.5 12l-8.5 6V6l8.5 6zm9 0l-8.5 6V6l8.5 6z',
            () => {
                if (typeof player.forward === 'function') player.forward(seekTime);
                else {
                    const duration = player.duration || 0;
                    player.currentTime = Math.min(duration, (player.currentTime || 0) + seekTime);
                }
                pinOverlayControls(player);
            }
        );

        overlaid.replaceWith(cluster);
        cluster.appendChild(rewindBtn);
        cluster.appendChild(overlaid);
        cluster.appendChild(forwardBtn);

        overlaid.addEventListener('click', (e) => {
            const media = player.media;
            if (!media) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            const duration = Number(media.duration);
            const atEnd = media.ended || (Number.isFinite(duration) && duration > 0 && media.currentTime >= duration - 0.15);
            if (!media.paused && !atEnd) {
                media.pause();
                return;
            }
            playMedia(media);
        }, true);
    }

    function attachFilteredPoster(videoEl) {
        const posterUrl = videoEl.poster;
        if (!posterUrl) return;

        const wrapper = videoEl.closest('.plyr__video-wrapper');
        if (!wrapper || wrapper.querySelector('.video-poster-filter-wrap')) return;

        const wrap = document.createElement('div');
        wrap.className = 'video-poster-filter-wrap';
        wrap.setAttribute('aria-hidden', 'true');

        const img = document.createElement('img');
        img.className = 'video-poster-filter';
        img.src = posterUrl;
        img.alt = '';
        img.decoding = 'async';

        wrap.appendChild(img);
        wrapper.appendChild(wrap);
    }

    // Absolute sizes. Defaults: phone 0.85rem, wide touch (iPad) 1.15rem, desktop 1.8rem.
    const SUBTITLE_SIZE_STEPS = ['0.75rem', '0.85rem', '1.15rem', '1.45rem', '1.8rem', '2.2rem', '2.6rem'];
    const SUBTITLE_SIZE_STORAGE_KEY = 'gallery-subtitle-size';

    function defaultSubtitleSizeIndex() {
        if (window.matchMedia('(max-width: 768px)').matches) return 1;
        if (window.matchMedia('(min-width: 769px) and (hover: none) and (pointer: coarse)').matches) return 2;
        return 4;
    }

    function readSubtitleSizeIndex() {
        try {
            let raw = localStorage.getItem(SUBTITLE_SIZE_STORAGE_KEY);
            if (raw == null) {
                // Earlier galleries stored the size under this name.
                raw = localStorage.getItem('keri-subtitle-size');
                if (raw != null) localStorage.setItem(SUBTITLE_SIZE_STORAGE_KEY, raw);
            }
            if (raw == null || raw === '') return null;
            const index = Number(raw);
            if (!Number.isInteger(index) || index < 0 || index >= SUBTITLE_SIZE_STEPS.length) return null;
            return index;
        } catch {
            return null;
        }
    }

    function writeSubtitleSizeIndex(index) {
        try {
            localStorage.setItem(SUBTITLE_SIZE_STORAGE_KEY, String(index));
        } catch {
            // Private mode still keeps the size for this page via the inline style.
        }
    }

    function applySubtitleFontSize(playerWrap, size) {
        if (!playerWrap || !size) return;
        playerWrap.style.setProperty('--subtitle-font-size', size);
        const video = playerWrap.querySelector('video');
        if (video) video.style.setProperty('--subtitle-font-size', size);
    }

    const SUBTITLE_SIZE_LABELS = ['Smallest', 'Smaller', 'Small', 'Medium', 'Large', 'Larger', 'Largest'];
    const subtitleSizeSyncs = [];
    let subtitleSizeChosen = readSubtitleSizeIndex();

    function currentSubtitleSizeIndex() {
        return subtitleSizeChosen == null ? defaultSubtitleSizeIndex() : subtitleSizeChosen;
    }

    function applyChosenSubtitleSize() {
        if (subtitleSizeChosen == null) return;
        const size = SUBTITLE_SIZE_STEPS[subtitleSizeChosen];
        document.querySelectorAll('.video-modal-player, .video-thumbnail, .promo-player').forEach((wrap) => {
            applySubtitleFontSize(wrap, size);
        });
    }

    function attachSubtitleSizeSetting(player) {
        const container = player?.elements?.container;
        const popup = container?.querySelector('.plyr__menu__container');
        if (!popup || popup.dataset.subtitleSizeReady === 'true') return;
        const home = popup.querySelector('[id$="-home"]');
        const menu = home?.querySelector('[role="menu"]');
        const panels = home?.parentElement;
        const playerWrap = container.closest('.video-modal-player, .video-thumbnail, .promo-player');
        if (!home || !menu || !panels || !playerWrap) return;
        popup.dataset.subtitleSizeReady = 'true';

        const activeIndex = () => currentSubtitleSizeIndex();
        if (subtitleSizeChosen != null) applySubtitleFontSize(playerWrap, SUBTITLE_SIZE_STEPS[subtitleSizeChosen]);

        const status = document.createElement('div');
        status.className = 'visually-hidden';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        playerWrap.appendChild(status);

        const valueLabel = document.createElement('span');
        valueLabel.className = 'plyr__menu__value';

        const menuItem = document.createElement('button');
        menuItem.type = 'button';
        menuItem.className = 'plyr__control plyr__control--forward';
        menuItem.setAttribute('role', 'menuitem');
        menuItem.setAttribute('aria-haspopup', 'true');
        const menuLabel = document.createElement('span');
        menuLabel.append('Subtitle size', valueLabel);
        menuItem.appendChild(menuLabel);
        menu.appendChild(menuItem);

        const panelId = `plyr-settings-${player.id}-subtitlesize`;
        const panel = document.createElement('div');
        panel.id = panelId;
        panel.hidden = true;

        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'plyr__control plyr__control--back';
        const backLabel = document.createElement('span');
        backLabel.setAttribute('aria-hidden', 'true');
        backLabel.textContent = 'Subtitle size';
        const backSr = document.createElement('span');
        backSr.className = 'plyr__sr-only';
        backSr.textContent = 'Go back to previous menu';
        back.append(backLabel, backSr);

        const list = document.createElement('div');
        list.setAttribute('role', 'menu');
        const options = SUBTITLE_SIZE_LABELS.map((label, index) => {
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'plyr__control';
            option.setAttribute('role', 'menuitemradio');
            option.setAttribute('aria-checked', 'false');
            const optionLabel = document.createElement('span');
            optionLabel.textContent = label;
            option.appendChild(optionLabel);
            option.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                chooseSize(index);
                showPanel(home);
            });
            list.appendChild(option);
            return option;
        });

        panel.append(back, list);
        panels.appendChild(panel);

        const showPanel = (target) => {
            panels.style.width = '';
            panels.style.height = '';
            Array.from(panels.children).forEach((child) => {
                child.hidden = child !== target;
            });
        };

        const syncOptions = () => {
            const index = activeIndex();
            valueLabel.textContent = SUBTITLE_SIZE_LABELS[index];
            options.forEach((option, optionIndex) => {
                option.setAttribute('aria-checked', optionIndex === index ? 'true' : 'false');
            });
        };

        const chooseSize = (index) => {
            if (index < 0 || index >= SUBTITLE_SIZE_STEPS.length) return;
            subtitleSizeChosen = index;
            writeSubtitleSizeIndex(index);
            applyChosenSubtitleSize();
            subtitleSizeSyncs.forEach((sync) => sync());
            status.textContent = `Subtitle size ${SUBTITLE_SIZE_LABELS[index]}`;
        };

        menuItem.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            showPanel(panel);
        });
        back.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            showPanel(home);
        });
        panel.addEventListener('keydown', (event) => {
            if (event.key !== 'ArrowLeft') return;
            event.preventDefault();
            event.stopPropagation();
            showPanel(home);
            menuItem.focus();
        });

        syncOptions();
        subtitleSizeSyncs.push(syncOptions);
    }

    window.matchMedia('(max-width: 768px)').addEventListener('change', () => {
        subtitleSizeSyncs.forEach((sync) => sync());
    });
    window.matchMedia('(min-width: 769px) and (hover: none) and (pointer: coarse)').addEventListener('change', () => {
        subtitleSizeSyncs.forEach((sync) => sync());
    });

    function disableDoubleClickFullscreen(player) {
        const container = player?.elements?.container;
        if (!container || container.dataset.dblclickFullscreenDisabled === 'true') return;
        container.dataset.dblclickFullscreenDisabled = 'true';
        // Plyr toggles fullscreen on dblclick anywhere outside .plyr__controls.
        // The center seek buttons sit outside that bar, and a fast second click
        // on rewind or fast-forward is a dblclick, so both gestures entered
        // fullscreen. The fullscreen control still uses a normal click.
        container.addEventListener('dblclick', (event) => {
            event.preventDefault();
            event.stopPropagation();
        }, true);
    }

    function fitSettingsMenu(player) {
        const container = player?.elements?.container;
        if (!container || container.dataset.menuFit === 'true') return;
        const popup = container.querySelector('.plyr__menu__container');
        const button = container.querySelector('[data-plyr="settings"]');
        const inner = popup?.querySelector(':scope > div');
        if (!popup || !button || !inner) return;
        container.dataset.menuFit = 'true';

        const fit = () => {
            if (!container.classList.contains('plyr--menu-open')) {
                inner.style.maxHeight = '';
                inner.style.overflowY = '';
                return;
            }
            const available = button.getBoundingClientRect().top - container.getBoundingClientRect().top - 8;
            inner.style.maxHeight = `${Math.max(96, available)}px`;
            inner.style.overflowY = 'auto';
        };

        const observer = new MutationObserver(fit);
        observer.observe(container, { attributes: true, attributeFilter: ['class'] });
    }

    function initPlyrVideo(videoEl, options = {}) {
        if (!videoEl || !window.Plyr || videoEl.dataset.plyrInitialized === 'true') return null;
        if (!videoEl.isConnected) {
            if (videoEl.dataset.plyrInitPending !== 'true') {
                videoEl.dataset.plyrInitPending = 'true';
                requestAnimationFrame(() => {
                    videoEl.dataset.plyrInitPending = 'false';
                    initPlyrVideo(videoEl, options);
                });
            }
            return null;
        }
        const player = new window.Plyr(videoEl, getPlyrConfig(options.plyr || {}));
        videoEl.dataset.plyrInitialized = 'true';
        videoEl._plyrPlayer = player;
        disableDoubleClickFullscreen(player);
        enhanceOverlaidPlayToggle(player, plyrConfig.iconUrl);
        fitSettingsMenu(player);
        attachMobilePlaybackRecovery(videoEl, player);
        attachIosNativeCaptionBridge(videoEl, player);
        bindCaptionLanguageUrlSync(videoEl);
        if (options.filteredPoster !== false) {
            attachFilteredPoster(videoEl);
        }
        attachSubtitleSizeSetting(player);
        return player;
    }

    function initPlyrAudio(audioEl) {
        if (!audioEl || !window.Plyr || audioEl.dataset.plyrInitialized === 'true') return null;
        if (!audioEl.isConnected) {
            if (audioEl.dataset.plyrInitPending !== 'true') {
                audioEl.dataset.plyrInitPending = 'true';
                requestAnimationFrame(() => {
                    audioEl.dataset.plyrInitPending = 'false';
                    initPlyrAudio(audioEl);
                });
            }
            return null;
        }
        const player = new window.Plyr(audioEl, getPlyrAudioConfig());
        audioEl.dataset.plyrInitialized = 'true';
        audioEl._plyrPlayer = player;
        return player;
    }

    function syncPlyrCaptions(videoEl, preferredLang) {
        const player = videoEl && videoEl._plyrPlayer ? videoEl._plyrPlayer : null;
        if (!player || !player.media) return;

        const media = player.media;
        const tracks = Array.from(media.textTracks).filter(track => track.kind === 'subtitles' || track.kind === 'captions');
        if (!tracks.length) return;

        const want = preferredLang || videoEl.dataset.preferredCaptionLang || 'en';
        const preferred = tracks.find(track => track.language === want)
            ?? tracks.find(track => track.language === 'en')
            ?? tracks[0];
        if (!preferred) return;

        const apply = () => {
            try {
                player.language = preferred.language || want || 'en';
                videoEl.dataset.preferredCaptionLang = String(player.language || want).toLowerCase();
                // Disable other languages before enabling captions so English
                // cues cannot flash between Dutch timestamps (Ubuntu/Chromium).
                enforceActiveCaptionTrack(videoEl, videoEl.dataset.preferredCaptionLang);
                player.toggleCaptions(true);
                enforceActiveCaptionTrack(videoEl, videoEl.dataset.preferredCaptionLang);
            } catch {
                // Plyr may not be ready yet; ignore.
            }
            updateCaptionGapNotice(videoEl);
        };

        apply();
        if (!preferred.cues?.length) {
            preferred.addEventListener('load', apply, { once: true });
        }
    }

    const MULTI_SPEAKER_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true"><circle cx="22" cy="22" r="10" fill="currentColor" opacity="0.92"/><circle cx="42" cy="24" r="9" fill="currentColor" opacity="0.78"/><path d="M10 50c0-7.732 6.268-14 14-14h4c7.732 0 14 6.268 14 14v2H10z" fill="currentColor" opacity="0.92"/><path d="M34 52c0-6.075 4.925-11 11-11h1c4.971 0 9 4.029 9 9v2H34z" fill="currentColor" opacity="0.72"/></svg>';

    function videoSpeakerNames(video) {
        if (!Array.isArray(video?.speakers)) return [];
        return video.speakers.map((name) => String(name || '').trim()).filter(Boolean);
    }

    /** Site- or gallery-relative headshot paths, parallel to videos[].speakers. */
    function videoSpeakerImages(video) {
        if (!Array.isArray(video?.speakerImages)) return [];
        return video.speakerImages
            .map((src) => resolveAssetUrl(String(src || '').trim()))
            .filter(Boolean);
    }

    /** Speaker line for a card or modal. Omitted when the title is already that name. */
    function speakerDisplayName(video) {
        const label = videoSpeakerNames(video).join(' & ');
        if (!label) return '';
        const norm = (value) => String(value || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
        if (norm(label) === norm(video?.title)) return '';
        return label;
    }

    function speakerPhotoSources(video, limit = 3) {
        const seen = new Set();
        const sources = [];
        videoSpeakerImages(video).forEach((src) => {
            if (!src || seen.has(src)) return;
            seen.add(src);
            sources.push(src);
        });
        return sources.slice(0, limit);
    }

    function createSpeakerCollage(video, options = {}) {
        const speakerNames = videoSpeakerNames(video);
        if (speakerNames.length < 2) return null;

        const className = options.className || 'speaker-collage-wrap';
        const imageClassName = options.imageClassName || 'speaker-collage-image';
        const count = Math.min(speakerNames.length, 4);
        const collage = document.createElement('div');
        collage.className = `${className} ${className}--count-${count}`;
        collage.setAttribute('role', 'img');
        collage.setAttribute(
            'aria-label',
            speakerNames.length > 3
                ? `Multiple speakers: ${speakerNames.join(', ')}`
                : `Speakers: ${speakerNames.join(', ')}`
        );

        if (speakerNames.length > 3) {
            collage.classList.add(`${className}--group`);
            collage.innerHTML = MULTI_SPEAKER_ICON_SVG;
            return collage;
        }

        const sources = speakerPhotoSources(video, 3);
        if (sources.length !== speakerNames.length) return null;

        sources.forEach((src) => {
            const img = document.createElement('img');
            img.className = imageClassName;
            img.src = src;
            img.alt = '';
            img.loading = 'lazy';
            img.decoding = 'async';
            collage.appendChild(img);
        });

        return collage;
    }

    function getVideoPoster(video) {
        return videoSpeakerNames(video).length > 1 && defaultPoster ? defaultPoster : getSpeakerPoster(video);
    }

    function getSpeakerPoster(video) {
        if (video.poster) return resolveAssetUrl(video.poster);
        const images = videoSpeakerImages(video);
        if (images.length) return images[0];
        return defaultPoster;
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Utilities
    // ─────────────────────────────────────────────────────────────────────
    function srtTimeToSeconds(hms, ms) {
        const [h, m, s] = hms.split(':').map(Number);
        return h * 3600 + m * 60 + s + Number(ms) / 1000;
    }

    // Clip stamps (topClips, chapters, and #…&t=&e=) are seconds with
    // millisecond resolution: 730, 730.5, 730.050, or clock strings
    // ("12:10", "00:12:10", "12:10.5", "00:12:10,500").
    function parseClipTime(value) {
        if (typeof value === 'number') {
            return Number.isFinite(value) && value >= 0 ? value : Number.NaN;
        }
        if (typeof value !== 'string') return Number.NaN;
        const trimmed = value.trim();
        if (!trimmed) return Number.NaN;

        if (/^\d+(\.\d+)?$/.test(trimmed)) {
            const sec = Number(trimmed);
            return Number.isFinite(sec) && sec >= 0 ? sec : Number.NaN;
        }

        const match = trimmed.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?$/);
        if (!match) return Number.NaN;
        const hours = match[1] !== undefined ? Number(match[1]) : 0;
        const minutes = Number(match[2]);
        const seconds = Number(match[3]);
        const frac = match[4] !== undefined
            ? Number(match[4].padEnd(3, '0')) / 1000
            : 0;
        if (![hours, minutes, seconds, frac].every(Number.isFinite)) return Number.NaN;
        if (minutes > 59 || seconds > 59) return Number.NaN;
        return hours * 3600 + minutes * 60 + seconds + frac;
    }

    // Share URLs and copied clip points use the same millisecond grid.
    // Whole seconds stay whole (t=90), so older integer links are unchanged.
    function quantizeClipSeconds(seconds) {
        if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return Number.NaN;
        return Math.round(seconds * 1000) / 1000;
    }

    function formatClipSeconds(seconds) {
        const q = quantizeClipSeconds(seconds);
        if (!Number.isFinite(q)) return '';
        return q.toFixed(3).replace(/\.?0+$/, '');
    }

    function normalizeTopClip(clip) {
        if (!clip || typeof clip !== 'object') return null;
        const start = parseClipTime(clip.start);
        const end = parseClipTime(clip.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
        return { ...clip, start, end };
    }

    // videos[].chapters: [{ start, description }] — start uses the same
    // clock / seconds forms as topClips. description (or title) is required.
    function normalizeChapters(raw) {
        if (!Array.isArray(raw)) return [];
        const chapters = [];
        for (const item of raw) {
            if (!item || typeof item !== 'object') continue;
            const start = parseClipTime(item.start ?? item.time ?? item.timestamp);
            if (!Number.isFinite(start)) continue;
            const description = String(item.description ?? item.title ?? '').trim();
            if (!description) continue;
            chapters.push({ start, description });
        }
        chapters.sort((a, b) => a.start - b.start);
        return chapters;
    }

    function formatTime(totalSec) {
        const h = Math.floor(totalSec / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        const s = Math.floor(totalSec % 60);
        return h > 0
            ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
            : `${m}:${String(s).padStart(2, '0')}`;
    }

    function escHtml(str) {
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }


    const YOUTUBE_ICON = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9ImN1cnJlbnRDb2xvciIgc3Ryb2tlLXdpZHRoPSIyIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0xMiA4djggbC00LTIuNXYtMy4yTDggMTJ6Ii8+PC9zdmc+';

    // Stamped by landing-pages from transcripts/html and transcripts/pdf.
    const DISCOVERED_TRANSCRIPT_LINKS = /*__DISCOVERED_TRANSCRIPT_LINKS__*/[];

    let vSiteNavReady = false;

    function initVSiteNav() {
        const nav = document.getElementById('vSiteNav');
        if (!nav || nav.dataset.vNavInit === 'true') return;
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
                mobileBody.hidden = false;
                const defaultPanel = nav.dataset.defaultPanel;
                if (defaultPanel) openPanel(defaultPanel);
            } else {
                closeAllPanels();
                setMobileMenuOpen(false);
            }
        });

        nav._openVNavPanel = openPanel;
        nav._closeVNavPanels = closeAllPanels;
        vSiteNavReady = true;

        if (isMobile()) {
            setMobileMenuOpen(false);
        } else {
            mobileBody.hidden = false;
            const defaultPanel = nav.dataset.defaultPanel;
            if (defaultPanel) openPanel(defaultPanel);
        }
    }

    function normalizeUrlPath(path) {
        return String(path || '').replace(/\/+$/, '') || '/';
    }

    function isCatalogGalleryHref(href) {
        try {
            const path = normalizeUrlPath(new URL(href, window.location.href).pathname);
            return /^\/v\/(confs|sessions)\//.test(path);
        } catch {
            return false;
        }
    }

    function collectGalleryTranscriptLinks(page) {
        const site = SITE_BRAND && Array.isArray(SITE_BRAND.galleryLinks)
            ? SITE_BRAND.galleryLinks
            : [];
        const siteHrefs = new Set(
            site
                .filter((item) => item && item.href)
                .map((item) => String(item.href).trim())
        );
        const manual = Array.isArray(page && page.transcriptLinks) ? page.transcriptLinks : [];
        const discovered = Array.isArray(DISCOVERED_TRANSCRIPT_LINKS)
            ? DISCOVERED_TRANSCRIPT_LINKS
            : [];
        const seen = new Set();
        const out = [];
        for (const item of [...manual, ...discovered]) {
            if (
                !item
                || typeof item.href !== 'string'
                || !item.href.trim()
                || typeof item.label !== 'string'
                || !item.label.trim()
            ) continue;
            const href = item.href.trim();
            if (seen.has(href) || siteHrefs.has(href)) continue;
            seen.add(href);
            out.push({ label: item.label.trim(), href });
        }
        return out;
    }

    function collectGalleryHeaderNav(page) {
        const pagePath = normalizeUrlPath(window.location.pathname);
        const items = Array.isArray(page && page.nav) ? page.nav : [];
        const out = [];
        for (const item of items) {
            if (!item || !item.href || !item.label) continue;
            try {
                const itemPath = normalizeUrlPath(new URL(item.href, window.location.href).pathname);
                if (itemPath === pagePath) continue;
                if (isCatalogGalleryHref(item.href)) continue;
            } catch {
                // Ignore invalid href values from config.
            }
            out.push(item);
        }
        return out;
    }

    function renderGalleryHeaderLinksHtml(transcripts, relatedNav) {
        if (!transcripts.length && !relatedNav.length) return '';
        const parts = [];
        transcripts.forEach((item, i) => {
            if (i > 0) parts.push('<span class="sep" aria-hidden="true">|</span>');
            parts.push(`<a href="${escHtml(item.href)}">${escHtml(item.label)}</a>`);
        });
        relatedNav.forEach((item, i) => {
            if (parts.length || i > 0) parts.push('<span class="sep" aria-hidden="true">|</span>');
            const openInNewTab = item.external === true;
            const target = openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
            let label = escHtml(item.label || '');
            if (item.icon === 'youtube') {
                label = `<img src="${YOUTUBE_ICON}" alt="" width="24" height="24" style="vertical-align: middle; margin-right: 5px;">${label}`;
            }
            const prefix = item.prefix ? `${escHtml(item.prefix)} ` : '';
            const newTabHint = openInNewTab
                ? ' <span class="visually-hidden">(opens in a new tab)</span>'
                : '';
            parts.push(`${prefix}<a href="${escHtml(item.href)}"${target}>${label}${newTabHint}</a>`);
        });
        return `<nav class="gallery-header-links" aria-label="Transcripts and related links">${parts.join('')}</nav>`;
    }

    function setMetaContent(selector, content, attr = 'content') {
        if (content == null || content === '') return;
        const el = document.head.querySelector(selector);
        if (el) el.setAttribute(attr, content);
    }

    function absoluteAsset(value) {
        const v = String(value || '').trim();
        if (!v) return '';
        if (/^https?:\/\//i.test(v) || v.startsWith('data:')) return v;
        if (v.startsWith('/')) return window.location.origin + v;
        try {
            return new URL(v, window.location.href).href;
        } catch {
            return v;
        }
    }

    function resolveBrand(pageBrand) {
        const site = SITE_BRAND && typeof SITE_BRAND === 'object' ? SITE_BRAND : {};
        const page = pageBrand && typeof pageBrand === 'object' ? pageBrand : null;
        if (!page) return site;
        const colors = { ...(site.colors || {}), ...(page.colors || {}) };
        return { ...site, ...page, colors };
    }

    function applyBrandTheme(brand) {
        if (!brand || typeof brand !== 'object') return;
        const root = document.documentElement;
        const colors = brand.colors || {};
        for (const [key, cssVar] of Object.entries(BRAND_COLOR_VARS)) {
            if (colors[key]) root.style.setProperty(cssVar, colors[key]);
        }
        if (brand.wave) {
            const wave = String(brand.wave).trim();
            root.style.setProperty('--waves', wave === 'none' ? 'none' : `url("${wave.replace(/["\\]/g, '')}")`);
        }
        if (brand.siteName) setMetaContent('meta[property="og:site_name"]', brand.siteName);
        setMetaContent('link[rel="icon"][sizes="32x32"]', absoluteAsset(brand.favicon32), 'href');
        setMetaContent('link[rel="icon"][sizes="192x192"]', absoluteAsset(brand.favicon192), 'href');
        setMetaContent('link[rel="apple-touch-icon"]', absoluteAsset(brand.appleTouchIcon), 'href');
        setMetaContent('meta[name="msapplication-TileImage"]', absoluteAsset(brand.msTile));
        const image = absoluteAsset(brand.image);
        if (image) {
            setMetaContent('meta[property="og:image"]', image);
            setMetaContent('meta[property="og:image:secure_url"]', image);
            setMetaContent('meta[name="twitter:image"]', image);
        }
        if (brand.imageAlt) {
            setMetaContent('meta[property="og:image:alt"]', brand.imageAlt);
            setMetaContent('meta[name="twitter:image:alt"]', brand.imageAlt);
        }
        if (brand.imageWidth) setMetaContent('meta[property="og:image:width"]', String(brand.imageWidth));
        if (brand.imageHeight) setMetaContent('meta[property="og:image:height"]', String(brand.imageHeight));
    }

    function applySocialMeta(page, brand) {
        const theme = brand || {};
        const title = (page && (page.title || page.heading)) || document.title || theme.titleFallback || 'Videos';
        const description = (page && (page.subtitle || page.description))
            || theme.descriptionFallback || 'Presentations and talks.';
        const url = window.location.href.split('#')[0];

        document.title = title;
        setMetaContent('meta[name="description"]', description);
        setMetaContent('link[rel="canonical"]', url, 'href');
        setMetaContent('meta[property="og:title"]', title);
        setMetaContent('meta[property="og:description"]', description);
        setMetaContent('meta[property="og:url"]', url);
        setMetaContent('meta[name="twitter:title"]', title);
        setMetaContent('meta[name="twitter:description"]', description);
    }

    function renderPageChrome(page, topClipsConfig, brand) {
        applyBrandTheme(brand);
        if (!page) return;

        applySocialMeta(page, brand);

        initVSiteNav();

        const header = document.getElementById('galleryHeader');
        if (header) {
            const heading = page.heading || page.title || '';
            const href = page.headingHref || './';
            let html = `<h1><a href="${escHtml(href)}">${escHtml(heading)}</a></h1>`;
            if (page.statusNotice) {
                html += `<div class="status-notice" role="status">${escHtml(page.statusNotice)}</div>`;
            }
            if (page.subtitle) {
                html += `<p class="subtitle">${escHtml(page.subtitle)}</p>`;
            }
            html += renderGalleryHeaderLinksHtml(
                collectGalleryTranscriptLinks(page),
                collectGalleryHeaderNav(page)
            );
            header.innerHTML = html;
        }

        const footer = document.getElementById('galleryFooter');
        if (footer && page.footer) {
            footer.innerHTML = `<p>${escHtml(page.footer)}</p>`;
        }

        const searchLabel = document.getElementById('searchLabel');
        if (searchLabel && page.searchLabel) searchLabel.textContent = page.searchLabel;

        const searchInputEl = document.getElementById('transcriptSearch');
        if (searchInputEl && page.searchPlaceholder) {
            searchInputEl.placeholder = page.searchPlaceholder;
        }

        const topSection = document.getElementById('topClipsSection');
        const topTitle = document.getElementById('topClipsTitle');
        const topSub = document.getElementById('topClipsSubtitle');
        const enabled = !!(topClipsConfig && topClipsConfig.enabled !== false && (topClipsConfig.clips || []).length);
        if (topSection) {
            topSection.hidden = !enabled;
            if (enabled) {
                if (topTitle && topClipsConfig.title) topTitle.textContent = topClipsConfig.title;
                if (topSub && topClipsConfig.subtitle) topSub.textContent = topClipsConfig.subtitle;
                topSection.setAttribute('aria-labelledby', 'topClipsTitle');
            }
        }
    }

    function normalizePromoOrientation(value) {
        const v = String(value || '').trim().toLowerCase();
        if (v === 'portrait' || v === 'vertical' || v === '9:16') return 'portrait';
        if (v === 'landscape' || v === 'horizontal' || v === '16:9') return 'landscape';
        return '';
    }

    function applyPromoOrientation(playerHost, orientation) {
        if (!playerHost || (orientation !== 'portrait' && orientation !== 'landscape')) return;
        playerHost.classList.toggle('is-portrait', orientation === 'portrait');
        playerHost.classList.toggle('is-landscape', orientation === 'landscape');
    }

    function detectVideoOrientation(videoEl) {
        const w = Number(videoEl && videoEl.videoWidth);
        const h = Number(videoEl && videoEl.videoHeight);
        if (!w || !h) return '';
        return h > w ? 'portrait' : 'landscape';
    }

    function plyrRatioForOrientation(orientation) {
        if (orientation === 'portrait') return '9:16';
        if (orientation === 'landscape') return '16:9';
        return '';
    }

    function setPromoPlayerRatio(videoEl, orientation) {
        const ratio = plyrRatioForOrientation(orientation);
        if (!ratio) return;
        const player = videoEl && videoEl._plyrPlayer;
        if (player) player.ratio = ratio;
    }

    function renderPromo(promoConfig) {
        const section = document.getElementById('promoSection');
        const playerHost = document.getElementById('promoPlayer');
        const titleEl = document.getElementById('promoTitle');
        if (!section || !playerHost) return;

        const src = promoConfig && promoConfig.src ? String(promoConfig.src).trim() : '';
        if (!src) {
            section.hidden = true;
            playerHost.innerHTML = '';
            playerHost.classList.remove('is-portrait', 'is-landscape');
            promoVideoEl = null;
            return;
        }

        const title = promoConfig.title ? String(promoConfig.title).trim() : '';
        if (titleEl) {
            if (title) {
                titleEl.textContent = title;
                titleEl.hidden = false;
            } else {
                titleEl.textContent = '';
                titleEl.hidden = true;
            }
        }
        section.setAttribute('aria-labelledby', 'promoTitle');
        if (titleEl && !title) {
            titleEl.textContent = 'Promo video';
        }

        // Optional index.json hint: "orientation": "portrait" | "landscape"
        // (also accepts vertical/horizontal and 9:16/16:9). Auto-detects from
        // the video when omitted.
        const configuredOrientation = normalizePromoOrientation(promoConfig.orientation);
        applyPromoOrientation(playerHost, configuredOrientation || 'landscape');

        playerHost.innerHTML = '';
        const videoEl = document.createElement('video');
        videoEl.controls = true;
        videoEl.preload = 'metadata';
        videoEl.controlsList = 'nodownload';
        videoEl.setAttribute('aria-label', title || 'Promo video');
        videoEl.oncontextmenu = () => false;
        prepareVideoElement(videoEl);
        if (promoConfig.poster) {
            videoEl.poster = resolveAssetUrl(promoConfig.poster);
        }

        const source = document.createElement('source');
        source.src = resolveAssetUrl(src);
        source.type = 'video/mp4';
        videoEl.appendChild(source);
        playerHost.appendChild(videoEl);

        const syncOrientationFromVideo = () => {
            if (configuredOrientation) return;
            const detected = detectVideoOrientation(videoEl);
            if (!detected) return;
            applyPromoOrientation(playerHost, detected);
            setPromoPlayerRatio(videoEl, detected);
        };

        if (!configuredOrientation) {
            if (videoEl.readyState >= 1) syncOrientationFromVideo();
            else videoEl.addEventListener('loadedmetadata', syncOrientationFromVideo, { once: true });
        }

        promoVideoEl = videoEl;
        videoEl.addEventListener('play', () => pauseAllVideos(videoEl));
        const plyrOverrides = {};
        const ratio = plyrRatioForOrientation(configuredOrientation);
        if (ratio) plyrOverrides.ratio = ratio;
        initPlyrVideo(videoEl, { plyr: plyrOverrides });
        section.hidden = false;
    }


    function escRe(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    let transcriptMatchCase = false;

    function setTranscriptMatchCase(on, { syncControls = true } = {}) {
        transcriptMatchCase = !!on;
        if (!syncControls) return;
        const galleryToggle = document.getElementById('searchMatchCase');
        const modalToggle = document.getElementById('modalSearchMatchCase');
        if (galleryToggle) galleryToggle.checked = transcriptMatchCase;
        if (modalToggle) modalToggle.checked = transcriptMatchCase;
    }

    function searchNeedle(query, matchCase = transcriptMatchCase) {
        return matchCase ? query : query.toLowerCase();
    }

    function textIncludesQuery(text, query, matchCase = transcriptMatchCase) {
        if (!query) return true;
        const haystack = matchCase ? text : text.toLowerCase();
        return haystack.includes(searchNeedle(query, matchCase));
    }

    function highlightMatch(text, query, matchCase = transcriptMatchCase) {
        if (!query) return escHtml(text);
        const flags = matchCase ? 'g' : 'gi';
        const re = new RegExp(`(${escRe(query)})`, flags);
        return escHtml(text).replace(re, '<mark>$1</mark>');
    }

    function getCueContextLines(cues, index) {
        const lines = [];
        if (index > 0) {
            lines.push({ type: 'before', text: cues[index - 1].text });
        }
        lines.push({ type: 'match', text: cues[index].text });
        if (index < cues.length - 1) {
            lines.push({ type: 'after', text: cues[index + 1].text });
        }
        return lines;
    }

    function createSearchResultContextHTML(cues, index, query, matchCase = transcriptMatchCase) {
        const lines = getCueContextLines(cues, index);
        return `<span class="search-result-context">${lines.map(line =>
            `<span class="context-line ${line.type}">${highlightMatch(line.text, query, matchCase)}</span>`
        ).join('')}</span>`;
    }

    const expandedViewText = 'Show only titles';
    const condensedViewText = 'Expand All Videos';

    function setCondensedButtonState(toggleBtn, allCondensed) {
        if (!toggleBtn) return;
        toggleBtn.dataset.allCondensed = String(allCondensed);
        toggleBtn.title = allCondensed ? 'Expand all videos' : 'Condense all videos';
        toggleBtn.setAttribute('aria-pressed', String(allCondensed));
        toggleBtn.innerHTML = allCondensed ? condensedViewText : expandedViewText;
    }

    function updateCondensedToggleState() {
        const toggleAllBtn = document.querySelector('#toggleAllVideos');
        if (!toggleAllBtn) return;
        const cards = document.querySelectorAll('.video-card');
        const allCondensed = cards.length > 0 && Array.from(cards).every(card => card.classList.contains('condensed'));
        setCondensedButtonState(toggleAllBtn, allCondensed);
    }

    function setCardCondensedState(card, condensed) {
        const title = card.querySelector('.video-title');
        const titleText = title ? title.textContent.trim() : 'video';
        card.classList.toggle('condensed', condensed);
        if (condensed) {
            card.setAttribute('tabindex', '0');
            card.setAttribute('role', 'button');
            card.setAttribute('aria-expanded', 'false');
            card.removeAttribute('aria-labelledby');
            card.setAttribute('aria-label', `Expand ${titleText}`);
        } else {
            card.removeAttribute('tabindex');
            card.removeAttribute('role');
            card.removeAttribute('aria-expanded');
            card.removeAttribute('aria-label');
            if (title && title.id) {
                card.setAttribute('aria-labelledby', title.id);
            }
        }
    }

    function setAllCardsCondensed(condensed) {
        const cards = document.querySelectorAll('.video-card');
        cards.forEach(card => setCardCondensedState(card, condensed));
        updateCondensedToggleState();
    }

    function toggleAllCardsCondensed() {
        const cards = document.querySelectorAll('.video-card');
        const allCondensed = cards.length > 0 && Array.from(cards).every(card => card.classList.contains('condensed'));
        setAllCardsCondensed(!allCondensed);
    }

    // ─────────────────────────────────────────────────────────────────────
    //  SRT parser → array of { start, end, startLabel, text, lineStart, lineEnd }
    //  lineStart/lineEnd are 1-based file lines for the numbered cue block
    //  (the cue index through its last text line), matching GitHub #L anchors.
    // ─────────────────────────────────────────────────────────────────────
    function parseSrt(raw) {
        const cues = [];
        const normalized = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        const lines = normalized.split('\n');
        const timePat = new RegExp(
            '(\\d{2}:\\d{2}:\\d{2})[.,](\\d{3})\\s*-->\\s*(\\d{2}:\\d{2}:\\d{2})[.,](\\d{3})'
        );

        let i = 0;
        while (i < lines.length) {
            if (lines[i] === '') {
                i++;
                continue;
            }
            const blockStart = i;
            let blockEnd = i;
            while (blockEnd < lines.length && lines[blockEnd] !== '') blockEnd++;
            const block = lines.slice(blockStart, blockEnd);
            i = blockEnd;

            let timeLine = -1;
            for (let t = 0; t < block.length; t++) {
                if (timePat.test(block[t])) { timeLine = t; break; }
            }
            if (timeLine === -1) continue;
            const m = block[timeLine].match(timePat);
            if (!m) continue;
            const cueText = block.slice(timeLine + 1).join(' ').trim();
            if (!cueText) continue;
            const startSec = srtTimeToSeconds(m[1], m[2]);
            cues.push({
                start: startSec,
                end: srtTimeToSeconds(m[3], m[4]),
                startLabel: formatTime(startSec),
                text: cueText,
                lineStart: blockStart + 1,
                lineEnd: blockEnd
            });
        }
        return cues;
    }

    // Canonical repo. A pencil on each cue is a normal link to that file line.
    const GITHUB_SUBTITLE_BLOB = 'https://github.com/keri-foundation/website/blob/main/';

    function repoPathForSubtitle(src) {
        if (!src) return '';
        let pathname = '';
        try {
            const url = new URL(src, location.href);
            if (url.origin !== location.origin) return '';
            pathname = url.pathname;
        } catch {
            return '';
        }
        const parts = [];
        for (const seg of pathname.split('/')) {
            if (!seg || seg === '.') continue;
            if (seg === '..') {
                parts.pop();
                continue;
            }
            try {
                parts.push(decodeURIComponent(seg));
            } catch {
                return '';
            }
        }
        if (!parts.length || !parts[parts.length - 1].toLowerCase().endsWith('.srt')) return '';
        return parts.map(encodeURIComponent).join('/');
    }

    function githubSubtitleLineUrl(src, lineStart, lineEnd) {
        const repoPath = repoPathForSubtitle(src);
        const start = Number(lineStart);
        if (!repoPath || !Number.isInteger(start) || start < 1) return '';
        const end = Number(lineEnd);
        const fragment = Number.isInteger(end) && end > start ? `L${start}-L${end}` : `L${start}`;
        return `${GITHUB_SUBTITLE_BLOB}${repoPath}#${fragment}`;
    }

    function subtitleFileSrc(videoPath, lang, store) {
        if (lang && captionTrackStore[videoPath]?.[lang]?.src) {
            return captionTrackStore[videoPath][lang].src;
        }
        return store?.src || '';
    }

    function normalizeUrl(url) {
        return url.replace(/^(https?:)\/([^/])/, '$1//$2');
    }

    function parseSrtTimestamp(value) {
        const match = value.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/);
        if (!match) return Number.NaN;
        const hours = Number(match[1]);
        const minutes = Number(match[2]);
        const seconds = Number(match[3]);
        const millis = Number(match[4]);
        return hours * 3600 + minutes * 60 + seconds + millis / 1000;
    }

    function extractUrlsFromText(text) {
        const regex = /https?:\/\/[^\s)<>\]]+/gi;
        const seen = new Set();
        const urls = [];

        for (const match of text.matchAll(regex)) {
            const raw = match[0].replace(/[.,;:!?)]+$/, '');
            const normalized = normalizeUrl(raw);
            if (!seen.has(normalized)) {
                seen.add(normalized);
                urls.push(normalized);
            }
        }

        return urls;
    }

    function parseSrtCuesForUrls(srt) {
        const normalized = srt.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        const cues = [];

        for (const block of normalized.split(/\n\n+/)) {
            const lines = block.split('\n');
            const timeLineIndex = lines.findIndex(line => line.includes('-->'));
            if (timeLineIndex === -1) continue;

            const [startStr, endStr] = lines[timeLineIndex].split('-->').map(part => part.trim());
            const start = parseSrtTimestamp(startStr);
            const end = parseSrtTimestamp(endStr);
            if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

            cues.push({
                start,
                end,
                text: lines.slice(timeLineIndex + 1).join('\n'),
            });
        }

        return cues;
    }

    function cueOverlapsRange(cue, rangeStart, rangeStop) {
        const rangeEnd = rangeStop ?? Number.POSITIVE_INFINITY;
        return cue.end > rangeStart && cue.start < rangeEnd;
    }

    function extractUrlsFromSrt(srt, rangeStart = 0, rangeStop = null) {
        const cues = parseSrtCuesForUrls(srt);
        const seen = new Set();
        const urls = [];

        for (const cue of cues) {
            if (!cueOverlapsRange(cue, rangeStart, rangeStop)) continue;
            for (const url of extractUrlsFromText(cue.text)) {
                if (!seen.has(url)) {
                    seen.add(url);
                    urls.push(url);
                }
            }
        }

        return urls;
    }

    // ─────────────────────────────────────────────────────────────────────
    //  In-memory transcript store  path → { status, cues, rawText }
    //  status: 'loading' | 'ready' | 'error'
    // ─────────────────────────────────────────────────────────────────────
    const transcriptStore = {};
    const transcriptPromises = {};  // path → Promise — kept so in-flight fetches are reusable
    const videoElementMap = {};   // path → <video> element
    const audioElementMap = {};   // path → <audio> element
    const playbackClock = {};     // path → seconds
    const clockSyncLock = {};     // path → true while applying a handoff seek

    function rememberClock(path, time) {
        if (!path || !Number.isFinite(time) || time < 0) return;
        playbackClock[path] = time;
    }

    function shouldAcceptMediaTime(path, time) {
        if (clockSyncLock[path]) return false;
        const clock = Number.isFinite(playbackClock[path]) ? playbackClock[path] : 0;
        // Ignore the brief 0s burst when a newly loaded file starts before handoff seek.
        if (time < 0.5 && clock > 1) return false;
        return true;
    }

    function mediaElsForPath(path) {
        const els = [];
        if (audioElementMap[path]) els.push(audioElementMap[path]);
        if (videoElementMap[path]) els.push(videoElementMap[path]);
        if (modalVideoEl && modalSourceVideoPath === path) els.push(modalVideoEl);
        return els;
    }

    function readClock(path) {
        if (!path) return 0;
        const playing = mediaElsForPath(path).find(el => el && !el.paused && !el.ended);
        if (playing && Number.isFinite(playing.currentTime)) {
            playbackClock[path] = playing.currentTime;
            return playing.currentTime;
        }
        if (Number.isFinite(playbackClock[path])) return playbackClock[path];
        const loaded = mediaElsForPath(path).find(el => el && el.readyState >= 1 && Number.isFinite(el.currentTime) && el.currentTime > 0);
        if (loaded) {
            playbackClock[path] = loaded.currentTime;
            return loaded.currentTime;
        }
        return 0;
    }

    function seekWhenReady(el, time) {
        if (!el || !Number.isFinite(time)) return;
        const apply = () => {
            try { el.currentTime = time; } catch {
                // Ignore seek errors if the media is not ready yet.
            }
        };
        if (el.readyState >= 1) apply();
        el.addEventListener('loadedmetadata', apply, { once: true });
        el.addEventListener('canplay', apply, { once: true });
        el.addEventListener('playing', apply, { once: true });
    }

    function syncMediaToClock(el, path) {
        if (!el || !path) return;
        const clock = Number.isFinite(playbackClock[path]) ? playbackClock[path] : 0;
        if (!(clock > 0)) return;
        clockSyncLock[path] = true;
        const unlock = () => { clockSyncLock[path] = false; };
        const apply = () => {
            try { el.currentTime = clock; } catch {
                // Ignore seek errors if the media is not ready yet.
            }
        };
        seekWhenReady(el, clock);
        el.addEventListener('playing', () => {
            apply();
            requestAnimationFrame(unlock);
        }, { once: true });
        setTimeout(unlock, 4000);
    }

    function attachClockTracking(el, path) {
        if (!el || !path || el.dataset.clockTracking === 'true') return;
        el.dataset.clockTracking = 'true';
        const save = () => {
            if (!shouldAcceptMediaTime(path, el.currentTime)) return;
            rememberClock(path, el.currentTime);
        };
        el.addEventListener('timeupdate', save);
        el.addEventListener('pause', save);
        el.addEventListener('seeked', () => rememberClock(path, el.currentTime));
        el.addEventListener('ended', () => {
            if (!clockSyncLock[path]) rememberClock(path, 0);
        });
    }

    function setSessionHandler(action, handler) {
        if (!('mediaSession' in navigator)) return;
        try { navigator.mediaSession.setActionHandler(action, handler); } catch {
            // Unsupported lock-screen / headset action on this browser.
        }
    }

    function updateMediaSession(video, mediaEl) {
        if (!('mediaSession' in navigator) || !video || !mediaEl) return;
        try {
            const poster = getSpeakerPoster(video);
            navigator.mediaSession.metadata = new MediaMetadata({
                title: video.title || 'Conference talk',
                artist: videoSpeakerNames(video).join(' & '),
                album: document.title || 'Conference Videos',
                artwork: poster ? [{ src: poster, sizes: '512x512' }] : []
            });
            navigator.mediaSession.playbackState = mediaEl.paused ? 'paused' : 'playing';
            setSessionHandler('play', () => playMedia(mediaEl));
            setSessionHandler('pause', () => mediaEl.pause());
            setSessionHandler('seekbackward', () => {
                mediaEl.currentTime = Math.max(0, (mediaEl.currentTime || 0) - 10);
            });
            setSessionHandler('seekforward', () => {
                mediaEl.currentTime = (mediaEl.currentTime || 0) + 10;
            });
            setSessionHandler('seekto', (details) => {
                if (details && Number.isFinite(details.seekTime)) mediaEl.currentTime = details.seekTime;
            });
            if (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
                navigator.mediaSession.setPositionState({
                    duration: mediaEl.duration,
                    playbackRate: mediaEl.playbackRate || 1,
                    position: Math.min(mediaEl.currentTime || 0, mediaEl.duration)
                });
            }
        } catch {
            // Media Session is best-effort for lock-screen playback.
        }
    }

    function pauseAllVideos(exceptMedia) {
        for (const key in videoElementMap) {
            const otherVideo = videoElementMap[key];
            if (otherVideo && otherVideo !== exceptMedia && !otherVideo.paused) {
                otherVideo.pause();
            }
        }
        for (const key in audioElementMap) {
            const otherAudio = audioElementMap[key];
            if (otherAudio && otherAudio !== exceptMedia && !otherAudio.paused) {
                otherAudio.pause();
            }
        }
        if (promoVideoEl && promoVideoEl !== exceptMedia && !promoVideoEl.paused) {
            promoVideoEl.pause();
        }
        if (modalVideoEl && modalVideoEl !== exceptMedia && !modalVideoEl.paused) {
            modalVideoEl.pause();
        }
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Multi-language subtitles (optional). `subtitle` = English (`foo.srt`).
    //  When `subtitle` is omitted, English is the media file with `.srt`
    //  (`talks/foo.mp4` → `talks/foo.srt`) if that file is present.
    //  Extra languages are sibling files (`foo.nl.srt`) recorded in
    //  DISCOVERED_SUBTITLE_LANGS when landing pages are built. An optional
    //  `subtitles` map in index.json overrides those paths. Missing files
    //  are not requested. Partial tracks: coverage comes from SRT cues.
    // ─────────────────────────────────────────────────────────────────────
    const LANGUAGE_LABELS = {
        en: 'English',
        nl: 'Nederlands',
        de: 'Deutsch',
        fr: 'Français',
        es: 'Español',
        it: 'Italiano',
        pt: 'Português',
        ja: '日本語',
        zh: '中文',
        ko: '한국어',
        ar: 'العربية',
        hi: 'हिन्दी',
        sv: 'Svenska',
        da: 'Dansk',
        no: 'Norsk',
        fi: 'Suomi',
        pl: 'Polski',
        uk: 'Українська'
    };

    // Keys are English subtitle paths from index.json.
    // scripts/confs.mjs landing-pages replaces the marker per gallery.
    const DISCOVERED_SUBTITLE_LANGS = /*__DISCOVERED_SUBTITLE_LANGS__*/{};

    // Gallery-relative .srt path → ISO mtime, stamped by landing-pages.
    const DISCOVERED_SUBTITLE_MTIMES = /*__DISCOVERED_SUBTITLE_MTIMES__*/{};

    const captionTrackStore = {};
    const captionTrackPromises = {};
    const captionCoverageByVideo = new WeakMap();
    // Merge cue gaps shorter than this into one coverage window so brief
    // pauses between lines do not flash the "no translation" notice.
    const CAPTION_COVERAGE_MERGE_GAP = 30;

    function languageLabel(lang) {
        const key = String(lang || '').toLowerCase();
        return LANGUAGE_LABELS[key] || (key ? key.toUpperCase() : 'Unknown');
    }

    function normalizeSubtitleEntry(value) {
        if (!value) return null;
        if (typeof value === 'string') return { src: value };
        if (typeof value === 'object' && value.src) return { src: String(value.src) };
        return null;
    }

    function conventionalSubtitleRel(video) {
        const media = String(video?.path || '');
        if (!media || /^(https?:)?\/\//i.test(media) || media.startsWith('/')) return null;
        if (!/\.(mp4|mp3)$/i.test(media)) return null;
        return media.replace(/\.(mp4|mp3)$/i, '.srt');
    }

    // When index.json omits `subtitle`, use talks/foo.srt next to talks/foo.mp4
    // if the file is actually there. An explicit subtitle is left unchanged.
    async function attachConventionalSubtitles(list) {
        await Promise.all(list.map(async (video) => {
            if (normalizeSubtitleEntry(video?.subtitle)) return;
            const rel = conventionalSubtitleRel(video);
            if (!rel) return;
            try {
                const res = await fetch(resolveAssetUrl(rel));
                if (!res.ok) return;
                video.subtitle = rel;
            } catch {
                // No sibling subtitle for this video.
            }
        }));
    }

    function englishSubtitleSrc(video) {
        const entry = normalizeSubtitleEntry(video?.subtitle);
        return entry?.src || null;
    }

    function subtitleTracks(video) {
        const tracks = {};
        if (!video) return tracks;
        const en = englishSubtitleSrc(video);
        if (en) tracks.en = { src: en };
        // Prefer HEAD-discovered siblings; fall back to optional JSON overrides.
        const extras = video._resolvedSubtitles || video.subtitles;
        if (extras && typeof extras === 'object') {
            for (const [lang, value] of Object.entries(extras)) {
                const entry = normalizeSubtitleEntry(value);
                const key = String(lang || '').toLowerCase();
                if (entry && key && key !== 'en') tracks[key] = entry;
            }
        }
        return tracks;
    }

    function applyDiscoveredSubtitleLangs(video) {
        const raw = typeof video?.subtitle === 'string'
            ? video.subtitle
            : (video?.subtitle && typeof video.subtitle === 'object' && video.subtitle.src
                ? String(video.subtitle.src)
                : '');
        if (!raw || /^(https?:)?\/\//i.test(raw) || raw.startsWith('/')) return;
        const found = DISCOVERED_SUBTITLE_LANGS[raw];
        if (!found || typeof found !== 'object') return;
        if (!video.subtitles || typeof video.subtitles !== 'object') video.subtitles = {};
        for (const [lang, src] of Object.entries(found)) {
            const key = String(lang || '').toLowerCase();
            if (!key || key === 'en' || !LANGUAGE_LABELS[key] || !src || video.subtitles[key]) continue;
            video.subtitles[key] = src;
        }
    }

    function resolveExtraSubtitleTracks(video) {
        if (!video) return Promise.resolve({});
        if (video._subtitleDiscovery) return video._subtitleDiscovery;

        const resolved = {};
        if (video.subtitles && typeof video.subtitles === 'object') {
            for (const [lang, value] of Object.entries(video.subtitles)) {
                const entry = normalizeSubtitleEntry(value);
                const key = String(lang || '').toLowerCase();
                if (entry && key && key !== 'en') resolved[key] = entry;
            }
        }

        video._resolvedSubtitles = resolved;
        video._subtitleDiscovery = Promise.resolve(resolved);
        return video._subtitleDiscovery;
    }

    function primarySubtitleLang(video) {
        const tracks = subtitleTracks(video);
        if (tracks.en) return 'en';
        return Object.keys(tracks)[0] || null;
    }

    function primarySubtitleSrc(video) {
        const lang = primarySubtitleLang(video);
        return lang ? subtitleTracks(video)[lang].src : null;
    }

    function hasSubtitles(video) {
        return Object.keys(subtitleTracks(video)).length > 0;
    }

    let captionLangPreference = null; // from ?lang= / #…&lang= or player choice

    function normalizeLangCode(raw) {
        if (!raw || typeof raw !== 'string') return null;
        const match = raw.trim().toLowerCase().match(/^([a-z]{2,3})(?:-[a-z0-9]+)?$/i);
        return match ? match[1].toLowerCase() : null;
    }

    function readCaptionLangFromLocation() {
        const hash = window.location.hash;
        if (hash && hash.length > 1) {
            const hashPart = hash.substring(1);
            const ampIndex = hashPart.indexOf('&');
            const queryStr = ampIndex === -1 ? '' : hashPart.substring(ampIndex + 1);
            const fromHash = parseHashQuery(queryStr).lang;
            if (fromHash) return fromHash;
        }
        try {
            return normalizeLangCode(new URLSearchParams(window.location.search).get('lang'));
        } catch {
            return null;
        }
    }

    function syncLangSearchParam(lang) {
        try {
            const url = new URL(window.location.href);
            if (lang && lang !== 'en') url.searchParams.set('lang', lang);
            else url.searchParams.delete('lang');
            const next = `${url.pathname}${url.search}${url.hash}`;
            const cur = `${window.location.pathname}${window.location.search}${window.location.hash}`;
            if (next !== cur) history.replaceState(null, '', next);
        } catch {
            // Ignore URL sync failures.
        }
    }

    function setCaptionLangPreference(lang, { syncUrl = true } = {}) {
        captionLangPreference = normalizeLangCode(lang);
        if (!syncUrl) return;
        if (modalVideoId && videoModalOverlay && !videoModalOverlay.hidden) {
            // Preserve clip/share t&e. Using currentTime here used to rewrite t=
            // (often to 0 before seek finished) and drop the end bound.
            const { start, end } = getCurrentHashTimeRange();
            const activeClipStart = (typeof clipStartTime === 'number' && Number.isFinite(clipStartTime))
                ? clipStartTime
                : null;
            const activeClipEnd = (typeof clipEndTime === 'number' && Number.isFinite(clipEndTime))
                ? clipEndTime
                : null;
            const time = start !== null
                ? start
                : (activeClipStart !== null ? activeClipStart : (modalVideoEl?.currentTime ?? 0));
            const endTime = activeClipEnd !== null ? activeClipEnd : end;
            updateVideoUrlForModal(modalVideoId, time, endTime);
            return;
        }
        syncLangSearchParam(captionLangPreference);
    }

    function preferredCaptionLanguage(tracks) {
        // URL/player preference when available; otherwise English (full transcript).
        const langs = Object.keys(tracks || {});
        if (!langs.length) return null;
        const want = captionLangPreference || readCaptionLangFromLocation();
        if (want && langs.includes(want)) return want;
        if (langs.includes('en')) return 'en';
        return langs[0];
    }

    function coverageRangesFromCues(cues, mergeGap = CAPTION_COVERAGE_MERGE_GAP) {
        if (!Array.isArray(cues) || !cues.length) return [];
        const sorted = [...cues].sort((a, b) => a.start - b.start);
        const ranges = [{ start: sorted[0].start, end: sorted[0].end }];
        for (let i = 1; i < sorted.length; i++) {
            const cue = sorted[i];
            const last = ranges[ranges.length - 1];
            if (cue.start <= last.end + mergeGap) {
                last.end = Math.max(last.end, cue.end);
            } else {
                ranges.push({ start: cue.start, end: cue.end });
            }
        }
        return ranges;
    }

    function timeInCoverage(time, ranges) {
        if (!Array.isArray(ranges) || !ranges.length) return false;
        return ranges.some((r) => time >= r.start && time <= r.end);
    }

    function getActiveCaptionLanguage(videoEl) {
        const player = videoEl && videoEl._plyrPlayer ? videoEl._plyrPlayer : null;
        if (player && player.language) return String(player.language).toLowerCase();
        const tracks = videoEl?.textTracks;
        if (!tracks) return null;
        for (let i = 0; i < tracks.length; i++) {
            const track = tracks[i];
            if ((track.kind === 'subtitles' || track.kind === 'captions') && track.mode === 'showing') {
                return String(track.language || '').toLowerCase() || null;
            }
        }
        return null;
    }

    function captionsAreEnabled(videoEl) {
        const player = videoEl && videoEl._plyrPlayer ? videoEl._plyrPlayer : null;
        if (player && typeof player.currentTrack === 'number') {
            return player.currentTrack >= 0;
        }
        const tracks = videoEl?.textTracks;
        if (!tracks) return false;
        for (let i = 0; i < tracks.length; i++) {
            const track = tracks[i];
            if ((track.kind === 'subtitles' || track.kind === 'captions') && track.mode === 'showing') {
                return true;
            }
        }
        return false;
    }

    function ensureCaptionGapNotice(containerEl) {
        if (!containerEl) return null;
        let notice = containerEl.querySelector('.caption-gap-notice');
        if (!notice) {
            notice = document.createElement('div');
            notice.className = 'caption-gap-notice';
            notice.hidden = true;
            notice.setAttribute('role', 'status');
            notice.setAttribute('aria-live', 'polite');
            containerEl.appendChild(notice);
        }
        return notice;
    }

    function updateCaptionGapNotice(videoEl) {
        if (!videoEl) return;
        const container = videoEl.closest('.video-modal-player, .video-thumbnail');
        const notice = container ? ensureCaptionGapNotice(container) : null;
        if (!notice) return;

        const meta = captionCoverageByVideo.get(videoEl);
        if (!meta || !captionsAreEnabled(videoEl)) {
            notice.hidden = true;
            return;
        }

        const activeLang = getActiveCaptionLanguage(videoEl);
        const primaryLang = meta.primaryLang;
        if (!activeLang || activeLang === primaryLang) {
            notice.hidden = true;
            return;
        }

        const ranges = meta.byLang?.[activeLang];
        if (!ranges || !ranges.length) {
            notice.hidden = true;
            return;
        }

        const t = Number(videoEl.currentTime) || 0;
        if (timeInCoverage(t, ranges)) {
            notice.hidden = true;
            return;
        }

        notice.textContent = `No ${languageLabel(activeLang)} translation for this part yet`;
        notice.hidden = false;
    }

    // Card/thumbnail players also emit languagechange when captions attach.
    // While the modal is open, only the modal player may own the URL lang=
    // (otherwise a late English attach on the card clears &lang=nl).
    function shouldSyncCaptionLangToUrl(videoEl) {
        if (!videoEl) return false;
        if (modalVideoEl && videoModalOverlay && !videoModalOverlay.hidden) {
            return videoEl === modalVideoEl;
        }
        return true;
    }

    function syncCaptionLangFromVideoEl(videoEl) {
        const lang = normalizeLangCode(getActiveCaptionLanguage(videoEl));
        if (!lang) return;
        videoEl.dataset.preferredCaptionLang = lang;
        if (!shouldSyncCaptionLangToUrl(videoEl)) return;
        // Debounce with languagechange so transient English track flips do not
        // clear &lang=nl from the URL.
        clearTimeout(videoEl._captionLangUrlTimer);
        videoEl._captionLangUrlTimer = setTimeout(() => {
            if (!shouldSyncCaptionLangToUrl(videoEl)) return;
            const settled = normalizeLangCode(getActiveCaptionLanguage(videoEl))
                || normalizeLangCode(videoEl._plyrPlayer?.language);
            if (!settled) return;
            if (settled !== captionLangPreference || (settled !== 'en' && readCaptionLangFromLocation() !== settled)) {
                setCaptionLangPreference(settled);
            }
        }, 50);
    }

    function bindCaptionLanguageUrlSync(videoEl) {
        if (!videoEl) return;
        const player = videoEl._plyrPlayer;
        if (player && typeof player.on === 'function' && videoEl.dataset.captionLangUrlBound !== 'true') {
            videoEl.dataset.captionLangUrlBound = 'true';
            player.on('languagechange', () => {
                // On cold loads Plyr can emit this before player.language is populated.
                const lang = normalizeLangCode(player.language) || normalizeLangCode(getActiveCaptionLanguage(videoEl));
                if (lang) {
                    videoEl.dataset.preferredCaptionLang = lang;
                    if (shouldSyncCaptionLangToUrl(videoEl)) {
                        // Plyr often emits a transient English languagechange while
                        // switching tracks; debounce so URL lang= does not flicker off.
                        clearTimeout(videoEl._captionLangUrlTimer);
                        videoEl._captionLangUrlTimer = setTimeout(() => {
                            if (!shouldSyncCaptionLangToUrl(videoEl)) return;
                            const settled = normalizeLangCode(player.language)
                                || normalizeLangCode(getActiveCaptionLanguage(videoEl));
                            if (settled) setCaptionLangPreference(settled);
                        }, 50);
                    }
                    enforceActiveCaptionTrack(videoEl, lang);
                }
                updateCaptionGapNotice(videoEl);
                if (videoEl === modalVideoEl) scheduleModalTranscriptLanguageRefresh();
            });
        }
        if (videoEl.textTracks && videoEl.dataset.captionLangTrackBound !== 'true') {
            videoEl.dataset.captionLangTrackBound = 'true';
            videoEl.textTracks.addEventListener('change', () => {
                enforceActiveCaptionTrack(videoEl);
                syncCaptionLangFromVideoEl(videoEl);
                updateCaptionGapNotice(videoEl);
            });
        }
    }

    function bindCaptionGapNotice(videoEl) {
        if (!videoEl) return;
        bindCaptionLanguageUrlSync(videoEl);
        if (videoEl.dataset.captionGapBound === 'true') {
            updateCaptionGapNotice(videoEl);
            return;
        }
        videoEl.dataset.captionGapBound = 'true';
        const onUpdate = () => {
            // Plyr may flip inactive tracks back to "hidden" (still cue-active);
            // keep non-selected languages disabled so English cannot flash.
            enforceActiveCaptionTrack(videoEl);
            updateCaptionGapNotice(videoEl);
        };
        videoEl.addEventListener('timeupdate', onUpdate);
        videoEl.addEventListener('seeked', onUpdate);
        videoEl.addEventListener('play', onUpdate);
        const player = videoEl._plyrPlayer;
        if (player && typeof player.on === 'function') {
            player.on('captionsenabled', () => {
                syncCaptionLangFromVideoEl(videoEl);
                onUpdate();
                if (videoEl === modalVideoEl) scheduleModalTranscriptLanguageRefresh();
            });
            player.on('captionsdisabled', () => {
                const container = videoEl.closest('.video-modal-player, .video-thumbnail');
                const notice = container?.querySelector('.caption-gap-notice');
                if (notice) notice.hidden = true;
            });
        }
        onUpdate();
    }

    function srtToVttBlobUrl(rawSrt) {
        const vtt = 'WEBVTT\n\n' + String(rawSrt || '')
            .replace(/\r\n/g, '\n').replace(/\r/g, '\n')
            .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
        const blob = new Blob([vtt], { type: 'text/vtt' });
        return URL.createObjectURL(blob);
    }

    function stampedSubtitleMtime(src) {
        if (!src || typeof src !== 'string') return null;
        const stamped = DISCOVERED_SUBTITLE_MTIMES[src];
        if (typeof stamped !== 'string' || !stamped) return null;
        const date = new Date(stamped);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function parseLastModifiedHeader(value) {
        if (!value) return null;
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function loadCaptionTrack(video, lang) {
        const key = `${video.path}::${lang}`;
        if (captionTrackPromises[key]) return captionTrackPromises[key];

        const entry = subtitleTracks(video)[lang];
        if (!entry?.src) {
            captionTrackPromises[key] = Promise.resolve(null);
            return captionTrackPromises[key];
        }

        if (!captionTrackStore[video.path]) captionTrackStore[video.path] = {};
        captionTrackStore[video.path][lang] = {
            status: 'loading',
            cues: [],
            rawText: '',
            coverage: [],
            src: entry.src,
            lang,
            lastModified: stampedSubtitleMtime(entry.src)
        };

        captionTrackPromises[key] = fetch(entry.src)
            .then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                const headerMtime = parseLastModifiedHeader(r.headers.get('Last-Modified'));
                return r.text().then((raw) => ({
                    raw,
                    lastModified: headerMtime || stampedSubtitleMtime(entry.src)
                }));
            })
            .then(({ raw, lastModified }) => {
                const cues = parseSrt(raw);
                const track = {
                    status: 'ready',
                    rawText: raw,
                    cues,
                    coverage: coverageRangesFromCues(cues),
                    src: entry.src,
                    lang,
                    lastModified
                };
                captionTrackStore[video.path][lang] = track;
                return track;
            })
            .catch(() => {
                const track = {
                    status: 'error',
                    rawText: '',
                    cues: [],
                    coverage: [],
                    src: entry.src,
                    lang,
                    lastModified: stampedSubtitleMtime(entry.src)
                };
                captionTrackStore[video.path][lang] = track;
                return track;
            });

        return captionTrackPromises[key];
    }

    function loadAllCaptionTracks(video) {
        return resolveExtraSubtitleTracks(video).then(() => {
            const langs = Object.keys(subtitleTracks(video));
            if (!langs.length) return {};
            return Promise.all(langs.map((lang) => loadCaptionTrack(video, lang)))
                .then(() => captionTrackStore[video.path] || {});
        });
    }

    function loadTranscript(video) {
        const id = video.path;
        // Return the existing promise so concurrent callers all wait for the same fetch
        if (transcriptPromises[id]) return transcriptPromises[id];
        const lang = primarySubtitleLang(video);
        if (!lang) {
            transcriptStore[id] = { status: 'error', cues: [], rawText: '', lastModified: null };
            transcriptPromises[id] = Promise.resolve(transcriptStore[id]);
            return transcriptPromises[id];
        }

        transcriptStore[id] = { status: 'loading', cues: [], rawText: '', lastModified: null };
        transcriptPromises[id] = loadCaptionTrack(video, lang).then((track) => {
            if (!track || track.status !== 'ready') {
                transcriptStore[id] = {
                    status: 'error',
                    cues: [],
                    rawText: '',
                    lastModified: track?.lastModified || null
                };
            } else {
                transcriptStore[id] = {
                    status: 'ready',
                    cues: track.cues,
                    rawText: track.rawText,
                    src: track.src,
                    lastModified: track.lastModified || null
                };
            }
            return transcriptStore[id];
        });
        return transcriptPromises[id];
    }

    function detachCaptionTracks(videoEl) {
        if (!videoEl) return;
        videoEl.querySelectorAll('track').forEach(track => {
            const blobUrl = track.dataset.blobUrl;
            track.remove();
            if (blobUrl) {
                try { URL.revokeObjectURL(blobUrl); } catch {
                    // Ignore revoke errors for already-released blob URLs.
                }
            }
        });
        captionCoverageByVideo.delete(videoEl);
        const container = videoEl.closest('.video-modal-player, .video-thumbnail');
        const notice = container?.querySelector('.caption-gap-notice');
        if (notice) notice.hidden = true;
    }

    function attachVttTrack(videoEl, rawSrt, options = {}) {
        const lang = String(options.lang || 'en').toLowerCase();
        const existing = videoEl.querySelector(`track[data-gallery-captions="true"][srclang="${lang}"]`);
        if (existing) return existing;

        const blobUrl = srtToVttBlobUrl(rawSrt);
        const track = document.createElement('track');
        // iOS native fullscreen shows kind=captions more reliably than subtitles.
        track.kind = 'captions';
        track.srclang = lang;
        track.label = options.label || languageLabel(lang);
        track.default = Boolean(options.isDefault);
        track.dataset.galleryCaptions = 'true';
        track.dataset.galleryLang = lang;
        track.dataset.blobUrl = blobUrl;
        track.src = blobUrl;
        const activate = () => {
            syncPlyrCaptions(videoEl, videoEl.dataset.preferredCaptionLang || lang);
            bindCaptionCueFollow(videoEl, track.track);
            if (videoEl.webkitDisplayingFullscreen) {
                setCaptionTracksMode(videoEl, 'showing');
            }
            updateCaptionGapNotice(videoEl);
        };
        track.addEventListener('load', activate, { once: true });
        videoEl.appendChild(track);
        return track;
    }

    function attachCaptionTracksForVideo(videoEl, video, store) {
        if (!videoEl || !video || !store) return;
        const tracks = subtitleTracks(video);
        const langs = Object.keys(tracks);
        if (!langs.length) return;

        const preferred = preferredCaptionLanguage(tracks);
        const primaryLang = primarySubtitleLang(video) || 'en';
        videoEl.dataset.preferredCaptionLang = preferred || primaryLang;

        const byLang = {};
        for (const lang of langs) {
            const data = store[lang];
            if (!data || data.status !== 'ready' || !data.rawText) continue;
            attachVttTrack(videoEl, data.rawText, {
                lang,
                label: languageLabel(lang),
                isDefault: lang === preferred
            });
            byLang[lang] = data.coverage || coverageRangesFromCues(data.cues);
        }

        captionCoverageByVideo.set(videoEl, { primaryLang, byLang });
        bindCaptionGapNotice(videoEl);
        syncPlyrCaptions(videoEl, preferred || primaryLang);
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Cue line element (shared by accordion and search results)
    // ─────────────────────────────────────────────────────────────────────
    function makeCueLine(cue, videoPath, highlightQuery, targetVideoEl, lang, subtitleSrc) {
        const row = document.createElement('div');
        row.className = 'cue-line';
        row.dataset.cueStart = String(cue.start);
        row.dataset.cueEnd = String(cue.end);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cue-line-play';
        const langName = lang ? languageLabel(lang) : '';
        btn.setAttribute(
            'aria-label',
            langName
                ? `Play from ${cue.startLabel} (${langName}): ${cue.text}`
                : `Play from ${cue.startLabel}: ${cue.text}`
        );

        const timeSpan = document.createElement('span');
        timeSpan.className = 'cue-time';
        timeSpan.textContent = cue.startLabel;
        timeSpan.setAttribute('aria-hidden', 'true');

        const textSpan = document.createElement('span');
        textSpan.className = 'cue-text';
        if (highlightQuery) {
            textSpan.innerHTML = highlightMatch(cue.text, highlightQuery);
        } else {
            textSpan.textContent = cue.text;
        }

        btn.appendChild(timeSpan);
        if (langName) {
            const langSpan = document.createElement('span');
            langSpan.className = 'cue-lang';
            langSpan.textContent = langName;
            langSpan.setAttribute('aria-hidden', 'true');
            btn.appendChild(langSpan);
        }
        btn.appendChild(textSpan);

        const seek = () => {
            const videoEl = targetVideoEl || videoElementMap[videoPath];
            if (!videoEl) return;
            videoEl.currentTime = cue.start;
            playMedia(videoEl);
            if (!targetVideoEl) {
                videoEl.scrollIntoView({ behavior: motionSafeBehavior(), block: 'center' });
            }
        };
        btn.addEventListener('click', seek);
        row.appendChild(btn);

        const editUrl = githubSubtitleLineUrl(subtitleSrc, cue.lineStart, cue.lineEnd);
        if (editUrl) {
            const edit = document.createElement('a');
            edit.className = 'cue-edit';
            edit.href = editUrl;
            edit.target = '_blank';
            edit.rel = 'noopener noreferrer';
            edit.title = 'Edit this subtitle on GitHub';
            edit.setAttribute(
                'aria-label',
                `Edit subtitle at ${cue.startLabel} on GitHub`
            );
            edit.innerHTML = PENCIL_ICON_SVG;
            const hint = document.createElement('span');
            hint.className = 'visually-hidden';
            hint.textContent = ' (opens in a new tab)';
            edit.appendChild(hint);
            row.appendChild(edit);
        }

        return row;
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Video modal (side-by-side draggable + resizable panels)
    // ─────────────────────────────────────────────────────────────────────
    let videoModalOverlay = null;
    let videoModalDialog = null;
    let modalVideoEl = null;
    let modalTranscriptBody = null;
    let modalTranscriptHandleLabel = null;
    let modalTranscriptSyncBtn = null;
    let modalTranscriptViewBtn = null;
    let modalTranscriptSearchInput = null;
    let modalTranscriptSearchStatus = null;
    let modalTranscriptStore = null;
    let modalTranscriptVideoPath = null;
    let modalTranscriptSearchTimer = null;
    let modalTranscriptPlainView = false;
    let modalTranscriptLang = null;
    let modalTranscriptLangTimer = null;
    let modalTranscriptLiveKey = '';
    let modalTranscriptUserScrolled = false;
    let modalTranscriptScrollLock = 0;
    const captionCueFollowTracks = new WeakSet();
    let modalLinksSection = null;
    let modalChaptersToggleBtn = null;
    let modalLinksToggleBtn = null;
    let modalPdfBtn = null;
    let modalTitleEl = null;
    let modalSpeakerEl = null;
    let chaptersSheet = null;
    let chaptersSheetPanel = null;
    let chaptersSheetTitle = null;
    let chaptersSheetSubtitle = null;
    let chaptersSheetList = null;
    let chaptersSheetCloseBtn = null;
    let chaptersSheetVideo = null;
    let chaptersSheetPreviousFocus = null;
    let chaptersSheetOpenToken = 0;
    let sheetMode = null; // 'chapters' | 'links'
    let modalCopyBtn = null;
    let modalClearTimestampsBtn = null;
    let modalCopyHint = null;
    let modalClipTimer = null;
    let modalClipTimerValue = null;
    let modalVideoId = null;
    let modalPreviousFocus = null;
    let modalSourceVideoPath = null;
    let modalWorkspace = null;
    let modalPanelZIndex = 2;
    let modalSourceLink = null;
    let hashSourceUrl = null;
    let copyRangeStart = null;
    let clipEndTime = null;
    let clipStartTime = null;
    let clipTimeUpdateHandler = null;
    let clipResumeHandler = null;
    let modalSessionId = 0;
    let modalLoadedMetadataHandler = null;
    let modalPlaySeekHandler = null;
    let copyFlashTimer = null;

    const COPY_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
    const PENCIL_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    const COPY_CHECK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    const CLEAR_TIMESTAMPS_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline><line x1="4" y1="4" x2="20" y2="20"></line></svg>';

    function formatClipCountdown(seconds) {
        const total = Math.max(0, Math.ceil(seconds));
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        return `${mins}:${String(secs).padStart(2, '0')}`;
    }

    function clearModalMediaHandlers() {
        if (modalVideoEl && modalLoadedMetadataHandler) {
            modalVideoEl.removeEventListener('loadedmetadata', modalLoadedMetadataHandler);
        }
        if (modalVideoEl && modalPlaySeekHandler) {
            modalVideoEl.removeEventListener('play', modalPlaySeekHandler);
        }
        modalLoadedMetadataHandler = null;
        modalPlaySeekHandler = null;
    }

    function beginModalSession() {
        modalSessionId += 1;
        clearModalMediaHandlers();
        return modalSessionId;
    }

    function clearClipPlayback() {
        if (modalVideoEl && clipTimeUpdateHandler) {
            modalVideoEl.removeEventListener('timeupdate', clipTimeUpdateHandler);
        }
        clipTimeUpdateHandler = null;
        if (modalVideoEl && clipResumeHandler) {
            modalVideoEl.removeEventListener('play', clipResumeHandler);
        }
        clipResumeHandler = null;
        clipEndTime = null;
        clipStartTime = null;
        if (modalClipTimer) {
            modalClipTimer.classList.remove('is-visible');
            modalClipTimer.hidden = true;
        }
        if (modalClipTimerValue) {
            modalClipTimerValue.textContent = '';
        }
    }

    function updateClipTimerDisplay() {
        if (!modalVideoEl || clipEndTime === null || !modalClipTimerValue) return;
        const currentTime = modalVideoEl.currentTime;
        const start = clipStartTime === null ? 0 : clipStartTime;
        // Ignore the previous clip's position until this clip has actually been seeked into.
        if (currentTime < start - 0.25 || currentTime > clipEndTime + 2) {
            modalClipTimerValue.textContent = formatClipCountdown(clipEndTime - start);
            return;
        }
        const remaining = clipEndTime - currentTime;
        modalClipTimerValue.textContent = formatClipCountdown(remaining);
        if (remaining <= 0) {
            modalVideoEl.pause();
            modalClipTimerValue.textContent = '0:00';
            // Release the end-stop so Play can continue past the clip if desired
            if (clipTimeUpdateHandler) {
                modalVideoEl.removeEventListener('timeupdate', clipTimeUpdateHandler);
                clipTimeUpdateHandler = null;
            }
            clipEndTime = null;
            if (clipResumeHandler) {
                modalVideoEl.removeEventListener('play', clipResumeHandler);
            }
            clipResumeHandler = () => {
                clearClipPlayback();
            };
            modalVideoEl.addEventListener('play', clipResumeHandler, { once: true });
        }
    }

    function setupClipPlayback(endTime, startTime) {
        clearClipPlayback();
        if (typeof endTime !== 'number' || !Number.isFinite(endTime) || endTime <= 0) return;

        clipEndTime = endTime;
        clipStartTime = typeof startTime === 'number' && Number.isFinite(startTime) ? startTime : 0;
        if (modalClipTimer) {
            modalClipTimer.hidden = false;
            modalClipTimer.classList.add('is-visible');
        }

        clipTimeUpdateHandler = () => updateClipTimerDisplay();
        modalVideoEl.addEventListener('timeupdate', clipTimeUpdateHandler);
        updateClipTimerDisplay();
    }

    function setCopyPendingHintVisible(visible) {
        if (!modalCopyHint) return;
        modalCopyHint.classList.toggle('is-visible', visible);
        modalCopyHint.hidden = !visible;
    }

    function setCopyPendingUi(pending) {
        if (!modalCopyBtn) return;
        modalCopyBtn.classList.toggle('is-pending-start', pending);
        modalCopyBtn.title = pending
            ? 'Start set — click again at the end, or here again for start-only'
            : 'Copy link';
        setCopyPendingHintVisible(pending);
    }

    function resetCopyRangeState() {
        copyRangeStart = null;
        if (copyFlashTimer) {
            clearTimeout(copyFlashTimer);
            copyFlashTimer = null;
        }
        if (modalCopyBtn) {
            modalCopyBtn.innerHTML = COPY_ICON_SVG;
        }
        setCopyPendingUi(false);
    }

    function flashCopyButtonSuccess(pendingStart) {
        if (!modalCopyBtn) return;
        if (copyFlashTimer) {
            clearTimeout(copyFlashTimer);
            copyFlashTimer = null;
        }
        modalCopyBtn.innerHTML = COPY_CHECK_SVG;
        const copiedLabel = pendingStart
            ? 'Start time copied. Click again to finish the clip.'
            : 'Link copied';
        modalCopyBtn.setAttribute('aria-label', copiedLabel);
        setCopyPendingUi(pendingStart);
        copyFlashTimer = setTimeout(() => {
            copyFlashTimer = null;
            if (!modalCopyBtn) return;
            modalCopyBtn.innerHTML = COPY_ICON_SVG;
            if (modalVideoId && videos.length) {
                const current = videos.find((v) => generateVideoId(v) === modalVideoId);
                modalCopyBtn.setAttribute('aria-label', current ? `Copy link to ${current.title}` : 'Copy link to this video');
            } else {
                modalCopyBtn.setAttribute('aria-label', 'Copy link to this video');
            }
        }, 1000);
    }

    function buildShareUrl(videoId, startTime, endTime) {
        // Reuse buildVideoHash so copied links keep lang= (and from=) in sync with the address bar.
        return `${window.location.origin}${window.location.pathname}${window.location.search}${buildVideoHash(videoId, startTime, endTime)}`;
    }

    function copyShareUrl(url, pendingStart) {
        navigator.clipboard.writeText(url).then(() => {
            flashCopyButtonSuccess(pendingStart);
        });
    }

    function isStackedModalLayout() {
        return window.matchMedia('(max-width: 768px)').matches;
    }

    function getModalPanels() {
        if (!modalWorkspace) return [];
        return Array.from(modalWorkspace.querySelectorAll('.video-modal-panel'));
    }

    function clearModalPanelInlineLayout(panel) {
        panel.style.left = '';
        panel.style.top = '';
        panel.style.width = '';
        panel.style.height = '';
        panel.style.zIndex = '';
    }

    function syncModalPanelLayout() {
        const panels = getModalPanels();
        if (!panels.length) return;
        if (isStackedModalLayout()) {
            panels.forEach(clearModalPanelInlineLayout);
            return;
        }
        panels.forEach(clampModalPanelPosition);
    }

    function bringModalPanelToFront(panel) {
        if (isStackedModalLayout()) return;
        modalPanelZIndex += 1;
        panel.style.zIndex = String(modalPanelZIndex);
    }

    function clampModalPanelPosition(panel) {
        if (!modalWorkspace || isStackedModalLayout()) return;
        const maxLeft = Math.max(0, modalWorkspace.clientWidth - panel.offsetWidth);
        const maxTop = Math.max(0, modalWorkspace.clientHeight - panel.offsetHeight);
        const left = Math.min(Math.max(0, panel.offsetLeft), maxLeft);
        const top = Math.min(Math.max(0, panel.offsetTop), maxTop);
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;
    }

    function initModalPanelDrag(panel, handle) {
        handle.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            if (isStackedModalLayout()) return;
            e.preventDefault();
            bringModalPanelToFront(panel);
            panel.classList.add('is-dragging');

            const startX = e.clientX;
            const startY = e.clientY;
            const startLeft = panel.offsetLeft;
            const startTop = panel.offsetTop;

            handle.setPointerCapture(e.pointerId);

            const onMove = (ev) => {
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;
                const maxLeft = Math.max(0, modalWorkspace.clientWidth - panel.offsetWidth);
                const maxTop = Math.max(0, modalWorkspace.clientHeight - panel.offsetHeight);
                panel.style.left = `${Math.min(Math.max(0, startLeft + dx), maxLeft)}px`;
                panel.style.top = `${Math.min(Math.max(0, startTop + dy), maxTop)}px`;
            };

            const onEnd = () => {
                panel.classList.remove('is-dragging');
                handle.removeEventListener('pointermove', onMove);
                handle.removeEventListener('pointerup', onEnd);
                handle.removeEventListener('pointercancel', onEnd);
                if (handle.hasPointerCapture(e.pointerId)) {
                    handle.releasePointerCapture(e.pointerId);
                }
            };

            handle.addEventListener('pointermove', onMove);
            handle.addEventListener('pointerup', onEnd);
            handle.addEventListener('pointercancel', onEnd);
        });

        panel.addEventListener('pointerdown', () => bringModalPanelToFront(panel));
    }

    function createModalPanel(className, label) {
        const panel = document.createElement('div');
        panel.className = `video-modal-panel ${className}`;

        const handle = document.createElement('div');
        handle.className = 'video-modal-panel-handle';

        const handleLabel = document.createElement('span');
        handleLabel.className = 'video-modal-panel-handle-label';
        handleLabel.textContent = label;

        const handleHint = document.createElement('span');
        handleHint.className = 'video-modal-panel-handle-hint';
        handleHint.textContent = 'Drag header · resize corner';

        handle.appendChild(handleLabel);
        handle.appendChild(handleHint);

        const content = document.createElement('div');
        content.className = 'video-modal-panel-content';

        panel.appendChild(handle);
        panel.appendChild(content);
        initModalPanelDrag(panel, handle);

        return { panel, content, handleLabel };
    }

    function formatSubtitleModifiedLabel(value) {
        if (!value) return '';
        const date = value instanceof Date ? value : new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        const formatted = date.toLocaleString('en-GB', {
            timeZone: 'UTC',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        });
        return `${formatted} UTC`;
    }

    function setModalTranscriptHandleLabel(store) {
        if (!modalTranscriptHandleLabel) return;
        const base = 'Transcript';
        const dateText = formatSubtitleModifiedLabel(store?.lastModified);
        modalTranscriptHandleLabel.textContent = '';
        modalTranscriptHandleLabel.appendChild(document.createTextNode(base));
        if (!dateText) {
            modalTranscriptHandleLabel.removeAttribute('title');
            return;
        }
        const mtime = document.createElement('span');
        mtime.className = 'video-modal-panel-handle-mtime';
        mtime.textContent = ` · ${dateText}`;
        modalTranscriptHandleLabel.appendChild(mtime);
        modalTranscriptHandleLabel.title = `Subtitle last modified ${dateText}`;
    }

    function scrollElementIntoContainer(container, element, behavior = motionSafeBehavior()) {
        const containerRect = container.getBoundingClientRect();
        const elementRect = element.getBoundingClientRect();
        const relativeTop = elementRect.top - containerRect.top + container.scrollTop;
        const targetTop = relativeTop - (container.clientHeight / 2) + (element.clientHeight / 2);
        const token = ++modalTranscriptScrollLock;
        container.scrollTo({ top: Math.max(0, targetTop), behavior });
        const release = () => {
            if (modalTranscriptScrollLock === token) modalTranscriptScrollLock = 0;
        };
        if (behavior === 'smooth') {
            container.addEventListener('scrollend', release, { once: true });
            setTimeout(release, 800);
        } else {
            requestAnimationFrame(() => requestAnimationFrame(release));
        }
    }

    function resetModalTranscriptFollow() {
        clearTimeout(modalTranscriptLangTimer);
        modalTranscriptLangTimer = null;
        modalTranscriptLang = null;
        modalTranscriptLiveKey = '';
        modalTranscriptUserScrolled = false;
        modalTranscriptScrollLock = 0;
    }

    function bindCaptionCueFollow(videoEl, textTrack) {
        if (!videoEl || !textTrack || captionCueFollowTracks.has(textTrack)) return;
        captionCueFollowTracks.add(textTrack);
        textTrack.addEventListener('cuechange', () => {
            if (videoEl === modalVideoEl) followModalTranscriptCaption();
        });
    }

    function getShowingTrackActiveCues(videoEl) {
        const tracks = videoEl?.textTracks;
        if (!tracks) return { ready: false, cues: [] };
        const want = String(
            videoEl._plyrPlayer?.language
            || videoEl.dataset.preferredCaptionLang
            || ''
        ).toLowerCase();
        for (let i = 0; i < tracks.length; i++) {
            const track = tracks[i];
            if (!isCaptionTextTrack(track) || track.mode === 'disabled') continue;
            const lang = String(track.language || '').toLowerCase();
            if (want && lang && lang !== want) continue;
            if (!track.cues || !track.cues.length) return { ready: false, cues: [] };
            return { ready: true, cues: track.activeCues ? Array.from(track.activeCues) : [] };
        }
        return { ready: false, cues: [] };
    }

    function findModalCueLineByStart(start) {
        if (!modalTranscriptBody || !Number.isFinite(start)) return null;
        const lines = modalTranscriptBody.querySelectorAll('.cue-line[data-cue-start]');
        let best = null;
        let bestDelta = 0.2;
        for (const line of lines) {
            const value = Number.parseFloat(line.dataset.cueStart);
            if (!Number.isFinite(value)) continue;
            const delta = Math.abs(value - start);
            if (delta < bestDelta) {
                best = line;
                bestDelta = delta;
                if (delta === 0) break;
            }
        }
        return best;
    }

    function modalCueLinesCoveringTime(time) {
        if (!modalTranscriptBody || !Number.isFinite(time)) return [];
        const lines = modalTranscriptBody.querySelectorAll('.cue-line[data-cue-start]');
        const hits = [];
        for (const line of lines) {
            const start = Number.parseFloat(line.dataset.cueStart);
            const end = Number.parseFloat(line.dataset.cueEnd);
            if (Number.isFinite(start) && Number.isFinite(end) && time >= start && time < end) {
                hits.push(line);
            }
        }
        return hits;
    }

    function isCueComfortablyVisible(container, element) {
        const containerRect = container.getBoundingClientRect();
        const elementRect = element.getBoundingClientRect();
        if (!containerRect.height || !elementRect.height) return false;
        const topLimit = containerRect.top + containerRect.height * 0.12;
        const bottomLimit = containerRect.bottom - containerRect.height * 0.18;
        return elementRect.top >= topLimit && elementRect.bottom <= bottomLimit;
    }

    function setLiveCueLines(lines, { scroll = false, force = false } = {}) {
        if (!modalTranscriptBody) return;
        const next = new Set(lines);
        modalTranscriptBody.querySelectorAll('.cue-line.is-live-cue').forEach((el) => {
            if (next.has(el)) return;
            el.classList.remove('is-live-cue');
            el.querySelector('.cue-line-play')?.removeAttribute('aria-current');
        });
        lines.forEach((el) => {
            el.classList.add('is-live-cue');
            el.querySelector('.cue-line-play')?.setAttribute('aria-current', 'true');
        });
        const target = lines[0];
        if (!scroll || !target) return;
        if (!force && isCueComfortablyVisible(modalTranscriptBody, target)) return;
        scrollElementIntoContainer(modalTranscriptBody, target, force ? motionSafeBehavior() : 'auto');
    }

    function followModalTranscriptCaption({ forceScroll = false } = {}) {
        if (!modalVideoEl || !modalTranscriptBody) return;
        if (!videoModalOverlay || videoModalOverlay.hidden) return;
        if (modalTranscriptPlainView) return;
        if ((modalTranscriptSearchInput?.value || '').trim()) return;

        const active = getShowingTrackActiveCues(modalVideoEl);
        let lines = [];
        if (active.ready) {
            const seen = new Set();
            for (const cue of active.cues) {
                const line = findModalCueLineByStart(cue.startTime);
                if (line && !seen.has(line)) {
                    seen.add(line);
                    lines.push(line);
                }
            }
            // Caption is showing, but the transcript is still in another language.
            if (active.cues.length && !lines.length) return;
        } else {
            lines = modalCueLinesCoveringTime(modalVideoEl.currentTime || 0);
        }

        const key = lines.map((line) => line.dataset.cueStart).join('|');
        if (!lines.length) {
            if (!modalTranscriptLiveKey) return;
            modalTranscriptLiveKey = '';
            setLiveCueLines([], { scroll: false });
            return;
        }
        if (!forceScroll && key === modalTranscriptLiveKey) return;
        modalTranscriptLiveKey = key;
        setLiveCueLines(lines, {
            scroll: forceScroll || !modalTranscriptUserScrolled,
            force: forceScroll
        });
    }

    function captionTrackForModal(lang) {
        if (!modalSourceVideoPath || !lang) return null;
        const track = captionTrackStore[modalSourceVideoPath]?.[lang];
        if (!track || track.status !== 'ready' || !track.cues.length) return null;
        return track;
    }

    function readyCaptionTracks(videoPath) {
        const byLang = captionTrackStore[videoPath] || {};
        return Object.keys(byLang)
            .filter((lang) => byLang[lang]?.status === 'ready' && byLang[lang].cues?.length)
            .sort((a, b) => {
                if (a === 'en') return -1;
                if (b === 'en') return 1;
                return a.localeCompare(b);
            })
            .map((lang) => ({ lang, cues: byLang[lang].cues }));
    }

    function transcriptSearchHits(videoPath, query, matchCase = transcriptMatchCase) {
        const hits = [];
        if (!query) return hits;
        for (const source of readyCaptionTracks(videoPath)) {
            source.cues.forEach((cue, index) => {
                if (textIncludesQuery(cue.text, query, matchCase)) {
                    hits.push({ cue, index, lang: source.lang, cues: source.cues });
                }
            });
        }
        hits.sort((a, b) => a.cue.start - b.cue.start || a.lang.localeCompare(b.lang));
        return hits;
    }

    function scheduleModalTranscriptLanguageRefresh() {
        const sessionId = modalSessionId;
        clearTimeout(modalTranscriptLangTimer);
        modalTranscriptLangTimer = setTimeout(() => {
            if (sessionId !== modalSessionId) return;
            applyModalTranscriptLanguage();
        }, 120);
    }

    function applyModalTranscriptLanguage() {
        if (!modalVideoEl || !modalSourceVideoPath) return;
        if (!videoModalOverlay || videoModalOverlay.hidden) return;
        const lang = normalizeLangCode(getActiveCaptionLanguage(modalVideoEl))
            || normalizeLangCode(modalVideoEl.dataset.preferredCaptionLang);
        if (!lang) return;
        const track = captionTrackForModal(lang);
        if (!track) {
            followModalTranscriptCaption();
            return;
        }
        if (lang !== modalTranscriptLang) {
            modalTranscriptLang = lang;
            modalTranscriptUserScrolled = false;
            modalTranscriptLiveKey = '';
            populateModalTranscript(track, modalSourceVideoPath, modalTranscriptSearchInput?.value ?? '');
            return;
        }
        followModalTranscriptCaption();
    }

    function scrollModalTranscriptToCurrentTime() {
        if (!modalVideoEl || !modalTranscriptBody) return;
        modalTranscriptUserScrolled = false;

        const active = getShowingTrackActiveCues(modalVideoEl);
        const covering = modalCueLinesCoveringTime(modalVideoEl.currentTime || 0);
        if (active.cues.length || covering.length) {
            followModalTranscriptCaption({ forceScroll: true });
            const line = modalTranscriptBody.querySelector('.cue-line.is-live-cue');
            if (line) flashModalTranscriptCue(line);
            return;
        }

        const time = modalVideoEl.currentTime;
        const cueLines = modalTranscriptBody.querySelectorAll('.cue-line[data-cue-start]');
        if (!cueLines.length) return;

        let targetLine = cueLines[0];
        for (const line of cueLines) {
            const start = Number.parseFloat(line.dataset.cueStart);
            if (Number.isFinite(start) && start <= time) {
                targetLine = line;
            } else {
                break;
            }
        }

        scrollElementIntoContainer(modalTranscriptBody, targetLine);
        flashModalTranscriptCue(targetLine);
    }

    function flashModalTranscriptCue(line) {
        if (!line || !modalTranscriptBody) return;

        modalTranscriptBody.querySelectorAll('.cue-line.is-current-position').forEach((el) => {
            el.classList.remove('is-current-position');
        });

        // Restart the animation if the same line is targeted again
        void line.offsetWidth;
        line.classList.add('is-current-position');

        const clearFlash = () => {
            line.classList.remove('is-current-position');
            line.removeEventListener('animationend', clearFlash);
        };
        line.addEventListener('animationend', clearFlash);
    }

    function setModalTranscriptSyncEnabled(enabled) {
        if (!modalTranscriptSyncBtn) return;
        modalTranscriptSyncBtn.disabled = !enabled;
    }

    function concatenateCueTexts(cues) {
        return cues
            .map(cue => cue.text.trim())
            .filter(Boolean)
            .join(' ')
            .replace(/\s+/g, ' ')
            .replace(/\s+([.,!?;:])/g, '$1')
            .trim();
    }

    // One paragraph per sentence, and per speaker turn marked with " – ".
    function splitReadableParagraphs(text) {
        const paragraphs = [];
        const push = (chunk) => {
            const cleaned = chunk.replace(/^[\s–—]+/, '').trim();
            if (cleaned) paragraphs.push(cleaned);
        };
        const isAbbrev = (word) => {
            // "Dr." is a title. "TL;DR." is an acronym, so all-caps is not a title.
            if (word.length > 1 && word === word.toUpperCase()) return false;
            return /^(?:mr|mrs|ms|mss|dr|prof|sr|jr|st|vs|etc|inc|ltd)$/i.test(word);
        };

        let start = 0;
        const re = /[.!?…]+["'”’)\]]*/g;
        let match;
        while ((match = re.exec(text)) !== null) {
            const end = match.index + match[0].length;
            const after = text.slice(end);
            if (after && !/^\s/.test(after)) continue;

            const word = text.slice(0, match.index).match(/([A-Za-z]+)$/)?.[1] || '';
            const throughPunct = text.slice(0, end);
            if (isAbbrev(word)) continue;
            if (/^no$/i.test(word) && /^\s+\d/.test(after)) continue;
            if (/(?:^|\s)(?:[A-Za-z]\.){2,}$/.test(throughPunct)) continue;
            if (/(?:^|\s)[A-Za-z](?:\.[A-Za-z])+\.$/.test(throughPunct)) continue;

            const nextWord = after.match(/^\s+["'“‘(\[]*(\S+)/)?.[1] || '';
            const sentenceSoFar = text.slice(start, match.index).trim();
            const nextIsName = /^[A-Z]/.test(nextWord) && !/^(?:A|An|And|But|Or|So|The|This|That|These|Those|What|When|Where|Who|Why|How|If|It|Its|We|I|He|She|They|You|There|Then|Now|Well|Yes|No|OK|Okay|Not|For|In|On|At|To|Of|As|Is|Are|Was|Were|Do|Did|Can|Could|Would|Should|Will|Just|Here|Also|All|Let)$/i.test(nextWord);
            // "Samuel M. Smith" is an initial. "with a T. What" is a new sentence.
            if (/^\.["'”’)\]]*$/.test(match[0]) && /^[A-Z]$/.test(word) && sentenceSoFar.length > word.length && nextIsName) continue;
            if ((match[0].includes('…') || /^\.{3,}/.test(match[0])) && /^[a-z]/.test(nextWord)) continue;

            for (const turn of text.slice(start, end).split(/\s+–\s+/)) push(turn);
            start = end;
        }
        for (const turn of text.slice(start).split(/\s+–\s+/)) push(turn);
        return paragraphs;
    }

    function appendReadableTranscript(cues, query) {
        const paragraphs = splitReadableParagraphs(concatenateCueTexts(cues));
        const frag = document.createDocumentFragment();
        for (const paragraph of paragraphs) {
            const p = document.createElement('p');
            p.className = 'transcript-plain';
            if (query) p.innerHTML = highlightMatch(paragraph, query);
            else p.textContent = paragraph;
            frag.appendChild(p);
        }
        modalTranscriptBody.appendChild(frag);
    }

    function updateModalTranscriptViewBtn() {
        if (!modalTranscriptViewBtn) return;
        modalTranscriptViewBtn.setAttribute('aria-pressed', modalTranscriptPlainView ? 'true' : 'false');
        modalTranscriptViewBtn.textContent = modalTranscriptPlainView ? 'Timed cues' : 'Readable text';
        modalTranscriptViewBtn.title = modalTranscriptPlainView
            ? 'Show transcript with timestamps'
            : 'Show concatenated transcript without timestamps';
        modalTranscriptViewBtn.setAttribute(
            'aria-label',
            modalTranscriptPlainView
                ? 'Switch to timed cue view'
                : 'Switch to readable text without timestamps'
        );
    }

    function setModalTranscriptViewEnabled(enabled) {
        if (!modalTranscriptViewBtn) return;
        modalTranscriptViewBtn.disabled = !enabled;
    }

    function ensureVideoModal() {
        if (videoModalOverlay) return;

        videoModalOverlay = document.createElement('div');
        videoModalOverlay.className = 'video-modal-overlay';
        videoModalOverlay.hidden = true;
        videoModalOverlay.setAttribute('role', 'presentation');

        const dialog = document.createElement('div');
        dialog.className = 'video-modal';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'videoModalTitle');
        dialog.tabIndex = -1;
        videoModalDialog = dialog;

        const pageCrumbs = document.querySelector('.v-site-breadcrumbs');
        if (pageCrumbs) {
            const modalCrumbs = pageCrumbs.cloneNode(true);
            modalCrumbs.classList.add('video-modal-breadcrumbs');
            dialog.appendChild(modalCrumbs);
        }

        const header = document.createElement('div');
        header.className = 'video-modal-header';

        const headerText = document.createElement('div');
        headerText.className = 'video-modal-header-text';

        modalTitleEl = document.createElement('h2');
        modalTitleEl.className = 'video-modal-title';
        modalTitleEl.id = 'videoModalTitle';

        modalSpeakerEl = document.createElement('p');
        modalSpeakerEl.className = 'video-modal-speakers';
        modalSpeakerEl.hidden = true;

        modalSourceLink = document.createElement('p');
        modalSourceLink.className = 'video-modal-source';
        modalSourceLink.hidden = true;

        headerText.appendChild(modalTitleEl);
        headerText.appendChild(modalSpeakerEl);
        headerText.appendChild(modalSourceLink);

        const headerActions = document.createElement('div');
        headerActions.className = 'video-modal-header-actions';

        modalCopyBtn = document.createElement('button');
        modalCopyBtn.type = 'button';
        modalCopyBtn.className = 'copy-button';
        modalCopyBtn.title = 'Copy link';
        modalCopyBtn.setAttribute('aria-label', 'Copy link to this video');
        modalCopyBtn.innerHTML = COPY_ICON_SVG;
        modalCopyBtn.addEventListener('click', () => {
            if (!modalVideoId || !modalVideoEl) return;
            const currentTime = quantizeClipSeconds(modalVideoEl.currentTime);
            if (!Number.isFinite(currentTime)) return;

            if (copyRangeStart === null) {
                // Starting a new cycle: drop any existing t/e stamps first
                clearExistingShareTimestamps();
                copyRangeStart = currentTime;
                setCopyPendingUi(true);
                updateVideoUrlForModal(modalVideoId, currentTime);
                copyShareUrl(buildShareUrl(modalVideoId, currentTime), true);
                return;
            }

            if (currentTime === copyRangeStart) {
                const startOnly = copyRangeStart;
                resetCopyRangeState();
                updateVideoUrlForModal(modalVideoId, startOnly);
                copyShareUrl(buildShareUrl(modalVideoId, startOnly), false);
                return;
            }

            const start = Math.min(copyRangeStart, currentTime);
            const end = Math.max(copyRangeStart, currentTime);
            resetCopyRangeState();
            updateVideoUrlForModal(modalVideoId, start, end);
            copyShareUrl(buildShareUrl(modalVideoId, start, end), false);
        });

        modalCopyHint = document.createElement('div');
        modalCopyHint.className = 'copy-pending-hint';
        modalCopyHint.hidden = true;
        modalCopyHint.setAttribute('role', 'status');
        modalCopyHint.setAttribute('aria-live', 'polite');
        modalCopyHint.textContent = 'Start set — click again for start-only, or move later and click to set the end.';

        modalClearTimestampsBtn = document.createElement('button');
        modalClearTimestampsBtn.type = 'button';
        modalClearTimestampsBtn.className = 'copy-button clear-timestamps-button';
        modalClearTimestampsBtn.title = 'Clear timestamps';
        modalClearTimestampsBtn.setAttribute('aria-label', 'Clear timestamps from link');
        modalClearTimestampsBtn.innerHTML = CLEAR_TIMESTAMPS_ICON_SVG;
        modalClearTimestampsBtn.addEventListener('click', () => {
            if (!modalVideoId) return;
            clearAllTimestamps();
        });

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'video-modal-close';
        closeBtn.setAttribute('aria-label', 'Close video');
        closeBtn.innerHTML = '&times;';

        modalChaptersToggleBtn = document.createElement('button');
        modalChaptersToggleBtn.type = 'button';
        modalChaptersToggleBtn.className = 'chapters-toggle-btn';
        modalChaptersToggleBtn.setAttribute('aria-expanded', 'false');
        modalChaptersToggleBtn.setAttribute('aria-haspopup', 'dialog');
        modalChaptersToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const video = findVideoById(modalVideoId);
            if (!video) return;
            if (isChaptersSheetOpenFor(video)) closeChaptersSheet();
            else openChaptersSheet(video, modalChaptersToggleBtn);
        });

        modalLinksToggleBtn = document.createElement('button');
        modalLinksToggleBtn.type = 'button';
        modalLinksToggleBtn.className = 'links-toggle-btn';
        modalLinksToggleBtn.setAttribute('aria-expanded', 'false');
        modalLinksToggleBtn.setAttribute('aria-haspopup', 'dialog');
        modalLinksToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const video = findVideoById(modalVideoId);
            if (!video) return;
            if (isLinksSheetOpenFor(video)) closeChaptersSheet();
            else openLinksSheet(video, modalLinksToggleBtn);
        });

        modalPdfBtn = document.createElement('a');
        modalPdfBtn.className = 'view-presentation-btn';
        modalPdfBtn.target = '_blank';
        modalPdfBtn.rel = 'noopener noreferrer';
        modalPdfBtn.addEventListener('click', (e) => e.stopPropagation());

        // Chapters / Links / PDF are mounted only when the open video has them.
        headerActions.appendChild(modalCopyHint);
        headerActions.appendChild(modalCopyBtn);
        headerActions.appendChild(modalClearTimestampsBtn);

        const requestCloseVideoModal = (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeVideoModal();
        };
        closeBtn.addEventListener('pointerup', (e) => {
            if (e.pointerType === 'mouse') return;
            requestCloseVideoModal(e);
        });
        closeBtn.addEventListener('click', requestCloseVideoModal);

        header.appendChild(headerText);
        header.appendChild(headerActions);
        header.appendChild(closeBtn);

        modalWorkspace = document.createElement('div');
        modalWorkspace.className = 'video-modal-workspace';

        const { panel: videoPanel, content: videoContent } = createModalPanel('video-modal-panel--video', 'Video');
        const playerWrap = document.createElement('div');
        playerWrap.className = 'video-modal-player';

        modalVideoEl = document.createElement('video');
        modalVideoEl.controls = true;
        modalVideoEl.preload = 'auto';
        modalVideoEl.controlsList = 'nodownload';
        modalVideoEl.oncontextmenu = () => false;
        prepareVideoElement(modalVideoEl);
        modalVideoEl.addEventListener('play', () => pauseAllVideos(modalVideoEl));
        modalVideoEl.addEventListener('timeupdate', () => {
            if (modalSourceVideoPath && shouldAcceptMediaTime(modalSourceVideoPath, modalVideoEl.currentTime)) {
                rememberClock(modalSourceVideoPath, modalVideoEl.currentTime);
            }
            followModalTranscriptCaption();
            syncModalChaptersActive();
        });
        modalVideoEl.addEventListener('pause', () => {
            if (modalSourceVideoPath && shouldAcceptMediaTime(modalSourceVideoPath, modalVideoEl.currentTime)) {
                rememberClock(modalSourceVideoPath, modalVideoEl.currentTime);
            }
        });
        modalVideoEl.addEventListener('seeked', () => {
            if (modalSourceVideoPath) rememberClock(modalSourceVideoPath, modalVideoEl.currentTime);
            followModalTranscriptCaption();
            syncModalChaptersActive();
        });

        const source = document.createElement('source');
        source.type = 'video/mp4';
        modalVideoEl.appendChild(source);
        playerWrap.appendChild(modalVideoEl);

        modalClipTimer = document.createElement('div');
        modalClipTimer.className = 'clip-timer';
        modalClipTimer.hidden = true;
        modalClipTimer.setAttribute('aria-hidden', 'true');
        const clipTimerLabel = document.createElement('span');
        clipTimerLabel.className = 'clip-timer-label';
        clipTimerLabel.textContent = 'Clip';
        modalClipTimerValue = document.createElement('span');
        modalClipTimerValue.className = 'clip-timer-value';
        modalClipTimer.appendChild(clipTimerLabel);
        modalClipTimer.appendChild(modalClipTimerValue);
        playerWrap.appendChild(modalClipTimer);

        videoContent.appendChild(playerWrap);

        initPlyrVideo(modalVideoEl, { subtitleSize: true });
        // Keep the clip timer above Plyr's rebuilt player chrome
        playerWrap.appendChild(modalClipTimer);

        const {
            panel: transcriptPanel,
            content: transcriptContent,
            handleLabel: transcriptHandleLabel
        } = createModalPanel('video-modal-panel--transcript', 'Transcript');
        modalTranscriptHandleLabel = transcriptHandleLabel;
        const transcriptSection = document.createElement('div');
        transcriptSection.className = 'video-modal-transcript';

        const transcriptToolbar = document.createElement('div');
        transcriptToolbar.className = 'video-modal-transcript-toolbar';

        modalTranscriptSyncBtn = document.createElement('button');
        modalTranscriptSyncBtn.type = 'button';
        modalTranscriptSyncBtn.className = 'video-modal-transcript-sync-btn';
        modalTranscriptSyncBtn.textContent = 'Go to current position';
        modalTranscriptSyncBtn.title = 'Jump to the subtitle currently shown and follow it';
        modalTranscriptSyncBtn.setAttribute('aria-label', 'Scroll the transcript to the subtitle currently shown under the video and keep following it');
        modalTranscriptSyncBtn.disabled = true;
        modalTranscriptSyncBtn.addEventListener('click', scrollModalTranscriptToCurrentTime);

        modalTranscriptViewBtn = document.createElement('button');
        modalTranscriptViewBtn.type = 'button';
        modalTranscriptViewBtn.className = 'video-modal-transcript-view-btn';
        modalTranscriptViewBtn.disabled = true;
        updateModalTranscriptViewBtn();
        modalTranscriptViewBtn.addEventListener('click', () => {
            modalTranscriptPlainView = !modalTranscriptPlainView;
            updateModalTranscriptViewBtn();
            runModalTranscriptSearch();
        });

        const searchWrap = document.createElement('div');
        searchWrap.className = 'video-modal-transcript-search-wrap';

        modalTranscriptSearchInput = document.createElement('input');
        modalTranscriptSearchInput.type = 'search';
        modalTranscriptSearchInput.className = 'video-modal-transcript-search';
        modalTranscriptSearchInput.placeholder = 'Simple string match…';
        modalTranscriptSearchInput.autocomplete = 'off';
        modalTranscriptSearchInput.disabled = true;
        modalTranscriptSearchInput.setAttribute('aria-label', 'Search this transcript with simple string matching');
        modalTranscriptSearchInput.setAttribute('aria-describedby', 'videoModalTranscriptSearchStatus');
        modalTranscriptSearchInput.addEventListener('input', () => {
            clearTimeout(modalTranscriptSearchTimer);
            modalTranscriptSearchTimer = setTimeout(runModalTranscriptSearch, 200);
        });

        modalTranscriptSearchStatus = document.createElement('span');
        modalTranscriptSearchStatus.id = 'videoModalTranscriptSearchStatus';
        modalTranscriptSearchStatus.className = 'video-modal-transcript-search-status';
        modalTranscriptSearchStatus.setAttribute('role', 'status');
        modalTranscriptSearchStatus.setAttribute('aria-live', 'polite');

        const modalMatchCaseLabel = document.createElement('label');
        modalMatchCaseLabel.className = 'video-modal-transcript-match-case';
        modalMatchCaseLabel.htmlFor = 'modalSearchMatchCase';
        const modalMatchCaseInput = document.createElement('input');
        modalMatchCaseInput.type = 'checkbox';
        modalMatchCaseInput.id = 'modalSearchMatchCase';
        modalMatchCaseInput.checked = transcriptMatchCase;
        modalMatchCaseInput.addEventListener('change', () => {
            setTranscriptMatchCase(modalMatchCaseInput.checked);
            runModalTranscriptSearch();
        });
        modalMatchCaseLabel.appendChild(modalMatchCaseInput);
        modalMatchCaseLabel.appendChild(document.createTextNode(' Match case'));

        searchWrap.appendChild(modalTranscriptSearchInput);
        searchWrap.appendChild(modalMatchCaseLabel);
        searchWrap.appendChild(modalTranscriptSearchStatus);

        transcriptToolbar.appendChild(searchWrap);
        transcriptToolbar.appendChild(modalTranscriptViewBtn);
        transcriptToolbar.appendChild(modalTranscriptSyncBtn);

        modalTranscriptBody = document.createElement('div');
        modalTranscriptBody.className = 'video-modal-transcript-body';
        modalTranscriptBody.addEventListener('scroll', () => {
            if (modalTranscriptScrollLock) return;
            modalTranscriptUserScrolled = true;
        }, { passive: true });
        modalTranscriptBody.addEventListener('wheel', () => {
            modalTranscriptUserScrolled = true;
        }, { passive: true });
        modalTranscriptBody.addEventListener('touchmove', () => {
            modalTranscriptUserScrolled = true;
        }, { passive: true });
        modalTranscriptBody.addEventListener('keydown', (e) => {
            if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(e.key)) {
                modalTranscriptUserScrolled = true;
            }
        });

        transcriptSection.appendChild(transcriptToolbar);
        transcriptSection.appendChild(modalTranscriptBody);
        transcriptContent.appendChild(transcriptSection);

        modalWorkspace.appendChild(videoPanel);
        modalWorkspace.appendChild(transcriptPanel);

        dialog.appendChild(header);
        dialog.appendChild(modalWorkspace);
        videoModalOverlay.appendChild(dialog);

        const clampPanels = () => {
            syncModalPanelLayout();
        };
        window.addEventListener('resize', clampPanels);
        window.matchMedia('(max-width: 768px)').addEventListener('change', clampPanels);
        [videoPanel, transcriptPanel].forEach((panel) => {
            panel.addEventListener('mouseup', clampPanels);
        });

        videoModalOverlay.addEventListener('click', (e) => {
            if (e.target === videoModalOverlay) closeVideoModal();
        });
        videoModalOverlay.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                if (isChaptersSheetOpen()) {
                    closeChaptersSheet();
                    return;
                }
                closeVideoModal();
                return;
            }
            if (e.key !== 'Tab' || !videoModalDialog) return;
            const focusable = getFocusableElements(videoModalDialog);
            if (!focusable.length) {
                e.preventDefault();
                videoModalDialog.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        });

        document.body.appendChild(videoModalOverlay);
    }

    function clearModalTranscriptSearch() {
        if (modalTranscriptSearchInput) modalTranscriptSearchInput.value = '';
        if (modalTranscriptSearchStatus) modalTranscriptSearchStatus.textContent = '';
    }

    function populateModalTranscript(store, videoPath, query = '') {
        modalTranscriptStore = store;
        modalTranscriptVideoPath = videoPath;
        modalTranscriptLiveKey = '';
        setModalTranscriptHandleLabel(store);
        const transcriptDomToken = ++modalTranscriptScrollLock;
        modalTranscriptBody.innerHTML = '';
        setTimeout(() => {
            if (modalTranscriptScrollLock === transcriptDomToken) modalTranscriptScrollLock = 0;
        }, 80);
        modalTranscriptBody.removeAttribute('role');

        if (!store || store.status !== 'ready' || !store.cues.length) {
            setModalTranscriptSyncEnabled(false);
            setModalTranscriptViewEnabled(false);
            if (modalTranscriptSearchInput) modalTranscriptSearchInput.disabled = true;
            const loading = document.createElement('p');
            loading.className = 'transcript-loading';
            loading.textContent = store?.status === 'error'
                ? 'Transcript unavailable.'
                : 'Loading transcript…';
            modalTranscriptBody.appendChild(loading);
            return;
        }

        if (modalTranscriptSearchInput) modalTranscriptSearchInput.disabled = false;
        setModalTranscriptViewEnabled(true);

        const trimmedQuery = query.trim();
        const matchCase = transcriptMatchCase;
        const currentLang = modalTranscriptLang || 'en';
        let matchingHits;
        if (!trimmedQuery) {
            matchingHits = store.cues.map((cue, index) => ({ cue, index, lang: null, cues: store.cues }));
        } else if (readyCaptionTracks(videoPath).length) {
            matchingHits = transcriptSearchHits(videoPath, trimmedQuery, matchCase);
        } else {
            matchingHits = [];
            store.cues.forEach((cue, index) => {
                if (textIncludesQuery(cue.text, trimmedQuery, matchCase)) {
                    matchingHits.push({ cue, index, lang: null, cues: store.cues });
                }
            });
        }
        const langsInHits = new Set(matchingHits.map((hit) => hit.lang).filter(Boolean));
        const showLang = langsInHits.size > 1;

        if (trimmedQuery && !matchingHits.length) {
            setModalTranscriptSyncEnabled(false);
            const empty = document.createElement('p');
            empty.className = 'transcript-loading';
            empty.textContent = `No results for "${trimmedQuery}"`;
            modalTranscriptBody.appendChild(empty);
            if (modalTranscriptSearchStatus) {
                modalTranscriptSearchStatus.textContent = 'No matches';
            }
            return;
        }

        if (modalTranscriptPlainView) {
            appendReadableTranscript(store.cues, trimmedQuery || '');
            if (trimmedQuery) {
                const extras = new Map();
                for (const hit of matchingHits) {
                    if (!hit.lang || hit.lang === currentLang) continue;
                    if (!extras.has(hit.lang)) extras.set(hit.lang, []);
                    extras.get(hit.lang).push(hit.cue);
                }
                for (const [lang, cues] of extras) {
                    const heading = document.createElement('p');
                    heading.className = 'transcript-plain-lang';
                    heading.textContent = languageLabel(lang);
                    modalTranscriptBody.appendChild(heading);
                    appendReadableTranscript(cues, trimmedQuery);
                }
            }
            setModalTranscriptSyncEnabled(false);

            if (modalTranscriptSearchStatus) {
                modalTranscriptSearchStatus.textContent = trimmedQuery
                    ? `${matchingHits.length} match${matchingHits.length === 1 ? '' : 'es'}`
                    : '';
            }

            if (trimmedQuery) {
                const firstMark = modalTranscriptBody.querySelector('mark');
                if (firstMark) scrollElementIntoContainer(modalTranscriptBody, firstMark);
            }
            return;
        }

        modalTranscriptBody.setAttribute('role', 'region');
        modalTranscriptBody.setAttribute('aria-label', 'Transcript cues');
        const frag = document.createDocumentFragment();
        for (const hit of matchingHits) {
            const cueLang = hit.lang || modalTranscriptLang;
            frag.appendChild(makeCueLine(
                hit.cue,
                videoPath,
                trimmedQuery || null,
                modalVideoEl,
                showLang ? hit.lang : null,
                subtitleFileSrc(videoPath, cueLang, store)
            ));
        }
        modalTranscriptBody.appendChild(frag);
        setModalTranscriptSyncEnabled(!trimmedQuery);

        if (modalTranscriptSearchStatus) {
            modalTranscriptSearchStatus.textContent = trimmedQuery
                ? `${matchingHits.length} match${matchingHits.length === 1 ? '' : 'es'}`
                : '';
        }

        if (trimmedQuery && matchingHits.length) {
            const firstLine = modalTranscriptBody.querySelector('.cue-line');
            if (firstLine) scrollElementIntoContainer(modalTranscriptBody, firstLine);
            return;
        }

        modalTranscriptUserScrolled = false;
        requestAnimationFrame(() => followModalTranscriptCaption({ forceScroll: true }));
    }

    function runModalTranscriptSearch() {
        if (!modalTranscriptStore || !modalTranscriptVideoPath) return;
        populateModalTranscript(
            modalTranscriptStore,
            modalTranscriptVideoPath,
            modalTranscriptSearchInput?.value ?? ''
        );
    }

    function exitAnyFullscreen(videoEl) {
        const player = videoEl && videoEl._plyrPlayer;
        if (player?.fullscreen?.active && typeof player.fullscreen.exit === 'function') {
            try { player.fullscreen.exit(); } catch {
                // Ignore fullscreen exit errors.
            }
        }
        if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => { });
        }
        if (videoEl?.webkitDisplayingFullscreen && typeof videoEl.webkitExitFullscreen === 'function') {
            try { videoEl.webkitExitFullscreen(); } catch {
                // Ignore native iOS fullscreen exit errors.
            }
        }
    }

    function openVideoModal(video, startTime, endTime) {
        if (!hasSubtitles(video)) return;
        ensureVideoModal();
        const openedCaptionLang = captionLangPreference;

        const sessionId = beginModalSession();
        modalPreviousFocus = document.activeElement;
        modalSourceVideoPath = video.path;
        modalVideoId = generateVideoId(video);
        modalCopyBtn.setAttribute('aria-label', `Copy link to ${video.title}`);
        resetCopyRangeState();
        clearClipPlayback();

        const cardVideo = videoElementMap[video.path];
        const cardAudio = audioElementMap[video.path];
        const wasPlaying = (cardVideo && !cardVideo.paused) || (cardAudio && !cardAudio.paused);
        const time = typeof startTime === 'number' ? startTime : readClock(video.path);
        rememberClock(video.path, time);
        clockSyncLock[video.path] = true;
        const hasClipEnd = typeof endTime === 'number' && Number.isFinite(endTime) && endTime > time;
        const shouldAutoplay = wasPlaying || (hasClipEnd && hasTransientUserActivation());

        if (cardVideo) cardVideo.pause();
        if (cardAudio) cardAudio.pause();

        const sourceSrc = resolveAssetUrl(video.path);
        detachCaptionTracks(modalVideoEl);
        setVideoSource(modalVideoEl, sourceSrc);

        const seekModalVideo = () => {
            if (sessionId !== modalSessionId) return;
            if (modalSourceVideoPath !== video.path) return;
            try { modalVideoEl.currentTime = time; } catch {
                // Ignore seek errors if the new source is not ready yet.
            }
        };

        let playbackStarted = false;
        const seekAndMaybePlay = () => {
            if (sessionId !== modalSessionId || playbackStarted) return;
            playbackStarted = true;
            if (modalLoadedMetadataHandler) {
                modalVideoEl.removeEventListener('loadedmetadata', modalLoadedMetadataHandler);
                modalLoadedMetadataHandler = null;
            }
            seekModalVideo();
            if (hasClipEnd) setupClipPlayback(endTime, time);
            if (shouldAutoplay) playMedia(modalVideoEl);
            requestAnimationFrame(() => { clockSyncLock[video.path] = false; });
        };
        // Prefer this source's loadedmetadata. readyState can still belong to the
        // previous clip immediately after load(), which used to end the new clip.
        modalLoadedMetadataHandler = seekAndMaybePlay;
        modalVideoEl.addEventListener('loadedmetadata', seekAndMaybePlay, { once: true });
        const currentSrc = modalVideoEl.currentSrc || modalVideoEl.src;
        if (modalVideoEl.readyState >= 1 && currentSrc && sourceSrc && currentSrc === sourceSrc) {
            seekAndMaybePlay();
        }

        if (time > 0) {
            modalPlaySeekHandler = seekModalVideo;
            modalVideoEl.addEventListener('play', seekModalVideo, { once: true });
        }

        modalTitleEl.textContent = video.title;
        const modalSpeakerName = speakerDisplayName(video);
        modalSpeakerEl.textContent = modalSpeakerName;
        modalSpeakerEl.hidden = !modalSpeakerName;
        modalVideoEl.setAttribute('aria-label', video.title);
        updateModalSourceLink();
        clearModalTranscriptSearch();
        resetModalTranscriptFollow();
        modalTranscriptStore = null;
        modalTranscriptVideoPath = null;
        modalTranscriptPlainView = false;
        updateModalTranscriptViewBtn();
        setModalTranscriptSyncEnabled(false);
        setModalTranscriptViewEnabled(false);
        if (modalTranscriptSearchInput) modalTranscriptSearchInput.disabled = true;
        modalTranscriptBody.innerHTML = '<p class="transcript-loading">Loading transcript…</p>';
        setModalTranscriptHandleLabel(null);
        updateModalChaptersToggle(video);
        updateModalLinksToggle(video);
        updateModalPdfButton(video);

        Promise.all([loadTranscript(video), loadAllCaptionTracks(video)]).then(([store, captionStore]) => {
            if (modalSourceVideoPath !== video.path) return;
            if (openedCaptionLang) captionLangPreference = openedCaptionLang;
            attachCaptionTracksForVideo(modalVideoEl, video, captionStore);
            const lang = (openedCaptionLang && captionStore?.[openedCaptionLang]?.status === 'ready')
                ? openedCaptionLang
                : (normalizeLangCode(modalVideoEl.dataset.preferredCaptionLang)
                    || preferredCaptionLanguage(subtitleTracks(video))
                    || primarySubtitleLang(video));
            const track = lang ? captionStore?.[lang] : null;
            const displayStore = (track && track.status === 'ready' && track.cues.length) ? track : store;
            modalTranscriptLang = (displayStore === track) ? lang : (primarySubtitleLang(video) || null);
            populateModalTranscript(displayStore, video.path, modalTranscriptSearchInput?.value ?? '');
            updateVideoUrlForModal(modalVideoId, time, hasClipEnd ? endTime : null);
        });

        videoModalOverlay.hidden = false;
        document.body.style.overflow = 'hidden';
        syncModalPanelLayout();
        // Push when this talk was not already the modal URL (Watch video, another talk).
        // Replace when the address bar already opened this modal (shared link, Back/Forward).
        updateVideoUrlForModal(modalVideoId, time, hasClipEnd ? endTime : null, {
            push: modalHashVideoId() !== modalVideoId
        });
        setBackgroundAriaHidden(true);
        focusModalPlayControl();
    }

    function closeVideoModal(options = {}) {
        if (!videoModalOverlay || videoModalOverlay.hidden) return;

        beginModalSession();
        const cardPath = modalSourceVideoPath;
        const closedVideoId = modalVideoId;
        let time = 0;
        try {
            time = modalVideoEl ? modalVideoEl.currentTime : 0;
        } catch {
            time = 0;
        }

        try {
            exitAnyFullscreen(modalVideoEl);
            if (modalVideoEl) modalVideoEl.pause();
            clearClipPlayback();
            resetCopyRangeState();
            rememberClock(cardPath, time);
            const cardVideo = videoElementMap[cardPath];
            const cardAudio = audioElementMap[cardPath];
            if (cardVideo) seekWhenReady(cardVideo, time);
            if (cardAudio) seekWhenReady(cardAudio, time);
        } finally {
            videoModalOverlay.hidden = true;
            setBackgroundAriaHidden(false);
            document.body.style.overflow = '';
            modalSourceVideoPath = null;
            hashSourceUrl = null;
            updateModalSourceLink();
            modalTranscriptStore = null;
            modalTranscriptVideoPath = null;
            modalTranscriptPlainView = false;
            resetModalTranscriptFollow();
            updateModalTranscriptViewBtn();
            clearModalTranscriptSearch();
            updateModalChaptersToggle(null);
            updateModalLinksToggle(null);
            updateModalPdfButton(null);
            if (isChaptersSheetOpen()) closeChaptersSheet({ restoreFocus: false });
            // Esc / ×: land on the talk card URL so Back restores full screen.
            // Skip when Back/Forward already changed the location.
            if (!options.fromHistory) {
                pushLandCardUrl(closedVideoId);
                highlightVideoCard(closedVideoId);
            }
        }

        if (modalPreviousFocus && typeof modalPreviousFocus.focus === 'function' && !isCoarsePointer()) {
            modalPreviousFocus.focus();
        }
    }

    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (isChaptersSheetOpen()) {
            e.preventDefault();
            closeChaptersSheet();
            return;
        }
        if (videoModalOverlay && !videoModalOverlay.hidden) {
            closeVideoModal();
        }
    });

    // ─────────────────────────────────────────────────────────────────────
    //  Generate unique ID for a video
    // ─────────────────────────────────────────────────────────────────────
    function generateVideoId(video) {
        const slug = String(video?.slug ?? "").trim();
        if (!slug) {
            throw new Error(`video is missing slug: ${video?.title || "(no title)"}`);
        }
        return slug;
    }

    /** Relative path to the static SEO transcript page (mirrors generate-transcript-pages.js). */
    function transcriptPagePath(video) {
        const primarySrc = primarySubtitleSrc(video);
        if (!primarySrc) return null;
        const id = generateVideoId(video);
        if (!id) return null;
        const sub = String(primarySrc).replace(/\\/g, '/');
        if (transcriptsDir) {
            // Section = folder holding the subtitle (talks/, interviews/, …).
            const section = sub.split(/[?#]/)[0].split('/').slice(-2, -1)[0];
            return section
                ? `${transcriptsDir}/${decodeURIComponent(section)}/${id}.html`
                : `${transcriptsDir}/${id}.html`;
        }
        if (sub.includes('/subtitles/')) {
            const root = sub.split('/subtitles/')[0];
            return `${root}/transcripts/${id}.html`;
        }
        return `transcripts/${id}.html`;
    }

    function findVideoById(videoId) {
        return videos.find(v => generateVideoId(v) === videoId) ?? null;
    }

    function getCurrentHashTimeRange() {
        const hash = window.location.hash;
        if (!hash) return { start: null, end: null };
        const hashPart = hash.substring(1);
        const ampIndex = hashPart.indexOf('&');
        const queryStr = ampIndex === -1 ? '' : hashPart.substring(ampIndex + 1);
        return parseHashTimeRange(queryStr);
    }

    function clearExistingShareTimestamps() {
        const { start, end } = getCurrentHashTimeRange();
        const hadStamps = start !== null || end !== null || clipEndTime !== null;
        if (!hadStamps) return false;

        clearClipPlayback();
        if (modalVideoId) {
            const cleanHash = buildVideoHash(modalVideoId, 0, null);
            const newUrl = `${window.location.pathname}${window.location.search}${cleanHash}`;
            history.replaceState(null, '', newUrl);
        }
        return true;
    }

    function clearAllTimestamps() {
        resetCopyRangeState();
        clearClipPlayback();
        if (modalVideoId) {
            const cleanHash = buildVideoHash(modalVideoId, 0, null);
            const newUrl = `${window.location.pathname}${window.location.search}${cleanHash}`;
            history.replaceState(null, '', newUrl);
        }
    }

    function buildVideoHash(videoId, time, endTime) {
        const t = quantizeClipSeconds(typeof time === 'number' ? time : 0);
        const safeT = Number.isFinite(t) ? t : 0;
        const e = quantizeClipSeconds(endTime);
        const hasEnd = Number.isFinite(e);
        let hash = `#${videoId}`;
        if (safeT > 0 || hasEnd) {
            hash += `&t=${formatClipSeconds(safeT)}`;
        }
        if (hasEnd && e > safeT) {
            hash += `&e=${formatClipSeconds(e)}`;
        }
        const lang = captionLangPreference || readCaptionLangFromLocation();
        if (lang && lang !== 'en') {
            hash += `&lang=${encodeURIComponent(lang)}`;
        }
        if (hashSourceUrl) {
            hash += `&from=${encodeURIComponent(hashSourceUrl)}`;
        }
        return hash;
    }

    /** Video id in the hash when that hash means the full-screen modal (not land=card). */
    function modalHashVideoId() {
        const hash = window.location.hash;
        if (!hash || hash.length < 2) return null;
        const hashPart = hash.substring(1);
        const ampIndex = hashPart.indexOf('&');
        const videoId = ampIndex === -1 ? hashPart : hashPart.substring(0, ampIndex);
        if (!videoId) return null;
        const queryStr = ampIndex === -1 ? '' : hashPart.substring(ampIndex + 1);
        if (parseHashQuery(queryStr).land === 'card') return null;
        return videoId;
    }

    function updateVideoUrlForModal(videoId, time, endTime, options = {}) {
        const hash = buildVideoHash(videoId, time, endTime);
        const newUrl = `${window.location.pathname}${window.location.search}${hash}`;
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (currentUrl === newUrl) return;
        if (options.push) history.pushState(null, '', newUrl);
        else history.replaceState(null, '', newUrl);
    }

    function clearVideoUrlHash(options = {}) {
        if (!window.location.hash) return;
        const newUrl = `${window.location.pathname}${window.location.search}`;
        if (options.push) history.pushState(null, '', newUrl);
        else history.replaceState(null, '', newUrl);
    }

    /** Same shape as catalog links: #id&land=card (+ lang when not English). */
    function buildLandCardHash(videoId) {
        if (!videoId) return '';
        let hash = `#${videoId}&land=card`;
        const lang = captionLangPreference || readCaptionLangFromLocation();
        if (lang && lang !== 'en') {
            hash += `&lang=${encodeURIComponent(lang)}`;
        }
        return hash;
    }

    function pushLandCardUrl(videoId) {
        const hash = buildLandCardHash(videoId);
        if (!hash) {
            clearVideoUrlHash({ push: true });
            return;
        }
        const newUrl = `${window.location.pathname}${window.location.search}${hash}`;
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (currentUrl === newUrl) return;
        history.pushState(null, '', newUrl);
    }

    function highlightVideoCard(videoId) {
        if (!videoId) return;
        const videoCard = document.getElementById(videoId);
        if (!videoCard) return;
        document.querySelectorAll('.video-card.highlighted').forEach((card) => {
            card.classList.remove('highlighted');
        });
        videoCard.classList.add('highlighted');
        videoCard.scrollIntoView({ behavior: motionSafeBehavior(), block: 'center' });
    }

    function parseHashQuery(queryStr) {
        const result = { start: null, end: null, from: null, lang: null, land: null };
        if (!queryStr) return result;

        for (const param of queryStr.split('&')) {
            const eq = param.indexOf('=');
            const key = eq === -1 ? param : param.substring(0, eq);
            const raw = eq === -1 ? '' : param.substring(eq + 1);
            if (key === 't' || key === 'e') {
                let rawValue = raw;
                try { rawValue = decodeURIComponent(raw); } catch {
                    rawValue = raw;
                }
                const timestamp = quantizeClipSeconds(parseClipTime(rawValue));
                if (!Number.isFinite(timestamp)) continue;
                if (key === 't') result.start = timestamp;
                else result.end = timestamp;
            } else if (key === 'from') {
                try {
                    result.from = decodeURIComponent(raw);
                } catch {
                    result.from = raw;
                }
            } else if (key === 'lang') {
                try {
                    result.lang = normalizeLangCode(decodeURIComponent(raw));
                } catch {
                    result.lang = normalizeLangCode(raw);
                }
            } else if (key === 'land' && raw === 'card') {
                result.land = 'card';
            }
        }

        if (result.start !== null && result.end !== null && result.end < result.start) {
            const swap = result.start;
            result.start = result.end;
            result.end = swap;
        }

        return result;
    }

    function parseHashTimeRange(queryStr) {
        const { start, end } = parseHashQuery(queryStr);
        return { start, end };
    }

    function sanitizeSourceUrl(raw) {
        if (!raw || typeof raw !== 'string') return null;
        try {
            const url = new URL(raw);
            if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
            if (url.origin === window.location.origin) return null;
            return url.href;
        } catch {
            return null;
        }
    }

    function resolveSourceUrl(fromParam) {
        return sanitizeSourceUrl(fromParam) || sanitizeSourceUrl(document.referrer);
    }

    function formatSourceLabel(href) {
        try {
            const url = new URL(href);
            const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '');
            return `${url.host}${path}`;
        } catch {
            return href;
        }
    }

    function updateModalSourceLink() {
        if (!modalSourceLink) return;
        modalSourceLink.replaceChildren();
        if (!hashSourceUrl) {
            modalSourceLink.hidden = true;
            return;
        }

        modalSourceLink.appendChild(document.createTextNode('From: '));
        const a = document.createElement('a');
        a.href = hashSourceUrl;
        a.textContent = formatSourceLabel(hashSourceUrl);
        a.rel = 'noopener';
        modalSourceLink.appendChild(a);
        modalSourceLink.hidden = false;
    }

    function normalizeTargetGroups(raw) {
        if (!Array.isArray(raw)) return [];
        const seen = new Set();
        const groups = [];
        raw.forEach((item) => {
            if (!item || typeof item.id !== 'string' || typeof item.label !== 'string') return;
            const id = item.id.trim();
            const label = item.label.trim();
            if (!id || !label || seen.has(id)) return;
            seen.add(id);
            groups.push({ id, label });
        });
        return groups;
    }

    function videoAudienceIds(video) {
        if (!video || !Array.isArray(video.targetGroups)) return [];
        return video.targetGroups.filter((id) => typeof id === 'string' && id.trim());
    }

    function videoMatchesAudience(video) {
        if (!activeAudience) return true;
        return videoAudienceIds(video).includes(activeAudience);
    }

    function audienceLabel(id) {
        const group = audienceCatalog.find((entry) => entry.id === id);
        return group ? group.label : id;
    }

    function labelsForVideo(video) {
        if (!audienceCatalog.length) return [];
        const ids = videoAudienceIds(video);
        const labels = [];
        audienceCatalog.forEach((group) => {
            if (ids.includes(group.id)) labels.push(group.label);
        });
        ids.forEach((id) => {
            if (!audienceCatalog.some((group) => group.id === id)) labels.push(id);
        });
        return labels;
    }

    function readAudienceFromUrl() {
        const id = new URLSearchParams(window.location.search).get('audience');
        if (id && audienceCatalog.some((group) => group.id === id)) return id;
        return '';
    }

    function writeAudienceToUrl(id) {
        const url = new URL(window.location.href);
        if (id) url.searchParams.set('audience', id);
        else url.searchParams.delete('audience');
        const next = `${url.pathname}${url.search}${url.hash}`;
        const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (next !== current) history.replaceState(null, '', next);
    }

    function updateTopClipsMoreHint() {
        const row = document.getElementById('topClipsRow');
        const scroller = document.getElementById('topClipsScroller');
        const moreBtn = document.getElementById('topClipsMore');
        if (!row || !scroller || !moreBtn) return;

        const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
        const hasMore = maxScroll > 4 && row.scrollLeft < maxScroll - 4;
        scroller.classList.toggle('has-more-right', hasMore);
        moreBtn.hidden = !hasMore;
    }

    function scheduleTopClipsMoreHint() {
        requestAnimationFrame(() => {
            requestAnimationFrame(updateTopClipsMoreHint);
        });
    }

    function bindTopClipsMoreHint() {
        const row = document.getElementById('topClipsRow');
        const scroller = document.getElementById('topClipsScroller');
        const moreBtn = document.getElementById('topClipsMore');
        if (!row || row.dataset.moreHintBound === '1') return;
        row.dataset.moreHintBound = '1';

        row.addEventListener('scroll', updateTopClipsMoreHint, { passive: true });
        window.addEventListener('resize', scheduleTopClipsMoreHint);
        window.addEventListener('orientationchange', scheduleTopClipsMoreHint);
        if (typeof ResizeObserver === 'function') {
            const observer = new ResizeObserver(scheduleTopClipsMoreHint);
            observer.observe(row);
            if (scroller) observer.observe(scroller);
        }

        if (moreBtn) {
            moreBtn.addEventListener('click', (event) => {
                event.preventDefault();
                const card = row.querySelector('li:not([hidden])');
                const cardWidth = card ? card.getBoundingClientRect().width : 0;
                const step = Math.max(cardWidth + 14, Math.round(row.clientWidth * 0.75), 160);
                const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
                const nextLeft = Math.min(row.scrollLeft + step, maxScroll);
                if (typeof row.scrollTo === 'function') {
                    row.scrollTo({ left: nextLeft, behavior: motionSafeBehavior() });
                } else {
                    row.scrollLeft = nextLeft;
                }
                scheduleTopClipsMoreHint();
            });
        }
    }

    function placeAudienceBanner(banner) {
        const container = document.getElementById('videoContainer');
        if (!banner || !container) return;
        const sections = Array.from(container.querySelectorAll('.day-section'));
        const firstVisible = sections.find((section) => !section.classList.contains('audience-empty'))
            || sections[0];
        if (!firstVisible) {
            container.prepend(banner);
            return;
        }
        const title = firstVisible.querySelector(':scope > h2');
        if (title) title.after(banner);
        else firstVisible.prepend(banner);
    }

    function applyAudienceFilter() {
        let shown = 0;
        document.querySelectorAll('#videoContainer .day-section').forEach((section) => {
            let visible = 0;
            section.querySelectorAll('.video-card').forEach((card) => {
                const video = videos.find((entry) => generateVideoId(entry) === card.id);
                const match = !!(video && videoMatchesAudience(video));
                card.classList.toggle('audience-hidden', !match);
                if (!match) {
                    card.querySelectorAll('video, audio').forEach((el) => el.pause());
                } else {
                    visible += 1;
                    shown += 1;
                }
            });
            section.classList.toggle('audience-empty', visible === 0);
        });

        let visibleClipRank = 0;
        document.querySelectorAll('#topClipsRow > li').forEach((item) => {
            const video = videos.find((entry) => entry.path === item.dataset.videoPath);
            item.hidden = !(video && videoMatchesAudience(video));
            if (item.hidden) return;
            visibleClipRank += 1;
            const rankEl = item.querySelector('.top-clip-rank');
            if (rankEl) rankEl.textContent = String(visibleClipRank);
            const clipBtn = item.querySelector('.top-clip-card');
            if (clipBtn) {
                const label = clipBtn.getAttribute('aria-label') || '';
                clipBtn.setAttribute('aria-label', label.replace(/Play clip \d+:/, `Play clip ${visibleClipRank}:`));
            }
        });
        const clipSection = document.getElementById('topClipsSection');
        const clipRow = document.getElementById('topClipsRow');
        if (clipSection && clipRow && topClips.length) {
            clipSection.hidden = !clipRow.querySelector('li:not([hidden])');
        }
        requestAnimationFrame(scheduleTopClipsMoreHint);

        const status = document.getElementById('audienceFilterStatus');
        if (status) {
            if (!activeAudience) {
                status.textContent = `Showing all ${videos.length} videos`;
            } else {
                const label = audienceLabel(activeAudience);
                status.textContent = shown === 1
                    ? `Showing 1 video for ${label}`
                    : `Showing ${shown} videos for ${label}`;
            }
        }

        const banner = document.getElementById('audienceActiveBanner');
        const bannerText = document.getElementById('audienceActiveBannerText');
        if (banner && bannerText) {
            if (!activeAudience) {
                banner.hidden = true;
                bannerText.replaceChildren();
            } else {
                const label = audienceLabel(activeAudience);
                const countText = shown === 1 ? '1 video' : `${shown} videos`;
                const strong = document.createElement('strong');
                strong.textContent = label;
                bannerText.replaceChildren(
                    document.createTextNode('Target group active: '),
                    strong,
                    document.createTextNode(` — showing ${countText}`)
                );
                placeAudienceBanner(banner);
                banner.hidden = false;
            }
        }

        document.querySelectorAll('#audienceFilterOptions button').forEach((btn) => {
            btn.setAttribute('aria-pressed', String((btn.dataset.audience || '') === activeAudience));
        });
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Build a video card
    // ─────────────────────────────────────────────────────────────────────
    const CHAPTERS_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>';
    const CHAPTERS_CHEVRON_SVG = '<svg class="chapters-toggle-chevron" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    const LINKS_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l1.92-1.92a5 5 0 0 0-7.07-7.07l-1.41 1.41"/><path d="M14 11a5 5 0 0 0-7.54-.54L4.54 12.39a5 5 0 0 0 7.07 7.07l1.41-1.41"/></svg>';
    const LINKS_CHEVRON_SVG = '<svg class="links-toggle-chevron" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    const LINK_EXTERNAL_ICON_SVG = '<svg class="video-link-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
    const OPEN_PDF_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';

    function chaptersForVideo(video) {
        return Array.isArray(video?.chapters) ? video.chapters : [];
    }

    function normalizeLinks(raw) {
        if (!Array.isArray(raw)) return [];
        const links = [];
        const seen = new Set();
        for (const item of raw) {
            let url = '';
            let label = '';
            if (typeof item === 'string') {
                url = item.trim();
            } else if (Array.isArray(item) && item.length >= 2) {
                label = String(item[0] || '').trim();
                url = String(item[1] || '').trim();
            } else if (item && typeof item === 'object') {
                url = String(item.url || item.href || '').trim();
                label = String(item.label || item.title || '').trim();
            }
            if (!url || seen.has(url)) continue;
            seen.add(url);
            if (!label) label = url;
            links.push({ url, label });
        }
        return links;
    }

    function linksForVideo(video) {
        return normalizeLinks(video?.links);
    }

    function currentTimeForVideo(video) {
        if (!video?.path) return 0;
        const modalOpen = !!(
            videoModalOverlay
            && !videoModalOverlay.hidden
            && modalSourceVideoPath === video.path
            && modalVideoEl
        );
        if (modalOpen) return modalVideoEl.currentTime || 0;
        const videoEl = videoElementMap[video.path];
        const audioEl = audioElementMap[video.path];
        if (videoEl && !videoEl.paused) return videoEl.currentTime || 0;
        if (audioEl && !audioEl.paused) return audioEl.currentTime || 0;
        if (videoEl) return videoEl.currentTime || 0;
        if (audioEl) return audioEl.currentTime || 0;
        return readClock(video.path) || 0;
    }

    function setActiveChapterButtons(root, time, { scroll = false } = {}) {
        if (!root) return;
        const buttons = root.querySelectorAll('.video-chapter');
        if (!buttons.length) return;
        let active = null;
        for (const btn of buttons) {
            const start = Number.parseFloat(btn.dataset.chapterStart);
            if (Number.isFinite(start) && start <= time) active = btn;
        }
        buttons.forEach((btn) => {
            const isActive = btn === active;
            btn.classList.toggle('is-active', isActive);
            if (isActive) btn.setAttribute('aria-current', 'true');
            else btn.removeAttribute('aria-current');
        });
        if (scroll && active) {
            active.scrollIntoView({ block: 'nearest', behavior: motionSafeBehavior() });
        }
    }

    function syncChaptersSheetActive({ scroll = false } = {}) {
        if (!isChaptersSheetOpen() || !chaptersSheetVideo || !chaptersSheetList) return;
        setActiveChapterButtons(
            chaptersSheetList,
            currentTimeForVideo(chaptersSheetVideo),
            { scroll }
        );
    }

    function syncModalChaptersActive() {
        syncChaptersSheetActive();
    }

    function setSheetToggleExpanded(expanded, mode) {
        document.querySelectorAll(
            '.chapters-toggle-btn[aria-expanded="true"], .links-toggle-btn[aria-expanded="true"]'
        ).forEach((btn) => {
            btn.setAttribute('aria-expanded', 'false');
        });
        if (!expanded || !chaptersSheetPreviousFocus || !mode) return;
        const cls = mode === 'links' ? 'links-toggle-btn' : 'chapters-toggle-btn';
        if (chaptersSheetPreviousFocus.classList?.contains(cls)) {
            chaptersSheetPreviousFocus.setAttribute('aria-expanded', 'true');
        }
    }

    function setChaptersToggleExpanded(expanded) {
        setSheetToggleExpanded(expanded, expanded ? (sheetMode || 'chapters') : null);
    }

    function labelChaptersToggle(btn, video) {
        const count = chaptersForVideo(video).length;
        btn.replaceChildren();
        btn.insertAdjacentHTML('beforeend', CHAPTERS_ICON_SVG);
        const label = document.createElement('span');
        label.className = 'chapters-toggle-label';
        label.appendChild(document.createTextNode('Chapters'));
        const countEl = document.createElement('span');
        countEl.className = 'chapters-toggle-label-count';
        countEl.textContent = ` (${count})`;
        label.appendChild(countEl);
        btn.appendChild(label);
        btn.insertAdjacentHTML('beforeend', CHAPTERS_CHEVRON_SVG);
        btn.setAttribute('aria-label', `Show ${count} chapters for ${video.title}`);
        btn.title = `Chapters (${count})`;
    }

    function labelLinksToggle(btn, video) {
        const count = linksForVideo(video).length;
        btn.replaceChildren();
        btn.insertAdjacentHTML('beforeend', LINKS_ICON_SVG);
        const label = document.createElement('span');
        label.className = 'links-toggle-label';
        label.appendChild(document.createTextNode('Links'));
        const countEl = document.createElement('span');
        countEl.className = 'links-toggle-label-count';
        countEl.textContent = ` (${count})`;
        label.appendChild(countEl);
        btn.appendChild(label);
        btn.insertAdjacentHTML('beforeend', LINKS_CHEVRON_SVG);
        btn.setAttribute('aria-label', `Show ${count} links for ${video.title}`);
        btn.title = `Links (${count})`;
    }

    function createChaptersToggleButton(video) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chapters-toggle-btn';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-haspopup', 'dialog');
        labelChaptersToggle(btn, video);
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isChaptersSheetOpenFor(video)) closeChaptersSheet();
            else openChaptersSheet(video, btn);
        });
        return btn;
    }

    function createLinksToggleButton(video) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'links-toggle-btn';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-haspopup', 'dialog');
        labelLinksToggle(btn, video);
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isLinksSheetOpenFor(video)) closeChaptersSheet();
            else openLinksSheet(video, btn);
        });
        return btn;
    }

    function mountModalHeaderAction(el, beforeEl) {
        if (!el || !beforeEl?.parentElement) return;
        beforeEl.parentElement.insertBefore(el, beforeEl);
    }

    function updateModalChaptersToggle(video) {
        if (!modalChaptersToggleBtn || !modalCopyBtn) return;
        if (!chaptersForVideo(video).length) {
            modalChaptersToggleBtn.setAttribute('aria-expanded', 'false');
            modalChaptersToggleBtn.remove();
            return;
        }
        labelChaptersToggle(modalChaptersToggleBtn, video);
        const before = (modalLinksToggleBtn?.isConnected && modalLinksToggleBtn)
            || (modalPdfBtn?.isConnected && modalPdfBtn)
            || modalCopyBtn;
        mountModalHeaderAction(modalChaptersToggleBtn, before);
    }

    function updateModalLinksToggle(video) {
        if (!modalLinksToggleBtn || !modalCopyBtn) return;
        if (!linksForVideo(video).length) {
            modalLinksToggleBtn.setAttribute('aria-expanded', 'false');
            modalLinksToggleBtn.remove();
            return;
        }
        labelLinksToggle(modalLinksToggleBtn, video);
        const before = (modalPdfBtn?.isConnected && modalPdfBtn) || modalCopyBtn;
        mountModalHeaderAction(modalLinksToggleBtn, before);
    }

    function updateModalPdfButton(video) {
        if (!modalPdfBtn || !modalCopyBtn) return;
        const pdfUrl = video?.presentation ? resolveAssetUrl(video.presentation) : '';
        if (!pdfUrl) {
            modalPdfBtn.removeAttribute('href');
            modalPdfBtn.removeAttribute('aria-label');
            modalPdfBtn.replaceChildren();
            modalPdfBtn.remove();
            return;
        }
        modalPdfBtn.href = pdfUrl;
        modalPdfBtn.setAttribute('aria-label', `Open presentation PDF for ${video.title} in a new tab`);
        modalPdfBtn.title = 'Open PDF';
        modalPdfBtn.innerHTML = `${OPEN_PDF_ICON_SVG} PDF`;
        mountModalHeaderAction(modalPdfBtn, modalCopyBtn);
    }

    function isChaptersSheetOpen() {
        return !!(chaptersSheet && !chaptersSheet.hidden && chaptersSheet.classList.contains('is-open'));
    }

    function isChaptersSheetOpenFor(video) {
        return isChaptersSheetOpen() && sheetMode === 'chapters' && chaptersSheetVideo?.path === video?.path;
    }

    function isLinksSheetOpenFor(video) {
        return isChaptersSheetOpen() && sheetMode === 'links' && chaptersSheetVideo?.path === video?.path;
    }

    function ensureChaptersSheet() {
        if (chaptersSheet) return;

        chaptersSheet = document.createElement('div');
        chaptersSheet.className = 'chapters-sheet';
        chaptersSheet.hidden = true;
        chaptersSheet.setAttribute('role', 'presentation');

        const backdrop = document.createElement('button');
        backdrop.type = 'button';
        backdrop.className = 'chapters-sheet-backdrop';
        backdrop.setAttribute('aria-label', 'Close chapters');
        backdrop.addEventListener('click', () => closeChaptersSheet());

        chaptersSheetPanel = document.createElement('div');
        chaptersSheetPanel.className = 'chapters-sheet-panel';
        chaptersSheetPanel.setAttribute('role', 'dialog');
        chaptersSheetPanel.setAttribute('aria-modal', 'true');
        chaptersSheetPanel.setAttribute('aria-labelledby', 'chaptersSheetTitle');
        chaptersSheetPanel.tabIndex = -1;

        const handle = document.createElement('div');
        handle.className = 'chapters-sheet-handle';
        handle.setAttribute('aria-hidden', 'true');

        const header = document.createElement('div');
        header.className = 'chapters-sheet-header';

        const titleWrap = document.createElement('div');
        titleWrap.className = 'chapters-sheet-title-wrap';

        chaptersSheetTitle = document.createElement('h2');
        chaptersSheetTitle.className = 'chapters-sheet-title';
        chaptersSheetTitle.id = 'chaptersSheetTitle';
        chaptersSheetTitle.textContent = 'Chapters';

        chaptersSheetSubtitle = document.createElement('p');
        chaptersSheetSubtitle.className = 'chapters-sheet-subtitle';

        titleWrap.appendChild(chaptersSheetTitle);
        titleWrap.appendChild(chaptersSheetSubtitle);

        chaptersSheetCloseBtn = document.createElement('button');
        chaptersSheetCloseBtn.type = 'button';
        chaptersSheetCloseBtn.className = 'chapters-sheet-close';
        chaptersSheetCloseBtn.setAttribute('aria-label', 'Close chapters');
        chaptersSheetCloseBtn.innerHTML = '&times;';
        chaptersSheetCloseBtn.addEventListener('click', () => closeChaptersSheet());

        header.appendChild(titleWrap);
        header.appendChild(chaptersSheetCloseBtn);

        chaptersSheetList = document.createElement('ol');
        chaptersSheetList.className = 'chapters-sheet-list';

        chaptersSheetPanel.appendChild(handle);
        chaptersSheetPanel.appendChild(header);
        chaptersSheetPanel.appendChild(chaptersSheetList);

        chaptersSheet.appendChild(backdrop);
        chaptersSheet.appendChild(chaptersSheetPanel);
        document.body.appendChild(chaptersSheet);

        chaptersSheet.addEventListener('keydown', (e) => {
            if (!isChaptersSheetOpen()) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeChaptersSheet();
                return;
            }
            if (e.key !== 'Tab') return;
            const focusable = getFocusableElements(chaptersSheetPanel);
            if (!focusable.length) {
                e.preventDefault();
                chaptersSheetPanel.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        });
    }

    function fillChaptersList(listEl, video) {
        const chapters = chaptersForVideo(video);
        listEl.replaceChildren();
        chapters.forEach((chapter) => {
            const item = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'video-chapter';
            btn.dataset.chapterStart = String(chapter.start);
            btn.setAttribute(
                'aria-label',
                `Jump to ${formatTime(chapter.start)}: ${chapter.description}`
            );

            const timeEl = document.createElement('span');
            timeEl.className = 'video-chapter-time';
            timeEl.setAttribute('aria-hidden', 'true');
            timeEl.textContent = formatTime(chapter.start);

            const descEl = document.createElement('span');
            descEl.className = 'video-chapter-desc';
            descEl.textContent = chapter.description;

            btn.appendChild(timeEl);
            btn.appendChild(descEl);
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                seekVideoToChapter(video, chapter.start);
                closeChaptersSheet({ restoreFocus: false });
            });
            item.appendChild(btn);
            listEl.appendChild(item);
        });
    }

    function fillLinksList(listEl, video) {
        const links = linksForVideo(video);
        listEl.replaceChildren();
        links.forEach((link) => {
            const item = document.createElement('li');
            const a = document.createElement('a');
            a.className = 'video-link';
            a.href = link.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.setAttribute('aria-label', `${link.label} (opens in a new tab)`);
            a.title = link.url;
            a.insertAdjacentHTML('beforeend', LINK_EXTERNAL_ICON_SVG);
            const text = document.createElement('span');
            text.className = 'video-link-text';
            text.textContent = link.label;
            a.appendChild(text);
            item.appendChild(a);
            listEl.appendChild(item);
        });
    }

    function setSheetChrome(mode) {
        const label = mode === 'links' ? 'Close links' : 'Close chapters';
        const backdrop = chaptersSheet?.querySelector('.chapters-sheet-backdrop');
        if (backdrop) backdrop.setAttribute('aria-label', label);
        if (chaptersSheetCloseBtn) chaptersSheetCloseBtn.setAttribute('aria-label', label);
    }

    function openChaptersSheet(video, triggerBtn) {
        if (!chaptersForVideo(video).length) return;
        ensureChaptersSheet();
        const token = ++chaptersSheetOpenToken;
        sheetMode = 'chapters';
        chaptersSheetVideo = video;
        chaptersSheetPreviousFocus = triggerBtn || document.activeElement;
        fillChaptersList(chaptersSheetList, video);
        chaptersSheetTitle.textContent = 'Chapters';
        chaptersSheetSubtitle.textContent = video.title;
        setSheetChrome('chapters');
        chaptersSheet.hidden = false;
        // Force layout before adding is-open so the slide-in animates.
        void chaptersSheet.offsetWidth;
        chaptersSheet.classList.add('is-open');
        document.body.dataset.chaptersSheetOpen = '1';
        setSheetToggleExpanded(true, 'chapters');
        syncChaptersSheetActive({ scroll: true });
        requestAnimationFrame(() => {
            if (token !== chaptersSheetOpenToken) return;
            const active = chaptersSheetList.querySelector('.video-chapter.is-active');
            (active || chaptersSheetCloseBtn || chaptersSheetPanel).focus();
        });
    }

    function openLinksSheet(video, triggerBtn) {
        if (!linksForVideo(video).length) return;
        ensureChaptersSheet();
        const token = ++chaptersSheetOpenToken;
        sheetMode = 'links';
        chaptersSheetVideo = video;
        chaptersSheetPreviousFocus = triggerBtn || document.activeElement;
        fillLinksList(chaptersSheetList, video);
        chaptersSheetTitle.textContent = 'Links';
        chaptersSheetSubtitle.textContent = video.title;
        setSheetChrome('links');
        chaptersSheet.hidden = false;
        void chaptersSheet.offsetWidth;
        chaptersSheet.classList.add('is-open');
        document.body.dataset.chaptersSheetOpen = '1';
        setSheetToggleExpanded(true, 'links');
        requestAnimationFrame(() => {
            if (token !== chaptersSheetOpenToken) return;
            const firstLink = chaptersSheetList.querySelector('.video-link');
            (firstLink || chaptersSheetCloseBtn || chaptersSheetPanel).focus();
        });
    }

    function closeChaptersSheet({ restoreFocus = true } = {}) {
        if (!chaptersSheet || chaptersSheet.hidden) return;
        chaptersSheetOpenToken += 1;
        chaptersSheet.classList.remove('is-open');
        delete document.body.dataset.chaptersSheetOpen;
        setSheetToggleExpanded(false, null);
        const focusEl = chaptersSheetPreviousFocus;
        chaptersSheetVideo = null;
        chaptersSheetPreviousFocus = null;
        sheetMode = null;

        const finish = () => {
            chaptersSheet.hidden = true;
            if (chaptersSheetList) chaptersSheetList.replaceChildren();
            if (restoreFocus && focusEl && typeof focusEl.focus === 'function' && !isCoarsePointer()) {
                focusEl.focus();
            }
        };

        if (prefersReducedMotion()) {
            finish();
            return;
        }
        window.setTimeout(finish, 220);
    }

    function seekVideoToChapter(video, start) {
        if (!video?.path || !Number.isFinite(start) || start < 0) return;
        const videoId = generateVideoId(video);
        rememberClock(video.path, start);
        clearClipPlayback();

        const modalOpen = !!(
            videoModalOverlay
            && !videoModalOverlay.hidden
            && modalSourceVideoPath === video.path
            && modalVideoEl
        );

        if (modalOpen) {
            try { modalVideoEl.currentTime = start; } catch {
                // Ignore seek errors if metadata is not ready yet.
            }
            playMedia(modalVideoEl);
            updateVideoUrlForModal(videoId, start);
            return;
        }

        const videoEl = videoElementMap[video.path];
        const audioEl = audioElementMap[video.path];
        if (audioEl) seekWhenReady(audioEl, start);
        if (videoEl) {
            seekWhenReady(videoEl, start);
            playMedia(videoEl);
            videoEl.scrollIntoView({ behavior: motionSafeBehavior(), block: 'center' });
        } else if (audioEl) {
            playMedia(audioEl);
        }

        const hash = buildVideoHash(videoId, start);
        const newUrl = `${window.location.pathname}${window.location.search}${hash}`;
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (newUrl !== currentUrl) history.replaceState(null, '', newUrl);
    }

    function takeTalkSummary(video) {
        const root = document.getElementById('talkSummaries');
        const media = video && video.path;
        if (!root || !media) return null;
        const articles = root.querySelectorAll('.talk-summary');
        for (let i = 0; i < articles.length; i++) {
            if (articles[i].getAttribute('data-media') === media) return articles[i];
        }
        return null;
    }

    function attachTalkSummary(infoDiv, video) {
        const summary = takeTalkSummary(video);
        if (!summary) return;
        const heading = summary.querySelector('.talk-summary-title');
        if (heading) heading.hidden = true;
        infoDiv.appendChild(summary);
    }

    function settleTalkSummaries() {
        const root = document.getElementById('talkSummaries');
        if (!root) return;
        if (root.querySelector('.talk-summary')) root.classList.add('is-visible');
    }

    function createVideoCard(video) {
        const card = document.createElement('article');
        card.className = 'video-card';

        // Generate unique ID for this video
        const videoId = generateVideoId(video);
        card.id = videoId;

        // ── audio player (above video so the two control bars are not adjacent) ──
        const audioPath = audioPathFor(video);
        if (audioPath) {
            const audioLabel = document.createElement('p');
            audioLabel.className = 'media-kind-label';
            audioLabel.dataset.kind = 'audio';
            audioLabel.textContent = 'Audio';
            card.appendChild(audioLabel);

            const audioWrap = document.createElement('div');
            audioWrap.className = 'video-audio';

            const audioEl = document.createElement('audio');
            audioEl.controls = true;
            audioEl.preload = 'none';
            audioEl.controlsList = 'nodownload';
            audioEl.setAttribute('aria-label', `Audio: ${video.title}`);
            audioEl.oncontextmenu = () => false;

            const audioSource = document.createElement('source');
            audioSource.src = resolveAssetUrl(audioPath);
            audioSource.type = 'audio/mpeg';
            audioEl.appendChild(audioSource);
            audioWrap.appendChild(audioEl);
            card.appendChild(audioWrap);

            initPlyrAudio(audioEl);
            audioElementMap[video.path] = audioEl;
            attachClockTracking(audioEl, video.path);
            audioEl.addEventListener('play', () => {
                pauseAllVideos(audioEl);
                syncMediaToClock(audioEl, video.path);
                updateMediaSession(video, audioEl);
            });
            audioEl.addEventListener('pause', () => {
                rememberClock(video.path, audioEl.currentTime);
                if ('mediaSession' in navigator) {
                    try { navigator.mediaSession.playbackState = 'paused'; } catch {
                        // Ignore unsupported Media Session state updates.
                    }
                }
            });
            audioEl.addEventListener('timeupdate', () => {
                if (audioEl.paused || !('mediaSession' in navigator)) return;
                try {
                    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
                        navigator.mediaSession.setPositionState({
                            duration: audioEl.duration,
                            playbackRate: audioEl.playbackRate || 1,
                            position: Math.min(audioEl.currentTime || 0, audioEl.duration)
                        });
                    }
                } catch {
                    // Position state is optional on some browsers.
                }
            });
        }

        // ── video player ──
        if (audioPath) {
            const videoLabel = document.createElement('p');
            videoLabel.className = 'media-kind-label';
            videoLabel.dataset.kind = 'video';
            videoLabel.textContent = 'Video';
            card.appendChild(videoLabel);
        }

        const thumbDiv = document.createElement('div');
        thumbDiv.className = 'video-thumbnail';

        const videoEl = document.createElement('video');
        videoEl.controls = true;
        videoEl.poster = getVideoPoster(video);
        videoEl.preload = 'none';
        videoEl.controlsList = "nodownload";
        videoEl.setAttribute('aria-label', `Video: ${video.title}`);
        videoEl.oncontextmenu = () => false;  // Disable right-click on video for an extra layer of download prevention
        prepareVideoElement(videoEl);

        const source = document.createElement('source');
        const sourceSrc = resolveAssetUrl(video.path);
        source.src = sourceSrc;
        source.type = 'video/mp4';
        videoEl.appendChild(source);
        thumbDiv.appendChild(videoEl);
        initPlyrVideo(videoEl);
        const speakerCollage = createSpeakerCollage(video);
        if (speakerCollage) thumbDiv.appendChild(speakerCollage);
        card.appendChild(thumbDiv);

        videoElementMap[video.path] = videoEl;
        if (!window.videoCardMap) {
            window.videoCardMap = new Map();
        }
        window.videoCardMap.set(video.path, card);
        attachClockTracking(videoEl, video.path);
        videoEl.addEventListener('play', () => {
            pauseAllVideos(videoEl);
            syncMediaToClock(videoEl, video.path);
        });
        if (chaptersForVideo(video).length) {
            const syncSheetFromCard = () => {
                if (isChaptersSheetOpenFor(video)) syncChaptersSheetActive();
            };
            videoEl.addEventListener('timeupdate', syncSheetFromCard);
            videoEl.addEventListener('seeked', syncSheetFromCard);
            const cardAudioForChapters = audioElementMap[video.path];
            if (cardAudioForChapters) {
                cardAudioForChapters.addEventListener('timeupdate', syncSheetFromCard);
                cardAudioForChapters.addEventListener('seeked', syncSheetFromCard);
            }
        }

        // ── info ──
        const infoDiv = document.createElement('div');
        infoDiv.className = 'video-info';

        const titleEl = document.createElement('h3');
        titleEl.className = 'video-title';
        titleEl.id = `${videoId}-title`;
        card.setAttribute('aria-labelledby', `${videoId}-title`);
        // Create a span for the video camera icon
        const iconSpan = document.createElement('span');
        iconSpan.className = 'video-icon';
        iconSpan.setAttribute('aria-hidden', 'true');
        iconSpan.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: middle; margin-right: 5px;"><rect x="3" y="7" width="14" height="11" rx="2"/><path d="M7 7l2-3h4l2 3"/><circle cx="13" cy="13.5" r="3"/></svg>';
        // Create title text node
        const titleText = document.createTextNode(video.title);
        // Append icon and title to the title element
        titleEl.appendChild(iconSpan);
        titleEl.appendChild(titleText);
        infoDiv.appendChild(titleEl);

        const metaDiv = document.createElement('div');
        metaDiv.className = 'video-meta';

        const speakerName = speakerDisplayName(video);
        if (speakerName) {
            const speakerEl = document.createElement('p');
            speakerEl.className = 'video-speakers';
            speakerEl.textContent = speakerName;
            metaDiv.appendChild(speakerEl);
        }

        const durSpan = document.createElement('span');
        durSpan.className = 'video-duration';
        const durLabel = document.createElement('span');
        durLabel.className = 'visually-hidden';
        durLabel.textContent = 'Duration: ';
        durSpan.appendChild(durLabel);
        durSpan.appendChild(document.createTextNode(video.duration));
        metaDiv.appendChild(durSpan);
        infoDiv.appendChild(metaDiv);

        if (hasSubtitles(video) || video.presentation || chaptersForVideo(video).length || linksForVideo(video).length) {
            const actionsRow = document.createElement('div');
            actionsRow.className = 'video-card-actions';

            if (hasSubtitles(video)) {
                const modalBtn = document.createElement('button');
                modalBtn.type = 'button';
                modalBtn.className = 'open-video-modal-btn';
                modalBtn.setAttribute('aria-label', `Watch ${video.title}`);
                modalBtn.title = 'Watch video';
                modalBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg> Watch';
                modalBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openVideoModal(video, readClock(video.path));
                });
                actionsRow.appendChild(modalBtn);

                const transcriptPath = transcriptPagePath(video);
                if (transcriptPath) {
                    const transcriptLink = document.createElement('a');
                    transcriptLink.className = 'read-transcript-btn';
                    transcriptLink.href = resolveAssetUrl(transcriptPath);
                    transcriptLink.setAttribute('aria-label', `Read full transcript for ${video.title}`);
                    transcriptLink.title = 'Read transcript';
                    transcriptLink.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg> Transcript';
                    transcriptLink.addEventListener('click', (e) => e.stopPropagation());
                    actionsRow.appendChild(transcriptLink);
                }
            }

            if (chaptersForVideo(video).length) {
                actionsRow.appendChild(createChaptersToggleButton(video));
            }

            if (linksForVideo(video).length) {
                actionsRow.appendChild(createLinksToggleButton(video));
            }

            if (video.presentation) {
                const pdfUrl = resolveAssetUrl(video.presentation);
                const pdfView = document.createElement('a');
                pdfView.className = 'view-presentation-btn';
                pdfView.href = pdfUrl;
                pdfView.target = '_blank';
                pdfView.rel = 'noopener noreferrer';
                pdfView.setAttribute('aria-label', `Open presentation PDF for ${video.title} in a new tab`);
                pdfView.title = 'Open PDF';
                pdfView.innerHTML = `${OPEN_PDF_ICON_SVG} PDF`;
                pdfView.addEventListener('click', (e) => e.stopPropagation());
                actionsRow.appendChild(pdfView);
            }

            infoDiv.appendChild(actionsRow);
        }

        attachTalkSummary(infoDiv, video);

        const audienceLabels = labelsForVideo(video);
        if (audienceLabels.length) {
            const audienceList = document.createElement('ul');
            audienceList.className = 'video-audiences';
            audienceList.setAttribute('aria-label', 'Target groups');
            audienceLabels.forEach((label) => {
                const item = document.createElement('li');
                item.textContent = label;
                audienceList.appendChild(item);
            });
            infoDiv.appendChild(audienceList);
        }

        card.appendChild(infoDiv);

        const toggleAllBtn = document.querySelector('#toggleAllVideos');
        if (toggleAllBtn && !toggleAllBtn.dataset.cardToggleInitialized) {
            toggleAllBtn.dataset.cardToggleInitialized = 'true';
            setCondensedButtonState(toggleAllBtn, false);
            toggleAllBtn.addEventListener('click', () => {
                toggleAllCardsCondensed();
            });
        }

        card.addEventListener('click', (event) => {
            if (!card.classList.contains('condensed')) return;
            if (event.target.closest('a, button')) return;
            setCardCondensedState(card, false);
            updateCondensedToggleState();
        });
        card.addEventListener('keydown', (event) => {
            if (!card.classList.contains('condensed')) return;
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            setCardCondensedState(card, false);
            updateCondensedToggleState();
        });

        return card;
    }





    async function initGallery(config) {
        captionLangPreference = readCaptionLangFromLocation();
        const brand = resolveBrand(config.brand);
        renderPageChrome(config.page, config.topClips, brand);
        renderPromo(config.promo);

        videos = Array.isArray(config.videos) ? config.videos : [];
        const localGroups = normalizeTargetGroups(config.targetGroups);
        audienceCatalog = localGroups.length
            ? localGroups
            : normalizeTargetGroups(SITE_TARGET_GROUPS);
        activeAudience = readAudienceFromUrl();
        transcriptsDir = typeof config.transcriptsDir === 'string'
            ? config.transcriptsDir.replace(/\/+$/, '')
            : '';
        await attachConventionalSubtitles(videos);
        videos.forEach((v) => {
            v.chapters = normalizeChapters(v.chapters);
            v.links = normalizeLinks(v.links);
            applyDiscoveredSubtitleLangs(v);
            if (v.subtitle) v.subtitle = resolveAssetUrl(v.subtitle);
            if (v.subtitles && typeof v.subtitles === 'object') {
                for (const [lang, entry] of Object.entries(v.subtitles)) {
                    if (typeof entry === 'string') {
                        v.subtitles[lang] = resolveAssetUrl(entry);
                    } else if (entry && typeof entry === 'object' && entry.src) {
                        v.subtitles[lang] = resolveAssetUrl(entry.src);
                    }
                }
            }
            if (v.presentation) v.presentation = resolveAssetUrl(v.presentation);
            if (Array.isArray(v.speakerImages)) {
                v.speakerImages = v.speakerImages
                    .map((src) => resolveAssetUrl(String(src || '').trim()))
                    .filter(Boolean);
            }
        });
        defaultPoster = resolveAssetUrl(config.defaultPoster || '');
        topClips = (config.topClips && Array.isArray(config.topClips.clips))
            ? config.topClips.clips.map(normalizeTopClip).filter(Boolean)
            : [];
        dayOrder = Array.isArray(config.days) && config.days.length
            ? config.days
            : [...new Set(videos.map((v) => v.day))];

        // ─────────────────────────────────────────────────────────────────────
        //  Render day sections
        // ─────────────────────────────────────────────────────────────────────
        const container = document.getElementById('videoContainer');

        const sorted = [...videos].sort((a, b) =>
            a.day !== b.day
                ? a.day.localeCompare(b.day)
                : (a.order || 0) - (b.order || 0)
        );

        const dayGroups = sorted.reduce((acc, v) => {
            (acc[v.day] = acc[v.day] || []).push(v);
            return acc;
        }, {});

        const renderedDays = new Set();
        [...dayOrder, ...Object.keys(dayGroups)].forEach(day => {
            if (!dayGroups[day] || renderedDays.has(day)) return;
            renderedDays.add(day);
            const section = document.createElement('section');
            section.className = 'day-section';
            const h2 = document.createElement('h2');
            h2.textContent = day;
            section.appendChild(h2);
            const grid = document.createElement('div');
            grid.className = 'video-grid';
            dayGroups[day].forEach(v => grid.appendChild(createVideoCard(v)));
            section.appendChild(grid);
            container.appendChild(section);
        });

        settleTalkSummaries();

        // Initialize videoCardMap after all cards are created
        const videoCardMap = new Map();
        videos.forEach(video => {
            if (videoElementMap[video.path]) {
                const card = window.videoCardMap.get(video.path);
                if (card) {
                    videoCardMap.set(video.path, card);
                }
            }
        });

        // ─────────────────────────────────────────────────────────────────────
        //  Background preload — staggered, so search works as soon as possible
        // ─────────────────────────────────────────────────────────────────────
        let preloadIdx = 0;
        function preloadNext() {
            if (preloadIdx >= videos.length) return;
            const v = videos[preloadIdx++];
            if (!hasSubtitles(v)) { preloadNext(); return; }  // skip instantly if no subtitle
            Promise.all([loadTranscript(v), loadAllCaptionTracks(v)]).then(([, captionStore]) => {
                // Eagerly attach VTT to all videos so captions are ready on play
                if (videoElementMap[v.path]) {
                    attachCaptionTracksForVideo(videoElementMap[v.path], v, captionStore);
                }
                setTimeout(preloadNext, 50);  // files are local — short stagger is enough
            });
        }
        setTimeout(preloadNext, 500);  // let the page paint first

        // ─────────────────────────────────────────────────────────────────────
        //  Throttled cross-video search
        // ─────────────────────────────────────────────────────────────────────
        const searchInput = document.getElementById('transcriptSearch');
        const searchStatus = document.getElementById('searchStatus');
        const searchResults = document.getElementById('searchResults');
        const searchClear = document.getElementById('searchClear');
        const searchToggleAll = document.getElementById('searchToggleAll');

        let groupIdCounter = 0;
        let allGroupsExpanded = true;
        const MAX_RESULTS = 80;

        function updateVideoCardDimState(activePaths) {
            for (const video of videos) {
                const card = videoCardMap.get(video.path);
                if (!card) continue;
                if (!activePaths || activePaths.has(video.path)) {
                    card.classList.remove('dimmed');
                } else {
                    card.classList.add('dimmed');
                }
            }
        }

        // Generation counter: incremented on every new search so stale async results are discarded
        let searchGeneration = 0;

        async function runSearch(query) {
            const generation = ++searchGeneration;
            const matchCase = transcriptMatchCase;

            searchResults.innerHTML = '';
            if (!query || query.length < 2) {
                searchStatus.textContent = query.length === 1 ? 'Type at least 2 characters…' : '';
                updateVideoCardDimState(null);
                searchToggleAll.disabled = true;
                searchToggleAll.setAttribute('aria-expanded', 'true');
                return;
            }

            // Load every subtitle file, including translations, before searching.
            const pending = videos.filter(v => hasSubtitles(v)).map(v => loadAllCaptionTracks(v));
            if (pending.length) {
                searchStatus.textContent = 'Loading transcripts…';
                searchStatus.setAttribute('aria-busy', 'true');
                await Promise.all(pending);
                searchStatus.removeAttribute('aria-busy');
            }

            // A newer search was started while we were waiting — discard our results
            if (generation !== searchGeneration) return;

            const matches = [];

            for (const video of videos) {
                if (!videoMatchesAudience(video)) continue;
                if (!hasSubtitles(video)) continue;
                const hits = transcriptSearchHits(video.path, query, matchCase);
                hits.sort((a, b) => a.cue.start - b.cue.start || a.lang.localeCompare(b.lang));
                for (const hit of hits) {
                    matches.push({ video, ...hit });
                    if (matches.length >= MAX_RESULTS) break;
                }
                if (matches.length >= MAX_RESULTS) break;
            }

            if (!matches.length) {
                searchStatus.textContent = `No results for "${query}"`;
                updateVideoCardDimState(new Set());
                searchToggleAll.disabled = true;
                return;
            }

            const activePaths = new Set(matches.map(({ video }) => video.path));
            updateVideoCardDimState(activePaths);

            const truncated = matches.length >= MAX_RESULTS;
            searchStatus.textContent =
                `${truncated ? MAX_RESULTS + '+' : matches.length} result${matches.length !== 1 ? 's' : ''}`;

            const groupsByVideoPath = {};
            for (const match of matches) {
                if (!groupsByVideoPath[match.video.path]) {
                    groupsByVideoPath[match.video.path] = { video: match.video, cues: [] };
                }
                groupsByVideoPath[match.video.path].cues.push(match);
            }

            const frag = document.createDocumentFragment();

            // Render groups in order of first match
            for (const { video } of matches) {
                if (!groupsByVideoPath[video.path]) continue;
                const group = groupsByVideoPath[video.path];
                delete groupsByVideoPath[video.path];

                const groupIndex = ++groupIdCounter;
                const groupId = `search-result-group-items-${groupIndex}`;

                const groupEl = document.createElement('section');
                groupEl.className = 'search-result-group';
                groupEl.setAttribute('aria-labelledby', `${groupId}-title`);

                const titleButton = document.createElement('button');
                titleButton.type = 'button';
                titleButton.className = 'search-result-group-title';
                titleButton.id = `${groupId}-title`;
                titleButton.setAttribute('aria-expanded', 'true');
                titleButton.setAttribute('aria-controls', groupId);

                const itemsContainer = document.createElement('ul');
                itemsContainer.className = 'search-result-group-items';
                itemsContainer.id = groupId;

                const titleText = document.createElement('span');
                titleText.className = 'search-result-group-title-text';
                titleText.textContent = video.title;

                const chevron = document.createElement('span');
                chevron.className = 'search-result-group-toggle';
                chevron.setAttribute('aria-hidden', 'true');
                chevron.textContent = '▾';

                const toggleGroup = () => {
                    const hidden = !itemsContainer.hidden;
                    itemsContainer.hidden = hidden;
                    titleButton.setAttribute('aria-expanded', String(!hidden));
                };

                titleButton.addEventListener('click', toggleGroup);
                titleButton.appendChild(titleText);
                titleButton.appendChild(chevron);
                groupEl.appendChild(titleButton);

                for (const cueMatch of group.cues) {
                    const listItem = document.createElement('li');
                    const item = document.createElement('button');
                    item.type = 'button';
                    item.className = 'search-result';
                    const langName = cueMatch.lang ? languageLabel(cueMatch.lang) : '';
                    item.setAttribute(
                        'aria-label',
                        langName
                            ? `${video.title}, ${langName}, ${cueMatch.cue.startLabel}: ${cueMatch.cue.text}`
                            : `${video.title}, ${cueMatch.cue.startLabel}: ${cueMatch.cue.text}`
                    );

                    const timeEl = document.createElement('span');
                    timeEl.className = 'search-result-time';
                    timeEl.textContent = cueMatch.cue.startLabel;
                    timeEl.setAttribute('aria-hidden', 'true');

                    const langEl = document.createElement('span');
                    langEl.className = 'search-result-lang';
                    langEl.textContent = langName;
                    langEl.setAttribute('aria-hidden', 'true');

                    const textEl = document.createElement('span');
                    textEl.className = 'search-result-text';
                    textEl.innerHTML = cueMatch.cues
                        ? createSearchResultContextHTML(cueMatch.cues, cueMatch.index, query, matchCase)
                        : highlightMatch(cueMatch.cue.text, query, matchCase);
                    textEl.setAttribute('aria-hidden', 'true');

                    item.appendChild(timeEl);
                    if (langName) item.appendChild(langEl);
                    item.appendChild(textEl);

                    const activateSearchResult = () => {
                        setAllCardsCondensed(false);
                        if (cueMatch.lang) setCaptionLangPreference(cueMatch.lang, { syncUrl: false });
                        openVideoModal(video, cueMatch.cue.start);
                    };
                    item.addEventListener('click', activateSearchResult);

                    listItem.appendChild(item);
                    itemsContainer.appendChild(listItem);
                }

                groupEl.appendChild(itemsContainer);
                frag.appendChild(groupEl);
            }

            searchResults.appendChild(frag);
            searchToggleAll.disabled = false;
            allGroupsExpanded = true;
            searchToggleAll.setAttribute('aria-expanded', 'true');
        }

        let searchTimer = null;
        const searchMatchCase = document.getElementById('searchMatchCase');
        const scheduleSearch = () => {
            clearTimeout(searchTimer);
            // Bump the generation immediately so any in-flight search is discarded
            searchGeneration++;
            searchTimer = setTimeout(() => runSearch(searchInput.value.trim()), 300);
        };
        searchInput.addEventListener('input', scheduleSearch);
        if (searchMatchCase) {
            searchMatchCase.checked = transcriptMatchCase;
            searchMatchCase.addEventListener('change', () => {
                setTranscriptMatchCase(searchMatchCase.checked);
                if (searchInput.value.trim().length >= 2) scheduleSearch();
                if (modalTranscriptSearchInput?.value?.trim()) runModalTranscriptSearch();
            });
        }

        searchToggleAll.addEventListener('click', () => {
            const groups = document.querySelectorAll('.search-result-group-title[aria-controls]');
            allGroupsExpanded = !allGroupsExpanded;

            groups.forEach(titleButton => {
                const items = document.getElementById(titleButton.getAttribute('aria-controls'));
                if (items) {
                    items.hidden = !allGroupsExpanded;
                    titleButton.setAttribute('aria-expanded', String(allGroupsExpanded));
                }
            });
            searchToggleAll.setAttribute('aria-expanded', String(allGroupsExpanded));
        });

        searchClear.addEventListener('click', () => {
            searchInput.value = '';
            searchResults.innerHTML = '';
            searchStatus.textContent = '';
            updateVideoCardDimState(null);
            allGroupsExpanded = true;
            searchToggleAll.disabled = true;
            searchToggleAll.setAttribute('aria-expanded', 'true');
            searchInput.focus();
        });

        const audienceSection = document.getElementById('audienceFilter');
        const audienceOptions = document.getElementById('audienceFilterOptions');
        const setAudience = (id) => {
            if (activeAudience === id) return;
            activeAudience = id;
            writeAudienceToUrl(id);
            applyAudienceFilter();
            const query = searchInput.value.trim();
            if (query.length >= 2) runSearch(query);
        };
        if (audienceSection && audienceOptions && audienceCatalog.length) {
            audienceSection.hidden = false;
            const choices = [{ id: '', label: 'All videos' }, ...audienceCatalog];
            choices.forEach((choice) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.dataset.audience = choice.id;
                btn.textContent = choice.label;
                btn.setAttribute('aria-pressed', String(choice.id === activeAudience));
                btn.addEventListener('click', () => setAudience(choice.id));
                audienceOptions.appendChild(btn);
            });
            applyAudienceFilter();
        }
        const audienceBannerClear = document.getElementById('audienceActiveBannerClear');
        if (audienceBannerClear) {
            audienceBannerClear.addEventListener('click', () => setAudience(''));
        }

        // ─────────────────────────────────────────────────────────────────────
        //  Top ten clips — short teaser fragments that open in the clip player
        // ─────────────────────────────────────────────────────────────────────
        function renderTopClips() {
            const row = document.getElementById('topClipsRow');
            if (!row) return;
            row.innerHTML = '';

            topClips.forEach((clip, index) => {
                const video = videos.find(v => v.title === clip.videoTitle);
                if (!video) return;

                const item = document.createElement('li');
                item.dataset.videoPath = video.path;

                const card = document.createElement('button');
                card.type = 'button';
                card.className = 'top-clip-card';
                card.setAttribute('aria-label',
                    `Play clip ${index + 1}: ${clip.speaker} — ${clip.quote}`);

                const photo = createSpeakerCollage(video, {
                    className: 'top-clip-speaker-collage',
                    imageClassName: 'speaker-collage-image'
                });
                if (!photo) {
                    const fallbackPhoto = document.createElement('img');
                    fallbackPhoto.className = 'top-clip-photo';
                    fallbackPhoto.src = getSpeakerPoster(video);
                    fallbackPhoto.alt = '';
                    fallbackPhoto.loading = 'lazy';
                    fallbackPhoto.decoding = 'async';
                    card.appendChild(fallbackPhoto);
                }

                const scrim = document.createElement('div');
                scrim.className = 'top-clip-scrim';

                const rank = document.createElement('span');
                rank.className = 'top-clip-rank';
                rank.textContent = String(index + 1);
                rank.setAttribute('aria-hidden', 'true');

                const duration = document.createElement('span');
                duration.className = 'top-clip-duration';
                duration.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
                duration.appendChild(document.createTextNode(`${formatClipSeconds(clip.end - clip.start)}s`));

                const quote = document.createElement('p');
                quote.className = 'top-clip-quote';
                quote.textContent = `\u201C${clip.quote}\u201D`;

                const meta = document.createElement('div');
                meta.className = 'top-clip-meta';
                const speaker = document.createElement('span');
                speaker.className = 'top-clip-speaker';
                speaker.textContent = clip.speaker;
                const talk = document.createElement('span');
                talk.className = 'top-clip-talk';
                talk.textContent = clip.talk;
                meta.appendChild(speaker);
                meta.appendChild(talk);

                if (photo) card.appendChild(photo);
                card.appendChild(scrim);
                card.appendChild(rank);
                card.appendChild(duration);
                card.appendChild(quote);
                card.appendChild(meta);

                card.addEventListener('click', () => {
                    openVideoModal(video, clip.start, clip.end);
                });

                item.appendChild(card);
                row.appendChild(item);
            });

            const section = row.closest('.top-clips-section');
            if (section) section.hidden = row.children.length === 0;
            applyAudienceFilter();
            bindTopClipsMoreHint();
            scheduleTopClipsMoreHint();
        }

        renderTopClips();

        // ─────────────────────────────────────────────────────────────────────
        //  Handle URL hash for deep-linking to videos
        // ─────────────────────────────────────────────────────────────────────
        function handleHashChange() {
            const hash = window.location.hash;
            if (!hash) {
                if (videoModalOverlay && !videoModalOverlay.hidden) {
                    closeVideoModal({ fromHistory: true });
                }
                return;
            }

            const hashPart = hash.substring(1);
            const ampIndex = hashPart.indexOf('&');
            const videoId = ampIndex === -1 ? hashPart : hashPart.substring(0, ampIndex);
            const queryStr = ampIndex === -1 ? '' : hashPart.substring(ampIndex + 1);
            const { start: timestamp, end: endTimestamp, from, lang, land } = parseHashQuery(queryStr);
            if (lang) setCaptionLangPreference(lang, { syncUrl: false });
            hashSourceUrl = resolveSourceUrl(from);
            const video = findVideoById(videoId);

            if (hasSubtitles(video) && land !== 'card') {
                openVideoModal(video, timestamp ?? 0, endTimestamp);
                return;
            }

            if (videoModalOverlay && !videoModalOverlay.hidden) {
                closeVideoModal({ fromHistory: true });
            }

            const videoCard = document.getElementById(videoId);

            if (videoCard) {
                document.querySelectorAll('.video-card.highlighted').forEach((card) => {
                    card.classList.remove('highlighted');
                });
                videoCard.classList.add('highlighted');
                videoCard.scrollIntoView({ behavior: motionSafeBehavior(), block: 'center' });

                if (timestamp !== null) {
                    if (video?.path) rememberClock(video.path, timestamp);
                    const videoEl = videoCard.querySelector('video');
                    const audioEl = video?.path ? audioElementMap[video.path] : null;
                    if (audioEl) seekWhenReady(audioEl, timestamp);
                    if (videoEl) {
                        const seekCardVideo = () => {
                            videoEl.currentTime = timestamp;
                        };
                        if (videoEl.readyState >= 1) {
                            seekCardVideo();
                        } else {
                            videoEl.addEventListener('loadedmetadata', seekCardVideo, { once: true });
                        }

                        if (endTimestamp !== null && endTimestamp > timestamp) {
                            const stopAtEnd = () => {
                                if (videoEl.currentTime >= endTimestamp) {
                                    videoEl.pause();
                                    videoEl.removeEventListener('timeupdate', stopAtEnd);
                                }
                            };
                            videoEl.addEventListener('timeupdate', stopAtEnd);
                        }
                    }
                }
            }
        }

        // Deep-link after cards exist. Do not wait for window "load" — bootGallery
        // is async (index.json), so load has usually already fired by now and a
        // late load listener would never run (hash URLs would show the gallery only).
        handleHashChange();
        window.addEventListener('hashchange', handleHashChange);
        // pushState/replaceState do not fire hashchange; Back/Forward need popstate.
        window.addEventListener('popstate', handleHashChange);

    }

    async function bootGallery() {
        const configUrl = window.GALLERY_CONFIG || 'index.json';
        const url = new URL(configUrl, window.location.href);
        // Unique query so browsers and CDNs do not serve a stale index.json.
        url.searchParams.set('nocache', String(Date.now()));
        const res = await fetch(url.href, { cache: 'no-store' });
        if (!res.ok) {
            throw new Error(`Failed to load gallery config: ${url.href} (${res.status})`);
        }
        const config = await res.json();
        await initGallery(config);
    }

    initVSiteNav();
    (function initBackToTop() {
        const btn = document.getElementById('backToTop');
        const sentinel = document.getElementById('backToTopSentinel');
        if (!btn) return;

        const scrollY = () =>
            window.scrollY
            || document.documentElement.scrollTop
            || document.body.scrollTop
            || 0;
        const threshold = () => Math.min(Math.round(window.innerHeight * 0.35), 240);

        const setVisible = (show) => {
            btn.classList.toggle('is-visible', !!show);
        };

        const syncFromScroll = () => setVisible(scrollY() > threshold());

        if (sentinel && 'IntersectionObserver' in window) {
            const io = new IntersectionObserver((entries) => {
                const entry = entries[0];
                if (!entry) return;
                // Show once the page top has left the viewport.
                setVisible(!entry.isIntersecting && scrollY() > threshold());
            }, { root: null, threshold: 0 });
            io.observe(sentinel);
        }

        // Also watch scroll: more reliable on some mobile browsers / previews.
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
            window.scrollTo({ top: 0, behavior: motionSafeBehavior() });
        });
    })();

    bootGallery().catch((err) => {
        console.error(err);
        const header = document.getElementById('galleryHeader');
        if (header) {
            header.innerHTML = '<p class="status-notice">Could not load gallery configuration (index.json).</p>';
        }
    });

})();
