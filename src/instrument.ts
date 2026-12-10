import * as vscode from "vscode"
import { idn_to_string, IIDNInfo, InstrInfo, IoType } from "./resourceManager"
import {
    Connection,
    ConnectionStatus,
    connectionStatusIcon,
    contextValueStatus,
} from "./connection"

export const instr_map = new Map<string, string>()
instr_map.set("2601", "non_nimitz")
instr_map.set("2602", "non_nimitz")
instr_map.set("2611", "non_nimitz")
instr_map.set("2612", "non_nimitz")
instr_map.set("2635", "non_nimitz")
instr_map.set("2636", "non_nimitz")
instr_map.set("2601A", "non_nimitz")
instr_map.set("2602A", "non_nimitz")
instr_map.set("2611A", "non_nimitz")
instr_map.set("2612A", "non_nimitz")
instr_map.set("2635A", "non_nimitz")
instr_map.set("2636A", "non_nimitz")
instr_map.set("2651A", "non_nimitz")
instr_map.set("2657A", "non_nimitz")
instr_map.set("2601B", "non_nimitz")
instr_map.set("2601B-PULSE", "non_nimitz")
instr_map.set("2602B", "non_nimitz")
instr_map.set("2606B", "non_nimitz")
instr_map.set("2611B", "non_nimitz")
instr_map.set("2612B", "non_nimitz")
instr_map.set("2635B", "non_nimitz")
instr_map.set("2636B", "non_nimitz")
instr_map.set("2604B", "non_nimitz")
instr_map.set("2614B", "non_nimitz")
instr_map.set("2614B", "non_nimitz")
instr_map.set("2634B", "non_nimitz")
instr_map.set("2601B-L", "non_nimitz")
instr_map.set("2602B-L", "non_nimitz")
instr_map.set("2611B-L", "non_nimitz")
instr_map.set("2612B-L", "non_nimitz")
instr_map.set("2635B-L", "non_nimitz")
instr_map.set("2636B-L", "non_nimitz")
instr_map.set("2604B-L", "non_nimitz")
instr_map.set("2614B-L", "non_nimitz")
instr_map.set("2634B-L", "non_nimitz")
instr_map.set("3706-SNFP", "non_nimitz")
instr_map.set("3706-S", "non_nimitz")
instr_map.set("3706-NFP", "non_nimitz")
instr_map.set("3706A", "non_nimitz")
instr_map.set("3706A-SNFP", "non_nimitz")
instr_map.set("3706A-S", "non_nimitz")
instr_map.set("3706A-NFP", "non_nimitz")
instr_map.set("707B", "non_nimitz")
instr_map.set("708B", "non_nimitz")
instr_map.set("5880-SRU", "non_nimitz")
instr_map.set("5881-SRU", "non_nimitz")
instr_map.set("2450", "nimitz")
instr_map.set("2470", "nimitz")
instr_map.set("DMM7510", "nimitz")
instr_map.set("2460", "nimitz")
instr_map.set("2461", "nimitz")
instr_map.set("2461-SYS", "nimitz")
instr_map.set("DMM7512", "nimitz")
instr_map.set("DMM6500", "nimitz")
instr_map.set("DAQ6510", "nimitz")
instr_map.set("VERSATEST-300", "versatest")
instr_map.set("VERSATEST-600", "versatest")
instr_map.set("MP5103", "versatest")
instr_map.set("TSP", "versatest")
instr_map.set("TSPop", "versatest")

/**
 * A class used to indicate the start of the Inactive Instruments section of the instrument
 * list. This class stores no data and is simply a sentinel.
 */
export class InactiveInstrumentList extends vscode.TreeItem {
    constructor() {
        super("Offline Instruments", vscode.TreeItemCollapsibleState.Collapsed)
    }
}

/**
 * A class used to indicate the start of the Hidden Instruments section of the instrument
 * list. This class stores no data and is simply a sentinel.
 */
export class HiddenInstruments extends vscode.TreeItem {
    constructor() {
        super("Hidden Instruments", vscode.TreeItemCollapsibleState.Collapsed)
    }
}

/**
 * Information describing an instrument that is either saved or discovered.
 */
export class Instrument extends vscode.TreeItem implements vscode.Disposable {
    private _name: string = ""
    private _connections: Connection[] = []
    private _info: IIDNInfo = {
        vendor: "",
        model: "",
        serial_number: "",
        firmware_rev: "",
    }
    private _status = ConnectionStatus.Inactive
    private _category: string = ""

    private _onChanged = new vscode.EventEmitter<void>()

    readonly onChanged: vscode.Event<void> = this._onChanged.event
    private _saved: boolean = false
    private _hidden: boolean = false
    private _savingOutput: boolean = false

