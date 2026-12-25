# 从零理解并操作 AI 自律森林服务器

准备日期：2026-12-13。本文针对当前项目和已购服务器。先读“目前真实架构”，再从第一轮只读练习开始；从零安装部分用于理解新服务器的复现过程，不要在当前已运行的服务器上重复安装。

## 1. 目前真实架构：服务器负责什么

```text
微信小程序 ───────────────→ 腾讯云 app-node24 / login-node24
                                                   ↓
安卓 App → 阿里云 ECS 的 Caddy → 腾讯云 mobile-api → 腾讯云文档数据库
                                                   ↓
                                           宠物聊天、AI及模型接口
```

- 阿里云服务器：深圳、2核2GiB、40GiB系统盘，公网 IP `47.112.222.105`；系统为 Alibaba Cloud Linux 3。本轮内部已核对，网关运行和开机启动正常。
- 服务器目前的主要任务：接收 HTTPS 请求、自动维护证书，把 `/api` 转发给腾讯云 `mobile-api`，并提供旧版 APK 下载。
- 业务和数据库仍在腾讯云 `cloud1-d5gz9j6zh654f4b36`，不是已经搬进阿里云服务器。
- 当前新版 APK 为 0.2.0，下载入口在腾讯静态托管。ECS 的 `/download/` 仍是旧版 0.1.0；这不是套餐故障。

### “镜像”在这里是什么意思

| 名称 | 用途 | 当前情况 |
|---|---|---|
| 系统镜像 | 创建一台带操作系统的服务器，例如 Alibaba Cloud Linux | 已用阿里云提供的 Linux 系统镜像创建 ECS |
| Docker 容器镜像 | 把应用和运行依赖打包后交给 Docker 启动 | 现有部署记录为直接安装 Caddy 二进制并由 systemd 管理，未采用 Docker 部署方案；本机不为本次练习新增 Docker |
| 自定义镜像或磁盘快照 | 保留服务器磁盘，用于复制或恢复 | 不是当前应用的部署方式；也不能替代腾讯云数据库备份 |

当时主要用的是浏览器中的阿里云 **Workbench 免密终端**，在 Linux 里执行安装、放置配置、启动服务等命令。

## 2. 用哪个软件做什么

| 工具 | 在哪里 | 用途和当前状态 |
|---|---|---|
| 阿里云控制台 + Workbench | 浏览器 | 查看实例、进入 Linux 终端；现有免密连接已验证，可用“发送命令”作为一次性脚本检查的备用入口 |
| Windows Terminal / PowerShell + OpenSSH | Windows 自带 | 在电脑上执行本地命令、通过 SSH 连接 Linux；系统组件保留在 Windows 原位置 |
| WinSCP 6.7.2 便携版 | `E:\DevTools\Forest\WinSCP-6.7.2` | 图形化传文件，已准备 SFTP 地址和 `/opt/forest` 目录；软件已核验，SSH凭据尚未接入，不等于已登录服务器 |
| Node.js 24.22.2 | `E:\DevTools\Forest\node-v24.22.2-win-x64` | 运行项目脚本、检查接口和配合云开发 CLI，版本与项目 `.nvmrc` 一致 |
| CloudBase CLI 3.5.6 | `E:\DevTools\Forest\CloudBaseCLI` | 查看和管理腾讯云函数、存储等；启动及真实函数列表读取已通过 |
| 微信开发者工具 | 现有 `E:\微信web开发者工具` | 编译和预览小程序，与登录 Linux 服务器是不同操作 |

### 打开工具

在资源管理器打开 `E:\DevTools\Forest`：

- 双击 `Open-Server-Tools.cmd`：进入项目工具终端，当前窗口优先使用 E 盘 Node 与 CLI。
- 双击 `Open-WinSCP.cmd`：打开 SFTP 文件传输入口。第一次连接先核对主机指纹，再按所选认证方式操作；没有保存密码或私钥。
- `Aliyun-ECS.url`：当前服务器管理页；`CloudBase.url`：当前腾讯云环境。

工具终端中的临时目录、npm 缓存和全局工具前缀均指向 E 盘。没有修改整台电脑的系统 PATH，没有卸载 C 盘 Node，也没有搬走当前 C 盘项目目录。现有登录状态的小量配置仍由原工具在用户目录管理。

## 3. 先分清“电脑上的命令”和“服务器上的命令”

看到 `PS C:\...>`，一般是在自己的 Windows 电脑；看到类似 `[root@实例名 ~]#`，才是在远程 Linux。

- 本地 `node`、`tcb`：运行 Windows 工具或调用腾讯云接口。
- 服务器 `systemctl`、`journalctl`、`df`、`free`：检查 Linux 服务和资源。
- SSH 是进入服务器的通道；WinSCP 是传文件工具；它们本身不运行你的业务。
- 小程序管理员账号 `lzk`、阿里云网页账号、Linux 的 `root` 是不同账号体系，密码不能混用。

## 4. 第一轮实操：只读查看，不改变运行状态

### A. 本地工具检查：在电脑上执行

打开 `Open-Server-Tools.cmd` 后运行：

