# 发布 ZE Script

推送到 `master` 后，GitHub Actions 使用 Node.js 24 安装锁定依赖、运行测试、构建并检查正式安装包。工作流先上传草稿并验证附件摘要，再发布为最新版。手动运行默认只验证，选择 `master` 并勾选 `publish` 才会发布。

基础版本来自 `package.json`。补丁号等于基础补丁号加工作流运行编号减一。工作流只在临时检出中设置版本，侧栏、脚本头和标签使用同一个版本。重新运行同一次工作流不会递增版本。手动验证会占用运行编号。用 `node dev/release-version.js 1` 可以预演第一次发布。只改文档时可在提交信息中加入 `[skip ci]`。

GitHub Release 标题使用正式脚本的 `@name` 和本次版本号。每版的说明可以写在 `.github/releases/v版本号.md`，缺省时由 GitHub 生成。不要提交打包产物、加载器或本机配置。

## 脚本站同步

[脚本猫 5270](https://scriptcat.org/zh-CN/script-show-page/5270/manage) 和 [Greasy Fork 613227](https://greasyfork.org/zh-CN/scripts/613227) 都已开启定期自动同步，使用 GitHub 最新正式版的固定安装地址作为同步源。

两个站点的短简介来自 `vite.config.js` 的 `@description`。脚本猫的[详细说明](../docs/scriptcat.md)和 Greasy Fork 的[默认附加信息](../docs/greasyfork.md)各自使用对应文件在 `master` 分支上的 Markdown 原文。更新后核对两站的题库入口、示例图和下载版本。题库网页使用 [tiku.zerrorai.com](https://tiku.zerrorai.com/)，网页地址集中在 `src/utils/question-bank.js`。

```
https://github.com/Miaozeqiu/ZErrorScript/releases/latest/download/zerror.user.js
```

首次设置时先发布 GitHub Release，确认地址可公开下载，再在两个站点设置自动同步。若启用即时推送，在仓库 Webhooks 中只订阅 Releases，密钥只填入 GitHub 的配置表单。每次发布后分别核对 GitHub 附件、脚本猫和 Greasy Fork 的公开版本号与脚本正文。开发加载器独立更新，不参与正式发布。
