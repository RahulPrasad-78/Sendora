const DEFAULT_MASTER_LATEX = `\\documentclass[]{kyvernitis-resume}
% \\raggedright % avoid text break
\\fullname{Rahul Prasad}
% \\jobtitle{Software Engineer}

\\begin{document}
\\resumeheader
{\\email{you@example.com}}
{\\github{/RahulPrasad-78}}
{\\linkedin{/rahul-prasad-}}
{\\phone{+00 0000000000}}
{\\leetcode{LeetCode}}
{\\geeksforgeeks{GeeksForGeeks}}
 \\vspace{-0.5em} % Adjust the value as needed

 \\begin{section}{Projects}
\\begin{subsection}{ShopNow - Full Stack E-Commerce Web Application}{Node.js · Express · MongoDB · JWT · Razorpay · Redux · Cloudinary}{June 2026 }{\\href{https://github.com/RahulPrasad-78/ShopNow}{GitHub} \\;|\\; \\href{https://shopnow-mmrd.onrender.com}{Demo}}
    \\item Built 15+ RESTful endpoints for product management, order processing, and admin analytics.
    \\item Implemented JWT authentication, email OTP verification, and role-based authorization for admin and user roles.
    \\item Designed 3 MongoDB schemas for Users, Products, and Orders with Cloudinary for image storage.
    \\item Integrated \\textbf{\\fontsize{10.8}{12}\\selectfont Razorpay} payment gateway with HMAC-SHA256 verification, Redux Toolkit for cart, and Nodemailer for order confirmation emails.
\\end{subsection}


\\begin{subsection}{Horizon – Learning Management System}
{C\\# · ASP.NET Core MVC · .NET 10 · Microservices · YARP · JWT · PostgreSQL}{March 2026}{
    \\href{https://github.com/RahulPrasad-78/Horizon}{Project}
}
    \\item Engineered a full-stack LMS using \\textbf{\\fontsize{10.8}{12}\\selectfont ASP.NET Core MVC} and a 5-service Microservices architecture.
    \\item Designed a YARP API Gateway securing communication across 5 microservices with JWT authentication.
    \\item Established \\textbf{\\fontsize{10.8}{12}\\selectfont role-based access control} supporting 3 user roles and protected application routes.
    \\item Integrated centralized logging and monitoring using Serilog across 5 microservices, improving debugging and error tracing.
    \\item Added 4+ core features including course enrollment, progress tracking, bookmarks, and student-teacher chat.
\\end{subsection}

\\end{section}

\\vspace{0.5em}

\\begin{section}{Training Experience}
    \\begin{subsection}{.NET Core with Azure -- Capgemini Industry Training}{Trainee}{January 2026 -- May 2026}{}

    \\item Completed a 5-month industry training in \\textbf{\\fontsize{10.8}{12}\\selectfont .NET 8} and Microsoft Azure covering ASP.NET Core MVC, Web APIs, Entity Framework Core, SQL Server, JWT Authentication, Azure DevOps, and cloud services.

    \\item Sharpened RESTful API development skills across 15+ ASP.NET Core exercises, applying Repository pattern, Dependency Injection, and LINQ-driven data access to reinforce industry design standards.

    \\item Built and tested REST APIs using Entity Framework Core, LINQ, Postman, and JWT authentication.

    \\item Leveraged 5+ Azure services, including Azure DevOps, App Service, Azure SQL, and Blob Storage, to deploy and manage cloud-based applications through CI/CD pipelines.

    \\item Led a Database-First Hospital Management System project using a 3-layer architecture, separating UI, business logic, and data access while managing relationships between healthcare roles and patients \\href{https://github.com/CG-HMS/Hospital_Management}{GitHub}.

\\end{subsection}
\\end{section}


\\vspace{0.5em}

\\sectiontable{Technical skills}
{
    \\entry{Languages}{Java, C\\#, JavaScript, HTML, CSS}
    \\entry{Fundamentals}{Data Structures and Algorithms, System Design, Computer Networks, DBMS}
    \\entry{Web Development}{ASP.NET Core, Node.js, Express.js, Redux Toolkit, JWT, REST APIs, YARP}
    \\entry{Databases}{SQL Server, MongoDB, PostgreSQL}
    \\entry{Tools}{Git, GitHub, Visual Studio, Postman, Swagger, Serilog, Razorpay, Nodemailer}
    \\entry{Cloud}{Microsoft Azure (App Service, Azure Storage, RBAC)}
}

\\begin{section}{Education}

    \\begin{subsectionnobullet}
        {Bachelor of Engineering - Information Technology}
        {Chandigarh University}
        {\\textbf{7.59 CGPA }}
        {2022 -- 2026}
    \\end{subsectionnobullet}


\\end{section}


\\vspace{0.5em}

\\begin{section}{Achievements}
    \\begin{itemize}[itemsep=0.2em, parsep=0pt, topsep=0pt, leftmargin=0.9em]
        \\item Solved over \\textbf{450+} DSA problems across \\href{https://leetcode.com/u/Rahul__78/}{LeetCode} and \\href{https://www.geeksforgeeks.org/user/rahul_prasad/}{GeeksforGeeks}.
        \\item Earned the NPTEL Cloud Computing certification (Nov 2024).
        \\item Completed the Metacrafters Summer Training Program on Blockchain Technology (June 2024), building ERC-20 smart contracts and exploring Ethereum and Polygon ecosystems. \\href{https://drive.google.com/file/d/1uHnucAVvAFsY9SzZZPW1cewkehKtJq0r/view?usp=sharing}{Certificate}.
    \\end{itemize}
\\end{section}


\\end{document}
`;

