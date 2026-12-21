# decimal.js 本地说明（10.6.0）

优先使用 `@/lib/office/money` 导出的 `Decimal`、`parseMoney`、`roundMoney`、`addMoney`、`formatMoney`，不要自行编写 `Number` 浮点金额运算或另一套分单位换算工具。

```ts
import { Decimal, addMoney, roundMoney, formatMoney, parseMoney } from "@/lib/office/money";

const cny = { currency: "CNY", decimalPlaces: 2, rounding: Decimal.ROUND_HALF_UP };
addMoney(["0.1", "0.2"], cny); // "0.30"
roundMoney("1.005", cny); // "1.01"
formatMoney("9007199254740993.01", cny); // "¥9,007,199,254,740,993.01"
parseMoney("12.34").times("2").toFixed(2, cny.rounding);
```

要点：

- 金额输入使用普通十进制字符串，不接受指数、千分位、`NaN`、`Infinity`；单个输入最多 60 位数字。
- 模板封装使用独立构造器，避免全局 `Decimal.set()` 影响计算结果；币种、小数位（0–20）和舍入规则由调用方明确提供。
- 展示非 ISO 币种或业务自定义大写金额时，继续使用 `parseMoney` / `Decimal` 做精确运算，再对字符串做展示格式化，不要转回 `Number` 计算。
- API、JSON 和数据库字段始终保存金额字符串。
- 官方 API 文档：https://mikemcl.github.io/decimal.js/
