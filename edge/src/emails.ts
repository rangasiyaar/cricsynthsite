// Account emails sent by the API Worker (CricSynthesis Pro, API keys and limits) and the admin console (upgrade
// decisions, subscriptions given by our team, account deletion). The same branded layout as the sign-ups Apps Script's
// emails (welcome, API requests, job applications), so every email looks alike. Each template returns
// { subject, html, text }; sending is send() through Resend (RESEND_API_KEY).
// Names and key names come from users: everything they typed is escaped before it goes into HTML.

export type Email = { subject: string; html: string; text: string };

export const SITE = "https://cricsynthesis.in";
export const FROM = "CricSynthesis <hello@cricsynthesis.in>";
export const REPLY_TO = "hello@cricsynthesis.in";
const ADDRESS = "13, BTM Stage 1, Bengaluru, 560068";
const FLINK = "color:#94bce3;text-decoration:none;";

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
const firstName = (name?: string | null) => String(name || "").trim().split(/\s+/)[0] || "there";
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const dayTime = (d: Date) => `${day(d)}, ${d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST`;
const p = (html: string) => `<p style="margin:0 0 16px 0;color:#3d4146;font-size:16px;line-height:1.65;">${html}</p>`;
const b = (s: string) => `<strong style="color:#1d1f20">${s}</strong>`;
const mailto = (a: string) => `<a href="mailto:${a}" style="${FLINK}">${a}</a>`;

/** A two-column summary box (label, value), e.g. the plan, the first charge and how to cancel. */
function facts(rows: [string, string][]) {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 22px 0;background:#f5f7f9;border:1px solid #e1e6eb;border-radius:8px;">` +
    rows.map(([k, v], i) => `<tr><td style="padding:12px 16px;${i ? "border-top:1px solid #e1e6eb;" : ""}color:#6b7075;font-size:14px;width:42%;">${k}</td>` +
      `<td style="padding:12px 16px;${i ? "border-top:1px solid #e1e6eb;" : ""}color:#1d1f20;font-size:15px;font-weight:600;">${v}</td></tr>`).join("") + "</table>";
}

/** A list of links with a line each (as the Apps Script's links()). */
function links(title: string, rows: [string, string, string][]) {
  return `<p style="margin:8px 0 6px 0;color:#1d1f20;font-size:13px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;">${title}</p>` +
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px 0;">` +
    rows.map(([label, url, line]) => `<tr><td style="padding:10px 0;border-top:1px solid #e4e5e7;">` +
      `<a href="${url}" style="color:#416180;font-size:15px;font-weight:700;text-decoration:none;">${label} &rarr;</a>` +
      `<div style="color:#6b7075;font-size:14px;line-height:1.5;margin-top:2px;">${line}</div></td></tr>`).join("") + "</table>";
}

/** A quoted note from our team (approve / decline), escaped. */
const note = (text?: string | null) => text?.trim()
  ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px 0;"><tr>` +
    `<td style="border-left:3px solid #5980a6;padding:4px 0 4px 14px;color:#3d4146;font-size:15px;line-height:1.6;">` +
    `<span style="display:block;color:#6b7075;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:4px;">Note from our team</span>` +
    `${esc(text.trim()).replace(/\n/g, "<br>")}</td></tr></table>` : "";
const noteText = (text?: string | null) => (text?.trim() ? `\n\nNote from our team: ${text.trim()}` : "");
const rowsText = (rows: [string, string][]) => rows.map(([k, v]) => `${k}: ${v.replace(/<[^>]+>/g, "")}`).join("\n");

type Footer = "account" | "api" | "careers";
type Layout = { title: string; reason: string; preheader: string; cta?: string; ctaUrl?: string; eyebrow: string; heading: string;
                footer?: Footer; extraNotice?: [string, string]; noForecast?: boolean };

const ACCOUNT_LINKS: [string, string][] = [["Matches", `${SITE}/matches/`], ["CricSynthesis Pro", `${SITE}/pro/`], ["Your account", `${SITE}/account/`],
  ["Privacy policy", `${SITE}/privacy/`], ["Terms", `${SITE}/terms/`]];
export const API_LINKS: [string, string][] = [["API reference", `${SITE}/docs/`], ["Playground", `${SITE}/playground/`], ["Your account", `${SITE}/account/`],
  ["Privacy policy", `${SITE}/privacy/`], ["Terms", `${SITE}/terms/`]];
const CAREERS_LINKS: [string, string][] = [["Open roles", `${SITE}/careers/`], ["About CricSynthesis", `${SITE}/about/`],
  ["Privacy policy", `${SITE}/privacy/`], ["Terms", `${SITE}/terms/`]];
const LINKS: Record<Footer, [string, string][]> = { account: ACCOUNT_LINKS, api: API_LINKS, careers: CAREERS_LINKS };

/** The shared design: hidden preview text, colour stripe, centred logo, heading and body, an optional button, sign-off,
 *  dark footer with links, social icons, address and notices. Careers emails get their own sign-off, links and notices
 *  (an applicant has no account, and forecasts are nothing to them). */
