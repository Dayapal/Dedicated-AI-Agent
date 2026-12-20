import crypto from "node:crypto";
import express, { type Express } from "express";
import multer from "multer";

export interface MockPortalSubmissionRecord {
  receiptId: string;
  jobId: string;
  fullName: string;
  email: string;
  phone: string;
  experienceYears: string;
  workAuthorization: string;
  relocationWilling: string;
  availabilityDate: string;
  coverLetterText: string;
  termsAccepted: string;
  resumeFileName: string;
  resumeFileSizeBytes: number;
  submittedAt: string;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderApplicationPage(options: {
  jobId: string;
  includeUnknownField: boolean;
  triggerValidationError: boolean;
}): string {
  const unknownStep2Html = options.includeUnknownField
    ? `
      <div class="field-group">
        <label for="favoriteArchitecturePattern">Describe your proprietary favorite benchmark score *</label>
        <input id="favoriteArchitecturePattern" name="favoriteArchitecturePattern" type="text" required data-required="true" />
      </div>
    `
    : "";

  const defaultEmailAttr = options.triggerValidationError ? 'value="invalid-email"' : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CareerPilot Mock Portal — Apply (${escapeHtml(options.jobId)})</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }
    .container { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 24px; }
    .step-badge { display: inline-block; background: #e0e7ff; color: #3730a3; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .field-group { margin: 14px 0; }
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
    input[type="text"], input[type="email"], input[type="tel"], input[type="number"], input[type="date"], select, textarea {
      width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #94a3b8; border-radius: 6px; font-size: 14px;
    }
    .radio-row { display: flex; gap: 16px; align-items: center; }
    .radio-row label { display: inline-flex; align-items: center; gap: 6px; font-weight: 400; margin: 0; }
    .step-panel { display: none; }
    .step-panel.active { display: block; }
    .actions { display: flex; justify-content: space-between; margin-top: 20px; }
    button { padding: 9px 16px; border-radius: 8px; border: none; cursor: pointer; font-weight: 600; font-size: 13px; }
    .btn-primary { background: #2563eb; color: #fff; }
    .btn-secondary { background: #e2e8f0; color: #1e293b; }
    .error-banner { display: none; background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 10px 12px; border-radius: 8px; margin-bottom: 12px; font-size: 13px; }
    .error-banner.visible { display: block; }
  </style>
</head>
<body>
  <div class="container">
    <span class="step-badge" id="step-indicator">Step 1 of 3</span>
    <h1>Mock Job Portal — Full Stack Engineer (${escapeHtml(options.jobId)})</h1>
    <p>Local test application portal covering all 11 input types and multi-step validation.</p>

    <div id="validation-error" role="alert" class="error-banner"></div>

    <form id="mock-application-form" action="/jobs/${encodeURIComponent(options.jobId)}/submit" method="POST" enctype="multipart/form-data" novalidate>
      <!-- Step 1: Text, Email, Phone, Number -->
      <section class="step-panel active" data-step="1">
        <h2>Step 1: Contact &amp; Experience</h2>
        <div class="field-group">
          <label for="fullName">Full Name *</label>
          <input id="fullName" name="fullName" type="text" required placeholder="Your full name" />
        </div>
        <div class="field-group">
          <label for="email">Email Address *</label>
          <input id="email" name="email" type="email" required ${defaultEmailAttr} placeholder="you@example.com" />
        </div>
        <div class="field-group">
          <label for="phone">Phone Number *</label>
          <input id="phone" name="phone" type="tel" required placeholder="10-digit phone number" />
        </div>
        <div class="field-group">
          <label for="experienceYears">Total Years of Professional Experience *</label>
          <input id="experienceYears" name="experienceYears" type="number" min="0" max="50" required />
        </div>
        <div class="actions">
          <span></span>
          <button type="button" class="btn-primary" data-next-step="2">Next Step</button>
        </div>
      </section>

      <!-- Step 2: Dropdown, Radio, Date, Optional Unknown Field -->
      <section class="step-panel" data-step="2">
        <h2>Step 2: Eligibility &amp; Availability</h2>
        <div class="field-group">
          <label for="workAuthorization">Work Authorization *</label>
          <select id="workAuthorization" name="workAuthorization" required>
            <option value="">-- Select Work Authorization --</option>
            <option value="Authorized to work without sponsorship">Authorized to work without sponsorship</option>
            <option value="Requires Sponsorship">Requires Sponsorship</option>
            <option value="Citizen / Permanent Resident">Citizen / Permanent Resident</option>
          </select>
        </div>
        <div class="field-group">
          <label>Willing to Relocate? *</label>
          <div class="radio-row">
            <label><input type="radio" name="relocationWilling" value="Yes" required /> Yes</label>
            <label><input type="radio" name="relocationWilling" value="No" required /> No</label>
          </div>
        </div>
        <div class="field-group">
          <label for="availabilityDate">Earliest Start / Availability Date *</label>
          <input id="availabilityDate" name="availabilityDate" type="date" required />
        </div>
        ${unknownStep2Html}
        <div class="actions">
          <button type="button" class="btn-secondary" data-prev-step="1">Previous</button>
          <button type="button" class="btn-primary" data-next-step="3">Next Step</button>
        </div>
      </section>

      <!-- Step 3: File Upload, Textarea, Checkbox, Final Submit -->
      <section class="step-panel" data-step="3">
        <h2>Step 3: Resume Upload, Cover Letter &amp; Review</h2>
        <div class="field-group">
          <label for="resumeFile">Upload Resume (PDF) *</label>
          <input id="resumeFile" name="resumeFile" type="file" accept=".pdf,application/pdf" required />
        </div>
        <div class="field-group">
          <label for="coverLetterText">Cover Letter *</label>
          <textarea id="coverLetterText" name="coverLetterText" rows="5" required placeholder="Why are you a strong fit?"></textarea>
        </div>
        <div class="field-group">
          <label>
            <input id="termsAccepted" name="termsAccepted" type="checkbox" value="agreed" required />
            I confirm that all information provided is truthful and accurate. *
          </label>
        </div>
        <div class="actions">
          <button type="button" class="btn-secondary" data-prev-step="2">Previous</button>
          <button type="submit" id="submit-application-btn" class="btn-primary">Submit Application</button>
        </div>
      </section>
    </form>
  </div>

  <script>
    const indicator = document.getElementById('step-indicator');
    const errorBox = document.getElementById('validation-error');
    const panels = Array.from(document.querySelectorAll('.step-panel'));

    function showStep(stepNumber) {
      errorBox.classList.remove('visible');
      errorBox.textContent = '';
      panels.forEach((p) => p.classList.toggle('active', p.dataset.step === String(stepNumber)));
      indicator.textContent = 'Step ' + stepNumber + ' of 3';
    }

    function validatePanel(panel) {
      const inputs = Array.from(panel.querySelectorAll('input, select, textarea'));
      const seenRadioGroups = new Set();
      for (const el of inputs) {
        if (!el.required) continue;
        if (el.type === 'radio') {
          if (seenRadioGroups.has(el.name)) continue;
          seenRadioGroups.add(el.name);
          const checked = panel.querySelector('input[name="' + el.name + '"]:checked');
          if (!checked) return 'Please select an option for ' + el.name + '.';
        } else if (el.type === 'checkbox') {
          if (!el.checked) return 'Please confirm the required acknowledgement checkbox.';
        } else if (el.type === 'file') {
          if (!el.files || el.files.length === 0) return 'Please attach your PDF resume.';
        } else if (el.type === 'email') {
          if (!el.value || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(el.value)) {
            return 'Please enter a valid email address.';
          }
        } else if (!String(el.value || '').trim()) {
          return 'Missing required field: ' + (el.name || el.id);
        }
      }
      return null;
    }

    document.querySelectorAll('[data-next-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const currentPanel = btn.closest('.step-panel');
        const err = validatePanel(currentPanel);
        if (err) {
          errorBox.textContent = err;
          errorBox.classList.add('visible');
          return;
        }
        showStep(btn.dataset.nextStep);
      });
    });

