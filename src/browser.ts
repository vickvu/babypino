/* eslint-disable @typescript-eslint/no-unused-vars */
// Browser build. Selected automatically by bundlers via the package.json
// "browser" field / export condition (it is NOT what Node resolves).
//
// Deliberately different from the Node build: there is no JSON serialisation,
// no pid/hostname/time, no streams — it forwards arguments straight to the
// matching `console` method so devtools render objects and errors natively.
// Zero `node:` imports, so it bundles for the browser with nothing to polyfill.
//
// Types are reused from the Node entry (erased at build time); the public
// surface (Babypino / babypino) matches so the same code path type-checks
// against pino's Logger.

import type { BaseLogger, Bindings, ChildLoggerOptions, Level, LevelMapping, LevelWithSilentOrString, Logger, LoggerExtras, OnChildCallback, LevelChangeEventListener } from './index.ts';

/** Options that actually affect browser output. Others are accepted but ignored. */
export interface BabypinoBrowserOptions<CustomLevels extends string = never> {
    [key: string]: unknown;
    level?: LevelWithSilentOrString;
    enabled?: boolean | null | undefined;
    msgPrefix?: string | null | undefined;
    onChild?: OnChildCallback<CustomLevels> | null | undefined;
}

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

// level -> console method (trace/debug -> debug, fatal -> error).
const CONSOLE_METHOD: Record<Level, 'debug' | 'info' | 'warn' | 'error'> = Object.freeze({
    trace: 'debug',
    debug: 'debug',
    info: 'info',
    warn: 'warn',
    error: 'error',
    fatal: 'error',
} as const);

/* eslint-disable-next-line @typescript-eslint/no-empty-function */
const NOOP = function () {};

/**
 * Minimal pino-compatible logger for the browser. Forwards each call to the
 * corresponding `console` method, prefixed with the logger's bindings.
 */
export class Babypino implements BaseLogger, LoggerExtras {
    readonly #bindings: Bindings = {};
    #level: LevelWithSilentOrString;
    readonly #enabled: boolean;
    readonly #msgPrefix: string | undefined;
    #onChild: OnChildCallback;

    /**
     * @param opts - browser logger options. Only `level`, `enabled`, `msgPrefix`
     *   and `onChild` have an effect here; record-shaping options don't apply to
     *   `console` output.
     */
    constructor(opts: BabypinoBrowserOptions = {}) {
        this.#level = opts.level ?? 'info';
        this.#enabled = opts.enabled !== false;
        this.#msgPrefix = opts.msgPrefix ?? undefined;
        this.#onChild = opts.onChild ?? NOOP;
    }

    /** The current level label. Stored & returned; does NOT gate output. */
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

