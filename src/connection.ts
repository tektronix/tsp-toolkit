import * as os from "os"
import * as child from "child_process"
import { join } from "path"
import { mkdtempSync, statSync } from "fs"
import * as vscode from "vscode"
import { EXECUTABLE } from "./kic-cli"
import { IIDNInfo, InstrInfo, IoType } from "./resourceManager"
import { LOG_DIR } from "./utility"
import { Log } from "./logging"
import { Instrument } from "./instrument"
import { CULL_THRESHOLD_MS, InstrumentProvider } from "./instrumentProvider"
import { ConnectionStatus } from "./connectionStatus"

export { ConnectionStatus }

/**
 * How long to wait for an instrument terminal to close after sending `.exit`
 */
const TERMINAL_EXIT_TIMEOUT_MS = 10_000

/**
 * How long to wait for an in-progress connection attempt to finish before
 * updating. This is generous because connecting may prompt the user to log in.
 */
const CONNECTING_WAIT_TIMEOUT_MS = 120_000

/**
 * Matches the credential prompt that kic prints when it needs to log in
 */
const LOGIN_PROMPT_PATTERN = /Enter (Username|Password)/

export type LoginStatus =
    | {
          type: "Protected"
          username: boolean
          password: boolean
          keyring?: string
      }
    | { type: "NotPrompted" }
    | { type: "InUse" }

/**
 * Identifies who/what triggered a connection attempt's cancellation.
 */
type CancelReason = "user" | "timeout"
type InstrumentLockAcquirer = (instrument: Instrument) => boolean

export function connectionStatusIcon(
    status: ConnectionStatus | undefined,
): vscode.ThemeIcon {
    switch (status) {
        case ConnectionStatus.Hidden:
            return new vscode.ThemeIcon(
                "eye-closed",
                new vscode.ThemeColor("list.deemphasizedForeground"),
            )
        case undefined:
        case ConnectionStatus.Inactive:
            return new vscode.ThemeIcon(
                "vm-outline",
                new vscode.ThemeColor("list.deemphasizedForeground"),
            )
        case ConnectionStatus.Active:
            return new vscode.ThemeIcon(
                "vm-active",
                new vscode.ThemeColor("progressBar.background"),
            )
        case ConnectionStatus.Connecting:
            return new vscode.ThemeIcon(
                "sync~spin",
                new vscode.ThemeColor("progressBar.background"),
            )
        case ConnectionStatus.Connected:
            return new vscode.ThemeIcon(
                "vm-running",
                new vscode.ThemeColor("testing.iconPassed"),
            )
    }

    return new vscode.ThemeIcon("warning")
}

export function statusToString(status: ConnectionStatus | undefined): string {
    switch (status) {
        case ConnectionStatus.Hidden:
            return "Hidden"
        case undefined:
        case ConnectionStatus.Inactive:
            return "Inactive"
        case ConnectionStatus.Active:
            return "Active"
        case ConnectionStatus.Connecting:
            return "Connecting"
        case ConnectionStatus.Connected:
            return "Connected"
    }
}

export function contextValueStatus(
    contextValue: string,
    status: ConnectionStatus | undefined,
): string {
    if (contextValue.match(/Connected|Connecting|Active|Inactive|Hidden/)) {
        return contextValue.replace(
            /Connected|Connecting|Active|Inactive|Hidden/,
            statusToString(status ?? ConnectionStatus.Inactive),
        )
    } else {
        return contextValue + statusToString(status)
    }
}

/**
 * A tree item that holds the details of an instrument connection interface/protocol
 */
export class Connection extends vscode.TreeItem implements vscode.Disposable {
    private static readonly _instrumentsInProgress = new Set<Instrument>()

    private _lastFound = new Date(0)
    private _type: IoType = IoType.Lan
    private _addr: string = ""
    private _keyring: string | null | undefined = undefined
    private _status: ConnectionStatus | undefined = undefined

    private _parent: Instrument | undefined = undefined

    private _onChangedStatus = new vscode.EventEmitter<
        ConnectionStatus | undefined
    >()

    private _terminal: vscode.Terminal | undefined = undefined
    private _background_process: child.ChildProcess | undefined = undefined
    private _updateInProgress = false
    private _connectInProgress = false

    readonly onChangedStatus: vscode.Event<ConnectionStatus | undefined> =
        this._onChangedStatus.event

    static from(info: InstrInfo) {
        return new Connection(info.io_type, info.instr_address, undefined)
    }

    constructor(conn_type: IoType, addr: string, found: Date | undefined) {
        super(addr, vscode.TreeItemCollapsibleState.None)
        this._type = conn_type
        this._addr = addr
        this.contextValue = "CONN"
        this.status = ConnectionStatus.Inactive
        this._lastFound = found ?? new Date(0)
        this.enable(true)
    }

    dispose() {
        if (this._terminal) {
            this._terminal.dispose()
            this._terminal = undefined
        }

        this.terminateBackgroundProcess(this._background_process)
        this._onChangedStatus.dispose()
    }

    enable(enable: boolean) {
        const term = enable ? "Enabled" : "Disabled"
        if (this.contextValue && this.contextValue?.match(/Disabled|Enabled/)) {
            this.contextValue = this.contextValue.replace(
                /Disabled|Enabled/,
                term,
            )
        } else {
            this.contextValue = this.contextValue + term
        }
        this.contextValue = this.contextValue?.replace(/Hidden/g, "")
        if (this.parent?.hidden) {
            this.contextValue += "Hidden"
        }
    }

    get type(): IoType {
        return this._type
    }

    get keyring(): string | null | undefined {
        return this._keyring
    }

    get addr(): string {
        return this._addr
    }

    set addr(addr: string) {
        this._addr = addr
        this.label = addr
    }

    get status(): ConnectionStatus | undefined {
        if (this.terminal && this._terminal?.exitStatus === undefined) {
            this.status = ConnectionStatus.Connected
        }
        return this._status
    }

    set status(status: ConnectionStatus | undefined) {
        this.iconPath = connectionStatusIcon(status)
        this.contextValue = contextValueStatus(
            this.contextValue ?? "CONN",
            status,
        )

        if (this._status !== status) {
            this._status = status
            this._onChangedStatus.fire(this._status)
        }
    }

