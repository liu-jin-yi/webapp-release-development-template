# Webapp Release Development Template

固定的 vinext 全栈开发模板，供 CreatorWeave 编辑源码，由 Cloudflare Workers Builds 远程编译发布。

## Agent 开始前：完整导入，再按任务查阅

平台交付当前应用的完整源码快照，包含根目录配置、依赖声明、通用组件与业务文件，不是仅有 `app/` 的代码片段。`app/` 是普通源码回传的编辑边界，不是解压或阅读边界。源码不包含 `node_modules`、Git 历史和凭据；缺少这些内容不表示源码不完整。

完整解压全部文件后，按平台返回的 `files` 清单核对路径集合、文件数量、字节数、Git blob SHA-1 和执行权限；目录仅剥离归档顶层，不进行 URL 解码。路径、数量或内容不一致时停止并报告。上下文文件放在工程目录旁，保存完整文件元数据及 projectId、sourceVersion、snapshotHash，不只保存文件名。终端只展示前若干项不代表只解压了这些文件。步骤和标准库示例见 [完整源码导入与按需查阅](docs/source-import.md)。

编码前依次阅读本 README、[预装依赖与公共能力复用](docs/preinstalled-dependencies.md)、根目录依赖与锁文件、组件配置及路径别名，再枚举通用组件、阅读本次使用组件的实际导出和已有用法，最后阅读相关页面/API/WebMCP。涉及金额、校验、表单、表格、CSV/XLSX、富文本或排序时，必须按该导航文档优先复用预装公共入口与依赖，并按其指向核对锁定版本对应的官方文档/`llms.txt` 或本地说明。完整解压不等于已经读懂全部源码；无需一次性把所有文件放进上下文。简短报告已核对的版本、文件数量、组件及图标来源后再编码。

| 能力 | 入口与使用要求 |
| --- | --- |
| 依赖及版本 | `package.json` 和 `package-lock.json`；本地不安装依赖、不猜版本 |
| 组件库与别名 | `components.json`、`tsconfig.json`；当前是 shadcn Base UI，`@/` 指向工程根目录 |
| 通用 UI | `components/ui/`；允许读取、组合复用，普通应用提交不能修改该目录 |
| 通用办公能力 | 必须优先复用 `components/office/`、`lib/office/` 与已预装依赖（`zod`、`react-hook-form`、`@tanstack/react-table`、`papaparse`、`exceljs`、`@tiptap/*`、`@dnd-kit/*`、`decimal.js`），不得在 `app/` 中自行重复实现等价的表单、表格、CSV/XLSX、富文本、排序或金额能力；强制规则、锁定版本与官方文档入口见 [预装依赖与公共能力复用](docs/preinstalled-dependencies.md)，用法见 [办公能力](docs/office-capabilities.md) |
| 图标 | 默认业务图标使用已安装的 `lucide-react`；先读取 https://lucide.dev/llms.txt 并核对精确版本导出；现有组件的 Hugeicons 实现保留，已有应用统一使用其他已安装库时可沿用 |
| 数据同步和 Toast | `app/components/AppDataProvider.tsx`、`app/lib/client/data-sync.ts`，完整接入示例见 [数据同步与通用 Toast](docs/data-sync.md) |
| 数据库 | `app/lib/server/database.ts`；客户端只调用真实业务 API |
| WebMCP | `app/components/WebMCPTools.tsx`；沿用当前文档注册入口、共用业务 actions 和数据同步能力 |

常规 UI 图标禁止手写 SVG 路径、复制图标路径、用 CSS 或字符替代图标库。缺少本地依赖时通过可用文档工具核对精确版本声明，不因担心构建失败而静默降级。使用实际组件 API，不直接套用 Radix 版 shadcn、useToast 或 Sonner 示例。

模板已经统一挂载一个 shadcn Toaster。页面和 WebMCP 写入使用共用的 mutateData 入口，相关视图通过 useDataRefresh 重新查询；提示区分“数据已保存”“数据已更新”和“数据已保存，界面更新失败”。普通查询不弹成功通知，批量操作合并提示，正在编辑的数据保留草稿并提示冲突。不要为刷新数据重载页面或 iframe，也不需要增加 WS/SSE。业务开发仍需实现真实 API、查询订阅及错误处理，模板不会猜测业务资源关系。

