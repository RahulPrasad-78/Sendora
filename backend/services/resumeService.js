const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const os = require("os");

const KNOWLEDGE_BASE_DIR = path.join(__dirname, "..", "knowledge-base");
const READMES_DIR = path.join(KNOWLEDGE_BASE_DIR, "readmes");
const TEMP_DIR = (process.env.VERCEL || process.env.NODE_ENV === "production") ? os.tmpdir() : path.join(__dirname, "..", "temp");

// Ensure required directories exist
[KNOWLEDGE_BASE_DIR, TEMP_DIR].forEach((dir) => {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (_e) {
    // Ignore read-only errors on serverless environments
  }
});

// Windows MiKTeX PATH autodetect
const possibleMiktexPaths = [
  ...(process.env.LOCALAPPDATA
    ? [path.join(process.env.LOCALAPPDATA, "Programs", "MiKTeX", "miktex", "bin", "x64")]
    : []),
  "C:\\Program Files\\MiKTeX\\miktex\\bin\\x64",
];
for (const p of possibleMiktexPaths) {
  if (fs.existsSync(p) && !(process.env.PATH || "").includes(p)) {
    process.env.PATH = `${p};${process.env.PATH || ""}`;
  }
}

const mongoose = require("mongoose");
const { generateWithFallback } = require("./aiService");
const ProjectReadme = require("../models/ProjectReadme");
const MasterResume = require("../models/MasterResume");
const { DEFAULT_MASTER_LATEX, DEFAULT_CLS_CONTENT, DEFAULT_PROJECT_SEEDS } = require("./defaultTemplates");

/**
 * Reads the base master resume LaTeX: checks MongoDB MasterResume first, falls back to disk resume.tex or default template.
 */
async function readBaseResume() {
  try {
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      const dbResume = await MasterResume.findOne({ isDefault: true });
      if (dbResume && dbResume.latexContent && dbResume.latexContent.trim()) {
        return dbResume.latexContent;
      }
    }
  } catch (err) {
    console.warn("MongoDB read warning in readBaseResume, falling back:", err.message);
  }

  const resumePath = path.join(KNOWLEDGE_BASE_DIR, "resume.tex");
  if (fs.existsSync(resumePath)) {
    return fs.readFileSync(resumePath, "utf-8");
  }

  return DEFAULT_MASTER_LATEX;
}

/**
 * Reads the base master resume class (.cls): checks MongoDB MasterResume first, falls back to disk kyvernitis-resume.cls or default template.
 */
async function readBaseCls() {
  try {
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      const dbResume = await MasterResume.findOne({ isDefault: true });
      if (dbResume && dbResume.clsContent && dbResume.clsContent.trim()) {
        return dbResume.clsContent;
      }
    }
  } catch (err) {
    console.warn("MongoDB read warning in readBaseCls, falling back:", err.message);
  }

  const clsPath = path.join(KNOWLEDGE_BASE_DIR, "kyvernitis-resume.cls");
  if (fs.existsSync(clsPath)) {
    return fs.readFileSync(clsPath, "utf-8");
  }

  return DEFAULT_CLS_CONTENT;
}

/**
 * Reads all project README markdown files: checks MongoDB ProjectReadme first, falls back to disk readmes or default seeds.
 */
async function readAllReadmes() {
  try {
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      const dbProjects = await ProjectReadme.find({ isFeatured: { $ne: false } });
      if (dbProjects && dbProjects.length > 0) {
        const contents = {};
        for (const p of dbProjects) {
          const key = `${p.title}.md`;
          contents[key] = p.content;
        }
        return contents;
      }
    }
  } catch (err) {
    console.warn("MongoDB read warning in readAllReadmes, falling back:", err.message);
  }

  if (fs.existsSync(READMES_DIR)) {
    const files = fs
      .readdirSync(READMES_DIR)
      .filter((f) => f.toLowerCase().endsWith(".md"));

    if (files.length > 0) {
      const contents = {};
      for (const file of files) {
        contents[file] = fs.readFileSync(path.join(READMES_DIR, file), "utf-8");
      }
      return contents;
    }
  }

  // Fallback to default project seeds
  const defaultContents = {};
  for (const p of DEFAULT_PROJECT_SEEDS) {
    defaultContents[`${p.title}.md`] = p.content;
  }
  return defaultContents;
}

