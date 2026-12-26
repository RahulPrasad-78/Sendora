const express = require("express");
const router = express.Router();
const {
  getProjects,
  createProject,
  updateProject,
  deleteProject,
  importFromGitHub,
  syncProjectsFromGitHub,
  getMasterResume,
  saveMasterResume,
  resetMasterResumeToDisk,
} = require("../controllers/knowledgeController");
const { requireOwner } = require("../middleware/authMiddleware");

// Project README routes
router.get("/projects", getProjects);
router.post("/projects", requireOwner, createProject);
router.put("/projects/:id", requireOwner, updateProject);
router.delete("/projects/:id", requireOwner, deleteProject);
router.post("/projects/github-import", requireOwner, importFromGitHub);
router.post("/projects/github-sync", requireOwner, syncProjectsFromGitHub);

// Master LaTeX Resume routes (owner-only: the resume contains personal contact details)
router.get("/master-resume", requireOwner, getMasterResume);
router.post("/master-resume", requireOwner, saveMasterResume);
router.post("/master-resume/reset", requireOwner, resetMasterResumeToDisk);

module.exports = router;

