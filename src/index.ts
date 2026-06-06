/* eslint-disable @typescript-eslint/no-unused-vars */
import os from 'node:os';
import util from 'node:util';
import process from 'node:process';
import { EventEmitter } from 'node:events';

// ---------------------------------------------------------------------------
// Public types. Self-contained (no external type deps) so the published
// package stays zero-dependency for type consumers. Modeled on pino's Logger
// interface; the dev-only `test/types.test-d.ts` asserts a babypino instance
// is assignable to `import('pino').Logger`, which keeps this in sync.
// ---------------------------------------------------------------------------

export type Bindings = Record<string, unknown>;

export type Level = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
export type LevelOrString = Level | (string & {});
export type LevelWithSilent = Level | 'silent';
export type LevelWithSilentOrString = LevelWithSilent | (string & {});

export interface LevelMapping {
    /** Mapping of level names to their numeric value. */
    values: Record<string, number>;
    /** Mapping of numeric level to its string label. */
    labels: Record<number, string>;
}

/** Any Writable-like sink; only `write` is required. */
export interface DestinationStream {
    write(msg: string): void;
    isTTY?: boolean;
    getColorDepth?: () => number;
}

/** Pino-style serialized error. */
export interface SerializedError {
    [key: string]: unknown;
    type: string;
    message: string;
    stack?: string;
}

// ---- LogFn (kept from pino: infers args from printf-style placeholders) ----
type PlaceholderSpecifier = 'd' | 's' | 'j' | 'o' | 'O';
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- pino's printf placeholder type for %j/%o/%O (any non-nullish value)
type PlaceholderTypeMapping<T extends PlaceholderSpecifier> = T extends 'd' ? number : T extends 's' ? unknown : T extends 'j' | 'o' | 'O' ? {} | null : never;

type ParseLogFnArgs<T, Acc extends unknown[] = []> = T extends `${infer _}%${infer Placeholder}${infer Rest}`
    ? Placeholder extends PlaceholderSpecifier
        ? ParseLogFnArgs<Rest, [...Acc, PlaceholderTypeMapping<Placeholder>]>
        : ParseLogFnArgs<Rest, Acc>
    : Acc;

export interface LogFnFields {}

export interface LogFn {
    // First arg is a string message (+ optional format substitutions).
    <TMsg extends string = string>(msg: TMsg, ...args: ParseLogFnArgs<TMsg>): void;
    // First arg is a merge object or Error; optional message follows.
    <T, TMsg extends string = string>(obj: [T] extends [object] ? T & LogFnFields : T, msg?: T extends string ? never : TMsg, ...args: ParseLogFnArgs<TMsg> | []): void;
}

/** Callback invoked for each new child logger. */
export type OnChildCallback<CustomLevels extends string = never> = (child: Logger<CustomLevels>) => void;

export type LevelChangeEventListener<CustomLevels extends string = never> = (
    lvl: LevelWithSilentOrString,
    val: number,
    prevLvl: LevelWithSilentOrString,
    prevVal: number,
    logger: Logger<CustomLevels>,
) => void;

export interface BaseLogger {
    /**
     * The current level label. In babypino this is stored and returned for
     * compatibility, but it does NOT gate output — every call is written.
     */
    level: LevelWithSilentOrString;

    fatal: LogFn;
    error: LogFn;
    warn: LogFn;
    info: LogFn;
    debug: LogFn;
    trace: LogFn;
    /** Noop. */
    silent: LogFn;

    /** The configured message prefix, or `undefined` if none was set. */
    readonly msgPrefix: string | undefined;
}

/**
 * Custom-level surface (types only; babypino has no runtime custom levels).
 * Mirrors pino: a log method per custom level, plus the `customLevels` map and
 * `useOnlyCustomLevels` flag.
 */
type CustomLevelLogger<CustomLevels extends string> = {
    /** Always `{}` in this minimal implementation. */
    readonly customLevels: Record<CustomLevels, number>;
    /** Always `false` in this minimal implementation. */
    readonly useOnlyCustomLevels: boolean;
} & Record<CustomLevels, LogFn>;

export interface LoggerExtras<CustomLevels extends string = never> extends EventEmitter {
    /** Package version. */
    readonly version: string;

    /** Numeric/label mappings for the standard levels. */
    levels: LevelMapping;

    /** Always `false` in this minimal implementation. */
    readonly useLevelLabels: boolean;
    /** Numeric value of the current level. */
    readonly levelVal: number;

