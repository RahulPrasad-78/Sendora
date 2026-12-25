const { SchemaType } = require("@google/generative-ai");
const mongoose = require("mongoose");
const ProjectReadme = require("../models/ProjectReadme");
const MasterResume = require("../models/MasterResume");
const { generateWithFallback } = require("./aiService");
const { DEFAULT_MASTER_LATEX, DEFAULT_PROJECT_SEEDS } = require("./defaultTemplates");

// --- RECIPIENT STRATEGY ---
// The same candidate is pitched differently depending on who reads the email: recruiters route
// candidates to a team, engineers and leads judge the work itself.
const RECIPIENT_STRATEGIES = {
  recruiter: {
    audience: "a recruiter / HR / talent acquisition person",
    words: [100, 150],
    guidance: [
      "They screen and route candidates; they are not judging code. Keep the technical detail light and in plain words.",
      "Open with the exact role (and job ID if the description has one) and a one-line summary of why the candidate fits its top 2-3 requirements.",
      "Mention at most one project, in a single sentence, that shows the most relevant skills.",
      "The ask: consider the candidate for the role, or refer / forward the profile to the hiring manager or team.",
    ],
  },
  hiringManager: {
    audience: "the hiring manager, engineering manager, team lead or tech lead for this role",
    words: [120, 170],
    guidance: [
      "They care whether the candidate can do the work on their team. Lead with substance, not enthusiasm.",
      "Pick the 1-2 projects or experiences that best match the stack and problems in the job description and say concretely what the candidate built with which technologies.",
      "The ask: whether they would consider the candidate for their team, and if they think it's a fit, a referral or a short call.",
    ],
  },
  engineer: {
    audience: "an engineer who works at the company (a potential peer, not the hiring manager)",
    words: [100, 150],
    guidance: [
      "Write peer to peer: respectful of their time, no flattery.",
      "Briefly show the technical overlap with the role: one or two concrete things built with the stack the job asks for.",
      "The ask: a referral for the role if they think the candidate is a fit. Make it easy for them (resume attached, role title / job ID named).",
    ],
  },
  executive: {
    audience: "a founder, CTO, VP or director (senior leadership, very little time)",
    words: [80, 120],
    guidance: [
      "Be brief and direct. One sentence on who the candidate is, one or two on the most relevant thing they've built.",
      "The ask: consider the candidate for the role, or point them to the right person on the team.",
    ],
  },
  crossFunctional: {
    audience: "a product manager, project/program manager or designer at the company",
    words: [100, 140],
    guidance: [
      "Keep the technical detail accessible. Show the candidate builds complete, usable features, not only code.",
      "The ask: refer the candidate or point them to the hiring manager for the role.",
    ],
  },
  unknown: {
    audience: "someone at the company whose role is not known",
    words: [100, 150],
    guidance: [
      "Write a neutral note that works for HR or engineering readers.",
      "Show fit with 1-2 concrete, relevant things the candidate has built.",
      "The ask: consider the candidate for the role, or forward the profile to the right person / refer them.",
    ],
  },
};

// Order matters: "HR Manager" is a recruiter, "Product Manager" is cross-functional, and only then
// does a generic "manager"/"lead" mean the hiring manager.
const classifyRecipientRole = (role) => {
  const r = String(role || "").toLowerCase().trim();
  if (!r) return "unknown";
  if (/recruit|talent|\bhr\b|human resources|people (ops|operations|partner)|sourcer|hiring coordinator/.test(r)) return "recruiter";
  if (/founder|\bceo\b|\bcto\b|chief|\bvp\b|vice president|director|head of/.test(r)) return "executive";
  if (/product|project|program|scrum|business analyst|designer|ux|ui\b/.test(r)) return "crossFunctional";
  if (/hiring manager|manager|lead|architect|principal|staff/.test(r)) return "hiringManager";
  return "engineer";
};

// --- CANDIDATE CONTEXT ---

