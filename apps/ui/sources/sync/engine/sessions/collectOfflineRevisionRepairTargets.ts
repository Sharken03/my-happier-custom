import type { ReducerMessage, ReducerState } from '@/sync/reducer/reducer';
import { readStreamSegmentMetaV1 } from '@/sync/reducer/helpers/streamSegmentMeta';

export type OfflineRevisionRepairTargets = Readonly<{
    minSeq: number;
    messageIds: readonly string[];
    messageSeqs: Readonly<Record<string, number>>;
}>;

/**
 * Returns the rows this device last saw in an unfinished state that the server finishes in place:
 * - tool-call rows of the main timeline whose tool is still running. Subagent (sidechain) tool
 *   calls are skipped: each of their results is a new row, so `afterSeq` catch-up already reads it.
 *   A repair page that starts at the tool-call row also refreshes the result row that follows it.
 * - durable stream segment rows still marked `streaming`. The writer commits the final text as a
 *   new revision of the same row.
 *
 * `afterSeq` catch-up never reads a row again after the device has its seq, and AccountChange
 * keeps only the latest hint per session. So a revision that finishes such a row while the
 * socket is down can be lost.
 */
export function collectOfflineRevisionRepairTargets(
    reducerState: Pick<ReducerState, 'messages' | 'sidechains'> | null | undefined,
): OfflineRevisionRepairTargets | null {
    if (!reducerState) return null;
    const messageIds: string[] = [];
    const messageSeqs: Record<string, number> = {};
    let minSeq = Number.POSITIVE_INFINITY;
    let sidechainIds: Set<string> | null = null;
    for (const message of reducerState.messages.values()) {
        if (message.tool?.state === 'running') {
            sidechainIds ??= new Set([...reducerState.sidechains.values()].flatMap((chain) => chain.map((entry) => entry.id)));
            if (sidechainIds.has(message.id)) continue;
        } else if (!isStreamingSegment(message)) {
            continue;
        }
        const realId = typeof message.realID === 'string' ? message.realID.trim() : '';
        const seq = message.seq;
        if (!realId || typeof seq !== 'number' || !Number.isFinite(seq) || seq <= 0) continue;
        if (messageSeqs[realId] !== undefined) continue;
        messageIds.push(realId);
        messageSeqs[realId] = seq;
        minSeq = Math.min(minSeq, seq);
    }
    if (messageIds.length === 0) return null;
    return { minSeq, messageIds, messageSeqs };
}

function isStreamingSegment(message: ReducerMessage): boolean {
    return message.role === 'agent' && readStreamSegmentMetaV1(message.meta)?.segmentState === 'streaming';
}
