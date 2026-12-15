// These tests exercise the real Connection implementation with minimal VS Code
// and provider stubs. The lock-conflict regression also loads the real Instrument
// class so its connection merge behavior is covered. Keep this separate from
// instrumentProvider.test.ts, which substitutes MockConnection.
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { runInNewContext } from "node:vm"
import { assert } from "chai"
import { ModuleKind, ScriptTarget, transpileModule } from "typescript"
import { suite, test } from "mocha"
import { ConnectionStatus } from "../connectionStatus"

/** Minimal event emitter used by the VS Code cancellation-token stub. */
class MockEventEmitter<T> {
    private listeners = new Set<(value: T) => void>()

    event = (listener: (value: T) => void) => {
        this.listeners.add(listener)
        return { dispose: () => this.listeners.delete(listener) }
    }

    fire(value: T) {
        for (const listener of this.listeners) {
            listener(value)
        }
    }

    dispose() {}
}

/** Instrument double that tracks which connection instances belong to it. */
class MockInstrument {
    connections: ConnectionHarness[] = []
    savingTspOutput = false

    constructor(
        public info: Record<string, string>,
        public name?: string,
    ) {}

    addConnection(connection: ConnectionHarness) {
        if (!this.connections.includes(connection)) {
            this.connections.push(connection)
        }
        connection.parent = this
    }

    updateInfo(info: Record<string, string>) {
        this.info = info
    }
}

interface InstrumentHarness {
    info: Record<string, string>
    name?: string
    connections: ConnectionHarness[]
    savingTspOutput: boolean
    addConnection(connection: ConnectionHarness): void
    updateInfo(info: Record<string, string>): void
}

type InstrumentConstructor = new (
    info: Record<string, string>,
    name?: string,
) => InstrumentHarness

interface CancellationToken {
    isCancellationRequested: boolean
    onCancellationRequested: (listener: () => void) => { dispose(): void }
}

interface Progress {
    report(value: { message?: string; increment?: number }): void
}

type AcquireInstrumentLock = (instrument: InstrumentHarness) => boolean

interface ConnectionHarness {
    parent?: InstrumentHarness
    status: ConnectionStatus | undefined
    disposed?: boolean
    checkLogin(): Promise<{ type: string }>
    ping(): Promise<Record<string, string>>
    connect(
        name?: string,
        progressContext?: { progress: Progress; token: CancellationToken },
    ): Promise<boolean>
    runConnectFlowWithTimeout(
        name: string | undefined,
        progress: Progress,
        cancel: CancellationToken,
        origStatus: ConnectionStatus | undefined,
        logLocation: { file: string; func: string },
        acquireInstrumentLock: AcquireInstrumentLock,
    ): Promise<boolean>
    runConnectFlow(
        name: string | undefined,
        progress: Progress,
        cancel: CancellationToken,
        origStatus: ConnectionStatus | undefined,
        logLocation: { file: string; func: string },
        getCancelReason: () => "user" | "timeout",
        acquireInstrumentLock: AcquireInstrumentLock,
    ): Promise<boolean>
}

type ConnectionConstructor = new (
    type: string,
    address: string,
    found: Date | undefined,
) => ConnectionHarness

interface TerminalHarness {
    show(preserveFocus?: boolean): void
    dispose(): void
}

/**
 * Loads the production Connection class while replacing VS Code and provider
 * dependencies, allowing its connection lifecycle to be tested in Node.
 */
