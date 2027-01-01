<h1 align="center"><img src="docs/ze-script-logo.png" alt="ZE Script" width="296" /></h1>

<div align="center">

[![最新版本][release-badge]][release]
[![构建状态][build-badge]][build]
[![脚本猫累计安装量][installs-badge]][scriptcat]

**把几次作业合成一份复习卷**<br>
学习通 · 中国大学 MOOC · 智慧职教

**安装**　[脚本猫][scriptcat] · [Greasy Fork][greasyfork] · [GitHub][download]

[PDF 样张](docs/sample.pdf) · [使用指南](docs/guide.md) · [在线题库](https://tiku.zerrorai.com/)

</div>

用 ZE Script 把题目、配图和答案**一起导出**，留着考前复习。也可以**上传到[校园题库](https://tiku.zerrorai.com/campus)**，分享给同学。

<picture>
  <source media="(max-width: 520px)" srcset="docs/ze-script-panel.jpg">
  <img src="docs/ze-script.jpg" alt="ZE Script 把作业里的分式、坐标图、选项和答案收进同一份清单。">
</picture>

## 怎么用

先装 [脚本猫](https://scriptcat.org/) 或 [Tampermonkey](https://www.tampermonkey.net/)，再[安装 ZE Script][download]。

- **合并作业**　打开作业，点侧栏里的「加入」。下一份点「追加」，重复的题只收一次。
- **自己复习**　想打印就导出 PDF，想做笔记就选 Word。也支持 Excel、TXT 和 JSON。
- **分享给同学**　点「上传题目」，选好课程和试卷后确认上传。同学就能在校园题库里按课程找到这份卷子。

导出不用登录 ZError。第一次上传时，按提示绑定学校并完成学生认证。

[反馈问题][issues] · [开发指南](docs/development.md) · [更新日志][releases]

[scriptcat]: https://scriptcat.org/zh-CN/script-show-page/5270
[greasyfork]: https://greasyfork.org/zh-CN/scripts/613227
[download]: https://github.com/Miaozeqiu/ZErrorScript/releases/latest/download/zerror.user.js
[release]: https://github.com/Miaozeqiu/ZErrorScript/releases/latest
[releases]: https://github.com/Miaozeqiu/ZErrorScript/releases
[build]: https://github.com/Miaozeqiu/ZErrorScript/actions/workflows/release.yml
[issues]: https://github.com/Miaozeqiu/ZErrorScript/issues
[release-badge]: https://img.shields.io/github/v/release/Miaozeqiu/ZErrorScript?label=%E7%89%88%E6%9C%AC&color=cb7218
[build-badge]: https://img.shields.io/github/actions/workflow/status/Miaozeqiu/ZErrorScript/release.yml?branch=master&label=CI
[installs-badge]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F5270&query=%24.data.total_install&label=%E8%84%9A%E6%9C%AC%E7%8C%AB&suffix=+%E6%AC%A1%E5%AE%89%E8%A3%85&color=1677bc
