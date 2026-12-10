import type { ApiMessage } from '@/sync/api/types/apiTypes';
import type { DecryptedMessage, Session } from '@/sync/domains/state/storageTypes';
import type { SessionMessageRole } from '@happier-dev/protocol';
import { readStoredSessionMessage } from '@/sync/runtime/readStoredSessionContent';
import { markStreamingMessagesAppliedForSessionUiTelemetry } from '@/sync/runtime/performance/sessionUiTelemetry';
import { syncPerformanceTelemetry } from '@/sync/runtime/syncPerformanceTelemetry';
import { normalizeRawMessage, type NormalizedMessage } from '@/sync/typesRaw';
import { traceTranscriptMerge } from '@/sync/domains/session/realtime/transcriptMergeTrace';
import { isLegacyMemoryArtifactTranscriptRow } from './legacyMemoryArtifactTranscriptRows';
import {
    applyTranscriptStreamSegmentDelta,
    evictTranscriptStreamSegmentAssembly,
    isTranscriptStreamSegmentAssemblyReady,
    noteTranscriptStreamSegmentSnapshot,
    readTranscriptStreamSegmentText,
    withTranscriptStreamSegmentText,
} from './transcriptStreamSegmentAssembly';

export type TranscriptStreamSegmentSessionMessageEncryption = {
    decryptMessage: (message: ApiMessage) => Promise<DecryptedMessage | null>;
};

export type TranscriptStreamSegmentEphemeralUpdate = Readonly<{
    type: 'transcript-stream-segment';
    sessionId: string;
    message: Readonly<{
        localId: string;
        sidechainId?: string | null;
        messageRole?: SessionMessageRole | null;
        content: ApiMessage['content'];
        /** Live-stream tick this snapshot corresponds to (delta-chaining checkpoint anchor). */
        tick?: number | null;
        createdAt: number;
        updatedAt: number;
    }>;
}>;

export type TranscriptStreamSegmentDeltaEphemeralUpdate = Readonly<{
    type: 'transcript-stream-segment-delta';
    sessionId: string;
    message: Readonly<{
        localId: string;
        sidechainId?: string | null;
        messageRole?: SessionMessageRole | null;
        /** Envelope carrying ONLY the text appended since the previous live emission. */
        content: ApiMessage['content'];
        tick: number;
        baseLength: number;
        createdAt: number;
        updatedAt: number;
    }>;
}>;

export type AnyTranscriptStreamSegmentEphemeralUpdate =
    | TranscriptStreamSegmentEphemeralUpdate
    | TranscriptStreamSegmentDeltaEphemeralUpdate;

type TranscriptStreamSegmentTelemetryFields = Readonly<{
    encrypted: number;
    plain: number;
    activeViewingSession: number;
    backgroundSession: number;
}>;

type HandleTranscriptStreamSegmentEphemeralUpdateParams = Readonly<{
    update: AnyTranscriptStreamSegmentEphemeralUpdate;
    getSessionEncryption: (sessionId: string) => TranscriptStreamSegmentSessionMessageEncryption | null;
    getSession: (sessionId: string) => Session | undefined;
    applyMessages: (sessionId: string, messages: NormalizedMessage[]) => void;
    isSessionActivelyViewed?: (sessionId: string) => boolean;
    skipWhenHidden?: boolean;
}>;

