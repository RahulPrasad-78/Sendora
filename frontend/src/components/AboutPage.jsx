import React from "react";
import { ArrowDown, BookOpen, Code, ExternalLink, Sparkles } from "lucide-react";

const REPO_URL = "https://github.com/RahulPrasad-78/Sendora";
const LINKEDIN_URL = "https://www.linkedin.com/in/rahul-prasad-/";

const SERVICES = [
  { name: "Google Gemini", does: "Writes email drafts and tailors the resume text" },
  { name: "XeLaTeX", does: "Turns the resume into a PDF, inside the backend's container" },
  { name: "MongoDB Atlas", does: "Stores resumes, project notes and sent-email history" },
  { name: "Email function", does: "Runs on Vercel and sends the finished email through Gmail" },
];

const FLOWS = [
  {
    title: "Generate an email",
    steps: [
      "The website sends the job description and the reader's role to the backend.",
      "The backend loads my resume and project notes from MongoDB.",
      "Gemini writes a draft for that reader: a recruiter gets a short fit summary, a team lead gets the technical work first.",
      "Code checks the draft for clichés, leftover placeholders and length. If it fails, Gemini gets one chance to fix it.",
      "The draft comes back ready to edit. Nothing is sent automatically.",
    ],
  },
  {
    title: "Build a resume",
    steps: [
      "Gemini picks the projects that fit the job and rewrites my LaTeX resume around them.",
      "The backend rejects LaTeX commands that read or write files.",
      "XeLaTeX compiles the PDF in a temporary folder that is deleted afterwards.",
      "If the AI's version does not compile, my master resume is used instead.",
      "The PDF and its LaTeX are saved, ready to preview, edit or attach.",
    ],
  },
  {
    title: "Send it",
    steps: [
      "The backend checks that I am signed in as the owner.",
      "It refuses to send if a placeholder like [Company Name] is still in the text.",
      "It passes the finished email and PDF to the email function, which only accepts requests with a shared secret.",
      "The function delivers it through Gmail, and the result is saved in the history.",
    ],
  },
];

const PROBLEMS = [
  {
    problem: "The free backend host blocks email ports",
    solution:
      "Render's free plan does not allow SMTP traffic. I moved only the sending step into a small Vercel function, so the rest of the backend stayed as it was.",
  },
  {
    problem: "LaTeX is too big for a standard serverless function",
    solution:
      "A standard Vercel function can be 250 MB, and a LaTeX installation with fonts is far larger. The backend runs in a Docker container that has Node.js and LaTeX together.",
  },
  {
    problem: "AI models get busy or run out of free quota",
    solution:
      "When a Gemini model is overloaded, out of quota or retired, the backend tries the next one. If all of them fail, the user gets a basic template and a clear message instead of an error page.",
  },
  {
    problem: "AI-written LaTeX cannot be trusted",
    solution:
      "LaTeX can read files and run commands. Dangerous commands are blocked, shell access is off, and every build has its own folder and a time limit.",
  },
  {
    problem: "A public demo that contains private data",
    solution:
      "Visitors can try email drafts and read the project notes. Resumes, sending and history need the owner's passcode, which is exchanged for a signed token that expires after 12 hours.",
  },
];

const TECH = [
  { area: "Frontend", items: ["React 19", "Vite 8", "Plain CSS"] },
  { area: "Backend", items: ["Node.js", "Express 5", "Mongoose 9", "Nodemailer"] },
  { area: "AI and documents", items: ["Google Gemini", "XeLaTeX"] },
  { area: "Data and hosting", items: ["MongoDB Atlas", "Docker", "Render", "Vercel"] },
];

export default function AboutPage({ onTryIt }) {
  return (
    <div className="about-page">
      <section className="glass-card about-hero">
        <div>
          <h2 className="about-headline">From a job post to a tailored resume and email</h2>
          <p className="about-lead">
            Sendora reads a job description, drafts an email for the person who will read it, and builds a one-page
            resume that fits the role. I review everything before it goes out.
          </p>
          <div className="about-actions">
            <button type="button" className="btn-primary" onClick={onTryIt}>
              <Sparkles size={15} /> Try an email draft
            </button>
            <a className="btn-secondary" href={REPO_URL} target="_blank" rel="noreferrer">
              <Code size={15} /> View the code
            </a>
          </div>
          <p className="about-note">No login needed. The free server can take about a minute to wake up.</p>
        </div>
        <figure>
          <img
            src="/about-screenshot.jpg"
            width="1260"
            height="879"
            alt="The Send Mail page: a job description and a chosen resume on the left, the finished email on the right"
          />
          <figcaption>The Send Mail page, with sample data</figcaption>
        </figure>
      </section>

      <section className="glass-card">
        <h3 className="about-heading">Why I built it</h3>
        <p className="about-text">
          A good application needs a resume that fits the role and an email that fits the reader. Doing both by hand for
          every job is slow, so it is tempting to send everyone the same thing. I built Sendora to make tailoring quick,
          while keeping a person in charge of what gets sent.
        </p>
      </section>

      <section className="glass-card">
        <h3 className="about-heading">How the parts connect</h3>
        <div className="about-diagram">
          <div className="about-node">
            <strong>Website</strong>
            <span>React app in your browser, hosted on Vercel</span>
          </div>
          <div className="about-arrow"><ArrowDown size={18} aria-hidden="true" /> asks for a draft, a resume or a send</div>
          <div className="about-node about-node-main">
            <strong>Backend API</strong>
            <span>Node.js and Express in a Docker container on Render. Checks who is asking, limits requests and runs each job.</span>
          </div>
          <div className="about-arrow"><ArrowDown size={18} aria-hidden="true" /> uses whichever services the job needs</div>
          <ul className="about-services">
            {SERVICES.map((service) => (
              <li key={service.name} className="about-node">
                <strong>{service.name}</strong>
                <span>{service.does}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="about-text">
          The browser never talks to Gemini, the database or Gmail directly, so their keys and passwords never reach it.
        </p>
      </section>

      <section className="glass-card">
        <h3 className="about-heading">What happens when you click</h3>
        <div className="about-flows">
          {FLOWS.map((flow) => (
            <div key={flow.title}>
              <h4>{flow.title}</h4>
              <ol>
                {flow.steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section className="glass-card">
        <h3 className="about-heading">Hard problems I solved</h3>
        <dl className="about-problems">
          {PROBLEMS.map(({ problem, solution }) => (
            <div key={problem}>
              <dt>{problem}</dt>
              <dd>{solution}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="about-pair">
        <section className="glass-card">
          <h3 className="about-heading">Built with</h3>
          <dl className="about-tech">
            {TECH.map(({ area, items }) => (
              <div key={area}>
                <dt>{area}</dt>
                <dd>{items.map((item) => <span key={item} className="skill-tag">{item}</span>)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="glass-card">
          <h3 className="about-heading">What is next</h3>
          <p className="about-text">
            <strong>Email Categorizer.</strong> The API that sorts recruiter replies and suggests an answer is built. Its
            screen is still planned, so the tab says "Coming Soon".
          </p>
          <h3 className="about-heading" style={{ marginTop: "24px" }}>See more</h3>
          <ul className="about-links">
            <li><a href="/sendora-overview.html" target="_blank" rel="noreferrer"><BookOpen size={15} /> Full technical details, with an interactive walkthrough</a></li>
            <li><a href={REPO_URL} target="_blank" rel="noreferrer"><Code size={15} /> Source code on GitHub</a></li>
            <li><a href={LINKEDIN_URL} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Contact Rahul Prasad on LinkedIn</a></li>
          </ul>
        </section>
      </div>
    </div>
  );
}
