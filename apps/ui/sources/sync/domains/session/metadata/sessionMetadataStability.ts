import type { Metadata } from '@/sync/domains/state/storageTypes';
import { areSessionValuesDeepEqual } from '@/sync/domains/session/areSessionValuesDeepEqual';

const METADATA_TIMESTAMP_ONLY_KEYS = new Set([
    'readStateV1',
]);

const METADATA_NESTED_FRESHNESS_RECORD_KEYS = new Set([
    'summary',
    'acpSessionModesV1',
    'sessionModesV1',
    'acpSessionModelsV1',
    'sessionModelsV1',
    'sessionAppliedModelV1',
    'acpConfigOptionsV1',
    'sessionConfigOptionsV1',
    'acpConfiguredBackendV1',
]);

const UPDATED_AT_KEY = new Set(['updatedAt']);

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function omitRecordKeys(value: unknown, keysToOmit: ReadonlySet<string>): unknown {
    if (!isRecord(value)) return value;
    const next: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
        if (keysToOmit.has(key)) continue;
        next[key] = value[key];
    }
    return next;
}

export function buildSessionMetadataStabilitySignatureValue(
    metadata: Metadata | null | undefined,
): unknown {
    if (!metadata) return null;
    const record = metadata as Record<string, unknown>;
    const next: Record<string, unknown> = {};

    for (const key of Object.keys(record)) {
        if (METADATA_TIMESTAMP_ONLY_KEYS.has(key)) {
            continue;
        }
        const value = record[key];
        next[key] = METADATA_NESTED_FRESHNESS_RECORD_KEYS.has(key)
            ? omitRecordKeys(value, UPDATED_AT_KEY)
            : value;
    }

    return next;
}

function sortJsonValue(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(sortJsonValue);
    }
    if (!isRecord(value)) {
        return value;
    }

    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
        sorted[key] = sortJsonValue(value[key]);
    }
    return sorted;
}

export function buildStableJsonSignature(value: unknown): string {
    try {
        return JSON.stringify(sortJsonValue(value ?? null)) ?? 'null';
    } catch {
        return String(value);
    }
}

// Metadata objects are replaced, not mutated, so one signature per object is safe to reuse.
const sessionMetadataStabilitySignatureByObject = new WeakMap<object, string>();

export function buildSessionMetadataStabilitySignature(metadata: Metadata | null | undefined): string {
    if (!metadata || typeof metadata !== 'object') {
        return buildStableJsonSignature(buildSessionMetadataStabilitySignatureValue(metadata));
    }
    const cached = sessionMetadataStabilitySignatureByObject.get(metadata);
    if (cached !== undefined) return cached;
    const signature = buildStableJsonSignature(buildSessionMetadataStabilitySignatureValue(metadata));
    sessionMetadataStabilitySignatureByObject.set(metadata, signature);
    return signature;
}

function signatureOfMetadataEntry(key: string, value: unknown): string {
    return buildStableJsonSignature(
        METADATA_NESTED_FRESHNESS_RECORD_KEYS.has(key) ? omitRecordKeys(value, UPDATED_AT_KEY) : value,
    );
}

/**
 * Same result as comparing `buildSessionMetadataStabilitySignature` of both sides, but it only
 * serializes the entries whose references differ. A streaming update usually changes one entry.
 */
export function areSessionMetadataStabilityEqual(
    prev: Metadata | null | undefined,
    next: Metadata | null | undefined,
): boolean {
    if (prev === next) return true;
    if (!prev || !next) return !prev && !next;
    const a = prev as Record<string, unknown>;
    const b = next as Record<string, unknown>;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
        if (METADATA_TIMESTAMP_ONLY_KEYS.has(key)) continue;
        const left = a[key];
        const right = b[key];
        if (left === right) continue;
        // JSON drops undefined entries but keeps null ones.
        if ((left === undefined) !== (right === undefined)) return false;
        if (signatureOfMetadataEntry(key, left) !== signatureOfMetadataEntry(key, right)) return false;
    }
    return true;
}

/**
 * Each metadata update decrypts to all-new objects, also for the entries that did not change (the
 * model list alone can be tens of KB). Keeping the previous object for each equal entry lets every
 * later comparison stop at a reference check. Returns `previous` itself when nothing changed.
 */
export function reuseUnchangedSessionMetadataEntries<T extends Metadata | null | undefined>(previous: T, next: T): T {
    if (previous === next || !previous || !next) return next;
    const before = previous as Record<string, unknown>;
    const after = next as Record<string, unknown>;
    const keys = Object.keys(after);
    let changed = keys.length !== Object.keys(before).length;
    const reconciled: Record<string, unknown> = {};
    for (const key of keys) {
        const same = Object.prototype.hasOwnProperty.call(before, key)
            && areSessionValuesDeepEqual(before[key], after[key]);
        reconciled[key] = same ? before[key] : after[key];
        if (!same) changed = true;
    }
    return changed ? reconciled as T : previous;
}

const signatureByMetadataEntry = new WeakMap<object, string>();

/** Signature of the complete metadata, `updatedAt` fields included. Entries are cached by reference. */
export function buildFullSessionMetadataSignature(metadata: Metadata | null | undefined): string {
    if (!metadata) return 'null';
    const record = metadata as Record<string, unknown>;
    // JSON drops undefined entries.
    return Object.keys(record).filter((key) => record[key] !== undefined).sort().map((key) => {
        const value = record[key];
        if (value === null || typeof value !== 'object') return `${key}:${buildStableJsonSignature(value)}`;
        let signature = signatureByMetadataEntry.get(value);
        if (signature === undefined) {
            signature = buildStableJsonSignature(value);
            signatureByMetadataEntry.set(value, signature);
        }
        return `${key}:${signature}`;
    }).join('\u001e');
}
