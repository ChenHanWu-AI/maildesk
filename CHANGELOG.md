# MailDesk Community

## 0.1.0-beta.2

### Fork 后先写一封邮件

运行 `node scripts/preview.mjs`，打开生成的本地 HTML 文件。无需安装依赖。试用四种英文商务版式、四种语言的基础模板，在桌面与手机宽度之间切换。预览没有发信功能，也不保存输入。

- 群发页新增询价、样品评估、进度跟进和会议邀约。选人前使用虚构数据，选人后预览首位所选客户。
- 预览和投递使用同一份已配置的签名。更新邮箱配置后，发信进程使用新的连接信息。收件时识别设置页保存的本机邮箱。
- 升级表格导入和校验依赖。新增离线预览、模板变量、邮箱设置和 Docker 本机检查。
- [定制模板](docs/fork.md) · [部署及备份](docs/deploy.md) · [安全说明](SECURITY.md)

### Try the templates after forking

Run `node scripts/preview.mjs` with Node.js 24. Open the generated file to try eight templates locally. Edit a greeting, change company names or switch widths without connecting a mailbox. The full workspace adds contacts, conversations, optional AI drafting and delivery tracking.

The admin UI has no authentication. Keep it local. Sending and automatic AI processing are off by default. Always back up your data before updating.

## 0.1.0-beta.1

Initial local candidate with MIT licensing, independent configuration, PostgreSQL migrations and a dedicated opt-out service.
