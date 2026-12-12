import { app, ipcMain, safeStorage, screen, shell, nativeImage } from 'electron'
import { join } from 'node:path'
import type { CaptureSelectedPayload } from '@shared/types'
import { AgentManager } from './agentBackend/manager'
import { AppContext } from './appContext'
import { CaptureOverlay } from './captureOverlay'
import { BuiltinToolRegistry } from './agent/builtinTools'
import { InputController } from './agent/inputControl'
import { DesktopContextService } from './desktopContext'
import { registerGlobalHotkeys, unregisterGlobalHotkeys } from './hotkey'
import { registerIpc } from './ipc'
import { McpManager } from './mcp/manager'
import { PillWindow } from './pill'
import { ConfigStore, type SecretCrypto } from './storage/config'
import { ConversationStore } from './storage/conversations'
import { streamChatCompletion } from './llm/client'
import { ToolFlowStore } from './tools/flowStore'
import { FlowControl } from './tools/flowControl'
import { FlowDesktopSession } from './tools/flowDesktop'
import { BackgroundInput } from './tools/backgroundInput'
import { ToolsOverlay } from './tools/overlay'
import { ToolFlowRunner } from './tools/runner'
import { ScreenTargetService, type CapturedTarget } from './tools/screenTargets'
import { UniversalOverlay } from './tools/universalOverlay'
import { VirtualDesktopService } from './tools/virtualDesktop'
import { buildToolCatalog } from './tools/toolCatalog'
import { AppTray } from './tray'
import { WindowManager } from './windows'

app.setAppUserModelId('com.qxii.screencontrol')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

let windows: WindowManager | null = null
let tray: AppTray | null = null
let context: AppContext | null = null
let shuttingDown = false
let captureOverlay: CaptureOverlay | null = null
let toolsOverlay: ToolsOverlay | null = null
let universalOverlay: UniversalOverlay | null = null
let toolFlowStore: ToolFlowStore | null = null
let flowControl: FlowControl | null = null
let flowDesktop: FlowDesktopSession | null = null
let agentManager: AgentManager | null = null
/** Capture results waiting for the composer to mount in a fresh window. */
let pendingCapture: CaptureSelectedPayload | null = null

function resourcePath(name: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'resources', name)
    : join(app.getAppPath(), 'resources', name)
}


function applyAutoStart(enabled: boolean): void {
  if (!app.isPackaged) return
  try {
    app.setLoginItemSettings({ openAtLogin: enabled })
  } catch (error) {
    console.error('设置开机自启失败', error)
  }
}