    document.querySelectorAll('[data-prev-step]').forEach((btn) => {
      btn.addEventListener('click', () => showStep(btn.dataset.prevStep));
    });

    document.getElementById('mock-application-form').addEventListener('submit', (e) => {
      const step3 = document.querySelector('.step-panel[data-step="3"]');
      const err = validatePanel(step3);
      if (err) {
        e.preventDefault();
        errorBox.textContent = err;
        errorBox.classList.add('visible');
      }
    });
  </script>
</body>
</html>`;
}

export function createMockPortalApp(): {
  app: Express;
  submissions: MockPortalSubmissionRecord[];
} {
  const app = express();
  const submissions: MockPortalSubmissionRecord[] = [];

  app.use(express.urlencoded({ extended: true }));

  app.get("/", (_req, res) => {
    res.redirect("/jobs/demo-role/apply");
  });

  app.get("/jobs/:jobId/apply", (req, res) => {
    const jobId = typeof req.params.jobId === "string" ? req.params.jobId : "demo-role";
    const includeUnknownField = req.query.unknown === "1";
    const triggerValidationError = req.query.invalidEmail === "1";
    res.status(200).type("html").send(
      renderApplicationPage({
        jobId,
        includeUnknownField,
        triggerValidationError,
      }),
    );
  });

  app.post("/jobs/:jobId/submit", upload.single("resumeFile"), (req, res) => {
    const jobId = typeof req.params.jobId === "string" ? req.params.jobId : "demo-role";
    const body = req.body as Record<string, string | undefined>;

    if (!body.fullName || !body.email || !req.file) {
      res
        .status(400)
        .type("html")
        .send(
          `<html><body><div role="alert" class="error-banner visible">Submission rejected: fullName, email, and resume PDF file are required.</div></body></html>`,
        );
      return;
    }

    const receiptId = `MOCK-RCPT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const record: MockPortalSubmissionRecord = {
      receiptId,
      jobId,
      fullName: String(body.fullName ?? ""),
      email: String(body.email ?? ""),
      phone: String(body.phone ?? ""),
      experienceYears: String(body.experienceYears ?? ""),
      workAuthorization: String(body.workAuthorization ?? ""),
      relocationWilling: String(body.relocationWilling ?? ""),
      availabilityDate: String(body.availabilityDate ?? ""),
      coverLetterText: String(body.coverLetterText ?? ""),
      termsAccepted: String(body.termsAccepted ?? ""),
      resumeFileName: req.file.originalname,
      resumeFileSizeBytes: req.file.size,
      submittedAt: new Date().toISOString(),
    };
    submissions.push(record);

    res.status(200).type("html").send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Application Confirmed — ${receiptId}</title></head>
<body>
  <main style="max-width:640px;margin:40px auto;font-family:system-ui,sans-serif;padding:24px;border:1px solid #86efac;background:#f0fdf4;border-radius:12px;">
    <h1>Application Submitted Successfully</h1>
    <p>Receipt ID: <strong id="receipt-id">${receiptId}</strong></p>
    <p>Candidate: ${escapeHtml(record.fullName)} (${escapeHtml(record.email)})</p>
    <p>Resume Uploaded: ${escapeHtml(record.resumeFileName)} (${record.resumeFileSizeBytes} bytes)</p>
  </main>
</body>
</html>`);
  });

  app.get("/api/submissions", (_req, res) => {
    res.json({ submissions });
  });

  return { app, submissions };
}