    get parent(): Instrument | undefined {
        return this._parent
    }

    set parent(instr: Instrument) {
        this._parent = instr
    }

    get terminal() {
        return this._terminal
    }

    set lastFound(a: Date) {
        this._lastFound = a
    }
    get lastFound(): Date {
        return this._lastFound
    }

    /**
     * Combine multiple cancellation tokens into one token.
     *
     * The returned disposable must be disposed when the combined token is no
     * longer required. This prevents cancellation event listeners from leaking.
     */
    private static combineCancellationTokens(
        ...tokens: vscode.CancellationToken[]
    ): {
        token: vscode.CancellationToken
        dispose: () => void
    } {
        const source = new vscode.CancellationTokenSource()
        const disposables: vscode.Disposable[] = []

        const cancel = () => {
            if (!source.token.isCancellationRequested) {
                source.cancel()
            }
        }

        for (const token of tokens) {
            if (token.isCancellationRequested) {
                cancel()
                break
            }

            disposables.push(token.onCancellationRequested(cancel))
        }

        return {
            token: source.token,
            dispose: () => {
                for (const disposable of disposables) {
                    disposable.dispose()
                }

                disposables.length = 0
                source.dispose()
            },
        }
    }

    /**
     * Terminate a specific background process.
     *
     * The process is cleared from _background_process only if it is still the
     * process currently owned by this Connection. This prevents an old
     * timeout/callback from accidentally clearing or terminating a newer
     * process.
     */
    private terminateBackgroundProcess(
        process: child.ChildProcess | undefined,
    ): void {
        if (!process) {
            return
        }

        if (os.platform() === "win32" && process.pid) {
            // The following was the only configuration of options found to work.
            // Do NOT remove the `/F` unless you have rigorously proven that it
            // consistently works.
            child.spawnSync("TaskKill", [
                "/PID",
                process.pid.toString(),
                "/T",
                "/F",
            ])
        } else if (!process.killed) {
            process.kill("SIGINT")
        }

        if (this._background_process === process) {
            this._background_process = undefined
        }
    }

    /**
     * Terminate the currently active background process.
     */
    private terminateBackgroundProcessOnCancel(): void {
        this.terminateBackgroundProcess(this._background_process)
    }

    /**
     * Wraps runConnectFlow with a user-configurable connection timeout.
     *
     * Cancellation can happen from either:
     * - the user cancelling the VS Code progress notification, or
     * - the configured connection timeout expiring.
     *
     * Both paths use the same cancellation handling inside runConnectFlow,
     * which terminates the active background process and restores the
     * original connection status.
     */
    private async runConnectFlowWithTimeout(
        name: string | undefined,
        progress: vscode.Progress<{ message?: string; increment?: number }>,
        cancel: vscode.CancellationToken,
        orig_status: ConnectionStatus | undefined,
        LOGLOC: { file: string; func: string },
        acquireInstrumentLock: InstrumentLockAcquirer,
    ): Promise<boolean> {
        const configuredTimeout = vscode.workspace
            .getConfiguration("tsp")
            .get<number>("connectionTimeout", 100)

        const timeoutSeconds =
            Number.isFinite(configuredTimeout) && configuredTimeout >= 0
                ? configuredTimeout
                : 100

        // A timeout of 0 explicitly disables the connection timeout.
        if (timeoutSeconds === 0) {
            return this.runConnectFlow(
                name,
                progress,
                cancel,
                orig_status,
                LOGLOC,
                () => "user",
                acquireInstrumentLock,
            )
        }

        const timeoutSource = new vscode.CancellationTokenSource()

        // Records which of the two tokens actually caused the cancellation, so
        // runConnectFlow can report the real reason instead of guessing.
        // Left undefined until the first of the two sources fires — whichever
        // sets it first wins, so a near-simultaneous user-cancel/timeout race
        // can't produce an ambiguous reason.
        let cancelReason: CancelReason | undefined

        // Registered before combineCancellationTokens() so it always runs
        // before the forwarding listener that triggers runConnectFlow's
        // cancellation handler — otherwise getCancelReason() could be read
        // before "user" is recorded.
        const userCancellationListener = cancel.onCancellationRequested(() => {
            cancelReason ??= "user"
        })

        const combined = Connection.combineCancellationTokens(
            cancel,
            timeoutSource.token,
        )

        const timeoutHandle = setTimeout(() => {
            // Someone else (the user) already claimed the cancellation.
            if (cancelReason !== undefined) {
                return
            }

            cancelReason = "timeout"

            Log.warn(
                `Connection to ${this.addr} timed out after ${timeoutSeconds} second(s)`,
                LOGLOC,
            )

            vscode.window.showWarningMessage(
                `Connecting to ${this.addr} timed out after ${timeoutSeconds} second(s). ` +
                    "Check that the instrument is reachable, or increase the " +
                    '"tsp.connectionTimeout" setting, and try again.',
            )

            timeoutSource.cancel()
        }, timeoutSeconds * 1000)

        try {
            return await this.runConnectFlow(
                name,
                progress,
                combined.token,
                orig_status,
                LOGLOC,
                () => cancelReason ?? "user",
                acquireInstrumentLock,
            )
        } finally {
            clearTimeout(timeoutHandle)
            userCancellationListener.dispose()
            combined.dispose()
            timeoutSource.dispose()
        }
    }

