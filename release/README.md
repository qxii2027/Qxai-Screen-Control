# 发布页 / Release site

QxAI Screen Control 的静态发布页。纯 HTML + CSS + GSAP，无构建步骤，下载按钮指向 GitHub Release 中的安装包。

## Cloudflare Pages

连接 `Qxii2027/Qxai-Screen-Control` 仓库后这样配置：

| 设置 | 值 |
| --- | --- |
| Framework preset | None |
| Build command | 留空 |
| Build output directory | `release` |
| Root directory | `/` |

之后每次推送到 `main` 都会自动发布。也可以用 Wrangler 直接上传：

```powershell
npx wrangler pages deploy release --project-name qxai-screen-control
```

## 本地预览

```powershell
python -m http.server 8080 -d release
```

打开 http://localhost:8080。

## 发布新版本时

更新 `index.html` 中以下内容：

1. 顶部 `v1.0.0` 徽标与下载区的版本号；
2. 两个下载卡片的 Release 资源链接（`releases/download/vX.Y.Z/...`）；
3. `SHA-256 校验值` 区块；
4. 如文件名变化，同时更新链接中的文件名。

## 文件

- `index.html` — 页面结构与文案
- `styles.css` — 视觉样式与响应式布局
- `main.js` — GSAP 入场、滚动揭示、流程演示与交互
- `vendor/` — GSAP 与 ScrollTrigger（本地托管，无外部请求）
- `assets/` — 应用图标
- `_headers` — Cloudflare Pages 的缓存与安全响应头