function layout(body: string, o: Layout): string {
  const font = "'Barlow', 'Segoe UI', Arial, sans-serif";
  const small = "margin:0 0 10px 0;color:#b6babe;font-size:12px;line-height:1.6;";
  const footer = o.footer || "account";
  const careers = footer === "careers";
  const social = (url: string, icon: string, name: string) => `<td style="padding:0 5px;"><a href="${url}" style="text-decoration:none;">` +
    `<img src="${SITE}/email/${icon}.png" alt="${name}" width="32" height="32" style="display:block;border:0;outline:none;width:32px;height:32px;"></a></td>`;
  const notices: [string, string][] = careers ? [
    ["Need assistance?", `Reply to this email or contact ${mailto("careers@cricsynthesis.in")}.`],
    ["Privacy.", `We handle your information in accordance with our <a href="${SITE}/privacy/" style="${FLINK}">Privacy Policy</a>. Contact ${mailto("privacy@cricsynthesis.in")} for data requests.`],
  ] : [
    ...(o.extraNotice ? [o.extraNotice] : []),
    ["Need assistance?", `Reply to this email or contact ${mailto("hello@cricsynthesis.in")}.`],
    ["Privacy.", `We handle your information in accordance with our <a href="${SITE}/privacy/" style="${FLINK}">Privacy Policy</a>. Manage optional notifications in <a href="${SITE}/account/" style="${FLINK}">your account</a> or contact ${mailto("privacy@cricsynthesis.in")} for data requests.`],
    ...(o.noForecast ? [] : [["Forecasts.", "CricSynthesis forecasts are model-generated estimates. Actual match outcomes may differ from projected results."] as [string, string]]),
  ];
  const button = o.cta && o.ctaUrl
    ? `<tr><td class="cs-px" style="padding:8px 36px 30px 36px;"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>` +
      `<td style="background:#5980a6;border-radius:6px;"><a href="${o.ctaUrl}" style="display:inline-block;padding:12px 22px;color:#ffffff;` +
      `font-size:14px;font-weight:700;letter-spacing:1px;text-transform:uppercase;text-decoration:none;">${o.cta}</a></td></tr></table></td></tr>`
    : `<tr><td style="height:8px;font-size:0;line-height:0;">&nbsp;</td></tr>`;
  const signoff = careers ? "Best regards,<br><strong style=\"color:#1d1f20;\">CricSynthesis Talent Acquisition</strong>"
    : "Regards,<br><strong style=\"color:#1d1f20;\">Team CricSynthesis</strong>";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">` +
    `<meta name="color-scheme" content="light">` +
    `<style>@media only screen and (max-width:620px){.cs-outer{padding:12px 6px !important}.cs-px{padding-left:20px !important;padding-right:20px !important}` +
    `.cs-card{border-radius:8px !important}}` +
    // Outlook marks an email it darkens with data-ogsc: there the light logo replaces the one on its white panel.
    // Elsewhere (Gmail darkens the card but never an image) the white panel keeps the dark lettering readable.
    `[data-ogsc] .cs-logo{display:none !important}[data-ogsc] .cs-logo-dark{display:block !important;max-height:none !important;overflow:visible !important}` +
    `</style><title>${o.title}</title></head>` +
    `<body style="margin:0;padding:0;background:#f2f2f3;font-family:${font};">` +
    // the line inboxes show after the subject; padded so the inbox doesn't run on into the email's first words
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${esc(o.preheader)}${"&#8199;&#847; ".repeat(40)}</div>` +
    `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f2f2f3;"><tr><td class="cs-outer" align="center" style="padding:32px 12px;">` +
    `<table role="presentation" width="680" class="cs-card" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:680px;background:#ffffff;border:1px solid #dcdde0;border-radius:12px;overflow:hidden;">` +
    `<tr><td style="padding:0;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>` +
    `<td width="54%" style="height:6px;background:#5980a6;font-size:0;line-height:0;">&nbsp;</td>` +
    `<td style="height:6px;background:#b5653a;font-size:0;line-height:0;">&nbsp;</td></tr></table></td></tr>` +
    `<tr><td class="cs-px" align="center" style="padding:34px 36px 10px 36px;"><a href="${SITE}" style="text-decoration:none;">` +
    `<img class="cs-logo" src="${SITE}/email/logo-panel.png" alt="CricSynthesis" width="198" height="49" style="display:block;margin:0 auto;border:0;outline:none;width:198px;height:auto;">` +
    `<!--[if !mso]><!--><div class="cs-logo-dark" style="display:none;max-height:0;overflow:hidden;mso-hide:all;">` +
    `<img src="${SITE}/email/logo-light.png" alt="CricSynthesis" width="175" style="display:block;margin:0 auto;border:0;outline:none;width:175px;height:auto;"></div><!--<![endif]-->` +
    `</a></td></tr>` +
    `<tr><td class="cs-px" style="padding:0 36px;"><div style="height:1px;background:#e4e5e7;font-size:0;line-height:0;">&nbsp;</div></td></tr>` +
    `<tr><td class="cs-px" style="padding:28px 36px 0 36px;">` +
    `<p style="margin:0 0 10px 0;color:#416180;font-size:12px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;">${o.eyebrow}</p>` +
    `<h1 style="margin:0 0 18px 0;color:#1d1f20;font-size:24px;line-height:1.3;font-weight:700;">${o.heading}</h1>${body}</td></tr>` +
    button +
    `<tr><td class="cs-px" style="padding:0 36px 28px 36px;color:#3d4146;font-size:15px;line-height:1.6;">${signoff}</td></tr>` +
    `<tr><td class="cs-px" style="background:#1d2d3d;padding:32px 36px 28px 36px;" align="center">` +
    `<a href="${SITE}" style="text-decoration:none;"><img src="${SITE}/email/logo-light.png" alt="CricSynthesis" width="150" style="display:block;margin:0 auto 20px auto;border:0;outline:none;width:150px;height:auto;"></a>` +
    `<p style="margin:0 0 20px 0;color:#5d7a96;font-size:13px;">${LINKS[footer].map(([l, u]) => `<a href="${u}" style="${FLINK}">${l}</a>`).join(" &nbsp;·&nbsp; ")}</p>` +
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 auto 20px auto;"><tr>` +
    social("https://in.linkedin.com/company/cricsynthesis", "linkedin", "LinkedIn") + social("https://x.com/cricsynthesis", "x", "X") +
    social("https://instagram.com/cricsynthesis", "instagram", "Instagram") + `</tr></table>` +
    `<p style="margin:0;color:#b6babe;font-size:12px;line-height:1.6;">${ADDRESS}</p>` +
    `<p style="margin:4px 0 0 0;font-size:12px;line-height:1.6;"><a href="${SITE}" style="${FLINK}">cricsynthesis.in</a></p>` +
    `<div style="height:1px;background:#33475b;margin:24px 0 20px 0;font-size:0;line-height:0;">&nbsp;</div><div style="text-align:left;">` +
    notices.map(([k, v]) => `<p style="${small}"><strong style="color:#e6e7e8;">${k}</strong> ${v}</p>`).join("") + `</div>` +
    `<p style="margin:16px 0 0 0;color:#8f9499;font-size:11px;line-height:1.6;">© ${new Date().getFullYear()} CricSynthesis. You are receiving this because ${o.reason}.</p>` +
    `</td></tr></table></td></tr></table></body></html>`;
}


