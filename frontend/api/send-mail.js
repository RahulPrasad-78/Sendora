import crypto from "node:crypto";
import nodemailer from "nodemailer";

// Vercel Function: POST /api/send-mail
// Sends one email over SMTP on behalf of the Sendora backend, whose host may block SMTP ports.
// Only the backend may call it: every request must carry MAIL_RELAY_SECRET.
// Vercel environment variables: MAIL_RELAY_SECRET, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM (optional).

const sha256 = (value) => crypto.createHash("sha256").update(value).digest();

const isAuthorized = (req, secret) => {
  const submitted = String(req.headers.authorization || "").replace(/^Bearer /, "");
  return crypto.timingSafeEqual(sha256(submitted), sha256(secret));
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ message: "Use POST." });
  }

  const { MAIL_RELAY_SECRET, SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (!MAIL_RELAY_SECRET) {
    return res.status(503).json({ message: "MAIL_RELAY_SECRET is not set in Vercel." });
  }
  if (!isAuthorized(req, MAIL_RELAY_SECRET)) {
    return res.status(401).json({ message: "The email service rejected the secret. MAIL_RELAY_SECRET must match in Vercel and the backend." });
  }
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    return res.status(503).json({ message: "Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS in Vercel." });
  }

  const { to, subject, text, html, attachments = [] } = req.body || {};
  if (![to, subject, text, html].every((value) => typeof value === "string" && value) || !Array.isArray(attachments)) {
    return res.status(400).json({ message: "to, subject, text and html are required." });
  }

  const port = Number(process.env.SMTP_PORT || 465);
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });

  try {
    const info = await transporter.sendMail({
      from: SMTP_FROM || SMTP_USER,
      to,
      subject,
      text,
      html,
      // Copied field by field so a request can never make nodemailer read a file path or URL
      attachments: attachments.map(({ filename, contentType, contentBase64 }) => ({
        filename: String(filename || "attachment"),
        contentType: String(contentType || "application/octet-stream"),
        content: Buffer.from(String(contentBase64 || ""), "base64"),
      })),
    });
    return res.status(200).json({ messageId: info.messageId });
  } catch (error) {
    console.error("SMTP send failed:", error.message);
    return res.status(502).json({ message: error.message });
  }
}
