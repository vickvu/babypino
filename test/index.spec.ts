import { expect } from 'chai';
import { Babypino, babypino, type DestinationStream } from '../src/index.ts';

// Collects each written line, parsed back from JSON.
function capture(): { stream: DestinationStream; lines: () => any[]; raw: () => string[] } {
    const raw: string[] = [];
    return {
        stream: {
            write(msg: string) {
                raw.push(msg);
            },
        },
        lines: () => raw.map((l) => JSON.parse(l)),
        raw: () => raw,
    };
}

describe('babypino', function () {
    describe('argument parsing', function () {
        it('logs a plain string message', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).info('hello');
            const [rec] = cap.lines();
            expect(rec.msg).to.equal('hello');
            expect(rec.level).to.equal(30);
        });

        it('applies util.format substitutions (message-first)', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).info('hi %s number %d', 'world', 42);
            expect(cap.lines()[0].msg).to.equal('hi world number 42');
        });

        it('merges an object-first argument into the record', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).info({ a: 1, b: 2 }, 'after %s', 'x');
            const [rec] = cap.lines();
            expect(rec.a).to.equal(1);
            expect(rec.b).to.equal(2);
            expect(rec.msg).to.equal('after x');
        });

        it('omits msg when only an object is given', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).info({ a: 1 });
            const [rec] = cap.lines();
            expect(rec.a).to.equal(1);
            expect(rec).to.not.have.property('msg');
        });
    });

    describe('error serialisation', function () {
        it('serialises an Error first-arg and defaults msg to err.message', function () {
            const cap = capture();
            const err = new Error('boom');
            (err as any).code = 'E123';
            new Babypino({ colour: false }, cap.stream).error(err);
            const [rec] = cap.lines();
            expect(rec.err.type).to.equal('Error');
            expect(rec.err.message).to.equal('boom');
            expect(rec.err.stack).to.be.a('string');
            expect(rec.err.code).to.equal('E123'); // own enumerable prop preserved
            expect(rec.msg).to.equal('boom'); // pino: msg defaults to err.message
        });

        it('keeps an explicit message over the error message', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).warn(new Error('boom'), 'while %s', 'doing');
            const [rec] = cap.lines();
            expect(rec.err.message).to.equal('boom');
            expect(rec.msg).to.equal('while doing');
        });
    });

    describe('record shape', function () {
        it('emits numeric level, epoch-millis time, pid and hostname', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).warn('x');
            const [rec] = cap.lines();
            expect(rec.level).to.equal(40);
            expect(rec.time).to.be.a('number');
            expect(rec.pid).to.equal(process.pid);
            expect(rec.hostname).to.be.a('string');
        });
    });

    describe('child loggers', function () {
        it('inherits parent bindings, child keys win', function () {
            const cap = capture();
            const log = new Babypino({ colour: false }, cap.stream);
            const child = log.child({ reqId: 'r1', svc: 'api' }).child({ reqId: 'r2' });
            child.info('hi');
            const [rec] = cap.lines();
            expect(rec.reqId).to.equal('r2');
            expect(rec.svc).to.equal('api');
        });

        it('exposes merged bindings via bindings()', function () {
            const cap = capture();
            const child = new Babypino({ colour: false }, cap.stream).child({ a: 1 });
            child.setBindings({ b: 2 });
            expect(child.bindings()).to.deep.equal({ a: 1, b: 2 });
        });

        it('writes children to the same stream', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).child({ a: 1 }).info('child');
            expect(cap.raw()).to.have.length(1);
        });
    });

    describe('routing & output', function () {
        it('writes one newline-delimited JSON line per call to the given stream', function () {
            const cap = capture();
            const log = new Babypino({ colour: false }, cap.stream);
            log.info('one');
            log.error('two');
            const raw = cap.raw();
            expect(raw).to.have.length(2);
            expect(raw[0].endsWith('\n')).to.equal(true);
            expect(raw[1].endsWith('\n')).to.equal(true);
        });

        it('does not colourise when colour is disabled', function () {
            const cap = capture();
            new Babypino({ colour: false }, cap.stream).info('x');
            expect(cap.raw()[0]).to.not.include('\x1b[');
        });

        it('colourises when colour is enabled', function () {
            const cap = capture();
            new Babypino({ colour: true }, cap.stream).info('x');
            expect(cap.raw()[0]).to.include('\x1b[');
        });

        it('accepts a custom per-level colour map and children inherit it', function () {
            const cap = capture();
            const colour = { trace: '<t>', debug: '<d>', info: '<i>', warn: '<w>', error: '<e>', fatal: '<f>' };
            const log = new Babypino({ colour }, cap.stream);
            log.warn('x');
            log.child({ a: 1 }).info('y');
            const raw = cap.raw();
            expect(raw[0].startsWith('<w>')).to.equal(true); // custom warn colour
            expect(raw[1].startsWith('<i>')).to.equal(true); // child inherited the map
        });

        it('a partial colour map falls back to the built-in colour per level', function () {
            const cap = capture();
            const log = new Babypino({ colour: { info: '<i>' } }, cap.stream);
            log.info('x');
            log.warn('y');
            const raw = cap.raw();
            expect(raw[0].startsWith('<i>')).to.equal(true); // overridden
            expect(raw[1].startsWith('\x1b[33m')).to.equal(true); // built-in warn (yellow)
        });
    });

    describe('minimal surface', function () {
        it('level is get/set but never gates output', function () {
            const cap = capture();
            const log = new Babypino({ level: 'info', colour: false }, cap.stream);
            expect(log.level).to.equal('info');
            log.level = 'error';
            expect(log.level).to.equal('error');
            log.trace('still written'); // below "error" but minimal: always writes
            expect(cap.raw()).to.have.length(1);
        });

        it('isLevelEnabled always returns true', function () {
            const log = new Babypino({ colour: false }, capture().stream);
            expect(log.isLevelEnabled('trace')).to.equal(true);
            expect(log.isLevelEnabled('silent')).to.equal(true);
        });

        it('exposes pino-style levels mapping', function () {
            const log = new Babypino({ colour: false }, capture().stream);
            expect(log.levels.values.info).to.equal(30);
            expect(log.levels.labels[30]).to.equal('info');
        });

        it('flush invokes its callback', function (done) {
            new Babypino({ colour: false }, capture().stream).flush(() => {
                done();
            });
        });

        it('silent is a no-op', function () {
            const cap = capture();
            const log = new Babypino({ colour: false }, cap.stream);
            log.silent('nothing');
            expect(cap.raw()).to.have.length(0);
        });

        it('is constructible with no arguments and exposes the log surface', function () {
            const log = new Babypino();
            expect(log.info).to.be.a('function');
            expect(log.child).to.be.a('function');
        });
    });

    describe('options', function () {
        it('enabled:false makes the logger a no-op', function () {
            const cap = capture();
            const log = new Babypino({ enabled: false }, cap.stream);
            log.info('nope');
            log.error(new Error('nope'));
            expect(cap.raw()).to.have.length(0);
        });

        it('children inherit enabled:false', function () {
            const cap = capture();
            new Babypino({ enabled: false }, cap.stream).child({ a: 1 }).info('nope');
            expect(cap.raw()).to.have.length(0);
        });

        it('defaults base to { pid, hostname }', function () {
            const cap = capture();
            new Babypino({}, cap.stream).info('x');
            const [rec] = cap.lines();
            expect(rec.pid).to.equal(process.pid);
            expect(rec.hostname).to.be.a('string');
        });

        it('base:null omits pid and hostname', function () {
            const cap = capture();
            new Babypino({ base: null }, cap.stream).info('x');
            const [rec] = cap.lines();
            expect(rec).to.not.have.property('pid');
            expect(rec).to.not.have.property('hostname');
        });

        it('a custom base replaces the default fields', function () {
            const cap = capture();
            new Babypino({ base: { app: 'svc', region: 'eu' } }, cap.stream).info('x');
            const [rec] = cap.lines();
            expect(rec.app).to.equal('svc');
            expect(rec.region).to.equal('eu');
            expect(rec).to.not.have.property('pid');
        });

        it('the babypino() factory returns a working logger', function () {
            const cap = capture();
            babypino({}, cap.stream).info('via factory');
            expect(cap.lines()[0].msg).to.equal('via factory');
        });

        it('babypino() with no arguments constructs (defaults to stdout)', function () {
            expect(babypino()).to.respondTo('info');
        });

        it('accepts a stream as the first argument (pino bare-stream form)', function () {
            const cap = capture();
            new Babypino(cap.stream).info('ctor stream-first');
            babypino(cap.stream).info('factory stream-first');
            const msgs = cap.lines().map((r) => r.msg);
            expect(msgs).to.deep.equal(['ctor stream-first', 'factory stream-first']);
        });

        it('msgPrefix is prepended to the message (and applies to error messages)', function () {
            const cap = capture();
            const log = new Babypino({ msgPrefix: '[api] ' }, cap.stream);
            log.info('up');
            log.error(new Error('down'));
            const recs = cap.lines();
            expect(recs[0].msg).to.equal('[api] up');
            expect(recs[1].msg).to.equal('[api] down');
        });

        it('children concatenate msgPrefix onto the parent', function () {
            const cap = capture();
            new Babypino({ msgPrefix: '[a] ' }, cap.stream).child({}, { msgPrefix: '[b] ' }).info('x');
            expect(cap.lines()[0].msg).to.equal('[a] [b] x');
        });

        it('children inherit the parent msgPrefix when they set none', function () {
            const cap = capture();
            new Babypino({ msgPrefix: '[a] ' }, cap.stream).child({ a: 1 }).info('x');
            expect(cap.lines()[0].msg).to.equal('[a] x');
        });

        it('crlf uses \\r\\n line endings', function () {
            const cap = capture();
            new Babypino({ crlf: true }, cap.stream).info('x');
            expect(cap.raw()[0].endsWith('\r\n')).to.equal(true);
        });

        it('timestamp:false omits the time field', function () {
            const cap = capture();
            new Babypino({ timestamp: false }, cap.stream).info('x');
            expect(cap.lines()[0]).to.not.have.property('time');
        });

        it('messageKey renames the message field', function () {
            const cap = capture();
            new Babypino({ messageKey: 'message' }, cap.stream).info('hi');
            const [rec] = cap.lines();
            expect(rec.message).to.equal('hi');
            expect(rec).to.not.have.property('msg');
        });

        it('errorKey renames the serialized error field', function () {
            const cap = capture();
            new Babypino({ errorKey: 'error' }, cap.stream).error(new Error('boom'));
            const [rec] = cap.lines();
            expect(rec.error.message).to.equal('boom');
            expect(rec).to.not.have.property('err');
        });

        it('nestedKey nests the merged object instead of spreading it', function () {
            const cap = capture();
            new Babypino({ nestedKey: 'payload' }, cap.stream).info({ a: 1, b: 2 }, 'msg');
            const [rec] = cap.lines();
            expect(rec.payload).to.deep.equal({ a: 1, b: 2 });
            expect(rec).to.not.have.property('a');
            expect(rec.msg).to.equal('msg');
        });

        it('children inherit formatting options (messageKey, crlf, timestamp)', function () {
            const cap = capture();
            new Babypino({ messageKey: 'message', crlf: true, timestamp: false }, cap.stream).child({ a: 1 }).info('hi');
            const raw = cap.raw()[0];
            expect(raw.endsWith('\r\n')).to.equal(true);
            const rec = JSON.parse(raw);
            expect(rec.message).to.equal('hi');
            expect(rec).to.not.have.property('time');
            expect(rec.a).to.equal(1);
        });
    });

    describe('colour resolution', function () {
        // A colour-capable TTY sink.
        function captureTTY() {
            const raw: string[] = [];
            const stream = { write: (m: string) => raw.push(m), isTTY: true, getColorDepth: () => 4 } as DestinationStream;
            return { stream, raw: () => raw };
        }
        const coloured = (s: string) => s.includes('\x1b[');

        it('auto-detects colour on a colour-capable TTY', function () {
            const cap = captureTTY();
            new Babypino({}, cap.stream).info('x');
            expect(coloured(cap.raw()[0])).to.equal(true);
        });

        it('colour:false disables colour even on a TTY', function () {
            const cap = captureTTY();
            new Babypino({ colour: false }, cap.stream).info('x');
            expect(coloured(cap.raw()[0])).to.equal(false);
        });

        it('children inherit colour:false on a TTY (no re-detection)', function () {
            const cap = captureTTY();
            new Babypino({ colour: false }, cap.stream).child({ a: 1 }).info('x');
            expect(coloured(cap.raw()[0])).to.equal(false);
        });

        it('children inherit auto-detected colour on a TTY', function () {
            const cap = captureTTY();
            new Babypino({}, cap.stream).child({ a: 1 }).info('x');
            expect(coloured(cap.raw()[0])).to.equal(true);
        });

        it('a partial colour map falls back to the built-in colour per level', function () {
            const cap = capture();
            new Babypino({ colour: { info: '<i>' } }, cap.stream).info('x');
            expect(cap.raw()[0].startsWith('<i>')).to.equal(true);
        });
    });

    describe('name option', function () {
        it('adds a name field to every line', function () {
            const cap = capture();
            new Babypino({ name: 'svc' }, cap.stream).info('x');
            expect(cap.lines()[0].name).to.equal('svc');
        });

        it('does not leak the name onto other loggers (no shared-state mutation)', function () {
            const cap = capture();
            new Babypino({ name: 'a' }, cap.stream).info('1');
            new Babypino({}, cap.stream).info('2');
            const recs = cap.lines();
            expect(recs[0].name).to.equal('a');
            expect(recs[1]).to.not.have.property('name');
        });

        it('does not mutate a caller-supplied base object', function () {
            const cap = capture();
            const base = { app: 'x' };
            new Babypino({ name: 'a', base }, cap.stream).info('y');
            expect(base).to.deep.equal({ app: 'x' });
        });

        it('name works with base:null', function () {
            const cap = capture();
            new Babypino({ name: 'a', base: null }, cap.stream).info('x');
            const [rec] = cap.lines();
            expect(rec.name).to.equal('a');
            expect(rec).to.not.have.property('pid');
        });
    });

    describe('onChild', function () {
        it('fires the onChild option when a child is created', function () {
            let created: unknown;
            const log = new Babypino({ onChild: (c) => (created = c) }, capture().stream);
            const child = log.child({ a: 1 });
            expect(created).to.equal(child);
        });

        it('is settable after construction (pino contract)', function () {
            const log = new Babypino({}, capture().stream);
            let fired = false;
            log.onChild = () => (fired = true);
            log.child({ a: 1 });
            expect(fired).to.equal(true);
            expect(log.onChild).to.be.a('function');
        });

        it('is inherited by children', function () {
            let count = 0;
            const log = new Babypino({ onChild: () => count++ }, capture().stream);
            log.child({ a: 1 }).child({ b: 2 });
            expect(count).to.equal(2); // parent fires for child, child fires for grandchild
        });

        it('coerces a nullish assignment to a no-op', function () {
            const log = new Babypino({}, capture().stream);
            log.onChild = null;
            expect(() => log.child({ a: 1 })).to.not.throw();
        });
    });

    describe('error serialisation (faithful to pino)', function () {
        it('uses the constructor name as type for subclasses', function () {
            class CustomError extends Error {}
            const cap = capture();
            new Babypino({}, cap.stream).error(new CustomError('boom'));
            expect(cap.lines()[0].err.type).to.equal('CustomError');
        });

        it('falls back to err.name when the constructor is not a function', function () {
            const cap = capture();
            const err = new Error('boom');
            Object.defineProperty(err, 'constructor', { value: undefined });
            new Babypino({}, cap.stream).error(err);
            expect(cap.lines()[0].err.type).to.equal('Error'); // from err.name
        });
    });

    describe('full surface (coverage)', function () {
        it('every level method writes at its numeric level', function () {
            const cap = capture();
            const log = new Babypino({ colour: false, base: null, timestamp: false }, cap.stream);
            log.trace('a');
            log.debug('b');
            log.info('c');
            log.warn('d');
            log.error('e');
            log.fatal('f');
            expect(cap.lines().map((r) => r.level)).to.deep.equal([10, 20, 30, 40, 50, 60]);
        });

        it('exposes the pino-compat getters', function () {
            const log = new Babypino({ colour: false }, capture().stream);
            expect(log.version).to.be.a('string');
            expect(log.levelVal).to.equal(30);
            expect(log.useLevelLabels).to.equal(false);
            expect(log.useOnlyCustomLevels).to.equal(false);
            expect(log.customLevels).to.deep.equal({});
            expect(log.msgPrefix).to.equal(undefined);
            expect(log.onChild).to.be.a('function');
        });

        it('msgPrefix getter returns the configured prefix', function () {
            const log = new Babypino({ msgPrefix: '[p] ' }, capture().stream);
            expect(log.msgPrefix).to.equal('[p] ');
        });

        it('levelVal is Infinity for a non-numeric level', function () {
            const log = new Babypino({ level: 'silent' }, capture().stream);
            expect(log.levelVal).to.equal(Infinity);
        });

        it('is an EventEmitter on the node build (on/emit work)', function () {
            const log = new Babypino({}, capture().stream);
            let heard = false;
            log.on('ping', () => (heard = true));
            log.emit('ping');
            expect(heard).to.equal(true);
        });
    });
});
