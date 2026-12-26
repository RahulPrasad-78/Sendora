const nodemailer = require("nodemailer");

const getSmtpConfig = () => {
  const smtpHost = process.env.SMTP_HOST;
  const smtpPort = Number(process.env.SMTP_PORT || 465);
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;

  if (!smtpHost || !smtpUser || !smtpPass) {
    throw new Error(
      "Email is not configured. Set MAIL_RELAY_URL and MAIL_RELAY_SECRET, or SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS, in the backend environment.",
    );
  }

  return {
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
  };
};

// One pooled transporter per SMTP config, reused across sends (a new pool per send leaks connections).
let cachedTransporter = null;
let cachedTransporterKey = "";

const createTransporter = () => {
  const { smtpHost, smtpPort, smtpUser, smtpPass } = getSmtpConfig();
  const key = [smtpHost, smtpPort, smtpUser, smtpPass].join("|");
  if (cachedTransporter && cachedTransporterKey === key) return cachedTransporter;
  if (cachedTransporter) cachedTransporter.close();

  cachedTransporterKey = key;
  cachedTransporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
    pool: true,              // Reuse connections for speed
    connectionTimeout: 10000, // 10s to establish connection (fail fast)
    greetingTimeout: 10000,   // 10s for SMTP greeting
    socketTimeout: 15000,     // 15s max for any socket operation
  });
  return cachedTransporter;
};

const sendViaSmtp = (message) =>
  createTransporter().sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, ...message });

const RELAY_TIMEOUT_MS = 60000;
// Vercel Functions reject request bodies over 4.5MB
const MAX_RELAY_BODY_BYTES = 4_400_000;

/**
 * Hands the finished email to the Vercel function in frontend/api/send-mail.js, which does the SMTP
 * part. Needed on hosts that block outbound SMTP ports, such as Render's free plan.
 */
const sendViaRelay = async (message) => {
  if (!process.env.MAIL_RELAY_SECRET) {
    throw new Error("MAIL_RELAY_URL is set but MAIL_RELAY_SECRET is missing. Set the same secret here and in Vercel.");
  }

  const payload = JSON.stringify({
    ...message,
    attachments: message.attachments.map(({ filename, content, contentType }) => ({
      filename,
      contentType,
      contentBase64: content.toString("base64"),
    })),
  });
  if (Buffer.byteLength(payload) > MAX_RELAY_BODY_BYTES) {
    throw Object.assign(new Error("The attached PDF is too large to email. Use a PDF under 3MB."), { status: 413 });
  }

  let response;
  try {
    response = await fetch(process.env.MAIL_RELAY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.MAIL_RELAY_SECRET}`,
      },
      body: payload,
      // A redirect would turn the POST into a GET, so report it instead of following it
      redirect: "manual",
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(
      error.name === "TimeoutError"
        ? "The email service did not answer in time, so the email may or may not have been sent. Check your Sent folder before trying again."
        : `Could not reach the email service: ${error.cause?.message || error.message}`,
    );
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.messageId) {
    throw new Error(result.message || `The email service answered with HTTP ${response.status}. Check MAIL_RELAY_URL.`);
  }
  return result;
};

// Strips a trailing sign-off ("Best regards," + name lines), but only when the sign-off is a
// line of its own near the end, so body text like "Regards the stack..." is never truncated.
const stripTrailingSignOff = (text) => {
  const lines = text.split("\n");
  const signOff = /^\s*(?:(?:best|warm|kind)\s+)?regards,?\s*$|^\s*sincerely,?\s*$/i;
  for (let i = lines.length - 1; i >= 0 && i >= lines.length - 5; i--) {
    if (signOff.test(lines[i])) {
      return lines.slice(0, i).join("\n");
    }
  }
  return text;
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Only http(s) links are allowed in the signature (blocks javascript: and similar)
const safeUrl = (url) => {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
};

// Plain signature, like one typed in Gmail: sign-off, name, then short linked labels.
// The resume link is only added when no PDF is attached, since the attachment already covers it.
const buildSignature = ({ senderName, linkedin, github, resumeLink, hasAttachment }) => {
  const name = senderName || process.env.USER_NAME || "Rahul Prasad";
  const links = [
    { label: "LinkedIn", url: safeUrl(linkedin || process.env.USER_LINKEDIN) },
    { label: "GitHub", url: safeUrl(github || process.env.USER_GITHUB) },
    { label: "Resume", url: hasAttachment ? "" : safeUrl(resumeLink || process.env.USER_RESUME) },
  ].filter((link) => link.url);

  const textSignature = ["Best regards,", name, ...links.map((link) => `${link.label}: ${link.url}`)].join("\n");

  const htmlLinks = links
    .map((link) => `<a href="${escapeHtml(link.url)}" style="color: #1a73e8;">${link.label}</a>`)
    .join(" | ");
  const htmlSignature = `<p style="margin: 18px 0 0 0;">Best regards,<br>${escapeHtml(name)}${htmlLinks ? `<br>${htmlLinks}` : ""}</p>`;

  return { textSignature, htmlSignature };
};

const sendEmail = async ({
  to,
  subject,
  body,
  senderName,
  linkedin,
  resumeLink,
  github,
  attachments = [],
}) => {
  if (!to) {
    throw new Error("Recipient email address is required");
  }

  if (!subject) {
    throw new Error("Email subject is required");
  }

  if (!body) {
    throw new Error("Email body content is required");
  }

  const { textSignature, htmlSignature } = buildSignature({
    senderName,
    linkedin,
    github,
    resumeLink,
    hasAttachment: attachments.length > 0,
  });

  // Prevent duplicate sign-offs if the body already has a regards/sign-off ending
  const sanitizedBody = stripTrailingSignOff(String(body).replace(/\r\n/g, "\n").trim()).trim();

  const paragraphsHtml = sanitizedBody
    .split(/\n{2,}/)
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => `<p style="margin: 0 0 12px 0;">${escapeHtml(paragraph.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("\n");

  const htmlContent = `<div style="font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.5; color: #222222;">
${paragraphsHtml}
${htmlSignature}
</div>`;

  const message = {
    to,
    subject,
    text: `${sanitizedBody}\n\n${textSignature}`,
    html: htmlContent,
    attachments,
  };

  return process.env.MAIL_RELAY_URL ? sendViaRelay(message) : sendViaSmtp(message);
};

module.exports = {
  sendEmail,
};
