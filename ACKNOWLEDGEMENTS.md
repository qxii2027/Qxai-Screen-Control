# QxAI Screen Control 鸣谢 / Acknowledgements

QxAI Screen Control 能运行起来，依靠的是下面这些开源项目与开放规范。感谢所有作者与维护者。

> 说明：MCP 服务器是通过 `npx` 在**独立进程**中启动的外部程序，不随本项目一起打包；它们各自的许可与隐私政策由对应项目负责。

## 应用运行时与界面

| 项目 | 用途 | 许可 | 链接 |
| --- | --- | --- | --- |
| Electron | 桌面应用运行时（内含 Chromium 与 Node.js） | MIT | https://github.com/electron/electron |
| Chromium | Electron 使用的浏览器内核 | BSD 3-Clause 等 | https://www.chromium.org |
| Node.js | Electron 内置的 JavaScript 运行时 | MIT | https://nodejs.org |
| React / React DOM | 界面框架 | MIT | https://github.com/facebook/react |
| GSAP / @gsap/react | 界面与窗口动效 | GSAP Standard License（免费使用，非 OSI 开源） | https://gsap.com/standard-license |
| @modelcontextprotocol/sdk | MCP 客户端与 stdio 传输 | MIT | https://github.com/modelcontextprotocol/typescript-sdk |
| react-markdown | 渲染模型返回的 Markdown | MIT | https://github.com/remarkjs/react-markdown |
| remark-gfm | Markdown 表格、任务列表等 GFM 语法 | MIT | https://github.com/remarkjs/remark-gfm |
| unified / remark / micromark 生态 | Markdown 解析（上述包的依赖） | MIT | https://github.com/remarkjs |
| MScholtes/VirtualDesktop v1.21 | 操作流「在新桌面执行」的 Windows 虚拟桌面封装；随包分发裁剪编译的 `VirtualDesktop.exe`，并新增 `/Watch` 命令 | MIT | https://github.com/MScholtes/VirtualDesktop |

## 工具集成（通过 MCP 启动的外部服务）

| 项目 | 用途 | 许可 | 链接 |
| --- | --- | --- | --- |
| Desktop Commander | 终端、文件、进程、文档处理（默认启用） | MIT | https://github.com/wonderwhy-er/DesktopCommanderMCP |
| baidu-search-mcp | 百度网页搜索与抓取（默认启用） | MIT | https://www.npmjs.com/package/baidu-search-mcp |
| duckduckgo-websearch | DuckDuckGo 搜索 | MIT | https://www.npmjs.com/package/duckduckgo-websearch |
| ddg-search-mcp | DuckDuckGo 搜索/新闻/图片/视频 | MIT | https://www.npmjs.com/package/ddg-search-mcp |
| @modelcontextprotocol/server-brave-search | Brave Search | MIT | https://github.com/modelcontextprotocol/servers |
| tavily-mcp | Tavily 搜索与抓取 | MIT | https://www.npmjs.com/package/tavily-mcp |
| exa-mcp-server | Exa 语义搜索 | MIT | https://www.npmjs.com/package/exa-mcp-server |
| @playwright/mcp（浏览器沙箱） | 无头浏览器操作 | Apache-2.0 | https://github.com/microsoft/playwright-mcp |
| Playwright | 浏览器自动化内核 | Apache-2.0 | https://github.com/microsoft/playwright |
| Model Context Protocol | MCP 协议与规范 | 开放规范；SDK 为 MIT | https://modelcontextprotocol.io |

## 开发与构建

| 项目 | 用途 | 许可 | 链接 |
| --- | --- | --- | --- |
| TypeScript | 类型系统与编译 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| Vite | 开发服务器与打包 | MIT | https://github.com/vitejs/vite |
| Vitest | 单元/集成测试 | MIT | https://github.com/vitest-dev/vitest |
| electron-vite | Electron + Vite 构建 | MIT | https://github.com/alex8088/electron-vite |
| electron-builder | Windows 安装包与便携版 | MIT | https://github.com/electron-userland/electron-builder |
| @vitejs/plugin-react | React 的 Vite 插件 | MIT | https://github.com/vitejs/vite-plugin-react |

完整的传递依赖清单与版本锁定见仓库根目录的 `package-lock.json`；每个包的许可声明保留在 `node_modules/<包名>/LICENSE` 中。

## 视觉素材

| 素材 | 来源 | 说明 |
| --- | --- | --- |
| 应用图标、托盘图标 | 使用本地 StarSea（Qwen-Image）生成 | 深蓝底 + 青色光标与流程节点 |
| 界面插画与头像 | 使用本地 StarSea（SDXL）生成 | SDXL 基础模型：CreativeML Open RAIL++-M |

## 特别感谢

- **Anthropic** 与 MCP 社区提供了协议、SDK 以及本项目的默认工具生态。
- **Electron、React、Vite** 以及所有依赖的作者，让桌面应用的开发可以专注于产品本身。
- **Desktop Commander**、**baidu-search-mcp** 等 MCP 服务器作者，让 AI 能够安全地访问终端、文件与搜索。

如果你认为名单中遗漏了某个项目，或某处署名/许可需要更正，请提交 issue 或直接修改本文件。
