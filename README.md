# Ptnook 聊天室 — Orca 侧栏插件

在 Orca 右侧栏加一个「活动日志」面板，用来连接自建的 [Ptnook](https://github.com/LynPtl/Ptnook) 即时聊天室。界面只借用 Orca 自己的主题变量，深浅色自动跟随，外观像一条普通活动列表。

## 功能

- 面板首次打开时填：服务器地址（默认 `http://101.200.130.139:8089`）、房间名、昵称（留空显示「访客」），连接后保存到插件本地存储；右上角「设置」可改房间或断开。
- 聊天顶部「转到网页」用系统默认浏览器直接打开当前房间：`<web_base>/?room=<房间>&nick=<昵称>`。`web_base` 取自保存的服务器地址（`ws://`→`http://`、`wss://`→`https://`，保留反向代理基础路径，去掉末尾斜杠），网页端按 `room`/`nick` 预填并自动进房。首次对某个主机打开时 Orca 会弹窗确认是否允许（`shell.openExternal`，不需要额外能力声明）。
- 实时收发文字消息（WebSocket），显示在线人数与连接状态；断线自动重连（0.5s 起，最长 8s）。
- 支持 Ptnook 的轻量 Markdown：粗体、斜体、行内代码、删除线、链接、标题、列表、引用、分割线、代码块。消息里的外部链接点击后用系统浏览器打开。
- 回车发送，Shift+回车换行；滚离底部时新消息不打断阅读，显示「新消息 ↓」按钮。

## 安装

需要 Orca ≥ 1.4.246，并打开插件功能（Settings → Plugins）。

```sh
orca plugin install LynPtl/orca-ptnook-chat --json
```

插件以 `trusted-worker` 运行（连接聊天室需要 worker 进程里的 WebSocket，面板本身不联网），申请的能力只有 `storage:own`（保存服务器/房间/昵称）。首次安装会返回 `approval_required`，用命令里给的 `--approve <fingerprint>` 再执行一次即可。

安装后在侧栏打开「活动日志」面板，或在命令行：

```sh
orca plugin open LynPtl.ptnook-chat --panel chat
```

（插件键前缀是发布者名，GitHub 仓库安装时为 `lynptl.ptnook-chat`，实际以 `orca plugin list` 为准。）

## 使用

1. 打开面板，填服务器（默认 `http://101.200.130.139:8089`）、房间名、昵称，点「连接」。
2. 房间名就是口令：知道房间名的人进同一个房间；房间无人 30 分钟后服务端清掉最近 50 条历史。
3. 面板里发的是普通聊天文字；`/ddz`、`/poker` 只能当文字发出，看不到牌桌 UI。

## 已知限制

- 别人发的图片消息（`![](/img/<id>)`）显示为 `[图片]` 占位，不加载外部图片（沙箱面板无网络访问）。
- 游戏帧（`ddz_*`、`poker_*`）忽略，只显示错误提示为系统消息。
- 面板展示最近 100 条消息。

## 开发

```sh
orca plugin validate . --json
npx tsc -p .
orca plugin test . --json
orca plugin dev load . --json     # 开发加载（需要批准）
orca plugin dev request local.ptnook-chat chat.configure --data '{"server":"http://101.200.130.139:8089","room":"<room>","nick":"<nick>"}'
orca plugin shot local.ptnook-chat --panel chat --width 340 --json
```

协议细节见 [Ptnook](https://github.com/LynPtl/Ptnook)：WebSocket `ws://<host>/room/<room>?nick=<nick>`，服务端推送 `history` / `chat` / `system` / `presence` 帧，客户端发送 `{"type":"chat","text":"..."}`。

## 结构

- `orca-plugin.json` — 插件清单，`trusted-worker`，面板 `chat` /「活动日志」
- `src/worker.ts` — WebSocket 连接、重连、消息缓冲、长轮询与请求处理
- `src/protocol.ts` — 面板 ↔ worker 请求与事件类型
- `src/panel.html` / `panel.css` / `panel.js` — 面板页面
- `src/web-url.js` — 由服务器/房间/昵称生成 Ptnook 网页房间地址
- `src/markdown.js` — 来自 Ptnook 的轻量 Markdown 渲染
- `src/*.test.ts` — 单元测试