    /**
     * Create a child logger that merges `bindings` over the parent's bindings
     * (child keys win) and shares the parent's output stream.
     */
    child<ChildCustomLevels extends string = never>(bindings: Bindings, options?: ChildLoggerOptions<ChildCustomLevels>): Logger<CustomLevels | ChildCustomLevels>;

    /** Invoked for each created child. No-op by default. */
    onChild: OnChildCallback<CustomLevels>;

    /** Always returns `true` in this minimal implementation. */
    isLevelEnabled(level: LevelWithSilentOrString): boolean;

    /** Returns this logger's bindings (by reference — mutating it is allowed). */
    bindings(): Bindings;

    /** Merges additional key-value pairs into this logger's bindings. */
    setBindings(bindings: Bindings): void;

    /** No-op flush (output is synchronous); invokes `cb` if provided. */
    flush(cb?: (err?: Error) => void): void;

    /**
     * Registers a listener function that is triggered when the level is changed.
     * Note: When browserified, this functionality will only be available if the `events` module has been required elsewhere
     * (e.g. if you're using streams in the browser). This allows for a trade-off between bundle size and functionality.
     *
     * @param event: only ever fires the `'level-change'` event
     * @param listener: The listener is passed four arguments: `levelLabel`, `levelValue`, `previousLevelLabel`, `previousLevelValue`.
     */
    on(event: 'level-change', listener: LevelChangeEventListener<CustomLevels>): this;
    off(event: 'level-change', listener: LevelChangeEventListener<CustomLevels>): this;
    addListener(event: 'level-change', listener: LevelChangeEventListener<CustomLevels>): this;
    once(event: 'level-change', listener: LevelChangeEventListener<CustomLevels>): this;
    prependListener(event: 'level-change', listener: LevelChangeEventListener<CustomLevels>): this;
    prependOnceListener(event: 'level-change', listener: LevelChangeEventListener<CustomLevels>): this;
    removeListener(event: 'level-change', listener: LevelChangeEventListener<CustomLevels>): this;
}

export interface BabypinoOptions<CustomLevels extends string = never> {
    // Catch-all so any pino option a client passes type-checks; unrecognised
    // ones simply have no effect (e.g. redaction, serializers, transports).
    [key: string]: unknown;
    /** Added to every line as a `name` field (folded into `base`). */
    name?: string | null | undefined;
    /** Initial level label. Stored & returned by `.level`/`.levelVal`; does NOT gate output. */
    level?: LevelWithSilentOrString | null | undefined;
    /**
     * ANSI colour. `true`/`false` toggles the built-in per-level colours;
     * a partial `Record<Level, string>` overrides specific levels (any level
     * left out falls back to the built-in colour).
     * Default: on when `stream.getColorDepth() > 1`.
     */
    colour?: boolean | Partial<Record<Level, string>> | null | undefined;
    /** Static fields added to every line. Default `{ pid, hostname }`; `null` to omit. */
    base?: Record<string, unknown> | null | undefined;
    /** When `false`, the logger is a no-op. Default: `true`. */
    enabled?: boolean | null | undefined;
    /** Prefixed to every message; children concatenate onto the parent's. */
    msgPrefix?: string | null | undefined;
    /** Use `\r\n` line endings instead of `\n`. Default: `false`. */
    crlf?: boolean | null | undefined;
    /** Include the epoch-millis `time` field. `false` omits it. Default: `true`. */
    timestamp?: boolean | null | undefined;
    /** Key for the message. Default: `'msg'`. */
    messageKey?: string | null | undefined;
    /** Key for the serialized error. Default: `'err'`. */
    errorKey?: string | null | undefined;
    /** If set, a merged object is nested under this key instead of being spread. */
    nestedKey?: string | null | undefined;
    /** Callback invoked with each newly created child logger. */
    onChild?: OnChildCallback<CustomLevels> | null | undefined;
}

export interface ChildLoggerOptions<CustomLevels extends string = never> {
    [key: string]: unknown;
    level?: LevelWithSilentOrString;
    customLevels?: Record<CustomLevels, number>;
    colour?: boolean | Partial<Record<Level, string>>;
    /** Concatenated onto the parent's `msgPrefix`. */
    msgPrefix?: string;
}

export type Logger<CustomLevels extends string = never> = BaseLogger & LoggerExtras<CustomLevels> & CustomLevelLogger<CustomLevels>;

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

const VERSION = '10.0.0';

// Pino numeric levels and their inverse, hardcoded (these match pino exactly).
const LEVELS: Record<Level, number> = Object.freeze({
    trace: 10,
    debug: 20,
    info: 30,
    warn: 40,
    error: 50,
    fatal: 60,
} as const);