function loadConnection(
    provider: {
        instruments: InstrumentHarness[]
        addOrUpdateInstrument(instrument: InstrumentHarness): InstrumentHarness
        saveInstrument(instrument: InstrumentHarness): Promise<void>
    },
    instrumentClass: InstrumentConstructor = MockInstrument,
    createTerminal: () => TerminalHarness = () => ({
        show() {},
        dispose() {},
    }),
): ConnectionConstructor {
    // Load the implementation with controlled dependencies so this test can
    // run outside the VS Code extension host.
    class MockTreeItem {
        label?: string
        contextValue?: string
        iconPath?: unknown

        constructor(label: string) {
            this.label = label
        }
    }

    class MockThemeIcon {
        constructor(id: string, color?: unknown) {
            void id
            void color
        }
    }

    class MockThemeColor {
        constructor(id: string) {
            void id
        }
    }

    const vscode = {
        TreeItem: MockTreeItem,
        TreeItemCollapsibleState: { None: 0 },
        EventEmitter: MockEventEmitter,
        ThemeIcon: MockThemeIcon,
        ThemeColor: MockThemeColor,
        TerminalExitReason: { Process: 1 },
        Uri: { file: (path: string) => path },
        workspace: {
            getConfiguration: () => ({ get: () => false }),
        },
        window: {
            createTerminal,
            onDidCloseTerminal: () => ({ dispose() {} }),
        },
    }
    const dependencies: Record<string, unknown> = {
        vscode,
        "./kic-cli": { EXECUTABLE: "kic" },
        "./resourceManager": { IoType: { Lan: "Lan", Visa: "Visa" } },
        "./utility": { LOG_DIR: "" },
        "./logging": {
            Log: {
                debug() {},
                error() {},
                info() {},
                trace() {},
                warn() {},
            },
        },
        "./instrument": { Instrument: instrumentClass },
        "./instrumentProvider": {
            CULL_THRESHOLD_MS: 60_000,
            InstrumentProvider: { instance: provider },
        },
        "./connectionStatus": { ConnectionStatus },
    }
    const source = readFileSync(join(__dirname, "..", "connection.ts"), "utf8")
    const compiled = transpileModule(source, {
        compilerOptions: {
            module: ModuleKind.CommonJS,
            target: ScriptTarget.ES2022,
        },
    }).outputText
    const exports = {}
    const requireFromTest = createRequire(__filename)

    runInNewContext(compiled, {
        exports,
        __dirname: join(__dirname, ".."),
        require: (name: string): unknown =>
            name in dependencies ? dependencies[name] : requireFromTest(name),
    })

    return (exports as { Connection: ConnectionConstructor }).Connection
}

/** Configure discovery responses and run the real connect-flow implementation. */
function prepareSuccessfulDiscovery(
    connection: ConnectionHarness,
    info: Record<string, string>,
): void {
    connection.checkLogin = () => Promise.resolve({ type: "NotPrompted" })
    connection.ping = () => Promise.resolve(info)
    connection.runConnectFlowWithTimeout = (
        name,
        progress,
        cancel,
        origStatus,
        logLocation,
        acquireInstrumentLock,
    ) =>
        connection.runConnectFlow(
            name,
            progress,
            cancel,
            origStatus,
            logLocation,
            () => "user",
            acquireInstrumentLock,
        )
}

/**
 * Loads the production Instrument class with lightweight VS Code dependencies.
 * The lock-conflict test needs its real addConnection() merge behavior.
 */
function loadInstrument(): InstrumentConstructor {
    class MockTreeItem {
        description?: string
        tooltip?: unknown
        contextValue?: string
        iconPath?: unknown
        label?: string

        constructor(label: string) {
            this.label = label
        }
    }

    class MockMarkdownString {
        constructor(value: string) {
            void value
        }
    }

    class MockConnection {
        static from() {
            return undefined
        }
    }

    const dependencies: Record<string, unknown> = {
        vscode: {
            TreeItem: MockTreeItem,
            TreeItemCollapsibleState: { Collapsed: 1, Expanded: 2, None: 0 },
            EventEmitter: MockEventEmitter,
            MarkdownString: MockMarkdownString,
        },
        "./resourceManager": {
            idn_to_string: () => "",
            IoType: { Lan: "Lan", Visa: "Visa" },
        },
        "./connection": {
            Connection: MockConnection,
            ConnectionStatus,
            connectionStatusIcon: () => undefined,
            contextValueStatus: (value: string, status: ConnectionStatus) =>
                value.replace(
                    /Hidden|Inactive|Active|Connecting|Connected/,
                    ConnectionStatus[status],
                ),
        },
    }
    const source = readFileSync(join(__dirname, "..", "instrument.ts"), "utf8")
    const compiled = transpileModule(source, {
        compilerOptions: {
            module: ModuleKind.CommonJS,
            target: ScriptTarget.ES2022,
        },
    }).outputText
    const exports = {}
    const requireFromTest = createRequire(__filename)

    runInNewContext(compiled, {
        exports,
        require: (name: string): unknown =>
            name in dependencies ? dependencies[name] : requireFromTest(name),
    })

    return (exports as { Instrument: InstrumentConstructor }).Instrument
}

/** Creates a manually controlled promise for testing an in-flight save. */
function deferred<T>() {
    let resolve!: (value: T | PromiseLike<T>) => void
    const promise = new Promise<T>((res) => {
        resolve = res
    })
    return { promise, resolve }
}

