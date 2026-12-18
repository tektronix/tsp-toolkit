# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

<!--
Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

    Added -- for new features.
    Changed -- for changes in existing functionality.
    Deprecated -- for soon-to-be removed features.
    Removed -- for now removed features.
    Fixed -- for any bug fixes.
    Security -- in case of vulnerabilities.
    Highlights -- Feature which needs to highlighted for the release.
-->

## [1.6.1]

### Added
- **tsp-toolkit-trigger-flow** - Notes added to Trigger Model blocks are converted to comments in the generated TSP script.
- **tsp-toolkit-script-gen** - Tab key can be used to jump to the next input in the list edit window.
- **tsp-toolkit-script-gen** - "Save As" option for generated script
- **tsp-toolkit-script-gen** - tsp-link support (all supported slot channels are listed in UI along with module model)
- **tsp-toolkit-script-gen** - Support multiple mainframes via TSP-Link
- **tsp-toolkit-script-gen** - Rewrite script gen UI with dioxus

### Changed
- **tsp-toolkit-script-gen** - Dramatically simplify and shorten generated scripts, making them easier to read and understand
- **tsp-toolkit-script-gen** - Source Limit I/V are now added/removed based on source function value
- **tsp-toolkit-script-gen** - Changing the channel ID now preserves compatible settings and list points while adjusting values to the new device’s supported limits.
- **tsp-toolkit-script-gen** - Sweep points, list checkbox and edit button disabled if any of the sweep channels is invalid
- **tsp-toolkit-script-gen** - The Open Script button now highlights only while its script tab is open.
- **tsp-toolkit-script-gen** - Keep the status banner visible at the top while scrolling the UI.
- **tsp-toolkit-script-gen** - Tab key can be used to submit the value and move to the next input in the list.
- Notify the user that the fetch of example TSP scripts was cancelled when the user cancels
- Increased the default instrument connection timeout from 30 to 100 seconds to allow more time for authentication and connection setup.
- **tsp-toolkit-script-gen** - Status message banner now shows multiple messages and is scrollable when it reaches its maximum height.

### Fixed
- **tsp-toolkit-script-gen** - Waiting on more than two other channels of the same role no longer skips one of them
- **tsp-toolkit-script-gen** - Measurement buffers of MPSU channels are now referenced correctly in generated scripts
- **tsp-toolkit-script-gen** - Updated Script Gen styling to remain compatible with VSCode's theme variables
- **tsp-toolkit-trigger-flow** - Make the names of the pulse blocks match the name on the SVG
- Hide the inline Connect action for a resource while it is connecting and ignore duplicate attempts for the same instrument.
- Close the credential prompts when an instrument connection is cancelled or times out.

## [1.6.0]

### Changed
- **tsp-toolkit-trigger-flow** - Trigger model errors only list the name of blocks that contain errors. Error details can be checked by hovering over blocks that have errors.
- Don't set autorefresh enabled by default
- (**tsp-toolkit-webhelp-to-json**) Convert command parameter data type definitions from text format to JSON

### Removed
- Removed refresh button in favor of new Autorefresh buttons

### Fixed
- Prevent creating TriggerFlow sessions until a valid system configuration is available.
- Improved firmware update reliability for KI2600, KI3700, and TTI instruments by avoiding transfer timeouts caused by blocking socket writes.
- Fixed firmware update completion handling so that expected reboot disconnects display clear reconnect instructions
- **tsp-toolkit-kic-cli** - Detect when instrument has closed the connection gracefully and gracefully close the program
- Prevented stale duplicate-field warnings from closed `.tsp` files and documented the LuaLS limitation in the README's Known Issues section.
- Updated dependency checks to more reliably detect whether required and optional dependencies are installed.
- Don't get info from saved instruments when doing autorefresh in order to prevent issues with USB and GPIB instruments
- Restricted "Import TSP Example Scripts" context menu option to directories/folders only
- **tsp-toolkit-kic-cli** - Improved post-reset reliability for MP5000 instruments
- Suppress the update notification when the extension is downgraded.
- **tsp-toolkit-trigger-flow** - Clamping numeric controls to min/max values shall not generate error.

