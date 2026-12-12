# NativeInput

后台隔离执行使用的原生助手。它只做两件事：

1. **定向输入**：`PostMessage` 把点击、滚轮、文字和按键送到指定 HWND，从不调用 `SendInput` / `mouse_event` / `SetCursorPos` / `SetForegroundWindow`，所以用户的光标、焦点和前台窗口不受影响。窗口快照在切换到新桌面**之前**采集（此时只有原桌面的窗口未被 DWM  cloak），之后所有动作都只落在这些窗口上。
2. **整屏合成**：用 `PrintWindow(PW_RENDERFULLCONTENT)` 把任务桌面的窗口按 z 序画到一张主屏大小的位图上，供 AI 截图和差异观察使用。被遮挡或位于非活动虚拟桌面的窗口也能绘制。

## 命令

| 命令 | 作用 |
| --- | --- |
| `snapshot -Out <tsv> [-ExcludePid <pid>]` | 采集当前桌面的窗口列表、前台窗口与焦点控件 |
| `click -Snapshot <tsv> -X <px> -Y <px> [-Button left\|right\|middle] [-Clicks 1\|2]` | 定向点击（坐标是主屏物理像素） |
| `type -Snapshot <tsv> -TextB64 <base64>` | 向焦点控件发送 `WM_CHAR` |
| `key -Snapshot <tsv> -Keys "enter"` | 发送单个按键；`ctrl+a/c/v/x/z` 与 `alt+f4` 映射为窗口消息 |
| `scroll -Snapshot <tsv> [-X px -Y px] -Amount <n>` | 定向滚轮 |
| `drag -Snapshot <tsv> -X -Y -ToX -ToY [-Duration ms]` | 同一窗口内的拖拽 |
| `panorama -Snapshot <tsv> -Out <jpg> [-Region "x,y,w,h"]` | 合成整屏截图，区域用 0~1 归一化坐标 |
| `info -Snapshot <tsv>` | 打印快照内容 |

退出码：`0` 成功，`2` 参数错误，`3` 后台不支持的按键组合，`4` 坐标处没有任务窗口，`5` 目标窗口缺失，`6` 跨窗口拖拽，`9` 内部错误。

## 构建

Windows 自带的 .NET Framework 编译器即可，无需安装 SDK：

```bat
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /optimize+ ^
  /out:NativeInput.exe /r:System.Drawing.dll NativeInput.cs
```

产出的 `NativeInput.exe` 与源码一起提交，`electron-builder` 通过 `extraResources` 原样打包。
