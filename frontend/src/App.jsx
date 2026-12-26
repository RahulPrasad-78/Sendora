import React, { useState, useEffect } from "react";
import { API } from "./api";
import { getPdfProblem, openResumePdf, readFileAsBase64, realValue } from "./resumeUtils";
import {
  Send,
  Sparkles,
  Mail,
  Briefcase,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldCheck,
  Inbox,
  RefreshCw,
  Paperclip,
  Eye,
  Database,
  BookOpen,
  Upload,
  Info,
} from "lucide-react";
import ResumeBuilder from "./components/ResumeBuilder";
import KnowledgeBaseManager from "./components/KnowledgeBaseManager";
import AboutPage from "./components/AboutPage";

// Recipient roles offered in the outreach form. The backend tailors the pitch to the role
// (e.g. HR gets asked to forward/refer, a team lead sees technical detail first); `hint` tells the
// user how the email will be pitched for that group.
const RECIPIENT_ROLE_GROUPS = [
  {
    label: "HR & Recruiting",
    hint: "HR / recruiter: short fit summary, then asks them to consider you or forward/refer your profile.",
    roles: [
      "HR", "HR Manager", "HR Business Partner", "HR Executive", "Recruiter", "Technical Recruiter",
      "Senior Recruiter", "Recruitment Manager", "Talent Acquisition Specialist", "Talent Acquisition Manager",
      "Campus Recruiter", "University Recruiter", "Hiring Coordinator", "People Operations", "Head of Talent",
    ],
  },
  {
    label: "Hiring & Team Leadership",
    hint: "Lead / manager: shows your most relevant technical work first, then asks for a referral or a short call.",
    roles: [
      "Hiring Manager", "Team Lead", "Tech Lead", "Engineering Manager", "Senior Engineering Manager",
      "Development Manager", "Delivery Manager", "Software Architect", "Solutions Architect",
      "Principal Engineer", "Staff Engineer",
    ],
  },
  {
    label: "Engineers (potential referrers)",
    hint: "Engineer: peer-to-peer, shows technical overlap, then asks for a referral.",
    roles: [
      "Software Engineer", "Associate Software Engineer", "Senior Software Engineer", "Software Developer",
      "SDE I", "SDE II", "SDE III", "Frontend Engineer", "Backend Engineer", "Full Stack Engineer",
      "Web Developer", "React Developer", "Node.js Developer", ".NET Developer", "Java Developer",
      "Python Developer", "Mobile Engineer", "Android Developer", "iOS Developer", "DevOps Engineer",
      "Site Reliability Engineer (SRE)", "Platform Engineer", "Cloud Engineer", "Data Engineer",
      "Data Analyst", "Data Scientist", "Machine Learning Engineer", "AI Engineer", "QA / SDET Engineer",
      "Security Engineer", "Embedded Engineer", "Support Engineer", "Database Administrator",
    ],
  },
  {
    label: "Senior Leadership",
    hint: "Leadership: very short and direct, asks to be considered or pointed to the right person.",
    roles: [
      "Founder / Co-founder", "CEO", "CTO", "VP of Engineering", "Director of Engineering",
      "Head of Engineering",
    ],
  },
  {
    label: "Product, Project & Design",
    hint: "Product / design: accessible detail, asks for a referral or intro to the hiring manager.",
    roles: [
      "Product Manager", "Technical Product Manager", "Product Owner", "Project Manager", "Program Manager",
      "Scrum Master", "Business Analyst", "UI/UX Designer", "Product Designer",
    ],
  },
];

const PROFILE_STORAGE_KEY = "sendora_sender_profile";
const DEFAULT_RESUME_STORAGE_KEY = "sendora_default_resume";

// Resume preselected on page load: the one last picked or uploaded, else the newest uploaded PDF
// (the owner's own resume), else the newest resume.
const pickDefaultResume = (list) => {
  const rememberedId = localStorage.getItem(DEFAULT_RESUME_STORAGE_KEY);
  return list.find((r) => r._id === rememberedId) || list.find((r) => r.source === "upload") || list[0];
};

const DEFAULT_PROFILE = {
  senderName: "Rahul Prasad",
  linkedin: "https://www.linkedin.com/in/rahul-prasad-/",
  github: "https://github.com/RahulPrasad-78",
  // Public link to your resume (e.g. Google Drive). Only used when no PDF is attached.
  resumeLink: "",
};

const loadSavedProfile = () => {
  try {
    return { ...DEFAULT_PROFILE, ...JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) || "{}") };
  } catch {
    return DEFAULT_PROFILE;
  }
};

// "Backend Engineer · Shopify", or "" when neither is known
const describeResume = (resume) => [realValue(resume.targetRole), resume.company].filter(Boolean).join(" · ");

// The About page has its own address (/about) so it can be linked from a resume or LinkedIn
const tabFromPath = () => (window.location.pathname.replace(/\/+$/, "") === "/about" ? "about" : "outreach");

