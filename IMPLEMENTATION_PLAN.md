# 个人错题本执行计划

第一阶段交付一个 HTTPS 网页和一个能在安卓真机安装的测试 APK，两端使用同一套账号和数据。应用、数据库迁移和安卓项目均从零建立。产品范围见 [需求文档 v0.4](/Users/wuxian/work_space/projects/mistake_collection/PRD.md)。

| 阶段 | 交付成果 | 完成标准 |
| --- | --- | --- |
| 1. 双端错题本 | 登录、拍照或截图收题、查看和搜索、手动维护答案与解析 | 安卓拍题，电脑补答案，安卓刷新后看到补录内容。两个测试账号之间的文字与图片互相隔离。 |
| 2. AI 辅助解题 | 自定义 AI 提供商和 Pi Agent 解题草稿 | 用目标供应商跑通文字题和题图。可以保留手填答案，仅采用 AI 解析。 |
| 3. 整理与复习 | 三级分类、标签、每题笔记、今日复习和重做 | 两端使用相同的分类和进度。重做时先看题，揭晓后看到答案和笔记。 |

## 1. 第一阶段 · 双端错题本

### 1.1 架构与准备

```text
电脑网页（Vue / Vite） ─────────┐
                               ├── HTTPS ── Supabase Auth / Postgres / 私有 Storage
安卓 APK（Capacitor + 同一套 Vue）┘
```

