// These tests exercise the real Connection implementation with minimal VS Code
// and provider stubs. Keep them separate from instrumentProvider.test.ts,
// which substitutes MockConnection and therefore cannot cover Connection.connect().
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

interface CancellationToken {
    isCancellationRequested: boolean
    onCancellationRequested: (listener: () => void) => { dispose(): void }
}

interface Progress {
    report(value: { message?: string; increment?: number }): void
}

type AcquireInstrumentLock = (instrument: MockInstrument) => boolean

interface ConnectionHarness {
    parent?: MockInstrument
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

/**
 * Loads the production Connection class while replacing VS Code and provider
 * dependencies, allowing its connection lifecycle to be tested in Node.
 */
function loadConnection(provider: {
    addOrUpdateInstrument(instrument: MockInstrument): MockInstrument
    saveInstrument(instrument: MockInstrument): Promise<void>
}): ConnectionConstructor {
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
        "./instrument": { Instrument: MockInstrument },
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
        require: (name: string): unknown =>
            name in dependencies ? dependencies[name] : requireFromTest(name),
    })

    return (exports as { Connection: ConnectionConstructor }).Connection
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

        // A typed connection begins without a parent; discovery and provider
        // registration happen before the save promise yields control.
        // Keep persistence pending to hold the discovered instrument lock while
        // a second interface tries to connect.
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
})
