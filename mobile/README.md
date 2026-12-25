# AI自律森林安卓版

当前v0.3.2为对话界面优化版：规划师与宠物聊天统一宽输入框、小发送按钮和最多四行输入；规划师草案状态可展开、消息加粗/段落正常显示。补齐Mor组件事件和批量更新下欢迎动画，保留原会话/队列/提醒逻辑。App24项、完整项目回归、微信模板/样式及Android Release/lint通过，浏览器多行与模拟键盘避让通过；实际手机键盘仍需检查。

[下载v0.3.2](https://cloud1-d5gz9j6zh654f4b36-1442834549.tcloudbaseapp.com/android-runtime/forest-0.3.2.html)，原签名覆盖安装，versionCode5；6,382,482字节，SHA256 `22f61c4c3319e186eba912cc0d3492e1f64019a71d7ea8b1113669317c9febef`。公网下载核验一致，详见[本轮记录](../docs/AI_CHAT_UI_20261225.md)。

v0.3.1历史为手机界面适配版：原生系统安全区、48px页头、70px导航，修复签到/心情白底及详细任务裁切，优化宠物文字，修复Mor批量更新下的日期选择。按用户新要求适配手机比例，保留原功能/数据和v0.3.0提醒。21项App测试、5项提醒Java测试、Release/lint及360/390/430宽度浏览器检查通过；真机刘海、键盘、系统栏和提醒声音/锁屏仍待安装验证。

[下载手机适配版](https://cloud1-d5gz9j6zh654f4b36-1442834549.tcloudbaseapp.com/android-runtime/forest-0.3.1.html)，原签名覆盖安装，versionCode4；6,374,290字节，SHA256 `53cd1f42ea3fc38aa25981ce302615b4246359e1f715ce9f5b2557965a93fcbf`。公网下载哈希核对一致，说明见[适配记录](../docs/ANDROID_UI_ADAPTATION_20261225.md)。下面保留旧版本的历史记录。

v0.3.0历史：同步最近的本周日历/星期排期，新增“我的 → 任务到点提醒”。原生后台连接＋系统通知＋本地定时兜底；云接口与ECS连接服务已上线，真实账号隔离/定时WSS九项验收通过，手机权限/声音/横幅尚未真机验收。

[下载提醒版](https://cloud1-d5gz9j6zh654f4b36-1442834549.tcloudbaseapp.com/android-runtime/forest-0.3.0.html)，同签名覆盖安装。包名cn.forest.selfdiscipline，versionCode3，6,370,118字节，SHA256 581601372978c8622fa48fe90e9b4c9436176effa20fc25e81e949e9f812bf79。核验记录见[本轮说明](../docs/ANDROID_REMINDERS_20261224.md)。以下保留0.2.0历史。

# AI自律森林安卓对齐版

当前版本 **v0.2.0**。复用原微信小程序的WXML、WXSS和页面JS，恢复深绿森林风格及原有功能；20个页面、144张宠物素材随包携带。使用原账号密码，继续原数据。完整范围和边界见 [迁移记录](PARITY.md)。

## 安装

- 本机安装包：`release/forest-0.2.0.apk`，5,710,075字节。
- [手机下载安装页](https://cloud1-d5gz9j6zh654f4b36-1442834549.tcloudbaseapp.com/android-runtime/forest-0.2.0.html)；扫码图 `release/forest-0.2.0-qr.png`。
- 沿用包名 `cn.forest.selfdiscipline`、原签名，versionCode=2，可直接覆盖0.1.0，无需先卸载；Android 7及以上。
- SHA-256：`61658a967b14306791b876bf750d27221b0d69f54b223853412eae3b02f2d3e1`，公网下载已逐字节核对。
- APK v2/v3验签通过，证书SHA-256与旧包一致。签名材料仅在已忽略的 `.migration/android-signing/`，私下备份，不上传或提交。

## 查看入口

底部仍是首页、目标、森林、AI、我的。AI页保留规划师、审核师、教练、宠物聊天、森林管家和折叠工具箱；个人中心保留图鉴、成就、情绪、配置、报告、日志、反馈及管理员入口。角色权限沿用原账号。

微信一键授权尚未接入安卓开放平台，使用原账号密码；联系客服进入原反馈表单。头像使用系统图片选择器，Android返回键已做适配。微信专属胶囊不在App显示。

## 构建和预览

```powershell
npm ci
npm run dev                 # 构建原版页面，并在127.0.0.1:5173预览
npm run android:sync        # 同一份页面进入Android工程
# JAVA_HOME指向完整JDK21，ANDROID_HOME指向Android SDK
./android/gradlew.bat -p android assembleRelease lintRelease --no-daemon
node scripts/sign-apk.cjs
node scripts/verify-apk.cjs
npm test
```

本机JDK为 `D:/Temp/forest-jdk21/jdk-21.0.13.1+2`；SDK为 `D:/Temp/forest-android-sdk`。Windows `android/local.properties` 中盘符冒号需要转义，例如 `sdk.dir=D\:/Temp/forest-android-sdk`。若修改后lint仍报告旧行，可加 `--rerun-tasks` 重新分析，不能跳过lint。

`npm run build` 从原源码生成 `build/mirror`，MorJS转Web后将全部新素材复制到 `dist`，并输出来源指纹清单。兼容层在 `mirror/`；定向数据集loader在 `scripts/dataset-loader.cjs`。原0.1.0的Vue代码仅保留作历史参考，可用 `npm run dev:legacy` 查看，不参与当前APK构建。

默认接口为 `https://47.112.222.105/api`；临时构建覆盖用 `$env:FOREST_API_URL='https://.../api'`，`.env.example`只提供示例，不存密钥。

## 服务与部署

阿里云ECS运行既有Caddy HTTPS转发，业务和数据库继续在原腾讯云环境。安卓使用独立 `mobile-api`，Nodejs24.11 / 256MB / 60秒。原小程序函数未部署更新，没有搬库。新安装页使用已有腾讯静态托管；阿里云 `/download/` 仍保留旧0.1.0文件，请使用上面的新入口。

`npm run gateway:build` 复制现有app业务、lib及login业务，只替换SDK身份入口；`gateway/actions.json`限定99个原业务动作。网关按数据库会话推导账号，每次校验状态、密码标签和管理员角色，使用AsyncLocalStorage隔离并发身份。新注册、头像上传和文件链接均走独立校验。

管理侧部署工具依赖当前项目管理登录：`scripts/deploy-gateway.cjs`备份原包，再上传含本地依赖的完整安卓网关；首次准备需在 `build/gateway` 安装生产依赖。`verify-deployment.cjs`下载后核对关键文件。原小程序函数、云数据库资料不随打包脚本改写。上传公开安装包只使用 `publish-release.cjs`指定的APK、下载页和二维码，未上传日志、源密钥或会话。

## 验证

- 20页面构建、Android Release与lint通过；lint有模板/依赖警告，0错误，没有跳过检查。178个Web文件与APK内副本哈希一致，144张素材完整。
- 安卓13项测试、原项目完整 `npm test` 和原隔离/聊天/生命周期23项通过。本机运行Node22.16.0，不混同云端Node24运行验证。
- 内置浏览器真实原账号登录，检查主要页、目标详情、宠物、原配置、AI各工作区、工具箱、管理中心和退出；次级页渲染通过。见PARITY.md，未把页面显示当作每项业务操作均已验证。
- 真实HTTPS六组业务读取通过，27目标、3宠物、原资料指纹保持；验证会话已移除。部署包关键文件哈希核对通过，运行状态Active。
- 本轮未连接手机。覆盖安装、软键盘、手势、系统返回以及全部真实模型/写操作仍待手机体验。模型入口已沿用原逻辑，没有为了测试批量调用模型、结算任务或执行管理写操作。

0.1.0安装包保留为历史产物，当前版本以0.2.0为准。

公网下载页已在内置浏览器打开并实际下载APK，浏览器下载副本SHA-256一致；腾讯测试域名首次访问会显示平台提示，确认访问后进入下载页。
