# 所想软件

心有所想，行有所成。

所想软件是一套面向软件定制市场的本地运行平台。客户在这里描述想法、查看项目进展并完成验收；平台负责人通过独立管理后台查看项目、开通客户账号和掌握真实经营数据。

## 产品组成

- 管理后台：`http://localhost:4173`
- 客户销售页：`http://localhost:4174/?store=1`
- 客户登录与工作区：`http://localhost:4174/client.html`

客户页面只包含产品介绍、需求提交、客户登录和客户自己的项目空间。未登录访客不能读取后台经营数据、客户列表或项目文件。

客户账号采用邀请制。客户提交需求不会自动获得账号，确认合作后由管理员在后台创建账号并生成一次性临时密码。

## 本地启动

要求 Node.js 20 或更高版本。

首次启动管理后台前，需要在 `work/provider.env` 中设置管理员初始账号：

```dotenv
ADMIN_USERNAME=admin
ADMIN_PASSWORD=请替换为至少10位的强密码
```

启动管理后台：

```powershell
.\work\start-admin.ps1
```

另开一个 PowerShell 启动客户站：

```powershell
.\work\start-public.ps1
```

也可以直接使用：

```powershell
npm run start:admin
npm run start:public
```

`4173` 只允许本机访问，内部调试阶段不要做公网映射。只有确认数据、账号和权限边界后，才考虑单独发布客户站。

## 管理员权限

- 管理员会话存放在 HttpOnly Cookie 中，请求签名并校验会话版本。
- 未登录访问后台 API 返回 `401`，不能读取经营数据。
- 登录接口有频率限制，密码使用 scrypt 加盐哈希保存。
- 管理后台提供客户账号查询、新增、改用户名、重置密码、停用、启用和删除。
- 修改密码、重置密码或停用账号后，该客户已有的登录会话立即失效。

管理员账号只在首次创建时读取 `ADMIN_PASSWORD`。之后密码只以哈希形式保存在运行时数据文件中，运行时数据不会提交到 Git。

## 客户工作流

1. 客户在销售页描述想解决的问题，可上传常见办公文档和资料。
2. AI 产品经理先澄清目标、使用角色、范围和验收标准。
3. 对复杂需求，AI 产品经理会在内部从产品、体验、架构、开发和测试角度复核，再给客户一份统一回复。
4. 客户获得账号后，只能在授权的项目空间中对话、上传文件和验收。
5. 管理员可以查看全部客户项目，但不能把客户账号升级为管理员权限。

AI 给出的时间和阶段判断属于初步评估，最终范围与安排以平台确认结果为准。

## AI 配置

API Key 只通过启动进程的环境变量注入，不写入网页或源代码。

```dotenv
OPENAI_API_KEY=你的Key
OPENAI_BASE_URL=https://你的兼容接口地址
OPENAI_MODEL=你的模型名
```

没有配置模型时，平台使用本地业务助手作为降级方案。

## 数据与安全

运行时文件位于 `data/`，包括经营状态、管理员账号哈希、客户账号哈希、会话签名密钥和项目文件。以下内容必须保持在 Git 之外：

- `data/admin-account.json`
- `data/admin-session.secret`
- `data/client-accounts.json`
- `data/client-session.secret`
- `data/state.json`
- `data/projects/`
- `work/provider.env`

客户上传支持 Word、Excel、PowerPoint、PDF、WPS、OpenDocument、iWork、CSV、文本、邮件、常用图片和 zip/rar/7z 压缩包。单个文件上限 20MB，系统只保存原文件，不执行宏或附件中的程序。

## 上线前检查

- 修改管理员初始密码并妥善保存。
- 检查客户账号是否只关联正确项目。
- 配置正式域名、HTTPS、备份、隐私说明和数据处理规则。
- 不要在公网暴露管理后台端口。
- 不要把运行时账号、密钥或客户文件提交到 GitHub。
