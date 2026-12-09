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
