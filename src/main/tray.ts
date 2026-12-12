import { Menu, Tray, nativeImage } from 'electron'

export interface TrayOptions {
  iconPath: string
  isMainVisible: () => boolean
  onToggle: () => void
  onOpenSettings: () => void
  getAutoStart: () => boolean
  onToggleAutoStart: (enabled: boolean) => void
  onQuit: () => void
}

export class AppTray {
  private readonly tray: Tray
  private readonly options: TrayOptions

  constructor(options: TrayOptions) {
    this.options = options
    const image = nativeImage.createFromPath(options.iconPath)
    this.tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 16, height: 16 }))
    this.tray.setToolTip('QxAI 助手')
    this.tray.on('click', () => this.options.onToggle())
    this.refresh()
  }

  refresh(): void {
    const visible = this.options.isMainVisible()
    const menu = Menu.buildFromTemplate([
      {
        label: visible ? '隐藏 QxAI' : '显示 QxAI',
        click: () => this.options.onToggle()
      },
      {
        label: '打开设置…',
        click: () => this.options.onOpenSettings()
      },
      { type: 'separator' },
      {
        label: '开机自启',
        type: 'checkbox',
        checked: this.options.getAutoStart(),
        click: (item) => {
          this.options.onToggleAutoStart(item.checked)
          this.refresh()
        }
      },
      { type: 'separator' },
      {
        label: '退出 QxAI',
        click: () => this.options.onQuit()
      }
    ])
    this.tray.setContextMenu(menu)
  }

  destroy(): void {
    this.tray.destroy()
  }
}