const LEVEL_LABELS: Record<number, string> = Object.freeze({
    10: 'trace',
    20: 'debug',
    30: 'info',
    40: 'warn',
    50: 'error',
    60: 'fatal',
} as const);

// Default static fields. pid/hostname are constant for the process, so this is
// computed once and shared (values are copied into each record, never mutated).
const DEFAULT_BASE: Record<string, unknown> = { pid: process.pid, hostname: os.hostname() };

// ANSI colours per level (only used when colour is enabled).
export const defaultColours: Record<Level, string> = Object.freeze({
    trace: '\x1b[90m', // grey
    debug: '\x1b[34m', // blue
    info: '\x1b[32m', // green
    warn: '\x1b[33m', // yellow
    error: '\x1b[31m', // red
    fatal: '\x1b[35m', // magenta
} as const);

const RESET = '\x1b[0m';

const NOOP = function (): void {
    /* no-op */
};
/**
 * Whether to colourise by default for a destination. Colour is enabled only for
 * a colour-capable TTY. `getColorDepth` exists only on `tty.WriteStream`s and
 * already honours `NO_COLOR` / `FORCE_COLOR`; custom sinks lack it and so are
 * treated as no-colour.
 * @param stream - the destination stream.
 */
function defaultColour(stream: DestinationStream): boolean {
    return stream.isTTY === true && typeof stream.getColorDepth === 'function' && stream.getColorDepth() > 1;
}

/**
 * Type guard for the "first argument is the stream" pino call shape.
 * @param x - the value to test.
 * @returns `true` if `x` looks like a {@link DestinationStream}.
 */
function isStream(x: unknown): x is DestinationStream {
    return x != null && typeof (x as { write?: unknown }).write === 'function';
}

/**
 * Pino-style error serialisation, matching `pino-std-serializers`:
 * `type` is the constructor name (falling back to `err.name`), followed by
 * `message`, `stack`, and every other enumerable property (own and inherited)
 * not already present — e.g. `code`, `errno`.
 *
 * Note: unlike pino-std-serializers this does not follow `cause` chains,
 * aggregate `errors`, or attach a `raw` reference — those are out of scope for a
 * minimalist logger.
 *
 * @param err - the Error to serialise.
 * @returns a plain, JSON-safe object.
 */
function serializeError(err: Error): SerializedError {
    const retVal: SerializedError = {
        type: typeof err.constructor === 'function' ? err.constructor.name : err.name,
        message: err.message,
        stack: err.stack,
    };

    for (const key in err) {
        if (retVal[key] === undefined) {
            retVal[key] = (err as unknown as Record<string, unknown>)[key];
        }
    }
    return retVal;
}

/**
 * Minimal pino-compatible logger. Writes newline-delimited JSON to a stream
 * (process.stdout by default, or any Writable-like object with `write`).
 *
 * Deliberately minimal: level gating is a no-op. `level` is stored and
 * returned but never filters output, and isLevelEnabled() is always true.
 */
export class Babypino extends EventEmitter implements BaseLogger, LoggerExtras {
    readonly #bindings: Bindings = {};
    #level: LevelWithSilentOrString;
    readonly #stream: DestinationStream;
    readonly #colours: Record<Level, string> | undefined;
    readonly #base: Record<string, unknown> | undefined;
    readonly #enabled: boolean;
    readonly #msgPrefix: string | undefined;
    readonly #eol: string;
    readonly #timestamp: boolean;
    readonly #messageKey: string;
    readonly #errorKey: string;
    readonly #nestedKey: string | undefined;
    #onChild: OnChildCallback;

