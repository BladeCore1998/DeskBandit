# DeskBandit 桌面版发布指南

## 首次配置

目标仓库为 `BladeCore1998/DeskBandit`。在有权管理该仓库 Actions Secrets 的账户下登录 [GitHub CLI](https://cli.github.com/)，使用项目要求的 Node.js 和 pnpm，在仓库根目录运行一次。

```powershell
gh auth login
pnpm updates:setup
```

已登录的管理员可跳过登录。命令先检查同名密钥，再在内存中生成 Ed25519 密钥对，通过标准输入交给 GitHub CLI 保存为 `DESKBANDIT_UPDATE_KEY`。私钥不会写入仓库或输出到终端。配置成功后不要删除或覆盖这个 Secret。更换私钥会让已安装的客户端无法验证后续版本，需要在旧密钥仍可用时安排公钥迁移。GitHub 返回 403 时请使用具备该仓库 Secrets 读写权限的管理员凭据。

发布密钥只交给生成公钥和签名的两个步骤。应限制谁能创建正式版本标签，确保标签指向经过审核的提交。现在的签名保护在线更新清单，首次下载仍须选用官方仓库附件，Windows EXE 尚未使用 Authenticode 签名。

## 正式密钥升级演练

在 [Rehearse signed desktop upgrades](https://github.com/BladeCore1998/DeskBandit/actions/workflows/signed-upgrade.yml) 选择 `main` 并手动运行。此工作流只有仓库读取权限。它在 GitHub 托管的临时 Windows 机器上使用正式密钥导出公钥并签名当前候选版本，不创建标签、发布 Release 或上传测试包。常规桌面发布工作流中的手动演练仍只使用临时密钥。

公开的 0.5.4 不带更新器，因此演练在候选版本完成签名和校验后，额外构建带有测试驱动的 0.0.1。该测试客户端通过本机 HTTP 服务请求指定字节区间，先验证错误签名会被拒绝，再用正确签名下载更新并启动真实安装程序或便携助手。重启后检查目标版本、文件摘要、聊天、记忆和设置。演练摘要中的流量只包含缺失的数据块，不等同于真实历史版本的流量。请勿在日常电脑上运行该工作流的安装测试。

## 正式发布

1. 修改 `package.json` 的三段式版本号和 `docs/release-notes.md`。提交本次发布所需的所有代码和工作流，确认目标提交已推送且提交信息不含 `[skip ci]` 等跳过标记。
2. 在目标提交上创建并推送同名版本标签。以下例子适用于首个带更新器的版本。

```powershell
git tag v0.5.5
git push origin v0.5.5
```

3. 在 [桌面发布工作流](https://github.com/BladeCore1998/DeskBandit/actions/workflows/desktop.yml) 查看结果。仅推送稳定版本标签会发布，标签必须和项目版本一致，且比当前最新 Release 更新。普通分支推送不会发布桌面版。工作流手动运行只用临时密钥演练，不会上传或替换 Release。
4. 流程在 Windows 上安装锁定依赖、单元测试、编译、写入更新公钥、打包、签名和重组校验。在临时 runner 上验证 NSIS 静默安装、覆盖升级和安装包缓存。最后通过 GitHub CLI 创建 Release 并上传全部附件。[GitHub CLI 发布说明](https://cli.github.com/manual/gh_release_create)

发布后检查以下 9 件附件。使用者只需首次下载 Setup 或 ZIP。

| 附件 | 用途 |
| --- | --- |
| `manifest.json`、`manifest.sig` | 两种发行版共用的清单及签名 |
| `DeskBandit-Setup-<版本>-x64.exe`、同名 `.exe.blocks.gz` | NSIS 安装包和客户端使用的分块索引 |
| `latest.yml`、同名 `.exe.blockmap` | electron-builder 原生元数据，保留以便兼容其他工具 |
| `DeskBandit-Portable-<版本>-x64.zip` | 首次部署和手动恢复 |
| `DeskBandit-Portable-<版本>-x64.bin`、同名 `.bin.blockmap` | 独立压缩的程序数据块及索引 |

失败时先检查 Actions 日志和未发布的草稿。不要覆盖已公开版本的任何附件。发布有误时使用更高的修复版本。

## 增量下载与恢复

主进程固定读取 GitHub 的 `releases/latest/download/manifest.json` 和 `manifest.sig`。验证内置公钥、稳定版本、发行版、文件名和索引摘要后，所有大文件都锁定在具体版本的 Release。不会读取群聊服务器地址或将 GitHub 凭据发给客户端。网络响应必须是指定区间的 HTTP 206，返回整个文件会终止请求。[GitHub 最新附件链接](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)

- 两种发行版使用相同的内容分块规则，块大小上限 256 KiB。对比本地 SHA-256 后，按顺序将缺失的相邻块合并为最多 4 MiB 的区间请求，重组后核对每个文件的 SHA-512。跨版本直接与目标比对。下载页展示缺失块大小，实际流量还包含索引、HTTP 开销及失败重试。
- 安装版在 `%LOCALAPPDATA%\deskbandit-updater\installer.exe` 查找旧包，缺失时需要确认完整下载。用户同意重启后运行校验过的 NSIS 安装程序，并通过原安装记录沿用安装位置。若安装被系统阻止或中断，重新运行官方安装程序修复，保留 `%APPDATA%\DeskBandit`。安装版没有自动降级数据库的操作。
- 便携版只管理发行清单列出的程序文件，保留 `data\` 及用户添加的其他文件。独立助手等待桌宠退出，备份旧程序并替换文件。若新进程 60 秒内没有报告窗口加载成功，尝试恢复旧程序并重新启动。程序回滚不等于数据库回滚，涉及数据格式变化的版本必须有兼容策略。
- 断电后若仍有 `journal`，退出所有桌宠进程，备份 `data\`，在便携目录的 `.deskbandit-update\<索引摘要>\` 下运行 `.\updater.exe --recover` 恢复程序文件。若助手不可用，可将官方 ZIP 解压到新的空目录，再迁入备份的 `data\`。不要把含个人资料的目录分享给他人。

## 本地验证

使用 Windows x64 和 .NET Framework 4 的 C# 编译器。在干净的工作副本中执行，演练会更新本地的 `release\` 和 `out\` 产物。演练包只用于测试，不能作为正式升级起点。

```powershell
pnpm install --frozen-lockfile
pnpm test
pnpm build
node scripts/rehearse-release.mjs
pnpm test:release
node tests/release.mjs --desktop
```

最后一项在隔离目录打开真实 Electron 设置页，用本地签名附件模拟 GitHub 响应，验证增量下载和完整包确认。设置 `TEST_SETUP_EXE` 和 `TEST_PORTABLE_DIR` 为旧安装包与旧便携目录的绝对路径后，重新运行 `node tests/release.mjs` 可统计跨版本实际缺失字节。测试只读取旧文件，不执行 NSIS 安装。
