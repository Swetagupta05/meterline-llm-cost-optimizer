export interface SendReportEmailResult {
  sent: boolean;
  error?: string;
}

export type SendEmailFn = (params: {
  to: string;
  reportUrl: string;
}) => Promise<SendReportEmailResult>;

let customEmailSenderForTests: SendEmailFn | null = null;

export function setEmailSenderForTests(fn: SendEmailFn | null): void {
  customEmailSenderForTests = fn;
}

/**
 * Sends a minimal transactional email containing ONLY the shareable report URL.
 * Never includes raw workload data, model volumes, token counts, or prompts.
 */
export async function sendReportLinkEmail(params: {
  to: string;
  reportUrl: string;
}): Promise<SendReportEmailResult> {
  if (customEmailSenderForTests) {
    return customEmailSenderForTests(params);
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    return {
      sent: false,
      error: "Transactional email service (RESEND_API_KEY / EMAIL_FROM) is not configured.",
    };
  }

  const textBody = [
    "Your Meterline LLM Cost Optimization report is ready.",
    "",
    `View your report: ${params.reportUrl}`,
    "",
    "No workload inputs or personal details are included in this email.",
  ].join("\n");

  const htmlBody = [
    "<p>Your Meterline LLM Cost Optimization report is ready.</p>",
    `<p><a href="${params.reportUrl}">View your saved report</a></p>`,
    `<p>Link: ${params.reportUrl}</p>`,
    "<p>No workload inputs or personal details are included in this email.</p>",
  ].join("");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: "Your Meterline LLM Cost Optimization Report",
        text: textBody,
        html: htmlBody,
      }),
    });

    if (!response.ok) {
      return {
        sent: false,
        error: `Resend API returned HTTP ${response.status}`,
      };
    }

    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : "Unknown email delivery error",
    };
  }
}
