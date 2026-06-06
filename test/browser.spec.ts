import { expect } from 'chai';
import { Babypino, babypino } from '../src/browser.ts';

interface Call {
    method: string;
    args: any[];
}

// Capture console.{debug,info,warn,error} for the duration of a test.
function stubConsole(): { calls: Call[]; restore: () => void } {
    const calls: Call[] = [];
    const methods = ['debug', 'info', 'warn', 'error'] as const;
    const orig: Record<string, any> = {};
    for (const m of methods) {
        orig[m] = console[m];
        console[m] = (...args: any[]) => calls.push({ method: m, args });
    }
    return {
        calls,
        restore: () => {
            for (const m of methods) console[m] = orig[m];
        },
    };
}

describe('babypino/browser', function () {
    let con: ReturnType<typeof stubConsole>;

    beforeEach(function () {
        con = stubConsole();
    });

    afterEach(function () {
        con.restore();
    });

    it('forwards each level to the matching console method', function () {
        const log = new Babypino();
        log.trace('a');
        log.debug('b');
        log.info('c');
        log.warn('d');
        log.error('e');
        log.fatal('f');
        expect(con.calls.map((c) => c.method)).to.deep.equal(['debug', 'debug', 'info', 'warn', 'error', 'error']);
    });

    it('passes the call arguments through to console (no JSON serialisation)', function () {
        const obj = { a: 1 };
        new Babypino().info(obj, 'hi');
        expect(con.calls[0]).to.deep.equal({ method: 'info', args: [obj, 'hi'] });
    });

    it('prepends bindings when present', function () {
        new Babypino().child({ reqId: 'r1' }).info('done');
        expect(con.calls[0].args).to.deep.equal([{ reqId: 'r1' }, 'done']);
    });

    it('children inherit parent bindings, child keys win', function () {
        new Babypino().child({ a: 1, b: 1 }).child({ b: 2 }).info('x');
        expect(con.calls[0].args[0]).to.deep.equal({ a: 1, b: 2 });
    });

    it('prepends msgPrefix', function () {
        new Babypino({ msgPrefix: '[svc]' }).info('up');
        expect(con.calls[0].args).to.deep.equal(['[svc]', 'up']);
    });

    it('children inherit / concatenate msgPrefix', function () {
        new Babypino({ msgPrefix: '[a]' }).child({}).info('x'); // inherit (child sets none)
        new Babypino({ msgPrefix: '[a]' }).child({}, { msgPrefix: '[b]' }).info('y'); // concatenate
        expect(con.calls[0].args).to.deep.equal(['[a]', 'x']);
        expect(con.calls[1].args).to.deep.equal(['[a][b]', 'y']);
    });

    it('enabled:false is a no-op', function () {
        new Babypino({ enabled: false }).info('nope');
        expect(con.calls).to.have.length(0);
    });

    it('exposes the minimal pino surface', function () {
        const log = new Babypino({ level: 'warn' });
        expect(log.level).to.equal('warn');
        log.level = 'error';
        expect(log.level).to.equal('error');
        expect(log.isLevelEnabled()).to.equal(true);
        expect(log.levels.values.info).to.equal(30);
        expect(log.levels.labels[30]).to.equal('info');
        log.silent();
        let flushed = false;
        log.flush(() => (flushed = true));
        expect(flushed).to.equal(true);
        expect(con.calls).to.have.length(0); // silent wrote nothing
    });

    it('the babypino() factory works', function () {
        babypino().info('via factory');
        expect(con.calls[0].args).to.deep.equal(['via factory']);
    });

    it('every level method forwards (coverage)', function () {
        const log = new Babypino();
        log.trace('a');
        log.debug('b');
        log.info('c');
        log.warn('d');
        log.error('e');
        log.fatal('f');
        expect(con.calls.map((c) => c.method)).to.deep.equal(['debug', 'debug', 'info', 'warn', 'error', 'error']);
    });

    it('exposes the pino-compat getters', function () {
        const log: any = new Babypino({ msgPrefix: '[p]' });
        expect(log.version).to.be.a('string');
        expect(log.levelVal).to.equal(30);
        expect(log.useLevelLabels).to.equal(false);
        expect(log.useOnlyCustomLevels).to.equal(false);
        expect(log.customLevels).to.deep.equal({});
        expect(log.msgPrefix).to.equal('[p]');
        expect(log.onChild).to.be.a('function');
        expect(new Babypino({ level: 'silent' }).levelVal).to.equal(Infinity);
        expect(log.bindings()).to.deep.equal({});
        log.setBindings({ a: 1 });
        expect(log.bindings()).to.deep.equal({ a: 1 });
    });

    describe('onChild', function () {
        it('fires the option and is settable & inherited', function () {
            let count = 0;
            const log = new Babypino({ onChild: () => count++ });
            log.child({ a: 1 }).child({ b: 2 });
            expect(count).to.equal(2);

            const log2: any = new Babypino();
            let fired = false;
            log2.onChild = () => (fired = true);
            log2.child({});
            expect(fired).to.equal(true);

            log2.onChild = null; // coerced to no-op
            expect(() => log2.child({})).to.not.throw();
        });
    });

    describe('EventEmitter no-ops', function () {
        it('exposes chainable EE methods that do nothing (like pino browser)', function () {
            const log: any = babypino();
            const chainable = ['on', 'off', 'once', 'addListener', 'removeListener', 'removeAllListeners', 'prependListener', 'prependOnceListener', 'setMaxListeners'];
            for (const m of chainable) {
                expect(log[m]('evt', () => {})).to.equal(log); // returns this
            }
            expect(log.emit('evt')).to.equal(false);
            expect(log.listeners('evt')).to.deep.equal([]);
            expect(log.rawListeners('evt')).to.deep.equal([]);
            expect(log.listenerCount('evt')).to.equal(0);
            expect(log.eventNames()).to.deep.equal([]);
            expect(log.getMaxListeners()).to.be.a('number');
            log.info('still works after EE calls');
            expect(con.calls.at(-1)!.args).to.deep.equal(['still works after EE calls']);
        });
    });
});
