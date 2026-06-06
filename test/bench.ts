// Microbenchmark: babypino vs the real pino logger on the hot path.
//
// This is NOT part of the test suite — mocha only runs *.spec.ts, so this file
// is ignored there. Run it with: npm run bench
//
// Both loggers write to the same discard sink, so we measure record-building +
// serialisation, not terminal/disk I/O. No benchmark library — just a warm loop
// timed with node:perf_hooks.

import { performance } from 'node:perf_hooks';
import pino from 'pino';
import { Babypino, type DestinationStream } from '../src/index.ts';

const sink: DestinationStream = { write: () => {} };

const baby = new Babypino({ colour: false }, sink);
const realPino = pino({}, sink);

interface LogLike {
    info(...args: any[]): void;
    error(...args: any[]): void;
}

// Each case is a fixed call shape. Objects/errors are allocated per call on
// purpose — that mirrors real usage and is identical work for both loggers.
const CASES: Record<string, (log: LogLike) => void> = {
    'plain string': (log) => {
        log.info('user logged in');
    },
    'format string': (log) => {
        log.info('request %s took %dms', 'GET /api', 42);
    },
    'object + message': (log) => {
        log.info({ reqId: 'abc123', userId: 7 }, 'handled');
    },
    'error object': (log) => {
        log.error(new Error('boom'));
    },
};

const ITERATIONS = 1_000_000;
const WARMUP = 50_000;

function opsPerSec(run: (log: LogLike) => void, log: LogLike): number {
    for (let i = 0; i < WARMUP; i++) run(log); // let the JIT warm up
    const start = performance.now();
    for (let i = 0; i < ITERATIONS; i++) run(log);
    const ms = performance.now() - start;
    return Math.round((ITERATIONS / ms) * 1000);
}

console.log(`node ${process.version} — ${ITERATIONS.toLocaleString()} iterations per case\n`);
console.log('case'.padEnd(20), 'babypino'.padStart(16), 'pino'.padStart(16), 'ratio'.padStart(10));
console.log('-'.repeat(64));

for (const [name, run] of Object.entries(CASES)) {
    const babyOps = opsPerSec(run, baby);
    const pinoOps = opsPerSec(run, realPino);
    const ratio = (babyOps / pinoOps).toFixed(2);
    console.log(name.padEnd(20), `${babyOps.toLocaleString()}/s`.padStart(16), `${pinoOps.toLocaleString()}/s`.padStart(16), `${ratio}x`.padStart(10));
}