// ── the copy (Email communication audit, 11 December 2026): each email is built from one list of parts, so its HTML
//    and plain text always say the same thing ──

type Part = string | { rows: [string, string][] } | { note: string | null | undefined } | { links: [string, string, string][] } | { quote: [string, string] };
const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'");
const quote = (label: string, text: string) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px 0;"><tr>` +
  `<td style="border-left:3px solid #5980a6;padding:4px 0 4px 14px;color:#3d4146;font-size:15px;line-height:1.6;white-space:pre-line;">` +
  `<span style="display:block;color:#6b7075;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:4px;">${label}</span>` +
  `${esc(text)}</td></tr></table>`;
function partsHtml(parts: Part[]): string {
  return parts.map((x) => typeof x === "string" ? p(x) : "rows" in x ? facts(x.rows) : "note" in x ? note(x.note)
    : "links" in x ? links("", x.links) : quote(x.quote[0], x.quote[1])).join("");
}
function partsText(parts: Part[]): string {
  return parts.map((x) => typeof x === "string" ? plain(x) : "rows" in x ? rowsText(x.rows.map(([k, v]) => [k, plain(v)]))
    : "note" in x ? (x.note?.trim() ? `Note from our team: ${x.note.trim()}` : "")
    : "links" in x ? x.links.map(([l, u, line]) => `${l}: ${line} ${u}`).join("\n") : `${x.quote[0]}:\n${x.quote[1]}`).filter(Boolean).join("\n\n");
}
const signText = (careers = false) => careers
  ? `\n\nBest regards,\nCricSynthesis Talent Acquisition\n\nNeed assistance? Reply to this email or contact careers@cricsynthesis.in.\n\n© ${new Date().getFullYear()} CricSynthesis · ${ADDRESS} · ${SITE}`
  : `\n\nRegards,\nTeam CricSynthesis\n\nNeed assistance? Reply to this email or contact hello@cricsynthesis.in.\n\n© ${new Date().getFullYear()} CricSynthesis · ${ADDRESS} · ${SITE}`;
function mail(subject: string, parts: Part[], o: Layout): Email {
  const link = o.cta && o.ctaUrl ? `\n\n${o.cta}: ${o.ctaUrl}` : "";
  return { subject, html: layout(partsHtml(parts), o), text: `${o.heading}\n\n${partsText(parts)}${link}${signText(o.footer === "careers")}` };
}
const hi = (name?: string | null) => `Hi ${esc(firstName(name))},`;
const PRO_REASON = "you have a CricSynthesis Pro subscription";
const ACCOUNT = `${SITE}/account/#subscription`;
const KEYS = `${SITE}/account/#api-keys`;
const manage = `Manage subscription: <a href="${ACCOUNT}" style="color:#416180;">your account</a>.`;

// ── CricSynthesis Pro (sent by the API Worker) ────────────────────────────────────────────────────────────────────