### Added
- **tsp-toolkit-trigger-flow** - Trigger model block notes are saved in TriggerFlow sessions.
- Python class name normalization
- Users can now hide instruments they don't want to see
- Update firmware on multiple MP5103 instruments at once, selecting either the mainframes or one or more slots on each mainframe (slot selections can differ between mainframes)
- **tsp-toolkit-trigger-flow** - Template model selection modal for multi-channel templates.
- **tsp-toolkit-trigger-flow** - Add pulse action step and set blocks
- **tsp-toolkit-kic-cli** - Report TSP errors before and after the standalone kic executable firmware update
- **tsp-toolkit-kic-cli** - Linux executables now run on distributions with glibc 2.34 or newer, such as RHEL 9
- **tsp-toolkit-language-interop** - Print instrument errors (if any) when calling TSP functions
- **tsp-toolkit-language-interop** - Include documentation strings for functions and globals
- **tsp-toolkit-language-interop** - Add a `run()` method to the Python class template for direct execution of TSP scripts
- **tsp-toolkit-language-interop** Update python class documentation to clarify naming conventions for TSP script classes
- Added configurable 'Embed Tsp Source' as a VS Code setting for python wrapper generation
- Add a way to easily enable and disable autorefresh



## [1.5.2]

### Highlights
- \[Beta\] Python wrapper feature

### Fixed
- **tsp-toolkit-trigger-flow** - Ensure maximum model limit is not exceeded when using two-model templates
- **tsp-toolkit-script-gen** - Fix issue where backend server can become unresponsive and use too much RAM
- **tsp-toolkit-kic-cli** - Fix issue with fetching nodes config from a large system of instruments that produces a configuration longer than 1013 bytes
- **tsp-toolkit-kic-cli** - Fix issue in which visa executables for linux systems were not marked as executable
- Ensure correct instrument information is displayed in the instrument explorer and user settings.json file
- Fixed issues with save/recall session and system configuration changes
- Fix issue on macOS where closing vscode will make webview tools not work
- Allow user to select Script Gen or Trigger Flow session from tools view and show existing webview

### Changed
- Rename 'Upgrade firmware' to 'Update firmware'.
- Update instrument explorer as new discovered instruments come in rather than after discovery completes
- **tsp-toolkit-kic-cli** - Run discovery for lan and visa in parallel
- Improved instrument connection experience by providing immediate progress feedback and cancellation behavior.

### Added
- Generate Python Wrapper from a TSP Script.
- **tsp-toolkit-trigger-flow** - Status banner to show information, warnings and errors that do not belong to a specific model.
- TSP language interop feature.
- Added method to fetch the Keithley examples repository
- Continuously discover instruments by default (disable by setting the `tsp.autorefresh` setting to `false`)
- **tsp-toolkit-language-interop** - Implement tsp language interop feature
- Added configurable 'Connection Timeout' as a VS Code setting for instrument connections.
- Allow username input when authenticating with MP5000 instruments
- Allow users to choose whether to overwrite an existing file or create a new file when generating a Python wrapper from a TSP script.


## [1.5.1]

### Fixed
- Ensure GPIB interfaces are visible in InstrumentExplorer
- **tsp-toolkit-trigger-flow** - Recall TriggerFlow sessions with empty models.
- **tsp-toolkit-trigger-flow** - Correctly print special characters in the generated script.
- **tsp-toolkit-trigger-flow** - Multiple issues have been corrected for delay time and number of delays parameter.
- **tsp-toolkit-trigger-flow** - Improve rendering performance for trigger models with many event-dependent blocks
- **tsp-toolkit-trigger-flow** - Minor fixes to appearance and UI element alignment
- **tsp-toolkit-trigger-flow** - Incorrect mandatory indicator for List field in constant delay block
- **tsp-toolkit-kic-cli** - Fix how IDN information is displayed to the user when starting terminal

