const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, ".env") });
dotenv.config();

const express = require("express");
const cors = require("cors");
const connectDB = require("./config/db");
const emailRoutes = require("./routes/emailRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const resumeRoutes = require("./routes/resumeRoutes");
const knowledgeRoutes = require("./routes/knowledgeRoutes");
const authRoutes = require("./routes/authRoutes");

const app = express();

// Behind Render/Vercel proxies, so req.ip (used by rate limiting) is the real client
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));

// CORS_ORIGIN: comma-separated list of allowed frontend origins (e.g. your Vercel URL).
// Unset = allow all origins (fine for local dev only).
const allowedOrigins = (process.env.CORS_ORIGIN || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
if (allowedOrigins.length === 0) {
  if (process.env.NODE_ENV === "production") {
    console.error("CORS_ORIGIN is not set in production. Cross-origin browser requests will be rejected.");
  } else {
    console.warn("Notice: CORS_ORIGIN is not set. Allowing requests from any origin (dev only).");
  }
}
app.use(
  cors(
    allowedOrigins.length > 0
      ? { origin: allowedOrigins }
      : { origin: process.env.NODE_ENV !== "production" }
  )
);
// Routes that carry an uploaded resume PDF as base64 (up to 5MB raw) get a larger body limit
app.use(["/api/emails/send", "/api/resumes/upload"], express.json({ limit: "8mb" }));
app.use(express.json({ limit: "2mb" }));

connectDB();

// Ensure DB connection on serverless warm starts
app.use(async (_req, _res, next) => {
  await connectDB();
  next();
});

// All endpoints live under /api (Vite dev proxy, Vercel rewrite and the frontend all use it)
const apiRouter = express.Router();

// Health check — lets frontend detect if backend is running
// `database` lets the UI warn when data is only kept in memory (lost on restart)
apiRouter.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    database: !process.env.MONGO_URI ? "not_configured" : connectDB.isConnected() ? "connected" : "disconnected",
  });
});

apiRouter.use("/auth", authRoutes);
apiRouter.use("/emails", emailRoutes);
apiRouter.use("/categorize", categoryRoutes);
apiRouter.use("/resumes", resumeRoutes);
apiRouter.use("/knowledge", knowledgeRoutes);

app.use("/api", apiRouter);

// Unknown API routes get JSON (the frontend parses every response as JSON), not Express's HTML page
app.use("/api", (req, res) => {
  res.status(404).json({ message: `No API route for ${req.method} ${req.originalUrl}` });
});

// Global error handler — ensures no request ever returns an empty body
app.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  // Client errors such as malformed JSON or oversized bodies are expected; only log real failures
  if (status >= 500) console.error("Unhandled error:", err);
  const message = status >= 500 && process.env.NODE_ENV === "production"
    ? "Internal server error"
    : err.message || "Internal server error";
  res.status(status).json({ message });
});

const PORT = process.env.PORT || 7000;
if (!process.env.VERCEL && require.main === module) {
  app.listen(PORT, () => {
    console.log(`✅ Sendora backend running on http://localhost:${PORT}`);
  });
}

module.exports = app;