const DEFAULT_PROJECT_SEEDS = [
  {
    title: "ShopNow",
    slug: "shopnow",
    tagline: "Full-stack MERN e-commerce platform with Razorpay payments and an admin dashboard",
    techStack: ["React", "Node.js", "Express", "MongoDB", "JWT", "Razorpay", "Redux", "Cloudinary", "Nodemailer"],
    repoUrl: "https://github.com/RahulPrasad-78/ShopNow",
    liveUrl: "https://shopnow-mmrd.onrender.com",
    isFeatured: true,
    source: "default_seed",
    content: `# ShopNow - Full-Stack E-Commerce Platform

A complete online store built with the MERN stack (MongoDB, Express, React, Node.js). Customers browse products, verify their email with a one-time code, fill a cart and pay with Razorpay. Admins get a dashboard to manage products, orders and users.

## Features
- **Shopping**: product catalogue with search, categories and pagination; cart saved in localStorage; Razorpay checkout with an order-confirmation email.
- **Accounts**: registration with email OTP verification (6-digit code, 10-minute expiry, resend cooldown), JWT login, role-based access (user / admin).
- **Admin panel**: dashboard with total orders, products, users and revenue; product CRUD with Cloudinary image upload; order status updates.

## Security and reliability
- Passwords hashed with bcrypt; OTPs stored only as hashes.
- Prices always recomputed on the server, so a tampered cart can't change what is charged.
- Razorpay signatures verified with HMAC-SHA256 (constant-time comparison); atomic stock updates and idempotent payment confirmation.
- Helmet headers, CORS allow-list, request validation, NoSQL-injection scrubbing and rate limiting.

## Tech Stack
- Frontend: React 19, React Router 7, Redux Toolkit, Context API
- Backend: Node.js, Express 5, Mongoose 9, MongoDB Atlas
- Integrations: Razorpay, Cloudinary, Nodemailer (Gmail SMTP)
- Deployment: Vercel (React build + Express serverless function)
`,
  },
  {
    title: "Horizon",
    slug: "horizon",
    tagline: "Microservices e-learning platform (.NET 10, YARP API Gateway, PostgreSQL)",
    techStack: ["C#", ".NET 10", "ASP.NET Core MVC", "Microservices", "YARP", "JWT", "PostgreSQL", "Serilog"],
    repoUrl: "https://github.com/RahulPrasad-78/Horizon",
    liveUrl: "",
    isFeatured: true,
    source: "default_seed",
    content: `# Horizon – Microservices Learning Platform (.NET 10)

E-learning and student management platform built to practise how requests travel through an API gateway to independent microservices. One ASP.NET Core MVC website talks to a YARP API gateway, which routes each request to one of five backend services. Every data-owning service has its own PostgreSQL database (Neon or local) and logs with Serilog.

## Services
- **YARP API Gateway**: routing, JWT validation on teacher and chat routes, rate limiting (100 requests / 10 s returns 429).
- **Identity Service**: registration, login, JWT issuing, admin approval of teachers, admin seeding.
- **Teacher Service**: teacher dashboard and course workflow (calls the Course service).
- **Course Service**: courses, videos, comments and enrolments.
- **Student Service**: profile, dashboard, bookmarks, progress, recommendations and enrolling.
- **Chat Service**: student and teacher chat sessions and messages.

## Security
- Users authenticate with a 60-minute JWT issued by the Identity service; gateway and services share the same issuer/audience config.
- Service-to-service calls (profile creation, enrolment sync) use a shared secret in an X-Service-Key header.

## Tech Stack
- C#, .NET 10, ASP.NET Core MVC and Web API, Entity Framework Core migrations
- YARP reverse proxy, JWT, rate limiting
- PostgreSQL (Neon), one database per service
- Serilog logging, Swagger
`,
  },
  {
    title: "Sendora",
    slug: "sendora",
    tagline: "AI job outreach emails and tailored LaTeX resumes (React, Node.js, MongoDB, Gemini)",
    techStack: ["React", "Vite", "Node.js", "Express", "MongoDB", "Gemini", "XeLaTeX", "Nodemailer"],
    repoUrl: "https://github.com/RahulPrasad-78/Sendora",
    liveUrl: "",
    isFeatured: true,
    source: "default_seed",
    content: `# Sendora - AI Email Outreach & Resume Suite

Full-stack app (React 19 + Vite, Node.js + Express 5, MongoDB) that writes job outreach emails with Google Gemini, builds job-tailored resumes as XeLaTeX PDFs and sends both through Gmail SMTP.

## Modules
- **Cold email outreach**: drafts an email from a job description and the candidate's resume and project data, adapted to the recipient's role (HR, team lead, engineer), then sends it via Nodemailer with the resume attached.
- **AI resume builder**: picks the most relevant projects and skills for a job description, generates LaTeX, compiles it to PDF with XeLaTeX and stores it in MongoDB.
- **Knowledge base studio**: in-app editor for project READMEs and the master LaTeX resume, with import and sync from GitHub.
- **Email triage API**: classifies inbound recruiter emails into 7 categories, extracts deadlines and drafts replies.

## Security
- Owner-only actions protected by signed, expiring HMAC tokens; rate limiting on AI and passcode endpoints.
`,
  },
];