export function proStarted(d: { name?: string | null; billing: "monthly" | "yearly"; amount: number; trial: boolean; firstCharge: Date }): Email {
  const plan = d.billing === "monthly" ? "Monthly" : "Yearly";
  if (d.trial) return mail("Your free day of CricSynthesis Pro is now active", [hi(d.name),
    "Your complimentary one-day access to CricSynthesis Pro is active. Explore advanced match forecasts, player projections, venue analysis, fantasy insights and MatchSynth Lab.",
    { rows: [["Plan", plan], ["Free access until", dayTime(d.firstCharge)], ["First payment", `${rupees(d.amount)} on ${dayTime(d.firstCharge)}`], ["Billing frequency", plan]] },
    `Your subscription will automatically enter its paid billing cycle when the free day ends. Cancel from your account before ${dayTime(d.firstCharge)} to avoid the subscription charge. The ₹5 Autopay verification amount will be refunded automatically.`,
    manage],
    { eyebrow: "CricSynthesis Pro", heading: "Your Pro free day has started", title: "CricSynthesis Pro", preheader: "Your complimentary access is active.",
      reason: "you started a CricSynthesis Pro subscription", cta: "Explore the Match Centre", ctaUrl: `${SITE}/matches/` });
  return mail("Welcome to CricSynthesis Pro — your subscription is active", [hi(d.name),
    "Thank you for choosing CricSynthesis Pro. Your subscription is active, unlocking our complete match analysis and MatchSynth Lab.",
    { rows: [["Plan", plan], ["Payment received", rupees(d.amount)], ["Next renewal", day(d.firstCharge)], ["Renewal amount", rupees(d.amount)]] },
    "Your subscription renews automatically. You can manage or cancel it from your account and retain access for the remainder of the paid period. A payment receipt will be sent separately.",
    manage],
    { eyebrow: "CricSynthesis Pro", heading: "Welcome to Pro", title: "CricSynthesis Pro", preheader: "Your Pro membership is active.",
      reason: "you started a CricSynthesis Pro subscription", cta: "Explore the Match Centre", ctaUrl: `${SITE}/matches/` });
}

export function paymentFailed(d: { name?: string | null; billing: "monthly" | "yearly"; amount: number; graceUntil: Date; first?: boolean }): Email {
  if (d.first) return mail("Action required: Complete your CricSynthesis Pro payment", [hi(d.name),
    `Your free day has ended, but we were unable to process your first subscription payment of ${rupees(d.amount)}.`,
    { rows: [["Payment status", "Unsuccessful"], ["Pro access", "Temporarily inactive"]] },
    "We will automatically retry the payment over the next few days. Please check your payment method or the CricSynthesis Autopay mandate in your UPI app. Your free Match Overviews remain available.",
    "If you need assistance, reply to this email."],
    { eyebrow: "Payment", heading: "We couldn’t complete your first payment", title: "CricSynthesis Pro payment", reason: PRO_REASON,
      preheader: "Review your payment method to restore Pro access.", cta: "Review subscription", ctaUrl: ACCOUNT });
  return mail("Action required: Your CricSynthesis Pro renewal is pending", [hi(d.name),
    `We were unable to process your latest CricSynthesis Pro payment of ${rupees(d.amount)}.`,
    { rows: [["Pro access available until", day(d.graceUntil)]] },
    "We will automatically retry the payment. Your benefits remain available until the date above. Please review your payment method, available balance or UPI Autopay mandate.",
    "If payment remains unsuccessful after this period, your Pro access will expire and you will need to subscribe again. Reply if you need assistance."],
    { eyebrow: "Payment", heading: "Your renewal payment was unsuccessful", title: "CricSynthesis Pro payment", reason: PRO_REASON,
      preheader: `Your Pro access remains active until ${day(d.graceUntil)}.`, cta: "Review subscription", ctaUrl: ACCOUNT });
}

/** Autopay paused from the customer's UPI app or bank. */
export function autopayPaused(d: { name?: string | null; until: Date | null }): Email {
  const on = Boolean(d.until && d.until.getTime() > Date.now());
  return mail("Subscription update: Your CricSynthesis Pro Autopay is paused", [hi(d.name),
    "The Autopay mandate associated with your Pro subscription has been paused. We are currently unable to process your next automatic payment.",
    on ? `Your Pro benefits remain available until ${dayTime(d.until!)}. To continue without interruption, open your UPI or banking app, locate the CricSynthesis mandate and select Resume.`
      : "Your Pro access is currently inactive. Resume Autopay; access will be restored once payment is successfully processed.",
    "If you paused payments intentionally, no immediate action is required. You can also cancel from your account."],
    { eyebrow: "CricSynthesis Pro", heading: "Your automatic payments are paused", title: "CricSynthesis Pro autopay", reason: PRO_REASON,
      preheader: "Automatic renewal is paused.", cta: "Manage subscription", ctaUrl: ACCOUNT });
}

/** The account paused its own plan for a month. */
export function proPaused(d: { name?: string | null; until: Date | null; resumeOn: Date }): Email {
  return mail("Your CricSynthesis Pro subscription pause is confirmed", [hi(d.name), "Your request to pause CricSynthesis Pro has been processed.",
    { rows: [["Current access available until", d.until ? day(d.until) : "Today"], ["Scheduled resumption", day(d.resumeOn)], ["Charges during pause", "None"]] },
    `Your subscription is scheduled to resume automatically on ${day(d.resumeOn)} at your existing price. You can resume earlier or cancel from your account. Free Match Overviews remain available.`],
    { eyebrow: "CricSynthesis Pro", heading: "Your subscription is paused", title: "CricSynthesis Pro paused", reason: PRO_REASON,
      preheader: "View your scheduled resumption date.", cta: "Manage subscription", ctaUrl: ACCOUNT });
}