    private async runConnectFlow(
        name: string | undefined,
        progress: vscode.Progress<{ message?: string; increment?: number }>,
        cancel: vscode.CancellationToken,
        orig_status: ConnectionStatus | undefined,
        LOGLOC: { file: string; func: string },
        getCancelReason: () => CancelReason,
        acquireInstrumentLock: InstrumentLockAcquirer,
    ): Promise<boolean> {
        const cancelIfRequested = (): boolean => {
            if (!cancel.isCancellationRequested) {
                return false
            }

            // Cancellation can happen while awaited operations are in flight.
            // Re-checking here prevents follow-up side effects after cancellation.
            this.status = orig_status
            return true
        }

        this.status = ConnectionStatus.Connecting

        // temporary added delay for testing
        //await new Promise((resolve) => setTimeout(resolve, 3000))

        // Disposed in the finally block below so this listener doesn't
        // outlive a single connect() attempt
        const cancellationListener = cancel.onCancellationRequested(() => {
            const reason = getCancelReason()

            if (reason === "timeout") {
                Log.warn("Connection attempt cancelled due to timeout", LOGLOC)
            } else {
                Log.info("Connection attempt cancelled by user", LOGLOC)
            }

            this.terminateBackgroundProcessOnCancel()
            this.status = orig_status
        })

        let createdTerminal: vscode.Terminal | undefined
        let connectionEstablished = false

        try {
            if (cancelIfRequested()) {
                return false
            }
            //Dump output queue if enabled
            // Disabled dumping output queue on connect until it is reimplemented
            //let dump_path = undefined
            //if (
            //    vscode.workspace
            //        .getConfiguration("tsp")
            //        .get("dumpQueueOnConnect") === true
            //) {
            //    progress.report({
            //        message:
            //            "Dumping data from instrument output queue",
            //    })
            //    dump_path = await this.dumpOutputQueue()
            //}

            progress.report({
                message: "Checking if instrument requires authentication",
            })

            if (cancelIfRequested()) {
                return false
            }

            const login_required = await this.checkLogin()

            // check after await: cancellation might occur while checkLogin is running
            if (cancelIfRequested()) {
                return false
            }

            if (login_required.type === "NotPrompted") {
                Log.debug("No login required", LOGLOC)
            } else if (login_required.type === "InUse") {
                vscode.window.showErrorMessage(
                    `Instrument at ${this._addr} already in use. Make sure you logout at other locations before connecting.`,
                )
                Log.error(
                    "Connection failed: instrument already in use.",
                    LOGLOC,
                )
                this.status = orig_status
                return false
            } else if (login_required.type === "Protected") {
                for (let i = 1; i <= 3; i++) {
                    //TODO: Prompt for the required information (if any)
                    if (i > 1 && login_required.keyring) {
                        login_required.keyring = undefined
                    }

                    progress.report({
                        message: `Attempt ${i} of 3: Prompting for instrument authentication details`,
                    })

                    // check before prompt: avoid opening/continuing interactive UI after cancel
                    if (cancelIfRequested()) {
                        return false
                    }

                    // Cancel the input box with the connection attempt so the
                    // in-progress guard can be released after timeout or cancel.
                    const login_details = await this.promptDetails(
                        login_required,
                        cancel,
                    )

                    // check after await: user may cancel while input box is open
                    if (cancelIfRequested()) {
                        return false
                    }

                    if (login_details.cancelled) {
                        Log.info(
                            "Login cancelled by user (Escape pressed)",
                            LOGLOC,
                        )
                        this.status = orig_status
                        return false
                    }

                    this._keyring = await this.login(login_details)

                    // check after await: login process may still complete after cancellation
                    if (cancelIfRequested()) {
                        return false
                    }

                    if (this._keyring) {
                        break
                    }

                    if (
                        (this._keyring === undefined ||
                            this._keyring === null) &&
                        i < 3
                    ) {
                        vscode.window.showWarningMessage(
                            `Credentials incorrect for instrument at ${this._addr}, please try again.`,
                        )
                        Log.error(
                            "Credentials are incorrect, please try again.",
                            LOGLOC,
                        )
                    }

                    if (
                        (this._keyring === undefined ||
                            this._keyring === null) &&
                        i === 3
                    ) {
                        vscode.window.showErrorMessage(
                            `Unable to connect to instrument at ${this._addr}, please check your credentials and try again.`,
                        )
                        Log.error(
                            "Connection failed: unable to reach requested instrument, user exceeded login attempts.",
                            LOGLOC,
                        )
                        this.status = orig_status
                        return false
                    }
                }
            } else {
                vscode.window.showErrorMessage(
                    `Unable to connect to instrument at ${this._addr}`,
                )
                Log.error(
                    "Connection failed: unable to reach requested instrument.",
                    LOGLOC,
                )
                this.status = orig_status
                return false
            }

            //Get instrument info
            progress.report({
                message: "Getting instrument information",
            })

            if (cancelIfRequested()) {
                return false
            }

            const info = await this.ping()

            // check after await: ping can return after cancellation was requested
            if (cancelIfRequested()) {
                return false
            }

            if (!info) {
                vscode.window.showErrorMessage(
                    `Unable to connect to instrument at ${this.addr}: could not get instrument information`,
                )
                this.status = orig_status
                return false
            }

            if (!this._parent) {
                this._parent = new Instrument(
                    info,
                    name !== "" ? name : undefined,
                )
                this._parent.addConnection(this)
            } else {
                this._parent.updateInfo(info)
            }

            // check before persistence to avoid saving cancelled connection attempts
            if (cancelIfRequested()) {
                return false
            }

            const provider = InstrumentProvider.instance
            const trackedInstrument = provider.instruments.find(
                (instrument) =>
                    instrument.info.model === this._parent?.info.model &&
                    instrument.info.serial_number ===
                        this._parent?.info.serial_number,
            )
            const instrumentToLock = trackedInstrument ?? this._parent

            // Resolve and lock the canonical instrument before addOrUpdateInstrument
            // can merge this connection or replace an existing interface.
            if (!acquireInstrumentLock(instrumentToLock)) {
                this.status = orig_status
                return false
            }

            const registeredInstrument = provider.addOrUpdateInstrument(
                this._parent,
            )
            if (registeredInstrument !== instrumentToLock) {
                // The provider must register the same instrument resolved above;
                // fail safely rather than continue without holding its lock.
                this.status = orig_status
                return false
            }
            await provider.saveInstrument(registeredInstrument)

            // check after await: save operation may complete after cancellation
            if (cancelIfRequested()) {
                return false
            }

            const additional_terminal_args: string[] = []

            // Disabled dumping output queue on connect until it is reimplemented
            //if (dump_path) {
            //    additional_terminal_args.push(
            //        "--dump-output",
            //        dump_path,
            //    )
            //}

            progress.report({
                message: `Connecting to instrument with model ${info.model} and S/N ${info.serial_number}`,
            })

            //Connect terminal
            if (cancelIfRequested()) {
                return false
            }

            const terminal_args = [
                "--log-file",
                join(
                    LOG_DIR,
                    `${new Date().toISOString().substring(0, 10)}-kic.log`,
                ),
                "connect",
                this.addr,
            ]

            for (const a of additional_terminal_args) {
                terminal_args.push(a)
            }

            if (this._keyring) {
                terminal_args.push("--keyring", this._keyring)
            }

            if (
                vscode.workspace.getConfiguration("tsp").get("reset") === true
            ) {
                terminal_args.push("--reset")
            }

            if (
                vscode.workspace
                    .getConfiguration("tsp")
                    .get("clearErrorQueue") === true
            ) {
                terminal_args.push("--clear-error-queue")
            }

            Log.debug("Starting VSCode Terminal", LOGLOC)

            createdTerminal = vscode.window.createTerminal({
                name: this._parent.name,
                shellPath: EXECUTABLE,
                shellArgs: terminal_args,
                isTransient: true, // Don't try to reinitialize the terminal when restarting vscode
                iconPath: {
                    light: vscode.Uri.file(
                        join(
                            __dirname,
                            "..",
                            "resources",
                            "light",
                            "tsp-terminal-icon.svg",
                        ),
                    ),
                    dark: vscode.Uri.file(
                        join(
                            __dirname,
                            "..",
                            "resources",
                            "dark",
                            "tsp-terminal-icon.svg",
                        ),
                    ),
                },
            })
            this._terminal = createdTerminal

            this._terminal.show(false)

            // Handle cancellation after terminal is created
            if (cancelIfRequested()) {
                this._terminal.dispose()
                this._terminal = undefined
                return false
            }
            this.status = ConnectionStatus.Connected

            vscode.window.onDidCloseTerminal((t) => {
                Log.info("Terminal closed", LOGLOC)

                if (
                    t.creationOptions.iconPath !== undefined &&
                    // eslint-disable-next-line @typescript-eslint/no-base-to-string
                    t.creationOptions.iconPath
                        .toString()
                        .search("tsp-terminal-icon") &&
                    t.name === this._parent?.name &&
                    t.processId === this._terminal?.processId
                ) {
                    this.status = ConnectionStatus.Active
                    this._terminal = undefined

                    if (
                        t.exitStatus?.reason !==
                        vscode.TerminalExitReason.Process
                    ) {
                        setTimeout(() => {
                            Log.debug("Resetting closed instrument", LOGLOC)
                            this.reset().catch(() => {})
                            this.status = ConnectionStatus.Active
                        }, 500)
                    }
                }
            }, this)

            // From here, the terminal and Connected state represent a live
            // connection; later reporting failures must not roll it back.
            connectionEstablished = true

            Log.debug(`Connected to ${this._parent.name}`, LOGLOC)

            progress.report({
                message: `Connected to instrument with model ${info.model} and S/N ${info.serial_number}, saving to global settings`,
            })

            return true
        } catch (error) {
            if (!connectionEstablished) {
                if (createdTerminal) {
                    // Clear the field before disposal so a close event caused
                    // by cleanup cannot be mistaken for a user-closing terminal.
                    if (this._terminal === createdTerminal) {
                        this._terminal = undefined
                    }

                    try {
                        createdTerminal.dispose()
                    } catch (cleanupError) {
                        // Keep the failure that caused startup to abort as the
                        // caller-visible error, but don't hide cleanup failures.
                        Log.error(
                            `Failed to dispose terminal after connection startup failed: ${String(cleanupError)}`,
                            LOGLOC,
                        )
                    }
                }

                // Awaited operations such as saveInstrument can fail without
                // reaching a normal failure branch. Restore the retryable UI
                // state only when this attempt did not establish a connection.
                this.status = orig_status
            }
            throw error
        } finally {
            cancellationListener.dispose()
        }
    }

