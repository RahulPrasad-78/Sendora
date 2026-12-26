const TailoredResume = require("../models/TailoredResume");
const {
  buildTailoredResume,
  getKnowledgeBaseStatus,
  compileLatexToPdf,
  readBaseCls,
  readAllReadmes,
  decodeUploadedPdf,
} = require("../services/resumeService");

// In-memory fallback if MongoDB is not connected
let memoryResumeStore = [];

// A resume from MongoDB, or from the in-memory store when it was saved while the DB was down
const findStoredResume = async (id) => {
  const inMemory = memoryResumeStore.find((r) => r._id === id);
  if (inMemory) return inMemory;
  try {
    return await TailoredResume.findById(id);
  } catch {
    return null;
  }
};

const MAX_JOB_DESCRIPTION_CHARS = 10000;

const TEXT_DETAIL_LIMITS = {
  title: 120,
  targetRole: 80,
  company: 80,
  summary: 1000,
  jobDescription: MAX_JOB_DESCRIPTION_CHARS,
};
const LIST_DETAIL_LIMITS = {
  keySkills: { items: 30, chars: 60 },
  selectedProjects: { items: 10, chars: 120 },
};

/**
 * Picks the descriptive fields the owner can type in for a resume, trimmed and size-limited.
 * Fields missing from the request are left out, so a partial update never blanks the others.
 * Lists accept an array or a comma-separated string and drop blanks and duplicates.
 */
const readResumeDetails = (body) => {
  const details = {};
  for (const [field, maxChars] of Object.entries(TEXT_DETAIL_LIMITS)) {
    if (body[field] === undefined || body[field] === null) continue;
    details[field] = String(body[field]).trim().slice(0, maxChars);
  }
  for (const [field, limit] of Object.entries(LIST_DETAIL_LIMITS)) {
    if (body[field] === undefined || body[field] === null) continue;
    const values = Array.isArray(body[field]) ? body[field] : String(body[field]).split(",");
    const unique = new Map();
    for (const value of values) {
      const item = String(value ?? "").trim().slice(0, limit.chars);
      if (item && !unique.has(item.toLowerCase())) unique.set(item.toLowerCase(), item);
    }
    details[field] = [...unique.values()].slice(0, limit.items);
  }
  return details;
};

