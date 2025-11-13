import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import multer from "multer";
import fs from "fs";
import path from "path";
import OpenAI from "openai";
import sgMail from "@sendgrid/mail";
import textract from "textract";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();

app.use(cors({
  origin: ["https://gayathrej.github.io", "http://localhost:5173"],
  methods: ["GET", "POST"],
}));

app.use(express.json());

sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const sendEmail = async (to, subject, text) => {
  if (!to) return;
  try {
    await sgMail.send({
      to,
      from: process.env.SENDGRID_FROM_EMAIL,
      subject,
      text,
    });
    console.log("📧 Email sent to", to);
  } catch (err) {
    console.error("Email send error:", err);
  }
};

// ✅ Ensure upload directory exists
const UPLOAD_DIR = path.join(__dirname, "uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ✅ Multer setup
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, file.originalname),
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const allowed = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Only PDF and Word documents are allowed"));
  },
});

// ✅ OpenAI client
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ✅ Extract text from resumes
const readResume = (filePath) =>
  new Promise((resolve, reject) => {
    textract.fromFileWithPath(filePath, { preserveLineBreaks: true }, (err, text) => {
      if (err) reject(err);
      else resolve(text || "");
    });
  });

// ✅ Upload & analyze resumes
app.post("/upload", upload.array("resume", 50), async (req, res) => {
  console.log("📥 /upload called");
  console.log("Body:", req.body);
  console.log("Files:", req.files?.map(f => f.originalname));

  try {
    const files = req.files;
    const linkedinUrl = req.body.linkedin_url || "";
    const emailRecipient = req.body.email || "";

    if (!files || files.length === 0)
      return res.status(400).json({ error: "No files uploaded" });

    const results = [];

    for (const file of files) {
      const filePath = path.join(UPLOAD_DIR, file.originalname);
      let content = "";

      try {
        content = await readResume(filePath);
      } catch (err) {
        console.error(`❌ Failed to read file ${file.originalname}:`, err);
        results.push({
          filename: file.originalname,
          analysis: "Failed to read this resume.",
          score: 0,
        });
        continue;
      }

      console.log(`🧠 Calling OpenAI for: ${file.originalname}`);
      console.log("Preview:", content.slice(0, 100));

      let analysis = "";
      try {
        const completion = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: "You are an AI resume analyzer." },
            {
              role: "user",
              content: `Analyze this resume for strengths, weaknesses, bias detection, and fit for technical roles:\n\n${content}\n\nLinkedIn: ${linkedinUrl}`,
            },
          ],
        });
        analysis = completion.choices[0].message.content || "No analysis returned";
      } catch (err) {
        console.error(`⚠️ OpenAI failed for ${file.originalname}:`, err);
        analysis = "Failed to analyze this resume.";
      }

      const score = Math.min(100, Math.max(0, Math.floor(analysis.length / 10)));

      results.push({ filename: file.originalname, analysis, score });

      // Optional email
      if (emailRecipient) {
        await sendEmail(
          emailRecipient,
          `Resume Analysis: ${file.originalname}`,
          `Candidate: ${file.originalname}\nScore: ${score}\nPreview:\n${analysis.slice(0, 200)}...`
        );
      }

      console.log(`💾 Saved ${file.originalname} in ${UPLOAD_DIR}`);
    }

    res.json(results);
  } catch (err) {
    console.error("🚨 Upload error:", err);
    res.status(500).json({ error: "Failed to analyze resumes" });
  }
});

//app.use(express.static(path.join(__dirname, "../frontend/dist")));

//app.get("*", (req, res) => {
  //res.sendFile(path.resolve(__dirname, "../frontend/dist", "index.html"));
//});

app.get("/", (req, res) => {
  res.send("✅ AI Resume Backend is running successfully on Render!");
});

const PORT = process.env.PORT || 5001;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));