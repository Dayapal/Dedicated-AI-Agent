import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

describe("Phase 6 Company Research & HR Contacts Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockRejectedValue(new Error("offline"));
  });

  it("renders Company Research page and runs company research", async () => {
    vi.spyOn(apiClient, "listCompanies").mockResolvedValue([
      {
        _id: "cmp-1",
        internalCompanyId: "CMP-0001",
        companyName: "Scam Corp",
        normalizedName: "scam",
        officialWebsite: "Not Available",
        careersPage: "Not Available",
        linkedinPage: "Not Available",
        industry: "Not Disclosed",
        companySize: "Not Disclosed",
        briefDescription: "",
        officeLocation: "Not Disclosed",
        publicOfficeAddress: "Not Available",
        relevantOpeningsCount: 0,
        researchSourceUrl: "Not Available",
        verificationStatus: "Flagged",
        suspiciousFlags: ["Suspicious fee language detected."],
        lastVerifiedAt: "2026-12-20T10:00:00.000Z",
        notes: "",
        createdAt: "2026-12-20T10:00:00.000Z",
        updatedAt: "2026-12-20T10:00:00.000Z",
      },
    ]);

    const researchSpy = vi.spyOn(apiClient, "createOrResearchCompany").mockResolvedValue({
      _id: "cmp-2",
      internalCompanyId: "CMP-0002",
      companyName: "Acme Systems",
      normalizedName: "acme-systems",
      officialWebsite: "https://acme.example.com",
      careersPage: "Not Available",
      linkedinPage: "Not Available",
      industry: "Software",
      companySize: "50 employees",
      briefDescription: "Developer tools.",
      officeLocation: "Bengaluru",
      publicOfficeAddress: "Not Available",
      relevantOpeningsCount: 2,
      researchSourceUrl: "https://acme.example.com",
      verificationStatus: "Verified",
      suspiciousFlags: [],
      lastVerifiedAt: "2026-12-20T11:00:00.000Z",
      notes: "",
      createdAt: "2026-12-20T11:00:00.000Z",
      updatedAt: "2026-12-20T11:00:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/companies"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Company Research" })).toBeInTheDocument();
    });

    expect(screen.getByText("Suspicious fee language detected.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Company Name \*/i), {
      target: { value: "Acme Systems" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run Company Research/i }));

    await waitFor(() => {
      expect(researchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ companyName: "Acme Systems", runPublicResearch: true }),
      );
    });
  });

  it("renders HR Contacts page and marks a contact Verified", async () => {
    vi.spyOn(apiClient, "listContacts").mockResolvedValue([
      {
        _id: "hrc-1",
        internalContactId: "HRC-0001",
        companyId: "cmp-1",
        companyName: "Acme Systems",
        associatedJobIds: ["JOB-2026-0001"],
        recruiterName: "Riya Verma",
        designation: "Technical Recruiter",
        officialRecruitmentEmail: "riya@acme.example.com",
        publicRecruitmentPhone: "",
        recruiterProfileUrl: "Not Available",
        contactSourceUrl: "https://acme.example.com/careers",
        verificationStatus: "User Supplied",
        suspiciousFlags: [],
        lastVerifiedAt: null,
        lastContactedAt: null,
        responseStatus: "Not Contacted",
        nextFollowUpDate: null,
        notes: "",
        createdAt: "2026-12-20T10:00:00.000Z",
        updatedAt: "2026-12-20T10:00:00.000Z",
      },
    ]);

    const verifySpy = vi.spyOn(apiClient, "verifyContact").mockResolvedValue({
      _id: "hrc-1",
      internalContactId: "HRC-0001",
      companyId: "cmp-1",
      companyName: "Acme Systems",
      associatedJobIds: ["JOB-2026-0001"],
      recruiterName: "Riya Verma",
      designation: "Technical Recruiter",
      officialRecruitmentEmail: "riya@acme.example.com",
      publicRecruitmentPhone: "",
      recruiterProfileUrl: "Not Available",
      contactSourceUrl: "https://acme.example.com/careers",
      verificationStatus: "Verified",
      suspiciousFlags: [],
      lastVerifiedAt: "2026-12-20T11:00:00.000Z",
      lastContactedAt: null,
      responseStatus: "Not Contacted",
      nextFollowUpDate: null,
      notes: "",
      createdAt: "2026-12-20T10:00:00.000Z",
      updatedAt: "2026-12-20T11:00:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/contacts"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /HR & Recruiter Contacts/i })).toBeInTheDocument();
    });

    expect(screen.getByText(/Blank \(Unverified\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Mark Verified/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith("hrc-1", { verificationStatus: "Verified" });
    });
  });
});
