const mongoose = require("mongoose");
const EmailLog = require("../models/EmailLog");
const TailoredResume = require("../models/TailoredResume");
const { buildTailoredResume, decodeUploadedPdf } = require("../services/resumeService");
const { findStoredResume } = require("./resumeController");
const { generateEmail } = require("../services/emailDraftService");
const { sendEmail } = require("../services/emailService");

const MAX_ROLE_CHARS = 80;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Template leftovers like "[Company Name]" or "{{role}}" must never reach a recruiter's inbox
const PLACEHOLDER_PATTERN = /\[(?:your|company|hiring|recipient|recruiter|name|role|position|job|insert)[^\]\n]{0,40}\]|\{\{[^}\n]{1,40}\}\}/i;
// "I've attached my resume", "Please find my CV attached", "resume is enclosed"
const MENTIONS_ATTACHMENT_PATTERN = /\b(?:attached|attaching|enclosed)\b[^.\n]{0,40}\b(?:resume|cv)\b|\b(?:resume|cv)\b[^.\n]{0,40}\b(?:attached|enclosed)\b/i;

// Sent-email history kept while MongoDB is unavailable (newest first, capped)
const MAX_MEMORY_LOGS = 50;
let memoryEmailLogs = [];

const getEmailLogs = async (req, res) => {
  try {
    const emailLogs = await EmailLog.find().sort({ sentAt: -1 }).limit(50);
    res.status(200).json(emailLogs);
  } catch (error) {
    res.status(200).json(memoryEmailLogs);
  }
};

