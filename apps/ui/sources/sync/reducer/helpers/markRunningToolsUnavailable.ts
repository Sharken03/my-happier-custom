import { isAsyncSubagentLaunchToolResult } from '@happier-dev/protocol';
import { isGenericSubAgentToolName, isSubAgentTranscriptToolName } from '@happier-dev/protocol/tools/v2';

import type { ReducerMessage, ReducerState } from '../reducer';
import type { ToolCall } from '../../domains/messages/messageTypes';

function readObject(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function readStringField(value: unknown, key: string): string | null {
    const record = readObject(value);
    const field = record?.[key];
    return typeof field === 'string' && field.trim().length > 0 ? field.trim() : null;
}

function collectSubagentSidechainIds(params: Readonly<{
    tool: ToolCall;
    messageId?: string | null;
}>): string[] {
    const ids = new Set<string>();
    const add = (value: string | null | undefined) => {
        const trimmed = typeof value === 'string' ? value.trim() : '';
        if (trimmed.length > 0) {
            ids.add(trimmed);
        }
    };

    add(params.tool.id);
    add(params.messageId);
    add(readStringField(params.tool.input, 'sidechainId'));
    add(readStringField(params.tool.input, 'callId'));
    add(readStringField(params.tool.result, 'sidechainId'));
    add(readStringField(params.tool.result, 'callId'));

    return Array.from(ids);
}

/**
 * Latest instant at which a subagent tool-call's linked sidechain produced a message, or `null`
 * when the row is not a subagent tool-call or its sidechain never spoke. A sidechain that has
 * spoken is why the ordinary sweep leaves the row alone: it looked alive.
 */
function readLatestLinkedSubagentSidechainActivityAt(params: Readonly<{
    state: ReducerState;
    messageId: string;
    tool: ToolCall;
}>): number | null {
    if (!isSubAgentTranscriptToolName(params.tool.name)) return null;

    let latest: number | null = null;
    for (const id of collectSubagentSidechainIds(params)) {
        const chain = params.state.sidechains.get(id);
        if (!chain) continue;
        for (const message of chain) {
            const createdAt = message.createdAt;
            if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) continue;
            if (latest === null || createdAt > latest) latest = createdAt;
        }
    }

    return latest;
}

/**
 * A subagent launch that was only ACKNOWLEDGED, which nothing has superseded yet.
 *
 * Claude launches its generic subagent tool asynchronously, so the launching call completes within
 * milliseconds while the agent runs on for as long as its work takes. Reading that acknowledgement
 * as an answer is what drew live agents as finished, and the fix — treating it as a start — moved
 * the row OUT of this sweep, which only ever looked at `running` calls. The agent is a child of the
 * session process, so once that process is gone the agent is gone with it. A pi-subagents run
 * gets its result from the session process, so without that process no result comes. Without this
 * sweep, a dead session left every plain subagent it launched presenting as work in progress,
 * permanently.
 *
 * Bounded twice, so the sweep cannot widen: only the generic subagent tools, and only while the
 * recorded result is still the acknowledgement. A real result is never overwritten, and an
 * execution run (`SubAgentRun`) is never touched — its authority is the run record, and the
 * ambiguous reading `deriveTranscriptExecutionRunStatus` gives it is what keeps it resumable.
 */
function isUnsupersededAsyncSubagentLaunch(tool: ToolCall): boolean {
    if (tool.state !== 'completed') return false;
    if (!isGenericSubAgentToolName(tool.name)) return false;
    return isAsyncSubagentLaunchToolResult(tool.result);
}

function closeRunningTool(params: Readonly<{
    state: ReducerState;
    messageId: string;
    message: ReducerMessage;
    completedAt: number;
    ownerProcessEnded: boolean;
    changed: Set<string>;
}>): void {
    const { messageId, message, completedAt } = params;
    const tool = message.tool;
    if (!tool) return;
    // An acknowledged async launch is swept only by owner death. A turn ending is not the
    // process ending, and an async agent legitimately outlives the turn that launched it.
    const isAcknowledgedAsyncLaunch = params.ownerProcessEnded
        && isUnsupersededAsyncSubagentLaunch(tool);
    if (tool.state !== 'running' && !isAcknowledgedAsyncLaunch) return;
    // `startedAt` guards a call we never saw begin; an acknowledged launch is proof it began.
    if (!isAcknowledgedAsyncLaunch && tool.startedAt === null) return;
    if (tool.createdAt > completedAt) return;

    const sidechainActivityAt = readLatestLinkedSubagentSidechainActivityAt({
        state: params.state,
        messageId,
        tool,
    });
    if (sidechainActivityAt !== null) {
        if (!params.ownerProcessEnded) return;
        if (sidechainActivityAt > completedAt) return;
    }

    tool.state = 'unavailable';
    tool.completedAt = completedAt;
    params.changed.add(messageId);
}

export function markRunningToolsUnavailable(params: Readonly<{
    state: ReducerState;
    completedAt: number;
    changed: Set<string>;
    /**
     * Set when the sweep is triggered by the session process that owned these tool calls being
     * gone, rather than by a turn boundary. Subagent sidechains run inside that process, so a
     * sidechain that once looked alive is no longer evidence of life — unless it spoke after the
     * instant we last saw the process, which would mean that instant is stale rather than final.
     */
    ownerProcessEnded?: boolean;
}>): void {
    const completedAt = Math.trunc(params.completedAt);
    if (!Number.isFinite(completedAt)) return;

    for (const [messageId, message] of params.state.messages.entries()) {
        closeRunningTool({
            state: params.state,
            messageId,
            message,
            completedAt,
            ownerProcessEnded: params.ownerProcessEnded === true,
            changed: params.changed,
        });
    }
}

/**
 * Records the instant a turn ended (a ready event or a terminal task lifecycle event), so a call
 * that arrives later from an older history page can still be closed by it.
 */
export function recordTurnEnd(state: ReducerState, endedAt: number): void {
    const at = Math.trunc(endedAt);
    if (!Number.isFinite(at)) return;
    const ends = state.turnEndedAtMs ?? (state.turnEndedAtMs = []);
    let index = ends.length;
    while (index > 0 && ends[index - 1]! > at) index -= 1;
    if (ends[index - 1] === at) return;
    ends.splice(index, 0, at);
}

/**
 * Closes the running calls among `messageIds` that a recorded turn end already passed.
 *
 * The app applies history newest page first, so a turn end is often applied before the older
 * page that holds its calls. The sweep at the turn end saw none of them, and nothing else closes
 * them. Each call closes at the first turn end after it started, the instant the sweep uses when
 * the rows arrive in order.
 */
export function closeRunningToolsPassedByRecordedTurnEnds(params: Readonly<{
    state: ReducerState;
    messageIds: Iterable<string>;
    changed: Set<string>;
}>): void {
    const ends = params.state.turnEndedAtMs;
    if (!ends || ends.length === 0) return;
    for (const messageId of Array.from(params.messageIds)) {
        const message = params.state.messages.get(messageId);
        const createdAt = message?.tool?.state === 'running' ? message.tool.createdAt : null;
        if (!message || createdAt === null) continue;
        let low = 0;
        let high = ends.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (ends[middle]! < createdAt) low = middle + 1;
            else high = middle;
        }
        if (low === ends.length) continue;
        closeRunningTool({
            state: params.state,
            messageId,
            message,
            completedAt: ends[low]!,
            ownerProcessEnded: false,
            changed: params.changed,
        });
    }
}
