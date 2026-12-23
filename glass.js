// What is liquid glass here: the start and summary dialogs, the HUD and the
// install banner, over the grass canvas. The glass is liquid-glass.js.

import { createLiquidGlass } from './liquid-glass.js';
import { bindQuality, getQuality, onQuality } from './glass-page.js';
import { startBlobs } from './glass-blobs.js';

export const glass = createLiquidGlass({
    source: () => document.getElementById('grass-canvas'),
    layers: [
        { host: 'body', z: 1, select: '#start-card, #screen-summary .card, #hud' },
        // Its own layer: the banner can lie over a dialog.
        { host: 'body', z: 49, select: '#install-banner' },
    ],
    governor: true,
});

bindQuality();
startBlobs();
const follow = (quality) => glass.setEnabled(quality !== 'low');
onQuality(follow);
follow(getQuality());
