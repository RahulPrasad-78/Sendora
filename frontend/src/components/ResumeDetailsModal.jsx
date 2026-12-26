import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, Loader2, Plus, Save, Upload, X } from "lucide-react";
import { API } from "../api";
import { getPdfProblem, readFileAsBase64, realValue } from "../resumeUtils";

const uniqueValues = (list, field) => [...new Set(list.map((r) => realValue(r[field])).filter(Boolean))];

/**
 * Form for a resume's details. Without `resume` it uploads a new PDF; with `resume` it edits the
 * details of a saved one. Calls onSaved(resume, message) once MongoDB has the change.
 */
export default function ResumeDetailsModal({ resume = null, savedResumes, ownerToken, onClose, onSaved }) {
  const isEditing = Boolean(resume);
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({
    title: resume?.title || "",
    targetRole: realValue(resume?.targetRole),
    company: resume?.company || "",
    keySkills: (resume?.keySkills || []).join(", "),
    summary: realValue(resume?.summary),
    jobDescription: realValue(resume?.jobDescription),
  });
  const [selectedProjects, setSelectedProjects] = useState(resume?.selectedProjects || []);
  const [projectOptions, setProjectOptions] = useState(resume?.selectedProjects || []);
  const [newProject, setNewProject] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const setField = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  // Offer the Knowledge Base projects as one-click choices
  useEffect(() => {
    let isMounted = true;
    fetch(`${API}/knowledge/projects`)
      .then((res) => (res.ok ? res.json() : []))
      .then((projects) => {
        if (!isMounted || !Array.isArray(projects)) return;
        setProjectOptions((prev) => [...new Set([...prev, ...projects.map((p) => p.title).filter(Boolean)])]);
      })
      .catch(() => {}); // projects can still be typed in
    return () => {
      isMounted = false;
    };
  }, []);

  const handleFileChange = (e) => {
    const picked = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!picked) return;
    const problem = getPdfProblem(picked);
    setError(problem);
    if (problem) return;
    // Suggest the file name as the title, unless the user already typed their own
    const nameOf = (f) => (f ? f.name.replace(/\.pdf$/i, "") : "");
    setForm((prev) => (!prev.title || prev.title === nameOf(file) ? { ...prev, title: nameOf(picked) } : prev));
    setFile(picked);
  };

  const toggleProject = (name) =>
    setSelectedProjects((prev) => (prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name]));

  const addProject = () => {
    const name = newProject.trim();
    if (!name) return;
    const known = projectOptions.find((p) => p.toLowerCase() === name.toLowerCase()) || name;
    setProjectOptions((prev) => (prev.includes(known) ? prev : [...prev, known]));
    setSelectedProjects((prev) => (prev.includes(known) ? prev : [...prev, known]));
    setNewProject("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isEditing && !file) {
      setError("Choose your resume PDF first.");
      return;
    }
    setError("");
    setIsSaving(true);
    try {
      const details = { ...form, selectedProjects };
      const payload = isEditing
        ? details
        : { ...details, pdfBase64: await readFileAsBase64(file), pdfFileName: file.name };
      const res = await fetch(isEditing ? `${API}/resumes/${resume._id}/details` : `${API}/resumes/upload`, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", "x-owner-key": ownerToken },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Could not save the resume.");
      onSaved(data.data, data.message);
    } catch (err) {
      setError(err.message);
      setIsSaving(false);
    }
  };

  return (
    <div className="kb-modal-backdrop">
      <div className="kb-modal-card" role="dialog" aria-modal="true" aria-labelledby="resume-details-title">
        <div className="kb-modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <FileText size={18} style={{ color: "var(--accent-gold)" }} />
            <h3 id="resume-details-title" style={{ fontSize: "1.05rem", fontWeight: 700, color: "var(--text-main)" }}>
              {isEditing ? "Edit Resume Details" : "Upload My Own Resume"}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="kb-close-btn" aria-label="Close" disabled={isSaving}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="kb-modal-body">
          {!isEditing && (
            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <label className="btn-secondary" style={{ cursor: "pointer" }}>
                <Upload size={14} />
                {file ? "Choose a Different PDF" : "Choose PDF *"}
                <input type="file" accept="application/pdf,.pdf" style={{ display: "none" }} disabled={isSaving} onChange={handleFileChange} />
              </label>
              {file ? (
                <span style={{ fontSize: "0.82rem", color: "var(--accent-green)", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
                  <CheckCircle2 size={15} /> {file.name} ({Math.round(file.size / 1024)}KB)
                </span>
              ) : (
                <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>PDF only, up to 3MB</span>
              )}
            </div>
          )}

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="resume-title">Resume Title *</label>
            <input id="resume-title" className="form-input" required maxLength={120} placeholder="e.g. Full Stack Resume 2027" value={form.title} onChange={setField("title")} />
          </div>

          <div className="row-2col" style={{ marginBottom: 0 }}>
            <div>
              <label className="form-label" htmlFor="resume-role">Target Role</label>
              <input id="resume-role" className="form-input" list="resume-role-options" maxLength={80} placeholder="e.g. Backend Engineer" value={form.targetRole} onChange={setField("targetRole")} />
              <datalist id="resume-role-options">
                {uniqueValues(savedResumes, "targetRole").map((role) => <option key={role} value={role} />)}
              </datalist>
            </div>
            <div>
              <label className="form-label" htmlFor="resume-company">Company</label>
              <input id="resume-company" className="form-input" list="resume-company-options" maxLength={80} placeholder="Leave blank for a general resume" value={form.company} onChange={setField("company")} />
              <datalist id="resume-company-options">
                {uniqueValues(savedResumes, "company").map((company) => <option key={company} value={company} />)}
              </datalist>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="resume-skills">Key Skills (comma-separated)</label>
            <input id="resume-skills" className="form-input" placeholder="React, Node.js, MongoDB" value={form.keySkills} onChange={setField("keySkills")} />
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="resume-new-project">Projects in This Resume</label>
            {projectOptions.length > 0 && (
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "8px" }}>
                {projectOptions.map((name) => {
                  const isSelected = selectedProjects.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={isSelected}
                      className={isSelected ? "btn-primary" : "btn-secondary"}
                      style={{ width: "auto", padding: "5px 10px", fontSize: "0.76rem" }}
                      onClick={() => toggleProject(name)}
                    >
                      {isSelected ? <CheckCircle2 size={12} /> : <Plus size={12} />} {name}
                    </button>
                  );
                })}
              </div>
            )}
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                id="resume-new-project"
                className="form-input"
                maxLength={120}
                placeholder="Add another project"
                value={newProject}
                onChange={(e) => setNewProject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addProject();
                  }
                }}
              />
              <button type="button" className="btn-secondary" onClick={addProject} disabled={!newProject.trim()}>
                Add
              </button>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="resume-summary">Summary / Notes</label>
            <textarea id="resume-summary" className="form-textarea" style={{ minHeight: "70px" }} maxLength={1000} placeholder="What makes this version different? When should you use it?" value={form.summary} onChange={setField("summary")} />
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="resume-jd">Job Description {resume && resume.source !== "upload" ? "*" : "(optional)"}</label>
            <textarea
              id="resume-jd"
              className="form-textarea"
              style={{ minHeight: "90px" }}
              maxLength={10000}
              required={Boolean(resume && resume.source !== "upload")}
              placeholder="Paste the job this resume was written for. It fills in the Send Mail form when you use this resume."
              value={form.jobDescription}
              onChange={setField("jobDescription")}
            />
          </div>

          {error && (
            <div role="alert" className="banner banner-error" style={{ margin: 0 }}>
              <AlertCircle size={16} /> <span>{error}</span>
            </div>
          )}

          <div className="kb-modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={isSaving}>Cancel</button>
            <button type="submit" className="btn-primary" style={{ width: "auto" }} disabled={isSaving}>
              {isSaving ? <Loader2 size={15} className="spin" /> : isEditing ? <Save size={15} /> : <Upload size={15} />}
              {isSaving ? "Saving..." : isEditing ? "Save Details" : "Upload & Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