- 使用 Vue 3、Vite、TypeScript 和 Vue Router，网页与安卓共用源码。路由采用 hash 模式，网页静态部署与安卓本地资源包共用相同的入口。Capacitor 9 从 `dist/` 打包，第一阶段通过 Supabase 客户端读写数据。
- 按 Node.js 24 LTS 统一开发和构建版本，首次安装后提交 npm 锁文件。准备 Android Studio 2026.1.4 或更新版本、Android SDK Platform 37、Platform-Tools 和 SDK Manager 为项目安装的 Build Tools。先完成一次空壳 APK 构建安装，再开始依赖真机的拍照开发。当前环境检测到 Node.js 26 和 Java 21，未检测到 Android SDK；从本机探测 Google Android SDK 和 Maven 下载入口时出现 TLS 连接失败，需要在构建环境中验证下载可用。[Capacitor 9 环境要求](https://capacitorjs.com/docs/updating/9-0) · [Android 构建命令](https://developer.android.com/build/building-cmdline)
- 部署默认选 Vercel，阶段一托管 Vite 静态产物，阶段二在同一站点增加 Node.js 函数。需要一个 Supabase 项目、一个 Vercel 项目和一台启用 USB 调试的安卓手机。第一阶段部署时配置 `VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY`，两份构建产物指向同一个项目。[Vercel 的 Vite 部署说明](https://vercel.com/docs/frameworks/frontend/vite) · [Supabase API Key 说明](https://supabase.com/docs/guides/api/api-keys)
- 在测试用 Supabase 项目开启邮箱密码登录，关闭公开注册，在后台创建测试账号 A 和 B。账号密码由实际使用者在登录页输入。两端随构建发布的 Supabase 配置只包含项目 URL 和公开客户端 Key，用户数据以登录会话和数据库策略授权。[Supabase 密码登录](https://supabase.com/docs/guides/auth/passwords) · [注册配置](https://supabase.com/docs/guides/auth/general-configuration)

### 1.2 页面与交互

| 路由 | 第一阶段交互 |
| --- | --- |
| `#/login` | 邮箱密码登录，显示登录失败原因；登录后进入列表，退出后清理当前用户界面和临时图片。 |
| `#/questions` | 默认按录入时间倒序，每页 30 题；支持标题或文字题干搜索、手动刷新、新增。显示题图缩略图或文字摘要，以及「待补答案」或「已补答案」。 |
| `#/questions/new` | 网页支持上传和粘贴截图，安卓支持拍照和相册，两端都能录入文字。题图与文字题干至少填一项，确认裁剪预览后即可保存。 |
| `#/questions/:id` | 显示题干和可放大的题图，分别展示参考答案、解题解析、我的错答和错因，提供编辑与删除确认。 |
| `#/questions/:id/edit` | 编辑题目、来源、错答、错因、答案和解析。答案、解析各可同时保存一段文字和一张图；保存成功后返回详情。 |

「已补答案」是阶段一的列表状态。阶段三加入复习计划时，按需求文档显示「待补答案」「待复习」或「已掌握」。

### 1.3 数据、图片与同步

- `public.questions` 保存 `id`、`owner_id`、`title`、`body`、`source`、`wrong_answer`、`mistake_reason`、`answer_text`、`explanation_text`、`question_image_path`、`answer_image_path`、`explanation_image_path`、`created_at`、`updated_at`、`revision`。每题用 UUID，`owner_id` 从登录身份取得，服务端约束题干与题图至少存在一个。列表状态由参考答案文字或图片是否存在推导。文字搜索对输入做字面子串匹配，支持中文。
- 在 Supabase 打开行级安全（RLS）。所有题目读写均要求 `owner_id = auth.uid()`，新增和更新也校验写入后的归属。图片放入私有 `question-images` bucket，使用 `用户 UUID/题目 UUID/用途/文件 UUID` 路径，题图、答案图和解析图各有独立用途。数据库校验路径与记录一致，存储策略校验第一段是当前用户 UUID。原图和缩略显示都使用登录态下载私有文件，列表只加载可见项，离开页面或退出时释放临时图片地址。[Postgres 行级安全](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Storage 访问控制](https://supabase.com/docs/guides/storage/security/access-control) · [授权下载](https://supabase.com/docs/reference/javascript/storage-from-download)
- 题图通过同一个 Cropper.js 组件选择一个区域并预览，上传用户确认后的裁图。安卓用 Capacitor Camera 的 `takePhoto` 和 `chooseFromGallery`，应用入口监听 `appRestoredResult`，将系统重建进程后返回的照片交给收题页裁剪。支持 JPEG、PNG、WebP，裁图输出 JPEG，长边最多 3000 像素，最终上传文件最多 5 MiB。检查图片是否可解码并在客户端和私有 bucket 限制类型、大小。图片不可用或超限时保留现有编辑内容。[Capacitor Camera](https://capacitorjs.com/docs/apis/camera) · [Cropper.js 裁剪 API](https://fengyuanchen.github.io/cropperjs/v2/api/cropper-selection.html)
- 保存时先上传新文件，再写入题目。文件名唯一，使用同一个题目 UUID 重试本次创建，避免重复收题。保存期间锁定提交按钮。更新和删除按题目 ID 与 `revision` 匹配，数据库在每次更新时递增版本。遇到已更新或删除的记录，提示用户重新加载对照，保留当前输入。页面进入和手动刷新时重新读取服务端数据。
- 替换图片或删除题目时，先确认题目写入成功，再清理从旧版本移除的文件。明确写入失败时清理本次新增且无引用的文件。若保存响应中断，按题目 ID 回读，核对题目字段和图片路径再确认结果。无法确认时提示「保存结果待确认」并保留草稿和文件。清理失败时记录待清理路径，维护者核实无记录引用后通过 Storage 管理接口清理。

### 1.4 开发顺序

| 顺序 | 任务 | 主要文件或目录 | 完成检查 |
| --- | --- | --- | --- |
| 1 | 初始化 Vue 工程、构建命令和 Capacitor Android 工程 | `package.json`、`package-lock.json`、`.env.example`、`src/main.ts`、`capacitor.config.ts`、`android/` | 本地网页可打开，空壳 APK 可安装，安卓返回键和系统栏显示正常。 |
| 2 | 建表、存储策略和登录 | `supabase/migrations/0001_questions.sql`、`src/lib/supabase.ts`、`src/views/LoginView.vue` | 用 A、B 和未登录会话验证数据与存储的访问权限。 |
| 3 | 列表、详情和文字编辑 | `src/lib/questions.ts`、`src/views/QuestionsView.vue`、`src/views/QuestionDetailView.vue`、`src/views/QuestionEditorView.vue` | 同账号两端新建、搜索、编辑、刷新和删除文字题，能识别旧版本冲突。 |
| 4 | 接入图片、裁剪、答案和解析 | `src/components/ImageInput.vue`、`src/components/ImageCropper.vue`、`src/lib/questionImages.ts`、编辑和详情页面 | 安卓相机和相册、网页截图粘贴均能收题，裁图可放大辨读。答案图和解析图放在对应栏。 |
| 5 | 端到端测试、网页部署与 APK 交付 | `README.md`、发布构建产物 | 在不同网络下走完双端流程，记录测试设备、网页地址、APK 路径和版本。 |

### 1.5 构建与验收

工程初始化时定义 `dev`、`typecheck`、`test` 和 `build` npm 脚本。首次运行 `npm run build` 后用 `npx cap add android` 生成安卓工程。生成后用以下命令复现构建。

```sh
npm ci
npm run typecheck
npm test
npm run build
npx cap sync android
(cd android && ./gradlew assembleDebug)
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

网页项目用 Vercel 的 Vite 构建设置，构建命令为 `npm run build`，产物目录为 `dist`。在测试 Supabase 项目的 SQL Editor 执行迁移，用同一组公开配置构建网页和 APK。部署有权限的测试项目时用 `npx vercel deploy --prod`。测试 APK 直接用于真机验收。每次发布记录网页部署版本、源码版本和 APK，出现回归时回退前端产物并保留数据库和图片。

| 场景 | 验收步骤和预期 |
| --- | --- |
| 双端主流程 | 安卓用账号 A 拍试卷，裁一题后仅保存题图。电脑用 A 登录并刷新，看到「待补答案」及清晰题图。网页填文字答案、上传解析图。安卓刷新后看到两栏及「已补答案」。 |
| 不同来源 | 网页粘贴截图，安卓选相册图片，再创建一条纯文字题，两端刷新均可查看。用中文标题或题干关键词搜索命中。取消拍照或选图后回到原编辑状态。 |
| 保存失败和重试 | 模拟上传中途断网，查看提示和原编辑内容。恢复网络重试，确认只有一条题、图片可读。模拟数据库已接收写入后连接中断，恢复后按同一题目 ID 确认结果。 |
| 同时编辑与删除 | 两端打开同一道题，先在网页修改，再用安卓旧版本保存或删除，看到冲突提示，网页内容仍在。用最新版本确认删除后，另一端刷新看不到该题。 |
| 访问隔离 | B 和未登录会话均无法读取、修改或删除 A 的题，也无法通过图片路径下载或改写 A 的文件。以 A 登录时图片正常可读，退出后返回受保护页面会重新要求登录。 |
| 安卓真机 | 记录系统及 WebView 版本，用实际相机测试竖拍、横拍、取消和相册选图；后台相机返回时确认照片能进入裁剪。浏览器与安卓在不同网络下完成刷新同步。 |

## 2. 第二阶段 · Pi Agent 辅助解题

```text
网页 / 安卓 ── HTTPS + Supabase 用户会话 ── Node.js AI 接口 ── Pi Agent ── 选定的提供商
                                                └──────────── Supabase 题目、题图与配置
```

1. 在 `api/` 增加 AI 配置、连接测试和草稿生成接口，在前端增加 `#/settings/ai`。新增 `ai_providers` 迁移，存储账号归属、显示名、协议、Base URL、模型 ID、是否读图、默认标记和加密后的 Key。同账号最多一个默认配置，切换在数据库事务内完成。客户端读取接口只返回配置及密钥状态。
2. Node.js 接口验证 Supabase 用户会话。读取题目和图片时使用该用户的存储权限，配置操作以已验证的账号 ID 限定范围。新增部署变量 `AI_KEY_ENCRYPTION_KEY`、`AI_ALLOWED_HOSTS` 和仅 Node.js 可见的 `SUPABASE_SECRET_KEY`，安卓构建增加 `VITE_AI_API_URL` 指向网页的 HTTPS 站点。AI 接口为网页同源请求和安卓 WebView 的配置来源提供访问权限，预检及真实请求都要在 APK 上验证。AI 供应商 Key 由用户在应用设置中提交。服务端使用 AES-256-GCM 和独立随机 nonce 保存密钥。更换 Base URL 时要求输入对应 Key。
3. 以已验证的 `@earendil-works/pi-agent-core` 和 `@earendil-works/pi-ai` 1.7.0 作为起始版本。连接测试只使用内置样例。解题使用已保存的题干或题图，编辑页的用户先保存改动再发起。每次运行一轮独立 Agent，工具列表为空，按用户设置选择 Chat Completions 或 Responses 适配器。上游流式响应经校验后返回答案、步骤与可选易错点，或返回缺少条件提示。用户可编辑、采用单栏或全部采用，最终写入沿用阶段一的版本检查。
4. 测试和生成统一限制为允许的公网 HTTPS 主机，校验连接目标并禁止重定向。服务端设置调用超时并限制重复提交。启用了图片模型时，使用内置示例图验证读图。文字模型遇到题图时，提供换模型或在确认题干完整后仅发送文字的选项。[Pi Agent SDK](https://github.com/earendil-works/pi/blob/main/packages/agent/README.md) · [Pi AI 自定义提供商](https://github.com/earendil-works/pi/blob/main/packages/ai/README.md#custom-providers) · [Vercel Node.js 运行时](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

**阶段验收**沿用模拟接口分别覆盖两种协议，再用用户选定的真实供应商和模型验证文字题、清晰题图和缺少题目条件三种输入。检查错误 Key、限流、超时、无效结果、图片不支持、未允许的主机，以及安卓和网页对默认配置的同步。重点核对生成请求的题目数据只包含本题题干与题图，响应和日志中无 Key，单独采纳解析保留手填答案。关闭 AI 后，手动收题和维护答案继续可用。

## 3. 第三阶段 · 整理与复习

1. **分类和标签。** 新增 `categories` 表、`questions.category_id` 和 `questions.tags`。分类记录带 `owner_id` 和 `parent_id`，每题可暂不选分类，可直接归任意层。同账号同级名称唯一。分类移动在数据库事务里校验同账号、循环、整棵分支的深度上限三级；删除仅允许空分类。网页可展开分类树，安卓逐级选择，列表查询支持父级及其子树，并叠加标签、搜索和状态。
2. **每题笔记。** 给题目增加 `note` 多行文本字段，详情单独显示，编辑页可保存或清空。复用题目归属和版本校验。AI 生成接口继续按允许的字段读取题干和题图。
3. **复习计划。** 添加连续答对次数、下次复习日期与掌握状态，数据库按北京时间计算日期。把已有答案的题初始化为上线当天到期，之后首次保存答案当天到期。到期自评答错则清零，次日复习。连续前三次答对分别安排在 1、3、7 天后，第四次标记「已掌握」。未到期重练不推进计划，已掌握后重练答错则次日重新复习。清空参考答案时暂停，重新补答案后当天重新开始。自评写入带版本检查，避免在两端重复结算同一次复习。

**阶段验收**用三级分类验证父级纳入所有子类、移动分支和非空删除保护。给尚未补答案的题先写笔记，另一端能查看和清空。验收重做页面在揭晓前只展示题目，揭晓后才显示笔记和答案。用可控制的日期测试跨北京时间午夜、答错重排、未到期练习和四次正确后的状态，最后在两端核对同步。

**开工顺序**先执行第一阶段的工程初始化、安卓空壳构建、数据库迁移与登录，再串起一条题的跨端保存流程。Supabase、Vercel 和安卓设备用于第一阶段联调，真实 AI 提供商与 Key 在第二阶段联调时使用。
