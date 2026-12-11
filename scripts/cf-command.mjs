import "./require-cf-build.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { parseCfResult } from "./release-pipeline.mjs";

const execute = promisify(execFile);
const cf = new URL("../node_modules/cf/bin/cf", import.meta.url);
const root = new URL("../", import.meta.url);

export async function runCf(args, options = {}) {
  const actual = [...args];
  // cf@1.0.0 parses --batch as JSON text; it does not expand @file paths.
  if (options.batch) actual.push("--batch", JSON.stringify(options.batch));
  const { stdout, stderr } = await execute(process.execPath, [fileURLToPath(cf), ...actual], {
    cwd: root,
    env: process.env,
    shell: false,
    maxBuffer: 8 * 1024 * 1024,
  });
  return parseCfResult(args, stdout, stderr);
}
