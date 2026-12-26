const express = require("express");
const {
  generateResume,
  getResumes,
  getResumeById,
  downloadResumePdf,
  deleteResume,
  getResumeStatus,
  updateAndRecompileResume,
  updateResumeDetails,
  uploadResumePdf,
} = require("../controllers/resumeController");
const { requireOwner } = require("../middleware/authMiddleware");
const { aiLimiter } = require("../middleware/rateLimiters");

const router = express.Router();

// Only tool status is public. Resumes hold the owner's contact details, and generating one
// spends Gemini quota and CPU, so everything below is owner-only.
router.get("/status", getResumeStatus);
router.use(requireOwner);

router.post("/generate", aiLimiter, generateResume);
router.post("/upload", uploadResumePdf);
router.get("/", getResumes);
router.get("/:id", getResumeById);
router.get("/:id/pdf", downloadResumePdf);
router.put("/:id", updateAndRecompileResume);
router.patch("/:id/details", updateResumeDetails);
router.delete("/:id", deleteResume);

module.exports = router;