    /**
     * Mirrors pino's `pino(options?, stream?)`: the first argument is either the
     * options object or the destination stream; the stream may also be passed
     * second. Defaults to `process.stdout`.
     * @param optionsOrStream - logger options (see {@link BabypinoOptions}), or the destination stream.
     * @param stream - destination; any object with `write(string)`.
     */
    constructor(optionsOrStream?: BabypinoOptions | DestinationStream, stream?: DestinationStream) {
        super();
        let opts: BabypinoOptions;
        // Match pino: first arg is either the options object or the stream.
        if (isStream(optionsOrStream)) {
            opts = {};
            this.#stream = optionsOrStream;
        } else {
            opts = optionsOrStream ?? {};
            this.#stream = isStream(stream) ? stream : process.stdout;
        }
        this.#level = opts.level ?? 'info';
        this.#enabled = opts.enabled !== false;
        // Faithful to pino: `base` absent -> default {pid,hostname}; present ->
        // use as given (`null` -> no base fields at all).
        const base = 'base' in opts ? (opts.base ?? undefined) : DEFAULT_BASE;
        // `name` is folded into base. Clone first — never mutate the shared
        // DEFAULT_BASE constant or a caller-supplied base object.
        if (opts.name != null) {
            this.#base = base == null ? { name: opts.name } : { ...base, name: opts.name };
        } else {
            this.#base = base;
        }
        // Colour: an object is a (partial) override map; `true` / auto-detect use
        // the built-ins; `false` disables (auto-detect is NOT consulted then).
        const colour = opts.colour;
        if (typeof colour === 'object' && colour != null) {
            this.#colours = { ...defaultColours, ...colour };
        } else if (colour === true || (colour == null && defaultColour(this.#stream))) {
            this.#colours = defaultColours;
        }
        this.#msgPrefix = opts.msgPrefix ?? undefined;
        this.#eol = opts.crlf ? '\r\n' : '\n';
        this.#timestamp = opts.timestamp ?? true;
        this.#messageKey = opts.messageKey ?? 'msg';
        this.#errorKey = opts.errorKey ?? 'err';
        this.#nestedKey = opts.nestedKey ?? undefined;
        this.#onChild = opts.onChild ?? NOOP;
    }

    /** The current level label. Stored & returned for API parity; setting it does NOT gate output. */
    get level(): LevelWithSilentOrString {
        return this.#level;
    }

    set level(value: LevelWithSilentOrString) {
        this.#level = value;
    }

    /** Pino-style mappings of level name ↔ numeric value. */
    get levels(): LevelMapping {
        return { values: LEVELS, labels: LEVEL_LABELS };
    }

    /** The pino API version this logger targets (see README). */
    get version(): string {
        return VERSION;
    }

    /** Numeric value of the current level (`Infinity` for non-numeric levels such as `'silent'`). */
    get levelVal(): number {
        // `#level` may be 'silent' or a custom label, so the lookup can miss.
        return (LEVELS as Record<string, number | undefined>)[this.#level] ?? Infinity;
    }

    // The following are minimal stubs kept for structural compatibility with pino's Logger.

    /** Always `false` — babypino does not relabel levels. */
    get useLevelLabels(): boolean {
        return false;
    }

    /** Always `{}` — babypino has no runtime custom levels. */
    get customLevels(): Record<string, number> {
        return {};
    }

    /** Always `false`. */
    get useOnlyCustomLevels(): false {
        return false;
    }

    /** The configured message prefix, or `undefined`. */
    get msgPrefix(): string | undefined {
        return this.#msgPrefix;
    }

    /** Callback fired with each newly created child. Writable, like pino. */
    get onChild(): OnChildCallback {
        return this.#onChild;
    }

    // Widened to accept null/undefined: the type forbids it, but JS callers can
    // still assign `logger.onChild = null`, which we coerce to a no-op.
    set onChild(fn: OnChildCallback | null | undefined) {
        this.#onChild = fn ?? NOOP;
    }

    /** Always returns `true` — every level is "enabled" in this minimal logger. */
    isLevelEnabled(_level: LevelWithSilentOrString): boolean {
        return true;
    }

    /** Returns this logger's bindings by reference (mutating the result is allowed). */
    bindings(): Bindings {
        return this.#bindings;
    }

    /**
     * Merge additional key-value pairs into this logger's bindings.
     * @param b - bindings to merge in.
     */
    setBindings(b: Bindings): void {
        Object.assign(this.#bindings, b);
    }

    /**
     * Create a child logger that merges `bindings` over the parent's (child keys
     * win), inherits the parent's formatting options, and shares its stream.
     * @param bindings - extra bindings for the child.
     * @param opts - child overrides (e.g. `level`, `msgPrefix`, `colour`).
     * @returns the child logger.
     */
    child<ChildCustomLevels extends string = never>(bindings: Bindings, opts: ChildLoggerOptions<ChildCustomLevels> = {}): Logger<ChildCustomLevels> {
        const childOpts: BabypinoOptions = {
            level: this.#level,
            // Pass the resolved map (or `false`) so the child inherits the exact
            // colour state rather than re-running TTY auto-detection.
            colour: this.#colours ?? false,
            enabled: this.#enabled,
            base: this.#base,
            timestamp: this.#timestamp,
            crlf: this.#eol === '\r\n',
            messageKey: this.#messageKey,
            errorKey: this.#errorKey,
            nestedKey: this.#nestedKey,
            onChild: this.#onChild,
        };
        // pino concatenates the child's msgPrefix onto the parent's.
        if (this.#msgPrefix != null) {
            childOpts.msgPrefix = opts.msgPrefix == null ? this.#msgPrefix : this.#msgPrefix + opts.msgPrefix;
        } else {
            childOpts.msgPrefix = opts.msgPrefix;
        }
        const child = new Babypino(childOpts, this.#stream);
        // Merge parent bindings then child bindings (child keys win).
        Object.assign(child.#bindings, this.#bindings, bindings);
        this.onChild(child);
        // Cast: the class has no statically-known custom-level methods, so it is
        // not structurally a CustomLevelLogger — the public type is correct.
        return child as unknown as Logger<ChildCustomLevels>;
    }

    /**
     * No-op flush — output is synchronous. Invokes `cb` if provided, for parity
     * with pino's async destinations.
     * @param cb - optional completion callback.
     */
    flush(cb?: (err?: Error) => void): void {
        if (typeof cb === 'function') {
            cb();
        }
    }

    /** No-op. Accepts and discards any arguments. */
    silent(..._args: unknown[]): void {
        // Do nothing
    }

    // Level methods. Each accepts pino's `(mergeObject?, message?, ...args)` shape
    // and writes one JSON line at the corresponding numeric level.

    trace(...args: unknown[]): void {
        this.#write('trace', args);
    }
    debug(...args: unknown[]): void {
        this.#write('debug', args);
    }
    info(...args: unknown[]): void {
        this.#write('info', args);
    }
    warn(...args: unknown[]): void {
        this.#write('warn', args);
    }
    error(...args: unknown[]): void {
        this.#write('error', args);
    }
    fatal(...args: unknown[]): void {
        this.#write('fatal', args);
    }

    /**
     * Build the JSON record from `(mergeObject?, message?, ...args)`, apply the
     * configured shaping (base, bindings, keys, prefix, colour), and write one
     * line to the stream. A no-op when the logger is disabled.
     */
    #write(level: Level, args: unknown[]): void {
        if (!this.#enabled) {
            return;
        }

        let mergeObj: Record<string, unknown> | undefined;
        let errObj: Error | undefined;
        let msg: string | undefined;
        if (args.length > 0) {
            const first = args[0];
            // First arg may be a merging object or an Error (pino's conventions).
            if (first != null && typeof first === 'object') {
                if (first instanceof Error) {
                    errObj = first;
                } else {
                    mergeObj = first as Record<string, unknown>;
                }
                if (args.length > 1) {
                    msg = util.format(args[1], ...args.slice(2));
                }
            } else {
                msg = util.format(...args);
            }
        }
        const record: Record<string, unknown> = {
            level: LEVELS[level],
        };
        if (this.#timestamp) {
            record.time = Date.now();
        }
        Object.assign(record, this.#base, this.#bindings);
        if (mergeObj) {
            if (this.#nestedKey !== undefined) {
                record[this.#nestedKey] = mergeObj;
            } else {
                Object.assign(record, mergeObj);
            }
        }
        if (errObj) {
            record[this.#errorKey] = serializeError(errObj);
            // pino sets msg to the error message when no explicit message given.
            msg ??= errObj.message;
        }
        if (msg != null) {
            record[this.#messageKey] = this.#msgPrefix !== undefined ? this.#msgPrefix + msg : msg;
        }
        let line = JSON.stringify(record);
        if (this.#colours != null) {
            line = this.#colours[level] + line + RESET;
        }
        this.#stream.write(line + this.#eol);
    }
}

/**
 * Drop-in replacement for pino's `pino(options?, stream?)` factory. Matches its
 * call shapes: `babypino()`, `babypino(opts)`, `babypino(stream)`, `babypino(opts, stream)`.
 */
export function babypino<CustomLevels extends string = never>(opts?: BabypinoOptions<CustomLevels> | DestinationStream, stream?: DestinationStream): Logger<CustomLevels>;
export function babypino<CustomLevels extends string = never>(stream: DestinationStream): Logger<CustomLevels>;
export function babypino<CustomLevels extends string = never>(arg0?: BabypinoOptions<CustomLevels> | DestinationStream, stream?: DestinationStream): Logger<CustomLevels> {
    return new Babypino(arg0 as BabypinoOptions | DestinationStream, stream) as unknown as Logger<CustomLevels>;
}