// Cached for a minute so public status polling never spawns a process per request.
let xelatexCheck = { at: 0, value: null };
async function isXelatexInstalled() {
  if (xelatexCheck.value !== null && Date.now() - xelatexCheck.at < 60000) {
    return xelatexCheck.value;
  }
  let value = false;
  try {
    await execFileAsync("xelatex", ["--version"], { timeout: 30000 });
    value = true;
  } catch {
    value = false;
  }
  xelatexCheck = { at: Date.now(), value };
  return value;
}

/**
 * Returns knowledge base stats and tool status (MongoDB + local disk).
 */
async function getKnowledgeBaseStatus() {
  let dbProjectCount = 0;
  let dbResumeLoaded = false;
  let dbClsLoaded = false;

  try {
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      dbProjectCount = await ProjectReadme.countDocuments();
      const defaultResume = await MasterResume.findOne({ isDefault: true });
      dbResumeLoaded = Boolean(defaultResume);
      dbClsLoaded = Boolean(defaultResume && defaultResume.clsContent && defaultResume.clsContent.trim());
    }
  } catch (err) {
    // MongoDB offline
  }

  const resumeExists = fs.existsSync(path.join(KNOWLEDGE_BASE_DIR, "resume.tex"));
  const clsExists = fs.existsSync(
    path.join(KNOWLEDGE_BASE_DIR, "kyvernitis-resume.cls")
  );

  let readmeFiles = [];
  if (fs.existsSync(READMES_DIR)) {
    readmeFiles = fs
      .readdirSync(READMES_DIR)
      .filter((f) => f.toLowerCase().endsWith(".md"));
  }

  const xelatexInstalled = await isXelatexInstalled();

  return {
    resumeLoaded: dbResumeLoaded || resumeExists || Boolean(DEFAULT_MASTER_LATEX),
    dbResumeLoaded,
    clsLoaded: dbClsLoaded || clsExists || Boolean(DEFAULT_CLS_CONTENT),
    dbClsLoaded,
    clsSource: dbClsLoaded ? "mongodb" : (clsExists ? "disk" : "default_seed"),
    readmeCount: dbProjectCount > 0 ? dbProjectCount : (readmeFiles.length || DEFAULT_PROJECT_SEEDS.length),
    dbProjectCount,
    readmeFiles,
    xelatexInstalled,
    apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
  };
}

/**
 * System instruction prompt for Gemini LaTeX ATS Resume Writer.
 */
function buildSystemInstruction(projectCount = 2) {
  const countNum = Math.max(1, Math.min(5, parseInt(projectCount, 10) || 2));
  const countText = `${countNum} project${countNum > 1 ? "s" : ""}`;
  return `You are an expert ATS (Applicant Tracking System) resume writer and LaTeX specialist.
Your task is to tailor a base LaTeX resume to a specific job description by selecting the most relevant projects and optimizing content for ATS compatibility.

STRICT RULES:
1. FORMAT PRESERVATION: The LaTeX structure, formatting commands, document class (kyvernitis-resume), packages, and overall layout must remain EXACTLY the same as the base resume. Do NOT remove or modify LaTeX environments, font choices, or structure. Only adapt the text content.
2. PROJECT SELECTION: Analyze the job description. Select EXACTLY ${countText} from the provided README files and base resume that best demonstrate the target technologies. Do NOT include more or fewer than ${countNum} project${countNum > 1 ? "s" : ""}. Highlight real metrics, architectures, and endpoints.
3. SKILLS REORDERING: Prioritize skills in the \\sectiontable{Technical skills} that match the target JD.
4. BULLET POINT OPTIMIZATION: Tailor bullet points to emphasize relevant achievements, APIs, frameworks, and tools. Keep tone professional and action-oriented.
5. SINGLE PAGE REQUIREMENT: Keep the resume strictly to a single page.
6. OUTPUT FORMAT: Output ONLY raw compilable LaTeX. Do NOT wrap in markdown code blocks (\`\`\`latex or \`\`\`). The output must start with \\documentclass and end with \\end{document}.`;
}

/**
 * Calls Gemini to generate tailored LaTeX code.
 */
