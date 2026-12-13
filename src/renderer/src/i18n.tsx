import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'

export type Lang = 'zh' | 'en'

/**
 * The app is written in Chinese. English mode looks up the exact Chinese
 * string here and falls back to the original text, so a missing entry never
 * breaks the UI.
 */
const EN: Record<string, string> = {
  // Header
  "操作流": "Flows",
  "等待确认": "Waiting",
  "执行中": "Running",
  "待命": "Ready",
  "未配置模型": "No model",
  "新建会话": "New chat",
  "历史会话": "History",
  "固定窗口（拖拽文件时不自动收起）": "Pin window (do not hide while dragging)",
  "取消固定（失焦时自动收起）": "Unpin (hide when focus is lost)",
  "设置": "Settings",
  "隐藏 (Esc)": "Hide (Esc)",
  "关闭": "Close",
  "新会话": "New chat",
  "还没有会话": "No conversations yet",
  "任务执行中，暂不能切换会话": "A task is running; wait before switching conversations",
  "删除？": "Delete?",
  "{n} 条": "{n} messages",
  "重命名": "Rename",
  "刚刚": "just now",
  "昨天": "yesterday",

  // Welcome
  "把重复操作，变成一条操作流。": "Turn repetitive work into a flow.",
  "在画布上连接点击、输入和 AI 判断，保存后一键复用。": "Connect clicks, typing and AI decisions on a canvas. Save once, run anytime.",
  "按 Alt + Q 随时召唤，Esc 收起。": "Press Alt + Q to summon, Esc to hide.",
  "主要功能": "CORE FEATURE",
  "把点击、输入和 AI 判断连成一条可复用的流程。": "Chain clicks, typing and AI decisions into one reusable flow.",
  "全能操作流": "Universal flow",
  "简易操作流": "Simple flow",
  "已保存的流程": "Saved flows",
  "或者直接在下方输入问题": "Or type a question below",
  "或者，直接问我": "Or just ask me",
  "看看我的桌面有哪些文件": "What is on my desktop?",
  "列出当前目录并告诉我最占空间的文件": "List this folder and find the largest files.",
  "查一下最近哪些进程占用 CPU 最高": "Which processes are using the most CPU?",
  "先接入一个模型": "Connect a model first",
  "支持任意 OpenAI 兼容接口，可自定义 Base URL。": "Any OpenAI-compatible API. Custom Base URL supported.",
  "打开设置": "Open settings",
  "需要我做什么？": "What should I do?",

  // Tools / flow hub
  "选择一种操作流，或打开已保存的流程": "Choose a flow type, or open a saved flow.",
  "选择工具后可以新建 / 查看内容；已保存的操作流在下一级菜单里管理。": "Choose a type to create or open a flow. Saved flows are managed below.",
  "按 Alt 点击屏幕添加节点": "Hold Alt and click the screen to add nodes",
  "在屏幕上按 Alt 点击创建节点，按顺序执行点击或用 AI 填写内容；适合固定的输入框操作。": "Hold Alt and click the screen to place click or AI-fill nodes, then run them in order. Best for fixed forms and data entry.",
  "连线节点 · 按键 / 输入 / 鼠标 / AI 工具": "Connect nodes · keys / typing / mouse / AI tools",
  "ComfyUI 式连线工作流：按键、输入文字、左/右键点击与拖动、让 AI 使用指定工具；按 Alt 切换编辑与正常操作。": "A node canvas for keys, typing, clicks, drags and AI tool calls. Press Alt to switch between editing and normal use.",
  "已保存的操作流": "Saved flows",
  "新建{n}": "New {n}",
  "{n} 个已保存操作流": "{n} saved flows",
  "{n} 个节点": "{n} nodes",
  "{n} 个": "{n}",
  "默认重复 {n} 次": "Repeats {n}×",
  "新建": "New",
  "刷新": "Refresh",
  "使用": "Run",
  "编辑": "Edit",
  "删除": "Delete",
  "确认删除": "Confirm delete",
  "正在读取…": "Loading…",
  "还没有保存的操作流。新建并在完成时勾选“保存此操作流”即可在这里看到。": "No saved flows yet. Create one and tick “Save this flow” when you finish.",
  "工具界面已经打开了": "The flow editor is already open.",
  "推荐": "Recommended",

  // Simple flow editor
  "执行完成（{repeat} 轮）": "Done ({repeat} rounds)",
  "执行失败：{error}": "Failed: {error}",
  "未知错误": "Unknown error",
  "最多添加 {n} 个操作节点": "Up to {n} operation nodes",
  "操作流 {n} 步": "Flow · {n} steps",
  "请先用 Alt+点击添加操作节点": "Hold Alt and click on screen to add a node first",
  "无法创建关联会话": "Could not create a conversation",
  "无法启动操作流": "Could not start the flow",
  "按住并点击屏幕上的位置添加操作节点": "Hold Alt and click on screen to add an operation node",
  "现在可以点击添加": "Click to add now",
  "节点 {n}：{kind}（{pos}）": "Node {n}: {kind} ({pos})",
  "节点 {n}": "Node {n}",
  "让 AI 撰写": "AI write",
  "点击": "Click",
  "与上一节点的间隔（秒）": "Delay after previous node (s)",
  "提示词": "Prompt",
  "例如：根据屏幕内容，把搜索框填成今天的天气。": "e.g. Read the screen and fill the search box with today's weather.",
  "让 AI 查看当前屏幕": "Let AI see the current screen",
  "输入后按 Enter": "Press Enter after typing",
  "执行时会把提示词与结果写入「完成」页选择的会话，并使用该会话的历史作为上下文。": "The prompt and result are written into the conversation chosen on the Finish page, using its history as context.",
  "执行时会直接点击该位置，不调用 AI。": "Runs a click at this position without calling the AI.",
  "删除节点": "Delete node",
  "已添加 {n} 个节点": "{n} nodes added",
  "还没有操作节点": "No operation nodes yet",
  "点击节点可编辑 · 按住 Alt 继续添加": "Click a node to edit · hold Alt to keep adding",
  "确认清空": "Confirm clear",
  "清空": "Clear",
  "完成": "Done",
  " · 第 {round}/{rounds} 轮 · 步骤 {step}/{steps}": " · round {round}/{rounds} · step {step}/{steps}",
  "右下角浮条可中断": "Use the bar in the corner to stop",
  " · 包含 AI 撰写": " · includes AI writing",
  "重复次数": "Repeat",
  "后台隔离执行（我换到新桌面）": "Background isolated execution (I'll switch desktops)",
  "会把您切到「QxAI 工作区」虚拟桌面，操作流留在原桌面继续运行。后台模式不移动鼠标、不抢前台，您可以在新桌面正常工作；右下角浮条可随时切换桌面或中断。": "Moves you to the QxAI Workspace virtual desktop while the flow keeps running on the original desktop. Background mode never moves the cursor or steals focus, so you can keep working; use the bar in the corner to switch desktops or stop at any time.",
  "关联会话（AI 撰写的上下文）": "Conversation (context for AI writing)",
  "{n} 条消息": "{n} messages",
  "原会话（已删除或为空）": "Original conversation (deleted or empty)",
  "保存此操作流": "Save this flow",
  "操作流名称": "Flow name",
  "执行时本窗口会暂时隐藏并让出鼠标；完成后自动回到这里，可以继续修改或再次运行。": "This window hides and releases the mouse while the flow runs, then returns here so you can edit or run it again.",

  // Universal flow editor
  "键盘按键": "Key press",
  "按下任意按键或组合键": "Press any key or shortcut",
  "输入文字": "Type text",
  "用输入法输入一段文字": "Type a piece of text",
  "鼠标操作": "Mouse action",
  "左/右键点击、双击或拖动": "Left/right click, double-click or drag",
  "AI 撰写": "AI write",
  "让 AI 生成文字并输入": "Let AI generate and type text",
  "AI 工具": "AI tools",
  "让 AI 调用你指定的工具": "Let AI call the tools you choose",
  "AI 判断": "AI decision",
  "AI 判断后选择一个结果，走对应分支": "Let AI pick a result and follow that branch",
  "窗口 AI": "Window AI",
  "对指定窗口截图并让 AI 操作": "Screenshot a window and let AI act on it",
  "区域 AI": "Region AI",
  "在框选的屏幕区域内让 AI 操作": "Let AI act inside a selected screen region",
  "差异观察": "Change watch",
  "区域画面变化后继续，否则一直等待": "Continue after the region changes; otherwise wait",
  "并行分支": "Parallel",
  "同时执行多个分支，并处理操作冲突": "Run several branches at once with conflict handling",
  "结果 {n}": "Result {n}",
  "分支 {n}": "Branch {n}",
  "全部完成": "All done",
  "发生变化": "Changed",
  "输出": "Output",
  "按键：{key}": "Key: {key}",
  "（空文字）": "(empty text)",
  "拖动": "drag",
  "双击": "double-click",
  "右键": "Right",
  "左键": "Left",
  "{button}{action} · {x}%, {y}%": "{button} {action} · {x}%, {y}%",
  "到 {x}%, {y}% · {ms}ms": "to {x}%, {y}% · {ms}ms",
  "根据屏幕内容撰写文字": "Write text from the screen",
  "让 AI 判断应该走哪条分支": "Let AI choose the branch",
  "{n} 个结果：{names}": "{n} results: {names}",
  "窗口：{title}": "Window: {title}",
  "未选择": "Not selected",
  "查看选定区域": "View selected region",
  "查看整个屏幕": "View the whole screen",
  "对窗口执行 AI 操作": "Run AI on the window",
  "指定 {n} 个工具": "{n} tools selected",
  "使用全部工具": "Use all tools",
  "在区域中执行 AI 操作": "Run AI in the region",
  "区域：{x}%, {y}% · {w}% × {h}%": "Region: {x}%, {y}% · {w}% × {h}%",
  "每 {s} 秒检查 · 变化阈值 {t}%": "Check every {s}s · threshold {t}%",
  "变化后继续，未变化一直等待": "Continue when it changes; otherwise keep waiting",
  "冲突时中断": "Abort on conflict",
  "冲突时跳过": "Skip on conflict",
  "冲突时排队": "Queue on conflict",
  "{n} 个并行分支": "{n} parallel branches",
  "完成当前任务": "Finish the current task",
  "最多添加 {n} 个节点": "Up to {n} nodes",
  "最多添加 {n} 个结果": "Up to {n} results",
  "全能操作流 {n} 节点": "Universal flow · {n} nodes",
  "请先添加至少一个节点": "Add at least one node first",
  "指定工具": "Tools",
  " · 已选 {n} 个": " · {n} selected",
  " · 不选则提供全部工具": " · leave empty to offer all tools",
  "搜索工具名称": "Search tools",
  "没有匹配的工具": "No matching tools",
  "目标窗口": "Target window",
  "选择窗口…": "Choose a window…",
  "（无标题）": "(untitled)",
  "原窗口（当前未找到）：{title}": "Original window (not found): {title}",
  "或输入窗口标题片段": "Or type part of the window title",
  "刷新窗口列表": "Refresh windows",
  "操作前聚焦": "Focus before acting",
  "窗口句柄优先；窗口重启导致句柄失效时，会按标题片段重新查找。": "The window handle is preferred; if it goes stale after a restart, the title fragment is used to find it again.",
  "屏幕区域：{x}%, {y}% · {w}% × {h}%": "Screen region: {x}%, {y}% · {w}% × {h}%",
  "在屏幕上框选区域": "Select a region on screen",
  "拖动框选局部屏幕；Esc 取消。选中卡片时区域会显示在屏幕上。": "Drag to select part of the screen; Esc cancels. The region is shown while its card is selected.",
  "操作范围": "Scope",
  "等待（秒）": "Wait (s)",
  "按键 / 组合键": "Key / shortcut",
  "例如 ctrl+shift+s、f5、enter": "e.g. ctrl+shift+s, f5, enter",
  "按下按键…": "Press a key…",
  "录制": "Record",
  "支持全部键位与 ctrl / alt / shift / win 组合；录制时按 Esc 取消。": "All keys and ctrl / alt / shift / win combinations are supported; press Esc while recording to cancel.",
  "输入文字（支持中文）": "Text to type (Chinese supported)",
  "要输入到当前光标位置的文字": "Text to type at the current cursor",
  "操作": "Action",
  "鼠标按键": "Mouse button",
  "起点：{x}%, {y}%": "Start: {x}%, {y}%",
  "在屏幕上取点": "Pick on screen",
  "终点：{x}%, {y}%": "End: {x}%, {y}%",
  "拖动时长（毫秒）": "Drag duration (ms)",
  "选中这张卡片时，屏幕上的{target}会以主题色标记出来。": "While this card is selected, the {target} is marked on screen.",
  "起点与终点": "start and end points",
  "点击位置": "click position",
  "双击位置": "double-click position",
  "告诉 AI 要写什么，例如：根据屏幕内容填写搜索框": "Tell the AI what to write, e.g. read the screen and fill the search box",
  "任务提示词": "Task prompt",
  "告诉 AI 要完成什么，例如：打开记事本并写入今天的日期": "Tell the AI what to do, e.g. open Notepad and write today's date",
  "让 AI 先查看当前屏幕": "Let the AI see the current screen first",
  "判断任务": "Decision task",
  "告诉 AI 它要根据什么信息做判断，例如：查看聊天记录，判断对方是否发来了新消息": "Tell the AI what to judge, e.g. read the chat and check for a new message",
  "让 AI 查看目标画面": "Let the AI see the target",
  "判断结果 · 每个结果对应卡片底部的输出端口": "Results · each maps to an output port at the bottom",
  "结果数量（1–{max}）": "Number of results (1–{max})",
  "什么时候输出这个结果": "When to output this result",
  "添加结果": "Add result",
  "从卡片底部对应的圆点拖出连线，接到不同分支。": "Drag from the matching dot at the bottom of the card to connect a branch.",
  "告诉 AI 在这个窗口里完成什么，例如：阅读当前页面并点击登录按钮": "Tell the AI what to do in this window, e.g. read the page and click Sign in",
  "AI 截图和点击坐标都以这个窗口为基准，系统会自动换算到屏幕位置。": "Screenshots and click coordinates are relative to this window and converted to screen positions automatically.",
  "告诉 AI 在这个区域内完成什么，例如：识别区域里的数字并点击确认": "Tell the AI what to do in this region, e.g. read the number and click Confirm",
  "AI 只会看到并操作所选区域；坐标以区域截图左上角为 0,0。": "The AI only sees and acts inside the selected region; coordinates start at 0,0 from the region's top-left.",
  "检查间隔（秒）": "Check interval (s)",
  "变化阈值（百分比）": "Change threshold (%)",
  "区域内变化像素超过这个比例才算“发生变化”；数值越小越敏感。": "The region counts as changed when more than this share of pixels differ; lower is more sensitive.",
  "检测到变化后从“发生变化”端口继续；没有变化就一直等待，直到停止流程。": "Continues from the Changed port after a change; otherwise waits until the flow is stopped.",
  "并行分支数量": "Parallel branches",
  "鼠标 / 键盘冲突处理": "Mouse / keyboard conflicts",
  "排队执行（推荐）": "Queue (recommended)",
  "冲突时中断流程": "Abort the flow on conflict",
  "冲突时跳过该操作": "Skip the action on conflict",
  "每个分支端口拖出一条分支，分支会同时执行；全部分支完成后从“全部完成”端口继续。鼠标、键盘和 AI 工具调用会按上面的方式避免互相争抢。": "Drag a branch from each port; they run at the same time and continue from All done when every branch finishes. Mouse, keyboard and AI tool calls avoid conflicts as configured above.",
  "需要确认工具调用": "Tool call needs approval",
  "拒绝": "Deny",
  "本流程全部允许": "Allow all in this flow",
  "允许": "Allow",
  " · 右下角浮条可中断": " · use the corner bar to stop",
  "编辑操作流 · 按 Alt 切到正常操作": "Editing flow · press Alt for normal use",
  "正常操作 · 按 Alt 编辑操作流": "Normal use · press Alt to edit the flow",
  "添加节点": "Add node",
  "拖动卡片 · 双击折叠/展开": "Drag card · double-click to collapse/expand",
  "展开卡片": "Expand card",
  "折叠卡片": "Collapse card",
  "输出：{label} · 拖到下一个节点建立连线": "Output: {label} · drag to the next node to connect",
  "输入：从上一个节点的输出拖到这里": "Input: drag an output from the previous node here",
  "拖动调整卡片大小": "Drag to resize the card",
  "起点": "Start",
  "{name} · 操作区域": "{name} · operation area",
  "终点 · {x}%, {y}%": "End · {x}%, {y}%",
  "{name} · {n} 个节点": "{name} · {n} nodes",
  "未命名全能操作流": "Untitled universal flow",
  "点击屏幕上要操作的位置 · Esc 取消": "Click the position to operate · Esc cancels",
  "拖动框选屏幕区域 · Esc 取消": "Drag to select a screen region · Esc cancels",
  "运行全能操作流": "Run universal flow",
  " · 包含 AI 节点": " · includes AI nodes",
  "关联会话（AI 节点上下文）": "Conversation (AI node context)",
  "执行时窗口会让出鼠标；完成后自动回到编辑器。按 Alt 可以在编辑和正常操作之间切换。连线可以连成循环（倒回），AI 判断节点按选中的结果端口走不同分支；差异观察会在区域变化前一直等待。": "The window releases the mouse while the flow runs, then returns to the editor. Press Alt to switch between editing and normal use. Edges may loop back; AI decision nodes follow the port of the chosen result; Change watch waits until the region changes.",

  // Chat messages
  "[图片 × {n}]": "[Image × {n}]",
  "[附件：{names}]": "[Attachments: {names}]",
  "、": ", ",
  "引用选中内容": "Quote selection",
  "引用": "Quote",
  "引用整条消息": "Quote entire message",
  "复制文本": "Copy text",
  "正在思考": "Thinking",
  "（无内容）": "(no content)",
  "已中止": "Stopped",
  "出错：{error}": "Error: {error}",
  "复制": "Copy",
  "参数": "Arguments",
  "结果": "Result",
  "错误": "Error",
  "需要你在电脑上授权这次操作": "This action needs your approval",
  "本会话全部允许": "Allow all in this chat",

  // Image annotation
  "画笔": "Pen",
  "箭头": "Arrow",
  "矩形": "Rectangle",
  "文字": "Text",
  "批注图片": "Annotate image",
  "批注工具": "Annotation tools",
  "颜色": "Color",
  "颜色 {value}": "Color {value}",
  "撤销 (Ctrl+Z)": "Undo (Ctrl+Z)",
  "撤销": "Undo",
  "清空批注": "Clear annotations",
  "点击图片放置文字，Enter 确认": "Click the image to place text; Enter to confirm",
  "在图片上拖动绘制 · Ctrl+Z 撤销 · Esc 取消": "Drag on the image to draw · Ctrl+Z to undo · Esc to cancel",
  "取消": "Cancel",
  "应用批注": "Apply annotations",
  "输入文字，Enter 确认": "Type text; Enter to confirm",

  // API settings
  "新配置": "New profile",
  "API 配置已保存": "API profile saved",
  "配置档": "Profiles",
  "+ 新增": "+ New",
  "未命名": "Untitled",
  "未设置模型": "No model",
  "当前": "Active",
  "设为当前": "Set active",
  "配置名称": "Profile name",
  "例如：OpenAI、DeepSeek": "e.g. OpenAI, DeepSeek",
  "模型": "Model",
  "例如 gpt-4o-mini、deepseek-chat": "e.g. gpt-4o-mini, deepseek-chat",
  "自动补全 /v1 与 /chat/completions": "Automatically completes /v1 and /chat/completions",
  "使用系统 DPAPI 加密保存": "Encrypted with Windows DPAPI",
  "温度": "Temperature",
  "最大步数": "Max steps",
  "单次任务最多工具循环轮数，0 表示不限制": "Maximum tool-call rounds per task; 0 means unlimited",
  "系统提示词": "System prompt",
  "保存配置": "Save profile",
  "测试连接": "Test connection",
  "删除此配置": "Delete profile",
  "没有可用的 API 配置": "No API profile available",

  // Agent settings
  "自定义命令": "Custom command",
  "继续使用上方 API 配置里的 OpenAI 兼容接口": "Keep using the OpenAI-compatible API profile above",
  "本地启动 opencode serve，使用 opencode 配置的模型": "Start opencode serve locally and use its configured model",
  "每条消息调用 claude -p，需要已登录 Claude Code": "Call claude -p for each message; Claude Code must be signed in",
  "每条消息调用 codex exec，需要已登录 Codex": "Call codex exec for each message; Codex must be signed in",
  "命令模板里用 {prompt} 或 {promptFile} 传入消息": "Use {prompt} or {promptFile} in the command template to pass the message",
  "Agent 已启动": "Agent started",
  "启动失败": "Failed to start",
  "请先选择 opencode 并保存": "Choose opencode and save first",
  "插件已生成，可复制下面的安装命令": "Plugin generated; copy the install command below",
  "已复制": "Copied",
  "复制失败，请手动选择命令": "Copy failed; select the command manually",
  "外部 Agent 模型": "External Agent model",
  "让 QxAI 的对话直接使用其他 Agent 软件里的模型。启用后，上方 API 配置不再参与对话；QxAI 只负责界面和把消息转发给 Agent。": "Let QxAI conversations use the model from another Agent app. When enabled, the API profile above is no longer used for chat; QxAI only provides the interface and forwards messages to the Agent.",
  "提供方": "Provider",
  "随 QxAI 自动启动 opencode": "Start opencode with QxAI",
  "自动在后台运行 opencode serve；启动失败时下方会显示原因": "Runs opencode serve in the background; failures appear below",
  "模型（可选）": "Model (optional)",
  "provider/model，例如 opencode/glm-5.3-flash-free；留空使用 opencode 默认模型": "provider/model, e.g. opencode/glm-5.3-flash-free; leave empty for the opencode default",
  "向 Agent 提供 QxAI 工具": "Offer QxAI tools to the Agent",
  "通过插件把截图、桌面观察等只读工具以 qxai_ 前缀提供给 opencode": "Expose read-only tools such as screenshots and desktop observation to opencode with the qxai_ prefix",
  "命令模板": "Command template",
  "例如：my-agent --prompt {prompt}；也可以用 {promptFile} 传入临时文件路径": "e.g. my-agent --prompt {prompt}; {promptFile} passes a temporary file path",
  "工作目录（可选）": "Working directory (optional)",
  "Agent 启动时的工作目录；留空使用 Windows 桌面文件夹": "Working directory for the Agent; leave empty to use the Windows Desktop folder",
  "已就绪": "Ready",
  "正在启动…": "Starting…",
  "未启动": "Not started",
  "重启": "Restart",
  "尚未读取状态": "Status not read yet",
  "日志": "Logs",
  "QxAI 工具（MCP 自动注册 / 可选插件）": "QxAI tools (MCP auto-registration / optional plugin)",
  "opencode 启动后，QxAI 会自动通过 MCP 把截图、桌面观察工具注册为名为": "After opencode starts, QxAI registers screenshot and desktop-observation tools over MCP as a tool server named",
  "的工具服务器，工具名统一带": ". Every tool name carries the",
  "前缀。Agent 只会调用明确带前缀的工具，不会把 QxAI 工具名误认为它自己的内置工具。下面的插件是备用方式（自动注册不可用时才需要安装）。": " prefix, and the Agent calls only explicitly prefixed tools, so it never mistakes QxAI tools for its own built-ins. The plugin below is a fallback, needed only when automatic registration is unavailable.",
  "生成备用插件": "Generate fallback plugin",
  "复制安装命令": "Copy install command",
  "选择 opencode 并保存后，这里会生成动态路径的安装命令": "Choose opencode and save; an install command with a dynamic path appears here",
  "通常不需要安装插件：QxAI 会自动注册 MCP 工具。若你确实需要手动插件，把上面的命令发给 opencode（或在终端运行）即可；命令中的路径由 QxAI 在当前电脑上动态生成，二次分发后不会指向开发者的目录。QxAI 只暴露自动执行的只读工具，不暴露点击、输入等需要逐次确认的电脑控制工具。": "You normally do not need the plugin: QxAI registers its MCP tools automatically. If you do want the manual plugin, send the command above to opencode (or run it in a terminal). The path in the command is generated on this computer, so a redistributed copy will not point at the developer's folder. QxAI exposes only read-only tools; clicks and typing still require approval each time.",

  // MCP settings
  "连接中": "Connecting",
  "就绪": "Ready",
  "失败": "Failed",
  "已停用": "Disabled",
  "启动命令不能为空": "Command is required",
  "已保存，MCP 服务器正在重启": "Saved; MCP server is restarting",
  "{name} 已存在，请在编辑中检查配置": "{name} already exists; check it in the editor",
  "已添加 {name}，请在环境变量中填写 API Key": "Added {name}; fill in the API key under environment variables",
  "已添加 {name}，正在连接": "Added {name}; connecting",
  "添加 MCP 服务器": "Add MCP server",
  "编辑：{name}": "Edit: {name}",
  "返回列表": "Back to list",
  "名称": "Name",
  "用于区分服务器": "Shown in the server list",
  "启动命令": "Command",
  "如 npx、node、python": "e.g. npx, node, python",
  "每行一个参数": "One argument per line",
  "环境变量": "Environment variables",
  "每行 KEY=VALUE；API Key / Token 会使用系统加密保存": "One KEY=VALUE per line; API keys and tokens are encrypted",
  "工作目录": "Working directory",
  "留空则使用 Windows 桌面文件夹": "Leave empty to use the Windows Desktop folder",
  "启用此服务器": "Enable this server",
  "保存后立即连接并发现工具": "Connect and discover tools immediately after saving",
  "保存": "Save",
  "MCP 服务器": "MCP servers",
  "为 AI 提供电脑操作与网络搜索工具（stdio）": "Computer-control and web-search tools for the AI (stdio)",
  "添加服务器": "Add server",
  "推荐 · 网络搜索": "RECOMMENDED · WEB SEARCH",
  "第三方开源 MCP，在本机通过 npx 运行": "Third-party open-source MCP, run locally through npx",
  "需要 Key": "Key required",
  "无需 Key": "No key needed",
  "无需 Key 的服务开箱可用。需要 Key 的服务添加后会自动打开编辑，请在环境变量中填写对应 Key；保存时会使用系统加密。": "Services without a key work out of the box. Adding one that needs a key opens the editor so you can fill it in under environment variables; it is encrypted when saved.",
  "还没有配置 MCP 服务器。": "No MCP servers configured yet.",
  "{n} 个工具": "{n} tools",
  "已发现工具": "Discovered tools",
  "百度搜索": "Baidu Search",
  "中文网页搜索与网页抓取，无需 API Key": "Chinese web search and page fetch; no API key",
  "网页搜索与内容抓取，无需 API Key": "Web search and content fetch; no API key",
  "DuckDuckGo 增强": "DuckDuckGo Advanced",
  "搜索、新闻、图片、视频与网页抓取，无需 API Key": "Search, news, images, video, and page fetch; no API key",
  "高质量英文搜索，需要在环境变量填写 BRAVE_API_KEY": "High-quality English search; set BRAVE_API_KEY in the environment",
  "面向 AI 的搜索与抓取，需要在环境变量填写 TAVILY_API_KEY": "Search and fetch built for AI; set TAVILY_API_KEY in the environment",
  "浏览器沙箱": "Browser sandbox",
  "微软官方 Playwright MCP：独立无头浏览器，可搜索、打开网页、点击并读取页面": "Microsoft's Playwright MCP: an isolated headless browser that can search, open, click, and read pages",
  "语义搜索与网页抓取，需要在环境变量填写 EXA_API_KEY": "Semantic search and page fetch; set EXA_API_KEY in the environment",

  // Capture, code blocks, run bar
  "代码": "Code",
  "复制代码": "Copy code",
  "已选 {n} 处": "{n} selected",
  "拖动框选屏幕区域，可连续选择多处": "Drag to select a screen region; you can select several",
  "右键删除 · Enter 完成 · Esc 取消": "Right-click to delete · Enter to finish · Esc to cancel",
  "添加截图并打开批注": "Add screenshot and annotate",
  "批注": "Annotate",
  "第 {round}/{rounds} 轮 · 步骤 {step}/{steps}": "Round {round}/{rounds} · step {step}/{steps}",
  "切回工作桌面后继续": "Continues when you return to the work desktop",
  "自动化已暂停": "Automation paused",
  "QxAI 后台执行中": "QxAI running in background",
  "QxAI 正在执行": "QxAI is running",
  "正在中断…": "Stopping…",
  "在我的新桌面和运行任务的原桌面之间切换": "Switch between your new desktop and the original desktop running the task",
  "回工作桌面": "Back to work desktop",
  "去任务桌面": "Go to task desktop",
  "中断": "Stop",
  "发送失败": "Failed to send",
  "已拒绝": "Denied",

  // Settings shell
  "模型接口与电脑操作能力": "Model API and computer control",
  "电脑操作": "Computer",
  "通用": "General",
  "语言 / Language": "Language",
  "语言": "Language",
  "切换后界面会立即更新": "The interface updates immediately.",
  "中文": "中文",
  "English": "English",

  // General settings
  "外观": "Appearance",
  "秘书": "Secretary",
  "奶油白 · 焦糖 · 青绿": "Cream · caramel · teal",
  "简约": "Minimal",
  "奶油白 · 柔和暖色": "Cream · soft warm tones",
  "深空": "Deep space",
  "深黑 · 冰青 · 紫罗兰": "Black · ice cyan · violet",
  "粗犷": "Brutal",
  "黑白 · 粗线条 · 硬边": "Black & white · bold lines · hard edges",
  "唤起": "Summon",
  "全局热键": "Global hotkey",
  "Electron 加速键格式，例如 Alt+Q、Alt+Space、Control+Shift+Q": "Electron accelerator format, e.g. Alt+Q, Alt+Space, Control+Shift+Q",
  "应用": "Apply",
  "失焦时自动隐藏": "Hide when focus is lost",
  "点击窗口外的区域即收起，接近 Spotlight 的体验": "Click outside the window to hide it, like Spotlight.",
  "桌面上下文": "Desktop context",
  "告诉 AI 你所有虚拟桌面上的窗口": "Tell the AI about windows on every virtual desktop",
  "每次提问时附带所有虚拟桌面的窗口标题与资源管理器路径；AI 还可调用截图工具直接查看当前屏幕或指定窗口。请使用支持图片输入的模型": "Each request includes window titles and Explorer paths from every virtual desktop. The AI can also capture the screen or a window. Use a vision-capable model.",
  "电脑操作工具的工作目录默认是你的 Windows 桌面文件夹；文件操作会优先在那里进行。": "The computer tool works in your Windows desktop folder by default; file operations prefer that location.",
  "文件沙箱": "File sandbox",
  "允许 AI 使用文件沙箱": "Let the AI use a file sandbox",
  "需要反复修改或试验的文件，AI 会先复制到数据目录的 sandbox 文件夹再处理，原文件不会被弄乱；大文件、网络盘或需要就地生效的文件仍会直接处理。关闭后 AI 只能在原位置操作。": "Files that need repeated edits are copied to the sandbox first, so the originals stay intact. Large files, network drives and files that must change in place are edited directly. When off, the AI works only in place.",
  "启动与数据": "Startup & data",
  "开机自启": "Start with Windows",
  "打包安装后生效，登录 Windows 时自动运行 QxAI": "Takes effect after installation. Starts QxAI when you sign in to Windows.",
  "打开数据目录": "Open data folder",
  "配置文件、会话记录与 API Key（加密）": "Config, conversations and API keys (encrypted)",
  "关于": "About",
  "版本": "Version",
  "密钥加密": "Key encryption",
  "已启用系统加密": "System encryption enabled",
  "不可用，API Key 将以明文保存": "Unavailable. API keys will be stored in plain text.",
  "热键已更新为 {key}": "Hotkey updated to {key}",
  "已切换到{name}主题": "Switched to the {name} theme",
  "当前热键注册失败，可能与其他程序冲突，请换一个组合键。": "The hotkey could not be registered. Another app may be using it; try a different combination.",
  "通过 MCP 服务器提供，默认使用 desktop-commander": "Provided through an MCP server; desktop-commander by default",

  // Composer
  "任务执行中，可点击右侧停止…": "Running. Press stop on the right to interrupt…",
  "随便聊聊，或者问点什么…": "Chat, or ask me anything…",
  "说明一下这些文件/文件夹要做什么…（可留空直接发送）": "What should I do with these files? (optional)",
  "补充说明这张图片要做什么…（可留空直接发送）": "What should I do with this image? (optional)",
  "交代一件事，或直接问点什么": "Give me a task, or ask a question",
  "添加图片（也可以直接粘贴图片，或把文件/文件夹拖进来）": "Add images (paste an image, or drag files/folders in)",
  "停止任务": "Stop",
  "发送 (Enter)": "Send (Enter)",
  "对话模式": "Chat mode",
  "Say：可查看屏幕等只读信息，但不会修改电脑": "Say: read the screen and other read-only information, without changing the computer",
  "Do：可以调用工具、操作电脑": "Do: use tools and control the computer",
  "Alt+Q 隐藏 · Alt+W 截屏": "Alt+Q hide · Alt+W capture",
  "敏感操作会先征得你的同意": "Sensitive actions ask for your approval first",
  "最多添加 {n} 张图片": "Up to {n} images",
  "没有读取到可用的图片": "No usable images found",
  "最多附加 {n} 个文件/文件夹": "Up to {n} files/folders",
  "截图已添加，点铅笔或右键图片可以批注": "Screenshot added. Click the pencil or right-click the image to annotate.",
  "你": "You",
  "没有读取到可用的文件或图片": "No usable files or images found",
  "批注已应用": "Annotation applied",
  "附件 {n}": "Attachment {n}",
  "批注 / 编辑图片": "Annotate / edit image",
  "移除图片": "Remove image",
  "移除": "Remove",
  "思考": "Thinking",
  "思考等级": "Thinking level",
  "低": "Low",
  "中": "Medium",
  "高": "High",
  "更快，适合简单问题": "Faster, for simple questions",
  "平衡速度与推理": "Balanced speed and reasoning",
  "更充分，适合复杂任务": "More thorough, for complex tasks",
  "思考等级：{level}（{hint}）": "Thinking level: {level} ({hint})",

  // Common
  "返回": "Back",
  "确定": "OK",
  "运行": "Run",
  "开始执行": "Run flow",
  "正常操作": "Normal use",
  "API": "API",
  "Agent": "Agent"
}
const PATTERNS: Array<{ re: RegExp; to: (match: RegExpMatchArray) => string }> = [
  {
    re: /^(\d+) 个已保存操作流$/,
    to: (m) => `${m[1]} saved flow${m[1] === '1' ? '' : 's'}`
  },
  {
    re: /^(\d+) 个节点$/,
    to: (m) => `${m[1]} node${m[1] === '1' ? '' : 's'}`
  },
  {
    re: /^(\d+) 个结果$/,
    to: (m) => `${m[1]} result${m[1] === '1' ? '' : 's'}`
  },
  {
    re: /^(\d+) 个并行分支$/,
    to: (m) => `${m[1]} parallel branches`
  },
  {
    re: /^›? ?第 (\d+)\/(\d+) 轮 · 步骤 (\d+)\/(\d+)$/,
    to: (m) => `Round ${m[1]}/${m[2]} · Step ${m[3]}/${m[4]}`
  },
  {
    re: /^(\d+) 个工具$/,
    to: (m) => `${m[1]} tool${m[1] === '1' ? '' : 's'}`
  },
  {
    re: /^(\d+) 分钟前$/,
    to: (m) => `${m[1]} min ago`
  },
  {
    re: /^(\d+) 小时前$/,
    to: (m) => `${m[1]} hr ago`
  }
]