// Turns the LaTeX master resume into readable text, so the model sees experience instead of preamble.
const latexToPlainText = (latex) => {
  let text = String(latex || "");
  const docStart = text.indexOf("\\begin{document}");
  if (docStart !== -1) text = text.slice(docStart + "\\begin{document}".length);
  return text
    .replace(/\\end\{document\}[\s\S]*$/, "")
    .replace(/(^|[^\\])%.*$/gm, "$1")
    .replace(/\\href\{[^}]*\}\{([^}]*)\}/g, "$1")
    .replace(/\\fontsize\{[^}]*\}\{[^}]*\}/g, "")
    .replace(/\\(?:begin|end)\{(?:itemize|enumerate)\}(\[[^\]]*\])?/g, "")
    .replace(/\\begin\{(?:section|subsection|subsectionnobullet)\}/g, "\n")
    .replace(/\\end\{[a-zA-Z]+\}/g, "")
    .replace(/\\item\s*/g, "\n- ")
    .replace(/\\(?:vspace|hspace)\*?\{[^}]*\}/g, "")
    .replace(/\\([#%&$_])/g, "$1")
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, " ")
    .replace(/[{}]/g, " ")
    .replace(/~/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
};

// README -> short plain text: drops images, badges, code blocks, HTML and tables of contents, and
// turns table rows into comma-separated lines (tables often hold the services and tech stack).
const readmeToPlainText = (markdown) =>
  String(markdown || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/^[ \t]*(?:[-*]|\d+\.)[ \t]*\[[^\]]*\]\(#[^)]*\)[ \t]*$/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*\|(?=[^\n]*-)[ \t:|-]+$/gm, "")
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_row, cells) =>
      cells
        .split("|")
        .map((cell) => cell.trim())
        .filter((cell) => cell && cell !== "–" && cell !== "-")
        .join(", "),
    )
    .replace(/^\s*[-=]{3,}\s*$/gm, "")
    .replace(/[*_`>#]+/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

// Works out from the resume's education dates whether the candidate has graduated. Models often call
// someone a student when the degree's end year is the current year, even late in that year.
const describeEducationStatus = (resumeText, today = new Date()) => {
  const start = resumeText.search(/\beducation\b/i);
  if (start === -1) return "";
  const range = resumeText
    .slice(start, start + 600)
    .match(/\b(?:19|20)\d{2}\s*(?:--|-|–|to)\s*((?:19|20)\d{2}|present|current)\b/i);
  if (!range) return "";
  if (/present|current/i.test(range[1])) return "is currently studying";
  const endYear = Number(range[1]);
  const year = today.getFullYear();
  // Degrees ending in the current year are treated as finished from July
  return endYear < year || (endYear === year && today.getMonth() >= 6)
    ? `graduated in ${endYear}, so they are a graduate, not a student or "graduating"`
    : `is a student expected to graduate in ${endYear}`;
};

const loadCandidateProfile = async () => {
  let resumeLatex = DEFAULT_MASTER_LATEX;
  let projects = DEFAULT_PROJECT_SEEDS;

  try {
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      const dbResume = await MasterResume.findOne({ isDefault: true });
      if (dbResume && dbResume.latexContent && dbResume.latexContent.trim()) {
        resumeLatex = dbResume.latexContent;
      }
      const dbProjects = await ProjectReadme.find({ isFeatured: { $ne: false } });
      if (dbProjects.length > 0) projects = dbProjects;
    }
  } catch (err) {
    console.warn("Could not read candidate data from MongoDB for email drafting, using defaults:", err.message);
  }

  const resumeText = latexToPlainText(resumeLatex).slice(0, 6000);
  const featured = projects.slice(0, 8);
  const projectsText = featured
    .map((p) =>
      [
        `Project: ${p.title}${p.tagline ? ` (${p.tagline})` : ""}`,
        p.techStack && p.techStack.length ? `Stack: ${p.techStack.join(", ")}` : "",
        `Details: ${readmeToPlainText(p.content).slice(0, 1800)}`,
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");

  return {
    resumeText,
    projectsText,
    educationStatus: describeEducationStatus(resumeText),
    projects: featured.map((p) => ({ title: p.title, techStack: p.techStack || [] })),
  };
};

// --- DRAFT QUALITY GATE ---
// Phrases that make an outreach email read as templated or AI-written.
const CLICHE_PATTERNS = [
  /i hope (this|my) (email|message|note) finds you/i,
  /i am writing to (express|apply|inquire)/i,
  /\b(enthusiastic|thrilled|excited) (interest|to apply)\b/i,
  /\bpassionate\b/i,
  /\bleverag(e|ing)\b/i,
  /\bsynerg/i,
  /\bdelve\b/i,
  /\bspearhead/i,
  /\bcutting[- ]edge\b/i,
  /\bdynamic team\b/i,
  /\bfast-paced environment\b/i,
  /\bgo-getter\b/i,
  /\bresults-driven\b/i,
  /\bproven track record\b/i,
  /\bperfect (fit|match|candidate)\b/i,
  /\bstrong expertise\b/i,
  /\bvaluable (asset|addition)\b/i,
  /\bwould be a great asset\b/i,
  /\bunique blend\b/i,
  /\btestament to\b/i,
  /\bin today'?s\b/i,
  /\bthank you for your time and consideration\b/i,
  /\b(for|as) (proof|evidence) of (my )?fit\b/i,
  /\bto highlight (my|relevant|some)\b/i,
  /\bstrong candidate\b/i,
  /\blooking forward to hearing from you\b/i,
];

const countWords = (text) => (String(text).match(/\b[\w'.#+-]+\b/g) || []).length;

const findDraftIssues = ({ subject, body }, [minWords, maxWords]) => {
  const issues = [];
  const all = `${subject}\n${body}`;

  for (const pattern of CLICHE_PATTERNS) {
    const match = all.match(pattern);
    if (match) issues.push(`Remove the cliché "${match[0]}" and say it plainly or drop it.`);
  }
  if (/\[[^\]\n]{2,40}\]|\{\{?[^}\n]{2,40}\}?\}|<[A-Z][^>\n]{2,40}>/.test(all)) {
    issues.push("It contains a placeholder in brackets. Replace it with real content from the data or remove it.");
  }
  const claimedYears = body.match(/\b(?:\d+\+?|a few|few|several|many|a couple of)\s+years?\b(?! ago)|\bpast (?:few|several|couple of) (?:years|months)\b/i);
  if (claimedYears) {
    issues.push(`Remove "${claimedYears[0]}": never state a length of experience the candidate data doesn't give. Say what was built instead.`);
  }
  if (/—|–/.test(all)) issues.push("Do not use em dashes or en dashes; use commas or full stops.");
  if (/!/.test(body)) issues.push("Do not use exclamation marks.");
  if (/\*\*|^\s*[-*•]\s/m.test(body)) issues.push("Write plain prose paragraphs: no markdown, bold or bullet points.");
  if (/https?:\/\/|linkedin\.com|github\.com/i.test(body)) {
    issues.push("Do not put links in the body; the signature adds them.");
  }
  if (/\b(best|kind|warm)?\s*regards\b|\bsincerely\b/i.test(body)) {
    issues.push("Do not include a sign-off or the sender's name; the signature is added automatically.");
  }

  const words = countWords(body);
  if (words < minWords - 20) issues.push(`The body is too short (${words} words). Aim for ${minWords}-${maxWords} words.`);
  if (words > maxWords + 30) issues.push(`The body is too long (${words} words). Cut it to ${minWords}-${maxWords} words.`);
  if (String(subject).length > 80) issues.push("The subject line is too long; keep it under 70 characters.");

  return issues;
};

// Removes a sign-off/name/links the model appended despite instructions, and normalises spacing.
const cleanDraft = ({ subject, body }, senderName) => {
  let lines = String(body || "").replace(/\r\n/g, "\n").trim().split("\n");
  const signOff = /^\s*((best|kind|warm)\s+)?(regards|wishes)|^\s*(sincerely|thanks|thank you|cheers),?\s*$/i;
  for (let i = Math.max(0, lines.length - 6); i < lines.length; i++) {
    if (signOff.test(lines[i]) && lines[i].length < 40) {
      lines = lines.slice(0, i);
      break;
    }
  }
  while (lines.length && (lines[lines.length - 1].trim() === "" || lines[lines.length - 1].trim() === senderName)) {
    lines.pop();
  }

  return {
    subject: String(subject || "").replace(/^subject:\s*/i, "").replace(/\s+/g, " ").trim(),
    body: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
  };
};

// --- FALLBACK (no AI available) ---

const extractTargetRole = (jobRequirement) => {
  const lines = String(jobRequirement || "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const titled = line.match(/^(?:job\s+title|role|position)\s*:\s*(.{3,60})$/i);
    if (titled) return titled[1].trim();
  }
  for (const line of lines) {
    if (line.length < 60 && /(developer|engineer|architect|programmer|analyst|sde)\b/i.test(line)) {
      return line.replace(/[.:]+$/, "").trim();
    }
  }
  return "Software Engineer";
};

// "Company: Finlytics Pvt Ltd (Bengaluru, Hybrid)" -> "Finlytics Pvt Ltd"
const extractCompany = (jobRequirement) => {
  const match = String(jobRequirement || "").match(/^\s*(?:company|organi[sz]ation|employer)\s*:\s*(.{2,80})$/im);
  return match ? match[1].replace(/\s*\(.*\)\s*$/, "").trim() : "";
};

const firstName = (name) => {
  const clean = String(name || "").trim();
  if (!clean || /hiring manager|recruiter|team|sir|madam/i.test(clean)) return "";
  return clean.split(/\s+/)[0];
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text, term) => new RegExp(`(?<![\\w.])${escapeRegex(term)}(?![\\w])`, "i").test(text);

// "ShopNow (Node.js, Express and MongoDB)": up to four of the project's technologies, preferring ones
// the JD asks for that no earlier project already listed, so two projects don't repeat the same stack
const describeProject = (project, jobRequirement, alreadyListed) => {
  const rank = (tech) => {
    const fresh = !alreadyListed.has(tech.toLowerCase());
    const wanted = mentions(jobRequirement, tech);
    return (fresh && wanted ? 4 : 0) + (fresh ? 2 : 0) + (wanted ? 1 : 0);
  };
  const stack = [...project.techStack].sort((a, b) => rank(b) - rank(a)).slice(0, 4);
  stack.forEach((tech) => alreadyListed.add(tech.toLowerCase()));
  if (stack.length === 0) return project.title;
  const list = stack.length > 1 ? `${stack.slice(0, -1).join(", ")} and ${stack[stack.length - 1]}` : stack[0];
  return `${project.title} (${list})`;
};

// The two knowledge-base projects whose stack overlaps most with the job description
const pickRelevantProjects = (projects, jobRequirement) =>
  projects
    .map((project, index) => ({ project, index, score: project.techStack.filter((t) => mentions(jobRequirement, t)).length }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 2);

const buildFallbackEmail = ({ jobRequirement, recruiterName, recipientRole, attachResume, senderName, projects = [] }) => {
  const targetRole = extractTargetRole(jobRequirement);
  const company = extractCompany(jobRequirement);
  const kind = classifyRecipientRole(recipientRole);
  const greetingName = firstName(recruiterName);
  const relevant = pickRelevantProjects(projects, jobRequirement);
  const listed = new Set();
  const [best, second] = relevant.map(({ project }) => describeProject(project, jobRequirement, listed));
  const projectLine = best
    ? `Recently I built ${best}${relevant[0].score > 0 ? ", which uses much of the stack this role calls for" : ""}` +
      `${second ? `, and ${second}` : ""}.`
    : "";

  const asks = {
    recruiter: "If my background fits what you're looking for, I'd appreciate being considered for the role, or having my profile passed on to the hiring team.",
    hiringManager: "If this sounds relevant to your team, I'd be glad to be considered, and would appreciate a referral or a short call if you think it's a fit.",
    engineer: "If you think I'd be a fit, would you be open to referring me for the role?",
    executive: "If it's relevant, I'd appreciate being considered, or being pointed to the right person on the team.",
    crossFunctional: "If you think I'd be a fit, I'd appreciate a referral or an introduction to the hiring manager.",
    unknown: "If my profile looks relevant, I'd appreciate being considered for the role or pointed to the right person.",
  };

  const body = [
    greetingName ? `Hi ${greetingName},` : "Hello,",
    "",
    `I'm ${senderName}, a software engineer, and I'm writing about the ${targetRole} role${company ? ` at ${company}` : ""}.`,
    ...(projectLine ? ["", projectLine] : []),
    "",
    `${asks[kind]}${attachResume ? " I've attached my resume for reference." : ""}`,
  ].join("\n");

  const roleAt = `${targetRole}${company ? ` at ${company}` : ""}`;
  return {
    subject: kind === "engineer" ? `Referral request: ${roleAt}` : `${targetRole} role${company ? ` at ${company}` : ` - ${senderName}`}`,
    body,
    recipientType: kind,
  };
};

// --- GENERATION ---

const EMAIL_SCHEMA = {
  type: SchemaType.OBJECT,
  properties: {
    subject: { type: SchemaType.STRING },
    body: { type: SchemaType.STRING },
  },
  required: ["subject", "body"],
};

const parseJsonDraft = (text) => {
  const raw = String(text || "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  const parsed = JSON.parse(start !== -1 && end !== -1 ? candidate.slice(start, end + 1) : candidate);
  if (!parsed || typeof parsed.subject !== "string" || typeof parsed.body !== "string" || !parsed.body.trim()) {
    throw new Error("AI response did not contain a subject and body");
  }
  return parsed;
};

const buildDraftPrompt = ({ jobRequirement, recruiterName, recipientRole, attachResume, senderName, profile, strategy }) => {
  const [minWords, maxWords] = strategy.words;
  const greetingName = firstName(recruiterName);

  return `You are ghostwriting a short cold email from a job seeker, ${senderName}, to someone at a company that is hiring.
The goal is to get a reply: a referral, a forward to the hiring team, or a short call. It must read like a real person wrote it, not a cover letter and not an AI.

RECIPIENT
- Name: ${recruiterName && recruiterName.trim() ? recruiterName.trim() : "unknown"}
- Role: ${recipientRole && recipientRole.trim() ? recipientRole.trim() : "not specified"}
- Treat them as: ${strategy.audience}

HOW TO PITCH FOR THIS RECIPIENT
${strategy.guidance.map((g) => `- ${g}`).join("\n")}

JOB DESCRIPTION
"""
${jobRequirement}
"""

CANDIDATE DATA (the only facts you may use about ${senderName})
--- Resume ---
${profile.resumeText}
--- Projects ---
${profile.projectsText}

WRITING RULES
- Greeting: ${greetingName ? `"Hi ${greetingName},"` : '"Hello,"'} on its own line, then a blank line.
- First person, as ${senderName}. Plain, confident, conversational professional English. Short sentences. Use contractions (I'm, I've, I'd) the way a person writing a quick note would.
- ${minWords}-${maxWords} words in the body, in 3 short paragraphs separated by blank lines: (1) who you are and the exact role you're writing about, (2) what you've built that matches the job, (3) the ask.
- Make the ask exactly once, in the last paragraph. The first two paragraphs must not ask for anything (no referral, call or consideration).
- Open naturally with who you are and the role in one or two sentences. Don't start with stock openers like "I am reaching out regarding", "I am writing to" or "I came across".
- Every sentence should carry a concrete fact: a project, a technology, or what was built. Cut vague filler such as "scalable", "robust", "I focus on building backend systems", "I have experience working with X" (say what you built with X instead) or "to highlight my work".
- Today's date is ${new Date().toISOString().slice(0, 10)}.${profile.educationStatus ? ` Going by the resume dates, the candidate ${profile.educationStatus}; describe their education accordingly.` : " Use it to describe education correctly (a degree that has ended means the candidate has graduated)."}
- No meta phrases about the email itself such as "for proof of fit", "as evidence", "to demonstrate my fit" or "I believe I am a strong candidate". Just state what was built.
- Identify the 2-3 most important requirements in the job description and connect them to specific things from the candidate data: project names, technologies, what was built. Name the role${/company|about us|inc\.|ltd|pvt/i.test(jobRequirement) ? " and the company" : ""} as written in the job description.
- Only use facts from the candidate data. Never invent experience, employers, metrics or results. Never claim skills the data doesn't show; if the job asks for something the candidate lacks, don't mention it.
- Never state a length of experience ("for the past few years", "2+ years of experience") unless the candidate data states it explicitly. Projects and training are not years of work experience.
- Don't copy sentences from the job description. Don't flatter the company or the recipient.
- ${attachResume ? 'End the ask paragraph with a short mention that the resume is attached (e.g. "I\'ve attached my resume.").' : "Do not mention an attachment."}
- Do NOT write a sign-off, the sender's name, a signature or any links. A signature with LinkedIn and GitHub is added automatically.
- Banned: "I hope this email finds you well", "I am writing to express", "passionate", "leverage", "synergy", "cutting-edge", "dynamic team", "perfect fit", "proven track record", "results-driven", "valuable asset", "thrilled", "excited to apply", "thank you for your time and consideration", "looking forward to hearing from you". No em dashes, no exclamation marks, no emojis, no bullet points, no markdown, no placeholders like [Company].
- Subject: under 60 characters, specific and plain. Include the role title (and company if known). ${classifyRecipientRole(recipientRole) === "engineer" ? 'Since this is a referral ask to an engineer, start with "Referral request:".' : 'Example shape: "Backend Engineer (Node.js) role at Acme".'}

Return JSON: {"subject": "...", "body": "..."} where body uses \\n line breaks.`;
};

const describeAiError = (error) => {
  const message = String(error && error.message ? error.message : error);
  // The free tier allows only a few requests per minute; that limit clears quickly, unlike the daily one
  if (/429/.test(message) && /per ?minute/i.test(message)) {
    const retrySeconds = Math.ceil(Number((message.match(/retry in ([\d.]+)s/i) || [])[1]) || 60);
    return {
      isQuotaExceeded: true,
      aiErrorMessage: `Gemini's per-minute request limit was reached. Loaded a basic template instead; wait about ${retrySeconds} seconds and click Generate again for an AI-written draft.`,
    };
  }
  if (/429|quota|RESOURCE_EXHAUSTED/i.test(message)) {
    const resetsIn = /per ?day/i.test(message) && (message.match(/retry in (?:(\d+)h)?(\d+)m/i) || null);
    return {
      isQuotaExceeded: true,
      aiErrorMessage: resetsIn
        ? `Gemini's daily free-tier quota is used up (it resets in about ${resetsIn[1] ? `${resetsIn[1]}h ` : ""}${resetsIn[2]}m). Loaded a basic template instead; review it before sending.`
        : "Gemini API quota or rate limit reached (429). Loaded a basic template instead; review it before sending.",
    };
  }
  if (/503|overloaded|UNAVAILABLE/i.test(message)) {
    return { aiErrorMessage: "Gemini API is busy right now (503). Loaded a basic template instead; try generating again in a minute." };
  }
  return { aiErrorMessage: `Gemini API error: ${message}. Loaded a basic template instead.` };
};

/**
 * Drafts a recipient-aware outreach email from the job description and the candidate's resume and
 * project data. The draft is checked for clichés, placeholders and length, and revised once by the
 * model if it fails the check.
 */
const generateEmail = async ({ jobRequirement, recruiterName, recipientRole, attachResume = true }) => {
  const senderName = process.env.USER_NAME || "Rahul Prasad";
  const profile = await loadCandidateProfile();
  const context = { jobRequirement, recruiterName, recipientRole, attachResume, senderName, projects: profile.projects };

  if (!process.env.GEMINI_API_KEY) {
    return {
      ...buildFallbackEmail(context),
      aiErrorMessage: "GEMINI_API_KEY is not set. Loaded a basic template instead.",
    };
  }

  const strategy = RECIPIENT_STRATEGIES[classifyRecipientRole(recipientRole)];

  try {
    const modelParams = {
      generationConfig: {
        temperature: 0.6,
        // Thinking models spend part of this budget before writing the answer
        maxOutputTokens: 8192,
        responseMimeType: "application/json",
        responseSchema: EMAIL_SCHEMA,
      },
    };

    const prompt = buildDraftPrompt({ ...context, profile, strategy });
    // Falls back to another Gemini model when the primary one is overloaded or out of quota
    const generateWithRetry = (text) => generateWithFallback(modelParams, text);
    const first = await generateWithRetry(prompt);
    let draft = cleanDraft(parseJsonDraft(first.response.text()), senderName);

    const issues = findDraftIssues(draft, strategy.words);
    if (issues.length > 0) {
      const revisionPrompt = `${prompt}

You already wrote this draft:
${JSON.stringify(draft)}

It has these problems:
${issues.map((i) => `- ${i}`).join("\n")}

Rewrite it to fix every problem while keeping it specific to the job and true to the candidate data. Return the same JSON shape.`;
      try {
        const revised = await generateWithRetry(revisionPrompt);
        draft = cleanDraft(parseJsonDraft(revised.response.text()), senderName);
      } catch (revisionError) {
        console.warn("Email draft revision failed, keeping first draft:", revisionError.message);
      }
    }

    const remaining = findDraftIssues(draft, strategy.words);
    return {
      subject: draft.subject,
      body: draft.body,
      recipientType: classifyRecipientRole(recipientRole),
      ...(remaining.length > 0 ? { reviewNotes: remaining } : {}),
    };
  } catch (error) {
    console.warn("Gemini email drafting failed, using fallback template:", error.message);
    return { ...buildFallbackEmail(context), ...describeAiError(error) };
  }
};

module.exports = {
  generateEmail,
  classifyRecipientRole,
  findDraftIssues,
  latexToPlainText,
};
