import { z } from "zod";

export const LeadRoleSchema = z.enum([
  "engineering_lead",
  "founder_cto",
  "ml_ai_engineer",
  "product_ops",
  "other",
]);

export const SpendBandSchema = z.enum([
  "under_1k",
  "1k_10k",
  "10k_50k",
  "over_50k",
]);

export const LeadPurposeSchema = z.enum(["save_report", "book_consultation"]);

export const LeadCaptureSchema = z.object({
  reportId: z
    .string()
    .regex(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      "Invalid report ID format."
    ),
  email: z
    .string()
    .trim()
    .min(3, "Enter a valid email address.")
    .max(254, "Email address cannot exceed 254 characters.")
    .email("Enter a valid email address."),
  consentTransactional: z.literal(true, {
    errorMap: () => ({
      message: "Please confirm permission to send your transactional report link.",
    }),
  }),
  companyName: z
    .string()
    .trim()
    .max(120, "Company name cannot exceed 120 characters.")
    .optional(),
  role: LeadRoleSchema.optional(),
  monthlySpendBand: SpendBandSchema.optional(),
  purpose: LeadPurposeSchema.default("save_report"),
});

export type LeadCaptureInput = z.infer<typeof LeadCaptureSchema>;
