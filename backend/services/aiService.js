const { GoogleGenerativeAI } = require("@google/generative-ai");

// Single source of truth for the Gemini model. Override with GEMINI_MODEL in .env
// when Google retires or supersedes this one.
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";

// Tried in order when the primary model is overloaded (503), out of quota (429) or retired (404).
// Free-tier quotas are per model, so another model usually still answers. Comma-separated; "none" disables.
const GEMINI_FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS || "gemini-3.5-flash-lite,gemini-3.1-flash-lite")
  .split(",")
  .map((m) => m.trim())
  .filter((m) => m && m.toLowerCase() !== "none" && m !== GEMINI_MODEL);

// Errors worth retrying on another model: overload, quota/rate limits, retired models, server errors
// and timeouts. Bad requests and invalid API keys fail the same way on every model.
const isRetryableAiError = (error) =>
  /\b(404|429|500|503|504)\b|overloaded|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|quota|no longer available|timed? ?out|aborted|fetch failed|ECONNRESET/i.test(
    String(error && error.message),
  );

/**
 * Calls generateContent on GEMINI_MODEL, then on each fallback model if the call fails with a
 * retryable error. modelParams are getGenerativeModel() params without `model`.
 */
const generateWithFallback = async (modelParams, request, { timeoutMs = 60000 } = {}) => {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const models = [GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS];
  let lastError;
  for (const [index, model] of models.entries()) {
    try {
      return await genAI.getGenerativeModel({ ...modelParams, model }, { timeout: timeoutMs }).generateContent(request);
    } catch (error) {
      lastError = error;
      const next = models[index + 1];
      if (!next || !isRetryableAiError(error)) break;
      console.warn(`Gemini model ${model} failed (${String(error.message).slice(0, 160)}); trying ${next}`);
    }
  }
  throw lastError;
};

// --- CATEGORIZATION ENGINE & SMART REPLIES ---

const fallbackCategorize = ({ emailText, subject = "", senderName = "" }) => {
  const text = `${subject} ${emailText}`.toLowerCase();
  const userName = process.env.USER_NAME || "Rahul Prasad";

  // 1. Interview Invitation
  if (/interview|screening round|zoom link|google meet|schedule a call|phone chat|technical round|hiring manager chat/i.test(text)) {
    return {
      category: "Interview Invitation",
      priority: "P1",
      confidenceScore: 95,
      summary: "Invitation to schedule or attend an interview round with the hiring team.",
      actionRequired: "Review proposed time slots or scheduling link and confirm your availability.",
      deadline: "Within 24-48 hours",
      sentiment: "Positive",
      suggestedReply: `Hi ${senderName || "there"},\n\nThank you for reaching out! I would be delighted to speak with the team. I am available during the proposed times and look forward to our conversation.\n\nBest regards,\n${userName}`,
    };
  }

  // 2. Job Offer or Assessment
  if (/offer letter|job offer|compensation package|hackerrank|codility|take-home|assessment|online test|technical test/i.test(text)) {
    const isOffer = /offer letter|formal offer|compensation/i.test(text);
    return {
      category: "Job Offer / Assessment",
      priority: "P1",
      confidenceScore: 92,
      summary: isOffer
        ? "Formal job offer or compensation details received."
        : "Online technical assessment or take-home assignment received.",
      actionRequired: isOffer
        ? "Review the offer terms, compensation breakdown, and start date."
        : "Complete the technical assessment before the specified deadline.",
      deadline: isOffer ? "Review within 3 days" : "48-72 hours",
      sentiment: "Positive",
      suggestedReply: `Hi ${senderName || "there"},\n\nThank you for sending this over! I will review the details thoroughly and complete the required steps promptly.\n\nBest regards,\n${userName}`,
    };
  }

  // 3. Application Rejection
  if (/unfortunately|not moving forward|other candidates|impressive background.*cannot offer|pursue other/i.test(text)) {
    return {
      category: "Application Rejection",
      priority: "P4",
      confidenceScore: 96,
      summary: "Notification indicating the application will not be moving forward at this time.",
      actionRequired: "None required. Optional: Send a courteous thank-you note to keep the door open for future openings.",
      deadline: "None",
      sentiment: "Rejection",
      suggestedReply: `Hi ${senderName || "there"},\n\nThank you for letting me know. I truly appreciate the team's time and consideration, and I hope we can stay in touch for future opportunities.\n\nBest regards,\n${userName}`,
    };
  }

  // 4. Recruiter Outreach / Lead
  if (/came across your profile|linkedin profile|exciting opportunity|open position|are you open to new opportunities|looking for a|recruiter/i.test(text)) {
    return {
      category: "Recruiter Outreach / Lead",
      priority: "P2",
      confidenceScore: 88,
      summary: "A recruiter or talent partner reaching out with a potential job opportunity.",
      actionRequired: "Share your resume and clarify your availability or interest in the position.",
      deadline: "Within 2-3 business days",
      sentiment: "Positive",
      suggestedReply: `Hi ${senderName || "there"},\n\nThank you for reaching out! The role sounds interesting. I have attached my latest resume and would love to learn more about the team's roadmap and requirements.\n\nBest regards,\n${userName}`,
    };
  }

  // 5. Follow-up / Action Needed
  if (/action required|please provide|documents|share your|pending|urgent|reminder|update on/i.test(text)) {
    return {
      category: "Action / Follow-Up Needed",
      priority: "P3",
      confidenceScore: 84,
      summary: "The sender is requesting additional information, documents, or an update.",
      actionRequired: "Respond with the requested details or documentation.",
      deadline: "As soon as possible",
      sentiment: "Urgent",
      suggestedReply: `Hi ${senderName || "there"},\n\nThank you for the update. Here are the details you requested. Please let me know if you need anything else.\n\nBest regards,\n${userName}`,
    };
  }

  // 6. Spam / Marketing
  if (/unsubscribe|click here|sale|discount|promo|crypto|special offer|opt out/i.test(text)) {
    return {
      category: "Spam / Irrelevant",
      priority: "P0",
      confidenceScore: 90,
      summary: "Promotional, marketing, or unsolicited broadcast email.",
      actionRequired: "None (safe to ignore or delete).",
      deadline: "None",
      sentiment: "Neutral",
      suggestedReply: "No response necessary.",
    };
  }

  // 7. General / Newsletter default
  return {
    category: "Newsletter & General",
    priority: "P5",
    confidenceScore: 78,
    summary: "General informational update or newsletter message.",
    actionRequired: "None required.",
    deadline: "None",
    sentiment: "Neutral",
    suggestedReply: `Hi ${senderName || "there"},\n\nThank you for sharing this update!\n\nBest regards,\n${userName}`,
  };
};