    static from(info: InstrInfo) {
        const n = new Instrument(
            {
                firmware_rev: info.firmware_revision,
                model: info.model,
                serial_number: info.serial_number,
                vendor: info.manufacturer,
            },
            info.friendly_name && info.friendly_name.length > 0
                ? info.friendly_name
                : undefined,
        )
        n._category =
            info.instr_categ ?? instr_map.get(info.model) ?? "versatest"
        n.addConnection(Connection.from(info))

        return n
    }

    constructor(info: IIDNInfo, name?: string) {
        if (!name) {
            name = `${info.model}#${info.serial_number}`
        }
        super(name, vscode.TreeItemCollapsibleState.Expanded)
        this.description = idn_to_string(info)
        this._info = info
        this._name = name
        this.tooltip = new vscode.MarkdownString(
            [
                `* Manufacturer: ${info.vendor}`,
                `* Model: ${info.model}`,
                `* Serial Number: ${info.serial_number}`,
                `* Firmware Rev: ${info.firmware_rev}`,
            ].join("\n"),
        )
        this.contextValue = "Instr"
        this._category = instr_map.get(this._info.model) ?? ""
        if (this._category === "versatest") {
            this.contextValue += "Versatest"
        } else {
            this.contextValue += "Reg"
        }
        this.contextValue += "Inactive"
        this.saved = false
    }
    dispose() {
        for (const c of this._connections) {
            c.dispose()
        }
    }

    get name(): string {
        return this._name
    }

    set name(name: string) {
        this._name = name
        this.label = this._name
        this._onChanged.fire()
    }

    get info(): IIDNInfo {
        return this._info
    }

    updateInfo(info: IIDNInfo) {
        this._info = info
        this.description = idn_to_string(info)
        this.tooltip = new vscode.MarkdownString(
            [
                `* Manufacturer: ${info.vendor}`,
                `* Model: ${info.model}`,
                `* Serial Number: ${info.serial_number}`,
                `* Firmware Rev: ${info.firmware_rev}`,
            ].join("\n"),
        )
        this._onChanged.fire()
    }

    get category(): string {
        return this._category
    }

    get connections(): Connection[] {
        return this._connections
    }

    get savingTspOutput(): boolean {
        return this._savingOutput
    }

    set savingTspOutput(enable: boolean) {
        if (this.contextValue?.match(/Saving/)) {
            if (!enable) {
                this.contextValue = this.contextValue?.replace(/Saving/, "")
                this._onChanged.fire()
                console.log(
                    `contextValue contains 'Saving', removing: ${this.contextValue}`,
                )
            }
        } else {
            if (enable) {
                this.contextValue += "Saving"
                this._onChanged.fire()
                console.log(
                    `contextValue doesn't contain 'Saving', adding: ${this.contextValue}`,
                )
            }
        }
    }

    sendScript(filepath: string) {
        const connection = this._connections.find(
            (c) => c.status === ConnectionStatus.Connected,
        )
        if (!connection) {
            return
        }
        connection.sendScript(filepath)
    }
    async startSaveTspOutput() {
        this.savingTspOutput = true
        let connection = this._connections.find(
            (c) => c.status === ConnectionStatus.Connected,
        )
        if (!connection) {
            const label: string | undefined = await vscode.window.showQuickPick(
                this._connections.map((c) => c.label?.toString() ?? ""),
                {
                    canPickMany: false,
                    title: "Which connection?",
                    ignoreFocusOut: true,
                },
            )

            if (!label) {
                return
            }

            connection = this._connections.find(
                (x) => (x.label?.toString() ?? "") === label,
            )

            if (!connection) {
                vscode.window.showErrorMessage(
                    "Unable to find selected connection",
                )
                return
            }
        }
        const output = await vscode.window.showSaveDialog({
            title: "Save commands and output to file",
        })
        if (!output) {
            this.savingTspOutput = false
            return
        }

        await connection.startTspOutputSaving(output.fsPath)
    }

    stopSaveTspOutput() {
        this.savingTspOutput = false
        const connection = this._connections.find(
            (c) => c.status === ConnectionStatus.Connected,
        )
        if (!connection) {
            return
        }
        connection.stopTspOutputSaving()
    }

