# 服务器管家（DSH Desktop 版）

用 SSH 密钥管理 Linux 服务器的 DSH Desktop 面板：侧边栏出现「服务器管家」入口，点开后可以增删服务器、切换当前服务器，并实时看到每台机器的连通性、负载、内存、磁盘、系统与运行时间。

仓库：<https://github.com/anypasss/dsh-server-ops-desktop>

## 与原 dsh-go 插件的区别

| 项目 | 原版（dsh-go） | 本版（DSH Desktop） |
|---|---|---|
| 面板注册 | `ctx.dshGo.panel`（手机端专有） | `sidebar.panellist` + `main` keyed slot |
| UI 协议 | dsh-go view v2 | React Client 插件 |
| SSH | `/usr/bin/ssh` + `sshpass` | `%SystemRoot%\System32\OpenSSH\ssh.exe` |
| 认证 | 密码写入密钥 | 仅密钥认证 |
| 清单 | `/root/.dsh/server-ops/servers.json` | `%USERPROFILE%\.dsh\server-ops\servers.json` |

## 安装

本插件是纯 JavaScript 的 DSH bundle，无需构建步骤。任选一种方式：

### 方式一：DSH Desktop 插件页（推荐）

1. 打开 DSH Desktop 的「插件」页。
2. 点「添加插件」→「安装第三方插件」。
3. 填 `github:anypasss/dsh-server-ops-desktop`（也可以直接填仓库地址 `https://github.com/anypasss/dsh-server-ops-desktop`）。
4. 按提示安装并启用。

### 方式二：命令行

```sh
dsh plugin --profile desktop add github:anypasss/dsh-server-ops-desktop
```

`desktop` 是 DSH Desktop 默认的 profile 名；如果那台设备用的 profile 名不同，替换它即可。

### 方式三：git clone 后从本地目录安装

```sh
git clone https://github.com/anypasss/dsh-server-ops-desktop.git
```

然后在「插件」页的「添加插件」里填克隆下来的目录绝对路径，或者：

```sh
dsh plugin --profile desktop add ./dsh-server-ops-desktop
```

## 使用

1. 侧边栏点「服务器管家」。
2. 「本机公钥」→「复制公钥」，粘贴到目标机 `~/.ssh/authorized_keys`：
   ```bash
   mkdir -p ~/.ssh && chmod 700 ~/.ssh
   echo '粘贴的公钥' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys
   ```
3. 「添加服务器」填地址、端口、账号 → 「保存并连接」。
4. 列表里用「切换」换当前服务器，「巡检全部」批量刷新状态。
5. 想改显示名：点该行的「改名」→ 行内输入新名称 → 回车或「保存」。只改显示名，地址、端口、账号、私钥和当前选中都不变；Esc 或「取消」放弃。名称不能为空、不能只含空白、最多 40 字符。

## 数据与凭据

- 服务器清单：`%USERPROFILE%\.dsh\server-ops\servers.json`
- 私钥：`%USERPROFILE%\.ssh\dsh_server_ops`（插件只读取，不负责生成）
- 公钥：同目录的 `dsh_server_ops.pub`
- 密码不保存，也不支持密码认证。

## 限制

- 本版面向 Windows 上的 DSH Desktop：默认使用 `%SystemRoot%\System32\OpenSSH\ssh.exe`。
- 只能探测 POSIX/Linux 主机；远端需要 `sh` 与 `base64`。
- 面板数据来自本机 Host 半边的 `/server-ops/api`，仅监听 DSH 自己的 Web 端口。
- 卸载：在「插件」页移除 `dsh-server-ops-desktop`；`servers.json` 与密钥保留，可手动删除。

## License

MIT
