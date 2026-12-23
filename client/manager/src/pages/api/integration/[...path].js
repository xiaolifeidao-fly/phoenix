import { createProxyMiddleware } from "http-proxy-middleware";
import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.join(process.cwd(), "configs", ".env") });

// Stream the original JSON so long IDs, byte lengths, batch errors and trace headers survive.
export const config = { api: { bodyParser: false, externalResolver: true } };

const prefix = (process.env.APP_URL_PREFIX || "").replace(/\/+$/, "");
const basePath = (process.env.APP_BASE_PATH ?? "/suffer-web").replace(/^\/+|\/+$/g, "");
let proxy;

export default function handler(req, res) {
  const target = process.env.SERVER_TARGET;
  if (!target) return res.status(503).json({ error: "管理服务地址未配置" });
  proxy ??= createProxyMiddleware({
    target,
    changeOrigin: true,
    pathRewrite(url) {
      const relative = basePath && url.startsWith(`/${basePath}/`) ? url.slice(basePath.length + 1) : url;
      return relative.replace(/^\/api\//, `${prefix}/`);
    },
  });
  return proxy(req, res);
}