export default function App() {
  // Navigation State: 'outreach' (Send Mail) | 'resumes' (AI Resume Builder) | 'knowledge' | 'categorizer' (Email Triage) | 'about'
  const [activeTab, setActiveTab] = useState(tabFromPath);

  const openTab = (tab) => {
    const path = tab === "about" ? "/about" : "/";
    if (window.location.pathname !== path) {
      // Remember the tab being left, so the browser's Back button returns to it
      window.history.replaceState({ tab: activeTab }, "");
      window.history.pushState({ tab }, "", path);
    }
    setActiveTab(tab);
    setStatusMessage(null);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    const onPopState = (e) => setActiveTab(e.state?.tab || tabFromPath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    document.title = activeTab === "about" ? "About Sendora: how it works" : "Sendora — Cold Outreach & ATS Resume Engine";
  }, [activeTab]);

  // --- OUTREACH STATE ---
  const [jobRequirement, setJobRequirement] = useState("");
  const [recruiterName, setRecruiterName] = useState("");
  const [recruiterEmail, setRecruiterEmail] = useState("");
  const [recipientRole, setRecipientRole] = useState("");
  // Sender profile is editable in the "Signature" drawer and remembered in this browser
  const [profile, setProfile] = useState(loadSavedProfile);
  const { senderName, linkedin, github, resumeLink } = profile;
  const updateProfile = (field, value) => setProfile((prev) => ({ ...prev, [field]: value }));
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);
  const [outreachLogs, setOutreachLogs] = useState([]);
  const [isLoadingOutreachLogs, setIsLoadingOutreachLogs] = useState(false);

  // --- RESUME ATTACHMENT & MONGODB RESUME STATE ---
  const [savedResumes, setSavedResumes] = useState([]);
  const [attachResume, setAttachResume] = useState(true);
  const [resumeMode, setResumeMode] = useState("new"); // 'new' | 'existing' | 'upload'
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [generatedNewResume, setGeneratedNewResume] = useState(null);
  const [isBuildingOutreachResume, setIsBuildingOutreachResume] = useState(false);
  // Manually uploaded PDF: { pdfFileName, pdfBase64, sizeKB, previewUrl, _id? }
  const [uploadedResume, setUploadedResume] = useState(null);
  const [isUploadingResume, setIsUploadingResume] = useState(false);

  useEffect(() => {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  }, [profile]);

  // Release the blob URL of a replaced upload preview
  useEffect(() => {
    const url = uploadedResume?.previewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [uploadedResume?.previewUrl]);

  // --- OWNER AUTHENTICATION & ACCESS CONTROL STATE ---
  const [isOwner, setIsOwner] = useState(false);
  const [ownerToken, setOwnerToken] = useState(() => localStorage.getItem("sendora_owner_token") || "");
  const [isOwnerModalOpen, setIsOwnerModalOpen] = useState(false);
  const [ownerPasscodeInput, setOwnerPasscodeInput] = useState("");
  const [ownerAuthError, setOwnerAuthError] = useState("");
  const [isCheckingPasscode, setIsCheckingPasscode] = useState(false);

  // Restricted Action Modal State (Triggered when non-owner clicks a locked action)
  const [restrictedModal, setRestrictedModal] = useState({
    isOpen: false,
    featureName: "",
    description: "",
  });

  const triggerRestrictedAlert = (featureName, description) => {
    setRestrictedModal({
      isOpen: true,
      featureName: featureName || "Owner-Only Feature",
      description: description || "This action is restricted in Viewer Mode. Recruiters and guests can try the AI email drafts, while resumes, real dispatch and database updates remain locked for the portfolio owner.",
    });
  };

  // Shared UI Banner
  const [statusMessage, setStatusMessage] = useState(null);
  const [backendDown, setBackendDown] = useState(false);
  // "connected" | "disconnected" | "not_configured" (from /api/health); anything but connected means
  // resumes, projects and history live in server memory and are lost on restart
  const [dbStatus, setDbStatus] = useState(null);

  // Fetch Outreach Logs
  const fetchOutreachLogs = async (token = ownerToken) => {
    if (!token) {
      setOutreachLogs([]);
      return;
    }
    setIsLoadingOutreachLogs(true);
    try {
      const res = await fetch(`${API}/emails`, { headers: { "x-owner-key": token } });
      if (res.ok) {
        const data = await res.json();
        setOutreachLogs(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.warn("Could not fetch outreach logs:", err);
    } finally {
      setIsLoadingOutreachLogs(false);
    }
  };

  // Fetch Saved Resumes from MongoDB. autoSelect (used on page load / login) preselects the default
  // resume; refreshes after an upload or build leave the user's current choice alone.
  const fetchSavedResumes = async (token = ownerToken, { autoSelect = false } = {}) => {
    if (!token) {
      setSavedResumes([]);
      return;
    }
    try {
      const res = await fetch(`${API}/resumes`, { headers: { "x-owner-key": token } });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : [];
        setSavedResumes(list);
        if (autoSelect && list.length > 0 && !selectedResumeId) {
          setSelectedResumeId(pickDefaultResume(list)._id);
          setResumeMode("existing"); // Auto-select existing to save time!
        }
      }
    } catch (err) {
      console.warn("Could not fetch saved resumes:", err);
    }
  };

  useEffect(() => {
    // Check backend health first — show warning if server is not running
    // Render's free tier can take ~30-60s to wake up, so retry before declaring the backend down.
    let cancelled = false;
    const checkHealth = async () => {
      for (let attempt = 0; attempt < 6 && !cancelled; attempt++) {
        try {
          const r = await fetch(`${API}/health`);
          if (r.ok) {
            setBackendDown(false);
            const health = await r.json().catch(() => ({}));
            setDbStatus(health.database || null);
            if (attempt > 0) {
              // Backend just woke up: reload data that failed while it was asleep
              fetchOutreachLogs();
              fetchSavedResumes(ownerToken, { autoSelect: true });
              checkOwnerAuth(ownerToken);
            }
            return;
          }
        } catch {
          // retry below
        }
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
      if (!cancelled) setBackendDown(true);
    };
    checkHealth();

    fetchOutreachLogs();
    fetchSavedResumes(ownerToken, { autoSelect: true });
    checkOwnerAuth(ownerToken);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const checkOwnerAuth = async (token) => {
    if (!token) {
      setIsOwner(false);
      return;
    }
    try {
      const res = await fetch(`${API}/auth/status`, {
        headers: { "x-owner-key": token },
      });
      if (res.ok) {
        const data = await res.json();
        setIsOwner(Boolean(data.isOwner));
        if (!data.isOwner) {
          // Expired or invalid token: drop it so the user can re-verify
          localStorage.removeItem("sendora_owner_token");
          setOwnerToken("");
        }
      } else {
        setIsOwner(false);
      }
    } catch {
      setIsOwner(false);
    }
  };

  const handleVerifyOwner = async (e) => {
    e.preventDefault();
    if (!ownerPasscodeInput.trim()) return;

    setIsCheckingPasscode(true);
    setOwnerAuthError("");

    try {
      const res = await fetch(`${API}/auth/verify-owner`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode: ownerPasscodeInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Invalid passcode.");
      }

      const token = data.token;
      setOwnerToken(token);
      localStorage.setItem("sendora_owner_token", token);
      setIsOwner(true);
      fetchOutreachLogs(token);
      fetchSavedResumes(token, { autoSelect: true });
      setIsOwnerModalOpen(false);
      setOwnerPasscodeInput("");
      setStatusMessage({
        type: "success",
        text: "👑 Owner Mode activated! Nodemailer email dispatch and MongoDB knowledge updates are now unlocked.",
      });
    } catch (err) {
      setOwnerAuthError(err.message);
    } finally {
      setIsCheckingPasscode(false);
    }
  };

  const handleOwnerLogout = () => {
    localStorage.removeItem("sendora_owner_token");
    setOwnerToken("");
    setIsOwner(false);
    setStatusMessage({
      type: "success",
      text: "🔒 Switched to Viewer Mode. Sensitive dispatch and database actions locked.",
    });
  };

  // Build tailored resume immediately inside Outreach
  const handleBuildOutreachResumeNow = async () => {
    if (!isOwner) {
      triggerRestrictedAlert(
        "Build Tailored Resume",
        "Tailored resumes are built from the owner's real resume and contact details, so generating them is reserved for the owner."
      );
      return;
    }
    if (!jobRequirement.trim()) {
      setStatusMessage({ type: "error", text: "Please paste the Job Requirement description first." });
      return;
    }

    setIsBuildingOutreachResume(true);
    try {
      const res = await fetch(`${API}/resumes/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-owner-key": ownerToken,
        },
        body: JSON.stringify({ jobDescription: jobRequirement }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || "Failed to generate tailored resume");

      setGeneratedNewResume(data.data);
      if (data.isQuotaExceeded || data.aiErrorMessage) {
        setStatusMessage({
          type: "warning",
          text: `⚠️ ${data.aiErrorMessage || "Google Gemini API daily quota exceeded! Compiled and attached master base resume fallback."}`,
        });
      } else {
        setStatusMessage({
          type: "success",
          text: `✨ Tailored resume "${data.data.title}" compiled and attached for this email!`,
        });
      }
      fetchSavedResumes();
    } catch (err) {
      setStatusMessage({ type: "error", text: `Error tailoring resume: ${err.message}` });
    } finally {
      setIsBuildingOutreachResume(false);
    }
  };

  // Manual PDF upload: kept in memory so it can be attached right away, and saved to MongoDB
  // (owner only) so it also shows up under "Select Existing" for later emails.
  const handleResumeFileChange = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;

    const problem = getPdfProblem(file);
    if (problem) {
      setStatusMessage({ type: "error", text: problem });
      return;
    }

    setIsUploadingResume(true);
    try {
      const pdfBase64 = await readFileAsBase64(file);
      const upload = {
        pdfFileName: file.name,
        pdfBase64,
        sizeKB: Math.round(file.size / 1024),
        previewUrl: URL.createObjectURL(file),
      };
      setUploadedResume(upload);

      if (!isOwner) {
        setStatusMessage({
          type: "success",
          text: `📎 "${file.name}" is ready to attach. Unlock Owner Mode to save it to MongoDB for next time.`,
        });
        return;
      }

      const res = await fetch(`${API}/resumes/upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-owner-key": ownerToken },
        body: JSON.stringify({ pdfBase64, pdfFileName: file.name }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.data) {
        setUploadedResume({ ...upload, _id: data.data._id });
        localStorage.setItem(DEFAULT_RESUME_STORAGE_KEY, data.data._id);
        fetchSavedResumes();
        setStatusMessage({
          type: "success",
          text: `📎 "${file.name}" will be attached and is saved to your resume library. It'll be preselected next time.`,
        });
      } else {
        setStatusMessage({
          type: "warning",
          text: `📎 "${file.name}" will be attached to this email. ${data.message || "It could not be saved to MongoDB for later."}`,
        });
      }
    } catch (err) {
      setStatusMessage({ type: "error", text: `Could not load the PDF: ${err.message}` });
    } finally {
      setIsUploadingResume(false);
    }
  };

  const handleOpenPdf = async (id) => {
    try {
      await openResumePdf(id, ownerToken);
    } catch (err) {
      setStatusMessage({ type: "error", text: err.message });
    }
  };

  // Name of the PDF that will be attached, for the preview panel
  const attachmentLabel = !attachResume
    ? ""
    : resumeMode === "existing"
      ? savedResumes.find((r) => r._id === selectedResumeId)?.pdfFileName || savedResumes.find((r) => r._id === selectedResumeId)?.title || ""
      : resumeMode === "upload"
        ? uploadedResume?.pdfFileName || ""
        : generatedNewResume?.pdfFileName || "Tailored resume for this JD (built on send)";

  // Switch from ResumeBuilder to Outreach with a resume selected
  const handleApplyResumeFromBuilder = (resume) => {
    setActiveTab("outreach");
    setAttachResume(true);
    setResumeMode("existing");
    setSelectedResumeId(resume._id);
    if (!jobRequirement.trim() && realValue(resume.jobDescription)) {
      setJobRequirement(resume.jobDescription);
    }
    setStatusMessage({
      type: "success",
      text: `📎 Attached "${resume.title}" from MongoDB to your outreach email!`,
    });
    window.scrollTo({ top: 120, behavior: "smooth" });
  };

  // --- OUTREACH HANDLERS ---
  const handleGenerateEmail = async (e) => {
    e.preventDefault();
    if (!jobRequirement.trim()) {
      setStatusMessage({ type: "error", text: "Please enter the Job Requirement details first." });
      return;
    }

    setIsGenerating(true);
    setStatusMessage(null);

    try {
      const res = await fetch(`${API}/emails/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobRequirement,
          recruiterName,
          recipientRole,
          attachResume,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to generate email");

      setSubject(data.subject || "");
      setBody(data.body || "");
      if (data.isQuotaExceeded || data.aiErrorMessage) {
        setStatusMessage({
          type: "warning",
          text: `⚠️ ${data.aiErrorMessage || "Google Gemini API daily quota limit exceeded! Loaded default email fallback."}`,
        });
      } else if (data.reviewNotes && data.reviewNotes.length > 0) {
        setStatusMessage({
          type: "warning",
          text: `Draft ready, but check it before sending: ${data.reviewNotes.join(" ")}`,
        });
      } else {
        setStatusMessage({
          type: "success",
          text: `✨ Draft written${recipientRole ? ` for a ${recipientRole}` : ""}. Review it, edit anything you like, then send.`,
        });
      }
    } catch (err) {
      setStatusMessage({ type: "error", text: `Generation error: ${err.message}` });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSendEmail = async (e) => {
    e.preventDefault();

    // Intercept if in Viewer Mode
    if (!isOwner) {
      triggerRestrictedAlert(
        "Send Email via Nodemailer",
        "Direct SMTP email dispatch via Nodemailer is disabled in Viewer Mode to protect the author's Gmail credentials and quota. You can still generate personalized AI emails, review subject lines, and preview the full message body."
      );
      return;
    }

    if (!recruiterEmail.trim()) {
      setStatusMessage({ type: "error", text: "Recipient Email address is required to send." });
      return;
    }
    if (!subject.trim() || !body.trim()) {
      setStatusMessage({ type: "error", text: "Please generate or enter an email Subject and Body." });
      return;
    }
    if (attachResume && resumeMode === "upload" && !uploadedResume) {
      setStatusMessage({ type: "error", text: "Choose a PDF to upload, or untick the resume attachment." });
      return;
    }
    if (attachResume && resumeMode === "existing" && !selectedResumeId) {
      setStatusMessage({ type: "error", text: "Select a saved resume, or untick the resume attachment." });
      return;
    }

    setIsSending(true);
    setStatusMessage(null);

    try {
      const res = await fetch(`${API}/emails/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-owner-key": ownerToken,
        },
        body: JSON.stringify({
          recruiterName,
          recruiterEmail: recruiterEmail.trim(),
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
          selectedResumeId: resumeMode === "existing" ? selectedResumeId : null,
          uploadedResume:
            resumeMode === "upload" && uploadedResume
              ? { pdfFileName: uploadedResume.pdfFileName, pdfBase64: uploadedResume.pdfBase64, _id: uploadedResume._id }
              : null,
          newResumeData: resumeMode === "new" ? generatedNewResume : null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to send email");

      setStatusMessage({
        type: "success",
        text: `🚀 Sent to ${recruiterEmail.trim()}${data.attachedResume ? ` with "${data.attachedResume}" attached` : ""}.`,
      });
      fetchOutreachLogs();
      fetchSavedResumes();
    } catch (err) {
      setStatusMessage({ type: "error", text: `Dispatch error: ${err.message}` });
    } finally {
      setIsSending(false);
    }
  };



  return (
    <div className="app-wrapper">
      {/* Top Header */}
      <header className="app-header">
        <div className="brand-section">
          <div className="brand-icon">
            <Sparkles size={24} />
          </div>
          <div>
            <h1 className="brand-title">Sendora</h1>
            <p className="brand-tagline">Cold Email Outreach &amp; ATS Resume Engine</p>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="tab-navigation">
          <button
            type="button"
            className={`nav-tab ${activeTab === "outreach" ? "active" : ""}`}
            onClick={() => openTab("outreach")}
          >
            <Send size={15} />
            <span>Send Mail &amp; Outreach</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "resumes" ? "active" : ""}`}
            onClick={() => openTab("resumes")}
          >
            <FileText size={15} />
            <span>AI Resume Builder</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "knowledge" ? "active" : ""}`}
            onClick={() => openTab("knowledge")}
          >
            <Database size={15} />
            <span>Knowledge Base</span>
          </button>
          <button
            type="button"
            className={`nav-tab nav-tab-with-sub ${activeTab === "categorizer" ? "active" : ""}`}
            onClick={() => openTab("categorizer")}
          >
            <Inbox size={15} />
            <span className="tab-text-group">
              <span className="tab-main-label">Email Categorizer</span>
              <span className="tab-sub-badge">Coming Soon</span>
            </span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "about" ? "active" : ""}`}
            onClick={() => openTab("about")}
          >
            <Info size={15} />
            <span>About</span>
          </button>
        </div>

        <div className="header-status">
          {/* Owner Mode Toggle Button */}
          {isOwner ? (
            <button
              type="button"
              className="owner-badge-btn owner-badge-active"
              onClick={handleOwnerLogout}
              title="Click to lock and switch back to Viewer Mode"
            >
              <ShieldCheck size={14} />
              <span>Owner Mode: Active</span>
              <span style={{ fontSize: "0.7rem", opacity: 0.8 }}>(Lock)</span>
            </button>
          ) : (
            <button
              type="button"
              className="owner-badge-btn owner-badge-guest"
              onClick={() => {
                setOwnerAuthError("");
                setIsOwnerModalOpen(true);
              }}
              title="Click to enter Owner Passcode and unlock email dispatch & database editing"
            >
              <span>🔒 Viewer Mode</span>
              <span style={{ fontSize: "0.72rem", textDecoration: "underline", opacity: 0.9 }}>Owner Login</span>
            </button>
          )}

          <span className="status-badge" title={backendDown ? "The backend API is not responding" : dbStatus && dbStatus !== "connected" ? "MongoDB is not connected; data is kept in server memory only" : "Backend and database are connected"}>
            <span className="status-dot" style={backendDown ? { background: "var(--accent-crimson)" } : dbStatus && dbStatus !== "connected" ? { background: "var(--accent-gold)" } : undefined}></span>
            {backendDown ? "Backend Offline" : dbStatus && dbStatus !== "connected" ? "In-Memory Mode" : "System Ready"}
          </span>
        </div>
      </header>

      {/* Global Banner */}
      {statusMessage && (
        <div className={`banner ${statusMessage.type === "success" ? "banner-success" : statusMessage.type === "warning" ? "banner-warning" : "banner-error"}`}>
          {statusMessage.type === "success" ? <CheckCircle2 size={20} /> : <AlertCircle size={20} />}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Backend Down Warning (the About page works without the backend) */}
      {backendDown && activeTab !== "about" && (
        <div className="banner banner-error" style={{ justifyContent: "center", fontWeight: 600, fontSize: "0.95rem" }}>
          <AlertCircle size={20} />
          <span>
            ⚠️ Backend server is not running.&nbsp;
            Open a terminal in the <strong>Sendora</strong> root folder and run:&nbsp;
            <code style={{ background: "#18181B", color: "#FAF8F5", padding: "2px 8px", borderRadius: "4px", fontFamily: "monospace" }}>npm run dev</code>
          </span>
        </div>
      )}

      {/* Database Offline Warning: saves silently fall back to server memory */}
      {!backendDown && activeTab !== "about" && dbStatus && dbStatus !== "connected" && (
        <div className="banner banner-warning">
          <AlertCircle size={20} />
          <span>
            {dbStatus === "not_configured"
              ? "MONGO_URI is not set on the server, so "
              : "The server can't reach MongoDB, so "}
            resumes, projects and email history are kept in memory only and will be lost when the backend restarts.
            {dbStatus === "disconnected" && " Check MONGO_URI and that your IP address is allowed under Network Access in MongoDB Atlas."}
          </span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: EMAIL CATEGORIZER — COMING SOON                                    */}
      {/* ========================================================================= */}
      {activeTab === "categorizer" && (
        <div className="classic-coming-soon-container">
          <div className="classic-coming-soon-card">
            <span className="coming-soon-eyebrow">Future Work</span>
            <h2 className="coming-soon-heading">Email Categorizer &amp; Smart Triage</h2>
            <p className="coming-soon-text">
              Inbound recruiter message classification, priority scheduling (P1 to P5), assessment deadline extraction, and automated one-click polite response drafting are currently in development for a future release.
            </p>

            <div className="coming-soon-features-grid">
              <div className="coming-soon-feature-item">
                <div className="feature-item-num">01</div>
                <div className="feature-item-title">Priority Triage</div>
                <div className="feature-item-desc">
                  Classifies inbound messages from interview invites to offers with urgency scoring.
                </div>
              </div>
              <div className="coming-soon-feature-item">
                <div className="feature-item-num">02</div>
                <div className="feature-item-title">Deadline Extractor</div>
                <div className="feature-item-desc">
                  Detects assessment deadlines and virtual interview scheduling calendar links.
                </div>
              </div>
              <div className="coming-soon-feature-item">
                <div className="feature-item-num">03</div>
                <div className="feature-item-title">Polite Smart Replies</div>
                <div className="feature-item-desc">
                  Drafts context-aware professional responses and calendar confirmations in one click.
                </div>
              </div>
            </div>

            <div style={{ marginTop: "32px" }}>
              <button
                type="button"
                className="btn-primary"
                style={{ maxWidth: "300px", margin: "0 auto" }}
                onClick={() => setActiveTab("outreach")}
              >
                <Send size={15} />
                Return to Send Mail &amp; Outreach
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: COLD OUTREACH STUDIO */}
      {/* ========================================================================= */}
      {activeTab === "outreach" && (
        <>
          <div className="main-grid">
            {/* Left Column: Job Description & Details */}
            <div className="glass-card">
              <h2 className="card-title">
                <div className="card-title-left">
                  <Briefcase className="card-title-icon" size={22} />
                  1. Outreach Details & Requirements
                </div>
              </h2>

              <form onSubmit={handleGenerateEmail}>
                <div className="row-2col">
                  <div className="form-group">
                    <label className="form-label">Recipient Name</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Sarah Connor / Hiring Manager"
                      value={recruiterName}
                      onChange={(e) => setRecruiterName(e.target.value)}
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Recipient Email *</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="e.g. recruiter@company.com"
                      required
                      value={recruiterEmail}
                      onChange={(e) => setRecruiterEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Recipient Role (optional)</label>
                  <select
                    className="form-select"
                    value={recipientRole}
                    onChange={(e) => setRecipientRole(e.target.value)}
                  >
                    <option value="">Not specified</option>
                    {RECIPIENT_ROLE_GROUPS.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.roles.map((role) => (
                          <option key={role} value={role}>{role}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: "6px" }}>
                    {RECIPIENT_ROLE_GROUPS.find((group) => group.roles.includes(recipientRole))?.hint ||
                      "Leave blank if you don't know their role. The email will work for HR or engineering readers."}
                  </p>
                </div>

                <div className="form-group">
                  <label className="form-label">Job Requirement / Description *</label>
                  <textarea
                    className="form-textarea"
                    placeholder="Paste the job description, required skills, or key responsibilities here..."
                    required
                    value={jobRequirement}
                    onChange={(e) => {
                      setJobRequirement(e.target.value);
                      // A resume built for the previous JD no longer matches
                      if (generatedNewResume) setGeneratedNewResume(null);
                    }}
                  />
                </div>

                {/* Resume Attachment Option */}
                <div className="resume-attach-panel">
                  <label className="resume-checkbox-label">
                    <input
                      type="checkbox"
                      className="resume-checkbox"
                      checked={attachResume}
                      onChange={(e) => setAttachResume(e.target.checked)}
                    />
                    <Paperclip size={18} color="var(--primary)" />
                    Attach Tailored Resume to Email (PDF)
                  </label>

                  {attachResume && (
                    <div className="resume-mode-selector">
                      <div className="radio-row">
                        <label
                          className={`radio-option ${resumeMode === "new" ? "selected" : ""}`}
                          onClick={() => setResumeMode("new")}
                        >
                          <input
                            type="radio"
                            name="resumeMode"
                            checked={resumeMode === "new"}
                            onChange={() => setResumeMode("new")}
                          />
                          <span>⚡ Build New Resume for this JD</span>
                        </label>
                        <label
                          className={`radio-option ${resumeMode === "existing" ? "selected" : ""}`}
                          onClick={() => setResumeMode("existing")}
                        >
                          <input
                            type="radio"
                            name="resumeMode"
                            checked={resumeMode === "existing"}
                            onChange={() => setResumeMode("existing")}
                          />
                          <span>📂 Select Existing from MongoDB ({savedResumes.length})</span>
                        </label>
                        <label
                          className={`radio-option ${resumeMode === "upload" ? "selected" : ""}`}
                          onClick={() => setResumeMode("upload")}
                        >
                          <input
                            type="radio"
                            name="resumeMode"
                            checked={resumeMode === "upload"}
                            onChange={() => setResumeMode("upload")}
                          />
                          <span>📤 Upload My Own PDF</span>
                        </label>
                      </div>

                      {resumeMode === "upload" && (
                        <div className="resume-mode-subpanel">
                          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "8px" }}>
                            Attach a resume PDF from your computer (max 3MB). In Owner Mode it's also saved to MongoDB, so you can pick it under "Select Existing" next time. To add a role, skills and projects, upload it in the AI Resume Builder tab.
                          </p>
                          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                            <label
                              className="btn-secondary"
                              style={{ fontSize: "0.8rem", padding: "6px 12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}
                            >
                              {isUploadingResume ? <Loader2 className="spin" size={14} /> : <Upload size={14} />}
                              {uploadedResume ? "Choose a Different PDF" : "Choose PDF"}
                              <input
                                type="file"
                                accept="application/pdf,.pdf"
                                style={{ display: "none" }}
                                disabled={isUploadingResume}
                                onChange={handleResumeFileChange}
                              />
                            </label>
                            {uploadedResume && (
                              <span style={{ fontSize: "0.8rem", color: "var(--accent-green)", fontWeight: "600", display: "flex", alignItems: "center", gap: "6px" }}>
                                <CheckCircle2 size={15} /> {uploadedResume.pdfFileName} ({uploadedResume.sizeKB}KB)
                                <a
                                  href={uploadedResume.previewUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{ color: "var(--text-main)", fontWeight: "700", textDecoration: "underline", marginLeft: "4px" }}
                                >
                                  View PDF
                                </a>
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {resumeMode === "new" && (
                        <div className="resume-mode-subpanel">
                          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "8px" }}>
                            Gemini AI analyzes this JD, tailors matching projects from your knowledge base, compiles with XeLaTeX, saves to MongoDB, and attaches the PDF.
                          </p>
                          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ fontSize: "0.8rem", padding: "6px 12px" }}
                              disabled={isBuildingOutreachResume || !jobRequirement.trim()}
                              onClick={handleBuildOutreachResumeNow}
                            >
                              {isBuildingOutreachResume ? (
                                <>
                                  <Loader2 className="spin" size={14} /> Building XeLaTeX Resume...
                                </>
                              ) : (
                                <>
                                  <FileText size={14} /> Preview &amp; Build Resume Now
                                </>
                              )}
                            </button>
                            {generatedNewResume && (
                              <span style={{ fontSize: "0.8rem", color: "var(--accent-green)", fontWeight: "600", display: "flex", alignItems: "center", gap: "6px" }}>
                                <CheckCircle2 size={15} /> Ready: "{generatedNewResume.title}"
                                {generatedNewResume._id && !generatedNewResume._id.startsWith("mem_") && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPdf(generatedNewResume._id)}
                                    style={{ background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer", color: "var(--text-main)", fontWeight: "700", textDecoration: "underline", marginLeft: "4px" }}
                                  >
                                    View PDF
                                  </button>
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {resumeMode === "existing" && (
                        <div className="resume-mode-subpanel">
                          {savedResumes.length === 0 ? (
                            <p style={{ fontSize: "0.82rem", color: "var(--accent-gold)" }}>
                              ⚠️ No saved resumes found in MongoDB. You can generate a new one with "Build New Resume" or use the Resume Builder tab.
                            </p>
                          ) : (
                            <div>
                              <label className="form-label" style={{ fontSize: "0.78rem" }}>
                                Select Saved Resume from MongoDB:
                              </label>
                              <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                                <select
                                  className="form-select"
                                  style={{ flex: 1, minWidth: "220px" }}
                                  value={selectedResumeId}
                                  onChange={(e) => {
                                    setSelectedResumeId(e.target.value);
                                    localStorage.setItem(DEFAULT_RESUME_STORAGE_KEY, e.target.value);
                                  }}
                                >
                                  {!selectedResumeId && <option value="">Choose a resume...</option>}
                                  {savedResumes.map((r) => (
                                    <option key={r._id} value={r._id}>
                                      {[r.title, describeResume(r), r.source === "upload" ? "Uploaded PDF" : ""].filter(Boolean).join(" | ")}
                                    </option>
                                  ))}
                                </select>
                                {selectedResumeId && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPdf(selectedResumeId)}
                                    className="btn-secondary"
                                    style={{ fontSize: "0.8rem", padding: "8px 12px", display: "inline-flex", alignItems: "center", gap: "6px" }}
                                  >
                                    <Eye size={14} /> View PDF
                                  </button>
                                )}
                              </div>
                              <p style={{ fontSize: "0.76rem", color: "var(--text-subtle)", marginTop: "6px" }}>
                                Your pick is remembered and preselected next time.
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Sender profile used for the email signature */}
                <div className="profile-panel">
                  <div className="profile-panel-header" onClick={() => setShowProfileDrawer(!showProfileDrawer)}>
                    <span className="profile-panel-title">
                      <ShieldCheck size={16} />
                      Your Signature Details (saved in this browser)
                    </span>
                    {showProfileDrawer ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </div>

                  {showProfileDrawer && (
                    <div className="profile-grid">
                      <div>
                        <label className="form-label">Your Full Name</label>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="Your full name"
                          value={senderName}
                          onChange={(e) => updateProfile("senderName", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="form-label">LinkedIn Profile URL</label>
                        <input
                          type="url"
                          className="form-input"
                          placeholder="https://linkedin.com/in/your-profile"
                          value={linkedin}
                          onChange={(e) => updateProfile("linkedin", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="form-label">GitHub Profile URL</label>
                        <input
                          type="url"
                          className="form-input"
                          placeholder="https://github.com/your-username"
                          value={github}
                          onChange={(e) => updateProfile("github", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="form-label">Resume Link (used only when no PDF is attached)</label>
                        <input
                          type="url"
                          className="form-input"
                          placeholder="https://drive.google.com/..."
                          value={resumeLink}
                          onChange={(e) => updateProfile("resumeLink", e.target.value)}
                        />
                      </div>
                      <div style={{ gridColumn: "1 / -1", textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ fontSize: "0.76rem", padding: "5px 10px" }}
                          onClick={() => setProfile(DEFAULT_PROFILE)}
                        >
                          Reset to defaults
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <button type="submit" className="btn-primary" disabled={isGenerating}>
                  {isGenerating ? (
                    <>
                      <Loader2 className="spin" size={20} />
                      Framing Email with AI...
                    </>
                  ) : (
                    <>
                      <Sparkles size={20} />
                      Generate AI Email
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Right Column: AI Output & Nodemailer Dispatcher */}
            <div className="glass-card">
              <h2 className="card-title">
                <div className="card-title-left">
                  <Mail className="card-title-icon" size={22} />
                  2. Email Preview & Nodemailer Dispatch
                </div>
              </h2>

              <form onSubmit={handleSendEmail}>
                <div className="form-group">
                  <label className="form-label">Email Subject</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Subject will be generated by AI or typed here..."
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Email Body</label>
                  <textarea
                    className="form-textarea"
                    style={{ minHeight: "180px" }}
                    placeholder="AI generated email body will appear here. You can edit it before sending."
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                  />
                </div>

                {/* Signature preview: mirrors what the backend appends on send */}
                <div className="regards-preview-box">
                  <div className="regards-preview-title">
                    <span>Signature (added automatically when sent)</span>
                  </div>
                  <div className="regards-signature-content">
                    <p style={{ margin: "0 0 2px 0", fontSize: "0.88rem", color: "var(--text-main)" }}>
                      Best regards,
                    </p>
                    <p style={{ margin: "0 0 2px 0", fontSize: "0.88rem", color: "var(--text-main)" }}>
                      {senderName}
                    </p>
                    <div className="regards-signature-links">
                      {[
                        { label: "LinkedIn", url: linkedin },
                        { label: "GitHub", url: github },
                        { label: "Resume", url: attachResume ? "" : resumeLink },
                      ]
                        .filter((link) => link.url)
                        .map((link, i) => (
                          <span key={link.label}>
                            {i > 0 && <span style={{ color: "var(--text-subtle)", marginRight: "6px" }}>|</span>}
                            <a href={link.url} target="_blank" rel="noreferrer">{link.label}</a>
                          </span>
                        ))}
                    </div>
                  </div>
                  {attachResume && (
                    <div className="regards-signature-attachment">
                      <Paperclip size={13} style={{ verticalAlign: "-2px", marginRight: "4px" }} />
                      {attachmentLabel || (resumeMode === "upload" ? "No PDF chosen yet" : "No resume selected yet")}
                    </div>
                  )}
                </div>

                <div style={{ marginTop: "18px" }}>
                  <button
                    type="submit"
                    className="btn-primary btn-emerald"
                    disabled={isSending || !subject.trim() || !body.trim()}
                  >
                    {isSending ? (
                      <>
                        <Loader2 className="spin" size={20} />
                        Sending via Nodemailer...
                      </>
                    ) : (
                      <>
                        <Send size={20} />
                        Send Email via Nodemailer
                        {!isOwner && <span className="btn-restricted-tag">🔒 Owner Only</span>}
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Outreach History Section */}
          <section className="glass-card" style={{ marginTop: "10px" }}>
            <div className="card-title">
              <div className="card-title-left">
                <Clock className="card-title-icon" size={22} />
                Sent Outreach History ({outreachLogs.length})
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => fetchOutreachLogs()}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            </div>

            {isLoadingOutreachLogs ? (
              <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "20px 0", color: "var(--text-muted)" }}>
                <Loader2 className="spin" size={18} /> Loading history...
              </div>
            ) : outreachLogs.length === 0 ? (
              <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", padding: "16px 0" }}>
                No outreach emails sent yet. Generate and send an outreach email above to track it here!
              </p>
            ) : (
              <div className="logs-table-wrapper">
                <table className="logs-table">
                  <thead>
                    <tr>
                      <th>Recipient</th>
                      <th>Email</th>
                      <th>Subject</th>
                      <th>Resume Attached</th>
                      <th>Status</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outreachLogs.map((log, idx) => (
                      <tr key={log._id || idx}>
                        <td style={{ fontWeight: "700", color: "var(--text-main)" }}>
                          {log.recruiterName || "Hiring Manager"}
                          {log.recipientRole && (
                            <div style={{ fontSize: "0.74rem", fontWeight: 500, color: "var(--text-muted)" }}>{log.recipientRole}</div>
                          )}
                        </td>
                        <td>{log.recruiterEmail}</td>
                        <td style={{ maxWidth: "340px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {log.subject}
                        </td>
                        <td>
                          {log.attachedResumeTitle ? (
                            <span className="project-tag" style={{ fontSize: "0.72rem" }}>
                              📎 {log.attachedResumeTitle}
                            </span>
                          ) : (
                            <span style={{ color: "var(--text-subtle)", fontSize: "0.76rem" }}>None</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge-status ${log.status === "Success" ? "badge-success" : "badge-failed"}`}>
                            {log.status}
                          </span>
                        </td>
                        <td style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          {log.sentAt ? new Date(log.sentAt).toLocaleString() : "Just now"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: AI RESUME BUILDER & MONGODB STORAGE */}
      {/* ========================================================================= */}
      {activeTab === "resumes" && (
        <ResumeBuilder
          savedResumes={savedResumes}
          onRefreshResumes={() => fetchSavedResumes()}
          onApplyInSendMail={handleApplyResumeFromBuilder}
          setStatusMessage={setStatusMessage}
          isOwner={isOwner}
          ownerToken={ownerToken}
          triggerRestrictedAlert={triggerRestrictedAlert}
        />
      )}

      {/* ========================================================================= */}
      {/* TAB 3: DYNAMIC KNOWLEDGE BASE (PROJECT READMES & MASTER RESUME) */}
      {/* ========================================================================= */}
      {activeTab === "knowledge" && (
        <KnowledgeBaseManager
          isOwner={isOwner}
          ownerToken={ownerToken}
          triggerRestrictedAlert={triggerRestrictedAlert}
        />
      )}

      {/* ========================================================================= */}
      {/* TAB 4: ABOUT THE PROJECT                                                 */}
      {/* ========================================================================= */}
      {activeTab === "about" && <AboutPage onTryIt={() => openTab("outreach")} />}

      {/* ========================================================================= */}
      {/* GLOBAL FOOTER WITH ABOUT & SYSTEM OVERVIEW LINK                          */}
      {/* ========================================================================= */}
      <footer className="app-footer">
        <div className="footer-left">
          <Sparkles size={20} color="var(--accent-gold)" />
          <div>
            <span className="footer-brand">Sendora</span>
            <span className="footer-desc"> — Automated Cold Outreach &amp; Tailored ATS Resume Platform</span>
          </div>
        </div>
        <div className="footer-right">
          <a
            href="/about"
            className="about-artifact-link"
            onClick={(e) => {
              e.preventDefault();
              openTab("about");
            }}
          >
            <BookOpen size={15} />
            <span>About This Project</span>
          </a>
        </div>
      </footer>

      {/* ========================================================================= */}
      {/* COLORFUL RESTRICTED ACTION ALERT MODAL                                    */}
      {/* ========================================================================= */}
      {restrictedModal.isOpen && (
        <div className="restricted-overlay" onClick={() => setRestrictedModal({ isOpen: false, featureName: "", description: "" })}>
          <div className="restricted-card" onClick={(e) => e.stopPropagation()}>
            <div className="restricted-header">
              <div className="restricted-icon-box">
                <AlertCircle size={24} />
              </div>
              <div className="restricted-title-wrap">
                <span className="restricted-subtitle">Portfolio Viewer Mode</span>
                <h3>Action Reserved for Project Owner</h3>
              </div>
            </div>
            <div className="restricted-body">
              <p>{restrictedModal.description}</p>
              <div className="restricted-feature-box">
                🔒 <strong>Restricted:</strong> {restrictedModal.featureName}
              </div>
              <p style={{ marginTop: "12px", fontSize: "0.85rem", color: "var(--text-subtle)" }}>
                You are currently browsing the live deployment in <strong>Viewer Mode</strong>. Feel free to try the AI email drafts and explore the projects and architecture diagrams!
              </p>
            </div>
            <div className="restricted-footer">
              <button
                type="button"
                className="restricted-dismiss-btn"
                onClick={() => setRestrictedModal({ isOpen: false, featureName: "", description: "" })}
              >
                Close
              </button>
              <a
                href="/about"
                className="restricted-about-btn"
                onClick={(e) => {
                  e.preventDefault();
                  setRestrictedModal({ isOpen: false, featureName: "", description: "" });
                  openTab("about");
                }}
              >
                <BookOpen size={16} />
                <span>Learn How Sendora Works</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* OWNER PASSCODE VERIFICATION MODAL                                        */}
      {/* ========================================================================= */}
      {isOwnerModalOpen && (
        <div className="restricted-overlay" onClick={() => setIsOwnerModalOpen(false)}>
          <div className="restricted-card owner-login-card" onClick={(e) => e.stopPropagation()}>
            <div className="restricted-header">
              <div className="restricted-icon-box" style={{ background: "#EEF2FF", borderColor: "#C7D2FE", color: "#4338CA" }}>
                <ShieldCheck size={24} />
              </div>
              <div className="restricted-title-wrap">
                <span className="restricted-subtitle" style={{ color: "#4338CA" }}>Owner Authentication</span>
                <h3>Unlock Full Platform Access</h3>
              </div>
            </div>
            <form onSubmit={handleVerifyOwner}>
              <div className="restricted-body">
                <p style={{ fontSize: "0.88rem", color: "var(--text-muted)", marginBottom: "10px" }}>
                  Enter your owner secret passcode to enable live Nodemailer dispatching and MongoDB database modifications.
                </p>
                <label className="form-label" style={{ fontSize: "0.82rem" }}>Owner Passcode</label>
                <input
                  type="password"
                  className="owner-login-input"
                  placeholder="Enter passcode..."
                  value={ownerPasscodeInput}
                  onChange={(e) => setOwnerPasscodeInput(e.target.value)}
                  autoFocus
                />
                {ownerAuthError && (
                  <div style={{ marginTop: "8px", fontSize: "0.82rem", color: "var(--accent-crimson)", display: "flex", alignItems: "center", gap: "5px" }}>
                    <AlertCircle size={14} />
                    <span>{ownerAuthError}</span>
                  </div>
                )}
              </div>
              <div className="restricted-footer">
                <button
                  type="button"
                  className="restricted-dismiss-btn"
                  onClick={() => setIsOwnerModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="restricted-about-btn"
                  disabled={isCheckingPasscode || !ownerPasscodeInput.trim()}
                >
                  {isCheckingPasscode ? "Verifying..." : "Unlock Access"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