    async saveBufferContents() {
        let connection = this._connections.find(
            (c) => c.status === ConnectionStatus.Connected,
        )
        if (!connection) {
            const label: string | undefined = await vscode.window.showQuickPick(
                this._connections.map((c) => c.label?.toString() ?? ""),
                {
                    canPickMany: false,
                    title: "Which connection?",
                    ignoreFocusOut: true,
                },
            )

            if (!label) {
                return
            }

            connection = this._connections.find(
                (x) => (x.label?.toString() ?? "") === label,
            )

            if (!connection) {
                vscode.window.showErrorMessage(
                    "Unable to find selected connection",
                )
                return
            }
        }
        const buffers = (
            await vscode.window.showInputBox({
                title: "Buffer Variable Names",
                prompt: "Enter the buffer variable names separated by a comma (',')",
                placeHolder: "buf1,buf2,buf2,...",
                ignoreFocusOut: true,
            })
        )
            ?.split(",")
            .map((s) => s.trim())
        if (!buffers) {
            return
        }
        const delimiter =
            (await vscode.window.showInputBox({
                title: "Delimiter",
                prompt: "Enter the string you want to separate each data field (default: `,`)",
                placeHolder: ",",
                ignoreFocusOut: true,
            })) ?? ","
        const fields = await vscode.window.showQuickPick(
            [
                "absolute_timestamps",
                "relative_timestamps",
                "readings",
                "measurefunctions",
                "measureranges",
                "sourcefunctions",
                "sourceoutputstates",
                "sourceranges",
                "sourcevalues",
                "statuses",
            ],
            {
                canPickMany: true,
                title: "Fields to print",
                ignoreFocusOut: true,
            },
        )
        if (!fields || fields.length === 0) {
            return
        }
        const output = await vscode.window.showSaveDialog({
            title: "Save buffers to a file",
            filters: {
                "Text Files": ["txt"],
                "CSV Files": ["csv"],
            },
        })
        if (!output || !buffers || !delimiter || !fields) {
            return
        }
        await connection.saveBufferContents(
            buffers,
            fields,
            delimiter,
            output.fsPath,
        )
    }

    async update(): Promise<void> {
        let connection = this._connections.find(
            (c) => c.status === ConnectionStatus.Connected,
        )
        if (!connection) {
            const label: string | undefined = await vscode.window.showQuickPick(
                this._connections.map((c) => c.label?.toString() ?? ""),
                { canPickMany: false, title: "Which connection?" },
            )

            if (!label) {
                return
            }

            connection = this._connections.find(
                (x) => (x.label?.toString() ?? "") === label,
            )

            if (!connection) {
                vscode.window.showErrorMessage(
                    "Unable to find selected connection",
                )
                return
            }
        }

        let slot: number | undefined = undefined
        if (this._category === "versatest") {
            let num_slots = 0
            switch (this._info.model) {
                case "MP5103":
                    num_slots = 3
                    break
                case "TSPop":
                    num_slots = 3
                    break
            }
            const slot_str = await vscode.window.showQuickPick(
                [
                    "Mainframe",
                    ...[...Array(num_slots + 1).keys()]
                        .slice(1)
                        .map((n) => `Slot ${n}`),
                ],
                { canPickMany: false, title: "What do you want to update?" },
            )
            if (!slot_str) {
                return
            }

            if (slot_str === "Mainframe") {
                slot = undefined
            } else {
                slot = parseInt(slot_str.substring("Slot ".length))
            }
        }

        const file = await vscode.window.showOpenDialog({
            title: "Select Firmware File",
            filters: {
                "Firmware Files": ["x", "upg"],
            },
            openLabel: "Update",
        })
        if (!file) {
            return
        }

        await connection.update(file[0].fsPath, slot)
    }

    /**
     * Gets the ConnectionStatus of the instrument by calling `this.updateStatus`.
     * @see updateStatus()
     */
    get status(): ConnectionStatus {
        return this.updateStatus()
    }

    get hidden(): boolean {
        return this._hidden
    }

    set hidden(enabled: boolean) {
        this._hidden = enabled
        this.updateStatus()
    }