```powershell
node --version
tcb --version
ssh -V
node E:\Forest-Operations\2026-12-13\public-health.cjs
```

预期：Node `v24.22.2`；CLI `3.5.6`；公网 `/health` 返回200；没有登录令牌的业务请求返回401。这里401是正常鉴权结果，不表示服务器坏了。

### B. 进入 Linux：在浏览器完成

1. 登录阿里云，进入 ECS 实例列表，选择华南1（深圳）。
2. 核对实例ID `i-wz9cym0h8r4o51xrxxim` 和公网IP `47.112.222.105`。
3. 点“远程连接”，选择 Workbench 的免密连接入口。
4. 先确认终端里确实是这台 Linux，再执行下方命令。

Workbench 不需要先知道 Linux 的 root 密码，它通过阿里云管理授权连接。WinSCP/OpenSSH 的直接连接需要另行准备已有密码或密钥；本轮没有重置服务器密码或增加 SSH 公钥授权。

备用入口是实例页“全部操作→发送命令”：核对只选当前实例、选择一次性的“立即执行”，放入本节只读命令，再查看执行输出。本轮自动化终端输入不稳定，实际内部核查已用该入口完成；它与交互式终端的区别是提交一段脚本后读取结果，会留下执行记录。

### C. 看清服务器配置：在 Linux 终端执行

```bash
whoami
hostname
cat /etc/os-release
uptime
nproc
free -h
df -hT /
```

依次查看当前用户、主机名、系统版本、运行时间和负载、CPU数量、内存、系统盘。内存和磁盘数值要看实时结果，不把12月7日的旧统计当成今天的值。

### D. 看服务：在 Linux 终端执行

```bash
systemctl is-active forest-gateway
systemctl is-enabled forest-gateway
systemctl status forest-gateway --no-pager -l
systemctl show forest-gateway -p MemoryCurrent -p MemoryMax
journalctl -u forest-gateway -n 30 --no-pager
```

- `active`：服务当前在运行。
- `enabled`：已配置开机启动。
- `MemoryCurrent`：服务实时内存；`MemoryMax`：服务上限，不是整台机器的内存。
- `journalctl`：查看日志。看到错误先读原因，这一轮不直接重启服务。

### E. 看文件与连接：在 Linux 终端执行

```bash
ls -lh /opt/forest
ls -lh /opt/forest/public
/opt/forest/bin/caddy version
ss -lntp
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
curl --max-time 15 -fsS https://47.112.222.105/health
```

最后的 SSH 指纹用于和本地 SSH/WinSCP 第一次连接提示对照。只查看 `.pub` 公钥指纹，不复制服务器私钥。

本轮查得ED25519主机指纹为 `SHA256:tb3D3BffdOdIzSqRkFGyvfDNTJK3FpVDFkVzEuvdPzw`。系统盘使用约4.8G/40G、可用约33G；内存available约1382MiB；Caddy v2.11.9，服务active/enabled，服务内存约53.6MiB。这些是本轮的对照值，日后会随使用变化。

## 5. 这些目录各自放什么

| 服务器路径 | 内容 |
|---|---|
| `/opt/forest/bin/caddy` | Linux版 Caddy 程序 |
| `/opt/forest/Caddyfile` | HTTPS、接口转发和静态文件规则 |
| `/opt/forest/public` | ECS 上对外提供的静态文件，目前为旧版下载内容 |
| `/etc/systemd/system/forest-gateway.service` | 开机启动、异常重启、权限与资源限制配置 |
| `/var/lib/forest-caddy` | Caddy证书和运行状态；其中可能有私钥，不作为公共源码上传 |

配置内容可查看仓库 `mobile/deploy/Caddyfile`、`mobile/deploy/forest-gateway.service`。它们在电脑上是文件，在服务器上要放到正确路径、启动服务后才生效。

## 6. 从空白服务器复现到当前效果的过程

这一部分是新服务器的操作路线说明。当前服务器已经在提供服务，首轮练习只做上一节检查。

### 第一步：准备云端资源与网络

- 使用当前项目对应的腾讯云环境和已部署 `mobile-api`；确认业务接口正常、数据已经备份。
- 创建或准备一台 Linux ECS，核对公网IP和安全组。当前机器已经有5Mbps按流量公网及80/443，本轮无需再次购买、开通或变更计费。
- 新服务器的IP若不同，Caddyfile站点地址与 `default_sni` 也要相应修改；APK内的API地址也要同步修改并重新打包，旧APK不会自动转到新IP。

### 第二步：进入服务器并准备文件

通过 Workbench 进入 Linux。用 Workbench 文件传输或已完成认证的 WinSCP，把以下文件放到 `/tmp/forest-bootstrap/`：