let activeLang: Lang = 'zh'

function withVars(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (match, key) => {
    const value = vars[key]
    return value === undefined ? match : String(value)
  })
}

export function translate(text: string, vars?: Record<string, string | number>): string {
  const input = withVars(text, vars)
  if (activeLang !== 'en') return input
  const direct = EN[input]
  if (direct) return direct
  for (const pattern of PATTERNS) {
    const match = input.match(pattern.re)
    if (match) return pattern.to(match)
  }
  return input
}

interface I18nValue {
  lang: Lang
  setLanguage: (next: Lang) => Promise<void>
  t: (text: string, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nValue>({
  lang: 'zh',
  setLanguage: async () => undefined,
  t: translate
})

function applyDocumentLang(lang: Lang): void {
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
  document.documentElement.dataset.lang = lang
}

export function I18nProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [lang, setLangState] = useState<Lang>('zh')

  const apply = useCallback((next: Lang) => {
    activeLang = next
    applyDocumentLang(next)
    setLangState(next)
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.qxai.config
      .get()
      .then((config) => {
        if (!cancelled) {
          const next: Lang = config.language === 'en' ? 'en' : 'zh'
          activeLang = next
          applyDocumentLang(next)
          setLangState(next)
        }
      })
      .catch(() => undefined)
    const off = window.qxai.config.onChanged((config) => {
      const next: Lang = config.language === 'en' ? 'en' : 'zh'
      activeLang = next
      applyDocumentLang(next)
      setLangState(next)
    })
    return () => {
      cancelled = true
      off()
    }
  }, [])

  const setLanguage = useCallback(
    async (next: Lang) => {
      apply(next)
      try {
        await window.qxai.config.save({ language: next })
      } catch {
        // Keep the optimistic state; the next config event will correct it.
      }
    },
    [apply]
  )

  const value = useMemo<I18nValue>(
    () => ({ lang, setLanguage, t: translate }),
    [lang, setLanguage]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  return useContext(I18nContext)
}

/** For helpers that live outside a component and run during render. */
export function t(text: string, vars?: Record<string, string | number>): string {
  return translate(text, vars)
}