async function applyTranscriptStreamSegmentEphemeralUpdate(
    params: HandleTranscriptStreamSegmentEphemeralUpdateParams,
    telemetryFields?: TranscriptStreamSegmentTelemetryFields,
): Promise<void> {
    const { update, getSessionEncryption, getSession, applyMessages } = params;
    const sessionId = update.sessionId;
    const isDelta = update.type === 'transcript-stream-segment-delta';
    const traceDrop = (reason: string) => traceTranscriptMerge('live-drop', () => ({
        reason,
        sessionId,
        localId: update.message.localId,
        type: update.type,
        tick: typeof update.message.tick === 'number' ? update.message.tick : null,
    }));
    const session = getSession(sessionId);
    if (!session) {
        traceDrop('no-session');
        return;
    }

    // Deltas can only be chained onto known, in-sync assembly state. Check before decrypting so
    // undecodable deltas cost nothing; the next full-snapshot checkpoint resyncs the segment.
    if (isDelta && !isTranscriptStreamSegmentAssemblyReady(sessionId, update.message.localId)) {
        if (telemetryFields) {
            syncPerformanceTelemetry.count('sync.sessions.socket.transcriptStreamSegmentDelta.droppedUnchained', telemetryFields);
        }
        traceDrop('delta-assembly-not-ready');
        return;
    }

    const expectsEncryptedMessages = session.encryptionMode !== 'plain';
    const encryption = expectsEncryptedMessages ? getSessionEncryption(sessionId) : null;
    if (!encryption && expectsEncryptedMessages) {
        traceDrop('no-encryption');
        return;
    }

    const readMessage = () => readStoredSessionMessage({
        message: {
            id: update.message.localId,
            seq: 0,
            localId: update.message.localId,
            ...(typeof update.message.sidechainId === 'string' ? { sidechainId: update.message.sidechainId } : {}),
            ...(update.message.messageRole !== undefined ? { messageRole: update.message.messageRole } : {}),
            content: update.message.content,
            createdAt: update.message.createdAt,
            updatedAt: update.message.updatedAt,
        },
        decryptMessage: encryption ? (message) => encryption.decryptMessage(message) : undefined,
    });

    const decrypted = telemetryFields
        ? await syncPerformanceTelemetry.measureAsync(
            'sync.sessions.socket.transcriptStreamSegment.readMessage',
            telemetryFields,
            readMessage,
        )
        : await readMessage();
    if (!decrypted) {
        traceDrop('decrypt-failed');
        return;
    }
    if (!getSession(sessionId)) {
        traceDrop('session-gone-after-decrypt');
        return;
    }
    if (isLegacyMemoryArtifactTranscriptRow(decrypted)) {
        return;
    }

    let contentForNormalize = decrypted.content;
    if (update.type === 'transcript-stream-segment-delta') {
        const deltaText = readTranscriptStreamSegmentText(decrypted.content);
        if (deltaText === null) {
            // A delta that does not carry chainable text cannot be reconstructed; wait for the
            // next full snapshot instead of guessing.
            evictTranscriptStreamSegmentAssembly(sessionId, update.message.localId);
            traceDrop('delta-without-text');
            return;
        }
        const assembledText = applyTranscriptStreamSegmentDelta({
            sessionId,
            localId: update.message.localId,
            deltaText,
            tick: update.message.tick,
            baseLength: update.message.baseLength,
        });
        if (assembledText === null) {
            if (telemetryFields) {
                syncPerformanceTelemetry.count('sync.sessions.socket.transcriptStreamSegmentDelta.droppedUnchained', telemetryFields);
            }
            traceDrop('delta-unchained');
            return;
        }
        const patched = decrypted.content
            ? withTranscriptStreamSegmentText(decrypted.content, assembledText)
            : null;
        if (!patched) {
            evictTranscriptStreamSegmentAssembly(sessionId, update.message.localId);
            traceDrop('delta-patch-failed');
            return;
        }
        contentForNormalize = patched;
    } else {
        noteTranscriptStreamSegmentSnapshot({
            sessionId,
            localId: update.message.localId,
            record: decrypted.content,
            tick: typeof update.message.tick === 'number' ? update.message.tick : null,
        });
    }

    const normalizeMessage = () => normalizeRawMessage(
        update.message.localId,
        decrypted.localId,
        decrypted.createdAt,
        contentForNormalize,
        { messageRole: decrypted.messageRole ?? undefined },
    );

    const normalized = telemetryFields
        ? syncPerformanceTelemetry.measure(
            'sync.sessions.socket.transcriptStreamSegment.normalize',
            telemetryFields,
            normalizeMessage,
        )
        : normalizeMessage();
    if (!normalized) {
        traceDrop('normalize-failed');
        return;
    }

    applyMessages(sessionId, [normalized]);
    markStreamingMessagesAppliedForSessionUiTelemetry({
        sessionId,
        messages: [normalized],
        source: 'transcriptStreamSegment',
    });
    if (telemetryFields) {
        syncPerformanceTelemetry.count('sync.sessions.socket.transcriptStreamSegment.apply', {
            ...telemetryFields,
            normalized: 1,
        });
    }
}

export async function handleTranscriptStreamSegmentEphemeralUpdate(
    params: HandleTranscriptStreamSegmentEphemeralUpdateParams,
): Promise<void> {
    const { update } = params;
    const hasVisibilitySignal = typeof params.isSessionActivelyViewed === 'function';
    const sessionActivelyViewed = params.isSessionActivelyViewed?.(update.sessionId) === true;
    const shouldSkipHidden = params.skipWhenHidden === true && hasVisibilitySignal && !sessionActivelyViewed;
    // A hidden session skips every live delta; trace only its terminal snapshot to keep the log usable.
    if (shouldSkipHidden && update.type !== 'transcript-stream-segment-delta') {
        traceTranscriptMerge('live-drop', () => ({
            reason: 'session-hidden',
            sessionId: update.sessionId,
            localId: update.message.localId,
            type: update.type,
        }));
    }
    if (!syncPerformanceTelemetry.isEnabled()) {
        if (shouldSkipHidden) {
            return;
        }
        return applyTranscriptStreamSegmentEphemeralUpdate(params);
    }

    const telemetryFields = {
        encrypted: update.message.content?.t === 'encrypted' ? 1 : 0,
        plain: update.message.content?.t === 'plain' ? 1 : 0,
        activeViewingSession: sessionActivelyViewed ? 1 : 0,
        backgroundSession: hasVisibilitySignal && !sessionActivelyViewed ? 1 : 0,
    };

    if (shouldSkipHidden) {
        return syncPerformanceTelemetry.measureAsync(
            'sync.sessions.socket.transcriptStreamSegment',
            { ...telemetryFields, skippedHidden: 1 },
            async () => {},
        );
    }

    return syncPerformanceTelemetry.measureAsync(
        'sync.sessions.socket.transcriptStreamSegment',
        telemetryFields,
        () => applyTranscriptStreamSegmentEphemeralUpdate(params, telemetryFields),
    );
}