async function generateTailoredLatex(jobDescription, readmeContents, baseResumeLatex, projectCount = 2) {
  if (!process.env.GEMINI_API_KEY) {
    console.warn("No GEMINI_API_KEY set, using base resume as fallback");
    return {
      latex: baseResumeLatex,
      isQuotaExceeded: false,
      aiErrorMessage: "No GEMINI_API_KEY set. Used base master resume template.",
    };
  }

  const countNum = Math.max(1, Math.min(5, parseInt(projectCount, 10) || 2));
  const countText = `${countNum} project${countNum > 1 ? "s" : ""}`;

  let readmeSection = "";
  for (const [filename, content] of Object.entries(readmeContents)) {
    readmeSection += `\n--- ${filename} ---\n${content}\n`;
  }

  const prompt = `## TARGET JOB DESCRIPTION:
${jobDescription}

## USER PROJECT COUNT REQUIREMENT:
The user explicitly requested to include EXACTLY ${countText} in this resume. Select the top ${countNum} most relevant projects from the README files below that best match the target JD. Do NOT include more or fewer than ${countNum} project(s).

## PROJECT README FILES:
${readmeSection}

## BASE RESUME (LaTeX) — Preserve this exact styling, font, and document structure:
${baseResumeLatex}

Now tailor this resume specifically for the job description above with EXACTLY ${countText}. Output ONLY raw compilable LaTeX starting with \\documentclass and ending with \\end{document}.`;

  try {
    const result = await generateWithFallback(
      {
        systemInstruction: buildSystemInstruction(countNum),
        generationConfig: {
          temperature: 0.3,
          topP: 0.8,
          topK: 40,
          // A full LaTeX resume plus the thinking budget of thinking models
          maxOutputTokens: 16384,
        },
      },
      { contents: [{ role: "user", parts: [{ text: prompt }] }] },
      { timeoutMs: 120000 },
    );

    let text = result.response.text();
    text = text.replace(/^```(?:latex|tex)?\s*\n?/i, "");
    text = text.replace(/\n?```\s*$/i, "");
    text = text.trim();

    if (!text.includes("\\documentclass") || !text.includes("\\end{document}")) {
      console.warn("AI output missing \\documentclass or \\end{document}. Falling back to base resume.");
      return {
        latex: baseResumeLatex,
        isQuotaExceeded: false,
        aiErrorMessage: "AI response was incomplete. Used base master resume fallback.",
      };
    }

    return {
      latex: text,
      isQuotaExceeded: false,
      aiErrorMessage: null,
    };
  } catch (err) {
    console.error("Error generating resume with Gemini:", err.message);
    const isQuota = /429|quota|RESOURCE_EXHAUSTED/i.test(err.message);
    const isBusy = /503/i.test(err.message);
    return {
      latex: baseResumeLatex,
      isQuotaExceeded: isQuota,
      aiErrorMessage: isQuota
        ? "Google Gemini API daily quota or rate limit exceeded (429). Used base master resume template fallback."
        : (isBusy ? "Google Gemini API temporarily busy (503). Used base master resume template fallback." : `Gemini notice: ${err.message}`),
    };
  }
}

// LaTeX primitives that read/write arbitrary files or alter catcodes. The LaTeX is
// AI-generated from untrusted job descriptions, so it must never reach the compiler with these.
const FORBIDDEN_LATEX = /\\(?:input|include|openin|openout|read|readline|write|immediate|catcode|csname|usepackage\s*\{[^}]*shellesc[^}]*\}|verbatiminput|lstinputlisting|InputIfFileExists)\b/;

// Generous by default: free hosts such as Render give a fraction of a CPU, where a compile that
// takes seconds on a laptop can take minutes.
const LATEX_TIMEOUT_MS = Number(process.env.LATEX_TIMEOUT_MS) || 180000;

const MAX_CONCURRENT_COMPILES = 2;
let activeCompiles = 0;
const compileQueue = [];

function acquireCompileSlot() {
  if (activeCompiles < MAX_CONCURRENT_COMPILES) {
    activeCompiles += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => compileQueue.push(resolve));
}

function releaseCompileSlot() {
  const next = compileQueue.shift();
  if (next) next();
  else activeCompiles -= 1;
}

/**
 * Compiles a LaTeX string to a PDF buffer using XeLaTeX.
 * Dynamically provides the .cls definition from MongoDB, override, disk, or default template.
 */
// Error codes: XELATEX_MISSING (no compiler on this server), LATEX_FORBIDDEN, LATEX_COMPILE_FAILED
const compileError = (message, code) => Object.assign(new Error(message), { code });

