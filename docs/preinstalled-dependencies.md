# 预装依赖与公共能力复用

模板已在 `package.json` 中预装通用办公与界面依赖，并在 `components/office/`、`lib/office/` 中提供统一封装。**编码前先阅读本文档**，核对当前源码实际存在的公共入口、锁定版本和官方文档入口。

## 强制复用规则

以下场景必须优先使用模板公共入口，不允许在 `app/` 中自行重复实现等价能力：

| 场景 | 必须优先使用的公共入口 | 锁定依赖版本 | 官方文档 / llms.txt |
| --- | --- | --- | --- |
| 校验与共享 Schema | 直接导入 `zod` | `zod@4.6.7` | https://zod.dev/llms.txt |
| 表单 | `@/components/office/form` | `react-hook-form@7.93.0`、`@hookform/resolvers@7.0.16` | https://react-hook-form.com/llms.txt |
| 表格 | `@/components/office/data-table`、`@/lib/office/table` | `@tanstack/react-table@9.3.1` | https://tanstack.com/table/v9/llms.txt |
| CSV / XLSX | `@/lib/office/transfer`、`ExportButton`、`ImportDialog` | `papaparse@5.7.1`、`exceljs@4.4.0` | https://www.papaparse.com/docs 、 https://raw.githubusercontent.com/exceljs/exceljs/master/README.md |
| 富文本 | `@/components/office/rich-text-editor` | `@tiptap/core@3.35.2`、`@tiptap/react@3.35.2`、`@tiptap/pm@3.35.2`、`@tiptap/starter-kit@3.35.2` | https://tiptap.dev/llms.txt |
| 拖拽排序 | `@/components/office/sortable-list` | `@dnd-kit/react@0.5.4`、`@dnd-kit/helpers@0.5.4` | https://dndkit.com/llms.txt |
| 金额计算与格式化 | `@/lib/office/money` | `decimal.js@10.6.0` | https://mikemcl.github.io/decimal.js/ |

已有基础能力的官方文档入口：

- Base UI（`@base-ui/react@1.9.0`）：https://base-ui.com/llms.txt
- shadcn/ui：https://ui.shadcn.com/llms.txt
- Lucide 图标（`lucide-react@1.89.0`）：https://lucide.dev/llms.txt

强制要求：

- 涉及金额时，必须使用 `@/lib/office/money`（必要时使用其导出的 `Decimal`），不得在 `app/` 中另写浮点运算、分单位字符串运算或其他自建金额计算体系。
- 涉及校验、表单、表格、CSV/XLSX、富文本和排序时，先使用对应公共组件和工具；不要用普通 `Input`、手写受控表单、普通 `Table` 或手写 CSV 导入导出绕过已有封装。
- 不要以“本地没有 `node_modules`、无法本地执行类型检查”为由跳过查阅和复用；完整源码不包含依赖目录，类型检查与构建由远程 Workers Builds 执行。
- 如公共封装确实无法满足需求，再读取对应底层库的官方文档并基于锁定版本扩展；不得直接凭记忆套用其他版本的 API。
- 如因业务确有特殊要求未复用预装能力，必须在交付说明中写明使用场景、原因、替代实现和未复用的风险。

## 文档查阅与版本核对

1. 官方 `llms.txt` 通常是文档索引或路由文件，需要按当前任务继续读取其中链接的具体页面，不能只读索引就猜测 API。
2. 官方文档的 latest 版本可能高于模板锁定版本；一切以 `package.json` 和 `package-lock.json` 的实际版本为准，不引入锁定版本之外的新 API 或依赖。
3. `decimal.js`、`papaparse`、`exceljs` 没有官方 `llms.txt`，分别使用本地精简文档与官方入口：
   - [decimal.js 本地说明](dependencies/decimal.md)
   - [PapaParse 本地说明](dependencies/papaparse.md)
   - [ExcelJS 本地说明](dependencies/exceljs.md)
4. 官方文档读取失败或网络不可用时，先使用本目录的本地文档和 `docs/office-capabilities.md` 示例；仍无法确认 API 时停止受影响实现并报告具体阻塞，不静默降级为自研实现。
5. 不要为查阅文档在本地安装依赖、运行构建或类型检查。

## 旧应用与能力缺失

先确认当前源码是否实际包含对应的 `components/office`、`lib/office` 和已安装依赖：

- 新版模板具备对应公共入口时，按上表强制优先复用。
- 旧应用缺少对应公共组件或依赖时，沿用当前源码已有的实现方式，不新增依赖、不导入整包模板覆盖应用，并在交付说明中明确说明缺口。

具体组件 Props、调用示例和限制见 [办公能力](office-capabilities.md)。