## 创建测试应用

在 GitHub 使用 **Use this template → Create a new repository** 创建私有 `webapp-release-demo`。不要把 Agent 的开发提交写回模板。

在 Cloudflare 建立 Worker `webapp-release-demo` 并连接应用仓库的 `main` 分支。远程环境选择 Node 24，保留 package-lock.json。Build command 留空，Deploy command 设置为 `npm run deploy`，禁用非生产分支预览。

在 **Build variables** 中配置：

| 变量 | 值 |
| --- | --- |
| APP_WORKER_NAME | webapp-release-demo |
| PLATFORM_ORIGIN | 平台的 HTTPS origin，例如 https://app-release.account.workers.dev，不带尾斜杠 |

CF 默认注入 WORKERS_CI_COMMIT_SHA，配置会把它作为 RELEASE_COMMIT_SHA 绑定到部署应用。`GET /api/_release` 和 iframe 就绪消息用于核对真实部署版本。

## 应用数据库

模板在 `cloudflare.config.ts` 中固定声明 `DB: bindings.d1(...)`，数据库名为 `<APP_WORKER_NAME>-db`。每个应用使用自己的数据库，禁止绑定发布平台的 `app-release` 数据库。当前锁定的 `cf@1.0.0` 在首次远程上传待发布版本时自动创建缺失的 D1；后续发布复用同一 Worker 的数据库，不通过变更应用名称或重新建库解决错误。数据库不属于 Git 仓库，重新发布不会清空数据。

应用构建部署 token 除 Workers 部署权限外，还需要目标账号的 D1 创建和 SQL 写入权限，用于流水线建库及迁移。若自动建库失败，在远程构建日志中核对 D1 权限；不要把发布平台状态中的“发布平台 D1 数据库绑定”误认为应用数据库已就绪。管理员也可预先创建应用专属 D1，在该应用的 Build variables 中设置 `APP_DATABASE_ID` 固定数据库 ID；已有数据时必须固定原数据库，不能切换到新库。

服务端从 `@/app/lib/server/database` 导入 `getDatabase()` 或 `getMigratedDatabase()`。`@/` 指向工程根目录，`@/lib/...` 不指向 `app/lib/...`。客户端不能导入这些服务端模块，只能调用业务 API。只使用明确的 `env.DB`，禁止遍历绑定或用 `typeof binding.prepare === "function"` 猜数据库：ASSETS 等 RPC 绑定可能误通过该检查，调用时才报 `The RPC receiver does not implement the method "prepare"`。

`GET /api/hello` 只执行 `SELECT 1 AS ok`，不建表、不写业务数据。成功返回 `database: { binding: "DB", reachable: true }`；缺少绑定或查询失败返回 HTTP 503。发布平台应在这一探测成功后才确认应用健康；健康探测不代表业务 CRUD 已完成验收。

### 建表和迁移

在允许编辑的 `app/lib/server/migrations.ts` 中按 ID 递增追加迁移，每个 `statements` 元素只包含一条 SQL。例如：

```ts
import type { DatabaseMigration } from "./database-core.ts";

export const migrations: readonly DatabaseMigration[] = [
  {
    id: "0001_create_items",
    statements: [
      "CREATE TABLE items (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    ],
  },
];
```

Agent 追加迁移源码并正常提交发布，CF 远程流水线会在切换正式流量前执行迁移。业务 API 在参数校验和权限校验后调用 `await getMigratedDatabase()`，这里只读核对所需迁移是否完成，不执行建表或字段修改；未就绪时返回错误。迁移和成功标记在同一个 D1 `batch` 事务提交，单项失败会回滚且不记录成功。已应用的迁移有校验和，不能修改、删除或重排；字段变更用新的迁移 ID 追加，不能 `DROP TABLE` 后重建来掩盖错误。迁移错误必须让当前业务操作失败，不能返回空列表或保存成功。