const parseCategorizationResponse = (responseText, context) => {
  const trimmed = (responseText || "").trim();
  if (!trimmed) return fallbackCategorize(context);

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const rawJson = fencedMatch ? fencedMatch[1].trim() : trimmed;

  const firstBrace = rawJson.indexOf("{");
  const lastBrace = rawJson.lastIndexOf("}");
  const jsonText =
    firstBrace !== -1 && lastBrace !== -1
      ? rawJson.substring(firstBrace, lastBrace + 1)
      : rawJson;

  try {
    const parsed = JSON.parse(jsonText);
    const validCategories = [
      "Interview Invitation",
      "Job Offer / Assessment",
      "Recruiter Outreach / Lead",
      "Action / Follow-Up Needed",
      "Application Rejection",
      "Newsletter & General",
      "Spam / Irrelevant",
    ];

    if (!parsed.category || !validCategories.includes(parsed.category)) {
      return fallbackCategorize(context);
    }

    // Clamp to the values the CategorizedEmail model accepts, so a stray AI value can't fail the save.
    const validPriorities = ["P0", "P1", "P2", "P3", "P4", "P5"];
    const validSentiments = ["Positive", "Neutral", "Urgent", "Rejection", "Negative"];
    const confidence = Number(parsed.confidenceScore);

    return {
      category: parsed.category,
      priority: validPriorities.includes(parsed.priority) ? parsed.priority : "P3",
      confidenceScore: Number.isFinite(confidence) ? Math.min(100, Math.max(0, confidence)) : 92,
      summary: parsed.summary || "Summary extracted by AI.",
      actionRequired: parsed.actionRequired || "None",
      deadline: parsed.deadline || "None",
      sentiment: validSentiments.includes(parsed.sentiment) ? parsed.sentiment : "Neutral",
      suggestedReply: parsed.suggestedReply || "",
    };
  } catch (error) {
    return fallbackCategorize(context);
  }
};