### Added
- (**tsp-toolkit-webhelp-to-json**) language feature support for MSMU200-2
- (**tsp-toolkit-webhelp**) latest webhelp manuals for MPSU50-2ST and MSMU60-2
- (**tsp-toolkit-webhelp**) webhelp manuals for MSMU200-2
- Added Reset to Default command in command palette.
- Add GPIB password information to Known Issues section of README
- **tsp-toolkit-trigger-flow** - Keyboard navigation has been added to the Trigger Model modal pane.
- **tsp-toolkit-trigger-flow** - Maximum limit of 10k for number of delay parameter.
- **tsp-toolkit-trigger-flow** - Display maximum models allowed based on system configuration.
- **tsp-toolkit-trigger-flow** - Display trigger model name and slot information for selected block.
- **tsp-toolkit-kic-cli** - TLS instrument communication over raw sockets are now supported by default
- **tsp-toolkit-kic-cli** - Add connection support for new SMUs

### Removed
- **tsp-toolkit-trigger-flow** - Removed Apply and Cancel buttons from delay list popup.


## [1.5.0]

### Highlights
- **TriggerFlow®** - (Stabilized) Visual trigger flow builder for creating complex instrument trigger sequences without manual scripting
- **Data Export** - (Stabilized) Save instrument output and buffer contents directly to files

### Fixed
- **tsp-toolkit-trigger-flow** - Many bug fixes and improvements to functionality and appearance.
- **tsp-toolkit-kic-cli** - Improved reliability of sending firmware updates, particularly affecting Linux
- **tsp-toolkit-kic-cli** - Fixed issue where attempting to save script output to a locked file can cause a crash


## [1.4.2]

### Highlights
- **\[Beta] Trigger Flow** - Visual trigger flow builder for creating complex instrument trigger sequences without manual scripting
- **\[Beta] Data Export** - Save instrument output and buffer contents directly to files

### Added
- \[Beta] Trigger Flow section in script generation view
- Added activation dependency check for Linux and Windows
- Added configuration to control reset and clear error queue on connection
- Added supported model validation check before adding new system configuration
- Enable send script command in command palette
- Added command to delete all scriptgen sessions
- Added TSP Toolkit Quick Start Guide link to Learning Resources section in README.md
- Support TSP files with the `.tspa` extension
- Added information message notification when extension updates to the latest version
- (**tsp-toolkit-webhelp**) Added webhelp manuals for DMM7510
- (**tsp-toolkit-webhelp-to-json**) Added language feature support for DMM7512, DMM6500 and DAQ6510
- (**tsp-toolkit-kic-cli**) Add `--save` and `--run <RUN_ENABLE>` args for `.script` command to allow users to save scripts to non-volatile instrument memory
- (**tsp-toolkit-kic-cli**) Add option to print absolute timestamps when saving a buffer to a CSV file


### Fixed
- Save commands and output to file option icon status is not getting reset when connecting
- Updated list of instruments supported by language features
- (**tsp-toolkit-kic-cli**) Fixed issue in fetching nodes for DMM6500 with no scan card installed
- (**tsp-toolkit-kic-cli**) Logout is not happening for MP5000 when connection is disconnected
- (**tsp-toolkit-webhelp-to-json**) Missing trigger model commands for 2461
- (**tsp-toolkit-kic-cli**) Correctly decide whether to use `eventlog` or `errorqueue` for `_KIC["error_messages"]()` in common script
- (**tsp-toolkit-kic-cli**) Check if each buffer passed in `.save --buffer` has any `nil` references
- (**tsp-toolkit-kic-cli**) If an error occurs when reading a script file (such as non-UTF8 files like JPEGs), print the error and continue
- (**tsp-toolkit-kic-cli**) Correct upgrade message based on flash target (mainframe or instrument)

### Removed
- Removed "dump queue on connect" functionality since it no longer worked


### Changed
- Rename "Script Generation" view to "Tools"
- (**tsp-toolkit-kic-cli**) Removed `kic_` prefix from loaded user scripts

## [1.4.1]

### Added
- \[Beta] Data Export Feature
    - \[Beta] Add ability to save script output to a file
    - \[Beta] Add ability to save buffer contents to a file
    - \[Beta] Add ability to start and stop saving commands and output to a file
