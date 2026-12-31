# DeskBandit 多人房间

同一台服务器默认可同时运行 **100 个动态房间，每间最多 10 人**。各房间独立，每人一只班迪。**服务器默认只转发消息。** 客户端使用各自的聊天设置和模型额度，个人密钥不会上传到房间服务器。无需模型也可以收发消息、表情和动作。

## Docker Compose 公网 HTTP 部署

服务器需要 Docker Engine 和 Compose v2 或更新版本。默认使用 GHCR 发布的 Linux x86-64 镜像，只需将 `docker-compose.yml` 和 `.env.example` 复制到服务器的部署目录。以下命令均在该目录执行。

1. 准备一台有公网 IP 的服务器，在防火墙和云安全组放行对外的 TCP 端口（默认 8000）。有条件时只允许朋友的来源 IP。默认用 HTTP 和 WebSocket 直连，无需域名和证书。**邀请码和群聊内容会明文传输，请勿发送敏感信息。**
2. 首次部署时，复制示例配置以允许其他电脑直连。已有 `.env` 会保留。仅本机访问时可以跳过这一步，Compose 默认绑定 `127.0.0.1:8000`。

   ```sh
   cp -n .env.example .env
   chmod 600 .env
   ```

   如需改用端口 9000，在 `.env` 中设置 `DESKBANDIT_PORT=9000`，并将下方健康检查和客户端直连地址中的端口改为 9000。容器内仍使用 8000。

3. 启动或更新时执行同一条命令。Compose 会拉取 `ghcr.io/bladecore1998/deskbandit-server:latest`。如需指定版本，可在 `.env` 中设置 `DESKBANDIT_SERVER_IMAGE=ghcr.io/bladecore1998/deskbandit-server:0.5.4`。

   ```sh
   docker compose up -d --wait
   ```

   从旧版代理切换到 HTTP 直连时，添加 `DESKBANDIT_BIND=0.0.0.0`，注释掉 `COMPOSE_PROFILES=public`。若先前启动过内置 Caddy，可用 `docker compose --profile public stop caddy` 停止它。保留代理的部署可继续使用原配置。

4. 用 `docker compose ps` 检查容器。把示例地址中的 `203.0.113.7` 换成服务器公网 IP，从另一台电脑打开 `http://203.0.113.7:8000/health`，应返回 `{"status":"ok"}`。

### 可选的源码构建

需要测试本地修改或使用其他架构时，在完整的 `server/` 目录执行以下命令。附加配置会从源码构建 `deskbandit-server:local`，Docker 使用 uv 按 `uv.lock` 安装运行依赖。

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build --wait
```

### 创建与管理房间

1. 在「聊天 → 群聊 → 创建房间」填写班迪名、昵称和 `203.0.113.7:8000`。动态房间使用 **5 位大写英文字母**，例如 `MANGO`。留空时服务器会随机生成并跳过占用中的码。自定义码不能与其他房间重复，桌面端输入小写时会自动转成大写。
2. 创建后会显示邀请卡，点「复制邀请码」或「复制链接」即可分享。房主点「更换邀请码」后可直接点「随机换码」，也可输入 5 位新码后点「确认换码」。换码不影响聊天，所有在线成员都能复制新链接。旧链接立即失效，以后复用同一个自定义码也无法用原链接进入。只手动输入邀请码时会加入当前使用该码的房间。
3. 房主退出或断开后，由在线时间最长的剩余成员接任。最后一人离开或服务重启后，动态房间自动解散，邀请码释放。固定房间由管理员在 `.env` 管理，空房间仍保留。加入时可粘贴原有长码，或点「用固定长码」输入，注意区分大小写。
4. 每个桌面端同一时间连接一个房间。其他用户可在同一服务器创建独立房间。**默认任何能连接服务的人都可建房**。需要限制创建范围时可在防火墙限制来源，或把 `DESKBANDIT_MAX_ROOMS` 设为 `0` 并配置固定房间。

### 一键邀请

1. 发起人入房后点击「邀请朋友」，将复制好的链接私发给朋友。链接沿用入房时的协议、主机和端口。邀请外网朋友时请用公网地址入房，避免生成只能在自己电脑上使用的 `127.0.0.1` 链接。
2. 朋友先在 Windows 启动一次新版客户端。打开邀请链接，允许浏览器打开 DeskBandit。首次加入请核对服务器，填写自己的昵称和班迪名字，再点「加入房间」。链接不携带发起人的昵称、模型或个人密钥。
3. 再次打开上次成功加入的同一房间链接时，会沿用昵称、班迪名和参与方式自动加入。若上次选择了房间模型，客户端会先检测服务器是否仍提供模型。若模型已经停用，客户端会等待你重新选择。已在其他房间时可选择「留在这里」或「退出并查看」。
4. 若没有自动唤起，点击网页的「打开 DeskBandit 加入房间」。也可以把完整链接粘贴到客户端「联机服务器」栏。便携版移动后请先从新位置启动一次，Windows 的 `deskbandit://` 协议关联指向最近启动的新版程序。

