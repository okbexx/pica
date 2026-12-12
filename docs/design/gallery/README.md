# Pica 实机图鉴

这组画面来自一次真实的相册改动。在预览里依次选中「近岸」「白浪」「远岸」，请模型把「完成」改为「提交选片」。打开回执后，三张照片仍按选中顺序排列。

桌面使用运行中的 Pica 工作台和原生网页视图。桌面图按实际视图坐标同步采集，画幅为 2880 × 1800。手机使用 Android 16 模拟器中的原生 APK，画幅为 1170 × 2532。两端通过独立测试中继交换加密消息和图片。

## 从按钮看回代码

[![冷白工作台中的真实模型回复、修改文件和访客选片预览](workspace.png)](workspace.png)

[石墨工作台](workspace-dark.png)　·　[原位圈点](annotation.png)　·　[按住看改前](rewind-before.png)　·　[松开看改后](rewind-after.png)　·　[系统与手机设置](settings-system.png)

这一行改动把「完成」换成了「提交选片」。下面两张特写截自同一个待审批时刻。命令由模型申请，用户核对后只允许当次执行。

| [文件差异](diff-closeup.png) | [命令审批](approval-closeup.png) |
| --- | --- |
| ![选片按钮名称的单行差异](diff-closeup.png) | ![运行选片校验命令的审批卡](approval-closeup.png) |

再用一个独立线程复验同一处改动。右下角的终端先用 `git status --short` 核对文件。左侧的校验命令仍在等待批准。选择「仅本次允许」后，[查看这次运行的真实结果](diff-result.png)。

[![一次真实请求中的审批卡、逐行差异与终端](diff-approval.png)](diff-approval.png)

## 从网页到命令行

[![相册的创建、邀请、选片与回执四个场景](canvas-live.png)](canvas-live.png)

| 画面 | 看哪里 |
| --- | --- |
| [实景](canvas-live.png) | 从分享邀请进入访客选片，沿连线找到选片回执。 |
| [透视](canvas-xray.png) | 在相同位置查看节点和连接关系。 |
| [演进](canvas-timeline.png) | 在时间轴中定位最近一次复验，查看当时的证据。 |
| [命令行](canvas-cli.png) | 从输入顺序追到去重函数和实际校验结果。 |

## 核对产品说明

[![相册选片的修订建议，保留正文并分别列出增删](book-revision.png)](book-revision.png)

[产品书正文](product-book.png)旁边是实际页面的引用。修订建议补充了 7 张的上限和按选择顺序生成回执的行为。由人确认后才写入正文。[流程预设](settings-flow.png)显示当前项目使用的角色、审批策略和规则选项。

## 手机上按住看改前

| [项目列表](mobile-projects.png) | [按住看改前](mobile-before.png) | [松开看改后](mobile-review.png) | [电脑已保存意见](mobile-receipt.png) |
| --- | --- | --- | --- |
| ![两个已授权项目](mobile-projects.png) | ![三张照片和完成按钮](mobile-before.png) | ![保持三张选片，按钮改为提交选片](mobile-review.png) | ![意见的已执行回执](mobile-receipt.png) |

[在桌面查看手机发回的同一条意见](desktop-receipt.png)　·　[配对与升级步骤](../../guide/zh/quickstart.md#用手机审阅)　·　[手机权限](../../guide/zh/architecture.md#四项权限分别允许什么)

## 在文档里找到下一步

[中文快速开始](docs.png)从安装讲到第一次审阅。[英文工作流](docs-en-dark.png)用同一组照片说明怎样验收选片上限的变更。切换语言时会保留正在阅读的章节。

文档画面来自静态站点的实际渲染。[手机中文页](docs-mobile.png)和[手机英文页](docs-mobile-en.png)使用 390 × 844 的触控视口。

## 官网与首发片

[![官网首屏展示相册工作台与首发片入口](website.png)](website.png)

[观看时的画面](website-playing.png)　·　[英文首页](website-en.png)　·　[手机首页](website-mobile.png)　·　[双平台下载页](download.png)　·　[手机版下载页](download-mobile.png)