const categorizeEmailContent = async ({ emailText, subject = "", senderName = "", senderEmail = "" }) => {
  const userName = process.env.USER_NAME || "Rahul Prasad";

  if (!emailText || !emailText.trim()) {
    throw new Error("Email content is required for categorization");
  }

  if (!process.env.GEMINI_API_KEY) {
    return fallbackCategorize({ emailText, subject, senderName });
  }

  try {
    const prompt = `
You are an expert AI Email Analyst and Triage Officer.
Analyze the following email received by ${userName}.

Sender Name: ${senderName || "Unknown"}
Sender Email: ${senderEmail || "Unknown"}
Subject: ${subject || "No Subject"}
Raw Email Content:
"""
${emailText}
"""

Instructions:
1. Classify the email into EXACTLY one of these 7 categories:
   - "Interview Invitation" (if it contains interview invitations, screening calls, meeting links, Google Meet/Zoom scheduling)
   - "Job Offer / Assessment" (if it contains job offers, compensation terms, OA tests, HackerRank/Codility assessments)
   - "Recruiter Outreach / Lead" (if a recruiter reaches out regarding a new role, talent search, or requests a resume)
   - "Action / Follow-Up Needed" (if the sender requires documents, feedback, or a pending response)
   - "Application Rejection" (if it notifies that the candidate will not be moving forward)
   - "Newsletter & General" (if it is a general company update, job digest, or newsletter)
   - "Spam / Irrelevant" (if it is unsolicited marketing, promotional spam, or irrelevant)

2. Determine Priority:
   - "P1" for Interview Invitations and Job Offers/Assessments
   - "P2" for Recruiter Leads
   - "P3" for Action/Follow-Up Items
   - "P4" for Rejections
   - "P5" for Newsletters
   - "P0" for Spam

3. Extract:
   - confidenceScore: integer (0-100)
   - summary: clear 1-2 sentence core takeaway
   - actionRequired: specific action the recipient should take, or "None"
   - deadline: explicit date/timeframe mentioned, or "None"
   - sentiment: "Positive" | "Neutral" | "Urgent" | "Rejection" | "Negative"
   - suggestedReply: a polite, tailored, ready-to-send email response from ${userName}

Return ONLY valid JSON matching this schema:
{
  "category": "Interview Invitation" | "Job Offer / Assessment" | "Recruiter Outreach / Lead" | "Action / Follow-Up Needed" | "Application Rejection" | "Newsletter & General" | "Spam / Irrelevant",
  "priority": "P1" | "P2" | "P3" | "P4" | "P5" | "P0",
  "confidenceScore": number,
  "summary": string,
  "actionRequired": string,
  "deadline": string,
  "sentiment": "Positive" | "Neutral" | "Urgent" | "Rejection" | "Negative",
  "suggestedReply": string
}
`;

    const result = await generateWithFallback(
      {
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2,
          // Thinking models spend part of this budget before writing the answer
          maxOutputTokens: 4096,
        },
      },
      prompt,
    );
    const responseText = result.response.text();
    return parseCategorizationResponse(responseText, { emailText, subject, senderName });
  } catch (error) {
    console.warn("Gemini categorization warning, utilizing smart fallback classifier:", error.message);
    return fallbackCategorize({ emailText, subject, senderName });
  }
};

const generateCustomReply = async ({ emailText, subject, senderName, replyIntent, customInstructions }) => {
  const userName = process.env.USER_NAME || "Rahul Prasad";

  if (!process.env.GEMINI_API_KEY) {
    return `Hi ${senderName || "there"},\n\nThank you for reaching out. ${customInstructions || "I have received your message and will follow up shortly."}\n\nBest regards,\n${userName}`;
  }

  try {
    const prompt = `
You are an AI Email Assistant drafting an email response on behalf of ${userName}.
Context Email:
Subject: ${subject || ""}
Sender: ${senderName || "Hiring Team"}
Content:
"""${emailText || ""}"""

Reply Intent: ${replyIntent || "Professional and positive response"}
Custom Instructions: ${customInstructions || "Draft a warm, concise, professional reply."}

Write ONLY the email body response. Do NOT include placeholder tags like [Your Name] — use ${userName}.
`;

    const result = await generateWithFallback({ generationConfig: { temperature: 0.6, maxOutputTokens: 4096 } }, prompt);
    return result.response.text().trim();
  } catch (error) {
    return `Hi ${senderName || "there"},\n\nThank you for your email. I will review and get back to you soon.\n\nBest regards,\n${userName}`;
  }
};

module.exports = {
  GEMINI_MODEL,
  generateWithFallback,
  categorizeEmailContent,
  generateCustomReply,
};
