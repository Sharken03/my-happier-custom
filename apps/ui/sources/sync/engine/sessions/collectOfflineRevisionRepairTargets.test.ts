import { describe, expect, it } from 'vitest';

import type { ReducerMessage } from '@/sync/reducer/reducer';

import { collectOfflineRevisionRepairTargets } from './collectOfflineRevisionRepairTargets';

function toolMessage(params: { id: string; realID: string | null; seq: number | null; state: 'running' | 'completed' }): ReducerMessage {
    return {
        id: params.id,
        realID: params.realID,
        seq: params.seq,
        localId: null,
        createdAt: 1,
        role: 'agent',
        text: null,
        event: null,
        tool: {
            id: `call-${params.id}`,
            name: 'SubAgent',
            state: params.state,
            input: {},
            createdAt: 1,
            startedAt: 1,
            completedAt: params.state === 'completed' ? 2 : null,
            description: null,
            result: undefined,
        },
    };
}

function segmentMessage(params: { id: string; realID: string; seq: number | null; state: 'streaming' | 'complete' }): ReducerMessage {
    return {
        id: params.id,
        realID: params.realID,
        seq: params.seq,
        // The live stream created the message; the reducer took the server row id from the
        // first sequenced snapshot.
        localId: `live-${params.id}`,
        createdAt: 1,
        role: 'agent',
        text: 'Dust is the second adversary, and the ordinary kind',
        event: null,
        tool: null,
        meta: {
            happierStreamSegmentV1: {
                v: 1,
                segmentKind: 'assistant',
                segmentLocalId: `live-${params.id}`,
                segmentState: params.state,
                updatedAtMs: 1,
            },
        } as ReducerMessage['meta'],
    };
}

describe('collectOfflineRevisionRepairTargets', () => {
    it('targets the tool-call rows of running tools only', () => {
        const messages = new Map<string, ReducerMessage>([
            ['a', toolMessage({ id: 'a', realID: 'row-477', seq: 477, state: 'running' })],
            ['b', toolMessage({ id: 'b', realID: 'row-459', seq: 459, state: 'completed' })],
            ['c', toolMessage({ id: 'c', realID: 'row-681', seq: 681, state: 'running' })],
            ['d', toolMessage({ id: 'd', realID: null, seq: 700, state: 'running' })],
            ['e', toolMessage({ id: 'e', realID: 'row-848', seq: 848, state: 'running' })],
        ]);
        // A subagent's own tool calls get a new result row, which `afterSeq` catch-up reads.
        const sidechains = new Map<string, ReducerMessage[]>([['call-a', [messages.get('e')!]]]);

        expect(collectOfflineRevisionRepairTargets({ messages, sidechains })).toEqual({
            minSeq: 477,
            messageIds: ['row-477', 'row-681'],
            messageSeqs: { 'row-477': 477, 'row-681': 681 },
        });
    });

    it('returns null when no tool is running', () => {
        const messages = new Map<string, ReducerMessage>([
            ['b', toolMessage({ id: 'b', realID: 'row-459', seq: 459, state: 'completed' })],
        ]);

        expect(collectOfflineRevisionRepairTargets({ messages, sidechains: new Map() })).toBeNull();
    });

    it('targets durable stream segments last seen while still streaming', () => {
        // The socket dropped before the segment's complete revision arrived; the next change
        // to the session replaced its hint, so `afterSeq` catch-up never reads it again.
        const messages = new Map<string, ReducerMessage>([
            ['s1', segmentMessage({ id: 's1', realID: 'seg-38', seq: 38, state: 'streaming' })],
            ['s2', segmentMessage({ id: 's2', realID: 'seg-12', seq: 12, state: 'complete' })],
            // A live-only segment has no durable row yet; `afterSeq` catch-up reads it as new.
            ['s3', segmentMessage({ id: 's3', realID: 'seg-live', seq: null, state: 'streaming' })],
            ['a', toolMessage({ id: 'a', realID: 'row-40', seq: 40, state: 'running' })],
        ]);

        expect(collectOfflineRevisionRepairTargets({ messages, sidechains: new Map() })).toEqual({
            minSeq: 38,
            messageIds: ['seg-38', 'row-40'],
            messageSeqs: { 'seg-38': 38, 'row-40': 40 },
        });
    });
});