const createEmailLog = async (req, res) => {
  try {
    const {
      recruiterName,
      recruiterEmail,
      recipientRole,
      jobRequirement,
      subject,
      body,
      linkedin,
      github,
      resumeLink,
      attachedResumeTitle,
      attachedResumeId,
      status,
      error: errorMessage,
    } = req.body;
    const emailLog = await EmailLog.create({
      recruiterName,
      recruiterEmail,
      recipientRole,
      jobRequirement,
      subject,
      body,
      linkedin,
      github,
      resumeLink,
      attachedResumeTitle,
      attachedResumeId,
      status,
      error: errorMessage,
    });
    res.status(201).json(emailLog);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

const generateAIResponse = async (req, res) => {
  try {
    const { jobRequirement, recruiterName, recipientRole, attachResume } = req.body;

    if (!jobRequirement || !String(jobRequirement).trim()) {
      return res.status(400).json({ message: "jobRequirement is required" });
    }
    if (String(jobRequirement).length > 10000) {
      return res.status(400).json({ message: "jobRequirement is too long (max 10000 characters)." });
    }
    if (recipientRole && String(recipientRole).length > MAX_ROLE_CHARS) {
      return res.status(400).json({ message: `recipientRole is too long (max ${MAX_ROLE_CHARS} characters).` });
    }

    const generatedEmail = await generateEmail({
      jobRequirement: String(jobRequirement),
      recruiterName: recruiterName ? String(recruiterName).slice(0, 100) : "",
      recipientRole: recipientRole ? String(recipientRole) : "",
      attachResume: attachResume !== false,
    });

    return res.status(200).json(generatedEmail);
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to generate email", error: error.message });
  }
};

const createEmailLogRecord = async (payload) => {
  try {
    const emailLog = await EmailLog.create(payload);
    return { emailLog, error: null };
  } catch (error) {
    const emailLog = { _id: `mem_log_${Date.now()}`, ...payload, sentAt: new Date() };
    memoryEmailLogs = [emailLog, ...memoryEmailLogs].slice(0, MAX_MEMORY_LOGS);
    return { emailLog, error };
  }
};

const badRequest = (status, message) => Object.assign(new Error(message), { status });

/**
 * Resolves the PDF to attach for the chosen resume mode:
 *  - "existing": a resume saved in MongoDB (generated or uploaded)
 *  - "upload":   a PDF the user picked from their computer, sent inline
 *  - "new":      a resume tailored to this JD (pre-built in the UI, or built now)
 * Throws with a status when attaching was requested but no PDF could be produced, so an email
 * never goes out silently without the resume.
 */
const resolveResumeAttachment = async ({ resumeMode, selectedResumeId, uploadedResume, newResumeData, jobRequirement }) => {
  if (resumeMode === "existing") {
    if (!selectedResumeId || typeof selectedResumeId !== "string") {
      throw badRequest(400, "No saved resume is selected. Pick one, upload a PDF, or turn off the attachment.");
    }
    const existingResume = await findStoredResume(selectedResumeId);
    if (!existingResume || !existingResume.pdfBase64) {
      throw badRequest(400, "The selected resume has no PDF to attach. Recompile it or choose another resume, or turn off the attachment.");
    }
    const filename = existingResume.pdfFileName || `${existingResume.title || "Resume"}.pdf`;
    return {
      attachment: { filename, content: Buffer.from(existingResume.pdfBase64, "base64"), contentType: "application/pdf" },
      title: existingResume.title || filename,
      // Resumes kept in memory while MongoDB was down have ids like "mem_resume_123"
      id: mongoose.isValidObjectId(existingResume._id) ? existingResume._id : null,
    };
  }

  if (resumeMode === "upload") {
    if (!uploadedResume || !uploadedResume.pdfBase64) {
      throw badRequest(400, "No PDF was uploaded. Choose a PDF file, or turn off the attachment.");
    }
    const { buffer, fileName } = decodeUploadedPdf(uploadedResume.pdfBase64, uploadedResume.pdfFileName);
    return {
      attachment: { filename: fileName, content: buffer, contentType: "application/pdf" },
      title: fileName,
      id: mongoose.isValidObjectId(uploadedResume._id) ? uploadedResume._id : null,
    };
  }

  if (resumeMode === "new") {
    if (newResumeData && newResumeData.pdfBase64) {
      const filename = newResumeData.pdfFileName || "Resume.pdf";
      return {
        attachment: { filename, content: Buffer.from(newResumeData.pdfBase64, "base64"), contentType: "application/pdf" },
        title: newResumeData.title || filename,
        // Guest previews use ids like "preview_123" that are not Mongo ObjectIds
        id: mongoose.isValidObjectId(newResumeData._id) ? newResumeData._id : null,
      };
    }
    if (!jobRequirement) {
      throw badRequest(400, "A job description is needed to build a tailored resume.");
    }

    // Build a tailored resume on the fly and keep a copy in MongoDB
    const generated = await buildTailoredResume({ jobDescription: jobRequirement });
    if (!generated.pdfBuffer) {
      throw badRequest(422, "Could not compile a resume PDF to attach, so the email was not sent. " + (generated.aiErrorMessage || ""));
    }
    let savedId = null;
    try {
      const saved = await TailoredResume.create({
        title: generated.title,
        jobDescription: jobRequirement,
        targetRole: generated.targetRole,
        company: generated.company,
        latexContent: generated.latexContent,
        pdfBase64: generated.pdfBase64,
        pdfFileName: generated.pdfFileName,
        summary: generated.summary,
        keySkills: generated.keySkills,
        selectedProjects: generated.selectedProjects,
      });
      savedId = saved._id;
    } catch (dbErr) {
      console.warn("Could not save auto-generated resume to MongoDB:", dbErr.message);
    }
    return {
      attachment: { filename: generated.pdfFileName, content: generated.pdfBuffer, contentType: "application/pdf" },
      title: generated.title,
      id: savedId,
    };
  }

  throw badRequest(400, `Unknown resume mode "${resumeMode}".`);
};

const sendRecruiterEmail = async (req, res) => {
  const {
    recruiterName,
    recruiterEmail: rawRecruiterEmail,
    recipientRole,
    jobRequirement,
    subject,
    body,
    senderName,
    linkedin,
    resumeLink,
    github,
    attachResume,
    resumeMode,
    selectedResumeId,
    uploadedResume,
    newResumeData,
  } = req.body;
  const recruiterEmail = String(rawRecruiterEmail || "").trim();

  if (!recruiterEmail || !subject || !body) {
    return res.status(400).json({
      message: "recruiterEmail, subject, and body are required",
    });
  }
  if (!EMAIL_PATTERN.test(recruiterEmail)) {
    return res.status(400).json({ message: `"${recruiterEmail}" is not a valid email address.` });
  }
  const placeholder = `${subject}\n${body}`.match(PLACEHOLDER_PATTERN);
  if (placeholder) {
    return res.status(400).json({
      message: `The email still contains the placeholder "${placeholder[0]}". Replace it before sending.`,
    });
  }
  if (!attachResume && MENTIONS_ATTACHMENT_PATTERN.test(body)) {
    return res.status(400).json({
      message: "The email says your resume is attached, but no resume is attached. Tick the resume attachment or edit that sentence.",
    });
  }

  let attachedResumeTitle = "";
  let attachedResumeId = null;
  const logFields = {
    recruiterName,
    recruiterEmail,
    recipientRole,
    jobRequirement,
    subject,
    body,
    linkedin,
    github,
    resumeLink,
  };

  try {
    const attachments = [];
    if (attachResume) {
      const resolved = await resolveResumeAttachment({
        resumeMode,
        selectedResumeId,
        uploadedResume,
        newResumeData,
        jobRequirement,
      });
      attachments.push(resolved.attachment);
      attachedResumeTitle = resolved.title;
      attachedResumeId = resolved.id;
      console.log(`[SEND] Attaching "${resolved.attachment.filename}" (${Math.round(resolved.attachment.content.length / 1024)}KB, mode: ${resumeMode})`);
    }

    console.log(`[SEND] Dispatching email to ${recruiterEmail} (${attachments.length} attachments)...`);
    const sendStart = Date.now();
    const mailResult = await sendEmail({
      to: recruiterEmail,
      subject,
      body,
      senderName,
      linkedin,
      resumeLink,
      github,
      attachments,
    });
    console.log(`[SEND] Email dispatched in ${Date.now() - sendStart}ms`);

    const { emailLog } = await createEmailLogRecord({
      ...logFields,
      attachedResumeTitle,
      attachedResumeId,
      status: "Success",
    });

    return res.status(200).json({
      message: "Email sent successfully" + (attachments.length > 0 ? ` with "${attachments[0].filename}" attached` : ""),
      messageId: mailResult ? mailResult.messageId : null,
      attachedResume: attachedResumeTitle || null,
      emailLog: emailLog || {
        ...logFields,
        attachedResumeTitle,
        status: "Success",
        sentAt: new Date(),
      },
    });
  } catch (error) {
    // Validation problems (no resume picked, bad PDF) are the user's to fix and nothing was sent,
    // so they are not logged as failed dispatches.
    if (error.status && error.status < 500) {
      return res.status(error.status).json({ message: error.message });
    }

    await createEmailLogRecord({
      ...logFields,
      attachedResumeTitle,
      attachedResumeId,
      status: "Failed",
      error: error.message,
    });

    return res.status(500).json({
      message: "Failed to send email: " + error.message,
      error: error.message,
    });
  }
};

module.exports = {
  getEmailLogs,
  createEmailLog,
  generateAIResponse,
  sendRecruiterEmail,
};
