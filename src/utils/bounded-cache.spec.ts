import { BoundedCache, weigh } from './bounded-cache';

describe('BoundedCache', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const make = (overrides = {}) => new BoundedCache({ maxEntries: 100, maxWeight: 1000, maxEntryWeight: 500, ...overrides });

    it('hands out fresh values and forgets expired ones', () => {
        const cache = make();
        cache.set('a', { n: 1 }, 1000);
        expect(cache.get('a')).toEqual({ n: 1 });
        jest.advanceTimersByTime(1001);
        expect(cache.get('a')).toBeUndefined();
        expect(cache.size).toBe(0);
        expect(cache.weight).toBe(0);
    });

    it('never holds more than the weight limit, the oldest entries go first', () => {
        const cache = make();
        for (let i = 0; i < 200; i++) {
            cache.set(`key${i}`, 'x'.repeat(98), 60_000);
            expect(cache.weight).toBeLessThanOrEqual(1000);
        }
        expect(cache.size).toBe(10);
        expect(cache.get('key199')).toBeDefined();
        expect(cache.get('key0')).toBeUndefined();
    });

    it('never holds more entries than allowed', () => {
        const cache = make({ maxEntries: 3 });
        ['a', 'b', 'c', 'd'].forEach(key => cache.set(key, 1, 60_000));
        expect(cache.size).toBe(3);
        expect(cache.get('a')).toBeUndefined();
        expect(cache.get('d')).toBe(1);
    });

    it('drops expired entries before fresh older ones', () => {
        const cache = make({ maxEntries: 2 });
        cache.set('long', 1, 60_000);
        cache.set('short', 2, 10);
        jest.advanceTimersByTime(20);
        cache.set('new', 3, 60_000);
        expect(cache.get('long')).toBe(1);
        expect(cache.get('new')).toBe(3);
    });

    it('does not keep a single oversized value and forgets the one it replaces', () => {
        const cache = make();
        cache.set('a', 'small', 60_000);
        cache.set('a', 'x'.repeat(600), 60_000);
        expect(cache.get('a')).toBeUndefined();
        expect(cache.weight).toBe(0);
    });

    it('keeps the weight right when a key is written again', () => {
        const cache = make();
        cache.set('a', 'x'.repeat(98), 60_000);
        cache.set('a', 'x'.repeat(48), 60_000);
        expect(cache.weight).toBe(50);
        expect(cache.size).toBe(1);
    });

    it('weighs sets by their members and copes with undefined', () => {
        expect(weigh(new Set(['a', 'b']))).toBe(200);
        expect(weigh(undefined)).toBe(0);
    });
});