动态链接格式为 `http://203.0.113.7:8000/invite#邀请码.邀请标识`，固定房间沿用 `#邀请码`。若网页无法写入剪贴板，点击「复制邀请链接」会选中完整链接，手动复制即可。浏览器加载邀请页时不会把 `#` 后的内容发给 HTTP 路由，但加入房间时会通过 WebSocket 发送邀请码。完整链接仍可能留在剪贴板、聊天记录、浏览器历史或系统启动参数中。持有链接的任何人都可以在有空位时加入。

升级时请同时更新服务端和桌面端。内置 Caddy 已覆盖 `/invite`。自建反向代理需转发此路径，并保留原有 `/ws` 和 `/capabilities`。

### 配置说明

只需在 `.env` 中填写要修改的选项，其他项使用默认值。

| 变量 | 填写方式 |
| --- | --- |
| `DESKBANDIT_SERVER_IMAGE` | 默认拉取 `ghcr.io/bladecore1998/deskbandit-server:latest`。可填写其他完整镜像地址和标签 |
| `DESKBANDIT_MAX_ROOMS` | 同时存在的动态房间上限，默认 100，可设 0～1000。固定房间独立计数 |
| `DESKBANDIT_ROOM_CODES` | 可选，保留长期固定房间。每个码 16～128 位，仅限大小写英文字母、数字、下划线和短横线。多个房间用英文逗号隔开。修改后重新部署 |
| `DESKBANDIT_DYNAMIC_LLM` | 默认为 0。设为 1 且配置了下列共享模型时，任何能连接的用户都能建房使用该模型，可能产生费用 |
| `DESKBANDIT_MAX_USERS` | 每间房同时在线的用户上限，默认 10，可设 2～32。班迪不占用名额。想保留双人房时设为 2 |
| `DESKBANDIT_BIND` | 示例配置为 `0.0.0.0`，在所有 IPv4 网卡发布 HTTP 端口。保留旧版代理部署的行为，未设置时只绑定 `127.0.0.1` |
| `DESKBANDIT_PORT` | 宿主机端口，默认 8000。容器内服务始终监听 8000 |
| `UVICORN_LOG_LEVEL` | Compose 的服务端日志级别，默认 `info`。临时排查可设为 `debug`，修改后重新执行启动命令 |
| `COMPOSE_PROFILES` | 直连时留空。可选值 `public` 会启动内置 Caddy |
| `DESKBANDIT_DOMAIN` | 仅启用内置 Caddy 时填写域名，省略协议、端口和路径 |
| `DESKBANDIT_LLM_BASE_URL` | 可选，填写兼容 Chat Completions 的服务基础地址或完整的 `/chat/completions` 地址。保留服务要求的 `/v1` 等前缀 |
| `DESKBANDIT_LLM_MODEL` | 填服务商提供的模型 ID。必须与地址一起设置 |
| `DESKBANDIT_LLM_API_KEY` | 模型 Bearer 密钥，免密服务可留空。推荐使用单引号以保留特殊字符。携带密钥时远程服务须用 HTTPS |

