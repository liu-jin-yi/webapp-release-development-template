# Webapp Release Development Template

固定的 vinext 全栈开发模板，供 CreatorWeave 编辑源码，由 Cloudflare Workers Builds 远程编译发布。

## 创建测试应用

在 GitHub 使用 **Use this template → Create a new repository** 创建私有 `webapp-release-demo`。不要把 Agent 的开发提交写回模板。

在 Cloudflare 建立 Worker `webapp-release-demo` 并连接应用仓库的 `main` 分支。远程环境选择 Node 24，保留 package-lock.json。Build command 留空，Deploy command 设置为 `npm run deploy`，禁用非生产分支预览。

在 **Build variables** 中配置：

| 变量 | 值 |
| --- | --- |
| APP_WORKER_NAME | webapp-release-demo |
| PLATFORM_ORIGIN | 平台的 HTTPS origin，例如 https://app-release.account.workers.dev，不带尾斜杠 |

CF 默认注入 WORKERS_CI_COMMIT_SHA，配置会把它作为 RELEASE_COMMIT_SHA 绑定到部署应用。`GET /api/_release` 和 iframe 就绪消息用于核对真实部署版本。

## 编辑边界

只在 CreatorWeave Act 模式中编辑源码；不在本地或网页工作区运行依赖安装、dev server、编译或部署。npm 脚本带远程环境检查。所有安装、类型检查、构建和部署均在 Cloudflare 执行。

首期通过平台修改 app/ 下的文本源码，保留 app/layout.tsx、app/api/%5Frelease/ 和 app/components/ReleaseReporter.tsx；平台会拒绝修改这些版本报告文件。`/api/hello` 用于全栈演示与健康检查。

不使用 Service Worker、图片优化和持久页面缓存。应用只允许 PLATFORM_ORIGIN 对应的平台嵌入 iframe；GitHub 私有仓库不会使默认 workers.dev 应用地址自动变成私有访问。

## 版本接口路由

版本接口源码位于 `app/api/%5Frelease/route.ts`，公开 URL 仍为 `/api/_release`。App Router 会排除以 `_` 开头的私有目录，不能将源码目录直接命名为 `_release`。

CF 中的 `npm run check` 会通过当前锁定 vinext 的路由扫描器，确认 `/api/_release` 确实映射到版本接口文件；仅有 TypeScript 通过不足以保证接口已注册。此检查只在 CF Workers Builds 运行。

## WebMCP

每次新增、修改或删除业务功能，都要同步维护对应的 WebMCP 工具及其 Schema、描述和行为提示；不能只保留示例工具。沿用客户端入口注册工具，复用页面实际使用的业务逻辑、权限与 API；执行时校验参数、响应 AbortSignal，返回可 JSON 序列化的结果和可理解的业务错误。读操作声明 readOnlyHint，涉及重要副作用时声明 consequentialHint，外部数据声明 untrustedContentHint。组件卸载时通过注册用的 AbortController 注销工具。

根布局将服务端配置的 `PLATFORM_ORIGIN` 传给 `WebMCPTools`；组件仅接受准确的 HTTPS origin，并在 `registerTool` 第二个参数设置 `exposedTo`。业务工具也必须沿用此配置，不能使用任意父窗口来源或通配来源。缺少或无效配置时，工具仅同源可见。

发布平台为预览 iframe 委派 `allow="tools"`，使用 `getTools({ fromOrigins: [应用 origin] })` 发现后，按工具的 source/window 与 origin 限定当前 iframe，再把原始 Tool 描述符传入 `executeTool`。在平台应用页可调用 `app_release_get_app_tools` 获取全部工具元数据，调用 `app_release_call_app_tool` 并传入 `toolName`、`arguments` 执行业务工具。平台只在预览已确认就绪时中转调用；返回值是应用数据，超时、取消或刷新后不要自动重试写操作。

模板固定依赖 `@w3c/webmcp-polyfill@0.2.0`，并同步维护 `package-lock.json`。实际依赖安装仍由 Cloudflare Workers Builds 完成，不在本地绕过远程环境检查。

根目录的 `instrumentation-client.ts` 使用 `@w3c/webmcp-polyfill/auto`，由 vinext 在客户端 hydration 前加载，为页面准备 `document.modelContext`。有原生 API 时保留原生实现；SSR 阶段不会访问浏览器文档。运行页面需要 HTTPS 和受支持的浏览器。用法参考 [官方文档](https://github.com/w3c-oss/webmcp-polyfill#usage)。

根布局挂载 `app/components/WebMCPTools.tsx`，注册只读示例工具 `get_app_info`，返回当前页面的 `title` 和 `pathname`。组件卸载时通过 `AbortController` 注销工具；后续业务页面可以沿用这一方式注册自己的工具，不要在服务端组件中直接访问 `document`。polyfill 的初始化不代表已连接 Agent，CreatorWeave 仍需浏览器扩展来发现和调用页面工具。

部署新版模板创建的应用后，可在应用自身的浏览器标签页控制台验证：

```js
const context = document.modelContext;
if (!context) throw new Error("WebMCP 未就绪，请检查 HTTPS 和浏览器支持");
const tool = (await context.getTools()).find(item => item.name === "get_app_info");
if (!tool) throw new Error("示例工具尚未注册，请等待页面加载完成");
console.log(await context.executeTool(tool, {}));
```

预期获得当前页面标题和路径。修改示例组件后，还应验证组件重新挂载不会重复注册，并确认现有 `/api/_release` 和 iframe 就绪报告仍正常。类型检查、版本路由检查及构建继续由远程 `npm run check` 和发布流水线执行。

模板修改提交到 GitHub 后，需要将发布平台的 `TEMPLATE_SHA` 更新到该提交的完整 SHA，新建应用才会采用这个版本；已有应用不会自动升级。