/** Started a checkout and didn't finish it. */
export function checkoutHelp(d: { name?: string | null; billing: "monthly" | "yearly" }): Email {
  return mail("Need help getting started with CricSynthesis Pro?", [hi(d.name),
    "It looks like you recently started a CricSynthesis Pro subscription but did not complete checkout.",
    "If you encountered a payment issue, check whether your UPI Autopay request is awaiting approval, confirm Autopay is enabled, or try an alternative supported payment method.",
    "You can return to checkout whenever you are ready. If you experienced a technical issue, reply and tell us what happened.",
    "If you decided not to subscribe, no action is required."],
    { eyebrow: "CricSynthesis Pro", heading: "Need help completing checkout?", title: "CricSynthesis Pro checkout", reason: "you started a CricSynthesis Pro checkout",
      preheader: "We’re here to help you get started.", cta: "Continue checkout", ctaUrl: `${SITE}/checkout/?plan=${d.billing}` });
}

export function proCancelled(d: { name?: string | null; until: Date; trial: boolean }): Email {
  const parts: Part[] = d.trial
    ? [hi(d.name), `Your subscription has been cancelled during your free day. No subscription payment will be collected. Access remains until ${dayTime(d.until)}.`]
    : [hi(d.name), "Your CricSynthesis Pro subscription has been cancelled.",
       { rows: [["Automatic renewal", "Cancelled"], ["Pro access available until", day(d.until)], ["Future subscription charges", "None"]] },
       "You retain Pro benefits until your current access period ends, after which your account returns to Free. Thank you for choosing Pro. You can subscribe again whenever you wish."];
  return mail("Your CricSynthesis Pro cancellation is confirmed", parts,
    { eyebrow: "CricSynthesis Pro", heading: "Subscription cancellation confirmed", title: "CricSynthesis Pro cancelled", reason: PRO_REASON,
      preheader: "Your subscription will not renew.", cta: "View subscription", ctaUrl: ACCOUNT });
}

export function proEnded(d: { name?: string | null }): Email {
  return mail("Your CricSynthesis Pro access has ended", [hi(d.name),
    "Your CricSynthesis Pro access period has ended and your account has returned to Free. You can continue exploring win probabilities, projected scores and players to watch through free Match Overviews.",
    "Whenever you are ready to return, Pro unlocks comprehensive match analysis and MatchSynth Lab.",
    { rows: [["Monthly", rupees(349)], ["Annual", rupees(3769)]] }],
    { eyebrow: "CricSynthesis Pro", heading: "Your Pro access has ended", title: "CricSynthesis Pro ended", reason: PRO_REASON,
      preheader: "Free match insights remain available.", cta: "Reactivate Pro", ctaUrl: `${SITE}/pro/` });
}

// ── decisions and subscriptions from our team (sent by the admin console) ─────────────────────────────────────────

const API_PLAN = { "api-plus": "API Plus", business: "Business API" } as const;
type ApiTier = keyof typeof API_PLAN;
const LIMIT = { "api-plus": "20,000", business: "50,000" } as const;
const PLAN_REASON = "you requested a plan change from your CricSynthesis account";

export function upgradeApproved(d: { name?: string | null; plan: ApiTier; keys: number; note?: string | null }): Email {
  const plan = API_PLAN[d.plan];
  return mail(`Your CricSynthesis ${plan} upgrade has been approved`, [hi(d.name), `Your request for ${b(plan)} has been approved.`,
    { rows: [["Plan", plan], ["Daily request limit", `${LIMIT[d.plan]} requests a day for your account, shared by your keys`],
      ["Active keys upgraded", d.keys ? String(d.keys) : `None yet: new keys you create get ${plan}`], ["Included", "CricSynthesis Pro on the website and app"]] },
    { note: d.note }, "Updated limits typically take effect within one minute. Review keys, usage and plan details from your account."],
    { eyebrow: "API plan", heading: "Your API upgrade is approved", title: `CricSynthesis ${plan}`, reason: PLAN_REASON, footer: "api", noForecast: true,
      preheader: "Your upgraded API capabilities are being provisioned.", cta: "Open API dashboard", ctaUrl: KEYS });
}

export function upgradeDeclined(d: { name?: string | null; plan: ApiTier; note?: string | null }): Email {
  const plan = API_PLAN[d.plan];
  return mail(`An update on your CricSynthesis ${plan} request`, [hi(d.name),
    `Thank you for your interest in ${b(plan)} and for sharing your integration requirements. Following our review, we are unable to approve your requested upgrade at this time.`,
    { note: d.note },
    "Your existing API access and current plan remain unaffected. If your requirements change or you would like to discuss alternatives, we would be happy to hear from you."],
    { eyebrow: "API plan", heading: "API request update", title: `CricSynthesis ${plan}`, reason: PLAN_REASON, footer: "api", noForecast: true,
      preheader: "An update regarding your requested API plan.", cta: "View your account", ctaUrl: `${SITE}/account/` });
}

