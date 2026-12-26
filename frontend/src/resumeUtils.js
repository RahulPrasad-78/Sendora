import { API } from "./api";

// Keep in sync with MAX_UPLOADED_PDF_BYTES in backend/services/resumeService.js
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

// Returns why a file can't be used as a resume, or "" when it is fine
export const getPdfProblem = (file) => {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return "Please choose a PDF file.";
  if (file.size > MAX_UPLOAD_BYTES) return `That PDF is ${Math.round(file.size / 1024)}KB; the limit is 3MB.`;
  return "";
};

export const readFileAsBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });

// PDFs are owner-only, and a plain link can't send the owner token, so fetch the file and show it
export const openResumePdf = async (id, ownerToken) => {
  // Opened before the request: browsers block pop-ups that don't directly follow a click
  const tab = window.open("", "_blank");
  if (!tab) throw new Error("Your browser blocked the PDF tab. Allow pop-ups for this site and try again.");
  try {
    const res = await fetch(`${API}/resumes/${id}/pdf`, { headers: { "x-owner-key": ownerToken } });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.message || "Could not open the PDF.");
    }
    tab.location.href = URL.createObjectURL(await res.blob());
  } catch (err) {
    tab.close();
    throw err;
  }
};

// Uploads saved before details could be typed in carry this filler text; treat it as empty
const OLD_UPLOAD_FILLER = ["Uploaded PDF resume", "Uploaded Resume", "Resume PDF uploaded manually."];
export const realValue = (value) => (OLD_UPLOAD_FILLER.includes(value) ? "" : value || "");
