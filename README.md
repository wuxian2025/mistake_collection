# 错题本

电脑网页和 Android 共用一套 Vue 界面，通过 Supabase 同步账号、错题和图片。测试版支持邮箱密码登录、拍照和相册、网页上传与粘贴、裁剪预览、文字搜索，以及手动维护答案和解析。详情和列表都可手动刷新。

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

1. 在 Supabase 测试项目应用 `supabase/migrations/0001_questions.sql`。开启邮箱密码登录，关闭公开注册，从管理界面创建测试账号。
2. 在 Vercel 导入仓库，使用 Vite 构建设置。设置 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`，构建命令为 `npm run build`，产物目录为 `dist`。
3. 用同一组 URL 和 Publishable Key 重建 Android APK。用同一账号在真机和电脑登录，确认拍照录入、电脑补录、安卓刷新三步。

Secret Key 只用于服务端管理或本地集成测试。网页和 APK 都使用 Publishable Key。图片保存在私有 bucket，通过行级安全策略限制账号访问。

## 验证

```sh
npm run typecheck
npm test
npm run build
```

本地 Supabase 集成测试需要通过环境变量 `SUPABASE_PUBLISHABLE_KEY` 和 `SUPABASE_SECRET_KEY` 传入本地 Key，再运行 `npm run test:integration`。测试会创建两个临时账号，校验文字与图片隔离、中文搜索和旧版本写入保护，结束后清理测试数据。

开发验收使用 Android 17 模拟器和桌面 Chrome，共用本地 Supabase。实测相机拍摄、裁剪并仅凭题图保存，电脑补录答案及解析图，安卓刷新看到更新。浏览器还验证了粘贴截图、保存响应丢失后的重试以及旧版本编辑保留草稿。云端部署、物理设备和跨网络联调待验证。
