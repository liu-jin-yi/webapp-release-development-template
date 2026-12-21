# 完整源码导入与按需查阅

“完整导入”表示当前版本清单中的每个文件都已落盘并匹配内容；“按需查阅”表示 AI 根据任务阅读相关源码。二者独立，不能把终端展示前 20 项、只读了部分文件或没有 node_modules 当成只收到部分源码。

## 导入流程

1. 通过 overview 核对当前应用 ID、准确页面、sourceVersion，阅读 source 及任务相关主题。
2. 调用 `app_release_download_source`，保存工具返回的完整 `files` 元数据、projectId、sourceVersion、snapshotHash。使用下载后实际返回的 `read_path`，不猜文件位置。
3. 使用新的独立工作目录。完整源码包括根目录配置、依赖声明、`components/ui`、文档及业务文件；普通提交仅允许编辑 `app/`，但可以读取其他源码。
4. 在 CreatorWeave Act 模式使用 run_python 执行 [标准库导入示例](import-template.py)。只填写实际下载路径、已授权的新目标目录，以及工具返回的完整下载计划；不要执行 ZIP 内的脚本。
5. 示例先核对完整清单与快照哈希，再验证归档路径、文件集合、字节数及 Git blob 哈希，所有文件校验完成后才落盘并保存上下文。不对文件名 URL 解码，不对源码换行或编码做转换。
6. 核对输出的导入数量与清单一致。上下文文件放在工程旁，保存完整文件元数据；不要提交它或带临时令牌的下载链接。应用或版本不同、有未回传编辑时保留原工程，导入新目录。

Git blob 哈希是 `SHA1(b"blob " + 原始字节数十进制 + NUL + 原始字节)`，不是直接对正文算 SHA-1。snapshotHash 对清单字段 path、size、mode、blobSha 按平台顺序序列化后计算 SHA-256；参考导入示例，不自行对字段、路径做 URL 解码。路径、数量或哈希不一致时停止并报告差异。

源码不包含 node_modules、Git 历史及凭据。`app/` 是编辑边界，不是解压或阅读边界；不允许按待修改路径筛选解压。归档中的 `%5Frelease` 是物理目录名，公开 URL `/api/_release` 不代表源码目录叫 `_release`。

## 编码前能力查阅

先读取 README 和 `docs/preinstalled-dependencies.md`（当前模板存在时），再核对 package.json、锁文件、components.json、tsconfig.json。枚举 `components/ui` 后按任务读取所需组件的实际导出、Props 和现有用法，不猜 React、图标库或组件库版本。涉及金额、校验、表单、表格、CSV/XLSX、富文本或排序时，按预装依赖导航强制优先复用 `components/office`、`lib/office` 及对应预装依赖，并核对锁定版本对应的官方文档/`llms.txt` 或本地说明。当前模板的 shadcn 基于 Base UI，不能直接照搬其他版本的 useToast、Radix 或 Sonner 示例。lucide 图标先查文档再核对安装版本导出；本地没有 node_modules 时使用可用工具查看精确版本声明，不安装依赖来探测。

随后按任务阅读相关页面、API、WebMCP 和数据层。报告已核对的源码版本、文件数量、组件路径及图标来源；不要声称已通读所有源码。完整导入、类型检查通过、工具返回成功都不能代替实际 UI 验收。