    async checkLogin(timeout_ms?: number): Promise<LoginStatus> {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.checkLogin()",
        }

        Log.debug("Checking if instrument requires login", LOGLOC)

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const backgroundProcess = child.spawn(
            EXECUTABLE,
            [
                "--log-file",
                join(
                    LOG_DIR,
                    `${new Date().toISOString().substring(0, 10)}-kic.log`,
                ),
                "check-login",
                this.addr,
            ],
            {
                env: { CLICOLOR: "1", CLICOLOR_FORCE: "1" },
            },
        )

        this._background_process = backgroundProcess

        let timeoutHandle: NodeJS.Timeout | undefined

        if (timeout_ms !== undefined && timeout_ms > 0) {
            timeoutHandle = setTimeout(() => {
                if (this._background_process === backgroundProcess) {
                    this.terminateBackgroundProcess(backgroundProcess)
                }
            }, timeout_ms)
        }

        try {
            const requirements = await new Promise<LoginStatus>((resolve) => {
                let data = ""

                backgroundProcess.stderr?.on("data", (chunk) => {
                    Log.trace(`Info stderr: ${chunk}`, LOGLOC)
                })

                backgroundProcess.stdout?.on("data", (chunk) => {
                    data += chunk
                })

                backgroundProcess.on("exit", (code) => {
                    if (code === 0) {
                        resolve({ type: "NotPrompted" })
                        return
                    }

                    if (code === 2) {
                        resolve({ type: "InUse" })
                        return
                    }

                    if (code === 3 || code === 4) {
                        const ret: {
                            username: boolean
                            password: boolean
                            keyring?: string
                        } = {
                            username: false,
                            password: false,
                            keyring: undefined,
                        }

                        const d = data.toString()
                        const [, details] = d.split(": ")

                        if (details) {
                            const reqs = details.split(",")

                            if (
                                (reqs.length > 1 &&
                                    d.search(/USERNAME/g) === -1) ||
                                reqs.length > 2
                            ) {
                                ret.keyring = reqs[reqs.length - 1].trim()
                            }
                        }

                        ret.password = true

                        if (d.search(/USERNAME/g) !== -1) {
                            ret.username = true
                        }

                        resolve({
                            type: "Protected",
                            username: ret.username,
                            password: ret.password,
                            keyring: ret.keyring,
                        })
                        return
                    }

                    resolve({ type: "NotPrompted" })
                })
            })

            const exit_code = backgroundProcess.exitCode

            Log.trace(
                `Info process exited with code: ${exit_code}, requirements: ${JSON.stringify(requirements)}`,
                LOGLOC,
            )

            return requirements
        } finally {
            if (timeoutHandle) {
                clearTimeout(timeoutHandle)
            }

            if (this._background_process === backgroundProcess) {
                this._background_process = undefined
            }
        }
    }

    async promptDetails(
        reqs: {
            username: boolean
            password: boolean
            keyring?: string
        },
        token: vscode.CancellationToken,
    ): Promise<{
        username?: string
        password?: string
        keyring?: string
        cancelled?: boolean
    }> {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.promptDetails()",
        }

        Log.debug("Prompting user for login details", LOGLOC)

        const credentials: {
            username?: string
            password?: string
            keyring?: string
        } = {
            username: undefined,
            password: undefined,
            keyring: undefined,
        }

        if (reqs.keyring) {
            credentials.keyring = reqs.keyring
            return credentials
        }

        if (reqs.username) {
            const username = await vscode.window.showInputBox(
                {
                    title: "Enter Username",
                    placeHolder: "Username -- Leave blank for default user",
                    prompt: "Enter the username for the instrument to which you are trying to connect.",
                    ignoreFocusOut: true,
                },
                token,
            )

            // Escape was pressed: cancel the login attempt instead of treating it as a blank username
            if (username === undefined) {
                return { cancelled: true }
            }

            credentials.username = username
        }

        if (reqs.password) {
            const password = await vscode.window.showInputBox(
                {
                    title: "Enter Password",
                    placeHolder: "password",
                    password: true,
                    prompt: "Enter the password for the instrument to which you are trying to connect.",
                    ignoreFocusOut: true,
                    validateInput: (value: string) =>
                        value.length === 0
                            ? "Password field cannot be empty"
                            : null,
                },
                token,
            )

            // Escape was pressed: cancel the login attempt instead of treating it as incorrect credentials
            if (password === undefined) {
                return { cancelled: true }
            }

            credentials.password = password
        }

        return credentials
    }

    /**
     * Login to the instrument and get back the ID of the stored credential from the system credential manager.
     *
     * @param credentials The username (optional) and password (optional) to use to login to the instrument
     * @returns The keyring identifier used to access the instrument credentials
     */
    async login(credentials: {
        username?: string
        password?: string
        keyring?: string
    }): Promise<string | null | undefined> {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.login()",
        }

        Log.debug("Logging into instrument", LOGLOC)

        const args = [
            "--log-file",
            join(
                LOG_DIR,
                `${new Date().toISOString().substring(0, 10)}-kic.log`,
            ),
            "login",
            this.addr,
        ]

        if (credentials.keyring) {
            args.push("--keyring", credentials.keyring)
        } else {
            if (!credentials.username && !credentials.password) {
                return null
            }

            if (
                credentials.username &&
                credentials.username.trim().length > 0
            ) {
                args.push("--username", credentials.username)
            }

            if (credentials.password) {
                args.push("--password", credentials.password)
            }
        }

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const backgroundProcess = child.spawn(EXECUTABLE, args, {
            env: { CLICOLOR: "1", CLICOLOR_FORCE: "1" },
        })

        this._background_process = backgroundProcess

        try {
            const keyring_id = await new Promise<string>((resolve) => {
                let data = ""

                backgroundProcess.stderr?.on("data", (chunk) => {
                    Log.trace(`Info stderr: ${chunk}`, LOGLOC)
                })

                backgroundProcess.stdout?.on("data", (chunk) => {
                    data += chunk
                })

                backgroundProcess.on("close", () => {
                    resolve(data.trim())
                })
            })

            const exit_code = backgroundProcess.exitCode

            Log.trace(
                `Login process exited with code: ${exit_code}, information: ${keyring_id.trim()}`,
                LOGLOC,
            )

            if (keyring_id === "") {
                Log.error(
                    "Unable to get keyring id after logging into instrument.",
                    LOGLOC,
                )
                return undefined
            }

            return keyring_id
        } finally {
            if (this._background_process === backgroundProcess) {
                this._background_process = undefined
            }
        }
    }

    async ping(timeout_ms?: number): Promise<IIDNInfo | null> {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.ping()",
        }

        Log.debug("Getting instrument information", LOGLOC)

        const args = [
            "--log-file",
            join(
                LOG_DIR,
                `${new Date().toISOString().substring(0, 10)}-kic.log`,
            ),
            "ping",
            "--json",
            this.addr,
        ]

        if (this._keyring) {
            args.push("--keyring", this._keyring)
        }

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const backgroundProcess = child.spawn(EXECUTABLE, args, {
            env: { CLICOLOR: "1", CLICOLOR_FORCE: "1" },
        })

        this._background_process = backgroundProcess

        let timeoutHandle: NodeJS.Timeout | undefined

        if (timeout_ms !== undefined && timeout_ms > 0) {
            timeoutHandle = setTimeout(() => {
                if (this._background_process === backgroundProcess) {
                    this.terminateBackgroundProcess(backgroundProcess)
                }
            }, timeout_ms)
        }

        try {
            const info_string = await new Promise<string | null>((resolve) => {
                let data = ""

                backgroundProcess.stderr?.on("data", (chunk) => {
                    Log.trace(`Info stderr: ${chunk}`, LOGLOC)
                })

                backgroundProcess.stdout?.on("data", (chunk) => {
                    data += chunk
                })

                backgroundProcess.on("close", (code) => {
                    if (code === 0) {
                        resolve(data)
                        return
                    }

                    resolve(null)
                })
            })

            if (!info_string) {
                return null
            }

            const exit_code = backgroundProcess.exitCode

            Log.trace(
                `Info process exited with code: ${exit_code}, information: ${info_string.trim()}`,
                LOGLOC,
            )

            if (info_string === "") {
                Log.error(
                    "Unable to connect to instrument, could not get instrument information",
                    LOGLOC,
                )
                return null
            }

            return <IIDNInfo>JSON.parse(info_string)
        } finally {
            if (timeoutHandle) {
                clearTimeout(timeoutHandle)
            }

            if (this._background_process === backgroundProcess) {
                this._background_process = undefined
            }
        }
    }

    async getInfo(timeout_ms?: number): Promise<IIDNInfo | null> {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.getInfo()",
        }

        Log.debug("Getting instrument information", LOGLOC)

        const args = [
            "--log-file",
            join(
                LOG_DIR,
                `${new Date().toISOString().substring(0, 10)}-kic.log`,
            ),
            "info",
            "--json",
            this.addr,
        ]

        if (this._keyring) {
            args.push("--keyring", this._keyring)
        }

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const backgroundProcess = child.spawn(EXECUTABLE, args, {
            env: { CLICOLOR: "1", CLICOLOR_FORCE: "1" },
        })

        this._background_process = backgroundProcess

        let timeoutHandle: NodeJS.Timeout | undefined

        if (timeout_ms !== undefined && timeout_ms > 0) {
            timeoutHandle = setTimeout(() => {
                if (this._background_process === backgroundProcess) {
                    this.terminateBackgroundProcess(backgroundProcess)
                }
            }, timeout_ms)
        }

        try {
            const info_string = await new Promise<string>((resolve) => {
                let data = ""

                backgroundProcess.stderr?.on("data", (chunk) => {
                    Log.trace(`Info stderr: ${chunk}`, LOGLOC)
                })

                backgroundProcess.stdout?.on("data", (chunk) => {
                    data += chunk
                })

                backgroundProcess.on("close", () => {
                    resolve(data)
                })
            })

            const exit_code = backgroundProcess.exitCode

            Log.trace(
                `Info process exited with code: ${exit_code}, information: ${info_string.trim()}`,
                LOGLOC,
            )

            if (info_string === "") {
                Log.error(
                    "Unable to connect to instrument, could not get instrument information",
                    LOGLOC,
                )
                return null
            }

            return <IIDNInfo>JSON.parse(info_string)
        } finally {
            if (timeoutHandle) {
                clearTimeout(timeoutHandle)
            }

            if (this._background_process === backgroundProcess) {
                this._background_process = undefined
            }
        }
    }

    async dumpOutputQueue(): Promise<string | undefined> {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.dumpOutputQueue()",
        }

        let dump_path: string | undefined = undefined

        Log.info("Dumping data from instrument output queue", LOGLOC)

        const dump_dir = mkdtempSync(join(os.tmpdir(), "tsp-toolkit-"))
        dump_path = join(dump_dir, "dump-output")

        Log.trace(`Dumping data to ${dump_path}`, LOGLOC)

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const backgroundProcess = child.spawn(EXECUTABLE, [
            "--log-file",
            join(
                LOG_DIR,
                `${new Date().toISOString().substring(0, 10)}-kic.log`,
            ),
            "dump",
            this.addr,
            "--output",
            dump_path,
        ])

        this._background_process = backgroundProcess

        await new Promise<void>((resolve) => {
            backgroundProcess.on("close", () => {
                Log.trace(
                    `Dump process exited with code: ${backgroundProcess.exitCode}`,
                    LOGLOC,
                )

                if (this._background_process === backgroundProcess) {
                    this._background_process = undefined
                }

                resolve()
            })
        })

        return dump_path
    }

    async connect(
        name?: string,
        progressContext?: {
            progress: vscode.Progress<{ message?: string; increment?: number }>
            token: vscode.CancellationToken
        },
    ): Promise<boolean> {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.connect()",
        }

        const parent = this.parent
        if (
            this._connectInProgress ||
            (parent && Connection._instrumentsInProgress.has(parent))
        ) {
            return false
        }

        if (this._terminal) {
            this.showTerminal()
            return true
        }

        // A typed address has no parent until discovery identifies the device.
        // Keep the lock owned here so it can be acquired later and released below.
        let lockedInstrument: Instrument | undefined
        const acquireInstrumentLock: InstrumentLockAcquirer = (instrument) => {
            if (lockedInstrument === instrument) {
                return true
            }
            if (Connection._instrumentsInProgress.has(instrument)) {
                return false
            }

            if (lockedInstrument) {
                Connection._instrumentsInProgress.delete(lockedInstrument)
            }
            Connection._instrumentsInProgress.add(instrument)
            lockedInstrument = instrument
            return true
        }

        // Set this before starting progress or connection work so duplicate
        // command invocations or alternate interfaces cannot start another
        // attempt for the same instrument.
        this._connectInProgress = true
        if (parent) {
            acquireInstrumentLock(parent)
        }
        try {
            const orig_status = this.status

            if (this._parent) {
                this._parent.savingTspOutput = false
            }

            Log.debug("Creating terminal", LOGLOC)
            if (progressContext) {
                return await this.runConnectFlowWithTimeout(
                    name,
                    progressContext.progress,
                    progressContext.token,
                    orig_status,
                    LOGLOC,
                    acquireInstrumentLock,
                )
            }

            const result = await vscode.window.withProgress(
                {
                    cancellable: true,
                    location: vscode.ProgressLocation.Notification,
                    title: `Connecting to ${this.addr}`,
                },
                async (progress, cancel) =>
                    this.runConnectFlowWithTimeout(
                        name,
                        progress,
                        cancel,
                        orig_status,
                        LOGLOC,
                        acquireInstrumentLock,
                    ),
            )

            return result ?? false
        } finally {
            this._connectInProgress = false
            // Discovery may replace the initial parent with the provider's
            // canonical instrument, so release the exact object we acquired.
            if (lockedInstrument) {
                Connection._instrumentsInProgress.delete(lockedInstrument)
            }
        }
    }

    showTerminal() {
        if (this._terminal) {
            this._terminal.show()
        }
    }

    async reset() {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.reset()",
        }

        if (this._terminal) {
            Log.debug("Terminal exists, sending .reset", LOGLOC)
            this.showTerminal()
            this._terminal.sendText(".reset")
            return
        }

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const backgroundProcess = child.spawn(EXECUTABLE, [
            "--log-file",
            join(
                LOG_DIR,
                `${new Date().toISOString().substring(0, 10)}-kic.log`,
            ),
            "reset",
            this.addr,
        ])

        this._background_process = backgroundProcess

        await new Promise<void>((resolve) => {
            backgroundProcess.on("close", () => {
                Log.trace(
                    `Reset process exited with code: ${backgroundProcess.exitCode}`,
                    LOGLOC,
                )

                if (this._background_process === backgroundProcess) {
                    this._background_process = undefined
                }

                resolve()
            })
        })
    }

    async abort() {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.abort()",
        }

        if (this._terminal) {
            Log.debug("Terminal exists, sending .abort", LOGLOC)
            this.showTerminal()
            this._terminal.sendText(".abort")
            return
        }

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const backgroundProcess = child.spawn(EXECUTABLE, [
            "--log-file",
            join(
                LOG_DIR,
                `${new Date().toISOString().substring(0, 10)}-kic.log`,
            ),
            "abort",
            this.type.toLowerCase(),
            this.addr,
        ])

        this._background_process = backgroundProcess

        await new Promise<void>((resolve) => {
            backgroundProcess.on("close", () => {
                Log.trace(
                    `Abort process exited with code: ${backgroundProcess.exitCode}`,
                    LOGLOC,
                )

                if (this._background_process === backgroundProcess) {
                    this._background_process = undefined
                }

                resolve()
            })
        })
    }

    /**
     * Update the instrument that can be connected to by this Connection.
     *
     * If a connection does not already exist, create one and then send the appropriate
     * `.update` command.
     *
     * **Note:** This could be done using the `kic update` subcommand in the future. This method
     * was chosen to maintain any possible visual loading bars that may eventually be
     * printed to the terminal.
     *
     * @param filepath The path to the update file
     * @param slot (optional) The slot of the mainframe to update
     */
    async update(filepath: string, slot?: number) {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connection.update()",
        }

        if (!this._terminal) {
            await this.connect()
        }

        Log.debug("Terminal exists, sending .update", LOGLOC)

        const fileSize = statSync(filepath).size

        if (fileSize === 0) {
            vscode.window.showErrorMessage("Firmware file is empty (0 bytes)")
            return
        }

        vscode.window.showInformationMessage(
            `Starting update on ${this._parent?.name}@${this._addr}${slot ? `, slot ${slot}` : ""}`,
        )

        this._terminal?.sendText(
            `.update ${slot ? `--slot ${slot}` : ""} "${filepath}"`,
        )
    }

    /**
     * Update the instrument using a background `kic update` process and wait for
     * the update to finish.
     *
     * If the connection is still connecting, this waits for the connection
     * attempt to finish first so the update does not race the new terminal.
     * Any open terminal for this connection is then closed, since the instrument
     * cannot be updated while the terminal session holds the connection.
     *
     * @param filepath The path to the update file
     * @param slot (optional) The slot of the mainframe to update
     * @throws Error if the connection attempt or terminal did not finish in time,
     * or the update failed
     */
    async updateInBackground(filepath: string, slot?: number): Promise<void> {
        if (
            this._updateInProgress ||
            this._parent?.connections.some((c) => c.updateInProgress)
        ) {
            throw new Error(
                "A firmware update is already in progress for this instrument.",
            )
        }
        this._updateInProgress = true
        try {
            await this.runUpdateInBackground(filepath, slot)
        } finally {
            this._updateInProgress = false
        }
    }

    /**
     * Whether a background update started by `updateInBackground` is running.
     */
    get updateInProgress(): boolean {
        return this._updateInProgress
    }

    private async runUpdateInBackground(
        filepath: string,
        slot?: number,
    ): Promise<void> {
        const LOGLOC = {
            file: "connection.ts",
            func: "Connection.updateInBackground()",
        }

        if (this.status === ConnectionStatus.Connecting) {
            Log.debug("Waiting for connection attempt to finish", LOGLOC)

            const finished = await new Promise<boolean>((resolve) => {
                const started = Date.now()
                const checkStatus = setInterval(() => {
                    if (this.status !== ConnectionStatus.Connecting) {
                        clearInterval(checkStatus)
                        resolve(true)
                    } else if (
                        Date.now() - started >
                        CONNECTING_WAIT_TIMEOUT_MS
                    ) {
                        clearInterval(checkStatus)
                        resolve(false)
                    }
                }, 100) // Check every 100ms
            })

            if (!finished) {
                throw new Error(
                    "Timed out waiting for the instrument to finish connecting",
                )
            }

            Log.debug(
                `Connection attempt finished with status ${statusToString(this.status)}`,
                LOGLOC,
            )
        }

        if (this._terminal) {
            Log.debug("Closing terminal before update", LOGLOC)
            this._terminal.sendText(".exit")

            const closed = await new Promise<boolean>((resolve) => {
                const started = Date.now()
                const checkTerminal = setInterval(() => {
                    if (this._terminal === undefined) {
                        clearInterval(checkTerminal)
                        resolve(true)
                    } else if (
                        Date.now() - started >
                        TERMINAL_EXIT_TIMEOUT_MS
                    ) {
                        clearInterval(checkTerminal)
                        resolve(false)
                    }
                }, 100) // Check every 100ms
            })

            if (!closed) {
                throw new Error(
                    "Timed out waiting for the instrument terminal to close",
                )
            }
        }

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        const args = [
            "--log-file",
            join(
                LOG_DIR,
                `${new Date().toISOString().substring(0, 10)}-kic.log`,
            ),
            "--no-color",
            "update",
            this.addr,
            filepath,
        ]

        if (slot !== undefined) {
            args.push("--slot", slot.toString())
        }

        if (this._keyring) {
            args.push("--keyring", this._keyring)
        }

        await this.waitForBackgroundProcessCompletion(LOGLOC)

        // stdin is ignored, but kic reads credentials directly from the console,
        // so a login prompt is detected below and treated as a failure.
        const backgroundProcess = child.spawn(EXECUTABLE, args, {
            stdio: ["ignore", "pipe", "pipe"],
        })

        this._background_process = backgroundProcess

        try {
            const { code, output, loginRequested } = await new Promise<{
                code: number | null
                output: string
                loginRequested: boolean
            }>((resolve, reject) => {
                let output = ""
                let loginRequested = false

                backgroundProcess.stdout?.on("data", (chunk) => {
                    output += chunk
                })

                backgroundProcess.stderr?.on("data", (chunk) => {
                    Log.trace(`Update stderr: ${chunk}`, LOGLOC)
                    output += chunk

                    if (!loginRequested && LOGIN_PROMPT_PATTERN.test(output)) {
                        loginRequested = true
                        Log.warn(
                            "Update requested login credentials, terminating",
                            LOGLOC,
                        )
                        this.terminateBackgroundProcess(backgroundProcess)
                    }
                })

                backgroundProcess.on("error", reject)

                backgroundProcess.on("close", (code) => {
                    resolve({ code, output, loginRequested })
                })
            })

            Log.trace(`Update process exited with code: ${code}`, LOGLOC)

            if (loginRequested) {
                throw new Error(
                    "The instrument requested login credentials. Connect to it once to save its credentials, then try again.",
                )
            }

            if (code !== 0) {
                const lastLine =
                    output
                        .split(/\r?\n/)
                        .map((line) => line.trim())
                        .filter((line) => line.length > 0)
                        .pop() ?? ""

                throw new Error(
                    lastLine || `kic update exited with code ${code}`,
                )
            }
        } finally {
            if (this._background_process === backgroundProcess) {
                this._background_process = undefined
            }
        }
    }

    /**
     * Wait for any in-flight background work (such as a status ping) on this
    /* or any other connection to the same instrument to finish, so the update
    /* has the instrument to itself.
     */
    private async waitForBackgroundProcessCompletion(LOGLOC: {
        file: string
        func: string
    }) {
        const busy = (this._parent?.connections ?? [this])
            .map((c) => c._background_process)
            .filter((p): p is child.ChildProcess => p !== undefined)

        if (busy.length > 0) {
            Log.debug("Background process is busy. Waiting...", LOGLOC)

            await Promise.all(
                busy.map(
                    (p) =>
                        new Promise<void>((resolve) => {
                            if (p.exitCode !== null || p.signalCode !== null) {
                                resolve()
                                return
                            }
                            p.on("close", () => resolve())
                        }),
                ),
            )
        }
    }

    async startTspOutputSaving(output: string) {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connections.startTspOutputSaving()",
        }

        if (!this._terminal) {
            await this.connect()
        }

        Log.debug(
            `Terminal exists, sending .save --tsp --output ${output}`,
            LOGLOC,
        )

        this._terminal?.sendText(`.save --tsp --output "${output}"`)
    }

    stopTspOutputSaving() {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connections.stopTspOutputSaving()",
        }

        if (!this._terminal) {
            return
        }

        Log.debug("Terminal exists, sending .save --end", LOGLOC)
        this._terminal.sendText(".save --end")
    }

    async saveBufferContents(
        buffers: string[],
        fields: string[],
        delimiter: string,
        output: string,
    ) {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connections.saveBufferContents()",
        }

        if (!this._terminal) {
            await this.connect()
        }

        const command = `.save --buffer "${buffers.join('" --buffer "')}" --format "${fields.join(",")}" --delimiter "${delimiter}" --output "${output}"`

        Log.debug(`Terminal exists, sending ${command}`, LOGLOC)

        this._terminal?.sendText(command)
    }

    async saveScriptOutput(script: string, output: string) {
        const LOGLOC = {
            file: "instruments.ts",
            func: "Connections.stopTspOutputSaving()",
        }

        if (!this._terminal) {
            await this.connect()
        }

        Log.debug(
            `Terminal exists, sending .save --script ${script} --output ${output}`,
            LOGLOC,
        )

        this._terminal?.sendText(
            `.save --script "${script}" --output "${output}"`,
        )
    }

    sendScript(filepath: string) {
        if (this._terminal) {
            this.showTerminal()
            this._terminal.sendText(`.script "${filepath}"`)
        }
    }

    async exitConnection() {
        if (this._terminal) {
            this._terminal.sendText(".exit")

            await new Promise<void>((resolve) => {
                const checkTerminal = setInterval(() => {
                    if (this._terminal === undefined) {
                        clearInterval(checkTerminal)
                        resolve()
                    }
                }, 100) // Check every 100ms
            })
        }
    }

    getNodes(filepath: string) {
        if (this._terminal) {
            this.showTerminal()

            this._terminal.sendText(
                `.nodes "${join(filepath, ".vscode/settings.json")}"`,
            )
        }
    }

    /**
     * NOT YET IMPLEMENTED IN KIC
     */
    //abort() {
    //    this._terminal?.sendText("")
    //    this._terminal?.sendText(".abort")
    //}

    /**
     * Update the connection status by checking whether the instrument is
     * still reachable.
     */
    async getUpdatedStatus(): Promise<void> {
        // Polling an instrument while it is being updated competes with the
        // update for the instrument's attention and can cause the update to fail.
        if (this._parent?.connections.some((c) => c.updateInProgress)) {
            return
        }

        if (this._terminal && this._terminal.exitStatus === undefined) {
            this.status = ConnectionStatus.Connected
            return
        }

        const addr_start = this._addr.substring(0, 3)

        // Don't ping USB or GPIB instruments.
        if (addr_start !== "USB" && addr_start !== "GPI") {
            const info = await this.ping(1000)

            if (Date.now() - this.lastFound.getTime() < CULL_THRESHOLD_MS) {
                this.status = ConnectionStatus.Active
                return
            }

            let new_status = ConnectionStatus.Inactive

            if (info?.serial_number === this._parent?.info.serial_number) {
                new_status = ConnectionStatus.Active
            }

            if (this.status !== new_status) {
                this.status = new_status
                this.lastFound = new Date()
                this._onChangedStatus.fire(this.status)
            }
        }
    }
}
