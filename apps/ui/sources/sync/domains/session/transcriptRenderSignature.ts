import type { Session } from '@/sync/domains/state/storageTypes';
import {
    areSessionMetadataStabilityEqual,
    buildSessionMetadataStabilitySignatureValue,
    buildStableJsonSignature,
} from '@/sync/domains/session/metadata/sessionMetadataStability';

const TRANSCRIPT_RENDER_IRRELEVANT_SESSION_KEYS = new Set<string>([
    'updatedAt',
    'activeAt',
    'thinkingAt',
    'latestTurnStatus',
    'latestTurnStatusObservedAt',
    'meaningfulActivityAt',
    'latestReadyEventAt',
    'latestUsage',
    'pendingVersion',
    'pendingCount',
    'agentStateVersion',
    'pendingPermissionRequestCount',
    'pendingUserActionRequestCount',
    'lastRuntimeIssue',
]);

export function buildSessionTranscriptRenderSignature(session: Session): string {
    const signaturePayload: Record<string, unknown> = {};
    for (const key of Object.keys(session).sort()) {
        if (TRANSCRIPT_RENDER_IRRELEVANT_SESSION_KEYS.has(key)) continue;
        signaturePayload[key] = key === 'metadata'
            ? buildSessionMetadataStabilitySignatureValue(session.metadata ?? null)
            : session[key as keyof Session];
    }
    return buildStableJsonSignature(signaturePayload);
}

/** Same result as comparing both render signatures, but it serializes only the fields that differ by reference. */
export function areSessionsTranscriptRenderEqual(left: Session, right: Session): boolean {
    if (left === right) return true;
    const a = left as unknown as Record<string, unknown>;
    const b = right as unknown as Record<string, unknown>;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (TRANSCRIPT_RENDER_IRRELEVANT_SESSION_KEYS.has(key)) continue;
        if (key === 'metadata') {
            // The signature writes missing metadata as null.
            if (key in a !== key in b) return false;
            if (!areSessionMetadataStabilityEqual(left.metadata, right.metadata)) return false;
            continue;
        }
        const before = a[key];
        const after = b[key];
        if (before === after) continue;
        // JSON drops undefined fields but keeps null ones.
        if ((before === undefined) !== (after === undefined)) return false;
        if (buildStableJsonSignature(before) !== buildStableJsonSignature(after)) return false;
    }
    return true;
}