async function bootstrap(): Promise<void> {
  const userData = app.getPath('userData')
  const secretCrypto: SecretCrypto = {
    available: safeStorage.isEncryptionAvailable(),
    encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
    decrypt: (value) => {
      try {
        return safeStorage.decryptString(Buffer.from(value, 'base64'))
      } catch {
        return ''
      }
    }
  }

  const configStore = new ConfigStore(join(userData, 'config.json'), secretCrypto)
  configStore.ensureWebSearchPreset()
  const conversationStore = new ConversationStore(join(userData, 'conversations'))
  const desktopContextService = new DesktopContextService(userData, app.getPath('desktop'))
  const builtinTools = new BuiltinToolRegistry(desktopContextService, userData)
  const mcp = new McpManager(() => configStore.get().mcpServers, {
    defaultCwd: app.getPath('desktop')
  })
  const config = configStore.get()

  const preloadPath = join(__dirname, '../preload/index.js')
  const rendererUrl = process.env['ELECTRON_RENDERER_URL']

  context = new AppContext({

    appVersion: app.getVersion(),
    configStore,
    conversations: conversationStore,
    mcp,
    desktopContextProvider: () => desktopContextService.getFormatted(),
    builtinTools,
    getAgentBackend: () => agentManager?.backendForSend() ?? null
  })

  windows = new WindowManager({
    preloadPath,
    rendererUrl,
    hideOnBlur: config.hideOnBlur,
    iconPath: resourcePath('icon.png')
  })
  windows.setPinned(config.windowPinned)

  const pill = new PillWindow({ preloadPath, rendererUrl })

  captureOverlay = new CaptureOverlay({
    preloadPath,
    rendererUrl,
    onSelected: (payload) => {
      pendingCapture = payload
      windows?.showMain()
      // A hidden window is recreated: give its React tree a moment to mount
      // and subscribe before delivering. If the composer fetched the pending
      // payload in the meantime, this timer becomes a no-op.
      setTimeout(() => {
        if (!pendingCapture) return
        const pending = pendingCapture
        pendingCapture = null
        windows?.sendWhenReady('capture:selected', pending)
      }, 700)
    }
  })

  toolFlowStore = new ToolFlowStore(join(userData, 'tool-flows.json'))
  const flowInput = new InputController(userData)
  const screenTargets = new ScreenTargetService(desktopContextService, flowInput)
  const desktopService = new VirtualDesktopService(
    resourcePath('virtual-desktop/VirtualDesktop.exe')
  )
  const backgroundInput = new BackgroundInput(
    resourcePath('native-input/NativeInput.exe'),
    userData
  )
  flowDesktop = new FlowDesktopSession(
    desktopService,
    {
      hwnd: () => flowControl?.hwnd() ?? null,
      update: (patch) => flowControl?.update(patch)
    },
    backgroundInput
  )

  /** Full primary screen rendered from the automation desktop's windows. */
  const backgroundCapture = async (target: {
    mode: 'screen' | 'region' | 'window'
    region?: { x: number; y: number; width: number; height: number }
  }): Promise<CapturedTarget> => {
    const display = screen.getPrimaryDisplay()
    const raw = target.region
    const region = raw
      ? {
          x: Math.max(0, Math.min(1, raw.x)),
          y: Math.max(0, Math.min(1, raw.y)),
          width: Math.max(0.01, Math.min(1 - Math.max(0, Math.min(1, raw.x)), raw.width)),
          height: Math.max(0.01, Math.min(1 - Math.max(0, Math.min(1, raw.y)), raw.height))
        }
      : undefined
    const image = await backgroundInput.panorama(region)
    const decoded = nativeImage.createFromBuffer(Buffer.from(image.data, 'base64'))
    const sized =
      decoded.getSize().width > 1600
        ? decoded.resize({ width: 1600, quality: 'good' })
        : decoded
    const data = sized.toJPEG(85).toString('base64')
    const bitmap = sized.toBitmap()
    const rect = region
      ? {
          x: display.bounds.x + region.x * display.bounds.width,
          y: display.bounds.y + region.y * display.bounds.height,
          width: region.width * display.bounds.width,
          height: region.height * display.bounds.height
        }
      : {
          x: display.bounds.x,
          y: display.bounds.y,
          width: display.bounds.width,
          height: display.bounds.height
        }
    return {
      mode: target.mode === 'region' ? 'region' : 'screen',
      image: { mimeType: 'image/jpeg', data },
      bitmap,
      rect,
      screenWidth: display.bounds.width,
      screenHeight: display.bounds.height,
      label: target.mode === 'region' ? '后台屏幕区域' : '后台桌面'
    }
  }

  builtinTools.setBackgroundBridge({
    active: () => flowDesktop?.usesBackgroundInput() === true,
    input: (action) =>
      flowDesktop?.usesBackgroundInput()
        ? flowDesktop.run(action)
        : flowInput.run(action),
    screen: () => backgroundCapture({ mode: 'screen' }).then((capture) => capture.image)
  })

  const toolRunner = new ToolFlowRunner({
    dataDir: userData,
    getProfile: () => configStore.getActiveProfile(),
    streamChat: (options) => streamChatCompletion(options),
    onState: (state) => {
      flowControl?.update(state)
      if (universalOverlay?.isOpen()) universalOverlay.sendRunState(state)
      else toolsOverlay?.sendRunState(state)
    },
    conversations: conversationStore,
    emitChat: (event) => broadcast('chat:event', event),
    notifyConversations: () => broadcast('conversations:changed'),
    input: {
      run: (action) =>
        flowDesktop?.usesBackgroundInput()
          ? flowDesktop.run(action)
          : flowInput.run(action)
    },
    captureScreen: () =>
      flowDesktop?.usesBackgroundInput()
        ? backgroundCapture({ mode: 'screen' }).then((capture) => capture.image)
        : Promise.resolve(null),
    captureTarget: (target) => {
      if (!flowDesktop?.usesBackgroundInput()) return screenTargets.capture(target)
      // Window captures already use PrintWindow, which renders cloaked windows.
      if (target.mode === 'window') return screenTargets.capture(target, { skipFocus: true })
      return backgroundCapture(target)
    },
    beforeAction: (isCancelled) =>
      flowDesktop?.beforeAction(isCancelled) ?? Promise.resolve(),
    tools: {
      getTools: () => mcp.getOpenAITools(),
      getBuiltinTools: () => builtinTools.definitions(),
      callTool: (name, args, signal) => mcp.callTool(name, args, signal),
      callBuiltinTool: (name, args) => builtinTools.call(name, args),
      isBuiltinTool: (name) => builtinTools.isBuiltin(name),
      isAutoApprovedTool: (name) => builtinTools.isAutoApproved(name),
      requestApproval: (request) =>
        universalOverlay?.requestApproval(request) ?? Promise.resolve('deny'),
      maxToolResultChars: () => configStore.get().maxToolResultChars,
      toolTimeoutMs: () => configStore.get().toolTimeoutMs
    }
  })
  flowControl = new FlowControl({
    preloadPath,
    rendererUrl,
    onInterrupt: () => {
      flowDesktop?.abort()
      toolRunner.cancel()
    },
    onToggleDesktop: () => {
      void flowDesktop?.toggle()
    }
  })
  ipcMain.handle('flow-control:interrupt', () => {
    flowDesktop?.abort()
    toolRunner.cancel()
    return true
  })
  ipcMain.handle('flow-control:toggle-desktop', async () => {
    await flowDesktop?.toggle()
    return true
  })
  toolsOverlay = new ToolsOverlay({
    preloadPath,
    rendererUrl,
    dataDir: userData,
    store: toolFlowStore,
    runner: toolRunner,
    control: flowControl,
    desktop: flowDesktop,
    onClosed: () => {
      if (!shuttingDown) windows?.showMain()
    }
  })
  universalOverlay = new UniversalOverlay({
    preloadPath,
    rendererUrl,
    dataDir: userData,
    store: toolFlowStore,
    runner: toolRunner,
    control: flowControl,
    desktop: flowDesktop,
    listWindows: () => screenTargets.listWindows(),
    onClosed: () => {
      if (!shuttingDown) windows?.showMain()
    }
  })

  const applyHotkeys = (accelerator: string): boolean => {
    const results = registerGlobalHotkeys([
      { accelerator, handler: () => windows?.toggleMain() },
      { accelerator: 'Alt+W', handler: () => void captureOverlay?.open() }
    ])
    if (!results[1]) console.warn('无法注册截屏热键 Alt+W')
    return results[0] ?? false
  }

  const broadcast = (channel: string, payload?: unknown): void => {
    windows?.send(channel, payload)
    pill.send(channel, payload)
  }

  agentManager = new AgentManager({
    getConfig: () => configStore.get().agent,
    userDataDir: userData,
    desktopDir: app.getPath('desktop'),
    builtin: builtinTools,
    log: (line) => console.log(line),
    onStatusChange: () => broadcast('agent:status', agentManager?.status())
  })
  void agentManager.applyConfig(config.agent)

  context.setHooks({
    broadcast,
    showMain: () => windows?.showMain(),
    updatePill: (state) => {
      if (state.visible) pill.show(state)
      else pill.hide()
    },
    applyAutoStart,
    registerHotkey: (accelerator) => applyHotkeys(accelerator),
    setHideOnBlur: (value) => windows?.setHideOnBlur(value),
    hideForInput: () => windows?.hideMain(false),
    applyAgentConfig: (next) => {
      void agentManager?.applyConfig(next.agent)
      broadcast('agent:status', agentManager?.status())
    }
  })

  windows.onVisibilityChange((visible) => {
    context?.setMainVisible(visible)
    tray?.refresh()
  })
  context.setMainVisible(false)

  registerIpc({
    agentManager,
    context,
    windows,
    pill,
    broadcast,
    capture: captureOverlay,
    tools: toolsOverlay,
    flow: universalOverlay,
    toolFlows: toolFlowStore,
    desktopWindows: async () => (await desktopContextService.get(true)).windows,
    toolCatalog: () =>
      buildToolCatalog(
        mcp.getOpenAITools(),
        builtinTools.definitions(),
        (name) => builtinTools.isAutoApproved(name)
      ),
    takePendingCapture: () => {
      const pending = pendingCapture
      pendingCapture = null
      return pending
    }
  })

  const hotkeyRegistered = applyHotkeys(config.hotkey)
  context.setHotkeyRegistered(hotkeyRegistered)
  if (!hotkeyRegistered) {
    console.warn(`无法注册全局热键 ${config.hotkey}`)
  }

  applyAutoStart(config.autoStart)

  tray = new AppTray({
    iconPath: resourcePath('tray.png'),
    isMainVisible: () => windows?.isMainVisible() ?? false,
    onToggle: () => windows?.toggleMain(),
    onOpenSettings: () => {
      windows?.showMain()
      windows?.sendWhenReady('ui:open-settings')
    },
    getAutoStart: () => context?.getConfig().autoStart ?? false,
    onToggleAutoStart: (enabled) => {
      void context?.setAutoStart(enabled)
    },
    onQuit: () => app.quit()
  })

  void context.init()

  const profile = configStore.getActiveProfile()
  if (!profile || !profile.model.trim()) {
    windows.showMain()
  }
}

function safeStorageAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

app.on('second-instance', () => {
  windows?.showMain()
})

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const isLocal =
      url.startsWith('file://') ||
      url.startsWith('http://127.0.0.1:') ||
      (devUrl ? url.startsWith(devUrl) : false)
    if (!isLocal) {
      event.preventDefault()
      if (/^https?:/i.test(url)) void shell.openExternal(url)
    }
  })
})

app.on('window-all-closed', () => {
  // Keep the assistant resident in the tray.
})

app.on('before-quit', (event) => {
  if (shuttingDown) return
  event.preventDefault()
  shuttingDown = true
  windows?.prepareQuit()
  captureOverlay?.cancel()
  captureOverlay = null
  // Stop the Tools overlay and its Alt-key watcher before quitting.
  toolsOverlay?.shutdown()
  toolsOverlay = null
  universalOverlay?.shutdown()
  universalOverlay = null
  // Restore the user's desktop if a flow is running there.
  const desktopShutdown = flowDesktop?.end(false) ?? Promise.resolve()
  flowDesktop = null
  flowControl?.hide()
  flowControl?.shutdown()
  flowControl = null
  toolFlowStore = null
  pendingCapture = null
  void agentManager?.shutdown()
  agentManager = null
  unregisterGlobalHotkeys()
  tray?.destroy()
  tray = null
  const shutdown = context?.shutdown() ?? Promise.resolve()
  void Promise.all([shutdown, desktopShutdown]).finally(() => app.quit())
})

if (gotLock) {
  void app.whenReady().then(bootstrap)
}