const DEFAULT_CLS_CONTENT = `\\ProvidesClass{kyvernitis-resume}[2023/06/06 Kyvernitis class]
\\NeedsTeXFormat{LaTeX2e}

% Set font size and paper type
\\LoadClass[11pt,letterpaper]{article}

\\RequirePackage{enumitem}

% Enable custom and named colors
\\RequirePackage[usenames,dvipsnames]{color}

% Remove paragraph indentation
\\RequirePackage[parfill]{parskip}

% Set margin width
\\RequirePackage[hmargin=1.25cm,vmargin=1cm, paperwidth=21cm, paperheight=29.7cm]{geometry}

% Use cool fonts
\\RequirePackage{fontspec}
\\RequirePackage{fontawesome5}

% serif
\\usepackage{charter} 
\\usepackage[defaultsups]{XCharter}

% line spacing
\\usepackage{setspace}
\\setstretch{1.05}

% Use hyperref
\\RequirePackage[xetex]{hyperref}

% Use extended columns definitions
\\RequirePackage{array}

% Make custom tables
\\RequirePackage{tabularx}

% Adjust page width in the middle of the page
\\RequirePackage{changepage}

% Adjust bullet size
\\RequirePackage{scalerel}

% Remove page numbers
\\pagestyle{empty}

% Define navy-blue color for later use. Color code is taken from Canva
\\definecolor{navyblue}{RGB}{0, 83, 137}
\\definecolor{links}{RGB}{3, 43, 198}

% Define new resizable bullet with default 0.7 size for later use
\\newcommand{\\vbullet}[1][.7]{\\mathbin{\\ThisStyle{\\vcenter{\\hbox{%
  \\scalebox{#1}{$\\SavedStyle\\bullet$}}}}}%
}

% Setup Hyperlink style
\\hypersetup{
    colorlinks=true,
    urlcolor=links
}

% Define social accounts and contact information formats
\\newcommand{\\linkedin}[1]{%
    \\href{https://linkedin.com/in#1}{\\textcolor{black}{\\faLinkedinIn}\\hspace{0.5em}#1}%
}
\\newcommand{\\email}[1]{%
    \\href{mailto:#1}{\\textcolor{black}{\\faEnvelope[regular]}\\hspace{0.5em}#1}%
}
\\newcommand{\\github}[1]{%
    \\href{https://github.com/#1}{\\textcolor{black}{\\faGithub}\\hspace{0.5em}#1}%
}
\\newcommand{\\geeksforgeeks}[1]{%
    \\href{https://www.geeksforgeeks.org/user/rahul_prasad}{\\textcolor{black}{\\faCode}\\hspace{0.5em}#1}%
}
\\newcommand{\\leetcode}[1]{%
    \\href{https://leetcode.com/u/Rahul__78/}{\\textcolor{black}{\\faCode}\\hspace{0.5em}#1}%
}
\\newcommand{\\phone}[1]{%
    \\textcolor{black}{\\faPhone*}\\hspace{0.5em}#1%
}
\\newcommand{\\website}[1]{%
    \\href{https://#1}{\\textcolor{black}{\\faGlobeAmericas}\\hspace{0.5em}#1}%
}

% Define commands for fullname and job title
\\def \\fullname#1{\\def\\@name{#1}}
\\def \\@name {}
\\def \\jobtitle#1{\\def\\@title{#1}}
\\def \\@title {}

% Convenience commands
\\newcommand{\\italicitem}[1]{\\item{\\textit{#1}}}
\\newcommand{\\bolditem}[1]{\\item{\\textbf{#1}}}
\\newcommand{\\entry}[2]{#1 & #2 \\tabularnewline}

% Define the resume header
\\newcommand{\\resumeheader}[6]{
    \\begin{tabularx}{\\textwidth}{@{} >{\\hspace{-1em}} r X @{}}{
        \\begin{tabular}[c]{l}
            \\fontsize{28}{35}\\selectfont{\\color{navyblue}{\\textbf{\\@name}}}
            \\ifx\\empty\\@title\\empty\\else
                \\\\ \\textit{\\small\\@title}
            \\fi
       \\end{tabular}
    } & {
        \\begin{tabular}[c]{l@{\\hspace{1em}}l}
            \\entry{\\small#4}{\\small#1}
            \\entry{\\small#5}{\\small#2}
            \\entry{\\small#6}{\\small#3}
        \\end{tabular}
    }
    \\end{tabularx}
}

% Renew section command for resume section
\\renewenvironment{section}[1]{
    \\phantomsection
    \\vspace{- 0.1em}
    \\addcontentsline{toc}{section}{#1}
    {\\color{navyblue}{\\textbf{\\textit{#1}}}}
    \\vspace{- 0.3em}
    \\medskip
    {\\color{navyblue}\\hrule}
    \\begin{list}{}{
        \\setlength{\\leftmargin}{1.5em}
    }
    \\item[]
}{
    \\end{list}
}

% Renew subsection command for resume subsections
\\renewenvironment{subsection}[4]{
    \\phantomsection
    \\addcontentsline{toc}{subsection}{#1}
    \\textbf{#1} \\hfill {#3} \\newline
    \\textit{#2} \\hfill \\textit{#4}
    \\smallskip
    \\begin{list}{$\\vbullet$}{
        \\leftmargin=0.9em
    }
    \\itemsep -0.5em \\vspace{-0.5em}
}{
    \\end{list}
    \\vspace{0.5em}
}

% Define command for resume subsections with no bullets
\\newenvironment{subsectionnobullet}[4]{
    \\phantomsection
    \\addcontentsline{toc}{subsection}{#1}
    \\textbf{#1} \\hfill {#3} \\newline
    \\textit{#2} \\hfill \\textit{#4}
    \\vspace{0.7em}
    \\begin{list}{}{
        \\leftmargin=0em \\itemindent=0em \\labelwidth=0em \\labelsep=0em
    }
    \\item[]
    \\itemsep -0.7em \\vspace{-0.7em}
}{
    \\end{list}
    \\vspace{0em}
}

% Define new sectiontable command, which makes a section with a table
\\newcommand{\\sectiontable}[2]{
    \\begin{section}{#1}
        \\begin{adjustwidth}{0.0in}{0.1in}
            \\begin{tabularx}{\\linewidth}{@{} >{\\bfseries}l @{\\hspace{5ex}} X @{}}
                #2
            \\end{tabularx}
        \\end{adjustwidth}
    \\end{section}
}
`;

module.exports = {
  DEFAULT_MASTER_LATEX,
  DEFAULT_CLS_CONTENT,
  DEFAULT_PROJECT_SEEDS,
};
