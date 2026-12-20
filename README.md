<div align="center">

# MailDesk ✉️

**外贸邮件工作台 · A self-hosted inbox for independent exporters**

![Node.js](https://img.shields.io/badge/Node.js-24-096e5c) ![Next.js](https://img.shields.io/badge/Next.js-15-142a42) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-3067ae) ![MIT](https://img.shields.io/badge/License-MIT-67509a)

[English](README.en.md) · [试用模板](#先试一封邮件) · [AI 本地启动](#让-ai-启动你的-fork) · [定制指南](docs/fork.md) · [部署](docs/deploy.md)

<a href="https://github.com/ChenHanWu-AI/maildesk/fork"><img src="docs/fork.svg" width="200" alt="Fork MailDesk on GitHub"></a>

</div>

![MailDesk Community · Your contacts, inbox and next reply](docs/cover.png)

一个人跟进几十家客户，最容易漏掉的是上封邮件答应的事。MailDesk 把**客户资料、往来邮件、待办和草稿**放在同一个会话里。你可以从询价开始，跟进样品，记下下一次联系时间，再决定哪封信需要亲自回复。

## 先试一封邮件

**[Fork 一份](https://github.com/ChenHanWu-AI/maildesk/fork)**，把自己的仓库克隆到本机。进入项目目录，用 Node.js 24 运行一条命令。

```sh
node scripts/preview.mjs
```

打开终端显示的 `dist/maildesk-preview.html`。试着把 Alex 换成客户称呼，选择「样品评估」，再切换到手机宽度。**预览不需要安装依赖、连接邮箱或填写 AI 密钥。** 页面不会保存输入或发送邮件。

![询价确认、样品评估、进度跟进和会议邀约四款英文模板](docs/templates.png)

另有英、德、荷、挪四种基础模板。想换成自己的产品和品牌色？打开 [模板文件](lib/manual-offers.json)，按 [第一份定制指南](docs/fork.md) 修改，再运行一次预览命令。

## 让 AI 启动你的 Fork

把下面这段话交给能操作本机终端的 AI 助手。已经克隆过的项目可以直接在项目目录中开始。

```text
请在本机运行我的 MailDesk Fork。先读 README.md 和 SECURITY.md。
如果还没有本地副本，请向我索取 Fork 地址，克隆到新目录。保留现有改动。
先检查 Node.js 24，执行 node scripts/preview.mjs，打开生成的离线预览。
如果 Docker Compose v2 可用且没有同名实例或端口冲突，
执行 node scripts/init.mjs、docker compose build migrate 和 docker compose up -d。
检查 docker compose ps 及 http://127.0.0.1:3210/api/health，打开 /campaigns。
保持实际发送和自动回复关闭。不要连接真实邮箱、上传资料、覆盖 .env 或删除卷。
```

## 看看完整工作台

**从一封询价回到整段对话。** 通过姓名、邮箱或公司找到联系人，查看上一次沟通和内部备注。收到需要确认的报价、交期问题时，可转交人工处理。

![会话界面，虚构的样品评估对话与内部备注](docs/inbox.png)

**选人、套用模板、核对预览。** 支持 Excel 和 CSV 导入、重复检查、退信记录和退订名单。内置模板可以编辑，也可以从空白邮件开始。截图使用虚构联系人。

![群发页，已选择一位虚构联系人和询价模板](docs/campaigns.png)

## 手动部署

准备 Node.js 24、Docker 和 Compose v2，在项目根目录执行以下命令。

```sh
node scripts/init.mjs
docker compose build migrate
docker compose up -d
docker compose ps
```

打开 [配置向导](http://127.0.0.1:3210/setup)。先看 [部署与备份](docs/deploy.md) 和 [数据边界](SECURITY.md)。默认使用 PostgreSQL 和本地文件卷，实际发信与自动回复默认关闭。AI 辅助起草为可选功能，启用后相关资料可能传给所选服务商。

> **单人本机 Beta 版。** 管理台没有登录认证，请勿开放到公网。只向明确要求或同意接收信息的人发送邮件。切勿把真实客户、邮件、附件或密钥提交到 Fork。

## 参与项目

欢迎分享使用虚构数据制作的模板、翻译和复现步骤。[Fork 并改出你的第一封信](https://github.com/ChenHanWu-AI/maildesk/fork) · [贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [MIT](LICENSE) · [第三方许可](THIRD_PARTY.md)