suite("Connection locking", function () {
    test("a typed connection locks its tracked instrument once discovered", async function () {
        const saveStarted = deferred<void>()
        const saveGate = deferred<void>()
        const trackedInstrument = new MockInstrument({
            vendor: "Keithley",
            model: "MP5103",
            serial_number: "SN-1",
            firmware_rev: "1.0",
        })
        const provider = {
            instruments: [trackedInstrument],
            addOrUpdateInstrument: (instrument: MockInstrument) => {
                // Discovery may resolve a newly typed connection to an
                // existing instrument object with a different identity.
                for (const connection of instrument.connections) {
                    trackedInstrument.addConnection(connection)
                }
                return trackedInstrument
            },
            saveInstrument: async () => {
                saveStarted.resolve()
                await saveGate.promise
            },
        }
        const Connection = loadConnection(provider)
        const first = new Connection("Lan", "192.0.2.1", undefined)
        let cancelled = false
        const cancellation = new MockEventEmitter<void>()
        const token: CancellationToken = {
            get isCancellationRequested() {
                return cancelled
            },
            onCancellationRequested: cancellation.event,
        }
        const progress: Progress = { report() {} }

        first.checkLogin = () => Promise.resolve({ type: "NotPrompted" })
        first.ping = () => Promise.resolve(trackedInstrument.info)
        first.runConnectFlowWithTimeout = (
            name,
            flowProgress,
            cancel,
            origStatus,
            logLocation,
            acquireInstrumentLock,
        ) =>
            first.runConnectFlow(
                name,
                flowProgress,
                cancel,
                origStatus,
                logLocation,
                () => "user",
                acquireInstrumentLock,
            )

        // Hold persistence after typed discovery has acquired the tracked
        // instrument lock, while another interface attempts to connect.
        const firstAttempt = first.connect(undefined, { progress, token })
        await saveStarted.promise

        assert.strictEqual(first.parent, trackedInstrument)

        const second = new Connection("Visa", "USB0::SN-1::INSTR", undefined)
        second.parent = trackedInstrument

        assert.isFalse(await second.connect(undefined, { progress, token }))

        cancelled = true
        cancellation.fire(undefined)
        saveGate.resolve()
        assert.isFalse(await firstAttempt)

        // A retry succeeding proves finally released the canonical instrument lock.
        second.runConnectFlowWithTimeout = () => Promise.resolve(true)
        assert.isTrue(await second.connect(undefined, { progress, token }))
    })

    test("a failed save restores the original connection status and allows retry", async function () {
        const saveError = new Error("Unable to persist instrument settings")
        const provider = {
            instruments: [] as InstrumentHarness[],
            addOrUpdateInstrument: (instrument: InstrumentHarness) => {
                provider.instruments.push(instrument)
                return instrument
            },
            saveInstrument: () => Promise.reject(saveError),
        }
        const Connection = loadConnection(provider)
        const connection = new Connection("Lan", "192.0.2.1", undefined)
        const originalStatus = ConnectionStatus.Active
        const token: CancellationToken = {
            isCancellationRequested: false,
            onCancellationRequested: () => ({ dispose() {} }),
        }
        const progress: Progress = { report() {} }

        connection.status = originalStatus
        prepareSuccessfulDiscovery(connection, {
            vendor: "Keithley",
            model: "MP5103",
            serial_number: "SN-1",
            firmware_rev: "1.0",
        })

        let caughtError: unknown
        try {
            await connection.connect(undefined, { progress, token })
        } catch (error) {
            caughtError = error
        }

        assert.strictEqual(caughtError, saveError)
        assert.equal(connection.status, originalStatus)

        // A subsequent attempt entering its flow proves the in-progress guard
        // and instrument lock were released after the failed save.
        connection.runConnectFlowWithTimeout = () => Promise.resolve(true)
        assert.isTrue(await connection.connect(undefined, { progress, token }))
    })

    test("a terminal startup failure cleans up and restores status", async function () {
        const startupError = new Error("Unable to show terminal")
        let disposeCount = 0
        const provider = {
            instruments: [] as InstrumentHarness[],
            addOrUpdateInstrument: (instrument: InstrumentHarness) => {
                provider.instruments.push(instrument)
                return instrument
            },
            saveInstrument: () => Promise.resolve(),
        }
        const Connection = loadConnection(provider, undefined, () => ({
            show() {
                throw startupError
            },
            dispose() {
                disposeCount++
            },
        }))
        const connection = new Connection("Lan", "192.0.2.1", undefined)
        const originalStatus = ConnectionStatus.Active
        const token: CancellationToken = {
            isCancellationRequested: false,
            onCancellationRequested: () => ({ dispose() {} }),
        }
        const progress: Progress = { report() {} }

        connection.status = originalStatus
        prepareSuccessfulDiscovery(connection, {
            vendor: "Keithley",
            model: "MP5103",
            serial_number: "SN-1",
            firmware_rev: "1.0",
        })

        let caughtError: unknown
        try {
            await connection.connect(undefined, { progress, token })
        } catch (error) {
            caughtError = error
        }

        assert.strictEqual(caughtError, startupError)
        assert.equal(disposeCount, 1)
        assert.equal(connection.status, originalStatus)

        // A retry can enter a fresh flow only if the failed terminal was cleared.
        connection.runConnectFlowWithTimeout = () => Promise.resolve(true)
        assert.isTrue(await connection.connect(undefined, { progress, token }))
    })

    test("a reporting failure after connection setup preserves the live terminal", async function () {
        const reportError = new Error("Unable to report connection progress")
        let disposeCount = 0
        let showCount = 0
        const provider = {
            instruments: [] as InstrumentHarness[],
            addOrUpdateInstrument: (instrument: InstrumentHarness) => {
                provider.instruments.push(instrument)
                return instrument
            },
            saveInstrument: () => Promise.resolve(),
        }
        const Connection = loadConnection(provider, undefined, () => ({
            show() {
                showCount++
            },
            dispose() {
                disposeCount++
            },
        }))
        const connection = new Connection("Lan", "192.0.2.1", undefined)
        const token: CancellationToken = {
            isCancellationRequested: false,
            onCancellationRequested: () => ({ dispose() {} }),
        }
        const progress: Progress = {
            report({ message }) {
                if (message?.startsWith("Connected to instrument")) {
                    throw reportError
                }
            },
        }

        prepareSuccessfulDiscovery(connection, {
            vendor: "Keithley",
            model: "MP5103",
            serial_number: "SN-1",
            firmware_rev: "1.0",
        })

        let caughtError: unknown
        try {
            await connection.connect(undefined, { progress, token })
        } catch (error) {
            caughtError = error
        }

        assert.strictEqual(caughtError, reportError)
        assert.equal(connection.status, ConnectionStatus.Connected)
        assert.equal(disposeCount, 0)

        // Existing live terminals remain reusable after non-critical reporting fails.
        assert.isTrue(await connection.connect(undefined, { progress, token }))
        assert.equal(showCount, 2)
    })

    // Verify a lock conflict is rejected before the real instrument merge can
    // forward a duplicate address's status or replace a LAN alias.
    test("a rejected typed connection does not merge into the locked instrument", async function () {
        for (const address of ["192.0.2.1", "192.0.2.2"]) {
            const RealInstrument = loadInstrument()
            const trackedInstrument = new RealInstrument({
                vendor: "Keithley",
                model: "MP5103",
                serial_number: "SN-1",
                firmware_rev: "1.0",
            })
            const Connection = loadConnection(
                {
                    instruments: [trackedInstrument],
                    addOrUpdateInstrument: (instrument) => {
                        const tracked = trackedInstrument
                        for (const connection of instrument.connections) {
                            // Delegate to the production merge logic so this
                            // test catches status forwarding and alias replacement.
                            tracked.addConnection(connection)
                        }
                        return tracked
                    },
                    saveInstrument: () => Promise.resolve(),
                },
                RealInstrument,
            )
            const inFlightConnection = new Connection(
                "Lan",
                "192.0.2.1",
                undefined,
            )
            trackedInstrument.addConnection(inFlightConnection)
            inFlightConnection.status = ConnectionStatus.Connecting

            const finishFirstAttempt = deferred<boolean>()
            inFlightConnection.runConnectFlowWithTimeout = () =>
                finishFirstAttempt.promise
            const token: CancellationToken = {
                isCancellationRequested: false,
                onCancellationRequested: () => ({ dispose() {} }),
            }
            const progress: Progress = { report() {} }
            const firstAttempt = inFlightConnection.connect(undefined, {
                progress,
                token,
            })

            // Exercise both a duplicate LAN address (status forwarding) and a
            // different LAN address (which would replace the tracked interface).
            const typedConnection = new Connection("Lan", address, undefined)
            typedConnection.checkLogin = () =>
                Promise.resolve({ type: "NotPrompted" })
            typedConnection.ping = () => Promise.resolve(trackedInstrument.info)
            typedConnection.runConnectFlowWithTimeout = (
                name,
                flowProgress,
                cancel,
                origStatus,
                logLocation,
                acquireLock,
            ) =>
                typedConnection.runConnectFlow(
                    name,
                    flowProgress,
                    cancel,
                    origStatus,
                    logLocation,
                    () => "user",
                    acquireLock,
                )

            // The provider merge uses the real Instrument.addConnection(), which
            // would forward status for a duplicate address or replace a LAN alias.
            assert.isFalse(
                await typedConnection.connect(undefined, { progress, token }),
            )
            assert.deepEqual(trackedInstrument.connections, [
                inFlightConnection,
            ])
            assert.equal(inFlightConnection.status, ConnectionStatus.Connecting)

            finishFirstAttempt.resolve(false)
            assert.isFalse(await firstAttempt)
        }
    })
})
