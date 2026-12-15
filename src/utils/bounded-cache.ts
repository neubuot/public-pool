interface Entry {
    value: unknown;
    expires: number;
    weight: number;
}

export interface BoundedCacheOptions {
    /** at most this many entries */
    maxEntries: number;
    /** at most this much in total, measured in characters of the JSON form */
    maxWeight: number;
    /** a single value above this is handed out but not kept */
    maxEntryWeight: number;
}

/** Rough size of a value: the length of its JSON form. Sets and maps (empty in JSON) count per member. */
export function weigh(value: unknown): number {
    if (value instanceof Set || value instanceof Map) {
        return value.size * 100;
    }
    return JSON.stringify(value)?.length ?? 0;
}

/**
 * Cache with a lifetime per entry and a hard limit on count and size. A crawler walking the explorer asks for
 * thousands of different keys, so "remove expired entries once there are many" is not enough: on 2026-12-13
 * answers of several megabytes each filled the process memory and the overload protection closed the stratum
 * ports. Expired entries go first, then the oldest ones.
 */
export class BoundedCache {

    private readonly entries = new Map<string, Entry>();
    private totalWeight = 0;

    constructor(private readonly options: BoundedCacheOptions) { }

    public get size(): number {
        return this.entries.size;
    }

    public get weight(): number {
        return this.totalWeight;
    }

    /** The value while it is fresh, undefined otherwise. */
    public get<T>(key: string): T | undefined {
        const entry = this.entries.get(key);
        if (entry == null) {
            return undefined;
        }
        if (entry.expires <= Date.now()) {
            this.remove(key);
            return undefined;
        }
        return entry.value as T;
    }

    public set(key: string, value: unknown, ttlMs: number): void {
        this.remove(key);
        const weight = weigh(value);
        if (weight > this.options.maxEntryWeight) {
            return;
        }
        this.entries.set(key, { value, expires: Date.now() + ttlMs, weight });
        this.totalWeight += weight;
        if (this.full()) {
            this.shrink();
        }
    }

    private full(): boolean {
        return this.entries.size > this.options.maxEntries || this.totalWeight > this.options.maxWeight;
    }

    private shrink(): void {
        const now = Date.now();
        for (const [key, entry] of this.entries) {
            if (entry.expires <= now) {
                this.remove(key);
            }
        }
        // a map iterates in insertion order, the first key is the oldest entry
        for (const key of this.entries.keys()) {
            if (!this.full()) {
                break;
            }
            this.remove(key);
        }
    }

    private remove(key: string): void {
        const entry = this.entries.get(key);
        if (entry != null) {
            this.entries.delete(key);
            this.totalWeight -= entry.weight;
        }
    }
}
