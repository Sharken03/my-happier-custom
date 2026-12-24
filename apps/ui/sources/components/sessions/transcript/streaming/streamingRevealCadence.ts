/**
 * Time between two reveals of streamed text. One reveal renders and commits the whole growing
 * message, so on a slow phone reveals without a pause keep the JS thread busy for the whole reply,
 * and taps wait. The pause follows the measured cost: a fast device reveals often, a slow one leaves
 * at least half of the time free until the maximum interval.
 */
export const STREAMING_REVEAL_MIN_INTERVAL_MS = 33;
export const STREAMING_REVEAL_MAX_INTERVAL_MS = 120;
const INTERVAL_PER_COST = 2;
const COST_EMA_ALPHA = 0.3;

export type StreamingRevealCadence = Readonly<{
    /** Milliseconds until the next reveal may start; 0 when it may start now. */
    readWaitMs: (nowMs: number) => number;
    markRevealStarted: (nowMs: number) => void;
    /** Call after the reveal is committed. Extra calls for the same reveal do nothing. */
    markRevealCommitted: (nowMs: number) => void;
    /** Call when other text replaces the reveal before its commit, so that commit is not measured. */
    dropPendingReveal: () => void;
}>;

export function createStreamingRevealCadence(): StreamingRevealCadence {
    let startedAtMs: number | null = null;
    let commitPending = false;
    let costMs: number | null = null;

    return {
        readWaitMs: (nowMs) => {
            if (startedAtMs === null) return 0;
            const intervalMs = Math.min(
                STREAMING_REVEAL_MAX_INTERVAL_MS,
                Math.max(STREAMING_REVEAL_MIN_INTERVAL_MS, (costMs ?? 0) * INTERVAL_PER_COST),
            );
            const elapsedMs = nowMs - startedAtMs;
            // A clock that moved back must not block the reveal.
            return elapsedMs < 0 ? 0 : Math.max(0, intervalMs - elapsedMs);
        },
        markRevealStarted: (nowMs) => {
            startedAtMs = nowMs;
            commitPending = true;
        },
        markRevealCommitted: (nowMs) => {
            if (!commitPending || startedAtMs === null) return;
            commitPending = false;
            const sampleMs = Math.max(0, nowMs - startedAtMs);
            costMs = costMs === null ? sampleMs : costMs + (sampleMs - costMs) * COST_EMA_ALPHA;
        },
        dropPendingReveal: () => {
            commitPending = false;
        },
    };
}
