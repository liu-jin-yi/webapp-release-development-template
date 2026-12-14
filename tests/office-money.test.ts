import test from "node:test";
import { strict as assert } from "node:assert";
import { Decimal, parseMoney, roundMoney, addMoney, formatMoney } from "../lib/office/money.ts";

const cny = { currency: "CNY", decimalPlaces: 2, rounding: Decimal.ROUND_HALF_UP };

test("money preserves decimal sums and amounts beyond Number's safe range", () => {
  assert.equal(addMoney(["0.1", "0.2"], cny), "0.30");
  assert.equal(addMoney(["9007199254740993.01", "0.02"], cny), "9007199254740993.03");
  assert.equal(formatMoney("9007199254740993.01", cny), "¥9,007,199,254,740,993.01");
});

test("money uses explicit currency, precision and rounding", () => {
  assert.equal(roundMoney("1.005", cny), "1.01");
  assert.equal(roundMoney("-1.005", cny), "-1.01");
  assert.equal(roundMoney("1.005", { ...cny, rounding: Decimal.ROUND_HALF_EVEN }), "1.00");
  assert.equal(roundMoney("12.9", { ...cny, currency: "JPY", decimalPlaces: 0 }), "13");
  assert.throws(() => roundMoney("1", { ...cny, currency: "" }));
  assert.throws(() => roundMoney("1", { ...cny, decimalPlaces: -1 }));
});

test("money rejects malformed and non-string inputs", () => {
  for (const input of ["", "NaN", "Infinity", "1e2", "1,000", "1.2.3", "0x10"]) assert.throws(() => parseMoney(input));
  assert.throws(() => parseMoney(1 as unknown as string));
});

test("global Decimal configuration cannot change money arithmetic", () => {
  const original = Decimal.precision;
  try { Decimal.set({ precision: 2 }); assert.equal(addMoney(["12345.67", "0.01"], cny), "12345.68"); }
  finally { Decimal.set({ precision: original }); }
});
