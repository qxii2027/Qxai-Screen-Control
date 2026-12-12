import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { QxaiApi } from './api'
import type { ApprovalDecision, FlowControlState } from '@shared/types'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

function subscribeVoid(channel: string, callback: () => void): () => void {
  const listener = (): void => callback()
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const isPill = process.argv.includes('--qxai-window=pill')
const isCapture = process.argv.includes('--qxai-window=capture')
const isTools = process.argv.includes('--qxai-window=tools')
const isFlow = process.argv.includes('--qxai-window=flow')
const isFlowControl = process.argv.includes('--qxai-window=flowControl')

const api: QxaiApi = {
  mode: isFlowControl
    ? 'flowControl'
    : isFlow
      ? 'flow'
      : isTools
        ? 'tools'
        : isCapture
          ? 'capture'
          : isPill
            ? 'pill'
            : 'main',
  chat: {
    send: (conversationId, text, images, files) =>
      ipcRenderer.invoke('chat:send', conversationId, text, images, files),
    abort: (conversationId) => ipcRenderer.invoke('chat:abort', conversationId),
    onEvent: (callback) => subscribe('chat:event', callback)
  },
  approvals: {
    respond: (id: string, decision: ApprovalDecision) =>
      ipcRenderer.invoke('approval:respond', id, decision),
    pending: () => ipcRenderer.invoke('approval:pending')
  },
  conversations: {
    list: () => ipcRenderer.invoke('conversations:list'),
    get: (id) => ipcRenderer.invoke('conversations:get', id),
    create: (title) => ipcRenderer.invoke('conversations:create', title),
    rename: (id, title) => ipcRenderer.invoke('conversations:rename', id, title),
    remove: (id) => ipcRenderer.invoke('conversations:remove', id),
    onChanged: (callback) => subscribeVoid('conversations:changed', callback)
  },
  agent: {
    status: () => ipcRenderer.invoke('agent:status'),
    restart: () => ipcRenderer.invoke('agent:restart'),
    preparePlugin: () => ipcRenderer.invoke('agent:preparePlugin'),
    onStatus: (callback) => subscribe('agent:status', callback)
  },
  draft: {
    get: () => ipcRenderer.invoke('draft:get'),
    set: (draft) => ipcRenderer.invoke('draft:set', draft)
  },
  files: {
    getPath: (file) => {
      try {
        return webUtils.getPathForFile(file)
      } catch {
        return ''
      }
    }
  },
  capture: {
    onSelected: (callback) => subscribe('capture:selected', callback),
    onInit: (callback) => subscribe('capture:init', callback),
    initData: () => ipcRenderer.invoke('capture:initData'),
    takePending: () => ipcRenderer.invoke('capture:takePending'),
    confirm: (rects, annotate) => ipcRenderer.invoke('capture:confirm', rects, annotate),
    cancel: () => ipcRenderer.invoke('capture:cancel')
  },
  tools: {
    open: (flowId, mode) => ipcRenderer.invoke('tools:open', flowId, mode),
    initData: () => ipcRenderer.invoke('tools:initData'),
    onInit: (callback) => subscribe('tools:init', callback),
    onAlt: (callback) => subscribe('tools:alt', callback),
    onRunState: (callback) => subscribe('tools:run-state', callback),
    onRunBegin: (callback) => subscribe('tools:run-begin', callback),
    onDone: (callback) => subscribe('tools:done', callback),
    run: (payload) => ipcRenderer.invoke('tools:run', payload),
    setZones: (zones) => ipcRenderer.send('tools:set-zones', zones),
    close: () => ipcRenderer.invoke('tools:close'),
    flows: () => ipcRenderer.invoke('tools:flows'),
    saveFlow: (flow) => ipcRenderer.invoke('tools:save-flow', flow),
    deleteFlow: (id) => ipcRenderer.invoke('tools:delete-flow', id)
  },
  flow: {
    open: (flowId, mode) => ipcRenderer.invoke('flow:open', flowId, mode),
    initData: () => ipcRenderer.invoke('flow:initData'),
    onInit: (callback) => subscribe('flow:init', callback),
    onMode: (callback) => subscribe('flow:mode', callback),
    onRunState: (callback) => subscribe('flow:run-state', callback),
    onRunBegin: (callback) => subscribe('flow:run-begin', callback),
    onDone: (callback) => subscribe('flow:done', callback),
    onApproval: (callback) => subscribe('flow:approval', callback),
    run: (payload) => ipcRenderer.invoke('flow:run', payload),
    setMode: (edit) => ipcRenderer.invoke('flow:set-mode', edit),
    suspendAlt: (suspended) => ipcRenderer.invoke('flow:suspend-alt', suspended),
    respondApproval: (id, decision) =>
      ipcRenderer.invoke('flow:respond-approval', id, decision),
    close: () => ipcRenderer.invoke('flow:close'),
    catalog: () => ipcRenderer.invoke('flow:catalog'),
    windows: () => ipcRenderer.invoke('flow:windows')
  },
  flowControl: {
    onState: (callback: (state: FlowControlState) => void) =>
      subscribe('flow-control:state', callback),
    interrupt: () => ipcRenderer.invoke('flow-control:interrupt'),
    toggleDesktop: () => ipcRenderer.invoke('flow-control:toggle-desktop')
  },
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    save: (patch) => ipcRenderer.invoke('config:save', patch),
    testProfile: (profile) => ipcRenderer.invoke('config:testProfile', profile),
    onChanged: (callback) => subscribe('config:changed', callback)
  },
  mcp: {
    list: () => ipcRenderer.invoke('mcp:list'),
    upsert: (server) => ipcRenderer.invoke('mcp:upsert', server),
    remove: (id) => ipcRenderer.invoke('mcp:remove', id),
    restart: (id) => ipcRenderer.invoke('mcp:restart', id),
    onChanged: (callback) => subscribeVoid('mcp:changed', callback)
  },
  pill: {
    onState: (callback) => subscribe('pill:state', callback),
    showMain: () => ipcRenderer.invoke('pill:showMain'),
    expandConfirm: () => ipcRenderer.invoke('pill:expand', true),
    collapse: () => ipcRenderer.invoke('pill:expand', false),
    endTask: () => ipcRenderer.invoke('pill:endTask')
  },
  window: {
    hide: () => ipcRenderer.invoke('window:hide'),
    show: () => ipcRenderer.invoke('window:show'),
    onShown: (callback) => subscribeVoid('window:shown', callback),
    onWillHide: (callback) => subscribeVoid('window:will-hide', callback),
    onOpenSettings: (callback) => subscribeVoid('ui:open-settings', callback),
    setPinned: (pinned) => ipcRenderer.invoke('window:setPinned', pinned),
    keepOpen: () => ipcRenderer.send('window:keepOpen')
  },
  app: {
    state: () => ipcRenderer.invoke('app:state'),
    setAutoStart: (enabled) => ipcRenderer.invoke('app:setAutoStart', enabled),
    openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
    quit: () => ipcRenderer.invoke('app:quit')
  }
}

contextBridge.exposeInMainWorld('qxai', api)