    /** Numeric value of the current level (`Infinity` for non-numeric levels). */
    get levelVal(): number {
        /* eslint-disable-next-line @typescript-eslint/no-unnecessary-condition */
        return LEVELS[this.#level as Level] ?? Infinity;
    }

    /** Always `false`. */
    get useLevelLabels(): boolean {
        return false;
    }

    /** Always `{}`. */
    get customLevels(): Record<string, number> {
        return {};
    }

    /** Always `false`. */
    get useOnlyCustomLevels(): boolean {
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

    /** Always returns `true` — this build does no level gating. */
    isLevelEnabled(): boolean {
        return true;
    }

    /** Returns this logger's bindings by reference. */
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
     * Create a child that merges `bindings` over the parent's (child keys win)
     * and inherits its `level`, `enabled`, `msgPrefix`, and `onChild`.
     * @param bindings - extra bindings for the child.
     * @param opts - child overrides.
     * @returns the child logger.
     */
    child<ChildCustomLevels extends string = never>(bindings: Bindings, opts: ChildLoggerOptions = {}): Logger<ChildCustomLevels> {
        const childOpts: BabypinoBrowserOptions = {
            level: this.#level,
            enabled: this.#enabled,
            msgPrefix: this.#msgPrefix,
            onChild: this.#onChild,
        };
        // pino concatenates the child's msgPrefix onto the parent's.
        if (this.#msgPrefix != null) {
            childOpts.msgPrefix = opts.msgPrefix == null ? this.#msgPrefix : this.#msgPrefix + opts.msgPrefix;
        } else {
            childOpts.msgPrefix = opts.msgPrefix;
        }
        const child = new Babypino(childOpts);
        Object.assign(child.#bindings, this.#bindings, bindings);
        this.onChild(child);
        return child as unknown as Logger<ChildCustomLevels>;
    }

    /**
     * No-op flush (console writes are synchronous); invokes `cb` if provided.
     * @param cb - optional completion callback.
     */
    flush(cb?: (err?: Error) => void): void {
        if (typeof cb === 'function') {
            cb();
        }
    }

    /** No-op. */
    silent(): void {
        // Do nothing
    }

    // Level methods. Each forwards its arguments to the matching `console` method,
    // prefixed by `msgPrefix` and the logger's bindings.

    trace(...args: unknown[]): void {
        this.#log('trace', args);
    }
    debug(...args: unknown[]): void {
        this.#log('debug', args);
    }
    info(...args: unknown[]): void {
        this.#log('info', args);
    }
    warn(...args: unknown[]): void {
        this.#log('warn', args);
    }
    error(...args: unknown[]): void {
        this.#log('error', args);
    }
    fatal(...args: unknown[]): void {
        this.#log('fatal', args);
    }

    // EventEmitter no-ops. There is no `node:events` in the browser, but pino's
    // browser build still exposes these so consumer code calling `logger.on(...)`
    // (etc.) doesn't throw. babypino never emits, so they do nothing.
    on(event: 'level-change', listener: LevelChangeEventListener): this {
        return this;
    }
    off(event: 'level-change', listener: LevelChangeEventListener): this {
        return this;
    }
    once(event: 'level-change', listener: LevelChangeEventListener): this {
        return this;
    }
    addListener(event: 'level-change', listener: LevelChangeEventListener): this {
        return this;
    }
    removeListener(event: 'level-change', listener: LevelChangeEventListener): this {
        return this;
    }
    removeAllListeners(..._args: unknown[]): this {
        return this;
    }
    prependListener(event: 'level-change', listener: LevelChangeEventListener): this {
        return this;
    }
    prependOnceListener(event: 'level-change', listener: LevelChangeEventListener): this {
        return this;
    }
    emit(..._args: unknown[]): boolean {
        return false;
    }
    listeners(..._args: unknown[]): ((...args: unknown[]) => void)[] {
        return [];
    }
    rawListeners(..._args: unknown[]): ((...args: unknown[]) => void)[] {
        return [];
    }
    listenerCount(..._args: unknown[]): number {
        return 0;
    }
    eventNames(): (string | symbol)[] {
        return [];
    }
    setMaxListeners(..._args: unknown[]): this {
        return this;
    }
    getMaxListeners(): number {
        return 10;
    }

    /**
     * Forward a log call to the matching `console` method, prefixing the message
     * prefix and bindings. A no-op when the logger is disabled.
     */
    #log(level: Level, args: unknown[]): void {
        if (!this.#enabled) {
            return;
        }
        const head: unknown[] = [];
        if (this.#msgPrefix != null) {
            head.push(this.#msgPrefix);
        }
        if (Object.keys(this.#bindings).length > 0) {
            head.push(this.#bindings);
        }
        (console[CONSOLE_METHOD[level]] as (...a: unknown[]) => void)(...head, ...args);
    }
}

/** Drop-in replacement for pino's browser factory. */
export function babypino<CustomLevels extends string = never>(options?: BabypinoBrowserOptions): Logger<CustomLevels> {
    return new Babypino(options) as unknown as Logger<CustomLevels>;
}

// Re-export the shared type surface so browser consumers get the same types.
export type {
    BaseLogger,
    Bindings,
    ChildLoggerOptions,
    Level,
    LevelMapping,
    LevelOrString,
    LevelWithSilent,
    LevelWithSilentOrString,
    LogFn,
    Logger,
    LoggerExtras,
    OnChildCallback,
    LevelChangeEventListener,
    SerializedError,
} from './index.ts';
