const profileDefinitions = {
  inventory: {
    kind: "inventory",
    kicker: "库存与进销存",
    title: "库存管理",
    description: "管理商品、库存数量、价格和补货状态。",
    entityLabel: "商品",
    fields: [
      { key: "name", label: "商品名称", type: "text", required: true },
      { key: "code", label: "SKU / 编号", type: "text" },
      { key: "category", label: "分类", type: "text" },
      { key: "quantity", label: "库存数量", type: "number", step: "1" },
      { key: "unit", label: "单位", type: "text" },
      { key: "price", label: "单价", type: "number", step: "0.01" },
      { key: "status", label: "库存状态", type: "select", options: ["正常", "低库存", "缺货", "停用"] },
      { key: "date", label: "更新日期", type: "date" },
      { key: "note", label: "备注", type: "textarea" }
    ]
  },
  crm: {
    kind: "crm",
    kicker: "客户与销售",
    title: "客户管理",
    description: "记录客户信息、跟进阶段、预计金额和下一次联系安排。",
    entityLabel: "客户",
    fields: [
      { key: "name", label: "客户名称", type: "text", required: true },
      { key: "contact", label: "联系人", type: "text" },
      { key: "phone", label: "联系方式", type: "text" },
      { key: "stage", label: "跟进阶段", type: "select", options: ["新线索", "沟通中", "方案确认", "已成交", "暂缓"] },
      { key: "amount", label: "预计金额", type: "number", step: "0.01" },
      { key: "nextDate", label: "下次跟进", type: "date" },
      { key: "note", label: "跟进备注", type: "textarea" }
    ]
  },
  booking: {
    kind: "booking",
    title: "预约登记",
    kicker: "预约与排期",
    description: "统一登记预约、到店时间、服务项目和当前状态。",
    entityLabel: "预约",
    fields: [
      { key: "name", label: "客户姓名", type: "text", required: true },
      { key: "phone", label: "联系电话", type: "text" },
      { key: "service", label: "预约项目", type: "text" },
      { key: "date", label: "预约日期", type: "date" },
      { key: "time", label: "预约时间", type: "time" },
      { key: "status", label: "预约状态", type: "select", options: ["待确认", "已确认", "已完成", "已取消"] },
      { key: "note", label: "备注", type: "textarea" }
    ]
  },
  finance: {
    kind: "finance",
    title: "收支记账",
    kicker: "日常记账",
    description: "记录收入、支出、分类和账户，随时查看汇总。",
    entityLabel: "账目",
    fields: [
      { key: "name", label: "事项", type: "text", required: true },
      { key: "date", label: "日期", type: "date" },
      { key: "type", label: "类型", type: "select", options: ["收入", "支出"] },
      { key: "category", label: "分类", type: "text" },
      { key: "amount", label: "金额", type: "number", step: "0.01" },
      { key: "account", label: "账户", type: "text" },
      { key: "note", label: "备注", type: "textarea" }
    ]
  },
  tasks: {
    kind: "tasks",
    title: "任务与工单",
    kicker: "任务协作",
    description: "记录任务、负责人、优先级、截止日期和处理状态。",
    entityLabel: "任务",
    fields: [
      { key: "name", label: "任务名称", type: "text", required: true },
      { key: "owner", label: "负责人", type: "text" },
      { key: "priority", label: "优先级", type: "select", options: ["高", "中", "低"] },
      { key: "status", label: "状态", type: "select", options: ["待处理", "进行中", "待确认", "已完成"] },
      { key: "dueDate", label: "截止日期", type: "date" },
      { key: "note", label: "说明", type: "textarea" }
    ]
  },
  contacts: {
    kind: "contacts",
    title: "联系人管理",
    kicker: "通讯录",
    description: "集中保存联系人、电话、分组和沟通备注。",
    entityLabel: "联系人",
    fields: [
      { key: "name", label: "姓名", type: "text", required: true },
      { key: "phone", label: "电话", type: "text" },
      { key: "group", label: "分组", type: "text" },
      { key: "company", label: "单位", type: "text" },
      { key: "status", label: "状态", type: "select", options: ["常用", "普通", "暂不联系"] },
      { key: "note", label: "备注", type: "textarea" }
    ]
  },
  records: {
    kind: "records",
    title: "资料管理",
    kicker: "业务登记",
    description: "新增、编辑、搜索和管理当前业务记录。",
    entityLabel: "记录",
    fields: [
      { key: "name", label: "名称", type: "text", required: true },
      { key: "category", label: "分类", type: "text" },
      { key: "owner", label: "负责人", type: "text" },
      { key: "date", label: "日期", type: "date" },
      { key: "status", label: "状态", type: "select", options: ["待处理", "进行中", "已完成", "已归档"] },
      { key: "note", label: "备注", type: "textarea" }
    ]
  }
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function safeJson(value) {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

function cleanTitle(value, fallback) {
  const text = String(value || "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /软件定制|定制软件|软件|项目/.test(text) && text.length <= 4) {
    return fallback;
  }
  return text.slice(0, 42);
}

function projectCorpus({ project, customerMessage }) {
  const messages = (project?.messages || [])
    .slice(-24)
    .map((message) => String(message.text || ""))
    .join("\n");
  return [
    project?.serviceName,
    project?.brief,
    messages,
    customerMessage
  ]
    .filter(Boolean)
    .join("\n");
}

function selectProfile(context) {
  const text = projectCorpus(context);
  if (/感谢页|感谢信|致谢|祝福页|纪念页|纪念|邀请函|邀请页|贺卡|表白页/.test(text)) {
    return { mode: "thankyou" };
  }
  if (/库存|进销存|仓库|商品|物料|采购|出入库|货品/.test(text)) {
    return { mode: "records", profile: profileDefinitions.inventory };
  }
  if (/预约|挂号|排班|报名|订座|到店/.test(text)) {
    return { mode: "records", profile: profileDefinitions.booking };
  }
  if (/记账|账本|收支|财务|报销|发票|流水/.test(text)) {
    return { mode: "records", profile: profileDefinitions.finance };
  }
  if (/客户|销售|线索|跟进|会员|商机|CRM/i.test(text)) {
    return { mode: "records", profile: profileDefinitions.crm };
  }
  if (/任务|工单|待办|项目协作|进度管理/.test(text)) {
    return { mode: "records", profile: profileDefinitions.tasks };
  }
  if (/通讯录|联系人|名片|电话簿/.test(text)) {
    return { mode: "records", profile: profileDefinitions.contacts };
  }
  return { mode: "records", profile: profileDefinitions.records };
}

function renderThankYouApp({ project }) {
  const title = cleanTitle(project?.serviceName, "一份认真准备的心意");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    :root {
      --ink: #24322c;
      --muted: #68746e;
      --paper: #f5efe2;
      --paper-deep: #e7dcc7;
      --leaf: #52705d;
      --gold: #ba8b42;
      --line: rgba(62, 77, 68, .18);
    }
    html, body { min-height: 100%; }
    body {
      margin: 0;
      color: var(--ink);
      font-family: "Songti SC", SimSun, Georgia, serif;
      background:
        repeating-linear-gradient(0deg, transparent 0 31px, rgba(80, 101, 88, .045) 31px 32px),
        radial-gradient(circle at 18% 12%, rgba(255,255,255,.92), transparent 34%),
        linear-gradient(145deg, #faf6ed, var(--paper) 52%, #ece2d1);
      overflow-x: hidden;
    }
    body::before,
    body::after {
      content: "";
      position: fixed;
      width: 18rem;
      height: 18rem;
      border: 1px solid var(--line);
      transform: rotate(45deg);
      pointer-events: none;
    }
    body::before { left: -10rem; top: -9rem; }
    body::after { right: -10rem; bottom: -9rem; }
    .page {
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 36px 20px;
      position: relative;
    }
    .page::after {
      content: "";
      width: min(34rem, 80vw);
      height: 1px;
      position: absolute;
      left: 50%;
      bottom: 9vh;
      translate: -50% 0;
      background: linear-gradient(90deg, transparent, var(--line), transparent);
    }
    main {
      width: min(820px, 100%);
      text-align: center;
      animation: arrive .9s cubic-bezier(.2,.75,.2,1) both;
    }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 28px;
      color: var(--leaf);
      font-family: ui-sans-serif, system-ui, sans-serif;
      font-size: 13px;
      letter-spacing: .16em;
    }
    .eyebrow::before,
    .eyebrow::after {
      content: "";
      width: 38px;
      height: 1px;
      background: currentColor;
      opacity: .45;
    }
    .seal {
      width: 72px;
      height: 72px;
      margin: 0 auto 24px;
      display: grid;
      place-items: center;
      border: 1px solid rgba(82, 112, 93, .48);
      border-radius: 50%;
      color: var(--leaf);
      font-size: 28px;
      background: rgba(255,255,255,.32);
      animation: breathe 5s ease-in-out infinite;
    }
    h1 {
      margin: 0;
      font-size: clamp(38px, 7vw, 76px);
      line-height: 1.12;
      font-weight: 500;
      letter-spacing: .04em;
      text-wrap: balance;
    }
    .rule {
      width: 86px;
      height: 2px;
      margin: 32px auto;
      background: var(--gold);
      position: relative;
    }
    .rule::after {
      content: "";
      position: absolute;
      width: 8px;
      height: 8px;
      left: 50%;
      top: 50%;
      translate: -50% -50%;
      rotate: 45deg;
      background: var(--paper);
      border: 1px solid var(--gold);
    }
    .message {
      width: min(620px, 100%);
      margin: 0 auto;
      font-size: clamp(18px, 2.6vw, 23px);
      line-height: 2;
      color: #3d4b44;
      text-align: left;
    }
    .message p { margin: 0 0 1.25em; }
    .message p:last-child { margin-bottom: 0; text-align: right; color: var(--leaf); }
    .signature {
      margin-top: 42px;
      color: var(--muted);
      font-family: ui-sans-serif, system-ui, sans-serif;
      font-size: 13px;
      letter-spacing: .08em;
    }
    .petal {
      position: fixed;
      top: -32px;
      width: 10px;
      height: 16px;
      border-radius: 80% 20% 70% 30%;
      background: rgba(186, 139, 66, .24);
      animation: fall linear infinite;
      pointer-events: none;
    }
    .petal:nth-child(1) { left: 10%; animation-duration: 14s; animation-delay: -4s; }
    .petal:nth-child(2) { left: 32%; animation-duration: 18s; animation-delay: -9s; }
    .petal:nth-child(3) { left: 68%; animation-duration: 16s; animation-delay: -3s; }
    .petal:nth-child(4) { left: 88%; animation-duration: 20s; animation-delay: -12s; }
    @keyframes arrive {
      from { opacity: 0; transform: translateY(18px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes breathe {
      0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(82,112,93,.12); }
      50% { transform: scale(1.04); box-shadow: 0 0 0 12px rgba(82,112,93,0); }
    }
    @keyframes fall {
      from { transform: translate3d(0, -4vh, 0) rotate(0); }
      to { transform: translate3d(48px, 108vh, 0) rotate(260deg); }
    }
    @media (max-width: 600px) {
      .page { padding: 28px 18px; align-items: start; padding-top: 12vh; }
      .eyebrow { margin-bottom: 22px; font-size: 11px; }
      .seal { width: 58px; height: 58px; margin-bottom: 20px; }
      h1 { font-size: clamp(36px, 13vw, 54px); }
      .message { text-align: left; line-height: 1.85; }
      .signature { margin-top: 34px; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; }
    }
  </style>
</head>
<body>
  <span class="petal" aria-hidden="true"></span>
  <span class="petal" aria-hidden="true"></span>
  <span class="petal" aria-hidden="true"></span>
  <span class="petal" aria-hidden="true"></span>
  <main class="page">
    <div class="eyebrow">一份认真准备的心意</div>
    <div class="seal" aria-hidden="true">谢</div>
    <h1>谢谢你，<br />认真看见这份心意</h1>
    <div class="rule" aria-hidden="true"></div>
    <section class="message" aria-label="感谢内容">
      <p>有些话不需要复杂的铺垫，只想在此时此刻认真地说一声：谢谢。</p>
      <p>谢谢你的耐心、理解和回应。愿这份心意被温柔接住，也愿你接下来的每一天，都有值得期待的小事发生。</p>
      <p>谢谢你。</p>
    </section>
    <div class="signature">愿你心有所想，行有所成</div>
  </main>
</body>
</html>`;
}

function renderRecordsApp({ project, customerMessage, profile }) {
  const title = cleanTitle(project?.serviceName, profile.title);
  const config = {
    ...profile,
    title,
    storageKey: `suoxiang-ready-${profile.kind}-${String(project?.id || "local").replace(/[^A-Za-z0-9_-]/g, "")}`,
    sourceNote: String(customerMessage || "").slice(0, 180)
  };
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    :root {
      --ink: #172821;
      --muted: #69776f;
      --line: #d9e0da;
      --paper: #f5f7f3;
      --surface: #ffffff;
      --brand: #176957;
      --brand-dark: #0c4c3e;
      --brand-soft: #e5f2ed;
      --accent: #c98636;
      --danger: #a9473e;
      --shadow: 0 14px 34px rgba(22, 48, 37, .10);
    }
    body {
      margin: 0;
      min-width: 320px;
      color: var(--ink);
      background:
        linear-gradient(120deg, rgba(23,105,87,.06), transparent 32%),
        var(--paper);
      font-family: "Microsoft YaHei", "PingFang SC", ui-sans-serif, sans-serif;
    }
    button, input, select, textarea { font: inherit; }
    button { cursor: pointer; }
    .app { min-height: 100vh; }
    .topbar {
      min-height: 74px;
      padding: 14px clamp(18px, 4vw, 44px);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 22px;
      background: rgba(255,255,255,.92);
      border-bottom: 1px solid var(--line);
      position: sticky;
      top: 0;
      z-index: 10;
      backdrop-filter: blur(14px);
    }
    .brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .brand-mark {
      width: 42px;
      height: 42px;
      border-radius: 9px;
      background: var(--brand);
      color: white;
      display: grid;
      place-items: center;
      font-weight: 800;
      flex: 0 0 auto;
    }
    .brand-copy { min-width: 0; }
    .brand-copy strong { display: block; font-size: 17px; }
    .brand-copy small { display: block; color: var(--muted); margin-top: 3px; }
    .top-actions { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; justify-content: flex-end; }
    .button {
      min-height: 39px;
      border: 1px solid transparent;
      border-radius: 7px;
      padding: 8px 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      background: transparent;
      color: var(--ink);
      font-weight: 700;
    }
    .button.primary { background: var(--brand); color: #fff; }
    .button.primary:hover { background: var(--brand-dark); }
    .button.ghost { border-color: var(--line); background: #fff; }
    .button.danger { color: var(--danger); border-color: rgba(169,71,62,.25); background: #fff; }
    .button.icon-only { width: 38px; padding: 0; }
    .shell { width: min(1240px, calc(100% - 32px)); margin: 0 auto; padding: 28px 0 52px; }
    .hero {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 22px;
      margin-bottom: 20px;
    }
    .kicker {
      display: inline-flex;
      gap: 8px;
      align-items: center;
      color: var(--brand);
      font-size: 12px;
      font-weight: 800;
      letter-spacing: .1em;
      margin-bottom: 9px;
    }
    .kicker::before { content: ""; width: 20px; height: 2px; background: currentColor; }
    h1 { margin: 0; font-size: clamp(28px, 4vw, 42px); line-height: 1.15; letter-spacing: -.02em; }
    .hero p { margin: 10px 0 0; color: var(--muted); line-height: 1.7; }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      margin: 22px 0;
    }
    .stat {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 17px 18px;
      box-shadow: 0 4px 14px rgba(22,48,37,.035);
    }
    .stat span { color: var(--muted); font-size: 13px; }
    .stat strong { display: block; font-size: 28px; margin-top: 8px; letter-spacing: -.02em; }
    .workspace {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 8px;
      box-shadow: var(--shadow);
      overflow: hidden;
    }
    .toolbar {
      padding: 16px;
      display: flex;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--line);
      flex-wrap: wrap;
    }
    .filters { display: flex; gap: 9px; align-items: center; flex: 1; flex-wrap: wrap; }
    .search {
      position: relative;
      min-width: min(330px, 100%);
      flex: 1;
      max-width: 430px;
    }
    .search input { width: 100%; padding-left: 38px; }
    .search::before {
      content: "";
      width: 12px;
      height: 12px;
      border: 2px solid var(--muted);
      border-radius: 50%;
      position: absolute;
      left: 14px;
      top: 13px;
      opacity: .65;
    }
    input, select, textarea {
      border: 1px solid var(--line);
      border-radius: 7px;
      background: #fff;
      color: var(--ink);
      padding: 10px 12px;
      outline: none;
    }
    input:focus, select:focus, textarea:focus {
      border-color: var(--brand);
      box-shadow: 0 0 0 3px rgba(23,105,87,.10);
    }
    select { min-height: 41px; min-width: 132px; }
    .table-wrap { overflow: auto; }
    table { width: 100%; border-collapse: collapse; min-width: 780px; }
    th, td { text-align: left; padding: 13px 14px; border-bottom: 1px solid #edf1ed; vertical-align: middle; }
    th { color: var(--muted); font-size: 12px; background: #fbfcfa; position: sticky; top: 0; z-index: 1; }
    tbody tr:hover { background: #f8fbf8; }
    td { font-size: 14px; }
    .cell-main { font-weight: 700; }
    .cell-note { color: var(--muted); max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .status {
      display: inline-flex;
      align-items: center;
      min-height: 26px;
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--brand-soft);
      color: var(--brand-dark);
      font-size: 12px;
      font-weight: 800;
      white-space: nowrap;
    }
    .row-actions { display: flex; gap: 6px; justify-content: flex-end; }
    .row-actions button {
      border: 1px solid var(--line);
      background: #fff;
      color: var(--ink);
      min-height: 31px;
      border-radius: 6px;
      padding: 4px 9px;
      font-size: 12px;
    }
    .row-actions button:hover { border-color: #a7b9af; background: #f8fbf8; }
    .empty {
      padding: 54px 20px;
      text-align: center;
      color: var(--muted);
    }
    .empty strong { display: block; color: var(--ink); font-size: 18px; margin-bottom: 8px; }
    .mobile-list { display: none; }
    .dialog-backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      background: rgba(14,29,23,.45);
      display: grid;
      place-items: center;
      padding: 18px;
    }
    .dialog {
      width: min(620px, 100%);
      max-height: calc(100vh - 36px);
      overflow: auto;
      background: #fff;
      border-radius: 9px;
      box-shadow: 0 24px 70px rgba(0,0,0,.22);
    }
    .dialog-head {
      position: sticky;
      top: 0;
      z-index: 2;
      padding: 18px 20px;
      border-bottom: 1px solid var(--line);
      background: #fff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .dialog-head h2 { margin: 0; font-size: 20px; }
    .dialog-head p { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
    .close-button { border: 0; background: #f2f5f2; width: 36px; height: 36px; border-radius: 7px; font-size: 21px; }
    .record-form { padding: 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
    .field { display: grid; gap: 7px; }
    .field.full { grid-column: 1 / -1; }
    .field label { font-size: 13px; font-weight: 700; color: #35453d; }
    .field label em { font-style: normal; color: var(--danger); }
    .field input, .field select, .field textarea { width: 100%; }
    .field textarea { min-height: 96px; resize: vertical; }
    .dialog-foot {
      grid-column: 1 / -1;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 9px;
      padding-top: 5px;
    }
    .toast {
      position: fixed;
      left: 50%;
      bottom: 24px;
      z-index: 80;
      translate: -50% 0;
      background: #17392f;
      color: #fff;
      padding: 11px 16px;
      border-radius: 7px;
      box-shadow: 0 12px 30px rgba(0,0,0,.22);
      opacity: 0;
      transform: translateY(10px);
      pointer-events: none;
      transition: .2s ease;
    }
    .toast.show { opacity: 1; transform: translateY(0); }
    .footer-note { text-align: center; color: var(--muted); font-size: 12px; margin-top: 18px; }
    @media (max-width: 800px) {
      .topbar { position: static; align-items: flex-start; }
      .top-actions .button span { display: none; }
      .top-actions .button { width: 40px; padding: 0; }
      .hero { align-items: flex-start; flex-direction: column; }
      .stats { grid-template-columns: 1fr; }
      .table-wrap { display: none; }
      .mobile-list { display: grid; gap: 10px; padding: 12px; }
      .mobile-card { border: 1px solid var(--line); border-radius: 7px; padding: 14px; background: #fff; }
      .mobile-card-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
      .mobile-card h3 { margin: 0; font-size: 16px; }
      .mobile-fields { display: grid; gap: 5px; margin-top: 10px; color: var(--muted); font-size: 13px; }
      .mobile-card .row-actions { justify-content: flex-start; margin-top: 12px; }
      .record-form { grid-template-columns: 1fr; }
      .field.full, .dialog-foot { grid-column: auto; }
      .search { max-width: none; }
    }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark">想</span>
        <span class="brand-copy"><strong id="app-title"></strong><small id="app-kicker"></small></span>
      </div>
      <div class="top-actions">
        <button class="button ghost" type="button" id="export-button" title="导出备份"><span>导出备份</span>↓</button>
        <button class="button ghost" type="button" id="import-button" title="导入备份"><span>导入备份</span>↑</button>
        <button class="button primary" type="button" id="add-button"><span>新增记录</span>＋</button>
        <input type="file" id="import-file" accept=".json,application/json" hidden />
      </div>
    </header>

    <main class="shell">
      <section class="hero">
        <div>
          <div class="kicker" id="app-kicker-large"></div>
          <h1 id="hero-title"></h1>
          <p id="hero-description"></p>
        </div>
      </section>

      <section class="stats" id="stats"></section>

      <section class="workspace">
        <div class="toolbar">
          <div class="filters">
            <label class="search">
              <input id="search-input" type="search" placeholder="搜索名称、备注或状态" autocomplete="off" />
            </label>
            <select id="status-filter" aria-label="按状态筛选"></select>
          </div>
          <span id="result-count" class="cell-note"></span>
        </div>
        <div class="table-wrap">
          <table>
            <thead id="table-head"></thead>
            <tbody id="table-body"></tbody>
          </table>
        </div>
        <div class="mobile-list" id="mobile-list"></div>
        <div class="empty" id="empty-state" hidden>
          <strong>还没有记录</strong>
          <span>点击右上角“新增记录”开始使用。</span>
        </div>
      </section>
      <p class="footer-note">数据保存在当前浏览器，可随时导出备份。</p>
    </main>
  </div>

  <div class="dialog-backdrop" id="dialog-backdrop" hidden>
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <header class="dialog-head">
        <div><h2 id="dialog-title">新增记录</h2><p id="dialog-subtitle"></p></div>
        <button class="close-button" type="button" id="dialog-close" aria-label="关闭">×</button>
      </header>
      <form class="record-form" id="record-form"></form>
    </section>
  </div>
  <div class="toast" id="toast" role="status"></div>

  <script>
    const CONFIG = ${safeJson(config)};
    const state = {
      records: [],
      editingId: "",
      query: "",
      status: ""
    };

    const byId = (id) => document.getElementById(id);
    const escapeText = (value) => String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
    const createId = () => window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : "record-" + Date.now() + "-" + Math.random().toString(16).slice(2);
    const today = () => new Date().toISOString().slice(0, 10);
    const formatNumber = (value) => new Intl.NumberFormat("zh-CN", {
      maximumFractionDigits: 2
    }).format(Number(value || 0));
    const statusField = CONFIG.fields.find((field) => field.type === "select");
    const primaryField = CONFIG.fields[0];

    function loadRecords() {
      try {
        const parsed = JSON.parse(localStorage.getItem(CONFIG.storageKey) || "[]");
        state.records = Array.isArray(parsed) ? parsed : [];
      } catch {
        state.records = [];
      }
    }

    function saveRecords() {
      localStorage.setItem(CONFIG.storageKey, JSON.stringify(state.records));
    }

    function toast(message) {
      const node = byId("toast");
      node.textContent = message;
      node.classList.add("show");
      clearTimeout(toast.timer);
      toast.timer = setTimeout(() => node.classList.remove("show"), 2200);
    }

    function filteredRecords() {
      const query = state.query.trim().toLowerCase();
      return state.records.filter((record) => {
        const matchesQuery = !query || Object.values(record).some((value) =>
          String(value || "").toLowerCase().includes(query)
        );
        const matchesStatus = !state.status || record[statusField?.key] === state.status;
        return matchesQuery && matchesStatus;
      });
    }

    function metricValues(records) {
      const now = new Date();
      const month = now.getMonth();
      const year = now.getFullYear();
      const monthCount = records.filter((record) => {
        const date = new Date(record.createdAt);
        return date.getFullYear() === year && date.getMonth() === month;
      }).length;
      const status = statusField
        ? records.filter((record) => record[statusField.key] && !/完成|归档|停用/.test(record[statusField.key])).length
        : 0;

      if (CONFIG.kind === "inventory") {
        const quantity = records.reduce((sum, record) => sum + Number(record.quantity || 0), 0);
        const low = records.filter((record) => /低库存|缺货/.test(String(record.status || ""))).length;
        return [
          ["商品种类", records.length],
          ["库存总量", formatNumber(quantity)],
          ["需要补货", low]
        ];
      }
      if (CONFIG.kind === "finance") {
        const income = records.filter((record) => record.type === "收入")
          .reduce((sum, record) => sum + Number(record.amount || 0), 0);
        const expense = records.filter((record) => record.type === "支出")
          .reduce((sum, record) => sum + Number(record.amount || 0), 0);
        return [
          ["记录数量", records.length],
          ["收入合计", "¥" + formatNumber(income)],
          ["支出合计", "¥" + formatNumber(expense)]
        ];
      }
      const labels = {
        crm: ["客户总数", "本月新增", "跟进中"],
        booking: ["预约总数", "本月新增", "待处理"],
        tasks: ["任务总数", "本月新增", "未完成"],
        contacts: ["联系人总数", "本月新增", "常用联系人"],
        records: ["记录总数", "本月新增", "未完成"]
      }[CONFIG.kind] || ["记录总数", "本月新增", "进行中"];
      return [
        [labels[0], records.length],
        [labels[1], monthCount],
        [labels[2], status]
      ];
    }

    function renderStats() {
      byId("stats").innerHTML = metricValues(state.records)
        .map(([label, value]) => '<article class="stat"><span>' + escapeText(label) + '</span><strong>' + escapeText(value) + '</strong></article>')
        .join("");
    }

    function renderTable(records) {
      const visibleFields = CONFIG.fields.filter((field) => field.key !== "note").slice(0, 6);
      byId("table-head").innerHTML = "<tr>" +
        visibleFields.map((field) => "<th>" + escapeText(field.label) + "</th>").join("") +
        "<th style=\"text-align:right\">操作</th></tr>";
      byId("table-body").innerHTML = records.map((record) => {
        const cells = visibleFields.map((field) => {
          const raw = record[field.key];
          if (field.type === "select" && raw) {
            return '<td><span class="status">' + escapeText(raw) + '</span></td>';
          }
          const className = field === primaryField ? 'cell-main' : 'cell-note';
          return '<td class="' + className + '">' + escapeText(raw || "—") + '</td>';
        }).join("");
        return "<tr>" + cells +
          '<td><div class="row-actions"><button type="button" data-edit="' + escapeText(record.id) + '">编辑</button><button type="button" data-delete="' + escapeText(record.id) + '">删除</button></div></td></tr>';
      }).join("");

      byId("mobile-list").innerHTML = records.map((record) => {
        const details = CONFIG.fields
          .filter((field) => field.key !== primaryField.key && field.key !== "note")
          .slice(0, 4)
          .map((field) => '<div><span>' + escapeText(field.label) + '：</span>' + escapeText(record[field.key] || "—") + '</div>')
          .join("");
        return '<article class="mobile-card"><div class="mobile-card-head"><h3>' +
          escapeText(record[primaryField.key] || CONFIG.entityLabel) + '</h3>' +
          (statusField && record[statusField.key] ? '<span class="status">' + escapeText(record[statusField.key]) + '</span>' : '') +
          '</div><div class="mobile-fields">' + details + '</div><div class="row-actions">' +
          '<button type="button" data-edit="' + escapeText(record.id) + '">编辑</button>' +
          '<button type="button" data-delete="' + escapeText(record.id) + '">删除</button>' +
          '</div></article>';
      }).join("");
    }

    function render() {
      const records = filteredRecords();
      renderStats();
      renderTable(records);
      byId("result-count").textContent = "显示 " + records.length + " / " + state.records.length + " 条";
      byId("empty-state").hidden = records.length > 0;
      byId("table-body").closest(".table-wrap").hidden = records.length === 0;
      byId("mobile-list").hidden = records.length === 0;
    }

    function statusOptions() {
      return statusField?.options || [];
    }

    function setupStatusFilter() {
      const filter = byId("status-filter");
      filter.innerHTML = '<option value="">全部状态</option>' +
        statusOptions().map((status) => '<option value="' + escapeText(status) + '">' + escapeText(status) + '</option>').join("");
      filter.hidden = !statusField;
    }

    function openDialog(record) {
      state.editingId = record?.id || "";
      byId("dialog-title").textContent = record ? "编辑" + CONFIG.entityLabel : "新增" + CONFIG.entityLabel;
      byId("dialog-subtitle").textContent = record ? "修改后保存即可生效。" : "填写后保存，数据会自动留在这个浏览器。";
      const form = byId("record-form");
      form.innerHTML = CONFIG.fields.map((field) => {
        const value = record?.[field.key] ?? "";
        const full = field.type === "textarea" ? " full" : "";
        const required = field.required ? " required" : "";
        const requiredMark = field.required ? ' <em>*</em>' : "";
        let control = "";
        if (field.type === "select") {
          control = '<select name="' + field.key + '"' + required + '>' +
            '<option value="">请选择</option>' +
            field.options.map((option) => '<option value="' + escapeText(option) + '"' + (option === value ? " selected" : "") + '>' + escapeText(option) + '</option>').join("") +
            '</select>';
        } else if (field.type === "textarea") {
          control = '<textarea name="' + field.key + '"' + required + '>' + escapeText(value) + '</textarea>';
        } else {
          const step = field.step ? ' step="' + field.step + '"' : "";
          control = '<input type="' + field.type + '" name="' + field.key + '" value="' + escapeText(value) + '"' + step + required + ' />';
        }
        return '<div class="field' + full + '"><label>' + escapeText(field.label) + requiredMark + '</label>' + control + '</div>';
      }).join("") +
        '<div class="dialog-foot"><button class="button ghost" type="button" id="dialog-cancel">取消</button><button class="button primary" type="submit">保存</button></div>';
      byId("dialog-backdrop").hidden = false;
      requestAnimationFrame(() => form.querySelector("input, select, textarea")?.focus());
    }

    function closeDialog() {
      byId("dialog-backdrop").hidden = true;
      state.editingId = "";
    }

    function saveForm(event) {
      event.preventDefault();
      const form = event.currentTarget;
      const data = Object.fromEntries(new FormData(form).entries());
      const now = new Date().toISOString();
      if (!data[statusField?.key] && statusOptions().length) {
        data[statusField.key] = statusOptions()[0];
      }
      const dateField = CONFIG.fields.find((field) => field.type === "date");
      if (dateField && !data[dateField.key]) {
        data[dateField.key] = today();
      }

      if (state.editingId) {
        const index = state.records.findIndex((record) => record.id === state.editingId);
        if (index >= 0) {
          state.records[index] = { ...state.records[index], ...data, updatedAt: now };
        }
        toast("修改已保存");
      } else {
        state.records.unshift({
          ...data,
          id: createId(),
          createdAt: now,
          updatedAt: now
        });
        toast(CONFIG.entityLabel + "已新增");
      }
      saveRecords();
      closeDialog();
      render();
    }

    function deleteRecord(id) {
      const record = state.records.find((item) => item.id === id);
      if (!record) return;
      if (!confirm("确定删除“" + (record[primaryField.key] || CONFIG.entityLabel) + "”吗？")) return;
      state.records = state.records.filter((item) => item.id !== id);
      saveRecords();
      render();
      toast("记录已删除");
    }

    function exportBackup() {
      const blob = new Blob([JSON.stringify(state.records, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = CONFIG.title + "-数据备份-" + today() + ".json";
      link.click();
      URL.revokeObjectURL(link.href);
      toast("备份已导出");
    }

    function importBackup(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const records = JSON.parse(String(reader.result || "[]"));
          if (!Array.isArray(records)) throw new Error("invalid");
          state.records = records.filter((record) => record && typeof record === "object").map((record) => ({
            ...record,
            id: record.id || createId(),
            createdAt: record.createdAt || new Date().toISOString(),
            updatedAt: record.updatedAt || new Date().toISOString()
          }));
          saveRecords();
          render();
          toast("备份已导入");
        } catch {
          toast("备份文件格式不正确");
        }
      };
      reader.readAsText(file);
    }

    function init() {
      byId("app-title").textContent = CONFIG.title;
      document.title = CONFIG.title;
      byId("app-kicker").textContent = CONFIG.kicker;
      byId("app-kicker-large").textContent = CONFIG.kicker;
      byId("hero-title").textContent = CONFIG.title;
      byId("hero-description").textContent = CONFIG.description;
      setupStatusFilter();
      loadRecords();
      render();
    }

    byId("add-button").addEventListener("click", () => openDialog(null));
    byId("dialog-close").addEventListener("click", closeDialog);
    byId("dialog-backdrop").addEventListener("click", (event) => {
      if (event.target === byId("dialog-backdrop")) closeDialog();
    });
    byId("record-form").addEventListener("submit", saveForm);
    byId("search-input").addEventListener("input", (event) => {
      state.query = event.target.value;
      render();
    });
    byId("status-filter").addEventListener("change", (event) => {
      state.status = event.target.value;
      render();
    });
    byId("export-button").addEventListener("click", exportBackup);
    byId("import-button").addEventListener("click", () => byId("import-file").click());
    byId("import-file").addEventListener("change", (event) => {
      importBackup(event.target.files?.[0]);
      event.target.value = "";
    });
    document.addEventListener("click", (event) => {
      const editButton = event.target.closest("[data-edit]");
      if (editButton) {
        const record = state.records.find((item) => item.id === editButton.dataset.edit);
        if (record) openDialog(record);
      }
      const deleteButton = event.target.closest("[data-delete]");
      if (deleteButton) deleteRecord(deleteButton.dataset.delete);
      if (event.target.id === "dialog-cancel") closeDialog();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !byId("dialog-backdrop").hidden) closeDialog();
    });
    init();
  </script>
</body>
</html>`;
}

export function buildReadyToUseApp(context) {
  const selected = selectProfile(context);
  if (selected.mode === "thankyou") {
    return {
      mode: "thankyou",
      label: "展示页面",
      html: renderThankYouApp(context)
    };
  }
  return {
    mode: "records",
    label: selected.profile.title,
    html: renderRecordsApp({ ...context, profile: selected.profile })
  };
}
