import Decimal from "decimal.js";

export type MoneyOptions = {
  currency: string;
  decimalPlaces: number;
  rounding: Decimal.Rounding;
};

// A private constructor keeps callers' Decimal.set() from changing money rules.
const MoneyDecimal = Decimal.clone({ precision: 160 });

function places(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 20) throw new Error("小数位必须为 0–20 的整数");
  return value;
}

export function parseMoney(value: string): Decimal {
  if (typeof value !== "string" || !/^[+-]?\d+(?:\.\d+)?$/.test(value.trim())) {
    throw new Error("金额必须是普通十进制字符串");
  }
  // At most 60 digits per input; precision 160 also preserves widely separated scales.
  if (value.replace(/[^0-9]/g, "").length > 60) throw new Error("金额最多支持 60 位数字");
  return new MoneyDecimal(value.trim());
}

export function roundMoney(value: string, options: MoneyOptions): string {
  if (!options.currency.trim()) throw new Error("请明确币种");
  if (!Number.isInteger(options.rounding) || options.rounding < 0 || options.rounding > 8) throw new Error("舍入规则无效");
  return parseMoney(value).toFixed(places(options.decimalPlaces), options.rounding);
}

export function addMoney(values: readonly string[], options: MoneyOptions): string {
  const total = values.reduce((sum, value) => sum.plus(parseMoney(value)), new MoneyDecimal(0));
  return roundMoney(total.toFixed(), options);
}

export function formatMoney(value: string, options: MoneyOptions & { locale?: string }): string {
  // Format the decimal string in parts; never convert a large amount to Number.
  const rounded = roundMoney(value, options);
  const [integer, fraction] = rounded.replace(/^-/, "").split(".");
  const format = new Intl.NumberFormat(options.locale ?? "zh-CN", {
    style: "currency", currency: options.currency, minimumFractionDigits: options.decimalPlaces,
    maximumFractionDigits: options.decimalPlaces,
  });
  const grouped = new Intl.NumberFormat(options.locale ?? "zh-CN", { useGrouping: true }).format(BigInt(integer));
  const digitFormat = new Intl.NumberFormat(options.locale ?? "zh-CN", { useGrouping: false });
  const localizedFraction = fraction?.replace(/\d/g, digit => digitFormat.format(Number(digit)));
  return format.formatToParts(rounded.startsWith("-") ? -1 : 1).map(part => {
    if (part.type === "integer") return grouped;
    if (part.type === "fraction") return localizedFraction;
    return part.value;
  }).join("");
}

export { Decimal };