const TIER = { pro: "CricSynthesis Pro", "api-plus": "API Plus", business: "Business API" } as const;
type PaidTier = keyof typeof TIER;
const tierGives = (t: PaidTier) => t === "pro" ? "Every tab of the match centre, plus MatchSynth Lab."
  : `${TIER[t]} limits for your API keys, plus CricSynthesis Pro on the website and app.`;

export function subscriptionGiven(d: { name?: string | null; tier: PaidTier; until: Date | null; note?: string | null }): Email {
  const tier = TIER[d.tier], pro = d.tier === "pro";
  return mail(`Complimentary ${tier} access from CricSynthesis`, [hi(d.name),
    `We have activated complimentary ${b(tier)} access on your account. ${tierGives(d.tier)}`,
    { rows: [["Plan", tier], ["Access valid until", d.until ? day(d.until) : "No scheduled expiry; remains active until updated by our team"],
      ["Cost", "Complimentary; no payment details required"]] },
    { note: d.note },
    ...(d.until ? ["When access ends, your account returns to Free. No automatic subscription payment will be collected."] : [])],
    { eyebrow: "From our team", heading: "Your complimentary access is active", title: tier, reason: "our team gave your account a subscription",
      preheader: "Premium access has been activated.", footer: pro ? "account" : "api",
      cta: pro ? "Explore your benefits" : "View account", ctaUrl: pro ? `${SITE}/matches/` : `${SITE}/account/` });
}

export function subscriptionEnding(d: { name?: string | null; tier: PaidTier; until: Date }): Email {
  const tier = TIER[d.tier], pro = d.tier === "pro";
  return mail(`Your complimentary ${tier} access ends on ${day(d.until)}`, [hi(d.name),
    `We hope you have enjoyed exploring ${tier}. Your complimentary access ends on ${b(day(d.until))}. After this date your account returns to Free. You will not be charged automatically.`,
    pro ? `To retain advanced match intelligence and MatchSynth Lab, subscribe from ${rupees(349)} per month.`
      : "To retain your current API capabilities, submit a plan request or contact our team."],
    { eyebrow: "From our team", heading: "Your complimentary access is ending soon", title: tier, reason: "our team gave your account a subscription",
      preheader: `Your complimentary access ends on ${day(d.until)}.`, footer: pro ? "account" : "api",
      cta: pro ? "Continue with Pro" : "Manage API plan", ctaUrl: pro ? `${SITE}/pro/` : `${SITE}/account/` });
}

// ── API keys and usage (sent by the API Worker) ───────────────────────────────────────────────────────────────────

export function keyCreated(d: { name?: string | null; keyName: string; prefix: string; at: Date }): Email {
  return mail("Security alert: New CricSynthesis API key created", [hi(d.name), "A new API key has been created on your account.",
    { rows: [["Key name", esc(d.keyName)], ["Key prefix", `${esc(d.prefix)}…`], ["Created", dayTime(d.at)]] },
    "If you recognise this activity, no action is required. If you did not create this key, revoke it immediately, change your password (if applicable) and contact our team for assistance."],
    { eyebrow: "Security", heading: "New API key created", title: "New API key", reason: "an API key was created on your CricSynthesis account",
      preheader: "Review recent security activity on your account.", footer: "api", noForecast: true, cta: "Review API keys", ctaUrl: KEYS });
}

const PLAN_LABEL = { free: "Free", pro: "API Plus", business: "Business API" } as const;

/** `resets`: when the day's quota resets (the next midnight UTC). */
export function limitReached(d: { name?: string | null; limit: number; plan: "free" | "pro" | "business"; keys?: number; resets?: Date }): Email {
  const lim = d.limit.toLocaleString("en-IN");
  const next = d.resets ?? new Date(Math.floor(Date.now() / 86400000 + 1) * 86400000);
  const more = d.plan === "free" ? `Need more capacity? API Plus offers 20,000 requests a day for your account at ${rupees(4999)}/month with Pro.`
    : d.plan === "pro" ? "Need more capacity? Explore Business API." : "Need more capacity? Contact our team.";
  const cta = d.plan === "business" ? "View usage" : "Explore API plans", url = d.plan === "business" ? `${SITE}/account/` : `${SITE}/pricing/#api`;
  return mail("Usage alert: Your daily CricSynthesis API limit has been reached", [hi(d.name), "Your account has reached its daily API request limit.",
    { rows: [["Plan", PLAN_LABEL[d.plan]], ["Requests used", `${lim} / ${lim}`], ["Quota resets", `${day(next)}, 05:30 AM IST (00:00 UTC)`]] },
    "Additional requests will not be processed until the quota resets. Usage is shared across your API keys and AI-assistant connector.", more],
    { eyebrow: "Usage alert", heading: "Daily API limit reached", title: "API usage alert", reason: "you have usage alerts on in your CricSynthesis account",
      preheader: "Your daily API quota has been exhausted.", footer: "api", noForecast: true, cta, ctaUrl: url,
      extraNotice: ["Usage alerts.", `You get at most one of these a day. Turn them off under Email preferences in <a href="${SITE}/account/" style="${FLINK}">your account</a>.`] });
}