**可选的房间模型**需要管理员显式配置 `DESKBANDIT_LLM_BASE_URL` 和 `DESKBANDIT_LLM_MODEL`，按需设置 `DESKBANDIT_LLM_API_KEY`。该配置默认仅供固定房间使用。若旧版 `.env` 已配置共享模型，清空这三项后重新部署即可恢复纯转发。容器内的 `127.0.0.1` 指向容器自身，使用内网免密模型时请填容器可访问的地址。宿主机已导出的同名变量优先于 `.env`。

服务使用单进程、单 worker。房间状态只保留在进程内存中，重新部署会断开已有连接。多实例或多 worker 会让同一个房间的成员落到不同进程。

### 可选 HTTPS 与已有代理

使用代理时把 `DESKBANDIT_BIND` 改为 `127.0.0.1`，避免直接对外开放后端端口。使用内置 Caddy 时，启用 `COMPOSE_PROFILES=public` 并填写 `DESKBANDIT_DOMAIN`，将域名解析到该服务器，放行 TCP 80 和 443，再执行启动命令。使用已有代理时保持 `COMPOSE_PROFILES` 注释，将 HTTPS 和 WebSocket 请求转发给宿主机 `127.0.0.1:8000`，端口按 `DESKBANDIT_PORT` 调整。如果代理也在容器里，请将代理接入同一 Compose 网络并转发至 `server:8000`。

### 运维

- 服务端日志默认使用 INFO 级别，时间按东八区显示，格式为 `YYYY-MM-DD HH:mm:ss`。访问日志依次显示状态码、请求方法、路径和客户端地址，省略查询参数。
- `GET /health` 成功时仅在 DEBUG 级别显示，失败时保留 INFO 记录。排查完请恢复 INFO，避免调试日志记录聊天内容。
- 查看状态和日志可用 `docker compose ps` 和 `docker compose logs --tail=100`。检查配置用 `docker compose config -q`，不要公开带变量值的渲染结果。
- 停止服务用 `docker compose down`。保留命名卷以便 Caddy 重用证书。
- 外网无法访问时先检查 `DESKBANDIT_BIND`、端口和防火墙。健康检查成功但无法连接时，请检查客户端协议和地址，有代理时还需检查 `/ws` 升级转发。健康检查不调用计费模型。

## 本地运行