const generateResume = async (req, res) => {
  try {
    const { jobDescription, projectCount } = req.body;

    if (!jobDescription || !jobDescription.trim()) {
      return res
        .status(400)
        .json({ message: "Job description is required to generate a resume." });
    }

    if (jobDescription.length > MAX_JOB_DESCRIPTION_CHARS) {
      return res.status(400).json({
        message: `Job description is too long (max ${MAX_JOB_DESCRIPTION_CHARS} characters).`,
      });
    }

    const tailoredData = await buildTailoredResume({ jobDescription, projectCount });

    const payload = {
      title: tailoredData.title,
      jobDescription,
      targetRole: tailoredData.targetRole,
      company: tailoredData.company,
      latexContent: tailoredData.latexContent,
      pdfBase64: tailoredData.pdfBase64,
      pdfFileName: tailoredData.pdfFileName,
      summary: tailoredData.summary,
      keySkills: tailoredData.keySkills,
      selectedProjects: tailoredData.selectedProjects,
      projectCount: tailoredData.projectCount || 2,
    };

    let savedRecord = null;
    let savedInMemory = false;
    try {
      savedRecord = await TailoredResume.create(payload);
    } catch (dbErr) {
      console.warn("MongoDB write warning, using memory store for resume:", dbErr.message);
      savedInMemory = true;
      savedRecord = {
        _id: "mem_resume_" + Date.now(),
        ...payload,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memoryResumeStore.unshift(savedRecord);
    }

    return res.status(201).json({
      message: tailoredData.aiErrorMessage 
        ? tailoredData.aiErrorMessage 
        : savedInMemory
          ? "Tailored resume generated, but MongoDB is unavailable, so it is kept only until the server restarts."
          : "Tailored resume generated and saved to MongoDB!",
      data: savedRecord,
      isQuotaExceeded: Boolean(tailoredData.isQuotaExceeded),
      aiErrorMessage: tailoredData.aiErrorMessage || null,
    });
  } catch (error) {
    console.error("Error generating tailored resume:", error);
    return res.status(500).json({
      message: "Failed to generate tailored resume: " + error.message,
      error: error.message,
    });
  }
};

const getResumes = async (_req, res) => {
  try {
    let resumes = [];
    try {
      // Exclude heavy pdfBase64 from listing for fast responses. Uploaded PDFs are always listed so
      // the owner's own resume never drops off behind the 50 newest generated ones.
      const [uploads, generated] = await Promise.all([
        TailoredResume.find({ source: "upload" }).select("-pdfBase64").sort({ createdAt: -1 }),
        TailoredResume.find({ source: { $ne: "upload" } }).select("-pdfBase64").sort({ createdAt: -1 }).limit(50),
      ]);
      resumes = [...uploads, ...generated].sort((a, b) => b.createdAt - a.createdAt);
    } catch {
      resumes = memoryResumeStore.map(({ pdfBase64: _pdfBase64, ...rest }) => rest);
    }

    return res.status(200).json(resumes);
  } catch (error) {
    return res.status(500).json({
      message: "Failed to fetch resumes",
      error: error.message,
    });
  }
};

const getResumeById = async (req, res) => {
  try {
    const { id } = req.params;
    let resume = null;

    try {
      resume = await TailoredResume.findById(id);
    } catch {
      resume = memoryResumeStore.find((r) => r._id === id);
    }

    if (!resume) {
      return res.status(404).json({ message: "Resume not found" });
    }

    return res.status(200).json(resume);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

const downloadResumePdf = async (req, res) => {
  try {
    const { id } = req.params;
    let resume = null;

    try {
      resume = await TailoredResume.findById(id);
    } catch {
      resume = memoryResumeStore.find((r) => r._id === id);
    }

    if (!resume || !resume.pdfBase64) {
      return res.status(404).json({
        message: "PDF preview is not available on this server. Direct PDF compilation requires local XeLaTeX/MiKTeX. You can copy the LaTeX code or download the .tex file directly.",
      });
    }

    const buffer = Buffer.from(resume.pdfBase64, "base64");
    const fileName = resume.pdfFileName || "Tailored_Resume.pdf";

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${fileName}"`
    );
    return res.send(buffer);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

const deleteResume = async (req, res) => {
  try {
    const { id } = req.params;

    try {
      await TailoredResume.findByIdAndDelete(id);
    } catch {
      memoryResumeStore = memoryResumeStore.filter((r) => r._id !== id);
    }

    return res.status(200).json({ message: "Resume deleted successfully" });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

const getResumeStatus = async (_req, res) => {
  try {
    const status = await getKnowledgeBaseStatus();
    return res.status(200).json(status);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

/**
 * PUT /api/resumes/:id
 * or POST /api/resumes/recompile
 * Compiles custom edited LaTeX code via XeLaTeX, updates PDF in MongoDB, and returns updated resume.
 */
const updateAndRecompileResume = async (req, res) => {
  try {
    const { id } = req.params;
    const { latexContent, title } = req.body;

    if (!latexContent || !latexContent.trim()) {
      return res.status(400).json({ message: "latexContent is required to recompile resume." });
    }

    // Find existing resume (or create if draft without ID)
    let resume = null;
    if (id && id !== "draft") {
      try {
        resume = await TailoredResume.findById(id);
      } catch {
        resume = memoryResumeStore.find((r) => r._id === id);
      }
    }

    if (resume && resume.source === "upload") {
      return res.status(400).json({ message: "This resume is an uploaded PDF and has no LaTeX source to recompile." });
    }

    // 1. Fetch active .cls definition and project readmes
    const baseCls = await readBaseCls();
    const readmes = await readAllReadmes();

    // 2. Compile updated LaTeX via XeLaTeX (graceful on cloud environments)
    let pdfBase64 = null;
    let compileNotice = null;
    try {
      const compiled = await compileLatexToPdf(latexContent, baseCls);
      if (compiled && compiled.pdfBuffer) {
        pdfBase64 = compiled.pdfBuffer.toString("base64");
      }
    } catch (compileErr) {
      console.warn("XeLaTeX recompile notice:", compileErr.message);
      if (compileErr.code !== "XELATEX_MISSING") {
        // Nothing is saved, so the last version that compiled (and its PDF) stays intact
        return res.status(422).json({ message: compileErr.message, compileError: compileErr.message });
      }
      compileNotice = "XeLaTeX is not installed on this server, so the LaTeX was saved without a PDF. Download the .tex file to compile it locally or in Overleaf.";
    }

    // Dynamically match projects from readmes
    const selectedProjects = [];
    if (readmes && typeof readmes === "object") {
      for (const key of Object.keys(readmes)) {
        const cleanName = key.replace(/\.md$/i, "").replace(/[-_]/g, " ").trim();
        const firstWord = cleanName.split(" ")[0];
        if (firstWord && firstWord.length > 2 && new RegExp(`\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(latexContent)) {
          if (!selectedProjects.includes(cleanName)) selectedProjects.push(cleanName);
        }
      }
    }
    if (selectedProjects.length === 0) {
      if (/ShopNow/i.test(latexContent)) selectedProjects.push("ShopNow E-Commerce");
      if (/Horizon/i.test(latexContent)) selectedProjects.push("Horizon LMS");
      if (/Sendora/i.test(latexContent)) selectedProjects.push("Sendora AI Outreach");
    }

    if (resume) {
      resume.latexContent = latexContent;
      // Never keep an old PDF next to new LaTeX: a stale PDF would silently be what gets emailed.
      resume.pdfBase64 = pdfBase64 || "";
      if (title && title.trim()) resume.title = title.trim();
      if (selectedProjects.length > 0) resume.selectedProjects = selectedProjects;
      try {
        await resume.save();
      } catch {
        const idx = memoryResumeStore.findIndex((r) => r._id === id);
        if (idx !== -1) {
          memoryResumeStore[idx] = {
            ...memoryResumeStore[idx],
            latexContent,
            pdfBase64: pdfBase64 || "",
            title: resume.title,
            selectedProjects,
          };
          resume = memoryResumeStore[idx];
        }
      }
    } else {
      const payload = {
        title: title || "Custom Tailored Resume",
        jobDescription: "Custom tailored LaTeX resume",
        latexContent,
        pdfBase64,
        selectedProjects,
        keySkills: [],
      };
      try {
        resume = await TailoredResume.create(payload);
      } catch {
        resume = { _id: "mem_resume_" + Date.now(), ...payload, createdAt: new Date() };
        memoryResumeStore.unshift(resume);
      }
    }

    const savedToDb = resume && typeof resume.save === "function";
    return res.status(200).json({
      message: compileNotice || (savedToDb ? "Resume recompiled with XeLaTeX and saved to MongoDB." : "Resume recompiled with XeLaTeX (MongoDB is unavailable, so it is kept only until the server restarts)."),
      data: resume,
    });
  } catch (error) {
    console.error("Error recompiling resume:", error);
    return res.status(500).json({
      message: "XeLaTeX compilation failed: " + error.message,
      error: error.message,
    });
  }
};

/**
 * POST /api/resumes/upload
 * Saves a resume PDF uploaded from the user's computer so it can be reused as an attachment, along
 * with any details the owner typed in (see readResumeDetails). The title defaults to the file name.
 */
const uploadResumePdf = async (req, res) => {
  try {
    const { pdfBase64, pdfFileName } = req.body || {};
    let decoded;
    try {
      decoded = decodeUploadedPdf(pdfBase64, pdfFileName);
    } catch (validationErr) {
      return res.status(validationErr.status || 400).json({ message: validationErr.message });
    }

    const details = readResumeDetails(req.body);
    const payload = {
      targetRole: "",
      ...details,
      title: details.title || decoded.fileName.replace(/\.pdf$/i, "").slice(0, TEXT_DETAIL_LIMITS.title),
      projectCount: (details.selectedProjects || []).length,
      latexContent: "",
      source: "upload",
      pdfBase64: decoded.buffer.toString("base64"),
      pdfFileName: decoded.fileName,
    };

    let saved;
    try {
      saved = await TailoredResume.create(payload);
    } catch (dbErr) {
      console.warn("MongoDB write warning, uploaded resume kept for this session only:", dbErr.message);
      return res.status(503).json({
        message: "Could not save the PDF to MongoDB (database unavailable). It will still be attached to this email, but won't be saved for later.",
      });
    }

    const { pdfBase64: _omit, ...data } = saved.toObject();
    return res.status(201).json({ message: `Uploaded "${saved.title}" and saved it to MongoDB.`, data });
  } catch (error) {
    return res.status(500).json({ message: "Failed to upload resume: " + error.message });
  }
};

/**
 * PATCH /api/resumes/:id/details
 * Updates the descriptive fields of a saved resume (uploaded or generated). The PDF and LaTeX are untouched.
 */
const updateResumeDetails = async (req, res) => {
  try {
    const details = readResumeDetails(req.body || {});
    if (Object.keys(details).length === 0) {
      return res.status(400).json({ message: "No resume details were provided." });
    }
    if (details.title === "") {
      return res.status(400).json({ message: "The resume needs a title." });
    }

    const resume = await findStoredResume(req.params.id);
    if (!resume) {
      return res.status(404).json({ message: "Resume not found" });
    }

    let saved = resume;
    if (typeof resume.save === "function") {
      resume.set(details);
      await resume.save();
      saved = resume.toObject();
    } else {
      Object.assign(resume, details);
    }

    const { pdfBase64: _omit, ...data } = saved;
    return res.status(200).json({ message: `Saved the details of "${data.title}".`, data });
  } catch (error) {
    const status = error.name === "ValidationError" ? 400 : 500;
    return res.status(status).json({ message: "Failed to save resume details: " + error.message });
  }
};

module.exports = {
  findStoredResume,
  updateResumeDetails,
  uploadResumePdf,
  generateResume,
  getResumes,
  getResumeById,
  downloadResumePdf,
  deleteResume,
  getResumeStatus,
  updateAndRecompileResume,
};