- Linux版 Caddy 二进制：从[官方渠道](https://caddyserver.com/docs/install)取得，并核验对应发布包；不能把 Windows 的程序传过去执行。
- `Caddyfile`：当前配置模板在仓库 `mobile/deploy`。
- `forest-gateway.service`：当前 systemd 服务模板在同一目录。

本轮已将配置模板和本机保留的 Linux Caddy 包复制到 `E:\Forest-Operations\2026-12-13\server-files`，记录并核对线上哈希：程序和服务单元相同，Caddyfile仅一处缩进不同、规则相同。`Caddyfile.live-20261213`是与线上哈希一致的文本快照；本轮未更新服务器。

### 第三步：在确认空白的 Linux 服务器安装服务

下面是复现所用操作，当前机器不重复执行。若已经存在同名服务或配置，应先停止这一安装步骤，按更新流程处理。

```bash
sudo install -d -m 0755 /opt/forest/bin /opt/forest/public
sudo install -m 0755 /tmp/forest-bootstrap/caddy /opt/forest/bin/caddy
sudo install -m 0644 /tmp/forest-bootstrap/Caddyfile /opt/forest/Caddyfile
sudo install -m 0644 /tmp/forest-bootstrap/forest-gateway.service /etc/systemd/system/forest-gateway.service
sudo /opt/forest/bin/caddy validate --config /opt/forest/Caddyfile --adapter caddyfile
sudo systemctl daemon-reload
sudo systemctl enable --now forest-gateway
```

`install` 在这里是 Linux 的文件安装命令；`daemon-reload` 让 systemd 重新读取服务定义；`enable --now` 配置开机启动并立即启动。Caddy由服务管理器保持运行和保存日志。[官方服务说明](https://caddyserver.com/docs/running)

### 第四步：验证 HTTPS 和转发

检查服务状态，访问 `/health`，再测试 `/api` 未登录时401、登录后能读取自己的数据。当前IP证书使用明确配置的ACME发行方与shortlived profile，已观测自动续期；短期证书无需人工隔几天重新安装，但仍要监测续期是否成功。

`/health` 成功只证明网关可用。只有通过 `/api` 读取业务数据，才同时经过阿里云和腾讯云。证书状态与业务数据读取本轮都已验证。

### 第五步：理解“上传文件”和“部署业务”的区别

- 把APK放进 `/opt/forest/public`：改变静态下载内容。
- 修改 `/opt/forest/Caddyfile`：改变网关规则，需要验证配置并按变更流程使其生效。
- 修改宠物聊天、任务、奖励等后端代码：应更新腾讯云对应函数，并不是把JS随便传到ECS目录。
- 修改小程序界面：需要微信开发者工具编译、预览和对应发布流程。
- 修改安卓界面：需要本地构建、打包签名和覆盖安装；不是重启服务器就能更新手机里的页面。

## 7. 后续更新的基本操作顺序

先备份当前配置 → 在本地修改 → 检查语法和目标环境 → 上传目标文件 → 验证配置 → 在安排好的窗口使其生效 → 复测 → 留下可回退版本。

当前 Caddyfile 设有 `admin off`，systemd单元也没有定义 `ExecReload`，因此不能直接照抄依赖管理API的 `caddy reload`。需要变更时先核对有效的更新方式，再验证和重启对应服务；本轮没有执行重启。

腾讯云函数操作使用 E 盘 CLI，先明确环境，再看列表。例如在已登录的工具终端：

```powershell
tcb -e cloud1-d5gz9j6zh654f4b36 -r ap-shanghai fn list --json
```

真实版本的部署命令帮助已核对为 `tcb fn deploy --help`，不是 `tcb functions deploy`。部署会读取目录及函数配置，可能覆盖现有代码、超时和内存等参数，因此后续实操先准备独立练习目标并核对配置，不提供一个让新手直接覆盖生产的快捷按钮。

## 8. 接下来按什么顺序练习

1. **认识服务器**：登录、辨认本地/远程终端、读系统与资源状态。
2. **认识服务**：查 Caddy 是否运行、看日志、理解 `/health` 与 `/api` 的区别。
3. **传一个练习文件**：使用单独练习目录，确认上传位置与文件内容，不替换现有APK或配置。
4. **更新一项练习配置并回退**：理解备份、验证、生效与恢复，再讨论正式服务更新。
5. **查看腾讯云函数**：确认业务实际运行位置；最后再练独立测试函数的部署。

每轮实操以能独立完成并说清结果为验收，不要求先学完Docker、镜像构建或完整Linux管理。

## 9. 本次准备与验证范围

详见同目录[核查报告](OPS_CHECK_20261213.md)。完整脱敏报告、软件下载校验和工具入口均在 `E:\Forest-Operations\2026-12-13` 与 `E:\DevTools\Forest`。腾讯环境、阿里云公网和内部资源/服务/配置均已检查，WinSCP直接连接尚未认证。SSH公网root密码入口、系统待安全更新和kdump无预留内存启动失败已记录；这些维护工作与后续练习分别安排，本轮没有改登录权限、安装补丁或重启。

官方资料：[Workbench与其他连接方式](https://help.aliyun.com/zh/ecs/user-guide/connect-to-instance/) · [WinSCP便携配置](https://winscp.net/eng/docs/portable) · [Caddy运行管理](https://caddyserver.com/docs/running) · [Caddy自动HTTPS](https://caddyserver.com/docs/automatic-https)
