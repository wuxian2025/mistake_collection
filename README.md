# 错题本

电脑网页和 Android 共用一套 Vue 界面，通过 Supabase 同步账号、错题和图片。测试版支持邮箱密码登录、拍照和相册、网页上传与粘贴、裁剪预览、文字搜索，以及手动维护答案和解析。也可使用自定义 OpenAI 兼容提供商生成待核对的答案和解析草稿。支持三级分类、标签、每题笔记和今日复习。详情和列表都可手动刷新。

- [需求文档](PRD.md)
- [执行计划](IMPLEMENTATION_PLAN.md)

## 在电脑上运行

使用 Node.js 24、npm 和正在运行的 Docker。在仓库根目录启动本地 Supabase。

```sh
npm ci
npx --yes supabase@3.5.0 start -x imgproxy,postgres-meta
npx --yes supabase@3.5.0 status
cp .env.example .env.local
```

将本地 Supabase 的 API URL 和 Publishable Key 填入 `.env.local`。使用预先创建的邮箱账号登录。公开注册在配置中已关闭。可通过下列命令在本地建一个测试账号，命令会交互读取密码。`LOCAL_SECRET_KEY` 使用 `supabase status` 输出的本地 Secret Key，仅用于管理账号。

```sh
printf '本地 Supabase Secret Key：'
read -rs LOCAL_SECRET_KEY
printf '\n测试账号邮箱：'
read -r LOCAL_TEST_EMAIL
printf '测试账号密码：'
read -rs LOCAL_TEST_PASSWORD
printf '\n'
SUPABASE_SECRET_KEY="$LOCAL_SECRET_KEY" TEST_EMAIL="$LOCAL_TEST_EMAIL" TEST_PASSWORD="$LOCAL_TEST_PASSWORD" \
  node --input-type=module <<'JS'
import { createClient } from '@supabase/supabase-js'
const admin = createClient('http://127.0.0.1:54321', process.env.SUPABASE_SECRET_KEY)
const { error } = await admin.auth.admin.createUser({
  email: process.env.TEST_EMAIL,
  password: process.env.TEST_PASSWORD,
  email_confirm: true,
})
if (error) throw error
console.log('本地测试账号已创建')
JS
unset LOCAL_SECRET_KEY LOCAL_TEST_EMAIL LOCAL_TEST_PASSWORD
npm run dev -- --host 127.0.0.1
```

打开 `http://127.0.0.1:5173/`。本地数据库的迁移在 `supabase/migrations/`。

## 构建 Android 测试 APK

使用 JDK 21 和 Android SDK Platform 37。SDK Manager 的包名为 `platforms;android-37.0`。设置 `ANDROID_HOME` 并安装 Platform Tools。Gradle 会按需下载 Build Tools。

```sh
npm run build
npx cap sync android
(cd android && ./gradlew assembleDebug)
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

模拟器或 USB 调试设备使用本地 Supabase 时，保留 `.env.local` 中的 `http://127.0.0.1:54321`，并在运行 APK 前执行 `adb reverse tcp:54321 tcp:54321`。本地调试构建允许访问环回 HTTP 地址。云端测试应把网页和 APK 的构建配置都指向同一 Supabase HTTPS 项目。

## 云端联调

1. 在 Supabase 测试项目按文件顺序应用 `supabase/migrations/`。开启邮箱密码登录，关闭公开注册，从管理界面创建测试账号。
2. 在 Vercel 导入仓库，使用 Vite 构建设置。设置 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`，构建命令为 `npm run build`，产物目录为 `dist`。
3. 用同一组 URL 和 Publishable Key 重建 Android APK。用同一账号在真机和电脑登录，确认拍照录入、电脑补录、安卓刷新三步。

Secret Key 只用于服务端管理或本地集成测试。网页和 APK 都使用 Publishable Key。图片保存在私有 bucket，通过行级安全策略限制账号访问。

## AI 答案解析

AI 可选。未配置时，手动录题和维护答案照常使用。先应用 `supabase/migrations/0002_ai.sql`。本地已有数据库可运行 `npx --yes supabase@3.5.0 migration up --local`，不必清空数据。

| 变量 | 用途 |
| --- | --- |
| `SUPABASE_SECRET_KEY` | 仅在 Node.js 服务使用，用于读取和管理已验证用户的服务端配置。 |
| `AI_KEY_ENCRYPTION_KEY` | 32 字节密钥的 Base64 表示，用 `openssl rand -base64 32` 生成。请安全备份，改变后原有 API Key 需要重新录入。 |
| `AI_ALLOWED_HOSTS` | 逗号分隔的供应商域名，例如 `api.openai.com,api.example.com`。匹配完整域名，不接受通配符。 |
| `VITE_AI_API_URL` | 仅 Android 打包使用。云端填写承载 `/api/ai` 的 Vercel HTTPS 站点地址，不带路径。 |
| `AI_ALLOWED_ORIGINS` | 可选，其他受信任的调用页面来源，逗号分隔。网页默认同源，Android 使用 `https://localhost`。 |

