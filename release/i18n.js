/* QxAI Screen Control — release page language switch */
;(function () {
  const D = (zh, en) => ({ zh, en })

  const DICT = {
    'meta.title': D(
      'QxAI Screen Control — 把屏幕操作变成可复用的 AI 操作流',
      'QxAI Screen Control — Turn screen work into reusable AI operation flows'
    ),
    'meta.description': D(
      'QxAI Screen Control 是面向 Windows 的屏幕自动化工具：截屏、定位窗口、点击输入，用 AI 判断串起可复用的操作流。',
      'QxAI Screen Control is a screen automation tool for Windows: capture the screen, locate windows, click and type, and connect reusable operation flows with AI decisions.'
    ),

    'nav.home': D('QxAI Screen Control 首页', 'QxAI Screen Control home'),
    'nav.main': D('主导航', 'Main navigation'),
    'nav.features': D('两种流程', 'Two flows'),
    'nav.isolate': D('隔离运行', 'Isolation'),
    'nav.nodes': D('节点', 'Nodes'),
    'nav.safety': D('安全', 'Safety'),
    'nav.download': D('下载', 'Download'),

    'hero.title': D(
      '<span class="line"><span>把屏幕操作，</span></span><span class="line"><span>变成一条<em class="mark">可复用的</em></span></span><span class="line"><span>AI 操作流。</span></span>',
      '<span class="line"><span>Turn screen work</span></span><span class="line"><span>into a <em class="mark">reusable</em></span></span><span class="line"><span>AI workflow.</span></span>'
    ),
    'hero.lede': D(
      '不依赖 DOM，不写选择器，也不怕界面改版。它直接看屏幕、动鼠标、敲键盘；遇到需要判断的地方，再把这一步交给模型。',
      'No DOM. No selectors. No fear of redesigns. It looks at the screen, moves the mouse, and types — and hands the judgment calls to the model.'
    ),
    'hero.download': D('下载 Windows 版', 'Download for Windows'),
    'hero.how': D('看看怎么用', 'See how it works'),
    'hero.point1': D('0 个 DOM 依赖', 'No DOM dependency'),
    'hero.point2': D('10 种流程节点', '10 flow nodes'),
    'hero.point3': D('敏感操作逐次确认', 'Sensitive actions confirmed'),
    'hero.run': D('<i></i>运行', '<i></i>Run'),
    'hero.judgeHead': D(
      '<span class="node-dot amber"></span>AI 判断 <em>窗口</em>',
      '<span class="node-dot amber"></span>AI decision <em>window</em>'
    ),
    'hero.judgeText': D('今天已经填过日报了吗？', 'Report done today?'),
    'hero.yes': D('是', 'Yes'),
    'hero.no': D('否', 'No'),
    'hero.mouseHead': D(
      '<span class="node-dot cyan"></span>鼠标 <em>点击</em>',
      '<span class="node-dot cyan"></span>Mouse <em>click</em>'
    ),
    'hero.mouseText': D('打开「新建日报」', 'Open “New report”'),
    'hero.aiHead': D(
      '<span class="node-dot teal"></span>AI 填写 <em>输入框</em>',
      '<span class="node-dot teal"></span>AI fill <em>input</em>'
    ),
    'hero.aiText': D(
      '根据今天的屏幕内容，写一段 40 字的进展说明。',
      'Read the screen and write a note.'
    ),
    'hero.doneHead': D(
      '<span class="node-dot green"></span>完成 <em>保存</em>',
      '<span class="node-dot green"></span>Done <em>save</em>'
    ),
    'hero.doneText': D('Ctrl + S · 等待保存完成', 'Ctrl + S · wait for save'),
    'hero.log0': D('窗口 AI 正在读取界面…', 'Window AI is reading the screen…'),
    'hero.log1': D('AI 判断：今天还没填 → 打开新建', 'AI decision: not filled yet → open new'),
    'hero.log2': D('正在生成 40 字进展说明…', 'Writing a 40-character progress note…'),
    'hero.log3': D('等待保存完成…', 'Waiting for the save…'),
    'hero.logDone': D('完成 · 用时 6.2 秒', 'Done · 6.2 seconds'),
    'hero.caption': D(
      '<span>fig. 01</span> 一条日报流程：读取 → 判断 → 点击 → 撰写 → 保存',
      '<span>fig. 01</span> A daily-report flow: read → decide → click → write → save'
    ),
    'hero.scroll': D('向下滚动', 'Scroll down'),

    'note.label1': D('工作笔记 / 001', 'WORK NOTE / 001'),
    'note.text': D(
      '不追求全自动。把不确定的地方留给人，把重复的地方交给流程。',
      'Not chasing full automation. Leave uncertainty to people; give repetition to the flow.'
    ),
    'note.label2': D('工作笔记 / 002', 'WORK NOTE / 002'),
    'manifesto.p1': D(
      '很多“自动化”最后都变成了写脚本：元素定位、等待时间、异常分支、界面改版……维护成本比手动操作还高。',
      'Too much “automation” ends up as scripting: locators, waits, exception branches, redesigns… It costs more to maintain than doing the work by hand.'
    ),
    'manifesto.pivot': D('QxAI 换了一个思路。', 'QxAI takes a different approach.'),
    'manifesto.p2': D(
      '不写定位，不调等待。把一次操作拆成节点、连成流程，之后一键运行。',
      'No locators. No timing tweaks. Break an operation into nodes, connect them into a flow, and run it with one click.'
    ),

    'features.kicker': D('两种方式 · 同一种思路', 'TWO WAYS · ONE IDEA'),
    'features.title': D(
      '从固定表单，<br />到会思考的流程。',
      'From fixed forms<br />to flows that think.'
    ),
    'features.lede': D(
      '先用最简单的方式跑通，再把需要判断的步骤交给 AI。流程不是录屏，而是一张随时可改的图。',
      'Start with the simplest path, then hand the judgment calls to AI. A flow is not a screen recording; it is a diagram you can change at any time.'
    ),
    'features.screenTitle': D('客户信息', 'Customer info'),
    'features.name': D('姓名', 'Name'),
    'features.company': D('公司', 'Company'),
    'features.notes': D('备注', 'Notes'),
    'simple.index': D('01 / 简易操作流', '01 / SIMPLE FLOW'),
    'simple.title': D('Alt 点几下，<br />固定操作就能跑。', 'A few Alt-clicks<br />and fixed work runs.'),
    'simple.copy': D(
      '在屏幕上按 Alt 点击，放置「点击」或「AI 填写」节点。按顺序执行，适合每天重复的表单、菜单和录入。',
      'Hold Alt and click on screen to place Click or AI-fill nodes. They run in order — good for daily forms, menus, and data entry.'
    ),
    'simple.li1': D('任意坐标点击', 'Click any coordinate'),
    'simple.li2': D('AI 读取当前画面后填写', 'AI reads the screen, then fills'),
    'simple.li3': D('每步可设置等待与回车', 'Per-step wait and Enter'),
    'universal.index': D('02 / 全能操作流', '02 / UNIVERSAL FLOW'),
    'universal.title': D(
      '像搭积木一样，<br />搭一条会判断的流程。',
      'Build it like blocks:<br />a flow that decides.'
    ),
    'universal.copy': D(
      'ComfyUI 式连线画布。键鼠动作、AI 读取、判断分支、循环与并行，全部看得见、改得动。',
      'A ComfyUI-style node canvas. Keyboard and mouse actions, AI reading, decision branches, loops, and parallelism — all visible and editable.'
    ),
    'universal.li1': D('按键 / 输入 / 点击 / 拖动', 'Keys / typing / click / drag'),
    'universal.li2': D('窗口 AI、区域 AI、差异观察', 'Window AI, region AI, change watch'),
    'universal.li3': D('并行分支与冲突策略', 'Parallel branches and conflict policy'),
    'graph.1': D('<span>AI 判断</span>已登录？', '<span>AI decision</span>Logged in?'),
    'graph.2': D('<span>窗口 AI</span>读取列表', '<span>Window AI</span>Read list'),
    'graph.3': D('<span>鼠标</span>点击第一条', '<span>Mouse</span>Click first row'),
    'graph.4': D('<span>完成</span>保存并退出', '<span>Done</span>Save and exit'),

    'isolate.kicker': D('新 · 1.2.0', 'NEW · 1.2.0'),
    'isolate.title': D('你到新桌面，<br />任务留在原桌面。', 'You move to a new desktop.<br />The task stays on the old one.'),
    'isolate.lede': D(
      '勾选「后台隔离执行」，QxAI 把你切到「QxAI 工作区」，流程继续驱动原桌面的窗口。不移动鼠标、不抢焦点，你可以同时工作；只有你主动切到原桌面时才会暂停。',
      'Enable Background isolated execution and QxAI moves you to QxAI Workspace while the flow keeps driving windows on the original desktop. The cursor never moves and focus is never stolen, so you can keep working; it only pauses when you switch back yourself.'
    ),
    'isolate.index': D('后台隔离 / 随时中断', 'BACKGROUND ISOLATION / STOP ANYTIME'),
    'isolate.h3': D('换到新桌面，<br />自动化不暂停。', 'Switch desktops.<br />Automation keeps going.'),
    'isolate.copy': D(
      '点击、文字和截图都以窗口消息定向投递到运行开始时原桌面的目标窗口。流程照常执行，你的光标、焦点和前台窗口都不受影响。',
      'Clicks, text, and screenshots are delivered as window messages to the target window on the original desktop as it was when the run began. The flow proceeds normally; your cursor, focus, and foreground window are untouched.'
    ),
    'isolate.li1': D('切到 QxAI 工作区，流程在原桌面继续', 'Move to QxAI Workspace; the flow continues on the original desktop'),
    'isolate.li2': D('不移动鼠标、不抢前台焦点', 'No cursor movement, no stolen focus'),
    'isolate.li3': D('右下角可拖动置顶浮条：中断 / 切换桌面', 'Draggable always-on-top bar: stop / switch desktops'),
    'isolate.li4': D('流程结束自动回到原桌面', 'Returns you automatically when done'),
    'isolate.work': D('QxAI 工作区', 'QxAI Workspace'),
    'isolate.original': D('原桌面 · 后台执行', 'Original desktop · background'),
    'isolate.barTitle': D('QxAI 后台执行中', 'QxAI running in background'),
    'isolate.barStep': D('第 1/2 轮 · 步骤 3/5', 'Round 1/2 · step 3/5'),
    'isolate.go': D('去任务桌面', 'Go to task desktop'),
    'isolate.stop': D('中断', 'Stop'),
    'isolate.note': D(
      '两个桌面可随时用浮条切换；流程不会因为你在新桌面而暂停，只有你主动切到原桌面时才会暂停。',
      'Switch desktops anytime with the bar; the flow does not pause because you are on the new desktop, only when you switch back yourself.'
    ),

    'nodes.kicker': D('10 种节点 · 足够拆开任何界面操作', '10 NODES · ENOUGH TO BREAK DOWN ANY UI TASK'),
    'nodes.title': D('每一步，<br />都是一个可替换的零件。', 'Every step is<br />a replaceable part.'),
    'nodes.lede': D(
      '不再把所有逻辑塞进一段脚本。哪一步不稳，就换哪一步；哪一步需要判断，就把 AI 放进去。',
      'Stop stuffing every rule into one script. Replace the step that is flaky; put AI in the step that needs judgment.'
    ),
    'nodes.link': D('查看完整节点说明', 'Full node reference'),
    'nodes.1t': D('键盘按键', 'Key press'),
    'nodes.1s': D('Enter · Ctrl+S · 任意组合键', 'Enter · Ctrl+S · any shortcut'),
    'nodes.2t': D('输入文字', 'Type text'),
    'nodes.2s': D('固定文本，或来自上一步的结果', 'Fixed text, or output from a previous step'),
    'nodes.3t': D('鼠标操作', 'Mouse action'),
    'nodes.3s': D('左键 · 右键 · 拖动', 'Left · right · drag'),
    'nodes.4t': D('AI 撰写', 'AI writes'),
    'nodes.4s': D('看懂屏幕，再写进输入框', 'Reads the screen, then writes into the field'),
    'nodes.5t': D('AI 工具', 'AI tools'),
    'nodes.5s': D('调用 MCP 与内置工具', 'Call MCP and built-in tools'),
    'nodes.6t': D('AI 判断', 'AI decision'),
    'nodes.6s': D('根据画面选择分支', 'Choose a branch from the screen'),
    'nodes.7t': D('窗口 AI', 'Window AI'),
    'nodes.7s': D('只读取指定窗口', 'Read only the specified window'),
    'nodes.8t': D('区域 AI', 'Region AI'),
    'nodes.8s': D('只看屏幕上的一个矩形', 'Read one rectangle on screen'),
    'nodes.9t': D('差异观察', 'Change watch'),
    'nodes.9s': D('等界面真正发生变化', 'Wait for the UI to actually change'),
    'nodes.10t': D('并行分支', 'Parallel'),
    'nodes.10s': D('多条路径同时推进', 'Advance several paths at once'),

    'demo.kicker': D('运行起来是什么样', 'WHAT IT LOOKS LIKE RUNNING'),
    'demo.title': D('它会看，会等，<br />也会自己决定。', 'It looks. It waits.<br />It decides.'),
    'demo.replay': D('重播', 'Replay'),
    'demo.target': D('日报系统', 'Daily report'),
    'demo.targetTitle': D('本周进展', 'This week'),
    'demo.newReport': D('新建日报', 'New report'),
    'demo.saveReady': D('自动保存已开启', 'Auto-save on'),
    'demo.saveWait': D('等待保存…', 'Waiting to save…'),
    'demo.saveDone': D('已保存 09:31', 'Saved 09:31'),
    'demo.caption': D('屏幕就是流程的输入。', "The screen is the flow's input."),
    'demo.step1': D('窗口 AI', 'Window AI'),
    'demo.step1p': D('读取「日报系统」的当前状态', 'Read the current state of Daily report'),
    'demo.step2': D('AI 判断', 'AI decision'),
    'demo.step2p': D('今天是否已经填写过？', 'Has today been filled in?'),
    'demo.step3': D('鼠标点击', 'Mouse click'),
    'demo.step3p': D('点击「新建日报」', 'Click “New report”'),
    'demo.step4': D('AI 撰写', 'AI writes'),
    'demo.step4p': D('根据今天的工作内容写进展', "Write progress from today's work"),
    'demo.step5': D('差异观察', 'Change watch'),
    'demo.step5p': D('等待保存提示出现，流程结束', 'Wait for the saved state, then finish'),
    'demo.ready': D('准备运行…', 'Ready…'),
    'demo.status0': D('窗口 AI · 正在读取界面…', 'Window AI · reading the screen…'),
    'demo.status1': D('AI 判断 · 尚未填写，进入新建', 'AI decision · not filled yet, open new'),
    'demo.status2': D('鼠标 · 点击「新建日报」', 'Mouse · click “New report”'),
    'demo.status3': D('AI 撰写 · 根据今天的工作生成进展', "AI writes · progress from today's work"),
    'demo.status4': D('差异观察 · 等待保存完成', 'Change watch · waiting for the save'),
    'demo.status5': D('完成 · 日报已保存，流程结束', 'Done · report saved, flow finished'),

    'safety.kicker': D('它很强，但不会自作主张', 'POWERFUL, BUT NEVER PRESUMPTUOUS'),
    'safety.title': D('该自动的自动，<br />该问你的会问。', 'Automatic where it should be.<br />Ask where it must.'),
    'safety.lede': D(
      '截屏和读取窗口可以直接执行。点击、输入、按键会改变电脑状态，默认逐次请求你的确认，也可以对当前会话选择「始终允许」。',
      'Screenshots and window reads run directly. Clicks, typing, and key presses change computer state, so they ask for your confirmation each time by default; you can choose “Always allow” for the current session.'
    ),
    'safety.1t': D('只读自动执行', 'Read-only runs automatically'),
    'safety.1p': D('截图、窗口列表、沙箱查看不会打扰你。', 'Screenshots, window lists, and sandbox views never interrupt you.'),
    'safety.2t': D('敏感操作逐次确认', 'Sensitive actions ask every time'),
    'safety.2p': D('鼠标、键盘和拖动都需要明确授权。', 'Mouse, keyboard, and drag all need explicit approval.'),
    'safety.3t': D('随时中止', 'Stop anytime'),
    'safety.3p': D(
      '流程运行中可以立刻停下，之后由你决定怎么收尾。',
      'Stop a running flow immediately; you decide what happens next.'
    ),
    'approval.title': D('需要你的确认', 'Your approval is needed'),
    'approval.sub': D('agent_click · 点击鼠标', 'agent_click · mouse click'),
    'approval.position': D('位置', 'Position'),
    'approval.action': D('次数', 'Action'),
    'approval.actionVal': D('单击 · 左键', 'Single · left'),
    'approval.flow': D('流程', 'Flow'),
    'approval.allow': D('允许一次', 'Allow once'),
    'approval.allowed': D('已允许 ✓', 'Allowed ✓'),
    'approval.deny': D('拒绝', 'Deny'),
    'approval.foot': D(
      '敏感操作会先隐藏悬浮窗，执行后再恢复。',
      'Sensitive actions hide the floating window first and restore it afterwards.'
    ),

    'download.kicker': D('下载 · v1.2.0', 'DOWNLOAD · v1.2.0'),
    'download.title': D('把重复的操作<br />交给一条流程。', 'Give repetitive work<br />to a flow.'),
    'download.lede': D(
      'Windows 10 / 11 · x64 · 安装版与便携版内容一致。安装包与校验值通过 GitHub Release 发布。',
      'Windows 10 / 11 · x64 · Installer and portable contain the same app. Builds and checksums are published on GitHub Releases.'
    ),
    'download.recommended': D('推荐', 'RECOMMENDED'),
    'download.installer': D('安装版', 'Installer'),
    'download.installerCopy': D(
      '标准安装，创建开始菜单与桌面快捷方式，支持开机自启。',
      'Standard install with Start-menu and desktop shortcuts, plus launch at login.'
    ),
    'download.portableKind': D('便携', 'PORTABLE'),
    'download.portable': D('便携版', 'Portable'),
    'download.portableCopy': D(
      '单个 exe，无需安装。适合放在 U 盘或临时机器上使用。',
      'One exe, no installation. Good for a USB drive or a temporary machine.'
    ),
    'download.meta': D('exe · 约 113 MiB', 'exe · about 113 MiB'),
    'download.cta': D('下载', 'Download'),
    'download.all': D('所有版本与更新记录', 'All versions and release notes'),
    'download.checksums': D('SHA-256 校验值', 'SHA-256 checksums'),

    'footer.tagline': D(
      '把屏幕操作，变成可复用的 AI 操作流。',
      'Turn screen work into reusable AI operation flows.'
    ),
    'footer.note': D(
      '© 2026 Qxii2027 · 屏幕自动化有风险，请只在授权的电脑与账号上使用。',
      '© 2026 Qxii2027 · Screen automation carries risk. Use it only on computers and accounts you are authorized to control.'
    )
  }

  // [selector, key, mode] — mode: text (default), last, html
  const BINDINGS = [
    ['.brand', 'nav.home', 'attr:aria-label'],
    ['.nav-links', 'nav.main', 'attr:aria-label'],
    ['.nav-links a[href="#features"]', 'nav.features'],
    ['.nav-links a[href="#isolate"]', 'nav.isolate'],
    ['.nav-links a[href="#nodes"]', 'nav.nodes'],
    ['.nav-links a[href="#safety"]', 'nav.safety'],
    ['.nav-links a[href="#download"]', 'nav.download'],
    ['.nav-actions .btn-small', 'nav.download'],

    ['.hero h1', 'hero.title', 'html'],
    ['.hero .lede', 'hero.lede'],
    ['#heroDownload', 'hero.download', 'last'],
    ['.hero .btn-ghost', 'hero.how', 'last'],
    ['.hero-points li:nth-child(1)', 'hero.point1', 'last'],
    ['.hero-points li:nth-child(2)', 'hero.point2', 'last'],
    ['.hero-points li:nth-child(3)', 'hero.point3', 'last'],
    ['.canvas-run', 'hero.run', 'html'],
    ['.node-judge header', 'hero.judgeHead', 'html'],
    ['.node-judge > p', 'hero.judgeText'],
    ['.node-judge .node-tags span:nth-child(1)', 'hero.yes'],
    ['.node-judge .node-tags span:nth-child(2)', 'hero.no'],
    ['.node-mouse header', 'hero.mouseHead', 'html'],
    ['.node-mouse > p', 'hero.mouseText'],
    ['.node-ai header', 'hero.aiHead', 'html'],
    ['.node-ai > p', 'hero.aiText'],
    ['.node-done header', 'hero.doneHead', 'html'],
    ['.node-done > p', 'hero.doneText'],
    ['#heroLog .log-text', 'hero.log0'],
    ['.stage-caption', 'hero.caption', 'html'],
    ['.scroll-cue', 'hero.scroll', 'last'],

    ['.note-strip .note-label', 'note.label1'],
    ['.note-strip p', 'note.text'],
    ['.manifesto .note-label', 'note.label2'],
    ['.manifesto-copy > p:nth-child(1)', 'manifesto.p1'],
    ['.manifesto-copy .manifesto-pivot', 'manifesto.pivot'],
    ['.manifesto-copy > p:nth-child(3)', 'manifesto.p2'],

    ['#features .kicker', 'features.kicker'],
    ['#features .section-head h2', 'features.title', 'html'],
    ['#features .section-lede', 'features.lede'],
    ['.simple-visual .screen-bar span', 'features.screenTitle'],
    ['.simple-visual label:nth-of-type(1)', 'features.name'],
    ['.simple-visual label:nth-of-type(2)', 'features.company'],
    ['.simple-visual label:nth-of-type(3)', 'features.notes'],
    ['#features .feature-card:nth-child(1) .feature-index', 'simple.index'],
    ['#features .feature-card:nth-child(1) h3', 'simple.title', 'html'],
    ['#features .feature-card:nth-child(1) .feature-copy > p:not(.feature-index)', 'simple.copy'],
    ['#features .feature-card:nth-child(1) li:nth-child(1)', 'simple.li1'],
    ['#features .feature-card:nth-child(1) li:nth-child(2)', 'simple.li2'],
    ['#features .feature-card:nth-child(1) li:nth-child(3)', 'simple.li3'],
    ['.feature-card-wide .feature-index', 'universal.index'],
    ['.feature-card-wide h3', 'universal.title', 'html'],
    ['.feature-card-wide .feature-copy > p:not(.feature-index)', 'universal.copy'],
    ['.feature-card-wide li:nth-child(1)', 'universal.li1'],
    ['.feature-card-wide li:nth-child(2)', 'universal.li2'],
    ['.feature-card-wide li:nth-child(3)', 'universal.li3'],
    ['.g-node.g-1', 'graph.1', 'html'],
    ['.g-node.g-2', 'graph.2', 'html'],
    ['.g-node.g-3', 'graph.3', 'html'],
    ['.g-node.g-4', 'graph.4', 'html'],

    ['#isolate .kicker', 'isolate.kicker'],
    ['#isolate .section-head h2', 'isolate.title', 'html'],
    ['#isolate .section-lede', 'isolate.lede'],
    ['.isolate-card .feature-index', 'isolate.index'],
    ['.isolate-card .feature-copy h3', 'isolate.h3', 'html'],
    ['.isolate-card .feature-copy > p:not(.feature-index)', 'isolate.copy'],
    ['.isolate-card .feature-copy li:nth-child(1)', 'isolate.li1'],
    ['.isolate-card .feature-copy li:nth-child(2)', 'isolate.li2'],
    ['.isolate-card .feature-copy li:nth-child(3)', 'isolate.li3'],
    ['.isolate-card .feature-copy li:nth-child(4)', 'isolate.li4'],
    ['.iso-desk:not(.is-task) .iso-label', 'isolate.work'],
    ['.iso-desk.is-task .iso-label', 'isolate.original'],
    ['.iso-bar-copy strong', 'isolate.barTitle'],
    ['.iso-bar-copy span', 'isolate.barStep'],
    ['.iso-btn:not(.is-danger)', 'isolate.go'],
    ['.iso-btn.is-danger', 'isolate.stop'],
    ['.iso-note', 'isolate.note'],

    ['#nodes .kicker', 'nodes.kicker'],
    ['#nodes h2', 'nodes.title', 'html'],
    ['#nodes .section-lede', 'nodes.lede'],
    ['#nodes .text-link', 'nodes.link', 'last'],
    ['#nodeGrid li:nth-child(1) strong', 'nodes.1t'],
    ['#nodeGrid li:nth-child(1) span', 'nodes.1s'],
    ['#nodeGrid li:nth-child(2) strong', 'nodes.2t'],
    ['#nodeGrid li:nth-child(2) span', 'nodes.2s'],
    ['#nodeGrid li:nth-child(3) strong', 'nodes.3t'],
    ['#nodeGrid li:nth-child(3) span', 'nodes.3s'],
    ['#nodeGrid li:nth-child(4) strong', 'nodes.4t'],
    ['#nodeGrid li:nth-child(4) span', 'nodes.4s'],
    ['#nodeGrid li:nth-child(5) strong', 'nodes.5t'],
    ['#nodeGrid li:nth-child(5) span', 'nodes.5s'],
    ['#nodeGrid li:nth-child(6) strong', 'nodes.6t'],
    ['#nodeGrid li:nth-child(6) span', 'nodes.6s'],
    ['#nodeGrid li:nth-child(7) strong', 'nodes.7t'],
    ['#nodeGrid li:nth-child(7) span', 'nodes.7s'],
    ['#nodeGrid li:nth-child(8) strong', 'nodes.8t'],
    ['#nodeGrid li:nth-child(8) span', 'nodes.8s'],
    ['#nodeGrid li:nth-child(9) strong', 'nodes.9t'],
    ['#nodeGrid li:nth-child(9) span', 'nodes.9s'],
    ['#nodeGrid li:nth-child(10) strong', 'nodes.10t'],
    ['#nodeGrid li:nth-child(10) span', 'nodes.10s'],

    ['#demo .kicker', 'demo.kicker'],
    ['#demo .demo-head h2', 'demo.title', 'html'],
    ['#replay', 'demo.replay', 'last'],
    ['.target-bar span', 'demo.target'],
    ['.target-title', 'demo.targetTitle'],
    ['.fake-btn', 'demo.newReport'],
    ['#saveLabel', 'demo.saveReady'],
    ['.demo-caption', 'demo.caption'],
    ['#demoSteps li:nth-child(1) strong', 'demo.step1'],
    ['#demoSteps li:nth-child(1) p', 'demo.step1p'],
    ['#demoSteps li:nth-child(2) strong', 'demo.step2'],
    ['#demoSteps li:nth-child(2) p', 'demo.step2p'],
    ['#demoSteps li:nth-child(3) strong', 'demo.step3'],
    ['#demoSteps li:nth-child(3) p', 'demo.step3p'],
    ['#demoSteps li:nth-child(4) strong', 'demo.step4'],
    ['#demoSteps li:nth-child(4) p', 'demo.step4p'],
    ['#demoSteps li:nth-child(5) strong', 'demo.step5'],
    ['#demoSteps li:nth-child(5) p', 'demo.step5p'],
    ['#demoStatus', 'demo.ready'],

    ['#safety .kicker', 'safety.kicker'],
    ['#safety .safety-copy h2', 'safety.title', 'html'],
    ['#safety .safety-copy .section-lede', 'safety.lede'],
    ['.safety-list li:nth-child(1) strong', 'safety.1t'],
    ['.safety-list li:nth-child(1) p', 'safety.1p'],
    ['.safety-list li:nth-child(2) strong', 'safety.2t'],
    ['.safety-list li:nth-child(2) p', 'safety.2p'],
    ['.safety-list li:nth-child(3) strong', 'safety.3t'],
    ['.safety-list li:nth-child(3) p', 'safety.3p'],
    ['.approval-head strong', 'approval.title'],
    ['.approval-head div span', 'approval.sub'],
    ['.approval-row:nth-child(1) span', 'approval.position'],
    ['.approval-row:nth-child(2) span', 'approval.action'],
    ['.approval-row:nth-child(2) code', 'approval.actionVal'],
    ['.approval-row:nth-child(3) span', 'approval.flow'],
    ['#approveBtn', 'approval.allow'],
    ['.approval-actions .deny', 'approval.deny'],
    ['.approval-foot', 'approval.foot'],

    ['#download .kicker', 'download.kicker'],
    ['#download .download-head h2', 'download.title', 'html'],
    ['#download .download-head .section-lede', 'download.lede'],
    ['.download-card.is-primary .download-kind', 'download.recommended'],
    ['.download-card.is-primary h3', 'download.installer'],
    ['.download-card.is-primary p', 'download.installerCopy'],
    ['.download-card.is-primary .download-meta span:first-child', 'download.meta'],
    ['.download-card.is-primary .download-cta', 'download.cta', 'last'],
    ['.download-card:not(.is-primary) .download-kind', 'download.portableKind'],
    ['.download-card:not(.is-primary) h3', 'download.portable'],
    ['.download-card:not(.is-primary) p', 'download.portableCopy'],
    ['.download-card:not(.is-primary) .download-meta span:first-child', 'download.meta'],
    ['.download-card:not(.is-primary) .download-cta', 'download.cta', 'last'],
    ['.download-foot .text-link', 'download.all', 'last'],
    ['.checksums summary', 'download.checksums'],
    ['.footer-brand span', 'footer.tagline'],
    ['.footer-note', 'footer.note']
  ]

  const root = document.documentElement
  const params = new URLSearchParams(window.location.search)
  const stored = window.localStorage.getItem('qxai-lang')
  const preferred =
    params.get('lang') ||
    stored ||
    (navigator.language && navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en')
  let lang = preferred === 'en' ? 'en' : 'zh'

  function t(key) {
    const entry = DICT[key]
    if (!entry) return key
    return entry[lang] || entry.zh
  }

  function setNode(el, value, mode) {
    if (mode === 'html') {
      el.innerHTML = value
      return
    }
    if (mode === 'last') {
      const nodes = Array.from(el.childNodes)
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const node = nodes[i]
        if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
          node.textContent = value
          return
        }
      }
      el.appendChild(document.createTextNode(value))
      return
    }
    el.textContent = value
  }

  function apply() {
    root.lang = lang === 'zh' ? 'zh-CN' : 'en'
    root.dataset.lang = lang

    document.title = t('meta.title')
    const description = document.querySelector('meta[name="description"]')
    if (description) description.setAttribute('content', t('meta.description'))
    const ogTitle = document.querySelector('meta[property="og:title"]')
    if (ogTitle) ogTitle.setAttribute('content', t('meta.title'))
    const ogDescription = document.querySelector('meta[property="og:description"]')
    if (ogDescription) ogDescription.setAttribute('content', t('meta.description'))
    const ogLocale = document.querySelector('meta[property="og:locale"]')
    if (ogLocale) ogLocale.setAttribute('content', lang === 'zh' ? 'zh_CN' : 'en_US')

    BINDINGS.forEach(([selector, key, mode]) => {
      const value = t(key)
      document.querySelectorAll(selector).forEach((el) => {
        if (mode && mode.startsWith('attr:')) {
          el.setAttribute(mode.slice(5), value)
        } else {
          setNode(el, value, mode)
        }
      })
    })

    const toggle = document.getElementById('langToggle')
    if (toggle) {
      toggle.textContent = lang === 'zh' ? 'EN' : '中文'
      toggle.setAttribute(
        'aria-label',
        lang === 'zh' ? 'Switch to English' : '切换到中文'
      )
    }

    document.dispatchEvent(new CustomEvent('qxai:lang', { detail: { lang } }))
  }

  function setLang(next, persist = true) {
    lang = next === 'en' ? 'en' : 'zh'
    if (persist) {
      try {
        window.localStorage.setItem('qxai-lang', lang)
      } catch {
        /* private mode */
      }
      const url = new URL(window.location.href)
      url.searchParams.set('lang', lang)
      window.history.replaceState(null, '', url)
    }
    apply()
  }

  window.QXAI_I18N = {
    t,
    get lang() {
      return lang
    },
    setLang,
    apply
  }

  const toggle = document.getElementById('langToggle')
  if (toggle) {
    toggle.addEventListener('click', () => setLang(lang === 'zh' ? 'en' : 'zh'))
  }

  apply()
})()