    /**
     * @param connection A new connection interface to add to this instrument
     */
    addConnection(connection: Connection): boolean {
        // Find if a connection of the same type already exists (regardless of address)
        const sameTypeIdx = this._connections.findIndex(
            (v) =>
                // For VISA type addrs, check to see if the connections are of the same type cheaply
                v.addr.substring(0, 3) == connection.addr.substring(0, 3) ||
                (v.type === IoType.Lan && v.type === connection.type),
        )
        if (sameTypeIdx > -1) {
            // If the address is the same, just update status if needed
            if (this._connections[sameTypeIdx].addr === connection.addr) {
                const tracked = this._connections[sameTypeIdx]
                const hasLiveTerminal = (c: Connection) =>
                    c.terminal !== undefined &&
                    c.terminal.exitStatus === undefined

                // Adopt a connection that owns a live terminal so the tree
                // reflects its Connected status instead of a stale copy.
                if (
                    connection !== tracked &&
                    hasLiveTerminal(connection) &&
                    !hasLiveTerminal(tracked)
                ) {
                    connection.lastFound = new Date()
                    connection.onChangedStatus(() => {
                        this.updateStatus()
                    }, this)
                    connection.parent = this
                    this._connections[sameTypeIdx] = connection
                    tracked.dispose()
                    this.updateStatus()
                    this._onChanged.fire()
                    return true
                }

                tracked.lastFound = new Date()
                if (hasLiveTerminal(tracked)) {
                    return false
                }
                if (
                    connection.status !== undefined &&
                    tracked.status !== connection.status
                ) {
                    tracked.status = connection.status
                }

                // Keep forwarding status as `connection` changes later (e.g.
                // Connecting -> Connected -> Active); otherwise the tracked
                // connection's icon freezes at whatever status it had here.
                connection.onChangedStatus(() => {
                    if (
                        connection.status !== undefined &&
                        !hasLiveTerminal(tracked) &&
                        tracked.status !== connection.status
                    ) {
                        tracked.status = connection.status
                    }
                }, this)

                return false
            } else {
                // Address changed: remove the old connection
                this._connections[sameTypeIdx].dispose()
                this._connections.splice(sameTypeIdx, 1)
            }
        }
        connection.onChangedStatus(() => {
            this.updateStatus()
        }, this)

        connection.parent = this
        this._connections.push(connection)

        this._onChanged.fire()

        return true
    }

    hasConnection(connection: Connection) {
        const i = this._connections.findIndex(
            (v) => v.addr === connection.addr && v.type === connection.type,
        )
        return i > -1
    }

    /**
     * Check all connections to see if they are responsive. Can be run concurrently with
     * other instrument checks.
     */
    async getUpdatedStatus(): Promise<void> {
        for (const c of this._connections) {
            if (this._hidden) {
                return
            }
            await c.getUpdatedStatus()
        }
    }

    /**
     * Update the status of this Instrument by going through each connection interface
     * and then determining the overall status of this instrument:
     *
     * @returns ConnectionStatus.Connected if any connections are Connected.
     * @returns ConnectionStatus.Active if no connections are Connected but at least 1 is Active.
     * @returns ConnectionStatus.Inactive otherwise.
     */
    updateStatus(): ConnectionStatus {
        const status_before = this._status
        this._status = ConnectionStatus.Inactive

        // Sort the connections by address
        this._connections.sort((a, b) => a.addr.localeCompare(b.addr))
        // Sort the connections by status
        // (we want to show higher values first, so invert the result)
        this._connections.sort((a, b) => {
            const a_status = a.status ?? ConnectionStatus.Inactive
            const b_status = b.status ?? ConnectionStatus.Inactive
            return -(a_status - b_status)
        })

        for (const c of this._connections) {
            if (c.status === ConnectionStatus.Connected) {
                this._status = ConnectionStatus.Connected
                break
            } else if (c.status === ConnectionStatus.Connecting) {
                this._status = ConnectionStatus.Connecting
                break
            } else if (c.status === ConnectionStatus.Active) {
                this._status = ConnectionStatus.Active
            }
        }

        if (this._hidden) {
            this._status = ConnectionStatus.Hidden
        }

        this.iconPath = connectionStatusIcon(this._status)

        if (this._status !== status_before) {
            this.contextValue = contextValueStatus(
                this.contextValue ?? "Instr",
                this._status,
            )
            this._onChanged.fire()
        }

        if (this._status === ConnectionStatus.Connected) {
            this._connections
                .filter((c) => c.status !== ConnectionStatus.Connected)
                .forEach((c) => c.enable(false))
        } else if (this._status === ConnectionStatus.Connecting) {
            // Disable all interfaces while one connection to this instrument is starting.
            this._connections.forEach((c) => c.enable(false))
        } else {
            for (const c of this._connections) {
                c.enable(!this._hidden)
            }
        }

        return this._status
    }

    get saved(): boolean {
        return this._saved
    }

    set saved(enabled: boolean) {
        this._saved = enabled
        const str = enabled ? "Saved" : "Discovered"
        if (this.contextValue?.match(/Saved|Discovered/)) {
            this.contextValue = this.contextValue?.replace(
                /Saved|Discovered/,
                str,
            )
        } else {
            this.contextValue += str
        }
    }

    rename() {}
}

export class InfoList extends vscode.TreeItem {
    private _info?: IIDNInfo | undefined
    constructor(info: IIDNInfo) {
        super(
            "Instrument Information",
            vscode.TreeItemCollapsibleState.Collapsed,
        )
        this._info = info
    }

    get info(): IIDNInfo | undefined {
        return this._info
    }
}

export class StringData extends vscode.TreeItem {
    constructor(text: string) {
        super(text, vscode.TreeItemCollapsibleState.None)
    }
}
