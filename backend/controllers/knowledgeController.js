const fs = require("fs");
const path = require("path");
const ProjectReadme = require("../models/ProjectReadme");
const MasterResume = require("../models/MasterResume");

const KNOWLEDGE_BASE_DIR = path.join(__dirname, "..", "knowledge-base");
const READMES_DIR = path.join(KNOWLEDGE_BASE_DIR, "readmes");

const { DEFAULT_MASTER_LATEX, DEFAULT_CLS_CONTENT, DEFAULT_PROJECT_SEEDS } = require("../services/defaultTemplates");

// In-memory fallback if MongoDB is offline
let memoryProjects = [];
let memoryMasterResume = null;

/**
 * Seed default projects into MongoDB if database has 0 projects.
 */
async function autoSeedProjects() {
  const seeded = [];
  
  // Try disk first if files exist
  if (fs.existsSync(READMES_DIR)) {
    try {
      const files = fs
        .readdirSync(READMES_DIR)
        .filter((f) => f.toLowerCase().endsWith(".md"));

      for (const file of files) {
        const rawContent = fs.readFileSync(path.join(READMES_DIR, file), "utf-8");
        const rawName = file.replace(/-?readme\.md$/i, "").replace(/\.md$/i, "");
        const title = rawName.charAt(0).toUpperCase() + rawName.slice(1);

        const techStack = detectTechStack(rawContent);

        const payload = {
          title,
          slug: title.toLowerCase().replace(/[^a-z0-9]/g, "-"),
          tagline: `Full-stack project: ${title}`,
          techStack,
          content: rawContent,
          repoUrl: `https://github.com/RahulPrasad-78/${title}`,
          isFeatured: true,
          source: "disk_seeded",
        };

        try {
          const created = await ProjectReadme.create(payload);
          seeded.push(created);
        } catch (err) {
          seeded.push({ _id: "mem_" + Date.now() + Math.random(), ...payload });
        }
      }
    } catch {}
  }

  // If no disk files or 0 seeded, use DEFAULT_PROJECT_SEEDS
  if (seeded.length === 0) {
    for (const seed of DEFAULT_PROJECT_SEEDS) {
      try {
        const created = await ProjectReadme.create(seed);
        seeded.push(created);
      } catch (err) {
        seeded.push({ _id: "mem_" + Date.now() + Math.random(), ...seed });
      }
    }
  }

  return seeded;
}

/**
 * GET /api/knowledge/projects
 * Fetches all project READMEs from MongoDB (with auto-seed from disk if empty).
 */
const getProjects = async (req, res) => {
  try {
    let projects = [];
    try {
      projects = await ProjectReadme.find().sort({ isFeatured: -1, createdAt: -1 });
      if (projects.length === 0) {
        projects = await autoSeedProjects();
      }
    } catch (dbErr) {
      if (memoryProjects.length === 0) {
        memoryProjects = await autoSeedProjects();
      }
      projects = memoryProjects;
    }

    return res.status(200).json(projects);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch projects", error: error.message });
  }
};

/**
 * POST /api/knowledge/projects
 * Creates a new project README in MongoDB.
 */
const createProject = async (req, res) => {
  try {
    const { title, tagline, techStack, content, repoUrl, liveUrl, isFeatured, source } = req.body;

    if (!title || !content) {
      return res.status(400).json({ message: "Project title and content are required" });
    }

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

    const payload = {
      title: title.trim(),
      slug,
      tagline: tagline ? tagline.trim() : "",
      techStack: Array.isArray(techStack) ? techStack : (techStack || "").split(",").map(s => s.trim()).filter(Boolean),
      content,
      repoUrl: (repoUrl || "").trim(),
      liveUrl: (liveUrl || "").trim(),
      isFeatured: isFeatured !== false,
      source: source || "manual",
    };

    let saved = null;
    try {
      saved = await ProjectReadme.create(payload);
    } catch (dbErr) {
      saved = { _id: "mem_" + Date.now(), ...payload, createdAt: new Date(), updatedAt: new Date() };
      memoryProjects.unshift(saved);
    }

    return res.status(201).json({ message: "Project README saved successfully to MongoDB!", project: saved });
  } catch (error) {
    return res.status(500).json({ message: "Failed to create project", error: error.message });
  }
};