async function compileLatexToPdf(latexContent, clsContentOverride) {
  if (FORBIDDEN_LATEX.test(latexContent)) {
    throw compileError("LaTeX contains disallowed commands (file access or low-level primitives).", "LATEX_FORBIDDEN");
  }
  if (!(await isXelatexInstalled())) {
    throw compileError("xelatex is not installed on this server.", "XELATEX_MISSING");
  }
  await acquireCompileSlot();
  try {
    return await runXelatex(latexContent, clsContentOverride);
  } finally {
    releaseCompileSlot();
  }
}

async function runXelatex(latexContent, clsContentOverride) {
  const jobId = crypto.randomUUID();
  // Each job compiles in its own directory so concurrent jobs and user-chosen
  // class names can never collide or leak into each other.
  const jobDir = fs.mkdtempSync(path.join(TEMP_DIR, "job-"));
  const texPath = path.join(jobDir, `${jobId}.tex`);

  // Detect documentclass name (e.g. \documentclass[]{kyvernitis-resume} -> kyvernitis-resume.cls)
  const docClassMatch = latexContent.match(/\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/);
  const requestedClass = docClassMatch && docClassMatch[1] ? docClassMatch[1].trim() : "";
  // Only allow plain class names: blocks path traversal like \documentclass{../../x}
  const clsFileName = /^[A-Za-z0-9_-]+$/.test(requestedClass) ? `${requestedClass}.cls` : "kyvernitis-resume.cls";
  const clsDst = path.join(jobDir, clsFileName);

  // Write cls definition directly into compilation directory
  let clsText = clsContentOverride;
  if (!clsText) {
    const clsSrc = path.join(KNOWLEDGE_BASE_DIR, clsFileName);
    if (fs.existsSync(clsSrc)) {
      clsText = fs.readFileSync(clsSrc, "utf-8");
    } else {
      clsText = DEFAULT_CLS_CONTENT;
    }
  }
  fs.writeFileSync(clsDst, clsText, "utf-8");

  fs.writeFileSync(texPath, latexContent, "utf-8");

  try {
    // openin_any/openout_any=p (set in env below) restrict TeX file access to the working dir.
    const args = ["-interaction=nonstopmode", "-no-shell-escape", `-output-directory=${jobDir}`, texPath];
    // --enable-installer is MiKTeX-only (Windows). On TeX Live (Linux/Docker), it causes errors.
    if (process.platform === "win32") args.unshift("--enable-installer");
    console.log(`[XELATEX] Compiling job ${jobId}`);
    await execFileAsync("xelatex", args, {
      cwd: jobDir,
      timeout: LATEX_TIMEOUT_MS,
      killSignal: "SIGKILL",
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, openin_any: "p", openout_any: "p", shell_escape: "f" },
    });
    console.log("[XELATEX] Compilation finished successfully");

    const pdfPath = path.join(jobDir, `${jobId}.pdf`);
    if (!fs.existsSync(pdfPath)) {
      throw new Error("PDF file was not produced by XeLaTeX compiler.");
    }

    const pdfBuffer = fs.readFileSync(pdfPath);
    cleanupJobDir(jobDir);
    return { pdfBuffer, jobId };
  } catch (err) {
    // Attempt to extract helpful error from log file
    const logPath = path.join(jobDir, `${jobId}.log`);
    let logSnippet = err.killed ? `timed out after ${Math.round(LATEX_TIMEOUT_MS / 1000)}s` : err.message;
    if (fs.existsSync(logPath)) {
      const logContent = fs.readFileSync(logPath, "utf-8");
      const errLines = logContent
        .split("\n")
        .filter((l) => l.startsWith("!") || l.includes("Error"))
        .slice(0, 8)
        .join("\n");
      if (errLines) logSnippet = errLines;
    }

    cleanupJobDir(jobDir);
    throw compileError(`XeLaTeX compilation failed: ${logSnippet}`, "LATEX_COMPILE_FAILED");
  }
}

function cleanupJobDir(jobDir) {
  try {
    fs.rmSync(jobDir, { recursive: true, force: true });
  } catch {}
}

/**
 * Extracts metadata from job description and tailored LaTeX.
 */
