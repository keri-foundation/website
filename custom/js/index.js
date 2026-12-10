import { showHideTableRowsAndColumns } from './modules/tables-show-hide-rows-and-columns.js';
import { tableFontSizeResizer } from './modules/tables-font-size-resizer.js';
import { initCountdown } from './modules/countdown.js';

export function initialize() {
    showHideTableRowsAndColumns();
    tableFontSizeResizer();
    initCountdown();

    // Timeline CSS/JS only when the page contains the embed markup.
    if (document.querySelector('.keri-timeline')) {
        import('./modules/timeline.js')
            .then(function (module) { module.initTimeline(); })
            .catch(function (err) { console.error('Failed to load timeline module:', err); });
    }

    // Load only the schedule fragments requested by the page.
    if (document.querySelector('#keri-foundation-meetings, #keri-foundation-meetings-previous')) {
        import('./modules/meetings-schedule.js')
            .then(function (module) { module.initMeetingsSchedule(); })
            .catch(function (err) { console.error('Failed to load meetings schedule module:', err); });
    }

    console.log("Initialization complete");
}