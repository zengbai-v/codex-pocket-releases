# Codex Pocket | 公开试用版

**v3.5.0-rc.11** · Windows x64 / Ubuntu x64 · 预发布候选（非正式稳定版）

Pocket 是独立的个人 AI 工作台：手机浏览器接续本人授权工作区的 Codex 会话、新建任务、管理队列以及下载成果。支持独立 Windows/Linux 节点；不接管或同步 ChatGPT Dot 会话。

## 下载

从 [Releases](https://github.com/zengbai-v/codex-pocket-releases/releases) 下载对应平台文件并校验 SHA-256。Windows 包含 Node.js 和 cloudflared，不包含 Codex 登录信息；Linux 需自备 cloudflared。请安装官方 Codex 并自行登录。

## Windows 首次试用

1. 解压 ZIP 到全新私有目录（不要覆盖旧安装）。在此目录打开 PowerShell。
2. 独立试用状态中心：双击 `Start-Status-Center.cmd`，无需配置 AWS 或远程节点。
3. 要从手机连接，准备本人获授权的 HTTPS 域名以及独立 Cloudflare Tunnel，转发到 http://127.0.0.1:38765。勿将回环端口直接开放公网。
4. 在 PowerShell 运行 `.\Pocket.ps1 node node.example.org "我的电脑"`，将域名换成实际域名。若持有管理员发放的安装邀请码，改用 `.\Pocket.ps1 claim admin.example.org "我的电脑"`，按提示输入邀请码。首次配置后运行 `.\Pocket.ps1 doctor` 检查。
5. 根据 [WORKSTATION.md](source/WORKSTATION.md) 完成 Tunnel 配置及首次账号设置；保持终端私密，勿分享设置码、恢复码、令牌。随后双击 `Start-Workstation.cmd` 或运行 `.\Pocket.ps1 run`。手机访问该 HTTPS 域名。
6. 自启需本人执行 `.\Pocket.ps1 enable`；停用自启用 `.\Pocket.ps1 uninstall`，再退出运行进程。配置目录默认是用户主目录下的 `.pocket-workstation`。如需恢复旧数据先备份，不要直接覆盖。

## 本次更新

- Windows / Linux 双节点、任务中心和成果文件；独立管理员后台、账户与邀请码。
- Windows 状态中心：电脑/Codex/云服务器分栏、浅深色主题、鼠标悬停展开、托盘、独立图标。
- AWS 默认关闭；录入合法配置并主动启用后才采样。
- 告警可独立关闭、选择 Windows 通知、限制重复频率及临时静音。
- 新版仍是 RC；AWS 真实采样和完整公开安装流程尚需试用验证。不会自动迁移旧安装，不提供 Dot 原会话接续。

完整运行源码快照在 [source](source)；包内含依赖许可说明。私有开发历史、用户配置、数据、凭据不随发布分发。没有自动更新渠道，本次手动下载。

详细指南：[工作站](source/WORKSTATION.md) · [状态中心](source/HUD.md) · [第三方组件](source/THIRD-PARTY-NOTICES.md) · [SHA-256](SHA256SUMS.txt)