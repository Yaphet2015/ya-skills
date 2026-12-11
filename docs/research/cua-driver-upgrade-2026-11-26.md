# Cua Driver 从 0.47.24 到 0.62.1

截至 2026-11-26，npm 的最新稳定版是 **0.62.1**。`@trycua/cua-driver` 和 macOS arm64 原生包均已发布该版本。SDK 的 npm 发布时间为 11 月 25 日 07:52:53（新加坡时间）。`0.62.1` 这一版单独修了 Windows 的消息队列问题。对 `yk` 有价值的是此前累积的 macOS 截图、AX 读取和后台输入修复。[SDK 注册表](https://registry.npmjs.org/@trycua%2fcua-driver) · [原生包注册表](https://registry.npmjs.org/@trycua%2fcua-driver-darwin-arm64/latest) · [0.62.1 发布说明](https://github.com/trycua/cua/releases/tag/cua-driver-rs-v0.62.1)

隔离副本通过了类型检查、原生 SDK 加载、正式打包脚本和 65 项无桌面测试。真实应用的截图内存、焦点确认和弹层拒绝仍需实测。主工作区和本机 Homebrew 安装的依赖版本仍为 `0.47.24`。[仓库依赖声明](../../packages/computer-runtime/package.json#L11)

## 现有 macOS 调用会走到的改动

| 上游版本 | 改动与对 `yk` 的影响 |
| --- | --- |
| **0.49.5** | 修复反复截图时保留整帧像素内存的问题，覆盖窗口和桌面捕获所用的 ScreenCaptureKit / SkyLight 路径。上游在 M3 上测试独立 `serve` 进程，混合截取 30 张桌面与 Safari 窗口图后，旧版从 130 MB 增至 1,367 MB，修复版从 126 MB 增至 136 MB。`yk` 持久会话的窗口截图走相关原生路径，实际内存变化待测。[#7549](https://github.com/trycua/cua/pull/7549) |
| **0.49.0、0.55.0** | 对开启辅助功能的 Chromium/Electron 窗口，驱动在读取被遮挡窗口的 AX 树前刷新待处理更新，也改善了 `set_value` 的读回。Chrome/Edge 首读可能等待网页 AX 树，频繁轮询也避免重复触发启用延时。`yk` 自身还会尝试唤醒 AX，首读延迟和成功率需要在实际窗口确认。[#7561](https://github.com/trycua/cua/pull/7561) · [#8133](https://github.com/trycua/cua/pull/8133) · [yk 适配层](../../packages/computer-runtime/src/cua-backend.ts) |
| **0.61.1** | Chromium、Electron 和 WebKit 的网页区域收到后台单次左键坐标点击时，会按指定 `x,y` 发送鼠标事件。Canvas 等依赖指针坐标的控件会直接受益。AX token 点击沿用原路径，坐标点击仍可能返回 `unverifiable`，需要观察界面结果。[#8099](https://github.com/trycua/cua/pull/8099) |
| **0.55.1、0.61.1** | Web AX 值延迟和终端批量输入的部分场景修复了重复键入。指定控件的 `type_text` 回退到按键事件时，会先确认目标获得焦点。确认失败时返回 `target_focus_unconfirmed`，避免把文字送入其他字段。焦点状态报告不完整的应用也可能触发该拒绝。[#8089](https://github.com/trycua/cua/pull/8089) · [#8128](https://github.com/trycua/cua/pull/8128) · [#8410](https://github.com/trycua/cua/pull/8410) |
| **0.51.2、0.52.4、0.59.2** | AX 控件身份已变化时，驱动可拒绝使用旧 token。附属 sheet 遮住父窗口控件时，驱动也会拒绝对父窗口控件的 token 点击。AX 遍历预算有限时会保留 sheet 上的 Open、Cancel 等按钮。这几项会改变原生文件选择器和弹层的读取与点击结果。[#7789](https://github.com/trycua/cua/pull/7789) · [#7614](https://github.com/trycua/cua/pull/7614) · [#7798](https://github.com/trycua/cua/pull/7798) |
| **0.52.1、0.57.0** | 驱动批量读取窗口范围和元素身份的额外 AX 字符串。SwiftUI 等应用通过 `AXTitleUIElement` 关联的标题也能用于给控件补标签。这些变化适用于 `yk` 已使用的 AX 路径。[#7854](https://github.com/trycua/cua/pull/7854) · [#8114](https://github.com/trycua/cua/pull/8114) |

## 新能力与兼容性

- **0.61.0 的 `ui_tree_revision` 需要调用方传回。** 通用 `get_window_state` 返回版本号，动作可以带回它。后续 AX 读取发现树变化后，驱动会在发送该动作前拒绝旧版本。这个机制依赖新的 AX 读取，`yk` 现有的观察版本和截图校验仍各自覆盖自己的证据。[#8611](https://github.com/trycua/cua/pull/8611) · [yk 观察类型](../../packages/computer-runtime/src/types.ts)
- **上游新增后台拖放、会话虚拟屏和 AX 链接 URL。** 分别在 0.50.0、0.58.0、0.62.0 加入。拖放支持符合条件的 AppKit 窗口。虚拟屏归创建它的会话管理，依赖 macOS 私有 API。原生 AX 读取得到的链接 URL 可作为结构化字段。当前 `yk` 的公开接口尚未接入这些能力。[后台拖放 #7730](https://github.com/trycua/cua/pull/7730) · [虚拟屏 #8146](https://github.com/trycua/cua/pull/8146) · [链接 URL #8674](https://github.com/trycua/cua/pull/8674)
- **0.48.0 移除了旧的会话升级和画中画接口。** 移除项包括 `escalate_session`、`get_session_state` 和实验性画中画配置。`yk` 当前使用嵌入式 SDK，以及自己的会话和步骤编排。未找到对这些旧接口或上游 `run_steps` 的调用。现有调用依赖的 SDK 入口和 `.node` / `.dylib` 文件布局在两个 npm 版本中一致，两个原生包的 dylib 最低部署目标均为 macOS 13.0。[0.48.0 发布说明](https://github.com/trycua/cua/releases/tag/cua-driver-rs-v0.48.0) · [yk SDK 装载](../../packages/computer-runtime/src/sdk.ts) · [发布脚本](../../scripts/package-release.ts)

## 验证范围

从 `16d5021` 导出的隔离副本更新了 SDK、macOS arm64 包和发布脚本中的固定版本，并用公共 npm registry 重建锁文件。使用本机 Bun 1.4.0，仓库声明的 Bun 1.3.14 尚未单独复测。

| 检查 | 结果 |
| --- | --- |
| `bun run typecheck` | 通过。 |
| npm 原生 SDK 加载 | 通过。检查了嵌入入口、权限状态函数、现有输入结构工厂和 64 位窗口 ID。 |
| 现有适配层、动作结果和 IPC 观察测试 | 47 项通过，0 项失败。[测试日志](/tmp/yk-cua-research.UjDOPT/targeted-tests.log) |
| `bun run package:release --version 2.5.0` | 打包成功。版本参数沿用仓库版本，仅用于本地候选包。[打包日志](/tmp/yk-cua-research.UjDOPT/package-release.log) |
| `YK_RELEASE_TESTS=1` 的打包闭环测试 | 18 项通过，0 项失败。覆盖编译版子进程、签名与 sidecar、请求去重和无桌面运行闭环。[测试日志](/tmp/yk-cua-research.UjDOPT/packaged-tests.log) |

真实桌面验证可集中在三组场景。连续抓取窗口截图并记录内嵌进程内存。在被遮挡的 Electron 窗口验证首读、坐标点击、输入读回和焦点拒绝。在原生文件选择器验证按钮仍可读取，并确认驱动拒绝用 AX token 点击父窗口的控件。
