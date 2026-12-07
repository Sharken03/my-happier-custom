import { log } from '@/log';
import { readRegisteredStorageState } from '@/sync/domains/state/storageStateReaderBridge';

/**
 * Dev-mode trace of the paths that merge live stream segments with durable transcript rows.
 * Enabled only by the existing `devModeEnabled` local setting (not by `__DEV__`); read it in Dev > Logs.
 * Fields carry ids, lengths and timestamps only, never message text.
 */
export function isTranscriptMergeTraceEnabled(): boolean {
    try {
        return readRegisteredStorageState()?.localSettings.devModeEnabled === true;
    } catch {
        return false;
    }
}

export function traceTranscriptMerge(event: string, fields: () => Readonly<Record<string, unknown>>): void {
    if (!isTranscriptMergeTraceEnabled()) return;
    let payload: string;
    try {
        payload = JSON.stringify(fields());
    } catch {
        payload = '{}';
    }
    log.log(`[transcript-merge] ${new Date().toISOString()} ${event} ${payload}`);
}
