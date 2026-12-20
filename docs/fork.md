# 把 MailDesk 改成你的版本

[在 GitHub 上创建 Fork](https://github.com/ChenHanWu-AI/maildesk/fork) 后，进入自己的副本。先做一个可以马上在预览里看到的改动。

## 1. 写一封符合自己业务的信

在 [lib/manual-offers.json](../lib/manual-offers.json) 找到 `quote`。修改 `subject` 和 `html` 的正文，保留 `{{company}}`、`{{name}}` 和 `{{signature}}`。例如，把询价邮件改写为零件打样确认。

```text
Subject   A drawing for {{company}}’s sample
Opening   Hello {{name}}, could you share a drawing and the target tolerance?
Closing   {{signature}}
```

修改配色时搜索 `#102941`。同步修改 [群发页](../app/(app)/campaigns/page.tsx) 里 `featured` 的预览色。替换已有模板不需要改数据库。

## 2. 预览和验证

1. 按 [部署说明](deploy.md) 启动你的版本。修改源码后重新执行 `docker compose build migrate` 和 `docker compose up -d`。
2. 在群发页点“询价确认”。未选联系人时使用虚构的 Alex。确认主题、公司名、签名和窄屏换行。
3. 只需临时试写时可以直接在编辑器改正文。要保留为整个团队可复用的模板，请把通用文案改在源文件中。
4. 开发时运行 `pnpm test` 和 `pnpm typecheck`。提交前运行 `node scripts/check-release.mjs` 并逐一查看已暂存的图片和文件。

## 3. 保持自己的版本独立

不要把真实客户名单、邮件、价格表或密钥上传到 Fork。密钥和登录信息放在本机配置，保留 MIT 许可与第三方声明。拉取上游更新前先备份数据并检查本地改动。多个副本在同一台机器运行时需要分别设置 Compose 项目名、镜像名和主机端口，避免共用数据。

## English

[Fork the repository](https://github.com/ChenHanWu-AI/maildesk/fork), edit `quote` in [the template catalog](../lib/manual-offers.json) and keep the name, company and signature variables. Rebuild the image and open the campaign page. Preview with the fictional contact before connecting a mailbox. Keep customer data and secrets out of your fork. Retain the MIT and third-party notices.
