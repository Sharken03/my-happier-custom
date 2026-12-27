function arePlainObjectValuesEqual(
    previous: Record<string, unknown>,
    next: Record<string, unknown>,
): boolean {
    const previousKeys = Object.keys(previous);
    const nextKeys = Object.keys(next);
    if (previousKeys.length !== nextKeys.length) return false;

    for (const key of previousKeys) {
        if (!(key in next)) return false;
        if (!areSessionValuesDeepEqual(previous[key], next[key])) return false;
    }

    return true;
}

/**
 * Deep value equality for small Session-owned values (latestUsage, todos, ...).
 * Used by session writers to avoid producing a new Session identity when a
 * derived value is value-identical to what the session already holds.
 */
export function areSessionValuesDeepEqual(previous: unknown, next: unknown): boolean {
    if (previous === next) return true;
    if (previous == null || next == null) return previous === next;

    if (Array.isArray(previous) || Array.isArray(next)) {
        if (!Array.isArray(previous) || !Array.isArray(next)) return false;
        if (previous.length !== next.length) return false;
        for (let index = 0; index < previous.length; index += 1) {
            if (!areSessionValuesDeepEqual(previous[index], next[index])) return false;
        }
        return true;
    }

    if (typeof previous === 'object' || typeof next === 'object') {
        if (typeof previous !== 'object' || typeof next !== 'object') return false;
        return arePlainObjectValuesEqual(
            previous as Record<string, unknown>,
            next as Record<string, unknown>,
        );
    }

    return false;
}
