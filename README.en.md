# QxAI Screen Control

[中文](README.md) · **English**

> Turn repetitive screen work into a reusable AI operation flow.

QxAI Screen Control is a desktop automation tool for Windows. It does more than answer questions in a chat box: it can **capture the screen, find windows, move the mouse, click, type, and press keys** — and it can add **AI decisions** to a flow so the same steps adapt to different interface states.

Break an operation into nodes, connect them into a flow, then run it with one click.

[Download latest](https://github.com/Qxii2027/Qxai-Screen-Control/releases/latest) · [Release page](https://qxai-screen-control.pages.dev/) · [Report an issue](https://github.com/Qxii2027/Qxai-Screen-Control/issues)

---

## Why this exists

Most "automation" ends up as a script: element locators, waits, exception branches, UI redesigns... Maintaining it costs more than doing the work by hand.

QxAI Screen Control takes a different approach:

- **The screen is the source of truth**: no dependence on web DOM or control trees. Whatever you can see, you can operate — including legacy software, game launchers, and windows inside remote desktops.
- **Let AI handle uncertainty**: when a button moves, a dialog changes, or a list reorders, hand it to an AI decision node instead of writing a pile of `if`s.
- **Visual flows**: nodes and connections are the documentation. Changing one step doesn't mean rereading the whole script.
- **Human approval**: operations that actually move the mouse or keyboard ask for confirmation by default.

## Two kinds of operation flows

### Simple flow

Best for repetitive input at fixed positions: hold `Alt` and click on screen to place **Click** or **AI fill** nodes, then run them in order.

- Click any coordinate
- Let AI fill an input field based on what is currently on screen
- Configure a wait, whether to attach a screenshot, and whether to press Enter for each step

Typical uses: bulk data entry, fixed forms, the same menu every day.

### Background isolated execution (switch to another desktop)

In **Start execution**, enable **Background isolated execution (I'll switch to another desktop)** and both flow types will:

- move you to a Windows virtual desktop named `QxAI Workspace` while the flow keeps running on the original desktop;
- deliver clicks / double-clicks / wheel events to the target window on the original desktop as window messages, send text to that window's focused control, and compose screenshots with `PrintWindow` — without moving the cursor or stealing foreground focus;
- so your flow never pauses while you work on the new desktop, and your mouse, caret, and foreground focus are untouched; it only pauses when you deliberately switch back to the original desktop;
- show a small draggable, always-on-top bar in the bottom-right corner with progress, so you can **stop** or switch between desktops at any time;
- return you to the original desktop when the flow ends, leaving the work desktop available for next time.

> Background mode drives the windows that existed on the original desktop when the run started. UWP/WinUI3 composited interfaces, drags that depend on the real cursor position, cross-window drags, and key combinations other than `Ctrl+A/C/V/X/Z` and `Alt+F4` cannot be delivered in the background and will produce a clear message; disable isolation when you need them. Background isolation requires Windows 11.

### Universal flow

A ComfyUI-style node canvas that combines keyboard/mouse actions, AI reading and decisions, loops, and parallel branches.

| Node | Purpose |
| --- | --- |
| Key press | Send a shortcut or a single key (Enter, Ctrl+S, ...) |
| Text input | Type fixed text |
| Mouse | Left / right click, drag |
| AI fill | Read the screen, generate content, and type it |
| AI tool | Let AI call a specified MCP / built-in tool |
| AI decision | Choose a branch from screen content and drive the flow |
| Window AI | Look only at a specified window, then act |
| Region AI | Look only at a rectangular region of the screen |
| Change watch | Compare before/after frames and wait for the UI to actually change |
| Parallel | Advance multiple branches at once, with a conflict policy |

```mermaid
flowchart LR
  A[Window AI<br/>read UI] --> B{Logged in?}
  B -- Yes --> C[Region AI<br/>read pending count]
  B -- No --> D[Type username and password]
  D --> E[Press Enter]
  E --> B
  C --> F{Count > 0?}
  F -- Yes --> G[Mouse click first row]
  G --> H[AI fill review comment]
  H --> I[Press Ctrl+S]
  I --> J[Change watch]
  J --> F
  F -- No --> K[Done]
```

Flows are stored locally and can be edited and run again at any time. While running, the current step is shown on screen and you can stop at any moment.

## What else it can do

- **See the screen**: capture the full screen or a specific window, and pass the image directly to a vision-capable model.
- **Find windows across virtual desktops**: locate a window by title and bring it forward, switching virtual desktops when necessary.
- **Precise input control**: click, double-click, drag, wheel, shortcuts, and text input. Coordinates use relative 0–1 values, so flows survive resolution changes.
- **MCP tools**: Desktop Commander and web search are included; add your own MCP servers for AI nodes to call.
- **File sandbox**: copy files that need repeated edits into a sandbox first, leaving the originals untouched.
- **OpenAI-compatible API**: any service compatible with Chat Completions can serve as the model backend, and opencode is also supported.
- **Local first**: configuration, conversations, and flows stay on your machine; API keys are stored with system encryption.

## Security boundaries

Screen automation is, by nature, operating your computer, so QxAI Screen Control makes the boundaries explicit:

- **Read-only operations** such as screenshotting and reading window information run automatically.
- **Operations that change computer state** — clicking, typing, key presses, dragging — ask for authorization for each step by default; you can choose "always allow" for the current session.
- A running flow can be stopped at any time; every authorization is decided by you on the spot.
- **Background isolated execution** uses the bundled VirtualDesktop.exe (MIT; source in `resources/virtual-desktop/`) to call Windows' undocumented virtual desktop COM interfaces. It installs no drivers and needs no administrator rights; the interfaces may break after a major Windows update.
- Screenshots and flows are not uploaded to any third-party service unless the model endpoint you configured requires image input.

## Quick start

1. Download `Qxai-Screen-Control-1.2.0-setup.exe` (installer) or `Qxai-Screen-Control-1.2.0-portable.exe` (portable) from [Releases](https://github.com/Qxii2027/Qxai-Screen-Control/releases/latest) or the [release page](https://qxai-screen-control.pages.dev/).
2. Press `Alt + Q` to summon the window.
3. In Settings, enter the Base URL, API key, and model name of any OpenAI-compatible service (vision input required).
4. Open **Operation Flow**, choose **Simple flow** or **Universal flow**, and start building.

System requirements: Windows 10 / 11, x64; background isolation requires Windows 11.

## Run from source

```powershell
npm install
npm run dev
```

Build installers:

```powershell
npm run dist
```

Artifacts are written to `dist/`.

Common commands:

```powershell
npm run typecheck   # TypeScript checks
npm test            # unit tests
npm run build       # build only
```

## Tech stack

Electron · React · TypeScript · electron-vite · OpenAI-compatible Chat Completions · MCP

## Roadmap

- [ ] Flow template marketplace with import / export
- [ ] Scheduled and conditional triggers
- [ ] Run recording and step-by-step replay
- [ ] More screen understanding (OCR, element detection)

## Community

This project is shared and discussed in the [LINUX DO](https://linux.do) community.

## License

[MIT](LICENSE)

## Acknowledgements

See [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md). Interface illustrations are generated locally with SDXL.
