/**
 * Smart Member Hub — Google Sheets edition (container-bound)
 *
 * A free, open-source membership & QR check-in system for any business that
 * runs on memberships or bookings (gyms, pools, yoga studios, co-working,
 * tuition centres, sports clubs).
 *
 * INSTALL:
 *   1. Create a new blank Google Sheet
 *   2. Extensions → Apps Script
 *   3. Paste this whole file into Code.gs (replace defaults)
 *   4. ⚙️ Project Settings → tick "Show appsscript.json manifest"
 *   5. Replace appsscript.json with the manifest, Save
 *   6. Go back to the Sheet, refresh (F5)
 *   7. Menu "💪 Member Hub" → "▶ Run Setup (install)" → authorize
 *   8. After setup: Deploy → New deployment → Web app
 *      (Execute as: Me · Access: Anyone) → copy the URL
 *      → that URL is your phone-scanner — bookmark it.
 */

// ============================================================================
// CONSTANTS
// ============================================================================

const SETUP_VERSION = '1.0.0';

const PROP_KEYS = {
  SETUP_COMPLETED_AT: 'MH_SETUP_COMPLETED_AT',
  SETUP_VERSION: 'MH_SETUP_VERSION'
};

const TAB_NAMES = {
  USAGE: '📖 How to Use',
  MEMBERS: 'Members',
  PLANS: 'Plans',
  VISITS: 'Visits',
  SETTINGS: 'Settings',
  TEMPLATES: 'Email Templates',
  LOGS: 'Logs'
};

const MEMBER_HEADERS = [
  'member_id', 'name', 'email', 'phone', 'plan_id', 'start_date',
  'end_date', 'status', 'qr_token', 'last_scan_at', 'total_visits', 'notes'
];

const PLAN_HEADERS = [
  'plan_id', 'display_name', 'duration_days', 'price', 'features', 'active'
];

const VISIT_HEADERS = [
  'visit_id', 'timestamp', 'member_id', 'member_name', 'plan', 'result', 'notes'
];

const STATUS_OPTIONS = ['active', 'expired', 'paused', 'cancelled'];

const LOG_LEVELS = { INFO: 'INFO', WARN: 'WARN', ERROR: 'ERROR' };

// ============================================================================
// SEED DATA (sample "Acme Studio" — edit freely)
// ============================================================================

function seedSettingsRows_() {
  const myEmail = Session.getActiveUser().getEmail() || 'you@example.com';
  const password = generateRandomString_(8);
  return [
    ['setting', 'value', 'what it does'],
    ['business_name', 'Acme Studio', 'Your business name (appears in emails + scanner header)'],
    ['contact_email', myEmail, 'Reply-to address + where weekly digest is sent'],
    ['signature_name', 'Alex Morgan', 'Who the emails are signed from'],
    ['scanner_password', password, 'Password required to open the scanner page (staff-only). Change this anytime to lock out a former employee.'],
    ['web_app_url', '', 'PASTE YOUR DEPLOYED WEB APP URL HERE (ends in /exec). Get it from Apps Script: Deploy → Manage deployments → copy the active Web app URL. Leave blank to auto-detect (often wrong).'],
    ['one_scan_per_day', true, 'Each member can scan ONCE per day. Second scan same day shows "Already checked in" without logging a duplicate visit.'],
    ['expiry_reminder_days', '14,7,1', 'Comma-separated days BEFORE end_date to send renewal reminders'],
    ['auto_expire_members', true, 'On end_date, auto-flip status to "expired"'],
    ['send_welcome_with_qr', true, 'Email the welcome+QR automatically when a new member is added'],
    ['weekly_digest_enabled', true, 'Send you the weekly engagement digest'],
    ['weekly_digest_day', 'Monday', 'Which weekday the digest is sent'],
    ['currency_symbol', '$', 'Shown before every amount']
  ];
}

function seedPlansRows_() {
  return [
    ['plan_id', 'display_name', 'duration_days', 'price', 'features', 'active'],
    ['monthly', 'Monthly Unlimited', 30, 1500, 'Unlimited classes, locker access', true],
    ['quarterly', '3-Month Unlimited', 90, 4200, 'Unlimited classes, locker, 1 guest pass/month', true],
    ['annual', 'Annual Unlimited', 365, 14400, 'Unlimited classes, locker, 2 guest passes/month, free workshop entry', true],
    ['10_pack', '10-Class Pack', 90, 1800, '10 classes within 90 days', true]
  ];
}

function seedMemberRows_() {
  const myEmail = Session.getActiveUser().getEmail() || 'you@example.com';
  return [
    // First sample uses YOUR email — when setup emails the welcome, you actually get one
    ['M0001', 'Sample Member (you)', myEmail, '555-0100', 'monthly', daysAgo_(5), daysFromNow_(25), 'active', generateRandomString_(16), '', 0, 'Sample — try scanning the QR sent to your email'],
    ['M0002', 'Sarah Mitchell', 'sarah@example.com', '555-0142', 'quarterly', daysAgo_(40), daysFromNow_(50), 'active', generateRandomString_(16), daysAgo_(2), 18, 'Sample — active, 18 visits'],
    ['M0003', 'David Park', 'david@example.com', '555-0177', 'monthly', daysAgo_(28), daysFromNow_(2), 'active', generateRandomString_(16), daysAgo_(1), 22, 'Sample — expiring in 2 days (yellow)'],
    ['M0004', 'Linda Chen', 'linda@example.com', '555-0211', 'annual', daysAgo_(380), daysAgo_(15), 'expired', generateRandomString_(16), daysAgo_(20), 240, 'Sample — expired, ripe for renewal']
  ];
}

function seedTemplatesRows_() {
  return [
    ['template_id', 'subject', 'body'],
    ['welcome_with_qr', 'Welcome to {{business_name}} — your member QR is inside',
     'Hi {{member_name}},\n\nWelcome to {{business_name}}! Your membership is active until {{end_date}}.\n\nYour personal QR code is below. Save the image, screenshot it, or add it to Apple/Google Wallet. Show it at the door to check in.\n\n{{qr_image}}\n\nMember ID: {{member_id}}\nPlan: {{plan_name}}\n\nSee you soon,\n{{signature_name}}\n{{business_name}}'],
    ['expiry_reminder', 'Your {{business_name}} membership expires in {{days_until_expiry}} days',
     'Hi {{member_name}},\n\nJust a friendly heads-up: your {{plan_name}} membership at {{business_name}} expires on {{end_date}} — that\'s in {{days_until_expiry}} days.\n\nRenew anytime — just reply to this email or drop by the front desk.\n\n{{signature_name}}\n{{business_name}}'],
    ['expired_followup', 'Your {{business_name}} membership has expired — come back?',
     'Hi {{member_name}},\n\nWe noticed your {{plan_name}} membership expired on {{end_date}}. We\'d love to see you back!\n\nReply or drop by to renew.\n\n{{signature_name}}\n{{business_name}}'],
    ['weekly_digest_intro', 'Your Member Hub digest — {{date}}',
     'Here\'s how things looked at {{business_name}} this week.']
  ];
}

// ============================================================================
// onOpen — adaptive menu
// ============================================================================

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  const installed = !!getProp(PROP_KEYS.SETUP_COMPLETED_AT);
  const menu = ui.createMenu('💪 Member Hub');

  if (!installed) {
    menu.addItem('▶ Run Setup (install)', 'setup')
        .addSeparator()
        .addItem('📖 What is this?', 'showInstallHelp');
  } else {
    menu.addItem('➕ Add member',                'showAddMemberDialog')
        .addItem('📱 Open scanner (this URL)',   'showScannerLink')
        .addItem('🔗 Show a member\'s QR',       'showMemberQrDialog')
        .addSeparator()
        .addItem('Send expiry reminders now',    'sendExpiryRemindersNow')
        .addItem('Email me the weekly digest',   'sendDigestNow')
        .addSeparator()
        .addItem('📖 Show usage guide',          'showUsageGuide')
        .addItem('Show installation status',     'showStatusDialog')
        .addSeparator()
        .addItem('Re-install triggers',          'installTriggers')
        .addItem('⚠️ Reset everything',          'resetWithConfirm');
  }
  menu.addToUi();
}

// ============================================================================
// SETUP / INSTALLER
// ============================================================================

