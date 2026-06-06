// Compile-time only: this file is type-checked by `tsc` (npm run typecheck)
// but never executed. It is the guarantee that babypino stays structurally
// compatible with pino's public Logger type. If babypino's surface drifts
// from pino's, `tsc` fails here — that is the whole point of the file.
//
// pino is a devDependency; nothing here is shipped or imported at runtime.

import type { Logger as PinoLogger, BaseLogger as PinoBaseLogger } from 'pino';
import { Babypino, babypino, type Logger as BabypinoLogger } from '../src/index.ts';

// THE core check the design depends on: a function that demands a real pino
// Logger, fed our instances. If our class drifts from pino's type, this fails
// to compile.
function expectsPinoLogger(log: PinoLogger): void {
    log.info({ userId: 1 }, 'logged in');
    log.error(new Error('x'));
    log.level = 'warn';
    log.child({ a: 1 }).debug('nested');
    log.isLevelEnabled('trace');
    log.flush();
}

// The `babypino()` factory and the `Babypino` class are both accepted directly,
// even inline. (The class is intentionally non-generic — only the `Logger` type
// and the `babypino()` factory carry the custom-levels type parameter — so
// `new Babypino()` does NOT suffer the generic-constructor contextual-inference
// quirk where a defaulted type parameter resolves to its constraint.)
expectsPinoLogger(babypino());
expectsPinoLogger(babypino({ level: 'debug', base: { app: 'x' } }));
expectsPinoLogger(babypino({ enabled: false }).child({ reqId: 'r1' }));
expectsPinoLogger(new Babypino());
expectsPinoLogger(new Babypino({ level: 'debug', base: { app: 'x' } }));
expectsPinoLogger(new Babypino().child({ reqId: 'r1' }));

// Plain assignability to pino's Logger / BaseLogger.
export const asPinoLogger: PinoLogger = babypino();
export const asPinoBaseLogger: PinoBaseLogger = new Babypino();

// Reverse direction (the "library default" niche): a real pino logger is
// accepted wherever babypino's own `Logger` type is expected, so a library can
// type a parameter with babypino's `Logger` and still receive a serious pino.
declare const realPino: PinoLogger;
export const asBabypinoLogger: BabypinoLogger = realPino;