/**
 * PUT /api/knowledge/projects/:id
 * Updates an existing project README in MongoDB.
 */
const updateProject = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, tagline, techStack, content, repoUrl, liveUrl, isFeatured } = req.body;

    const updateData = {};
    if (title !== undefined) {
      updateData.title = title.trim();
      updateData.slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    }
    if (tagline !== undefined) updateData.tagline = tagline.trim();
    if (techStack !== undefined) {
      updateData.techStack = Array.isArray(techStack) ? techStack : techStack.split(",").map(s => s.trim()).filter(Boolean);
    }
    if (content !== undefined) updateData.content = content;
    if (repoUrl !== undefined) updateData.repoUrl = repoUrl.trim();
    if (liveUrl !== undefined) updateData.liveUrl = liveUrl.trim();
    if (isFeatured !== undefined) updateData.isFeatured = Boolean(isFeatured);

    try {
      const updated = await ProjectReadme.findByIdAndUpdate(id, updateData, { returnDocument: "after" });
      if (updated) return res.status(200).json({ message: "Project updated", project: updated });
    } catch (dbErr) {
      const idx = memoryProjects.findIndex(p => p._id === id);
      if (idx !== -1) {
        memoryProjects[idx] = { ...memoryProjects[idx], ...updateData, updatedAt: new Date() };
        return res.status(200).json({ message: "Project updated", project: memoryProjects[idx] });
      }
    }

    return res.status(404).json({ message: "Project not found" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update project", error: error.message });
  }
};

/**
 * DELETE /api/knowledge/projects/:id
 * Removes a project README from MongoDB.
 */