function setup() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open this from inside a Google Sheet (Extensions → Apps Script).');

  logBootstrap_('▶ Member Hub setup starting (≈25 seconds)…');

  if (getProp(PROP_KEYS.SETUP_COMPLETED_AT)) {
    const msg = 'Member Hub is already installed. Use the menu to add members, open scanner, or reset.';
    try { ui.alert('Already installed', msg, ui.ButtonSet.OK); } catch (e) {}
    return msg;
  }

  try {
    logBootstrap_('1/5 Building tabs + sample data…');
    buildMembersTab_(ss);
    ensureTab_(ss, TAB_NAMES.PLANS, seedPlansRows_());
    ensureTab_(ss, TAB_NAMES.VISITS, [VISIT_HEADERS]);
    ensureTab_(ss, TAB_NAMES.SETTINGS, seedSettingsRows_());
    ensureTab_(ss, TAB_NAMES.TEMPLATES, seedTemplatesRows_());
    ensureTab_(ss, TAB_NAMES.LOGS, [['timestamp', 'function', 'level', 'message', 'error_stack']]);
    createUsageGuideTab_(ss);

    logBootstrap_('2/5 Formatting (color-coding + dropdowns + widths)…');
    formatHeaders_(ss);

    logBootstrap_('3/5 Removing default empty sheet…');
    const def = ss.getSheetByName('Sheet1');
    if (def && def.getLastRow() === 0) { try { ss.deleteSheet(def); } catch (e) {} }

    logBootstrap_('4/5 Sending welcome emails to sample members…');
    sendWelcomeToSampleMembers_();

    logBootstrap_('5/5 Installing triggers…');
    installTriggers();

    setProp(PROP_KEYS.SETUP_VERSION, SETUP_VERSION);
    setProp(PROP_KEYS.SETUP_COMPLETED_AT, new Date().toISOString());

    onOpen();

    const settings = getSettings();
    const summary =
      '✅ Member Hub installed!\n\n' +
      'NEXT STEP — deploy the scanner web app:\n' +
      '1. In the Apps Script editor: Deploy → New deployment\n' +
      '2. Type: Web app · Execute as: Me · Access: Anyone → Deploy\n' +
      '3. Copy the deployed URL (ends in /exec)\n' +
      '4. Open the Settings tab in this Sheet → paste it into the "web_app_url" cell\n' +
      '   (this is critical — the menu reads from there to give you the right scanner URL)\n\n' +
      'Then:\n' +
      '• 💪 Member Hub → "📱 Open scanner" will show your real scanner URL\n' +
      '• Scanner password: ' + settings.scanner_password + '\n' +
      '• Sample member (you) got a welcome email with a QR — try scanning it!\n' +
      '• Open "📖 How to Use" for the full guide.';
    logBootstrap_(summary);
    try { ui.alert('✅ Setup complete', summary, ui.ButtonSet.OK); } catch (e) {}

    try { ss.setActiveSheet(ss.getSheetByName(TAB_NAMES.USAGE)); } catch (e) {}
    return summary;

  } catch (err) {
    logBootstrap_('❌ Setup failed: ' + err.message);
    logBootstrap_(err.stack || '');
    try { ui.alert('❌ Setup failed', err.message + '\n\nSee execution log.', ui.ButtonSet.OK); } catch (e) {}
    throw err;
  }
}

function reset() {
  logBootstrap_('⚠️ Resetting Member Hub…');
  ScriptApp.getProjectTriggers().forEach(function (t) {
    const h = t.getHandlerFunction();
    if (h === 'dailyExpirySweep' || h === 'onEditInstallable') ScriptApp.deleteTrigger(t);
  });
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss.getSheetByName('_tmp') === null) ss.insertSheet('_tmp');
    Object.values(TAB_NAMES).forEach(function (name) {
      const t = ss.getSheetByName(name);
      if (t) ss.deleteSheet(t);
    });
    const tmp = ss.getSheetByName('_tmp');
    if (tmp) tmp.setName('Sheet1').clear();
  } catch (err) { logBootstrap_('  ⚠ Tab cleanup: ' + err.message); }
  Object.keys(PROP_KEYS).forEach(function (k) { deleteProp(PROP_KEYS[k]); });
  try { onOpen(); } catch (e) {}
  logBootstrap_('✅ Reset complete.');
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    const h = t.getHandlerFunction();
    if (h === 'dailyExpirySweep' || h === 'onEditInstallable') ScriptApp.deleteTrigger(t);
  });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.newTrigger('dailyExpirySweep').timeBased().everyDays(1).atHour(8).create();
  ScriptApp.newTrigger('onEditInstallable').forSpreadsheet(ss).onEdit().create();
  logBootstrap_('Triggers installed: dailyExpirySweep (8am daily) + onEditInstallable');
}

// ============================================================================
// TAB BUILDERS
// ============================================================================

function buildMembersTab_(ss) {
  let tab = ss.getSheetByName(TAB_NAMES.MEMBERS);
  if (!tab) tab = ss.insertSheet(TAB_NAMES.MEMBERS);
  if (tab.getLastRow() === 0) {
    tab.getRange(1, 1, 1, MEMBER_HEADERS.length).setValues([MEMBER_HEADERS]);
    const rows = seedMemberRows_();
    tab.getRange(2, 1, rows.length, MEMBER_HEADERS.length).setValues(rows);
  }
  tab.setFrozenRows(1);
  tab.getRange(1, 1, 1, MEMBER_HEADERS.length)
     .setFontWeight('bold').setBackground('#0F766E').setFontColor('#ffffff');

  const statusCol = MEMBER_HEADERS.indexOf('status') + 1;
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUS_OPTIONS, true).build();
  tab.getRange(2, statusCol, 1000, 1).setDataValidation(rule);

  applyMemberFormatting_(tab);
}

function applyMemberFormatting_(tab) {
  const statusL = colLetter_(MEMBER_HEADERS.indexOf('status') + 1);
  const endL    = colLetter_(MEMBER_HEADERS.indexOf('end_date') + 1);
  const range = tab.getRange(2, 1, 1000, MEMBER_HEADERS.length);

  const activeRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND($' + statusL + '2="active",$' + endL + '2>TODAY()+14)')
    .setBackground('#E6F4EA')
    .setRanges([range]).build();

  const expiringRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=AND($' + statusL + '2="active",$' + endL + '2<=TODAY()+14,$' + endL + '2>=TODAY())')
    .setBackground('#FEF7E0')
    .setRanges([range]).build();

  const expiredRule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=OR($' + statusL + '2="expired",AND($' + statusL + '2="active",$' + endL + '2<TODAY()))')
    .setBackground('#FCE8E6')
    .setRanges([range]).build();

  tab.setConditionalFormatRules([activeRule, expiringRule, expiredRule]);
}

function ensureTab_(ss, name, rows) {
  let tab = ss.getSheetByName(name);
  if (!tab) tab = ss.insertSheet(name);
  if (tab.getLastRow() === 0 && rows && rows.length) {
    tab.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  }
  tab.setFrozenRows(1);
  return tab;
}

function formatHeaders_(ss) {
  [TAB_NAMES.PLANS, TAB_NAMES.VISITS, TAB_NAMES.SETTINGS, TAB_NAMES.TEMPLATES, TAB_NAMES.LOGS]
    .forEach(function (name) {
      const t = ss.getSheetByName(name);
      if (t) t.getRange(1, 1, 1, t.getLastColumn())
        .setFontWeight('bold').setBackground('#0F766E').setFontColor('#ffffff');
    });
  const s = ss.getSheetByName(TAB_NAMES.SETTINGS);
  if (s) { s.setColumnWidth(1, 220); s.setColumnWidth(2, 240); s.setColumnWidth(3, 420); }
  const tpl = ss.getSheetByName(TAB_NAMES.TEMPLATES);
  if (tpl) { tpl.setColumnWidth(1, 150); tpl.setColumnWidth(2, 340); tpl.setColumnWidth(3, 560);
             tpl.getRange(2, 3, tpl.getLastRow(), 1).setWrap(true); }
}

