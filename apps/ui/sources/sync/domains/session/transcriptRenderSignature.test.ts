import { describe, expect, it } from 'vitest';

import type { Session } from '@/sync/domains/state/storageTypes';
import { areSessionsTranscriptRenderEqual, buildSessionTranscriptRenderSignature } from './transcriptRenderSignature';

const baseSession = {
    id: 'session-1',
    seq: 1,
    createdAt: 1,
    updatedAt: 1,
    active: true,
    activeAt: 1,
    metadata: { path: '/repo', host: 'host.local', machineId: 'machine-1' },
    metadataVersion: 1,
    agentState: null,
    agentStateVersion: 1,
    thinking: false,
    thinkingAt: 1,
    presence: 'online',
} satisfies Session;

describe('buildSessionTranscriptRenderSignature', () => {
    it('ignores session churn that does not affect transcript rendering', () => {
        const signature = buildSessionTranscriptRenderSignature(baseSession);

        expect(buildSessionTranscriptRenderSignature({
            ...baseSession,
            updatedAt: 2,
            activeAt: 2,
            thinkingAt: 2,
            meaningfulActivityAt: 2,
            pendingCount: 1,
            pendingVersion: 2,
            latestUsage: {
                inputTokens: 1,
                outputTokens: 1,
                cacheCreation: 0,
                cacheRead: 0,
                contextSize: 2,
                timestamp: 2,
            },
        })).toBe(signature);
    });

    it('includes the transcript sequence cursor so parent-driven transcript updates render', () => {
        expect(buildSessionTranscriptRenderSignature({
            ...baseSession,
            seq: 2,
        })).not.toBe(buildSessionTranscriptRenderSignature(baseSession));
    });

    it('includes transcript-visible session fields', () => {
        expect(buildSessionTranscriptRenderSignature({
            ...baseSession,
            active: false,
        })).not.toBe(buildSessionTranscriptRenderSignature(baseSession));
    });

    it('treats future session fields as relevant by default', () => {
        const sessionWithFutureField: Session & { futureTranscriptRenderVersion: number } = {
            ...baseSession,
            updatedAt: 2,
            futureTranscriptRenderVersion: 1,
        };

        expect(buildSessionTranscriptRenderSignature(sessionWithFutureField))
            .not.toBe(buildSessionTranscriptRenderSignature(baseSession));
    });
});

describe('areSessionsTranscriptRenderEqual', () => {
    const variants: Array<[string, Session]> = [
        ['same content', structuredClone(baseSession)],
        ['ignored churn', { ...baseSession, updatedAt: 9, activeAt: 9, pendingCount: 2 }],
        ['new sequence', { ...baseSession, seq: 2 }],
        ['inactive', { ...baseSession, active: false }],
        ['new metadata version', { ...baseSession, metadataVersion: 2 }],
        ['new host', { ...baseSession, metadata: { ...baseSession.metadata, host: 'other' } }],
        ['read state only', { ...baseSession, metadata: { ...baseSession.metadata, readStateV1: { v: 1, sessionSeq: 3, pendingActivityAt: 0, updatedAt: 1 } } }],
        ['no metadata', { ...baseSession, metadata: null }],
        ['undefined field', { ...baseSession, accessLevel: undefined }],
        ['null field', { ...baseSession, archivedAt: null }],
        ['agent state', { ...baseSession, agentState: { controlledByUser: true } }],
    ];

    it.each(variants)('agrees with the render signature: %s', (_name, variant) => {
        const expected = buildSessionTranscriptRenderSignature(baseSession) === buildSessionTranscriptRenderSignature(variant);
        expect(areSessionsTranscriptRenderEqual(baseSession, variant)).toBe(expected);
        expect(areSessionsTranscriptRenderEqual(variant, baseSession)).toBe(expected);
    });
});