const deleteProject = async (req, res) => {
  try {
    const { id } = req.params;
    try {
      await ProjectReadme.findByIdAndDelete(id);
    } catch (dbErr) {
      memoryProjects = memoryProjects.filter(p => p._id !== id);
    }
    return res.status(200).json({ message: "Project removed successfully from MongoDB" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete project", error: error.message });
  }
};

const TECH_KEYWORDS = [
  "React", "Next.js", "Vite", "Redux", "TypeScript", "JavaScript", "Node.js", "Express", "Python",
  "C#", ".NET", "ASP.NET Core", "Entity Framework", "YARP", "MongoDB", "PostgreSQL", "SQL Server",
  "Redis", "GraphQL", "Socket.io", "SignalR", "JWT", "Docker", "Kubernetes", "AWS", "Azure",
  "TailwindCSS", "Serilog", "Razorpay", "Cloudinary", "Nodemailer", "Gemini", "OpenAI", "XeLaTeX",
];

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Word-boundary match that also works for names like "C#" and ".NET"
const detectTechStack = (content) =>
  TECH_KEYWORDS.filter((kw) => new RegExp(`(?<![\\w.])${escapeRegex(kw)}(?![\\w])`, "i").test(content)).slice(0, 10);

const parseGitHubRepoUrl = (repoUrl) => {
  const match = String(repoUrl || "").trim().match(/github\.com\/([^/\s]+)\/([^/\s#?]+)/i);
  if (!match) return null;
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, "");
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { owner, repo, repoUrl: `https://github.com/${owner}/${repo}` };
};

// HEAD resolves to the repository's default branch, whatever it is called
const fetchGitHubReadme = async (owner, repo) => {
  for (const file of ["README.md", "readme.md", "Readme.md"]) {
    try {
      const response = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${file}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) {
        // Cap README size so a huge file can't bloat the DB or the AI prompts
        return (await response.text()).slice(0, 100000);
      }
    } catch {
      // try the next file name
    }
  }
  return null;
};

// Looks a repository up through the GitHub API, which follows renames, so a project saved under an
// old repo name gets its current URL and description. Returns null when the API can't be reached
// (e.g. the 60 requests/hour unauthenticated limit); callers then keep the stored URL.
const fetchGitHubRepoInfo = async (owner, repo) => {
  try {
    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Sendora" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const parsed = parseGitHubRepoUrl(data.html_url);
    return parsed ? { ...parsed, description: data.description || "" } : null;
  } catch {
    return null;
  }
};

// First sentence of a GitHub repo description, used as a project tagline
const taglineFromDescription = (description) => {
  const firstSentence = String(description || "").replace(/\s+/g, " ").trim().split(/(?<=\.)\s/)[0];
  return firstSentence.length > 200 ? `${firstSentence.slice(0, 197).trimEnd()}...` : firstSentence;
};

const findProjectByRepoUrl = (repoUrl) =>
  ProjectReadme.findOne({
    repoUrl: { $regex: `^${escapeRegex(repoUrl)}/?$`, $options: "i" },
  });

/**
 * POST /api/knowledge/projects/github-import
 * Ingests a project README from a GitHub repository URL. Importing a repo that is already in the
 * knowledge base refreshes its README instead of creating a duplicate.
 */
const importFromGitHub = async (req, res) => {
  try {
    const { repoUrl, autoSave = true } = req.body;

    if (!repoUrl) {
      return res.status(400).json({ message: "repoUrl is required (e.g. https://github.com/username/repo)" });
    }

    const parsed = parseGitHubRepoUrl(repoUrl);
    if (!parsed) {
      return res.status(400).json({ message: "Invalid GitHub repository URL" });
    }
    const { owner, repo } = parsed;

    const content = await fetchGitHubReadme(owner, repo);
    if (!content) {
      return res.status(404).json({ message: `Could not find a README.md in '${owner}/${repo}' on its default branch. Is the repository public?` });
    }

    const title = repo.replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
    const payload = {
      title,
      slug: repo.toLowerCase().replace(/[^a-z0-9]/g, "-"),
      tagline: `Imported from ${owner}/${repo}`,
      techStack: detectTechStack(content),
      content,
      repoUrl: parsed.repoUrl,
      isFeatured: true,
      source: "github_import",
    };

    if (!autoSave) {
      return res.status(200).json({ message: "Fetched README from GitHub", preview: payload });
    }

    try {
      const existing = await findProjectByRepoUrl(parsed.repoUrl);
      if (existing) {
        // Keep the user's title/tagline/featured flag; refresh what comes from GitHub
        existing.content = content;
        existing.techStack = payload.techStack;
        existing.repoUrl = parsed.repoUrl;
        await existing.save();
        return res.status(200).json({ message: `Updated ${existing.title} with the latest README from GitHub.`, project: existing });
      }
      const saved = await ProjectReadme.create(payload);
      return res.status(201).json({ message: `Successfully imported ${title} from GitHub!`, project: saved });
    } catch (dbErr) {
      const sameRepo = (p) => String(p.repoUrl || "").replace(/\/+$/, "").toLowerCase() === parsed.repoUrl.toLowerCase();
      const existing = memoryProjects.find(sameRepo);
      const saved = existing
        ? Object.assign(existing, { content, techStack: payload.techStack, repoUrl: parsed.repoUrl, updatedAt: new Date() })
        : { _id: "mem_" + Date.now(), ...payload, createdAt: new Date() };
      if (!existing) memoryProjects.unshift(saved);
      return res.status(existing ? 200 : 201).json({
        message: `Imported ${title}, but MongoDB is unavailable so it is only kept until the server restarts.`,
        project: saved,
      });
    }
  } catch (error) {
    return res.status(500).json({ message: "GitHub import failed: " + error.message });
  }
};

// Points GitHub links in the master LaTeX resume at the current name of repositories that were renamed
const syncMasterResumeRepoLinks = async (resolveRepo) => {
  const master = await MasterResume.findOne({ isDefault: true });
  if (!master || !master.latexContent) return [];

  let latex = master.latexContent;
  const fixed = [];
  const links = [...new Set(latex.match(/github\.com\/[\w.-]+\/[\w.-]+/gi) || [])];
  for (const link of links) {
    const parsed = parseGitHubRepoUrl(link);
    const info = parsed && (await resolveRepo(parsed.owner, parsed.repo));
    if (!info || info.repoUrl.toLowerCase() === parsed.repoUrl.toLowerCase()) continue;
    latex = latex.replace(new RegExp(`${escapeRegex(link)}(?![\\w.-])`, "g"), `github.com/${info.owner}/${info.repo}`);
    fixed.push(`${parsed.owner}/${parsed.repo} -> ${info.owner}/${info.repo}`);
  }

  if (fixed.length > 0) {
    master.latexContent = latex;
    await master.save();
  }
  return fixed;
};

/**
 * POST /api/knowledge/projects/github-sync
 * Re-fetches the README of every project that links to a GitHub repository, so the knowledge base
 * used for emails and resumes matches what is currently on GitHub. Renamed repositories get their
 * new URL, auto-generated taglines are refreshed from the repo description, and repo links in the
 * master resume are updated to match.
 */
const syncProjectsFromGitHub = async (_req, res) => {
  let projects;
  try {
    projects = await ProjectReadme.find({ repoUrl: { $regex: "github\\.com/", $options: "i" } });
  } catch (dbErr) {
    return res.status(503).json({ message: "MongoDB is unavailable, so there is nothing to sync. Check MONGO_URI." });
  }

  // The same repo can appear in several projects and in the resume; look each one up once
  const repoInfoCache = new Map();
  const resolveRepo = (owner, repo) => {
    const key = `${owner}/${repo}`.toLowerCase();
    if (!repoInfoCache.has(key)) repoInfoCache.set(key, fetchGitHubRepoInfo(owner, repo));
    return repoInfoCache.get(key);
  };

  const results = await Promise.all(
    projects.map(async (project) => {
      const parsed = parseGitHubRepoUrl(project.repoUrl);
      if (!parsed) return { title: project.title, status: "skipped", reason: "invalid repo URL" };

      const info = await resolveRepo(parsed.owner, parsed.repo);
      const repo = info || parsed;
      const content = await fetchGitHubReadme(repo.owner, repo.repo);
      if (!content) return { title: project.title, status: "failed", reason: `no README found at ${repo.repoUrl}` };

      const changed = [];
      if (content !== project.content) {
        project.content = content;
        project.techStack = detectTechStack(content);
        changed.push("README");
      }
      if (info && info.repoUrl !== project.repoUrl) {
        project.repoUrl = info.repoUrl;
        changed.push("repo URL");
      }
      // Taglines the user wrote by hand are kept
      const tagline = info && project.source !== "manual" ? taglineFromDescription(info.description) : "";
      if (tagline && tagline !== project.tagline) {
        project.tagline = tagline;
        changed.push("tagline");
      }
      if (changed.length === 0) return { title: project.title, status: "unchanged" };

      try {
        await project.save();
        return { title: project.title, status: "updated", changed };
      } catch (saveErr) {
        return { title: project.title, status: "failed", reason: saveErr.message };
      }
    }),
  );

  let resumeLinksFixed = [];
  try {
    resumeLinksFixed = await syncMasterResumeRepoLinks(resolveRepo);
  } catch (err) {
    console.warn("Could not update repo links in the master resume:", err.message);
  }

  const count = (status) => results.filter((r) => r.status === status).length;
  return res.status(200).json({
    message:
      `GitHub sync finished: ${count("updated")} updated, ${count("unchanged")} already current, ${count("failed")} failed.` +
      (resumeLinksFixed.length > 0 ? ` Updated renamed repo links in the master resume: ${resumeLinksFixed.join(", ")}.` : ""),
    results,
    resumeLinksFixed,
  });
};

/**
 * GET /api/knowledge/master-resume
 * Retrieves the master LaTeX resume template from MongoDB (with disk seed if empty).
 */
const getMasterResume = async (req, res) => {
  try {
    let master = null;
    try {
      master = await MasterResume.findOne({ isDefault: true });
    } catch (dbErr) {
      master = memoryMasterResume;
    }

    const clsPath = path.join(KNOWLEDGE_BASE_DIR, "kyvernitis-resume.cls");
    let diskClsContent = "";
    if (fs.existsSync(clsPath)) {
      try {
        diskClsContent = fs.readFileSync(clsPath, "utf-8");
      } catch {}
    }
    if (!diskClsContent) {
      diskClsContent = DEFAULT_CLS_CONTENT;
    }

    if (!master) {
      const resumePath = path.join(KNOWLEDGE_BASE_DIR, "resume.tex");
      let diskContent = "";
      if (fs.existsSync(resumePath)) {
        try {
          diskContent = fs.readFileSync(resumePath, "utf-8");
        } catch {}
      }
      if (!diskContent) {
        diskContent = DEFAULT_MASTER_LATEX;
      }

      const payload = {
        title: "Master ATS LaTeX Resume",
        latexContent: diskContent,
        clsContent: diskClsContent,
        isDefault: true,
        version: 1,
        notes: "Master ATS template for XeLaTeX compilation",
      };

      try {
        master = await MasterResume.create(payload);
      } catch (dbErr) {
        master = { _id: "mem_master", ...payload, updatedAt: new Date() };
        memoryMasterResume = master;
      }
    } else if (!master.clsContent || !master.clsContent.trim()) {
      // Auto-populate clsContent if previously empty
      try {
        master.clsContent = diskClsContent;
        await master.save();
      } catch (saveErr) {
        master.clsContent = diskClsContent;
      }
    }

    return res.status(200).json(master);
  } catch (error) {
    return res.status(500).json({ message: "Failed to get master resume", error: error.message });
  }
};

/**
 * POST /api/knowledge/master-resume
 * Updates the master LaTeX resume in MongoDB.
 */
const saveMasterResume = async (req, res) => {
  try {
    const { latexContent, clsContent, title, notes } = req.body;

    if (!latexContent || !latexContent.trim()) {
      return res.status(400).json({ message: "latexContent is required" });
    }

    const updateFields = {
      latexContent,
      title: title || "Master ATS LaTeX Resume",
      notes: notes || "",
    };

    if (typeof clsContent === "string" && clsContent.trim()) {
      updateFields.clsContent = clsContent;
    }

    let updated = null;
    try {
      updated = await MasterResume.findOneAndUpdate(
        { isDefault: true },
        updateFields,
        { upsert: true, returnDocument: "after" }
      );
    } catch (dbErr) {
      memoryMasterResume = {
        _id: "mem_master",
        ...updateFields,
        clsContent: updateFields.clsContent || (memoryMasterResume && memoryMasterResume.clsContent) || DEFAULT_CLS_CONTENT,
        isDefault: true,
        updatedAt: new Date(),
      };
      updated = memoryMasterResume;
    }

    return res.status(200).json({ message: "Master LaTeX resume and class saved to MongoDB!", masterResume: updated });
  } catch (error) {
    return res.status(500).json({ message: "Failed to save master resume", error: error.message });
  }
};

/**
 * POST /api/knowledge/master-resume/reset
 * Resets the master LaTeX resume in MongoDB back to default template
 */
const resetMasterResumeToDisk = async (req, res) => {
  try {
    const resumePath = path.join(KNOWLEDGE_BASE_DIR, "resume.tex");
    let defaultContent = DEFAULT_MASTER_LATEX;
    if (fs.existsSync(resumePath)) {
      try {
        defaultContent = fs.readFileSync(resumePath, "utf-8");
      } catch {}
    }

    const clsPath = path.join(KNOWLEDGE_BASE_DIR, "kyvernitis-resume.cls");
    let defaultCls = DEFAULT_CLS_CONTENT;
    if (fs.existsSync(clsPath)) {
      try {
        defaultCls = fs.readFileSync(clsPath, "utf-8");
      } catch {}
    }

    const resetFields = {
      latexContent: defaultContent,
      clsContent: defaultCls,
      title: "Master ATS LaTeX Resume (Default Reset)",
      notes: "Reset to default template on " + new Date().toLocaleString(),
    };

    let updated = null;
    try {
      updated = await MasterResume.findOneAndUpdate(
        { isDefault: true },
        resetFields,
        { upsert: true, returnDocument: "after" }
      );
    } catch (dbErr) {
      memoryMasterResume = {
        _id: "mem_master",
        ...resetFields,
        isDefault: true,
        updatedAt: new Date(),
      };
      updated = memoryMasterResume;
    }

    return res.status(200).json({ message: "Reset master resume and class to default template", masterResume: updated });
  } catch (error) {
    return res.status(500).json({ message: "Reset failed: " + error.message });
  }
};

module.exports = {
  getProjects,
  createProject,
  updateProject,
  deleteProject,
  importFromGitHub,
  syncProjectsFromGitHub,
  getMasterResume,
  saveMasterResume,
  resetMasterResumeToDisk,
};

