import { z } from "zod";

// The resume is published from github.com/sidequest-labs/resume as JSON Resume
// (https://jsonresume.org/schema) plus a Markdown rendering. Both are cached
// for 30 days; the resume repo's deploy calls /api/revalidate to refresh sooner.

export const RESUME_CACHE_TAG = "resume";

const RESUME_API = (process.env.RESUME_API_URL ?? "https://resume-api.lucasarango.space").replace(
  /\/$/,
  "",
);

async function fetchResumeFile(file: string, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(`${RESUME_API}/${file}`, {
    signal,
    next: { revalidate: 60 * 60 * 24 * 30, tags: [RESUME_CACHE_TAG] },
  });

  if (!res.ok) {
    throw new Error(`GET ${RESUME_API}/${file} → ${res.status}`);
  }

  return res;
}

const YearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "expected YYYY-MM");

/** The subset of JSON Resume (https://jsonresume.org/schema) this app reads. */
const JsonResumeSchema = z.object({
  basics: z.object({
    name: z.string(),
    location: z.object({ city: z.string() }),
    profiles: z.array(z.object({ network: z.string(), url: z.url() })),
  }),
  work: z.array(
    z.object({
      name: z.string(),
      position: z.string(),
      startDate: YearMonth,
      endDate: YearMonth.optional(),
    }),
  ),
  education: z.array(
    z.object({
      institution: z.string(),
      studyType: z.string(),
      area: z.string(),
      score: z.string(),
      endDate: YearMonth,
    }),
  ),
});

export type JsonResume = z.infer<typeof JsonResumeSchema>;

export async function getResume(): Promise<JsonResume> {
  return JsonResumeSchema.parse(await (await fetchResumeFile("resume.json")).json());
}

export async function getResumeMarkdown(signal?: AbortSignal): Promise<string> {
  return (await fetchResumeFile("resume.md", signal)).text();
}