本地将前三项填入 `.env.local`，在新终端运行 `npm run dev:ai`；Vite 将 `/api/ai` 代理到本机 `5174`。本地调试 Android 时，用 `VITE_AI_API_URL=http://127.0.0.1:5174 npm run build` 替代构建命令，并增加 `adb reverse tcp:5174 tcp:5174`。云端在 Vercel 配置前述服务端变量，重新部署后再用云端地址打包 APK。不要把供应商 API Key 放进构建变量；从应用「设置 → AI 设置」填写。

在「AI 设置」添加提供商，选 Chat Completions 或 Responses，输入 Base URL、模型 ID 和 API Key；测试连接只发送内置样例。保存后点「设为默认」。打开已保存错题的编辑页即可生成草稿，单独采用解析时不改变原答案或图片。草稿不会自动写入；采用并点击「保存错题」后，文字及「AI 辅助」标记才会同步到另一端。

## 分类、笔记与复习

升级到 0.3.0 时，先应用 `supabase/migrations/0003_organize_review.sql`。本地已有数据库运行 `npx --yes supabase@3.5.0 migration up --local` 即可，不需要重置。已有参考答案的错题会进入迁移当天的待复习清单。

- 在错题列表的「分类」里管理最多三级分类，可重命名或移动分支，不会影响错题归属。选择父分类时会包含下级，可叠加标签、状态和关键词筛选。
- 编辑错题时可添加标签和多行笔记，不需要先补答案。笔记不会发送给 AI。
- 进入「今日待复习」或从错题详情选择「重做」。点击「查看答案」后才展示答案、解析、错答、错因和笔记。到期答对后依次间隔 1、3、7 天，第 4 次标记已掌握；到期答错则清零，次日再做。日期统一按北京时间计算。

## 验证

```sh
npm run typecheck
npm test
npm run build
```

本地 Supabase 集成测试需要通过环境变量 `SUPABASE_PUBLISHABLE_KEY` 和 `SUPABASE_SECRET_KEY` 传入本地 Key，再运行 `npm run test:integration`。测试会创建两个临时账号，校验文字与图片隔离、中文搜索和旧版本写入保护，结束后清理测试数据。也会验证 AI 提供商的账号隔离、密钥加密、唯一默认配置和生成时只发送本题题干及题图。`npm test` 使用模拟的 SSE 流覆盖两种 API 协议，无需真实供应商 Key。

开发验收使用 Android 17 模拟器和桌面 Chrome，共用本地 Supabase。实测相机拍摄、裁剪并仅凭题图保存，电脑补录答案及解析图，安卓刷新看到更新。浏览器还验证了粘贴截图、保存响应丢失后的重试以及旧版本编辑保留草稿。云端部署、物理设备和跨网络联调待验证。

AI 本地验收：网页测试并设置默认提供商，Android 模拟器读取配置并生成题图解析，编辑后仅采用解析。确认网页在保存前看不到草稿，保存后看到解析及 AI 标记，原手填答案和答案图不变。真实供应商和模型仍需使用实际配置验收。

第三阶段本地验收：桌面 Chrome 和 Android 模拟器实测三级分类、合并筛选、移动分支、分类删除后草稿恢复、无答案时保存与清空笔记、重做时题图可见且答案图在揭晓后才显示，以及跨端评分冲突。集成测试另覆盖北京时间午夜、到期与提前重练、四次答对、答错重开、清空与重新补答案。
