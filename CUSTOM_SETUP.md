# 自定义部署说明（设备 Token + 上游自动同步）

本目录是 `OpenListTeam/OpenList-APIPages` 的 fork，仅保留少量自定义文件，方便后续合并上游更新。

## 新增/修改内容

- `wrangler.jsonc`：新增 D1 绑定 `CUSTOM_DB`（不写死 `database_id`，由 Cloudflare / Wrangler 自动创建并绑定）。
- `.dev.vars.example`：一键部署向导和本地开发使用的 Secrets 模板。
- `.github/workflows/sync-upstream.yml`：定时检查上游 Release，自动合并、构建、部署并回传状态。
- `src/custom/*`：设备 Token、百度令牌刷新、同步状态接口。
- `frontend/src/custom/*`：顶部失败警告条与右下角设备令牌管理面板。

## 方式一：一键部署（Deploy to Cloudflare 按钮）

点击 README 末尾“一键部署”处的 **Deploy to Cloudflare** 按钮，或直接打开：

```
https://deploy.workers.cloudflare.com/?url=https://github.com/luqin2007/OpenList-APIPages
```

流程：

1. 授权 GitHub 与 Cloudflare，Cloudflare 会把仓库克隆一份到你的账号。
2. 部署向导会自动识别 D1 绑定 `CUSTOM_DB` 并创建数据库名为 `openlist-custom-db` 的 D1 数据库，同时把 `database_id` 写回你账号下的仓库副本，无需手动建库或填 ID。
3. 按向导提示填写 `DEVICE_ADMIN_PASSWORD`、`SYNC_STATUS_TOKEN`（若未提示，部署后在 Worker 的 `设置 -> 变量和密钥` 补上即可）。
4. 部署完成后，在 Worker 的 `变量和密钥` 中把 `baiduyun_key`、`baiduyun_ext`、`MAIN_URLS` 改成自己的值（也可以先在仓库副本的 `wrangler.jsonc` 里改好再部署）。
5. 后续该仓库副本每次推送 `main` 都会由 Workers Builds 自动构建并部署。

> 注意：Cloudflare 一键部署要求仓库为公开仓库；表结构会在第一次请求时自动创建，无需执行 SQL 迁移。

## 方式二：Cloudflare 控制台直接连接 Git 仓库

1. 在 GitHub 创建自己的 fork（或空仓库）并推送 `main` 分支（本仓库 `origin` 已配置）。
2. 打开 Cloudflare Dashboard → `Workers & Pages` → `创建` → `导入存储库` / `连接到 Git`，选择你的仓库和 `main` 分支。
3. 构建配置：
   - **构建命令（Build command）**：留空即可（部署命令中的 `wrangler deploy` 会自动执行 `wrangler.jsonc` 里的 `build.command: npm run build-web`）；也可以填 `npm run build-web`。
   - **部署命令（Deploy command）**：保持默认 `npx wrangler deploy`。
4. 仓库中的 `wrangler.jsonc` 已声明 D1 绑定 `CUSTOM_DB` 且未写死 ID。项目使用的 Wrangler 版本为 `4.176.0`（>= 4.45.0），首次部署时会自动通过 Cloudflare API 创建 `openlist-custom-db` 数据库并绑定到 Worker，后续部署复用同一资源。
5. 部署完成后，在 Worker 的 `设置 -> 变量和密钥` 中添加：
   - `DEVICE_ADMIN_PASSWORD`：设备令牌管理面板密码。
   - `SYNC_STATUS_TOKEN`：GitHub Actions 上报同步状态用的随机字符串。
   - 把 `baiduyun_key`、`baiduyun_ext`、`MAIN_URLS` 改为自己的值（可直接修改仓库 `wrangler.jsonc` 后再次推送，或在控制台变量中设置）。

> 如果自动创建 D1 失败，可手动执行 `npx wrangler d1 create openlist-custom-db`，把输出中的 `database_id` 填入 `wrangler.jsonc` 的 `d1_databases[0]` 后重新部署，或在 Worker 绑定的 D1 中选择已有数据库（变量名保持 `CUSTOM_DB`）。

## 命令行部署（可选）

```bash
npm ci
npm run build-web
npx wrangler deploy
npx wrangler secret put DEVICE_ADMIN_PASSWORD
npx wrangler secret put SYNC_STATUS_TOKEN
```

说明：

- 不需要 `BAIDU_REFRESH_TOKEN` Secret。Worker 刷新百度令牌时直接使用已有的 `baiduyun_key`、`baiduyun_ext`（也兼容 `OPLIST_BAIDUYUN_KEY`、`OPLIST_BAIDUYUN_EXT`）。
- 真实百度 refresh_token 在部署后通过页面右下角“设备令牌” → 解锁 → “百度授权”保存一次到 D1（仅保存一次或更换授权时更新），设备端只拿设备 Token。
- `baiduyun_uid`（`OPLIST_BAIDUYUN_UID`）在上游源码中未被实际使用，可保持占位符。

## 配置 GitHub Secrets（用于自动同步）

在仓库 `Settings -> Secrets and variables -> Actions` 新增：

- `CLOUDFLARE_API_TOKEN`：具有 Workers Scripts 编辑权限的 Cloudflare API Token；若自动创建/绑定 D1，还需 `D1 编辑` 权限。
- `CLOUDFLARE_ACCOUNT_ID`：Cloudflare Account ID。
- `SYNC_STATUS_TOKEN`：与 Worker 上配置的值一致。
- `WORKER_URL`：Worker 访问地址，例如 `https://openlist-apis-page.<subdomain>.workers.dev`（不带末尾 `/`）。

`GITHUB_TOKEN` 由 Actions 自动提供，用于读取上游 Release、合并与推送。若仓库保护规则禁止自动推送，请在分支保护中允许 GitHub Actions 推送，或改用 Personal Access Token。

> 注意：如果同时启用 Cloudflare Workers Builds 的 Git 集成和本仓库的同步 Action，推送后可能会部署两次（代码相同，不影响结果）。

## 使用设备 Token

在 Worker 页面右下角点击“设备令牌”：

1. 输入部署时设置的 `DEVICE_ADMIN_PASSWORD` 解锁。
2. 首次使用时，在“百度授权”处粘贴一次真实百度 refresh_token 并保存（可用本工具的“服务端模式”通过 `baiduyun_key` / `baiduyun_ext` 完成一次百度授权得到）。
3. 输入设备名创建设备 Token（明文保存，可随时查看、复制、删除）。
4. 在 OpenList 的百度网盘存储中开启“使用在线 API”，API 地址填：

```
https://<你的 Worker 域名>/baiduyun/custom/renewapi
```

刷新令牌字段填写该设备的设备 Token。

上游原有 `/baiduyun/renewapi` 路由保持原样，不受影响。

## 上游自动同步行为

- 每 6 小时（以及手动触发）检查 `OpenListTeam/OpenList-APIPages` 最新正式 Release。
- 若 Release 尚未合并：尝试 `git merge` 对应 tag → 构建前端 → 使用 `wrangler.jsonc` 执行 `npx wrangler deploy` → 推送合并结果。
- 任一步失败（例如与自定义文件冲突）：不推送代码，并在 Worker 页面顶部显示红色警告条（含上游 tag 与 Actions 运行链接）。
- 下次手动重跑或定时重试成功后，警告条自动消失。
