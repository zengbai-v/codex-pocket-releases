# Codex Pocket | 公开试用版

**v3.5.0-rc.12** · Windows x64 / Linux x64 · 预发布候选

Pocket 是独立的个人 AI 工作台。手机浏览器可接续本人授权工作区的 Codex 会话、新建任务、管理队列和下载成果。它不接管或同步 ChatGPT Dot 会话。

## 下载与首次使用

从 [Releases](https://github.com/zengbai-v/codex-pocket-releases/releases/tag/v3.5.0-rc.12) 下载对应平台的运行包；校验文件见 [SHA256SUMS.txt](SHA256SUMS.txt)。运行包不含用户数据、个人配置、凭据、开发交接或测试资料。

### Windows

1. 完整解压到新目录，保留 `Pocket.exe` 与 `app` 文件夹。双击 `Pocket.exe`，无需输入命令。
2. 首次运行初始化本机工作目录并检查官方 Codex 客户端及登录状态。仅体验本机状态中心时，关闭首次设置页即可；官方客户端缺失或未登录时，请安装并自行登录，再点「重新检测」。
3. 需要手机时，在齿轮设置的「手机连接」页选择「使用邀请」，填写管理员提供的 HTTPS 域名及一次性邀请，核对并确认授权。邀请码用于领取独立节点授权，不是自己的账号密码。
4. 自建用户可选择「自建入口」：先使用本人获授权的独立 Cloudflare 域名和 Tunnel，将精确域名路由到 http://127.0.0.1:38765，输入域名及专用 Tunnel 令牌。不要开放回环端口至公网或复用其他节点的令牌。
5. 界面显示「远程就绪」后，手机相机扫描二维码；首次在电脑生成一次性短时引导码，在手机选择「首次设置」完成账号注册。二维码仅包含已验证的 HTTPS 访问地址，仍须本人登录。若仅显示「本地运行」，检查隧道、网络和域名后重新检测。

默认本机只运行状态中心，云监测关闭；远程服务只有在配置授权后运行。需本人安装及授权官方 Codex。包内包含所需 Node.js 与 cloudflared。

### Linux

解压后保留 `pocket.sh` 与 `app` 文件夹，运行 `./pocket.sh` 查看操作。Linux 没有 Windows 状态中心界面；需自行安装和授权官方 Codex CLI 与 cloudflared。

## RC12 更新

- 用户运行包最小化：Windows 顶层只有 Pocket.exe 与 app；Linux 顶层只有 pocket.sh 与 app。开发材料不在包中。
- Windows 一键初始化、单实例检测、新增独立手机连接页面；已验证的远程地址才生成本地二维码。
- 保留双节点任务工作台、成果文件、登录管理、状态中心深浅主题、告警设置，AWS 默认关闭。

当前为候选版：Windows 干净包隔离启动、模拟节点连接、深浅主题与本地二维码解码已通过；真实 Cloudflare 授权、手机实扫和 Linux 服务启动尚待验证。自建需已有获授权域名与 Tunnel。不会自动迁移或覆盖旧版；本次手动下载。

[运行源码快照](source) · [第三方组件许可](source/THIRD-PARTY-NOTICES.md) · [发布页](https://github.com/zengbai-v/codex-pocket-releases/releases/tag/v3.5.0-rc.12)