安装 [uv](https://docs.astral.sh/uv/getting-started/installation/) 后，在项目根目录执行以下命令。服务支持 Python 3.11 及以上版本，Docker 和 CI 使用 3.12。uv 在 `server/.venv` 中管理依赖。服务读取与 `main.py` 同目录的 `.env`，也支持直接设置进程环境变量。

```powershell
uv --directory server sync --locked --python 3.12
uv --directory server run --locked uvicorn main:app --host 127.0.0.1 --port 8000 --workers 1 --ws-max-size 8192
```

在服务器上访问 `http://127.0.0.1:8000/health`，应得到 `{"status":"ok"}`。同机调试可以把桌面端的联机服务器填为 `127.0.0.1:8000`。需要让其他电脑 HTTP 直连时，将上面 Uvicorn 命令改用 `--host 0.0.0.0` 并放行对应端口。

本地启动默认使用 INFO。临时查看每次健康检查时，在上面的 Uvicorn 命令末尾加上 `--log-level debug`。

在 `server/` 下用 `uv add 包名` 添加运行依赖，用 `uv add --dev 包名` 添加测试依赖。依赖变更后一起提交 `pyproject.toml` 和 `uv.lock`。

## 版本与自动发布

服务端版本以根目录 `package.json` 的 `version` 为准。修改桌面端版本后，在项目根目录执行以下命令，同步并提交 `server/pyproject.toml` 和 `server/uv.lock`。这样只复制 `server/` 也能构建同版本的镜像。

```powershell
uv --directory server version --no-sync $(node -p "require('./package.json').version")
```

推送到 `main` 后，[GitHub Actions](../.github/workflows/server.yml) 会检查锁文件，在构建环境中同步版本并运行测试。镜像通过容器健康检查和 `/openapi.json` 的版本校验后，工作流使用自带的 `GITHUB_TOKEN` 推送到 `ghcr.io/bladecore1998/deskbandit-server`。也可以在 Actions 页面选择 `main` 手动运行。仓库需要允许工作流写入 Packages。

每次发布都会更新 `latest` 和桌面端版本号标签。要固定某次构建，使用 GHCR 的 `sha-<完整提交 SHA>` 标签。

### 同步发布到腾讯云 TCR

默认发布到 `ccr.ccs.tencentyun.com/bandit/deskbandit-server`。在 [GitHub Actions 仓库密钥](https://github.com/BladeCore1998/DeskBandit/settings/secrets/actions) 中添加以下两项。凭证只用于发布，不要写入项目文件或部署用的 `.env`。

| Repository secret | 填写内容 |
| --- | --- |
| `TCR_USERNAME` | 腾讯云控制台给出的 `docker login` 用户名 |
| `TCR_PASSWORD` | 对应的镜像仓库登录密码或访问凭证 |

如需发布到其他腾讯云仓库，可额外设置仓库密钥 `TCR_IMAGE`，填写完整镜像地址，不带协议和标签。请按腾讯云[个人版](https://cloud.tencent.com/document/product/1141/63910)或[企业版](https://cloud.tencent.com/document/product/1141/39287)指引配置命名空间，确保 GitHub Actions 运行器能访问仓库，且发布账号有推送和拉取权限。

配置后推送到 `main` 或[手动运行工作流](https://github.com/BladeCore1998/DeskBandit/actions/workflows/server.yml)。GHCR 校验通过后，工作流将同一份镜像按版本号、`latest` 的顺序推送到腾讯云，逐个拉取核对镜像 ID。未设置任何 TCR 密钥时只发布到 GHCR。凭证不全或腾讯云发布失败时，工作流会报错，已发布的 GHCR 标签保留。

Compose 默认仍从 GHCR 拉取。如需改从腾讯云拉取，在服务器的 `.env` 里设置 `DESKBANDIT_SERVER_IMAGE=ccr.ccs.tencentyun.com/bandit/deskbandit-server:latest`。私有仓库需先在服务器上执行 `docker login ccr.ccs.tencentyun.com`。

## 桌面端与可选的反向代理

1. HTTP 直连可以跳过代理配置。若自行配置 HTTPS，请把域名解析到服务器。保持 Uvicorn 监听回环地址，由反向代理提供带有效证书的 HTTPS 和 WSS，代理应允许 WebSocket 升级和长连接。下面是使用 [Caddy 反向代理](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) 的 Caddyfile 示例，替换其中的域名。使用自动证书时让域名对应的 80、443 端口能到达 Caddy。

   ```caddyfile
   chat.example.com {
       reverse_proxy 127.0.0.1:8000
   }
   ```

2. 客户端接受 HTTP、WS、HTTPS 和 WSS。直接输入 IP 和端口默认用 HTTP，省略协议的域名默认用 HTTPS。域名使用 HTTP 时请写全 `http://chat.example.com:8000`。若在子路径部署，填带前缀的地址，让代理把该前缀下的 `/ws`、`/invite`、`/health` 和 `/capabilities` 分别转到应用的同名根路径。
3. 朋友可点击「聊天 → 群聊 → 加入房间」，填自己的班迪名、昵称和房主提供的地址、邀请码。班迪名和昵称各限 1～16 个汉字、字母、数字或 `_·-`。房间内不能重复昵称，班迪名也不能重名。至少两人在线即可开始，点击「查看成员」可展开多人名单。
4. 已配置个人模型时默认选「本机模型」。如果不想使用自己的额度，请选「仅陪伴」。未配置个人模型时默认仅陪伴。点地址旁的「检测」可读取服务器人数上限，若管理员启用了共享模型，才会显示「房间模型」选项。检测不传邀请码或个人密钥，纯本机模式可以直接加入。
5. 点「邀请班迪」后选择一只班迪或「全部班迪」，再发文字。邀请只对下一条文字生效，普通聊天、动作、表情和 AI 回复不会触发模型。点名只指定谁回答，文字依然在房间内公开。

### 信任与隐私

邀请码是房间的共享凭据，持有者可以在有空位时加入并自选名字。只发给可信的朋友。服务器可读取聊天明文，未提供端到端加密。公网入口建议限制连接频率与并发数，不要记录 WebSocket 帧或开启调试日志。请勿提交或转发 `.env`。模型密钥只在调用模型的一端使用，不随聊天帧广播。

- 桌面端记住昵称、班迪名、服务器地址、上次参与方式和最近一次成功加入的邀请链接摘要，邀请码原文不写入设置。群聊记录按服务器和房间保存在各自电脑的 `deskbandit.db`，正文未额外加密。房间解散后仍可在「群聊 → 本机记录」查看或清空单个房间的记录。
- 重新加入时只显示本机最近 100 条记录，历史不会回传给服务器或作为模型上下文。服务器不存储或补发历史消息。成员变化时重置所有班迪的上下文和未完成的邀请。
- 选择模型后，任一群友都可以邀请你的班迪，可能产生费用。每只班迪只使用当前房间近期最多 12 条消息、约 6000 个字符、成员名字和性格。其他群友的模型也可能接收你的群聊内容。私聊和小本子不会随邀请上传。退出不能删除模型服务商已经接收的数据。
- 有人使用房间模型时，服务器临时在内存中保留这段上下文，成员变化时清空。每只班迪同时生成一条回复，忙碌时仅保留最新的待处理邀请。每个房间每分钟最多调用房间模型 12 次，两只班迪各回答一次计为两次调用。模型超时、报错或达到限额后仍可继续文字聊天和发送动作。

## 协议

`GET /health` 用于检查服务。`GET /invite` 返回邀请页。`GET /capabilities` 返回人数上限和模型选项，如 `{"capacity":10,"serverAI":false,"dynamicAI":false}`。`WS /ws` 使用 UTF-8 JSON 文本帧。连接后 10 秒内发送 `create` 或 `join`。下面每行是独立的首帧示例。

```jsonl
{"type":"create","name":"阿星","pet":"栗子","ai":true}
{"type":"create","code":"MANGO","name":"阿星","pet":"栗子","ai":true}
{"type":"join","code":"MANGO","inviteId":"abcdefgh12345678","name":"小林","pet":"团子","ai":true}
```

创建和换码时，`code` 必须匹配 `[A-Z]{5}`，省略该字段时由服务器随机生成。通过动态链接加入时同时发送 `code` 和链接中点号后的 `inviteId`，任一不匹配会拒绝加入。手动输入邀请码或使用固定链接时省略 `inviteId`。

仅陪伴时传 `"ai":false`。上面的示例使用本机模型。使用房间模型时传 `"ai":true,"serverAI":true`，可增加 `"voice":"playful"`、`"gentle"` 或 `"focused"`。房间模型由服务端发送 AI 回答，客户端不能代发。参与者均需更新到支持多人房间的版本，支持房间模型的客户端能处理 `{"type":"model","pair":2,"sender":1,"status":"thinking"}` 等状态帧。状态值有 `thinking`、`idle`、`failed`、`limited`。

每次成员变化，服务器都会把 `room` 发给在线成员。`self` 是接收者的座位号，`capacity` 是房间人数上限，`pair` 是随成员变化递增的版本号。必须使用最近的 `pair`，至少两人在线时才能发送。单人等待时仍可换码，旧版本的消息会丢弃。

```json
{"type":"room","capacity":10,"self":1,"pair":2,"members":[{"id":1,"name":"阿星","pet":"栗子","ai":true,"serverAI":false},{"id":2,"name":"小林","pet":"团子","ai":true,"serverAI":false}]}
```

动态房间的 `room` 帧额外携带 `"access":{"code":"MANGO","inviteId":"abcdefgh12345678","roomId":"room123456789012","owner":1}`，其中 `owner` 是房主座位号。房主发送 `{"type":"rotate","pair":2}` 可随机换码，附加 `"code":"LEMON"` 可自定义。成功后所有成员收到 `{"type":"access","pair":2,"access":{"code":"LEMON","inviteId":"abcdefgh87654321","roomId":"room123456789012","owner":1}}`，成员版本、聊天和模型上下文保留。失败时仅发起人收到 `code-error` 帧，`reason` 为 `taken`（已占用）、`owner`（无权限）或 `stale`（成员已变化）。

`roomId` 是动态房间创建时生成的随机标识，用于区分各客户端的本机记录。它不能用于入房，换码或更换房主时保持不变。房间解散后重新创建会得到新的标识。旧服务器缺少该字段时，客户端使用 `inviteId` 区分房间，离线期间换码可能使记录分开。固定房间按服务器地址和固定长码的摘要区分。

以下每行是一个独立的客户端帧。服务器校验后补上递增的 `id` 和发送者座位 `sender`，按相同顺序回送给全体在线成员。示例中假设首条消息的 `id` 为 1。

```jsonl
{"type":"chat","pair":2,"text":"今天一起跳舞吗？","ask":true,"target":2}
{"type":"ai","pair":2,"replyTo":1,"text":"我来领舞！","action":"dance"}
{"type":"action","pair":2,"action":"hug"}
{"type":"sticker","pair":2,"sticker":12}
```

- `chat` 和 `ai` 的正文去除首尾空白后限 1～1000 个字符。`ask: true` 配合 `target` 可按座位号点名一只已启用模型的班迪。不指定 `target` 时邀请全部已开启 AI 的班迪。每只班迪仅可对该消息回复一次，本机模式最多保留最近 8 个未完成的邀请。超过上限时丢弃最早的邀请，迟到的回答不再广播。
- `sticker` 是 1～17 的本地表情编号，只传编号。客户端构建时读取 `resources/stickers/GIF/`，未附带表情包时用内置班迪动作和文字展示。
- `action` 取值见 [Gesture 白名单](room_model.py)。动作只能展示表情，不能操作系统、移动窗口、修改记忆或切换实际睡眠状态。
- 单帧最多 8192 字节，每个已加入的连接每 10 秒最多发送 20 帧。失败会断开连接，请按原因处理后重新加入。

| 关闭码 | 原因 |
| --- | --- |
| 1009 | 消息过大 |
| 4400 | 数据格式、动作或 AI 回复关联错误 |
| 4403 | 邀请码无效或席位失效 |
| 4408 | 首帧超时 |
| 4409 | 已达到房间人数上限 |
| 4410 | 房间里已有相同的昵称或班迪名 |
| 4411 | 当前房间未启用房间模型，或模型选择有误 |
| 4412 | 动态房间数量已达上限或已关闭创建功能 |
| 4413 | 创建时指定的邀请码已占用 |
| 4429 | 发送过快 |

## 验证

在项目根目录执行服务端测试。uv 会自动安装锁定的测试依赖。

```powershell
uv --directory server run --locked python -m unittest -v
```

桌面端联调需要已安装桌面工程依赖的 Windows 图形桌面，使用上一步准备的 `server/.venv`。

```powershell
pnpm test
pnpm test:room
```

`pnpm test:room` 在本机临时端口启动纯转发服务，用 3 份独立的 Electron 客户端和 7 个 WebSocket 模拟用户组成 10 人房间，验证动态建房、随机换码、自定义换码、过期邀请、本机模型、单独点名、邀请全部、动作和隐私隔离。设置环境变量 `DESKBANDIT_TEST_SHARED=1` 可额外验证房间模型混用。所有模型均使用本地模拟接口。