- Instrument login support for debugger

### Fixed
- Sometimes the incorrect instrument can appear to be renamed if a saved instrument is renamed
- Stop instruments from shifting in Instrument Explorer view.
- (**tsp-toolkit-kic-cli**) Reduce number of messages send to instrument when closing debugger
- (**tsp-toolkit-kic-cli**) Terminal process panics when USB cable is removed during connection
- (**tsp-toolkit-kic-cli**) Fixed timeout issue with upgrading instruments over USB
- (**tsp-toolkit-kic-cli**) Fixed issue with writing a zero-sized TSP script to an instrument

### Changed
- (**tsp-toolkit-kic-cli**) When discovering VISA instruments, enumerate from VISA multiple times

## [1.4.0]

### Fixed
- (**tsp-toolkit-kic-cli**) Clean closure of kic executable during firmware upgrade
- (**tsp-toolkit-kic-cli**) Error when sending large tsp script to terminal
- (**tsp-toolkit-kic-cli**) Connecting to MP5000 mainframe over different interfaces prompts for password
- (**tsp-toolkit-kic-cli**) CLI is unformatted on usbtmc
- (**tsp-toolkit-kic-cli**) Firmware flashing issue with MP5103 mainframe and slots via USBTMC
- (**tsp-toolkit-kic-cli**) Fix message when sending data larger than 100,000 bytes to instrument
- (**tsp-toolkit-kic-cli**) Fix IO timeout error when performing module upgrade on MP5000 over USBTMC
- (**tsp-toolkit-kic-cli**) Aborting a Toolkit sent script leaves prompts disabled
- (**tsp-toolkit-kic-cli**) Reject requests with a warning when a previous request is still in progress
- (**tsp-toolkit-kic-cli**) Firmware flash doesn't show TSP errors that might occur with a bad FW image
- (**tsp-toolkit-script-gen**) Cursor for plots moving to top
- (**tsp-toolkit-script-gen**) Don't move cursor when user starts making any UI change
- (**tsp-toolkit-script-gen**) Fix 3+ channel configurations in the generated script
- (**tsp-toolkit-script-gen**) Remove range settings for MPSU modules since they don't have any
- (**tsp-toolkit-script-gen**) Improve source limits for MSMU modules
- (**tsp-toolkit-script-gen**) Fix over-range support on MPSU modules
- (**tsp-toolkit-script-gen**) Resolve issue with script not writing in OneDrive folders
- (**tsp-toolkit-script-gen**) Resolve issue with list sweeps points resetting with unrelated changes
- (**tsp-toolkit-script-gen**) Resolve issue with list sweep points editing only on hitting enter key
- (**tsp-toolkit-script-gen**) SMU limit validation

### Added
- Added power-line frequency setting (`tsp.lineFrequency`) to workspace settings to support Script Gen NPLC calculations. Defaults to 60 Hz.
- (**tsp-toolkit-script-gen**) Measure Range has been added to the generated TSP script
- (**tsp-toolkit-script-gen**) Make all the plot x axis timeline same
- (**tsp-toolkit-script-gen**) Power envelope validation check has been implemented for MPSU50-2ST
- (**tsp-toolkit-script-gen**) Step to Sweep Delay implementation in script
- (**tsp-toolkit-script-gen**) Timing requirements for MP5000 module
- (**tsp-toolkit-script-gen**) Added Time Per Step above step plot

### Changed
- (**tsp-toolkit-script-gen**) Change X-axis of preview plots to show engineering units for improved readability


## [1.3.1]

### Added
- (**tsp-toolkit-script-gen**) Step to Sweep Delay adds a delay before starting the sweep curve

### Changed
- (**tsp-toolkit-script-gen**) Allow overrange MPSU50-2ST source voltage values
- (**tsp-toolkit-script-gen**) Allow overrange MSMU60-2 source voltage/current values
- (**tsp-toolkit-script-gen**) Source and Measure Range AUTO by default for bias, step, and sweep

