/**
 * Parse a comma-separated list of positive integer user ids from a URL query
 * param value (e.g. the `?owner=1,2,3` / `?users=1,2,3` filters the admin USERS
 * tab passes to the TASKS / PROJECTS tabs). Non-numeric or non-positive entries
 * are dropped, and duplicates are removed.
 */
export function parseUserIdsParam(raw: string | null): number[] {
    if (!raw) return [];
    const ids = raw
        .split(",")
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
    return Array.from(new Set(ids));
}

/**
 * Parse the organisation names the admin ORGANISATIONS tab passes to the USERS
 * tab (`?organisation=["LOV","IMEV"]`, a JSON array since names may hold commas).
 * Anything else gives no name.
 */
export function parseOrganisationsParam(raw: string | null): string[] {
    if (!raw) return [];
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return Array.from(new Set(parsed.filter((name): name is string => typeof name === "string" && name.trim() !== "")));
    } catch {
        return [];
    }
}
