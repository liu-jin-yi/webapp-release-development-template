if (process.env.WORKERS_CI !== "1") {
  console.error("只允许在 Cloudflare Workers Builds 中安装依赖、编译、检查和部署。请通过发布平台提交源码。");
  process.exit(1);
}