/** `byTeam`: deleted from the admin console, not by the account holder. */
export function accountDeleted(d: { name?: string | null; byTeam?: boolean }): Email {
  return mail("Your CricSynthesis account has been deleted", [hi(d.name),
    "Your CricSynthesis account has been deleted, along with your associated profile, API keys, usage history and requests. You have been signed out.",
    "If you had an active Pro subscription, it has been cancelled and no further subscription payments will be collected. Payment records may be retained as required by applicable financial record-keeping obligations.",
    "Thank you for using CricSynthesis. You are welcome to return with a new account."],
    { eyebrow: "Account", heading: "Account deletion confirmed", title: "Account deleted", noForecast: true,
      reason: d.byTeam ? "your CricSynthesis account was deleted" : "you asked us to delete your CricSynthesis account",
      preheader: "Confirmation of your account deletion." });
}

/** Send through Resend; returns the email id, or throws with Resend's message. */
export async function send(key: string, to: string, mail: Email,
                           opts: { from?: string; replyTo?: string; attachments?: { filename: string; content: string }[] } = {},
                           fetcher: typeof fetch = (i, init) => fetch(i, init)): Promise<string> {
  const r = await fetcher("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: opts.from || FROM, to: [to], reply_to: opts.replyTo || REPLY_TO, subject: mail.subject, html: mail.html, text: mail.text,
                           ...(opts.attachments?.length ? { attachments: opts.attachments } : {}) }),
  });
  const j = await r.json().catch(() => ({})) as { id?: string; message?: string };
  if (!r.ok || !j.id) throw new Error(`Resend ${r.status}: ${j.message || "no id"}`);
  return j.id;
}

/** The contact form's acknowledgement. No button: nothing to do. */
export function contactReceived(d: { name?: string | null; topic: string; message: string; at: Date }): Email {
  const msg = d.message.trim(), cut = msg.length > 600;
  return mail("Thank you for reaching out to CricSynthesis", [hi(d.name),
    "Thank you for getting in touch. Your enquiry has reached our team. We typically respond within one working day.",
    { rows: [["Topic", esc(d.topic)], ["Received", dayTime(d.at)]] },
    { quote: [cut ? "Your message (preview)" : "Your message", cut ? `${msg.slice(0, 600)}…` : msg] },
    "If you would like to provide additional information, reply directly to this email."],
    { eyebrow: "Contact", heading: "We've received your message", title: "Thank you for reaching out", noForecast: true,
      reason: "you sent a message through the contact form on cricsynthesis.in", preheader: "Your message has reached our team." });
}

// ── welcome, API access, upgrade requests, job applications ──

/** Welcome, sent once after a new account confirms it is 18 or over. */
export function welcomeEmail(d: { name?: string | null }): Email {
  return mail("Welcome to CricSynthesis", [hi(d.name),
    "Welcome to CricSynthesis — your home for AI-powered cricket intelligence. Explore match forecasts, projected scores and player insights before the first ball is bowled.",
    { links: [["Match Centre", `${SITE}/matches/`, "Explore upcoming match forecasts."], ["MatchSynth Lab", `${SITE}/lab/`, "Simulate different line-ups, toss outcomes and conditions."],
      ["CricSynthesis Pro", `${SITE}/pro/`, "Unlock comprehensive match analysis."], ["Android app", `${SITE}/app/`, "Take cricket intelligence wherever you go."]] },
    "The Match Overview is free for every match we cover. You can manage optional emails from your account."],
    { eyebrow: "Welcome", heading: "See cricket differently", title: "Welcome to CricSynthesis", reason: "you created a CricSynthesis account",
      preheader: "Discover the intelligence behind every match.", cta: "Explore today’s matches", ctaUrl: `${SITE}/matches/` });
}

const INTEREST: Record<string, string> = { analytics: "Analytics: ratings, projections, match-ups", simulation: "Simulation: match forecasts and what-ifs",
  graphics: "Graphics: share-ready cards", all: "The full catalog" };
export const interestName = (k?: string | null) => INTEREST[String(k || "")] || "Not specified";

/** The API access form's acknowledgement. */
export function apiAccessReceived(d: { name?: string | null; interest?: string | null; organization?: string | null }): Email {
  return mail("We've received your CricSynthesis API access request", [hi(d.name),
    "Thank you for your interest in the CricSynthesis API. We have received your request and will be in touch regarding your requirements and next steps, typically within one working day.",
    { rows: [["API interest", esc(interestName(d.interest))], ...(d.organization ? [["Organisation", esc(d.organization)] as [string, string]] : [])] },
    `You can start building today: create a free API key from your account and access our endpoints with up to 200 requests per day. Explore the <a href="${SITE}/docs/" style="color:#416180;">API reference</a> and <a href="${SITE}/playground/" style="color:#416180;">Playground</a>.`],
    { eyebrow: "API access", heading: "API access request received", title: "API access request", reason: "you asked for API access on cricsynthesis.in",
      preheader: "Start exploring the API while we review your request.", footer: "api", cta: "Create free API key", ctaUrl: KEYS });
}

const PLAN_NAME: Record<string, string> = { "api-pro": "API Plus", "api-business": "Business API" };
export const planName = (k?: string | null) => PLAN_NAME[String(k || "")] || String(k || "");