function extractResumeMeta(jobDescription, latexContent, knownReadmes = {}) {
  let targetRole = "Software Engineer";
  let company = "";

  // Try to extract role from common job description patterns
  const jd = jobDescription || "";
  const lines = jd.split("\n").map((l) => l.trim()).filter(Boolean);

  // First check first non-empty line, but ONLY if it looks like a short, actual title
  if (lines[0] && lines[0].length < 40 && /(developer|engineer|manager|lead|architect|designer|analyst|programmer)/i.test(lines[0])) {
    targetRole = lines[0].replace(/^(job title|role|position|title)\s*[:\-]?\s*/i, "").trim();
  } else {
    // Fall back to regex patterns in full text
    const roleMatch = jd.match(
      /(?:looking for|role|position|title|seeking|hiring|\bas)\s+(?:an?\s+)?(?:experienced\s+)?([A-Za-z0-9\s/+#.-]{3,30}?)(?:\s+(?:at|to|with|in|for)\b|\n|\.(?:\s|$))/i
    );
    if (roleMatch && roleMatch[1] && /(developer|engineer|manager|lead|analyst)/i.test(roleMatch[1])) {
      targetRole = roleMatch[1].trim();
    }
  }

  // Clean up targetRole — remove trailing junk
  targetRole = targetRole.replace(/[^a-zA-Z0-9\s+#./&-]/g, "").trim().substring(0, 40);
  if (!targetRole) targetRole = "Software Engineer";

  // An explicit "Company: X" line wins; otherwise "at X" / "join X". ("with X" is skipped: in a JD it
  // is nearly always a technology, e.g. "experience with Node.js".)
  const companyLine = jd.match(/^\s*(?:company|organi[sz]ation|employer)\s*[:-]\s*(.{2,60})$/im);
  const companyMatch = jd.match(/\b(?:at|[Jj]oin)\s+([A-Z][A-Za-z0-9&-]*(?:\.[A-Za-z0-9]+)*(?:\s+[A-Z][A-Za-z0-9&-]*)?)/);
  if (companyLine) {
    company = companyLine[1].replace(/\s*\(.*\)\s*$/, "").trim();
  } else if (companyMatch && companyMatch[1]) {
    company = companyMatch[1].trim();
  }

  const skills = [];
  const commonTech = [
    "React",
    "Node.js",
    "TypeScript",
    "JavaScript",
    "MongoDB",
    "Express",
    "ASP.NET Core",
    "C#",
    "Python",
    "PostgreSQL",
    "Docker",
    "AWS",
    "Azure",
    "Redux",
    "REST APIs",
    "Microservices",
  ];
  for (const tech of commonTech) {
    if (new RegExp(`\\b${tech}\\b`, "i").test(jd)) {
      skills.push(tech);
    }
  }

  const selectedProjects = [];
  // Dynamically match project titles from known readmes
  if (knownReadmes && typeof knownReadmes === "object") {
    for (const key of Object.keys(knownReadmes)) {
      const cleanName = key.replace(/\.md$/i, "").replace(/[-_]/g, " ").trim();
      const firstWord = cleanName.split(" ")[0];
      if (firstWord && firstWord.length > 2 && new RegExp(`\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(latexContent)) {
        if (!selectedProjects.includes(cleanName)) {
          selectedProjects.push(cleanName);
        }
      }
    }
  }
  if (selectedProjects.length === 0) {
    if (/ShopNow/i.test(latexContent)) selectedProjects.push("ShopNow E-Commerce");
    if (/Horizon/i.test(latexContent)) selectedProjects.push("Horizon LMS");
    if (/Sendora/i.test(latexContent)) selectedProjects.push("Sendora AI Outreach");
  }

  if (targetRole === "Software Engineer" && skills.length > 0) {
    // If the title is still generic but we found skills (like C#, Java, React), name it after the skills!
    targetRole = `${skills.slice(0, 2).join(" ")} Developer`;
  }

  // Human-readable title and filename
  const titleBase = company ? `${targetRole} - ${company}` : `${targetRole} Resume`;
  // PDF filename: "React Node.js Developer Resume.pdf" — readable, no underscores
  const pdfFileName = `${targetRole} Resume.pdf`;

  return {
    targetRole,
    company,
    keySkills: skills.slice(0, 8),
    selectedProjects,
    title: titleBase,
    pdfFileName,
    summary: `Tailored for ${targetRole}${company ? ` at ${company}` : ""} highlighting ${
      skills.slice(0, 4).join(", ") || "core technical stack"
    }.`,
  };
}

/**
 * High-level function: Tailors resume, compiles to PDF, and returns all data.
 */
async function buildTailoredResume({ jobDescription, projectCount = 2 }) {
  if (!jobDescription || !jobDescription.trim()) {
    throw new Error("Job description is required to tailor resume.");
  }

  const numProjects = Math.max(1, Math.min(5, parseInt(projectCount, 10) || 2));

  const baseResume = await readBaseResume();
  const baseCls = await readBaseCls();
  const readmes = await readAllReadmes();

  const generated = await generateTailoredLatex(jobDescription, readmes, baseResume, numProjects);
  const { isQuotaExceeded, aiErrorMessage } = generated;
  let tailoredLatex = generated.latex;

  let pdfBuffer = null;
  let pdfBase64 = null;
  let compileNotice = null;

  try {
    const compiled = await compileLatexToPdf(tailoredLatex, baseCls);
    pdfBuffer = compiled.pdfBuffer;
    pdfBase64 = pdfBuffer.toString("base64");
  } catch (compileErr) {
    console.warn("XeLaTeX compilation notice:", compileErr.message);
    if (compileErr.code === "XELATEX_MISSING") {
      compileNotice = "XeLaTeX is not installed on this server, so only the tailored LaTeX source was generated. Download the .tex file and compile it locally or in Overleaf.";
    } else if (tailoredLatex !== baseResume) {
      // The AI broke the LaTeX; the master resume still gives the user a PDF to send
      try {
        const compiled = await compileLatexToPdf(baseResume, baseCls);
        pdfBuffer = compiled.pdfBuffer;
        pdfBase64 = pdfBuffer.toString("base64");
        tailoredLatex = baseResume;
        compileNotice = `The AI-tailored LaTeX did not compile, so your master resume was used instead. (${compileErr.message.split("\n")[0]})`;
      } catch (baseErr) {
        compileNotice = `Neither the tailored LaTeX nor your master resume compiled, so no PDF was produced: ${baseErr.message.split("\n")[0]}`;
      }
    } else {
      compileNotice = `Your master resume LaTeX did not compile, so no PDF was produced: ${compileErr.message.split("\n")[0]}. Fix it in the Knowledge Base tab.`;
    }
  }

  const meta = extractResumeMeta(jobDescription, tailoredLatex, readmes);

  return {
    latexContent: tailoredLatex,
    pdfBuffer,
    pdfBase64,
    projectCount: numProjects,
    isQuotaExceeded: Boolean(isQuotaExceeded),
    aiErrorMessage: [aiErrorMessage, compileNotice].filter(Boolean).join(" ") || null,
    ...meta,
  };
}

// Base64 adds a third, and the Vercel email function rejects bodies over 4.5MB, so a larger PDF
// could be saved but never emailed. Keep in sync with MAX_UPLOAD_BYTES in the frontend.
const MAX_UPLOADED_PDF_BYTES = 3 * 1024 * 1024;

/**
 * Decodes and validates a user-uploaded resume PDF sent as base64 (optionally a data: URL).
 * Throws an Error with status 400 when it is not a PDF or is too large.
 */
function decodeUploadedPdf(pdfBase64, pdfFileName) {
  const invalid = (message) => Object.assign(new Error(message), { status: 400 });
  const raw = String(pdfBase64 || "").replace(/^data:application\/pdf;base64,/, "");
  const buffer = Buffer.from(raw, "base64");

  if (buffer.length === 0) throw invalid("The uploaded resume is empty.");
  if (buffer.length > MAX_UPLOADED_PDF_BYTES) {
    throw invalid(`The uploaded resume is ${Math.round(buffer.length / 1024)}KB; the limit is 3MB.`);
  }
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw invalid("The uploaded file is not a valid PDF.");
  }

  // Keep the user's file name, minus path parts and characters mail clients choke on
  const baseName = String(pdfFileName || "Resume.pdf")
    .split(/[\\/]/)
    .pop()
    .replace(/[^\p{L}\p{M}\p{N} ._()-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const fileName = /\.pdf$/i.test(baseName) ? baseName : `${baseName || "Resume"}.pdf`;
  return { buffer, fileName };
}

module.exports = {
  decodeUploadedPdf,
  readBaseCls,
  readAllReadmes,
  getKnowledgeBaseStatus,
  compileLatexToPdf,
  buildTailoredResume,
};
