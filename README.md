# 错题本

网页和 Android 共用同一套 Vue 界面，访问同一个 Node.js API。MySQL 保存账号、题目、图片、分类、标签、笔记、复习进度及加密的 AI 设置。网页和 APK 都不直接连接数据库。

登录后可在「设置 → 修改密码」输入当前密码和新密码。修改成功后，当前设备保持登录，其他设备需用新密码重新登录。

- [产品需求](PRD.md)
- [执行计划](IMPLEMENTATION_PLAN.md)

## 在电脑上开发

需要 Node.js 24、npm 和 Docker。从仓库根目录启动一个仅本机可访问的 MySQL 8.4 LTS 实例（已有独立开发库也可以直接使用）。

```sh
npm ci
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)
MYSQL_PASSWORD=$(openssl rand -hex 24)
export MYSQL_ROOT_PASSWORD MYSQL_PASSWORD

docker run -d --name mistake-collection-mysql \
  -p 127.0.0.1:33306:3306 -v mistake_collection_dev:/var/lib/mysql \
  -e MYSQL_ROOT_PASSWORD -e MYSQL_DATABASE=mistake_collection \
  -e MYSQL_USER=mistake -e MYSQL_PASSWORD mysql:8.4

export DATABASE_URL="mysql://mistake:${MYSQL_PASSWORD}@127.0.0.1:33306/mistake_collection?allowPublicKeyRetrieval=true"
unset MYSQL_ROOT_PASSWORD MYSQL_PASSWORD
```

等 `docker logs mistake-collection-mysql` 显示数据库可连接后，执行：

```sh
npm run db:init
printf '为测试账号输入密码（至少 7 位，且包含英文字母和数字）：'
read -rs ACCOUNT_PASSWORD; printf '\n'
printf '%s' "$ACCOUNT_PASSWORD" | npm run user:add -- tester@example.com
unset ACCOUNT_PASSWORD
npm run build
npm start
```

打开 `http://127.0.0.1:5175/`，用刚创建的账号登录。开发前端时另开终端运行 `npm run dev`，Vite 将 `/api` 转发给 `5175`。`DATABASE_URL` 也可写入不提交的 `.env.local`。`allowPublicKeyRetrieval=true` 只用于上面的本机回环连接，不要用于不受信任的数据库网络；下面的部署使用容器间 Unix socket。

## 部署到自己的云服务器

准备一台装有 Docker Compose 的服务器。当前配置通过 HTTP 提供服务，安全组只开放 **80**，不开放 MySQL 端口。Caddy 转发网页与 API，MySQL 用专用数据卷持久化，且不接入网络。HTTP 不加密，会明文传输登录密码、会话令牌和错题数据；仅限临时测试账号与非敏感数据。正式使用前应部署 HTTPS。

```sh
cp .env.example .env
chmod 600 .env
```

在 `.env` 中设置 `APP_DOMAIN`（只填域名，如 `mistakes.example.com`），并用两次 `openssl rand -hex 24` 分别生成 `MYSQL_ROOT_PASSWORD` 和 `MYSQL_PASSWORD`。如启用 AI，同时配置下节的 AI 加密密钥。然后执行：

```sh
docker compose up -d --build
docker compose ps
printf '为使用者输入密码（至少 7 位，且包含英文字母和数字）：'
read -rs ACCOUNT_PASSWORD; printf '\n'
printf '%s' "$ACCOUNT_PASSWORD" | docker compose exec -T app npm run user:add -- user@example.com
unset ACCOUNT_PASSWORD
```

打开 `http://你的服务器IP/`（例如 `http://39.106.28.18/`）。MySQL 的初始化脚本只在数据卷为空时运行。更新代码后用 `docker compose up -d --build` 重建服务，**不要用 `docker compose down -v` 更新**，它会删掉数据卷。

定期备份 MySQL（包含图片）：

```sh
umask 077
mkdir -p "$HOME/mistake-backups"
docker compose exec -T db sh -c 'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec mysqldump --single-transaction --hex-blob --set-gtid-purged=OFF -uroot "$MYSQL_DATABASE"' > "$HOME/mistake-backups/mistakes-$(date +%F-%H%M%S).sql"
```

备份含私人错题和账号资料，应加密存放。单独保存 `.env` 中的 AI 加密密钥：没有它，恢复后的旧提供商 Key 无法解密。先在独立数据库验证备份能恢复，再用于正式恢复。

**从 0.3.0 升级：** 0.4.0 使用新 MySQL 数据库，不会删除此前的 Supabase 库或图片，也不会自动导入旧账号、试录题目和 AI 配置。如需迁移旧资料，保留旧库并单独安排迁移；0.3.0 的 APK 仍访问旧后端，新后端需装新的 APK。

## 构建 Android APK

需要 JDK 21 和 Android SDK Platform 37（`platforms;android-37.0`），设置 `ANDROID_HOME`。

```sh
VITE_API_URL=https://mistakes.example.com npm run build   # 正式部署使用 HTTPS 地址
npx cap sync android
(cd android && ./gradlew assembleDebug)
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

本地联调改用 `VITE_API_URL=http://127.0.0.1:5175 npm run build`，并执行 `adb reverse tcp:5175 tcp:5175`。APK 里只包含服务网址，没有数据库或 AI 密钥。

针对 `39.106.28.18` 的临时联调可用 `VITE_API_URL=http://39.106.28.18 npm run build` 后按上面步骤构建 Debug APK，不需要 `adb reverse`。HTTP 不加密，只用临时账号和测试数据；Release APK 仍要求 HTTPS。

## AI 答案解析（可选）

- `AI_KEY_ENCRYPTION_KEY`：用 `openssl rand -base64 32` 生成，保存在服务端，不进入 APK 或 Git。
- `AI_ALLOWED_HOSTS`：可选。留空时可直接在设置里添加公网 HTTPS 提供商；如要只允许指定域名，填写逗号分隔的白名单（如 `api.openai.com,api.example.com`）。已有部署若配置了白名单，会继续按原名单限制。两种模式都拒绝内网地址和重定向。

启用后，在应用「设置 → AI 设置」里填写 OpenAI 兼容的 Base URL、模型 ID 和 API Key，选择 Chat Completions 或 Responses。文字和读图各有独立的内置样例。在「录入错题」页添加题干或题图后，选择提供商，再点「生成答案和解析」，即可一次生成并填入两栏。题干完整时可选择「仅用文字生成」。生成只向所选提供商发送本题题干以及本次使用的题图，用户核对、修改答案和解析后保存。编辑已保存的错题时仍可只采用解析。

## 验证

```sh
npm run typecheck
npm test
npm run build
MYSQL_TEST_URL='mysql://账号:密码@127.0.0.1:端口/独立数据库_test?allowPublicKeyRetrieval=true' npm run test:integration
```

集成测试只接受回环地址和名称以 `_test` 结尾的专用数据库，建立并清理自己的临时账号。覆盖登录、修改密码、跨账号隔离、分类、图片与题目原子保存、复习规则、评分冲突和模拟 AI 接口。公网访问、HTTPS、安卓真机跨网络和真实 AI 提供商需部署后验收。

MySQL 8.4 LTS 已在本地验证：桌面网页和 Android 模拟器共享账号、图片、笔记和复习进度；Compose 跑通网页、登录与 API，数据库未开放网络端口。