API 中的数据库操作示例（放在服务端业务函数内，先校验并授权 `id`、`title`；不要开放通用 SQL 接口）：

```ts
import { getMigratedDatabase } from "@/app/lib/server/database";

const db = await getMigratedDatabase();
// 新增：await 写入成功后再返回 API 成功。
await db.prepare("INSERT INTO items (id, title) VALUES (?, ?)").bind(id, title).run();
// 查询真实记录。
const item = await db.prepare("SELECT id, title, created_at FROM items WHERE id = ?").bind(id).first();
// 修改、删除时用 meta.changes 判断目标是否存在，不能伪报成功。
const updated = await db.prepare("UPDATE items SET title = ? WHERE id = ?").bind(title, id).run();
const removed = await db.prepare("DELETE FROM items WHERE id = ?").bind(id).run();
```

这些是开发示例，没有预置公开的业务写入入口；新增业务 API、界面和 WebMCP 工具时必须共用相同的业务逻辑与权限。远程 `npm run check` 使用真实 SQLite 回归验证 RPC 误识别、重复迁移、数据保留、失败回滚、并发迁移和数据库隔离。发布后仍需用已授权测试数据执行写入、重新查询、刷新和重新打开验证。

### 发布前自动迁移

`npm run deploy` 现在执行受远程环境检查保护的 `scripts/deploy-with-migrations.mjs`，顺序固定为：计算迁移清单指纹 → Vite 构建 → `cf workers versions create --prebuilt` 上传不接流量的版本 → 读取该精确版本的实际 DB ID → 执行迁移及回读校验 → 写入该版本的完成记录 → 应用 triggers → 切换该版本到 100% 流量。首次发布也使用相同流程，不通过先上线一个未迁移的版本来初始化。上传失败或无法取得版本、绑定等准确信息时直接停止，不退回普通 deploy。

`scripts/cf-command.mjs` 使用无 shell 的 `execFile`，将 `JSON.stringify(batch)` 的内容直接作为 `cf d1 query --batch` 的一个参数。当前锁定的 `cf@1.0.0` 不支持 `--batch @文件路径`，这种写法会在执行 SQL 前报 `Invalid JSON in --batch`。远程回归会用实际安装的 CLI 和 `--dry-run` 核对请求内容，覆盖多条 SQL、换行、中文、引号及绑定参数，不向数据库发送查询。

流水线使用 cf 的 D1 batch 查询适配器复用同一份 TS 迁移执行器和 `_app_schema_migrations` 历史，不另建一套 SQL 文件或 CLI 迁移账本。迁移完成记录保存在 `_app_release_migrations`，按版本 ID 分别记录 commit、Worker 和迁移指纹；重复执行不会重复迁移，旧版本的完成记录继续保留。切流前核对原活动版本的 DB ID 未改变、流量没有被其他发布更新；切流响应丢失时只查询结果，不自动再次发起切流。

受保护的 `/api/_release` 会只读核对当前版本的迁移历史与完成记录，未就绪返回 503。发布平台还会读取该活动版本的 `RELEASE_MIGRATION_PROTOCOL` 和 `RELEASE_SCHEMA_HASH`，与接口返回的版本 ID 和指纹比对，通过后才标记发布成功。普通页面、业务 API、WebMCP 和 `/api/hello` 不执行迁移，也不开放通用 SQL 或公网迁移接口。

`RELEASE_SCHEMA_HASH` 由脚本在远程构建时自动传入，`RELEASE_MIGRATION_PROTOCOL`、`RELEASE_WORKER_NAME` 和 `RELEASE_VERSION` 由模板声明，无需管理员新增环境变量或迁移密钥。仍使用已有的 APP_WORKER_NAME、CF 构建凭据和自动注入的 WORKERS_CI_COMMIT_SHA。不要绕过该脚本执行 `cf deploy` 或让 Agent 编辑发布基础设施。

迁移必须兼容仍在运行的旧代码，优先先增加字段、补齐数据并发布兼容代码，后续版本再清理旧字段。数据库升级不能随代码回退自动撤销；迁移成功但后续上传设置、切流或健康检查失败时，已完成迁移会保留，修复后按原记录继续，不删除标记或清空数据库。旧版本只读检查允许兼容的追加迁移，但发布执行器拒绝把数据库迁移回旧清单。

