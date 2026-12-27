import { areSessionValuesDeepEqual } from '../../domains/session/areSessionValuesDeepEqual';
import type { Session } from '../../domains/state/storageTypes';

export function areStoredSessionsEqual(
    previous: Session | undefined,
    next: Session,
): boolean {
    if (!previous) return false;

    const activeAtMatches =
        previous.activeAt === next.activeAt
        || (
            previous.active === true
            && next.active === true
            && previous.presence === 'online'
            && next.presence === 'online'
        );

    return previous.id === next.id
        && (previous.serverId ?? null) === (next.serverId ?? null)
        && previous.seq === next.seq
        && (previous.encryptionMode ?? null) === (next.encryptionMode ?? null)
        && previous.createdAt === next.createdAt
        && previous.updatedAt === next.updatedAt
        && previous.active === next.active
        && activeAtMatches
        && (previous.archivedAt ?? null) === (next.archivedAt ?? null)
        && (previous.cloudCopyLeftAt ?? null) === (next.cloudCopyLeftAt ?? null)
        && (previous.pendingVersion ?? null) === (next.pendingVersion ?? null)
        && (previous.pendingCount ?? null) === (next.pendingCount ?? null)
        && (previous.pendingBlockedCount ?? null) === (next.pendingBlockedCount ?? null)
        && (previous.lastViewedSessionSeq ?? null) === (next.lastViewedSessionSeq ?? null)
        && (previous.pendingPermissionRequestCount ?? null) === (next.pendingPermissionRequestCount ?? null)
        && (previous.pendingUserActionRequestCount ?? null) === (next.pendingUserActionRequestCount ?? null)
        && (previous.pendingRequestObservedAt ?? null) === (next.pendingRequestObservedAt ?? null)
        && (previous.latestTurnId ?? null) === (next.latestTurnId ?? null)
        && (previous.latestTurnStatus ?? null) === (next.latestTurnStatus ?? null)
        && (previous.latestTurnStatusObservedAt ?? null) === (next.latestTurnStatusObservedAt ?? null)
        && (previous.runtimeActivityState ?? null) === (next.runtimeActivityState ?? null)
        && (previous.runtimeActivityActiveCount ?? null) === (next.runtimeActivityActiveCount ?? null)
        && (previous.runtimeActivityObservedAt ?? null) === (next.runtimeActivityObservedAt ?? null)
        && (previous.runtimeActivityRevision ?? null) === (next.runtimeActivityRevision ?? null)
        && areSessionValuesDeepEqual(previous.lastRuntimeIssue ?? null, next.lastRuntimeIssue ?? null)
        && areSessionValuesDeepEqual(previous.rollbackEligibleTurnStarts ?? null, next.rollbackEligibleTurnStarts ?? null)
        && areSessionValuesDeepEqual(previous.sessionTurns ?? null, next.sessionTurns ?? null)
        && (previous.latestReadyEventSeq ?? null) === (next.latestReadyEventSeq ?? null)
        && (previous.latestReadyEventAt ?? null) === (next.latestReadyEventAt ?? null)
        && previous.metadataVersion === next.metadataVersion
        && previous.agentStateVersion === next.agentStateVersion
        && previous.thinking === next.thinking
        && previous.thinkingAt === next.thinkingAt
        && previous.presence === next.presence
        && (previous.optimisticThinkingAt ?? null) === (next.optimisticThinkingAt ?? null)
        && (previous.resumingAt ?? null) === (next.resumingAt ?? null)
        && (previous.thinkingGraceUntil ?? null) === (next.thinkingGraceUntil ?? null)
        && (previous.permissionMode ?? null) === (next.permissionMode ?? null)
        && (previous.permissionModeUpdatedAt ?? null) === (next.permissionModeUpdatedAt ?? null)
        && (previous.modelMode ?? null) === (next.modelMode ?? null)
        && (previous.modelModeUpdatedAt ?? null) === (next.modelModeUpdatedAt ?? null)
        && (previous.owner ?? null) === (next.owner ?? null)
        && (previous.accessLevel ?? null) === (next.accessLevel ?? null)
        && (previous.canApprovePermissions ?? null) === (next.canApprovePermissions ?? null)
        && areSessionValuesDeepEqual(previous.metadata, next.metadata)
        && areSessionValuesDeepEqual(previous.agentState, next.agentState)
        && areSessionValuesDeepEqual(previous.todos ?? null, next.todos ?? null)
        && areSessionValuesDeepEqual(previous.latestUsage ?? null, next.latestUsage ?? null)
        && areSessionValuesDeepEqual(previous.ownerProfile ?? null, next.ownerProfile ?? null);
}