function createUsageGuideTab_(ss) {
  let tab = ss.getSheetByName(TAB_NAMES.USAGE);
  if (!tab) tab = ss.insertSheet(TAB_NAMES.USAGE, 0); else tab.clear();

  const lines = [
    ['Member Hub — How to Use', ''],
    ['', ''],
    ['Your sheet is now a complete membership system: members get unique QR codes, you scan them at the door, the system verifies & logs visits, and reminders fire automatically.', ''],
    ['', ''],
    ['QUICK START', ''],
    ['1. Deploy the scanner web app', 'Apps Script editor → Deploy → New deployment → Web app. Execute as: Me. Access: Anyone. Copy the URL — that\'s your phone scanner.'],
    ['2. Get the URL anytime', 'Menu: 💪 Member Hub → "📱 Open scanner (this URL)". Bookmark it on your phone.'],
    ['3. Test it', 'Sample member INV M0001 uses your email. Open the welcome email, scan its QR with your scanner. You should see ✅ Verified.'],
    ['4. Add real members', 'Menu: "➕ Add member" — fills name, email, phone, plan, dates. Auto-generates a QR and emails a welcome.'],
    ['5. Mark visits', 'Just have members scan at the door. Each scan logs to the Visits tab automatically.'],
    ['', ''],
    ['HOW SCANNING WORKS', ''],
    ['One scan per day per member', 'A second scan the same day shows "⚠️ Already checked in today at HH:MM" without logging a duplicate.'],
    ['Active members', 'Show ✅ green: name, plan, days remaining.'],
    ['Expiring soon (≤14 days)', 'Show ⚠️ yellow: "expires in N days — consider renewing".'],
    ['Expired / inactive', 'Show ❌ red: scanner refuses, you can renew on the spot.'],
    ['Unknown QR', 'Shows ❓ red: "Unrecognized member."'],
    ['', ''],
    ['COLOR CODING IN THE SHEET', ''],
    ['Green row', 'Active member, expiry more than 14 days away'],
    ['Yellow row', 'Active but expiring within 14 days — chase them for renewal'],
    ['Red row', 'Expired (status="expired" or end_date in the past)'],
    ['', ''],
    ['AUTOMATIONS', ''],
    ['Daily 8am', 'Sends expiry reminders (14/7/1 days before). Auto-expires anyone past end_date.'],
    ['Weekly Monday', 'Emails you the engagement digest (visits this week, top members, expiring soon).'],
    ['On member add', 'New row in Members tab → auto-generates QR + sends welcome email (if enabled in Settings).'],
    ['', ''],
    ['MENU ITEMS', ''],
    ['➕ Add member', 'Simple form — no column knowledge needed.'],
    ['📱 Open scanner', 'Shows the scanner URL. Bookmark on your phone for one-tap access.'],
    ['🔗 Show a member\'s QR', 'Look up a member, see their QR + share link.'],
    ['Send expiry reminders now', 'Manual run (great for testing).'],
    ['Email me the weekly digest', 'On-demand digest.'],
    ['Re-install triggers', 'If automations stop, click to repair.'],
    ['⚠️ Reset everything', 'Wipes everything. Confirms first.'],
    ['', ''],
    ['CUSTOMIZE EVERYTHING IN THE SHEET', ''],
    ['Settings tab', 'Company name, scanner password, reminder timing, currency — each row explains itself.'],
    ['Plans tab', 'Add/edit membership plans (Monthly, Annual, 10-Pack, etc.).'],
    ['Email Templates tab', 'Rewrite welcome / reminder / digest emails. Keep {{placeholders}}.'],
    ['', ''],
    ['GOING LIVE', ''],
    ['Delete sample members', 'Remove rows M0001–M0004 before adding real ones.'],
    ['Change scanner password', 'Settings → scanner_password. Change anytime to lock out former staff.'],
    ['', ''],
    ['SUPPORT', ''],
    ['Free version: community support', ''],
    ['Want it customized for your business?', 'Contact: ' + (Session.getActiveUser().getEmail() || 'see the article')]
  ];

  tab.getRange(1, 1, lines.length, 2).setValues(lines);
  tab.getRange(1, 1).setFontSize(20).setFontWeight('bold').setFontColor('#0F766E');
  tab.setColumnWidth(1, 240); tab.setColumnWidth(2, 620);
  tab.getRange(1, 2, lines.length, 1).setWrap(true);
  tab.setFrozenRows(1);
  lines.forEach(function (row, i) {
    if (row[0] && row[0] === row[0].toUpperCase() && row[0].length > 3 && !row[1]) {
      tab.getRange(i + 1, 1, 1, 2).setFontWeight('bold').setBackground('#E0F2F1').setFontColor('#0F766E');
    }
  });
}

// ============================================================================
// MENU HANDLERS
// ============================================================================

function showInstallHelp() {
  const html = '<div style="font-family:Helvetica,Arial,sans-serif;padding:16px;line-height:1.6">' +
    '<h2 style="color:#0F766E;margin-top:0">Smart Member Hub</h2>' +
    '<p>A free, open-source membership system. Every member gets a unique QR code; you scan it at the door from your phone.</p>' +
    '<p><b>Run Setup creates:</b></p>' +
    '<ul>' +
      '<li>Members, Plans, Visits, Settings, Email Templates, Logs tabs (with samples)</li>' +
      '<li>Color-coding (green active, yellow expiring, red expired)</li>' +
      '<li>Daily 8am expiry-reminder sweep + weekly digest trigger</li>' +
      '<li>Auto-QR + welcome email when you add a member</li>' +
    '</ul>' +
    '<p><b>After setup:</b> Deploy → Web app → bookmark the URL on your phone = your scanner.</p>' +
    '<p style="margin-top:18px"><em>Click 💪 Member Hub → "▶ Run Setup (install)" to begin.</em></p></div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(480).setHeight(420), 'About Member Hub');
}

function showAddMemberDialog() {
  const plans = loadPlans_().filter(function (p) { return String(p.active).toLowerCase() === 'true'; });
  const planOptions = plans.map(function (p) {
    return '<option value="' + p.plan_id + '">' + p.display_name + ' (' + p.duration_days + ' days)</option>';
  }).join('');

  const html =
    '<div style="font-family:Helvetica,Arial,sans-serif;padding:16px;max-width:380px">' +
    '<h3 style="margin-top:0;color:#0F766E">Add a member</h3>' +
    '<label style="display:block;margin:6px 0">Name<br><input id="name" style="width:100%;padding:8px;box-sizing:border-box"></label>' +
    '<label style="display:block;margin:6px 0">Email<br><input id="email" type="email" style="width:100%;padding:8px;box-sizing:border-box"></label>' +
    '<label style="display:block;margin:6px 0">Phone (optional)<br><input id="phone" style="width:100%;padding:8px;box-sizing:border-box"></label>' +
    '<label style="display:block;margin:6px 0">Plan<br><select id="plan" style="width:100%;padding:8px;box-sizing:border-box">' + planOptions + '</select></label>' +
    '<label style="display:block;margin:6px 0">Start date<br><input id="start" type="date" value="' + todayStr_() + '" style="width:100%;padding:8px;box-sizing:border-box"></label>' +
    '<button onclick="submitMember()" style="background:#0F766E;color:#fff;border:0;padding:11px 20px;border-radius:8px;cursor:pointer;font-size:14px;margin-top:8px">Add member</button>' +
    '<span id="msg" style="margin-left:10px;color:#0F766E"></span>' +
    '<script>' +
    'function submitMember(){' +
    'var d={name:document.getElementById("name").value,email:document.getElementById("email").value,' +
    'phone:document.getElementById("phone").value,plan:document.getElementById("plan").value,start:document.getElementById("start").value};' +
    'if(!d.name||!d.email||!d.plan||!d.start){document.getElementById("msg").textContent="Fill all required fields.";return;}' +
    'document.getElementById("msg").textContent="Adding…";' +
    'google.script.run.withSuccessHandler(function(r){document.getElementById("msg").textContent="✓ Added "+r+" — welcome email sent.";' +
    'document.getElementById("name").value="";document.getElementById("email").value="";' +
    'document.getElementById("phone").value="";document.getElementById("start").value="' + todayStr_() + '";})' +
    '.withFailureHandler(function(e){document.getElementById("msg").textContent="Error: "+e.message;})' +
    '.addMemberFromDialog(d);}' +
    '</script></div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(420).setHeight(560), 'Add member');
}

function addMemberFromDialog(d) {
  const tab = getTab(TAB_NAMES.MEMBERS);
  const id = nextMemberId_();
  const token = generateRandomString_(16);
  const plans = loadPlans_();
  const plan = plans.find(function (p) { return p.plan_id === d.plan; });
  if (!plan) throw new Error('Unknown plan: ' + d.plan);
  const start = d.start ? new Date(d.start + 'T00:00:00') : new Date();
  const end = new Date(start.getTime() + (Number(plan.duration_days) || 30) * 86400000);

  const row = MEMBER_HEADERS.map(function (h) {
    switch (h) {
      case 'member_id': return id;
      case 'name': return d.name;
      case 'email': return d.email;
      case 'phone': return d.phone || '';
      case 'plan_id': return d.plan;
      case 'start_date': return start;
      case 'end_date': return end;
      case 'status': return 'active';
      case 'qr_token': return token;
      case 'last_scan_at': return '';
      case 'total_visits': return 0;
      default: return '';
    }
  });
  tab.appendRow(row);

  const settings = getSettings();
  if (String(settings.send_welcome_with_qr).toLowerCase() === 'true') {
    sendWelcomeEmail_({
      member_id: id, name: d.name, email: d.email, plan_id: d.plan,
      end_date: end, qr_token: token
    }, settings, plan);
  }
  logInfo('addMemberFromDialog', 'Added ' + id + ' for ' + d.email);
  return id;
}