远程回归额外覆盖业务请求不执行迁移、版本完成记录匹配、首次与后续发布、失败阻止切流、DB ID 漂移、外部发布冲突及切流响应丢失后的只读对账。代码及本地差异检查不代替真实 CF 验收。

### 已有应用升级

更新模板并切换平台的 `TEMPLATE_SHA` 只影响新应用。已知旧模板可使用发布平台的 `app_release_upgrade_database_binding`，传当前 projectId、最新 baseSourceVersion 和幂等键；服务端精确校验旧配置后只暂存 DB 声明，保留已有业务改动。成功后重新下载返回的 sourceVersion，再正常发布；升级工具不自动部署，也不补写业务访问层或升级本节的发布前迁移流水线。自定义配置或已有业务数据库需由管理员单独核对，不能自动切换新库。保留现有业务源码、数据和版本历史，不能重新导入整个模板覆盖或直接 push 绕过平台源码基线。仅在控制台临时添加绑定不足以替代源码中的数据库声明。应用 Agent 的普通 app/ 提交权限仍不能修改 cloudflare.config.ts；工具不存在或不支持当前配置时报告管理员，不探测或反复提交受保护配置。

从旧的请求触发迁移实现升级时，先发布一次迁移清单和表结构不变的基础设施更新，确认全部流量已使用只读检查，再在下一次发布追加字段迁移，避免旧执行器因新迁移历史拒绝请求。

数据库的备份、保留和删除由管理员管理；当前发布平台的删除应用流程只删除仓库、Worker、Builds 和平台记录，不会自动删除这个独立 D1。删除应用前记录 DB ID；再次使用同名资源前先核对归属，不自动接管遗留数据库。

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


## 发布前恢复点与维护控制

从发布平台固定模板创建的应用通过 `APP_PROJECT_ID` 启用 `RELEASE_RECOVERY_PROTOCOL=1`。`worker-entry.ts` 使用 `release-control.ts` 包装 HTTP 入口，经平台的 `ApplicationControl` 服务绑定核对精确应用版本。维护关闭时返回 503；业务请求、响应流和 `ctx.waitUntil` 工作全部结束才归还租约。静态构建资源保留现有处理方式。

远程 `npm run deploy` 先构建、上传候选版本，再凭 Builds Secret `PLATFORM_RELEASE_KEY` 请求迁移许可。平台关闭业务访问、排空原请求，并将实际成功版本与 D1 原生书签登记成恢复点后，CI 才能迁移、写入完成回执并切流。各迁移及切流阶段核对许可，无法取得许可就停止，不能退回普通部署。平台健康验证完成后开放访问。CI 不自行执行 Time Travel，也不因为网络超时推断发布已经失败。

相关配置由平台管理：`APP_PROJECT_ID`、`PLATFORM_WORKER_NAME`、`PLATFORM_ORIGIN`、`PLATFORM_RELEASE_KEY`；升级已有应用时使用 `APP_DATABASE_ID` 固定实际数据库。发布控制凭据只作为 Builds Secret，不绑定到应用运行时，不写入源码、页面、WebMCP 或日志。模板自身没有 `APP_PROJECT_ID`，不会作为应用恢复目标。

维护控制与恢复凭据属于基础设施，不修改 `cloudflare.config.ts`、`worker-entry.ts`、`release-control.ts`、`scripts/recovery-client.mjs`、发布脚本和 `app/lib/server/database-core.ts`。业务迁移仍只追加到 `app/lib/server/migrations.ts`；业务请求不执行迁移。不要绕过流水线直接切流。

只支持通过该入口处理的 HTTP 业务，必须等待数据库写入或将后台工作交给 `ctx.waitUntil`。WebSocket、队列、定时任务、未登记异步写入或其他外部存储尚未接入配套恢复；不要绕过维护门增加这些写入入口。旧协议应用首次受控升级不允许同时增加业务迁移，没有可回退的原协议配套版本。

