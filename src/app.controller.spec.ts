import { AppController } from './app.controller';

describe('AppController health', () => {

    function build(listeners: { port: number, tls: boolean, listening: boolean, paused: boolean }[], startedMsAgo = 10 * 60 * 1000) {
        const controller = new AppController(
            { get: async () => undefined, set: async () => undefined } as any,
            { getUserAgents: async () => [] } as any,
            {} as any,
            {} as any,
            { getMiningInfo: async () => ({ blocks: 100 }), syncing: false } as any,
            {} as any,
            { enabled: false } as any,
            { get: () => 'off' } as any,
            { listenerStatus: () => listeners } as any,
        );
        (controller as any).uptime = new Date(Date.now() - startedMsAgo);
        const reply = { status: jest.fn() };
        return { run: () => controller.health(reply as any), reply };
    }

    it('is ok while the stratum ports listen', async () => {
        const { run, reply } = build([{ port: 3333, tls: false, listening: true, paused: false }]);
        const health = await run();
        expect(health.ok).toBe(true);
        expect(health.stratum).toEqual([{ port: 3333, tls: false, listening: true, paused: false }]);
        expect(reply.status).not.toHaveBeenCalled();
    });

    it('complains when the overload protection closed a port', async () => {
        const { run, reply } = build([
            { port: 3333, tls: false, listening: false, paused: true },
            { port: 3443, tls: true, listening: false, paused: false }
        ]);
        const health = await run();
        expect(health.ok).toBe(false);
        expect(health.problems).toEqual(['stratum port 3333 closed by overload protection', 'stratum port 3443 not listening']);
        expect(reply.status).toHaveBeenCalledWith(503);
    });

    it('gives the listeners a minute to come up after a start', async () => {
        const { run } = build([{ port: 3333, tls: false, listening: false, paused: false }], 5000);
        expect((await run()).ok).toBe(true);
    });
});