/** An upgrade request from the account dashboard: the account holder's acknowledgement. */
export function upgradeRequested(d: { name?: string | null; plan: string; volume?: string | null }): Email {
  const plan = esc(planName(d.plan));
  return mail(`Your CricSynthesis ${planName(d.plan)} request has been received`, [hi(d.name),
    `Thank you for requesting an upgrade to ${b(plan)}. Our team will review your request and anticipated usage.`,
    { rows: [["Requested plan", plan], ...(d.volume ? [["Expected daily volume", esc(d.volume)] as [string, string]] : [])] },
    "We typically respond within one working day. Your existing API keys and current plan limits remain unchanged while we review your request.",
    "If you would like to share further integration details, reply to this email."],
    { eyebrow: "Upgrade request", heading: "Upgrade request received", title: "Upgrade request", reason: "you asked for an upgrade in your CricSynthesis account",
      preheader: "Our team is reviewing your API plan request.", footer: "api", cta: "View your account", ctaUrl: `${SITE}/account/` });
}

const CAREERS = { footer: "careers" as const, reason: "you applied for a role at CricSynthesis" };

/** A job application's acknowledgement. */
export function applicationReceived(d: { name?: string | null; jobTitle: string }): Email {
  const role = esc(d.jobTitle);
  return mail(`Application received — ${d.jobTitle} at CricSynthesis`, [hi(d.name),
    `Thank you for applying for ${b(role)} at CricSynthesis. We have received your application and résumé.`,
    "Our hiring team will review your experience and qualifications against the requirements of the role. If shortlisted, we will contact you regarding the next stage.",
    "We appreciate your time and interest. If you need to update any information, reply to this email."],
    { eyebrow: "Careers", heading: "Thank you for your application", title: "Application received", ...CAREERS,
      preheader: "Your application has been received.", cta: "Explore CricSynthesis Careers", ctaUrl: `${SITE}/careers/` });
}

/** Outcomes, sent from the admin console. */
export function applicationShortlisted(d: { name?: string | null; jobTitle: string; note?: string | null }): Email {
  return mail(`You've been shortlisted — ${d.jobTitle} at CricSynthesis`, [hi(d.name),
    `We are pleased to inform you that your application for ${b(esc(d.jobTitle))} at CricSynthesis has been shortlisted.`, { note: d.note },
    "Our team will be in touch with further details regarding the next stage. In the meantime, feel free to explore CricSynthesis and our approach to cricket intelligence.",
    "We look forward to getting to know you better."],
    { eyebrow: "Careers", heading: "Let's take the next step", title: "Application update", ...CAREERS,
      preheader: "Your application has progressed.", cta: "Get to know CricSynthesis", ctaUrl: `${SITE}/about/` });
}
export function applicationDeclined(d: { name?: string | null; jobTitle: string; note?: string | null }): Email {
  return mail(`Application update — ${d.jobTitle} at CricSynthesis`, [hi(d.name),
    `Thank you for applying for ${b(esc(d.jobTitle))} and for taking the time to share your experience.`,
    "After reviewing your application, we have decided not to progress it to the next stage at this time.", { note: d.note },
    "We appreciate your interest and encourage you to explore future roles that align with your skills and experience. We wish you every success."],
    { eyebrow: "Careers", heading: "Thank you for your interest", title: "Application update", ...CAREERS,
      preheader: "An update regarding your application.", cta: "Explore future opportunities", ctaUrl: `${SITE}/careers/` });
}

/** A plain notice to our own inbox (new API access request, upgrade request, application). */
export function teamNotice(d: { subject: string; heading: string; rows: [string, string][]; intro?: string; body?: string; after?: string;
                                preheader?: string; link?: [string, string] }): Email {
  const rows = d.rows.filter(([, v]) => v);
  return {
    subject: d.subject,
    html: (d.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${esc(d.preheader)}${"&#8199;&#847; ".repeat(40)}</div>` : "") +
      `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1d1f20;max-width:620px">` +
      `<p style="margin:0 0 12px;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#416180;font-weight:700">CricSynthesis · team notice</p>` +
      `<h2 style="margin:0 0 14px;font-size:20px">${esc(d.heading)}</h2>` +
      (d.intro ? `<p style="margin:0 0 12px">${esc(d.intro)}</p>` : "") +
      `<table cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%">${rows.map(([k, v]) =>
        `<tr><td style="border-top:1px solid #e4e5e7;color:#6b7075;width:34%;vertical-align:top">${esc(k)}</td><td style="border-top:1px solid #e4e5e7;vertical-align:top">${esc(v).replace(/\n/g, "<br>")}</td></tr>`).join("")}</table>` +
      (d.body ? `<p style="margin:14px 0 0;white-space:pre-line">${esc(d.body)}</p>` : "") +
      (d.after ? `<p style="margin:14px 0 0">${esc(d.after)}</p>` : "") +
      (d.link ? `<p style="margin:16px 0 0"><a href="${d.link[1]}" style="color:#416180;font-weight:700">${esc(d.link[0])} &rarr;</a></p>` : "") + `</div>`,
    text: `${d.heading}\n\n${d.intro ? `${d.intro}\n\n` : ""}${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}${d.body ? `\n\n${d.body}` : ""}${d.after ? `\n\n${d.after}` : ""}${d.link ? `\n\n${d.link[0]}: ${d.link[1]}` : ""}`,
  };
}