用户在平台当前应用的“版本与数据 → 恢复点”执行应用与整库配套恢复；会覆盖恢复点之后的数据、表结构及迁移记录，保留开发源码和草稿。首版只使用 D1 原生窗口，免费 7 天、付费 30 天，Worker 版本不可用或书签过期则不能恢复。结果未知时维持维护，并核对同一任务，不重复发送恢复请求。

新增许可顺序、响应流与后台租约、请求重试和凭据脱敏用例，仍由本仓库现有 CF Workers Builds 的 `npm run check` 执行。本地只编辑和静态审查，真实维护、Time Travel 与失败补偿需使用可丢弃应用远程演练。

### 请求生命周期日志

`release-control.ts` 记录 `event=application-request`、`source=application` 的 JSON 日志，并在登记请求时把随机生成的 `requestId`、HTTP 方法和不含查询参数的路径传给平台。平台使用同一个请求 ID 和返回的 `leaseId` 关联持久化登记、释放与排空阻塞记录。正常路径包含 `request_started`、`admitted`、`handler_completed`、`response_started`（仅首个块）、`response_completed`、`finish_started` 和 `finish_completed`。日志还包含版本、耗时、`handlerDone`、`bodyDone`、后台任务数和已读取响应的块/字节数；不输出响应内容。

客户端中断、底层流取消、流读取失败、后台任务开始/结束/失败、后台登记失败和释放 RPC 失败均有独立阶段。每项后台任务有一个 `backgroundId`。排查时先从平台 `drain_blocked.pending` 找到请求 ID，再查询应用侧最后阶段；`finish_failed` 对照平台 `finish_committed`，可区分未完成释放与回执丢失。日志不包含请求体、Cookie、授权头、探测凭据、原始异常消息或堆栈；只输出固定错误分类。日志失败不会改变业务结果，也不会增加释放重试或超时清空租约。

需要先部署平台的可选请求上下文支持，再升级应用入口。提交模板及远程检查通过、更新平台固定模板 SHA 后，新建应用使用新版入口；已有应用需通过平台现有恢复基础设施升级流程暂存并正常发布，不会自动覆盖业务源码。历史请求缺失的上下文不能补录。取消、响应读取、后台拒绝、释放失败、上下文关联与脱敏回归用例随模板现有 CF `npm run check` 执行；本地仅静态审查及差异检查。

### 租约申请期间的请求取消

入口在发出 `admit` 前将本次申请、处理及必要的响应取消收尾登记到原始 `ctx.waitUntil`，防止客户端在平台登记租约后、应用收到租约 ID 前断开，导致调用链被直接取消。已经取消的请求不申请租约；申请过程中取消则等待登记结果，拿到 ID 后跳过业务处理并释放，内部返回无响应体的 499。处理函数已开始时，等待其结束，再取消未交付的响应；底层流取消未完成时，即使挂起的读取返回 EOF，也不提前释放。业务登记的后台工作仍须全部结束。正常响应末尾的 `finish` RPC 另外登记到原始 `ctx.waitUntil`，避免最后一次释放随 HTTP 上下文结束而中断；不计入业务后台任务数，不增加释放重试。

这是一段有界的执行保护，受 Cloudflare 客户端断开后最多 30 秒的 `waitUntil` 限制，不能覆盖执行器崩溃或永久不结束的业务。无法确认完成时仍保留租约，不增加超时删除。原有两条历史记录不会因部署模板或平台而自动清除；应用必须实际升级 `release-control.ts` 才会使用修复，已有阻塞任务仍须先核对和收尾。模板兼容日期 `2026-12-09` 已默认支持断连时触发请求 signal，无需新增兼容标志。延迟登记回执、预先取消、处理途中断连、异步流取消及最终释放保护的回归用例由模板现有 CF 检查运行。

参考：[Workers 执行上下文与 waitUntil](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil)、[请求 signal](https://developers.cloudflare.com/workers/runtime-apis/request/)、[RPC 生命周期](https://developers.cloudflare.com/workers/runtime-apis/rpc/lifecycle/)。
