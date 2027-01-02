<h1 align="center"><img src="docs/ze-script-logo.png" alt="ZE Script" width="296" /></h1>

<div align="center">

[![最新版本][release-badge]][release]
[![GitHub 星标数][stars-badge]][repository]
[![脚本猫累计安装量][installs-badge]][scriptcat]

**导出作业和测验，分享给同学**<br>
学习通 · 中国大学 MOOC · 智慧职教

**安装**　[脚本猫][scriptcat] · [Greasy Fork][greasyfork] · [GitHub][download]

[PDF 样张](docs/sample.pdf) · [使用指南](docs/guide.md) · [在线题库](https://tiku.zerrorai.com/)

</div>

- **导出到电脑**　用 Word 做笔记，用 PDF 打印。题图、公式和已有答案也能保留。
- **分享给同学**　把题目上传到[校园题库](https://tiku.zerrorai.com/campus)，同学搜课程名就能找到试卷。

<picture>
  <source media="(max-width: 520px)" srcset="docs/ze-script-panel.jpg">
  <img src="docs/ze-script.jpg" alt="ZE Script 侧栏里显示了三道题的公式、配图和答案，底部可以导出 PDF 或上传题目。">
</picture>

## 第一次使用

1. 在浏览器里装好 [脚本猫](https://scriptcat.org/) 或 [Tampermonkey](https://www.tampermonkey.net/)，再[安装 ZE Script][download]。
2. 打开作业或测验，点右侧的「加入」，预览题目和答案。
3. 要下载文件，选好格式后点「导出」。要分享给同学，点「上传题目」，选好课程和试卷后确认上传。

导出支持 Word、PDF、Excel、TXT 和 JSON，**无需登录 ZError**。首次上传时，按提示登录、绑定学校并完成学生认证。

跨页导出时，打开下一页点「追加」，重复的题只保留一份。

[反馈问题][issues] · [开发指南](docs/development.md) · [更新日志][releases]

[scriptcat]: https://scriptcat.org/zh-CN/script-show-page/5270
[greasyfork]: https://greasyfork.org/zh-CN/scripts/613227
[download]: https://github.com/Miaozeqiu/ZErrorScript/releases/latest/download/zerror.user.js
[release]: https://github.com/Miaozeqiu/ZErrorScript/releases/latest
[releases]: https://github.com/Miaozeqiu/ZErrorScript/releases
[repository]: https://github.com/Miaozeqiu/ZErrorScript
[issues]: https://github.com/Miaozeqiu/ZErrorScript/issues
[release-badge]: https://img.shields.io/github/v/release/Miaozeqiu/ZErrorScript?label=%E7%89%88%E6%9C%AC&color=cb7218
[stars-badge]: https://img.shields.io/github/stars/Miaozeqiu/ZErrorScript?style=flat&logo=github&label=%E6%98%9F%E6%A0%87&color=b67800
[installs-badge]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F5270&query=%24.data.total_install&label=%E8%84%9A%E6%9C%AC%E7%8C%AB&suffix=+%E6%AC%A1%E5%AE%89%E8%A3%85&color=1677bc