function showScannerLink() {
  const settings = getSettings();
  let baseUrl = String(settings.web_app_url || '').trim().replace(/[?#].*$/, '');

  // No URL set yet → show the paste dialog
  if (!baseUrl || baseUrl.indexOf('/exec') < 0) {
    showPasteUrlDialog();
    return;
  }

  // URL set → show the scanner URL with a "change" option
  const scannerUrl = baseUrl + '?page=scan&key=' + encodeURIComponent(settings.scanner_password);
  const html =
    '<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;padding:22px;line-height:1.55;color:#222">' +
    '<h3 style="margin-top:0;color:#0F766E">📱 Your Scanner URL</h3>' +
    '<p style="font-size:13px;color:#555">Open this on your phone and bookmark it — that\'s your check-in scanner:</p>' +
    '<p style="background:#f6f9f8;padding:14px;border-radius:8px;border:1px solid #e0e0e0;word-break:break-all;font-size:13px;margin:12px 0">' +
      '<a href="' + scannerUrl + '" target="_blank" style="color:#0F766E;font-weight:600;text-decoration:none">' + scannerUrl + '</a>' +
    '</p>' +
    '<p style="font-size:12px;color:#888">The URL contains your scanner password. Rotate it anytime in the Settings tab → <code>scanner_password</code>.</p>' +
    '<p style="font-size:13px;margin-top:18px;border-top:1px solid #eee;padding-top:14px">' +
      '<a href="#" onclick="changeUrl();return false" style="color:#0F766E">↻ Change the saved web app URL</a>' +
    '</p>' +
    '<script>' +
      'function changeUrl(){google.script.run.showPasteUrlDialog();google.script.host.close();}' +
    '</script>' +
    '</div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(580).setHeight(340), 'Scanner URL');
}

/**
 * Opens the dialog where the user pastes their deployed web app URL.
 * Callable from the menu OR from the "change URL" link in the scanner URL dialog.
 */
function showPasteUrlDialog() {
  const settings = getSettings();
  const existing = String(settings.web_app_url || '').trim();
  const html =
    '<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;padding:22px;line-height:1.55;color:#222">' +
    '<h3 style="margin-top:0;color:#0F766E">📱 Set up your scanner URL</h3>' +
    '<p style="font-size:13px;color:#555">One-time step. After you\'ve deployed your web app, paste the URL here and the scanner is ready.</p>' +
    '<ol style="font-size:13px;color:#555;padding-left:20px;margin:14px 0">' +
      '<li>Apps Script editor → <b>Deploy → Manage deployments</b></li>' +
      '<li>Copy the active <b>Web app</b> URL (ends in <code>/exec</code>)</li>' +
      '<li>Paste it below ↓</li>' +
    '</ol>' +
    '<input type="url" id="urlInput" value="' + escapeHtml_(existing) + '" placeholder="https://script.google.com/macros/s/XXXXX/exec" ' +
      'style="width:100%;padding:11px;border:1px solid #ccc;border-radius:6px;font-size:13px;font-family:Menlo,monospace;box-sizing:border-box;margin:8px 0 14px">' +
    '<button onclick="saveUrl()" style="background:#0F766E;color:#fff;border:0;padding:11px 22px;border-radius:6px;cursor:pointer;font-size:14px;font-weight:600;font-family:inherit">Save &amp; open scanner</button>' +
    '<span id="msg" style="margin-left:12px;font-size:13px"></span>' +
    '<p style="font-size:11px;color:#aaa;margin-top:16px">URL is saved to the Settings tab (<code>web_app_url</code>). You can change it anytime.</p>' +
    '<script>' +
      'function saveUrl(){' +
        'var url=document.getElementById("urlInput").value.trim();' +
        'if(!url){msg("Please paste a URL.","#c0392b");return;}' +
        'msg("Saving…","#0F766E");' +
        'google.script.run' +
        '.withSuccessHandler(function(saved){msg("✓ Saved! Opening scanner URL…","#15803d");setTimeout(function(){google.script.run.showScannerLink();google.script.host.close();},700);})' +
        '.withFailureHandler(function(e){msg("✗ "+e.message,"#c0392b");})' +
        '.saveWebAppUrl(url);' +
      '}' +
      'function msg(t,c){var m=document.getElementById("msg");m.textContent=t;m.style.color=c;}' +
      'document.getElementById("urlInput").focus();' +
    '</script>' +
    '</div>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(580).setHeight(440), 'Scanner URL setup');
}

/**
 * Saves the deployed web app URL to the Settings tab.
 * Called from the paste dialog. Validates strictly to catch common mistakes.
 */
function saveWebAppUrl(url) {
  url = String(url || '').trim().replace(/[?#].*$/, '');
  if (!url) throw new Error('Please paste a URL.');
  if (url.indexOf('https://') !== 0) throw new Error('URL must start with https://');
  if (url.indexOf('script.google.com') < 0) throw new Error('That doesn\'t look like an Apps Script web app URL. It should contain "script.google.com".');
  if (url.indexOf('/dev') >= 0) throw new Error('That\'s a /dev (test) URL — only works for you while logged in. Use Deploy → New deployment to get a /exec URL.');
  if (url.indexOf('/exec') < 0) throw new Error('URL must end with /exec. Get it from Deploy → Manage deployments.');
  // Strip /u/N/ — that's the Google account selector, only works for the signed-in user.
  // Public web app URLs must not contain it.
  url = url.replace(/\/macros\/u\/\d+\/s\//, '/macros/s/');
  setSetting('web_app_url', url);
  logInfo('saveWebAppUrl', 'Saved: ' + url);
  return url;
}

function showMemberQrDialog() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Show a member\'s QR', 'Enter member ID, email, or name:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const q = String(r.getResponseText() || '').trim().toLowerCase();
  if (!q) return;

  const tab = getTab(TAB_NAMES.MEMBERS);
  const lastRow = tab.getLastRow();
  if (lastRow < 2) { ui.alert('No members yet.'); return; }
  const data = tab.getRange(2, 1, lastRow - 1, MEMBER_HEADERS.length).getValues();
  const col = {}; MEMBER_HEADERS.forEach(function (h, i) { col[h] = i; });
  const match = data.find(function (r) {
    return [r[col.member_id], r[col.email], r[col.name]].some(function (v) {
      return String(v).toLowerCase().indexOf(q) >= 0;
    });
  });
  if (!match) { ui.alert('No member found matching: ' + q); return; }

  const qrUrl = qrImageUrl_(match[col.qr_token], getSettings());
  const html =
    '<div style="font-family:Helvetica,Arial,sans-serif;padding:18px;text-align:center">' +
    '<h3 style="margin-top:0;color:#0F766E">' + match[col.name] + '</h3>' +
    '<p style="color:#666;font-size:13px">' + match[col.member_id] + ' · ' + match[col.email] + '</p>' +
    '<img src="' + qrUrl + '" style="margin:12px auto;border:1px solid #ddd;border-radius:8px">' +
    '<p style="font-size:12px;color:#888;margin-top:8px">Send this QR to the member, or screenshot it.</p>' +
    '</div>';
  ui.showModalDialog(HtmlService.createHtmlOutput(html).setWidth(380).setHeight(480), 'Member QR');
}

function sendExpiryRemindersNow() {
  const ui = SpreadsheetApp.getUi();
  try {
    const n = dailyExpirySweep();
    ui.alert('Done', (n || 0) + ' reminder(s) sent. Check Logs tab for details.', ui.ButtonSet.OK);
  } catch (err) { ui.alert('Error', err.message, ui.ButtonSet.OK); }
}

function sendDigestNow() {
  const ui = SpreadsheetApp.getUi();
  try {
    buildAndSendDigest_(getSettings());
    ui.alert('Done', 'Digest sent to your contact email.', ui.ButtonSet.OK);
  } catch (err) { ui.alert('Error', err.message, ui.ButtonSet.OK); }
}

function showUsageGuide() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tab = ss.getSheetByName(TAB_NAMES.USAGE);
  if (tab) ss.setActiveSheet(tab); else SpreadsheetApp.getUi().alert('Run setup() to recreate the guide.');
}

function showStatusDialog() { SpreadsheetApp.getUi().alert(currentStatus_()); }

function resetWithConfirm() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.alert('⚠️ Delete everything?',
    'This wipes all Member Hub tabs and removes automations. Run setup() again to reinstall.\n\nContinue?',
    ui.ButtonSet.YES_NO);
  if (r === ui.Button.YES) reset();
}

function currentStatus_() {
  const url = ScriptApp.getService().getUrl();
  return '\n— Member Hub status —\n' +
    'Version:       ' + (getProp(PROP_KEYS.SETUP_VERSION) || 'not installed') + '\n' +
    'Installed at:  ' + (getProp(PROP_KEYS.SETUP_COMPLETED_AT) || 'never') + '\n' +
    'Triggers:      ' + ScriptApp.getProjectTriggers().length + '\n' +
    'Web app:       ' + (url || 'NOT DEPLOYED — Deploy → New deployment → Web app') + '\n';
}

// ============================================================================
// DAILY EXPIRY SWEEP — reminders + auto-expire + (optional) weekly digest
// ============================================================================

function dailyExpirySweep() {
  const fn = 'dailyExpirySweep';
  try {
    const settings = getSettings();
    const tab = getTab(TAB_NAMES.MEMBERS);
    const lastRow = tab.getLastRow();
    if (lastRow < 2) { maybeSendWeeklyDigest_(settings); return 0; }

    const data = tab.getRange(2, 1, lastRow - 1, MEMBER_HEADERS.length).getValues();
    const col = {}; MEMBER_HEADERS.forEach(function (h, i) { col[h] = i; });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const reminderDays = String(settings.expiry_reminder_days || '14,7,1').split(',')
      .map(function (d) { return parseInt(d.trim(), 10); }).filter(function (d) { return !isNaN(d); });
    const autoExpire = String(settings.auto_expire_members).toLowerCase() === 'true';
    const plans = {};
    loadPlans_().forEach(function (p) { plans[p.plan_id] = p; });

    let sent = 0;
    data.forEach(function (r, i) {
      const status = String(r[col.status]).toLowerCase();
      const endDate = r[col.end_date];
      if (!endDate) return;
      const daysLeft = daysBetween_(today, endDate);

      // Auto-expire
      if (autoExpire && status === 'active' && daysLeft < 0) {
        tab.getRange(i + 2, col.status + 1).setValue('expired');
        logInfo(fn, 'Auto-expired ' + r[col.member_id]);
        return;
      }

      if (status !== 'active') return;

      // Send reminder if today matches one of the reminder days
      if (reminderDays.indexOf(daysLeft) >= 0) {
        try {
          sendExpiryReminder_({
            member_id: r[col.member_id], name: r[col.name], email: r[col.email],
            plan_id: r[col.plan_id], end_date: endDate, days_until_expiry: daysLeft
          }, settings, plans[r[col.plan_id]] || {});
          sent++;
        } catch (err) {
          logError(fn, 'Reminder failed for ' + r[col.member_id] + ': ' + err.message, err);
        }
      }
    });

    maybeSendWeeklyDigest_(settings);
    logInfo(fn, 'Sweep complete — ' + sent + ' reminder(s) sent');
    return sent;
  } catch (err) { logError(fn, err.message, err); throw err; }
}

function maybeSendWeeklyDigest_(settings) {
  if (String(settings.weekly_digest_enabled).toLowerCase() !== 'true') return;
  const todayName = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'EEEE');
  if (todayName.toLowerCase() === String(settings.weekly_digest_day || 'Monday').toLowerCase()) {
    buildAndSendDigest_(settings);
  }
}

function buildAndSendDigest_(settings) {
  const membersTab = getTab(TAB_NAMES.MEMBERS);
  const visitsTab = getTab(TAB_NAMES.VISITS);
  const mLast = membersTab.getLastRow();
  const vLast = visitsTab.getLastRow();

  let active = 0, expiring = 0, expired = 0;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const expiringList = [];

  if (mLast >= 2) {
    const data = membersTab.getRange(2, 1, mLast - 1, MEMBER_HEADERS.length).getValues();
    const col = {}; MEMBER_HEADERS.forEach(function (h, i) { col[h] = i; });
    data.forEach(function (r) {
      const status = String(r[col.status]).toLowerCase();
      const endDate = r[col.end_date];
      if (status === 'active') {
        const daysLeft = endDate ? daysBetween_(today, endDate) : 999;
        if (daysLeft < 0) expired++;
        else if (daysLeft <= 14) { expiring++; expiringList.push({name: r[col.name], days: daysLeft}); }
        else active++;
      } else if (status === 'expired') expired++;
    });
  }

  // Visits in last 7 days
  let visitsThisWeek = 0;
  const visitorCounts = {};
  if (vLast >= 2) {
    const v = visitsTab.getRange(2, 1, vLast - 1, VISIT_HEADERS.length).getValues();
    const c = {}; VISIT_HEADERS.forEach(function (h, i) { c[h] = i; });
    const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
    v.forEach(function (r) {
      const t = r[c.timestamp];
      if (t && new Date(t) >= weekAgo) {
        visitsThisWeek++;
        const n = r[c.member_name] || 'Unknown';
        visitorCounts[n] = (visitorCounts[n] || 0) + 1;
      }
    });
  }
  const topVisitors = Object.keys(visitorCounts)
    .sort(function (a, b) { return visitorCounts[b] - visitorCounts[a]; }).slice(0, 5);

  const expiringHtml = expiringList.length
    ? '<ul>' + expiringList.slice(0, 10).map(function (e) {
        return '<li>' + e.name + ' — ' + (e.days <= 0 ? 'today/overdue' : 'in ' + e.days + ' days') + '</li>';
      }).join('') + '</ul>'
    : '<p style="color:#888">None this week 🎉</p>';

  const topHtml = topVisitors.length
    ? '<ol>' + topVisitors.map(function (n) {
        return '<li>' + n + ' — ' + visitorCounts[n] + ' visit(s)</li>';
      }).join('') + '</ol>'
    : '<p style="color:#888">No visits logged this week.</p>';

  const html =
    '<div style="font-family:Helvetica,Arial,sans-serif;color:#222;line-height:1.55">' +
    '<h2 style="color:#0F766E">' + (settings.business_name || 'Member Hub') + ' — weekly digest</h2>' +
    '<p><b>Membership snapshot</b><br>' +
      '✅ Active: <b>' + active + '</b><br>' +
      '⚠️ Expiring soon (≤14 days): <b>' + expiring + '</b><br>' +
      '❌ Expired: <b>' + expired + '</b></p>' +
    '<p><b>Visits this week:</b> ' + visitsThisWeek + '</p>' +
    '<p><b>Top visitors</b></p>' + topHtml +
    '<p><b>Expiring soon — chase for renewal</b></p>' + expiringHtml +
    '<p style="font-size:12px;color:#888;margin-top:24px">Sent automatically by your Member Hub.</p>' +
    '</div>';

  const to = settings.contact_email || Session.getActiveUser().getEmail();
  const tpl = getTemplates()['weekly_digest_intro'] || {};
  const subject = (tpl.subject || 'Your Member Hub digest')
    .replace('{{date}}', Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMM d, yyyy'));
  GmailApp.sendEmail(to, subject, 'See the HTML version.', {
    htmlBody: html, name: settings.business_name || 'Member Hub'
  });
  logInfo('buildAndSendDigest_', 'Digest sent to ' + to);
}

// ============================================================================
// EMAIL SENDING (welcome, expiry, expired)
// ============================================================================

function sendWelcomeToSampleMembers_() {
  const settings = getSettings();
  if (String(settings.send_welcome_with_qr).toLowerCase() !== 'true') return;
  const tab = getTab(TAB_NAMES.MEMBERS);
  const lastRow = tab.getLastRow();
  if (lastRow < 2) return;
  const myEmail = Session.getActiveUser().getEmail();
  if (!myEmail) return;
  const data = tab.getRange(2, 1, lastRow - 1, MEMBER_HEADERS.length).getValues();
  const col = {}; MEMBER_HEADERS.forEach(function (h, i) { col[h] = i; });
  const plans = {}; loadPlans_().forEach(function (p) { plans[p.plan_id] = p; });
  data.forEach(function (r) {
    if (r[col.email] === myEmail) {
      try {
        sendWelcomeEmail_({
          member_id: r[col.member_id], name: r[col.name], email: r[col.email],
          plan_id: r[col.plan_id], end_date: r[col.end_date], qr_token: r[col.qr_token]
        }, settings, plans[r[col.plan_id]] || {});
      } catch (err) { logWarn('sendWelcomeToSampleMembers_', err.message); }
    }
  });
}

function sendWelcomeEmail_(m, settings, plan) {
  const tpl = getTemplates()['welcome_with_qr'];
  if (!tpl) throw new Error('Missing template welcome_with_qr');
  const qrImg = '<img src="' + qrImageUrl_(m.qr_token, settings) + '" alt="Your QR code" style="display:block;margin:14px auto;border:1px solid #ddd;border-radius:8px">';
  const vars = {
    member_name: m.name,
    business_name: settings.business_name || '',
    signature_name: settings.signature_name || '',
    member_id: m.member_id,
    plan_name: (plan && plan.display_name) || m.plan_id || '',
    end_date: formatDate_(m.end_date),
    qr_image: qrImg
  };
  const subject = fillTemplate_(tpl.subject, vars);
  const body = fillTemplate_(tpl.body, vars);
  GmailApp.sendEmail(m.email, subject, stripHtml_(body), {
    htmlBody: wrapHtml_(body),
    name: settings.business_name || '',
    replyTo: settings.contact_email || Session.getActiveUser().getEmail()
  });
  logInfo('sendWelcomeEmail_', 'Welcome sent to ' + m.email);
}

function sendExpiryReminder_(m, settings, plan) {
  const tpl = getTemplates()['expiry_reminder'];
  if (!tpl) return;
  const vars = {
    member_name: m.name,
    business_name: settings.business_name || '',
    signature_name: settings.signature_name || '',
    member_id: m.member_id,
    plan_name: (plan && plan.display_name) || m.plan_id || '',
    end_date: formatDate_(m.end_date),
    days_until_expiry: m.days_until_expiry
  };
  GmailApp.sendEmail(m.email, fillTemplate_(tpl.subject, vars), stripHtml_(fillTemplate_(tpl.body, vars)), {
    htmlBody: wrapHtml_(fillTemplate_(tpl.body, vars)),
    name: settings.business_name || '',
    replyTo: settings.contact_email || Session.getActiveUser().getEmail()
  });
  logInfo('sendExpiryReminder_', 'Reminder sent to ' + m.email + ' (' + m.days_until_expiry + ' days)');
}

// ============================================================================
// onEdit (installable) — new member added → auto-generate QR + welcome
// ============================================================================

function onEditInstallable(e) {
  try {
    if (!e || !e.range) return;
    const sheet = e.range.getSheet();
    if (sheet.getName() !== TAB_NAMES.MEMBERS) return;
    const row = e.range.getRow();
    if (row < 2) return;

    const tokenCol = MEMBER_HEADERS.indexOf('qr_token') + 1;
    const emailCol = MEMBER_HEADERS.indexOf('email') + 1;
    const tokenCell = sheet.getRange(row, tokenCol);
    const emailCell = sheet.getRange(row, emailCol);
    if (tokenCell.getValue() || !emailCell.getValue()) return; // already has token, or no email yet

    // Generate token + status defaults
    tokenCell.setValue(generateRandomString_(16));
    const statusCol = MEMBER_HEADERS.indexOf('status') + 1;
    if (!sheet.getRange(row, statusCol).getValue()) {
      sheet.getRange(row, statusCol).setValue('active');
    }
    const visitsCol = MEMBER_HEADERS.indexOf('total_visits') + 1;
    if (!sheet.getRange(row, visitsCol).getValue()) {
      sheet.getRange(row, visitsCol).setValue(0);
    }

    const settings = getSettings();
    if (String(settings.send_welcome_with_qr).toLowerCase() === 'true') {
      const vals = sheet.getRange(row, 1, 1, MEMBER_HEADERS.length).getValues()[0];
      const col = {}; MEMBER_HEADERS.forEach(function (h, i) { col[h] = i; });
      const plans = {}; loadPlans_().forEach(function (p) { plans[p.plan_id] = p; });
      sendWelcomeEmail_({
        member_id: vals[col.member_id], name: vals[col.name], email: vals[col.email],
        plan_id: vals[col.plan_id], end_date: vals[col.end_date], qr_token: vals[col.qr_token]
      }, settings, plans[vals[col.plan_id]] || {});
    }
  } catch (err) { logError('onEditInstallable', err.message, err); }
}

// ============================================================================
// WEB APP — scanner page + verify endpoint
// ============================================================================

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.visit) return serveVisitResultPage_(p.visit);
    if (p.page === 'scan') return serveScannerPage_(p);
    if (p.action === 'verify') return verifyToken_(p);
    return serveHealthPage_();
  } catch (err) {
    return HtmlService.createHtmlOutput('Error: ' + err.message);
  }
}

