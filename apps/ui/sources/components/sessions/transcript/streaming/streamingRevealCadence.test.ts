import { describe, expect, it } from 'vitest';

import {
    createStreamingRevealCadence,
    STREAMING_REVEAL_MAX_INTERVAL_MS,
    STREAMING_REVEAL_MIN_INTERVAL_MS,
} from './streamingRevealCadence';

describe('createStreamingRevealCadence', () => {
    it('lets the first reveal start at once', () => {
        expect(createStreamingRevealCadence().readWaitMs(1_000)).toBe(0);
    });

    it('uses the minimum interval while reveals are cheap', () => {
        const cadence = createStreamingRevealCadence();
        cadence.markRevealStarted(1_000);
        cadence.markRevealCommitted(1_004);
        expect(cadence.readWaitMs(1_010)).toBe(STREAMING_REVEAL_MIN_INTERVAL_MS - 10);
        expect(cadence.readWaitMs(1_000 + STREAMING_REVEAL_MIN_INTERVAL_MS)).toBe(0);
    });

    it('leaves as much free time as the reveal cost', () => {
        const cadence = createStreamingRevealCadence();
        cadence.markRevealStarted(1_000);
        cadence.markRevealCommitted(1_040);
        expect(cadence.readWaitMs(1_040)).toBe(40);
    });

    it('never waits longer than the maximum interval', () => {
        const cadence = createStreamingRevealCadence();
        cadence.markRevealStarted(1_000);
        cadence.markRevealCommitted(2_000);
        cadence.markRevealStarted(2_000);
        expect(cadence.readWaitMs(2_000)).toBe(STREAMING_REVEAL_MAX_INTERVAL_MS);
    });

    it('counts one cost per reveal', () => {
        const cadence = createStreamingRevealCadence();
        cadence.markRevealStarted(1_000);
        cadence.markRevealCommitted(1_030);
        cadence.markRevealCommitted(1_900);
        cadence.markRevealStarted(2_000);
        expect(cadence.readWaitMs(2_000)).toBe(60);
    });

    it('counts a first cost of zero as a sample', () => {
        const cadence = createStreamingRevealCadence();
        cadence.markRevealStarted(1_000);
        cadence.markRevealCommitted(1_000);
        cadence.markRevealStarted(2_000);
        cadence.markRevealCommitted(2_100);
        cadence.markRevealStarted(3_000);
        expect(cadence.readWaitMs(3_000)).toBe(60);
    });

    it('does not measure a dropped reveal', () => {
        const cadence = createStreamingRevealCadence();
        cadence.markRevealStarted(1_000);
        cadence.dropPendingReveal();
        cadence.markRevealCommitted(1_900);
        cadence.markRevealStarted(2_000);
        expect(cadence.readWaitMs(2_000)).toBe(STREAMING_REVEAL_MIN_INTERVAL_MS);
    });

    it('does not wait after the clock moved back', () => {
        const cadence = createStreamingRevealCadence();
        cadence.markRevealStarted(5_000);
        expect(cadence.readWaitMs(1_000)).toBe(0);
    });
});