### Fixed
- (**tsp-toolkit-script-gen**) Step and sweep plot y axis ticks incorrect for list mode
- (**tsp-toolkit-script-gen**) Sweep plot x axis ticks cutoff when number of points increase
- (**tsp-toolkit-script-gen**) Disable Start/Stop/Style controls when List checkbox is check and Disable Edit when unchecked
- (**tsp-toolkit-script-gen**) Fix expander chevron position when bias, step and/or sweep is/are empty


## [1.3.0]

### Added
- Show error when upgrading firmware with empty file
- (**tsp-toolkit-kic-cli**) Wait for reset to complete before closing connection
- Script generation feature
- TSP debug functionality
- Show error when trying to connect using VISA on macOS
- (**tsp-toolkit-webhelp**) Including latest webhelp documentation for MP5103, MPSU50-2ST and MSMU60-2

### Fixed
- (**tsp-toolkit-kic-cli**) TSP prompt is still enabled after terminal exits
- (**tsp-toolkit-kic-cli**) Update error message for empty firmware files during upgrade
- (**tsp-toolkit-webhelp-to-json**) scriptVar and listY commands data types corrected

## [1.2.4]

### Changed
- Sanitize log files to remove sensitive information
- Allow user to connect to instruments that are "Offline" (just in case they weren't discovered)
- Offline instrument connection string is now included in the connection list dropdown

### Fixed
- (**tsp-toolkit-kic-cli**) Unable to fetch TSPLink network information from the MP5000
- (**tsp-toolkit-kic-cli**) Update firmware upgrade timeout message
- (**tsp-toolkit-kic-cli**) Getting error after firmware file transferred successfully
- (**tsp-toolkit-kic-cli**) Firmware upgrade for TTI and 2600 models getting stuck over slow connection

### Added
- (**tsp-toolkit-webhelp-to-json**) Language feature support has been added for MP5103, MPSU50-2ST and MSMU60-2
- (**tsp-toolkit-webhelp**) Added MP5103, MPSU50-2ST and MSMU60-2 webhelp documentation
- (**tsp-toolkit-kic-cli**) Add better password support
- (**tsp-toolkit-kic-cli**) Don't interrupt instruments while discovering instruments.
- Add abort menu to abort current job on the connected instrument

## [1.2.3]

### Fixed
- Deprecate old system configurations
- Node and slot table autocompletion problem
- System configurations UI controls alignment issues
- (**tsp-toolkit-kic-lib**) Further progress indicator improvements
- (**tsp-toolkit-kic-cli**) Recognize when socket has been terminated from device-side more quickly and close.

### Added
- Update support for already saved systems

### Changed
- Update branding to be Tektronix instead of Keithley

## [1.2.2]

### Added

- System configurations webview UI implemented
- slot input support for modules
- UI option to fetch localnode and tsplink nodes for active connection
- (**tsp-toolkit-kic-lib**) Progress indicators for very large scripts and firmware files

### Changed

- (**tsp-toolkit-kic-cli**) JSON structure updated to include module info
- (**tsp-toolkit-kic-cli**) Write fetched configuration to setting.json file
- (**tsp-toolkit-kic-lib**) No longer need to call `slot.stop` and `slot.start` since that is done by firmware now

### Fixed

- (**tsp-toolkit-kic-lib**) Issues with firmware updates over USBTMC on some instruments


## [1.2.1]

### Fixed

- Fix changes that broke advanced feature compatibility (closed beta)

### Changed

- Updated branding in README and package.json

## [1.2.0]

### Changed

- Major visual overhaul to the instruments pane

### Fixed

- Don't create a `.vscode` folder with `config.tsp.json` if the workspace folder does not
  contain a `.tsp` file.

### Added

- Optionally use `firmware.valid` attribute for applicable instruments to only run
  upgrade on valid firmware

## [1.1.1]

### Added
- support dynamically creating enums for configured nodes
- handling dynamically creating enums for trigger.model.setblock() command parameter

### Changed

- Change location of TSP Resources sections in Walkthrough and README

### Fixed
- making sure that node[N].execute(), node[N].getglobal() and node[N].setglobal() only
  visible in TSP-Link systems
- **tsp-toolkit-kic-cli:** be sure not to call TSP commands when getting instrument
  information since the instrument (TTI) could be in a non-TSP language mode.
- **tsp-toolkit-kic-cli:** change the language of an instrument when getting instrument
  information

## [1.1.0]

### Added

- Added `tsp.dumpQueueOnConnect` setting to dump the instrument output queue before
  clearing it so it can be printed when opening the terminal
- Added progress indication to connection notification

### Changed

- Discover will use LXI identification page to get instrument information instead of `*IDN?`

### Fixed

- Fixed Readme links and worked around markdown parser error
- Close and reset instrument connections when extension is deactivated


## [1.0.0]

### Added

- Add reset menu to reset instrument from the instruments list

### Fixed
- Fix issue with error propagation of send script to terminal command
- Fix issue where connecting to an instrument can fail with a mysterious error message
- Connection name needs to be same in Instruments pane, terminal and quick pick for a given instrument connection


## [0.18.2]

### Added

- Added walkthrough document
- Added macOS support (LAN only)
- Added file logging for extension code

### Changed

- Change TSP view container icon to improve visibility
- Change TSP terminal icon to improve visibility

### Fixed

- **tsp-toolkit-kic-cli**: Only call `readSTB` after a command or script is written to
  the instrument
- When entering only visa instrument address, connection is saved with correct model and serial number (TSP-839)

### Removed

- Removed VSCode Output pane logging

## [0.18.1]

### Added

- Support for lua 5.0 library

### Changed

- Updated sub commands help text

### Fixed

- Showing correct model and serial number information instead of undefined (TSP-809)

## [0.18.0]

### Fixed

- Many notification at TSP Toolkit Activation
- Make *.tsp=lua file association a User-level setting instead of a workspace setting


### Added

- Added VISA support for connecting to an instrument
- Added platform-specific extension versions for Windows x86\_64 and Linux x86\_64 systems
- Added a + button to the Instruments pane title bar
- Added icon to tsp-toolkit connection terminal
- Added run button to runs the current script
- **tsp-toolkit-webhelp-to-json:** Added language feature support for 2651A, 2657A and 2601B-PULSE models
- **tsp-toolkit-webhelp:** Added webhelp documents for 2651A, 2657A and 2601B-PULSE models

### Changed

- Automatically assume a new connection is desired if the input to the "TSP: Connect" input box
  has no results and is a valid connection string.


### Removed

- Raw USBTMC support has been removed in favor of VISA

## [0.17.0]

### Fixed

- Successful connection to tspop adds the instrument details to Instruments pane (TSP-773)
- **tsp-toolkit-kic-cli:** Fixed an indexing issue for upgrading module firmware (TSP-761) *Open Source Contribution: c3charvat, amcooper181*

### Added

- Reset instrument if closed unexpectedly using the trashcan on the terminal (TSP-730)
- Add logging for terminal and discover
- Default friendly name if user doesn't provide one (TSP-757)

## [0.16.4]

### Changed

- "TSP: Open Terminal" command has been renamed to "TSP: Connect"
- "Open Terminal" should just open the terminal, not just in the command palette (TSP-464)

### Fixed

- Send script to all terminals is failing(TSP-598)
- **tsp-toolkit-kic-cli:** Renamed update to upgrade for firmware upgrade in CLI arguments (TSP-741)

## [0.16.1]

### Fixed

- If instrument connection address changes, it is updated in "Instruments" pane (TSP-634)
- Instrument tree is updated only when new instrument is discovered/saved/removed (TSP-634)
- Renamed update to upgrade for firmware upgrade (TSP-463)
- **tsp-toolkit-kic-cli:** renamed update to upgrade (TSP-463)
- **tsp-toolkit-kic-cli:** changed lxi and usb device info struct's instrument address field to same name (TSP-634)
- **tsp-toolkit-kic-cli:** Fix Support for FW flash on the 3706B and 70xB (_Open Source Contribution: c3charvat_)
- **tsp-toolkit-webhelp:** display.input.option() command signature has been corrected for all tti models


## [0.15.3]

### Fixed

- Corrected extension description
- Remove `:` from port number
- Adding tsplink nodes in config.tsp.json file does not load definitions for added node lua table
- Changed literal `\` to `path.join()` when populating config.tsp.json
- Remove debugger-related items from `package.json`
- **tsp-toolkit-kic-cli:** Fix issue where unrecognized model number causes kic-cli to never exit (TSP-645)
- **tsp-toolkit-kic-cli:** Fix issue in which the prompt would be displayed immediately after loading a script


## [0.15.2]

### Fixed

- Removed debugger related code from package.json (TSP-436)

## [0.15.1]

### Changed

- **tsp-toolkit-kic-lib:** Clean up instrument connections when an AsyncStream
  stream is dropped

### Fixed

- Only single entry per instrument in settings.json file, irrespective of number of times it is saved (TSP-616)
- **tsp-toolkit-kic-cli:** Remove errors when fetching nodes with `.nodes` command

### Security

- **tsp-toolkit-kic-cli:** Bump `h2` crate version

## [0.15.0]

### Fixed

- Saved instruments persist in the Instruments pane after restarting the extension (TSP-510)
- **tsp-tookit-kic-cli:** Change language to `TSP` after connection to TTI instrument (TSP-561)
- **tsp-toolkit-kic-cli:** Fix script name issues if the name contains special characters (TSP-505)
- **tsp-toolkit-kic-lib:** Use `*TST?` to check login state instead of
  `print("unlocked")` just in case we are in a SCPI command set mode.

## [0.14.1]

### Changed

- **kic-cli:** Prepend `kic_` to scripts loaded by kic cli to prevent name-collisions (TSP-505)

### Fixed

- **kic-cli:** Update Dependencies (TSP-576)
- **keithley-instrument-libraries:** Fix command-set issues for legacy instruments (TSP-569)

## [0.13.2]

### Changed

- Change references to `KIC` to be `TSP` instead, add additional Marketplace metadata (TSP-457)
- Prepare README.md for Marketplace (TSP-509)

### Added

- Added discovery progress message (TSP-504)

### Fixed

- Model number in TSP config is no longer case sensitive (TSP-514)


## [0.13.0]

### Added

- Added TSP Toolkit Logo (TSP-498)

## [0.12.2]

### Fixed

- Fix remove saved instrument issue (TSP-483)

## [0.12.1]

### Changed

- Restore password hide feature back after ki-comms refactor (TSP-363)
- Implement Password prompt (TSP-480)

### Fixed

- Extension wants a password when there isn't one (TSP-416)

## [0.12.0]

### Added

- Add message when starting FW upgrade (TSP-455)
- Feature to retrieve TSP-Link network details

<!-- Version Comparison Links -->
[Unreleased]: https://github.com/tektronix/tsp-toolkit/compare/v1.6.1...HEAD
[1.6.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.6.1
[1.6.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.6.0
[1.5.2]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.5.2
[1.5.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.5.1
[1.5.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.5.0
[1.4.2]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.4.2
[1.4.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.4.1
[1.4.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.4.0
[1.3.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.3.1
[1.3.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.3.0
[1.2.4]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.2.4
[1.2.3]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.2.3
[1.2.2]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.2.2
[1.2.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.2.1
[1.2.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.2.0
[1.1.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.1.1
[1.1.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.1.0
[1.0.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v1.0.0
[0.18.2]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.18.2
[0.18.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.18.1
[0.18.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.18.0
[0.17.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.17.0
[0.16.4]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.16.4
[0.16.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.16.1
[0.15.3]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.15.3
[0.15.2]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.15.2
[0.15.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.15.1
[0.15.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.15.0
[0.14.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.14.1
[0.13.2]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.13.2
[0.13.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.13.0
[0.12.2]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.12.2
[0.12.1]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.12.1
[0.12.0]: https://github.com/tektronix/tsp-toolkit/releases/tag/v0.12.0