/**
 * Renders the visit-result page that opens when a phone's native camera
 * scans a member QR (the QR encodes a URL that hits ?visit=TOKEN).
 * This works because the page is opened in the user's regular browser,
 * NOT inside an Apps Script iframe — so no permission issues.
 */
function serveVisitResultPage_(token) {
  const result = verifyTokenAndLog(token);
  const businessName = (getSettings().business_name) || 'Member Hub';

  let bg, fg, icon, name, meta, hint;
  if (result.status === 'ok') {
    bg = '#0a3c2e'; fg = '#bbf7d0'; icon = '✅';
    name = result.name;
    meta = (result.plan || '') + ' · expires in ' + result.daysLeft + ' day(s)';
    hint = 'Visit logged · #' + result.totalVisits;
  } else if (result.status === 'expiring') {
    bg = '#3c2e0a'; fg = '#fde68a'; icon = '⏰';
    name = result.name;
    meta = (result.plan || '') + ' · expires in ' + result.daysLeft + ' day(s)';
    hint = 'Visit logged · consider renewing';
  } else if (result.status === 'warn') {
    bg = '#3c2e0a'; fg = '#fde68a'; icon = '⚠️';
    name = result.name;
    meta = 'Already checked in today at ' + result.lastScanTime;
    hint = 'No new visit logged';
  } else {
    bg = '#3c0a0a'; fg = '#fecaca'; icon = '❌';
    name = result.name || 'Not recognized';
    meta = result.reason || 'Unknown QR code';
    hint = '';
  }

  const html =
    '<!doctype html><html><head>' +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' +
    '<title>' + escapeHtml_(businessName) + ' — scan result</title>' +
    '<style>' +
    '*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}' +
    'html,body{height:100%}' +
    'body{font-family:-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif;background:' + bg + ';color:' + fg + ';display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}' +
    '.card{text-align:center;width:100%;max-width:420px}' +
    '.biz{font-size:14px;opacity:.6;margin-bottom:28px;letter-spacing:1px;text-transform:uppercase}' +
    '.icon{font-size:96px;line-height:1;margin-bottom:18px}' +
    '.name{font-size:30px;font-weight:700;color:#fff;margin-bottom:10px;line-height:1.2;word-wrap:break-word}' +
    '.meta{font-size:17px;line-height:1.5;margin-bottom:24px}' +
    '.hint{font-size:13px;opacity:.55}' +
    '.back{display:inline-block;margin-top:30px;padding:12px 28px;background:rgba(255,255,255,.12);color:#fff;border-radius:30px;font-size:14px;text-decoration:none;border:1px solid rgba(255,255,255,.2)}' +
    '</style></head><body>' +
    '<div class="card">' +
    '<div class="biz">' + escapeHtml_(businessName) + '</div>' +
    '<div class="icon">' + icon + '</div>' +
    '<div class="name">' + escapeHtml_(name) + '</div>' +
    '<div class="meta">' + escapeHtml_(meta) + '</div>' +
    (hint ? '<div class="hint">' + escapeHtml_(hint) + '</div>' : '') +
    '<a href="javascript:history.back()" class="back">← Scan next</a>' +
    '</div></body></html>';

  return HtmlService.createHtmlOutput(html)
    .addMetaTag('viewport', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no')
    .setTitle(businessName + ' — scan result');
}

function serveHealthPage_() {
  return HtmlService.createHtmlOutput(
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>body{font-family:-apple-system,Helvetica,Arial,sans-serif;text-align:center;padding:40px;color:#222}</style>' +
    '</head><body><h2 style="color:#0F766E">💪 Member Hub</h2>' +
    '<p>Web app is running. Scanner is at:<br><code>this-url?page=scan&key=YOUR_PASSWORD</code></p>' +
    '<p style="color:#888;font-size:13px">Get the full URL from the Sheet menu → "📱 Open scanner"</p>' +
    '</body></html>'
  );
}

function serveScannerPage_(p) {
  const settings = getSettings();
  if (!p.key || p.key !== String(settings.scanner_password)) {
    return HtmlService.createHtmlOutput(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<style>body{font-family:-apple-system,Helvetica,Arial,sans-serif;text-align:center;padding:48px 20px;background:#fef2f2;color:#7f1d1d}</style>' +
      '</head><body><h2>🔒 Invalid scanner password</h2>' +
      '<p>Get the correct URL from the owner.</p></body></html>'
    );
  }

  const businessName = settings.business_name || 'Member Hub';
  const html =
    '<!doctype html><html lang="en"><head>' +
    '<meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' +
    '<title>' + businessName + ' Scanner</title>' +
    '<style>' +
    '*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}' +
    'body{font-family:-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif;background:#0a1612;color:#fff;min-height:100vh;display:flex;flex-direction:column}' +
    'header{background:#0F766E;padding:14px 16px;text-align:center;font-weight:600}' +
    '.viewport{flex:1;display:flex;flex-direction:column;padding:14px;max-width:520px;margin:0 auto;width:100%}' +
    '#startBtn{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;padding:48px 20px;background:#14B8A6;color:#fff;font-size:18px;font-weight:600;border:0;border-radius:14px;cursor:pointer;font-family:inherit;line-height:1.4}' +
    '#startBtn .big{font-size:54px;margin-bottom:12px;line-height:1}' +
    '#startBtn .sub{font-size:13px;font-weight:400;opacity:.85;margin-top:6px}' +
    '#startBtn:active{background:#0F766E}' +
    '#startBtn.hidden{display:none}' +
    '#reader{display:none;background:#000;border-radius:14px;overflow:hidden;border:2px solid #14B8A6;width:100%}' +
    '#reader.active{display:block}' +
    '#reader video{width:100%!important;height:auto!important;display:block}' +
    '#result{margin-top:18px;padding:22px;border-radius:14px;text-align:center;min-height:140px;display:flex;flex-direction:column;justify-content:center;background:#1a2b29;border:1px solid #2a3b39}' +
    '#result.ok{background:#0a3c2e;border-color:#22c55e}' +
    '#result.warn{background:#3c2e0a;border-color:#facc15}' +
    '#result.err{background:#3c0a0a;border-color:#ef4444}' +
    '#result .icon{font-size:54px;margin-bottom:10px;line-height:1}' +
    '#result .name{font-size:22px;font-weight:700;margin-bottom:4px}' +
    '#result .meta{font-size:14px;color:#cbd5d3;line-height:1.5}' +
    '#result .hint{font-size:13px;color:#94a3b8;margin-top:6px}' +
    '#result.ok .meta{color:#bbf7d0}' +
    '#result.warn .meta{color:#fde68a}' +
    '#result.err .meta{color:#fecaca}' +
    'footer{padding:10px 14px;text-align:center;font-size:11px;color:#64748b}' +
    '@media (min-width:600px){#reader.active{max-height:60vh}}' +
    '</style>' +
    '</head><body>' +
    '<header>💪 ' + escapeHtml_(businessName) + ' Scanner</header>' +
    '<div class="viewport">' +
    '<div style="background:#0F766E;color:#fff;padding:16px;border-radius:12px;margin-bottom:14px;font-size:14px;line-height:1.5">' +
      '<b>📱 Easier way: use your phone\'s camera app</b><br>' +
      'Every member QR is a URL — open your normal Camera app, point at the QR, tap the banner that appears. Instant ✅/❌.' +
    '</div>' +
    '<button id="startBtn" onclick="startScanner()" type="button">' +
      '<span class="big">📷</span>' +
      '<span>Try in-page scanner (fallback)</span>' +
      '<span class="sub">May be blocked in some browsers — use phone camera if so</span>' +
    '</button>' +
    '<div id="reader"></div>' +
    '<div id="result"><div class="icon">👋</div><div class="meta">Use your phone camera above ↑ — or tap the button to try the in-page scanner</div></div>' +
    '</div>' +
    '<footer>Scanner v1 · One-scan-per-day policy in effect</footer>' +
    '<script src="https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js"></script>' +
    '<script>' +
    'var lastToken="",lastTime=0,qrInstance=null;' +
    'function showResult(r){var b=document.getElementById("result");b.className="";if(r.status==="ok"){b.className="ok";b.innerHTML=\'<div class="icon">✅</div><div class="name">\'+esc(r.name)+\'</div><div class="meta">\'+esc(r.plan)+\' · expires in \'+r.daysLeft+\' day(s)</div><div class="hint">Visit logged · #\'+r.totalVisits+\'</div>\';}' +
    'else if(r.status==="warn"){b.className="warn";b.innerHTML=\'<div class="icon">⚠️</div><div class="name">\'+esc(r.name)+\'</div><div class="meta">Already checked in today at \'+esc(r.lastScanTime)+\'</div><div class="hint">No new visit logged</div>\';}' +
    'else if(r.status==="expiring"){b.className="warn";b.innerHTML=\'<div class="icon">⏰</div><div class="name">\'+esc(r.name)+\'</div><div class="meta">\'+esc(r.plan)+\' · expires in \'+r.daysLeft+\' day(s)</div><div class="hint">Visit logged — consider renewing</div>\';}' +
    'else{b.className="err";b.innerHTML=\'<div class="icon">❌</div><div class="name">\'+esc(r.name||"Not recognized")+\'</div><div class="meta">\'+esc(r.reason||"Unknown QR")+\'</div>\';}}' +
    'function esc(s){return String(s||"").replace(/[&<>"\']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;","\'":"&#39;"}[c];});}' +
    'function onScanSuccess(decodedText){' +
    'var now=Date.now();if(decodedText===lastToken&&now-lastTime<2000)return;lastToken=decodedText;lastTime=now;' +
    'var token=decodedText;try{var u=new URL(decodedText);var t=u.searchParams.get("token")||u.searchParams.get("t")||u.searchParams.get("visit");if(t)token=t;}catch(e){}' +
    'document.getElementById("result").innerHTML=\'<div class="icon">⏳</div><div class="meta">Verifying…</div>\';' +
    'google.script.run.withSuccessHandler(showResult).withFailureHandler(function(e){showResult({status:"err",reason:e.message});}).verifyTokenAndLog(token);}' +
    'function startScanner(){' +
    'var btn=document.getElementById("startBtn");var rd=document.getElementById("reader");var rs=document.getElementById("result");' +
    'btn.classList.add("hidden");rd.classList.add("active");' +
    'rs.className="";rs.innerHTML=\'<div class="icon">⏳</div><div class="meta">Starting camera…</div>\';' +
    'try{qrInstance=new Html5Qrcode("reader");' +
    'qrInstance.start({facingMode:"environment"},{fps:10,qrbox:{width:260,height:260}},onScanSuccess,function(){})' +
    '.then(function(){rs.innerHTML=\'<div class="icon">📷</div><div class="meta">Point at member\\\'s QR code</div>\';})' +
    '.catch(function(err){' +
    'btn.classList.remove("hidden");rd.classList.remove("active");rs.className="err";' +
    'rs.innerHTML=\'<div class="icon">📵</div><div class="meta">Camera blocked: \'+esc(err&&err.message||err||"unknown")+\'</div><div class="hint">Check browser camera permission in site settings, then tap again.</div>\';});' +
    '}catch(e){btn.classList.remove("hidden");rd.classList.remove("active");rs.className="err";rs.innerHTML=\'<div class="icon">❌</div><div class="meta">Scanner load failed: \'+esc(e.message)+\'</div>\';}}' +
    '</script>' +
    '</body></html>';
  return HtmlService.createHtmlOutput(html)
    .addMetaTag('viewport', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no')
    .setTitle(businessName + ' Scanner');
}

/**
 * Called by the scanner via google.script.run.
 * Returns: { status: ok|warn|expiring|err, name, plan, daysLeft, totalVisits, lastScanTime, reason }
 */
function verifyTokenAndLog(token) {
  const fn = 'verifyTokenAndLog';
  try {
    if (!token) return { status: 'err', reason: 'No token provided' };
    const tab = getTab(TAB_NAMES.MEMBERS);
    const lastRow = tab.getLastRow();
    if (lastRow < 2) return { status: 'err', reason: 'No members in system' };
    const data = tab.getRange(2, 1, lastRow - 1, MEMBER_HEADERS.length).getValues();
    const col = {}; MEMBER_HEADERS.forEach(function (h, i) { col[h] = i; });
    let rowIndex = -1;
    for (let i = 0; i < data.length; i++) {
      if (String(data[i][col.qr_token]) === String(token)) { rowIndex = i; break; }
    }
    if (rowIndex < 0) { logVisit_('', 'Unknown token', 'unrecognized', token); return { status: 'err', reason: 'Unrecognized QR code' }; }

    const r = data[rowIndex];
    const sheetRow = rowIndex + 2;
    const status = String(r[col.status]).toLowerCase();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const endDate = r[col.end_date];
    const daysLeft = endDate ? daysBetween_(today, endDate) : -999;
    const settings = getSettings();
    const plans = {}; loadPlans_().forEach(function (p) { plans[p.plan_id] = p; });
    const planName = (plans[r[col.plan_id]] && plans[r[col.plan_id]].display_name) || r[col.plan_id] || '';

    if (status === 'expired' || status === 'cancelled' || status === 'paused') {
      logVisit_(r[col.member_id], r[col.name], 'denied_' + status, '');
      return { status: 'err', name: r[col.name], reason: 'Membership ' + status };
    }
    if (status === 'active' && daysLeft < 0) {
      tab.getRange(sheetRow, col.status + 1).setValue('expired');
      logVisit_(r[col.member_id], r[col.name], 'denied_expired', '');
      return { status: 'err', name: r[col.name], reason: 'Membership expired on ' + formatDate_(endDate) };
    }

    // One-scan-per-day check
    const onePerDay = String(settings.one_scan_per_day).toLowerCase() === 'true';
    const lastScan = r[col.last_scan_at];
    if (onePerDay && lastScan) {
      const lastDate = new Date(lastScan); lastDate.setHours(0, 0, 0, 0);
      if (lastDate.getTime() === today.getTime()) {
        const lastTime = Utilities.formatDate(new Date(lastScan), Session.getScriptTimeZone(), 'h:mm a');
        return { status: 'warn', name: r[col.name], lastScanTime: lastTime };
      }
    }

    // Log the visit
    const now = new Date();
    tab.getRange(sheetRow, col.last_scan_at + 1).setValue(now);
    tab.getRange(sheetRow, col.total_visits + 1).setValue((Number(r[col.total_visits]) || 0) + 1);
    logVisit_(r[col.member_id], r[col.name], 'success', planName);

    const expiring = daysLeft <= 14;
    return {
      status: expiring ? 'expiring' : 'ok',
      name: r[col.name],
      plan: planName,
      daysLeft: daysLeft,
      totalVisits: (Number(r[col.total_visits]) || 0) + 1
    };
  } catch (err) { logError(fn, err.message, err); return { status: 'err', reason: err.message }; }
}

function verifyToken_(p) {
  // JSON API variant (for external integrations later)
  const result = verifyTokenAndLog(p.token || '');
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function logVisit_(memberId, memberName, result, notes) {
  try {
    const tab = getTab(TAB_NAMES.VISITS);
    const visitId = 'V' + Date.now();
    tab.appendRow([visitId, new Date(), memberId, memberName, '', result, notes || '']);
  } catch (err) { Logger.log('logVisit_ failed: ' + err.message); }
}

// ============================================================================
// UTILITIES
// ============================================================================

function getProp(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function setProp(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }
function deleteProp(k) { PropertiesService.getScriptProperties().deleteProperty(k); }

function getTab(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('No active spreadsheet.');
  const t = ss.getSheetByName(name);
  if (!t) throw new Error('Tab not found: ' + name + '. Run setup().');
  return t;
}

function getSettings() {
  const tab = getTab(TAB_NAMES.SETTINGS);
  const vals = tab.getRange(2, 1, Math.max(tab.getLastRow() - 1, 1), 2).getValues();
  const out = {};
  vals.forEach(function (r) { if (r[0]) out[String(r[0])] = r[1]; });
  return out;
}

function getTemplates() {
  const tab = getTab(TAB_NAMES.TEMPLATES);
  const vals = tab.getRange(2, 1, Math.max(tab.getLastRow() - 1, 1), 3).getValues();
  const out = {};
  vals.forEach(function (r) { if (r[0]) out[String(r[0])] = { subject: r[1], body: r[2] }; });
  return out;
}

function setSetting(key, value) {
  const tab = getTab(TAB_NAMES.SETTINGS);
  const lastRow = Math.max(tab.getLastRow() - 1, 1);
  const data = tab.getRange(2, 1, lastRow, 1).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]) === key) {
      tab.getRange(i + 2, 2).setValue(value);
      return;
    }
  }
  tab.appendRow([key, value, '']);
}

function loadPlans_() {
  const tab = getTab(TAB_NAMES.PLANS);
  const lastRow = tab.getLastRow();
  if (lastRow < 2) return [];
  const vals = tab.getRange(2, 1, lastRow - 1, PLAN_HEADERS.length).getValues();
  return vals.map(function (r) {
    const o = {}; PLAN_HEADERS.forEach(function (h, i) { o[h] = r[i]; }); return o;
  });
}

function nextMemberId_() {
  const tab = getTab(TAB_NAMES.MEMBERS);
  const lastRow = tab.getLastRow();
  if (lastRow < 2) return 'M0001';
  const ids = tab.getRange(2, 1, lastRow - 1, 1).getValues();
  let max = 0;
  ids.forEach(function (r) {
    const n = parseInt(String(r[0]).replace(/\D/g, ''), 10);
    if (!isNaN(n) && n > max) max = n;
  });
  return 'M' + String(max + 1).padStart(4, '0');
}

function generateRandomString_(len) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}

function qrImageUrl_(token, settings) {
  // Encode the QR as a URL so phone-native cameras can open it directly.
  // Falls back to just the token if no web_app_url is set yet.
  // Also strips any /u/N/ account selector that would block anonymous scans.
  let baseUrl = settings ? String(settings.web_app_url || '').trim().replace(/[?#].*$/, '') : '';
  baseUrl = baseUrl.replace(/\/macros\/u\/\d+\/s\//, '/macros/s/');
  const data = (baseUrl && baseUrl.indexOf('/exec') > 0)
    ? (baseUrl + '?visit=' + encodeURIComponent(token))
    : token;
  return 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=' + encodeURIComponent(data);
}

function fillTemplate_(t, vars) {
  return String(t).replace(/\{\{\s*([\w_]+)\s*\}\}/g, function (_, k) {
    return vars[k] != null ? String(vars[k]) : '';
  });
}

function wrapHtml_(body) {
  return '<div style="font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#222">' +
         String(body).replace(/\n/g, '<br>') + '</div>';
}

function stripHtml_(s) { return String(s).replace(/<[^>]+>/g, '').replace(/\n{2,}/g, '\n\n'); }

function formatDate_(d) {
  if (!d) return '';
  return Utilities.formatDate(new Date(d), Session.getScriptTimeZone(), 'MMM d, yyyy');
}

function daysBetween_(from, to) {
  const a = new Date(from); a.setHours(0, 0, 0, 0);
  const b = new Date(to); b.setHours(0, 0, 0, 0);
  return Math.floor((b - a) / 86400000);
}

function daysAgo_(n) { const d = new Date(); d.setDate(d.getDate() - n); return d; }
function daysFromNow_(n) { const d = new Date(); d.setDate(d.getDate() + n); return d; }
function todayStr_() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function colLetter_(index1) { return String.fromCharCode(64 + index1); }

function escapeHtml_(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function log_(level, fn, message, stack) {
  Logger.log('[' + level + '] ' + fn + ': ' + message);
  try {
    getTab(TAB_NAMES.LOGS).appendRow([new Date(), fn, level, String(message), stack || '']);
  } catch (e) { Logger.log('log write failed: ' + e.message); }
}
function logInfo(fn, m) { log_(LOG_LEVELS.INFO, fn, m); }
function logWarn(fn, m) { log_(LOG_LEVELS.WARN, fn, m); }
function logError(fn, m, err) { log_(LOG_LEVELS.ERROR, fn, m, err && err.stack ? err.stack : ''); }
function logBootstrap_(msg) { Logger.log(typeof msg === 'string' ? msg : JSON.stringify(msg, null, 2)); }
